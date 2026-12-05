"""Words for a session, what the coach tells you today, and the worked-out options for a subject that is behind."""
from __future__ import annotations

import copy

from .. import model as M
from .planner import session_done, simulate, status
from .schedule import cfg_of, sub_of, target_min


# ---------------- words for a session ----------------
def unit_label(store: dict, u: dict) -> str:
    v = M.find_video(store, u['vid'])
    if not v:
        return 'A removed video'
    c = M.find_chapter(store, v, u['key'])
    if not c:
        return v['title']
    if M.is_self(v):      # a topic of your own material
        return v['title'] + (f" ({M.part_of_topic(v, u['from'], u['to'])})" if u.get('cut') else f" ({v['pages']})" if v.get('pages') else '')
    o = M.owner_of(store, v)
    return (f'L{M.lecture_num(store, v)} · ' if M.is_course(o) else '') + M.part_title(store, o, v, c) + \
        (f' ({M.fmt(u["from"])}–{M.fmt(u["to"])})' if u.get('cut') else '') + (' · length not known yet' if u.get('est') else '')


def subject_title(store: dict, key: str | None) -> str:
    o = M.find_owner(store, key) if key else None
    return o['title'] if o else 'A removed course'


def session_name(store: dict, s: dict) -> str:
    if s.get('rev'):
        return '🔁 Review & flashcards'
    if s.get('self'):
        return '📖 Self study'
    if s.get('prac'):
        return '✍️ Practice · ' + subject_title(store, s['s'])
    return ('📖 ' if M.is_self(M.find_owner(store, s['s'])) else '') + subject_title(store, s['s'])


def session_what(store: dict, s: dict) -> str:
    if s.get('rev'):
        return 'Spaced reviews and flashcards that are due'
    if s.get('self'):
        ideas = self_ideas(store, M.study_clock(store)[0], 3)
        return ' · '.join(i['short'] for i in ideas) if ideas else 'Your own study: revise your notes, solve questions, make flashcards'
    if s.get('prac'):
        return "Solve problems from today's lectures, redo examples without looking, or revise your notes"
    return ' + '.join(unit_label(store, u) for u in s['units'])


def self_ideas(store: dict, k: str, limit: int = 8) -> list[dict]:
    """What to do with self-study time, most useful first: confusing moments to clear up, reviews and flashcards that
    are due, practice for what you watched today, hard chapters to redo, your ⭐ revise list, the next topic of your
    own material. Each: icon, text (markdown), short (for a one-line summary), what (to act on it)."""
    out = []
    owner = lambda v: M.owner_of(store, v)['title']
    doubts = sorted(((v, d) for v in store['videos'] for d in v.get('doubts') or [] if isinstance(d, dict) and not d.get('ok')),
                    key=lambda x: -(x[1].get('at') or 0))
    for v, d in doubts[:2]:
        c = next((c for c in M.chapters(store, v) if c['start'] <= (d.get('t') or 0) < (c['end'] if c['end'] is not None else 10 ** 9)), None)
        if c:
            note = M.doubt_note(d)
            out.append({'icon': '❓', 'text': f"Clear up the confusing moment in **{c['title'] if len(M.chapters(store, v)) > 1 else v['title']}** "
                        f"({owner(v)}) at {M.fmt((d.get('t') or 0) - c['start'])}" + (f": _{note[:80]}_" if note else ''),
                        'short': f"❓ {len(doubts)} to clear up", 'what': ('doubt', v['id'], c['key'], (d.get('t') or 0) - c['start'])})
    rv = M.due_reviews(store, k)
    if rv:
        out.append({'icon': '🔁', 'text': f"**{len(rv)} review{'s' if len(rv) > 1 else ''}** due: read your notes on {'them' if len(rv) > 1 else 'it'} (or skim at 2×)",
                    'short': f"🔁 {len(rv)} review{'s' if len(rv) > 1 else ''}", 'what': ('reviews',)})
    dc = M.due_cards(store, k)
    if dc:
        out.append({'icon': '🃏', 'text': f"**{len(dc)} flashcard{'s' if len(dc) > 1 else ''}** due", 'short': f"🃏 {len(dc)} card{'s' if len(dc) > 1 else ''}", 'what': ('cards',)})
    sd = store['stats'].get(k) or {}
    for key, secs in sorted((sd.get('o') or {}).items(), key=lambda x: -x[1])[:2]:
        o = M.find_owner(store, key)
        if o and secs >= 600:
            out.append({'icon': '✍️', 'text': f"Practice what you watched today in **{o['title']}**: redo an example without looking, then check",
                        'short': f"✍️ practice {o['title'][:24]}", 'what': ('practice', key)})
    hard = [(v, c) for v in store['videos'] if not M.is_self(v) for c in M.chapters(store, v)
            if (v.get('rate') or {}).get(c['key']) == 3 and (v.get('done') or {}).get(c['key'])]
    for v, c in hard[-2:]:
        out.append({'icon': '😵', 'text': f"You found **{c['title'] if len(M.chapters(store, v)) > 1 else v['title']}** hard: solve two questions on it from memory",
                    'short': '😵 a hard chapter', 'what': ('chapter', v['id'], c['key'])})
    stars = [(v, c) for v in store['videos'] for c in M.chapters(store, v) if (v.get('stars') or {}).get(c['key'])]
    for v, c in stars[:2]:
        out.append({'icon': '⭐', 'text': f"Revise **{c['title'] if len(M.chapters(store, v)) > 1 else v['title']}** ({owner(v)}), it's on your revise list",
                    'short': '⭐ revise list', 'what': ('chapter', v['id'], c['key'])})
    for o in M.materials(store):
        nxt = next((v for v in M.course_videos(store, o) if not v['done'].get('0')), None)
        if nxt:
            out.append({'icon': '📖', 'text': f"Next in **{o['title']}**: {nxt['title']}" + (f" ({nxt['pages']})" if nxt.get('pages') else '') + f" · about {M.fmt_dur(nxt.get('duration') or 0)}",
                        'short': f"📖 {nxt['title'][:28]}", 'what': ('topic', nxt['id'])})
    seen, uniq = set(), []
    for i in out:                      # one summary per kind (two ❓ lines share "❓ 2 to clear up")
        uniq.append(dict(i, short=i['short'] if i['short'] not in seen else ''))
        seen.add(i['short'])
    return uniq[:limit]


def session_state(store: dict, s: dict, t: dict, now: int) -> str:
    if session_done(store, s, t):
        return 'done'
    return 'missed' if s['b'] <= now else 'now' if s['a'] <= now else 'next'


# ---------------- what the coach tells you ----------------
def messages(store: dict, t: dict, f: dict, now: int, forecast: dict | None = None) -> list[dict]:
    """Short, useful things to know today, most important first. Each: icon, text (markdown), actions [(label, action)]."""
    cfg, k, out = cfg_of(store), t['date'], []
    py = store.get('py') or {}
    plans = py.get('plans') or {}
    add = lambda icon, text, acts=None, w=0: out.append({'icon': icon, 'text': text, 'acts': acts or [], 'w': w})
    ss = t['sessions']
    pend = [s for s in ss if not session_done(store, s, t)]
    missed = [s for s in pend if s['b'] <= now]
    nxt = next((s for s in pend if s['b'] > now), None)
    st = status(store, t, f)

    def next_line():
        for d in f['days']:
            if d['sessions']:
                s = d['sessions'][0]
                return f" Next: **{M.DAYS[M.dow(d['k'])]} {M.fmt_clock(s['a'])}** · {'Review' if s.get('rev') else '📖 Self study' if s.get('self') else subject_title(store, s['s']['key'])}."
        return ''
    sl, win = M.sleep_of(store), M.awake_window(store, M.dow(k))
    if sl and now < win[0] and now < sl['wake'][M.dow(k)]:
        add('😴', f"It's {M.fmt_clock(now)}, way past bedtime. Sleep now: your day starts at **{M.fmt_clock(win[0])}**, and you remember what you study much better after a good night's sleep.", w=101)
    elif sl and now >= win[1] and not (store['settings'].get('offDays') or {}).get(k):
        add('🌙', f"Wind-down time: no more study today. Lights out at **{M.fmt_clock(sl['bed'][M.dow(k)])}**." + next_line(), w=101)
    if (store['settings'].get('offDays') or {}).get(k):
        add('🏖', 'Day off today. Your plan already moved ahead and your streak is safe.' + next_line(), w=100)
    elif not target_min(store, cfg, k):
        add('😌', 'Rest day today.' + next_line(), w=100)
    elif not ss and f['subs'] and all(not s['total'] for s in f['subs']):
        add('🏆', 'Every course in your plan is finished. Amazing work! Add a new course and I will plan it in.', w=100)
    elif not ss:
        met = M.studied(store['stats'].get(k)) >= target_min(store, cfg, k) * 60
        if met or not (sl and now >= win[1]):
            add('🎉' if met else '🌙', ("You already reached today's target. Anything more is a bonus." if met else "Nothing more fits into today's free time.") + next_line(), w=100)
    else:
        if missed:
            add('⚠️', f"You missed **{len(missed)} session{'s' if len(missed) > 1 else ''}** ({M.fmt_dur(sum(s['len'] for s in missed))}). I can fit what still makes sense into the rest of today.", [('↻ Re-plan the rest of today', 'replan')], 95)
        if nxt:
            add('▶' if nxt['a'] <= now else '⏭', f"{'Now' if nxt['a'] <= now else 'Next'}: **{M.fmt_clock(nxt['a'])} – {M.fmt_clock(nxt['b'])}** · {session_name(store, nxt)} · {session_what(store, nxt)[:90]}",
                [('▶ Start', 'go:' + nxt['id'])], 90)
        elif not pend:
            add('🎉', f"Today's plan is done ({M.fmt_dur(sum(s['len'] for s in ss))}). Anything more is a bonus.", w=90)
    fresh = [s for s in f['subs'] if s['total'] and s['key'] not in cfg['subjects']]
    if fresh:
        add('🆕', f"**{fresh[0]['o']['title']}**{' and ' + str(len(fresh) - 1) + ' more' if len(fresh) > 1 else ''} joined your plan with Normal priority and no deadline.", [('⚙ Set it up', 'setup')], 60)
    y = M.add_days(k, -1)
    hy = plans.get(y)
    if hy and hy.get('plan', 0) >= 600:
        did = M.studied(store['stats'].get(y))
        pct = round(did / hy['plan'] * 100)
        if pct >= 100:
            add('💪', f'Yesterday you did your whole plan ({M.fmt_dur(did)}).', w=40)
        elif pct >= 60:
            add('👍', f"Yesterday: {M.fmt_dur(did)} of {M.fmt_dur(hy['plan'])} ({pct}%). The rest is already in the next days.", w=35)
        else:
            add('📉', f"Yesterday: {M.fmt_dur(did)} of {M.fmt_dur(hy['plan'])} ({pct}%). No stress: what you missed moved to the next days, and no day got longer than its target.", w=55)
    fc = (forecast or {}).get('subjects') or {}
    for s in [x for x in st if x['late']][:3]:
        p = fc.get(s['key'], {}).get('p_on_time')
        chance = f" Your real habits give it a **{round(p * 100)}%** chance." if p is not None else ''
        add('⚠️', f"**{s['title']}** won't make its deadline ({M.fmt_day(s['due'])}). " +
            ('The date has passed.' if s['due'] < k else f"At this pace it finishes {M.fmt_day(s['finish'])}." if s['finish'] else "It doesn't finish within a year at this pace.") + chance,
            [('🛠 Fix it', 'fix:' + s['key'])], 80)
    for s in [x for x in st if not x['late'] and x['due'] and not x['done']][:4]:
        p = fc.get(s['key'], {}).get('p_on_time')
        if p is not None and p < 0.6:
            add('🎲', f"**{s['title']}** is on time if you follow the plan, but at your real pace it has only a **{round(p * 100)}%** chance to finish by {M.fmt_day(s['due'])}.", [('🛠 Make it safer', 'fix:' + s['key'])], 70)
        elif s['tight']:
            add('⏳', f"**{s['title']}** finishes {M.fmt_day(s['finish'])}, right before its deadline ({M.fmt_day(s['due'])}). Try not to skip it this week.", w=45)
    P = D = n = 0
    for i in range(1, 8):
        d = M.add_days(k, -i)
        h = plans.get(d)
        if not h or not h.get('plan') or (store['settings'].get('offDays') or {}).get(d):
            continue
        n += 1
        P += h['plan']
        D += min(M.studied(store['stats'].get(d)), h['plan'] * 1.5)
    if n >= 3 and P >= 3 * 3600:
        r = D / P
        if r < 0.6:
            f2 = max(0.4, min(0.9, round(r * 1.25 * 20) / 20))
            add('🎯', f"Reality check: in the last {n} days you did **{round(r * 100)}%** of the plan (about {M.fmt_dur(D / n)} a day, {M.fmt_dur(P / n)} planned). A plan you can follow beats a perfect one.",
                [(f'Set my targets to {round(f2 * 100)}%', f'scale:{f2}')], 70)
        elif r >= 0.95 and n >= 5:
            add('🚀', f'You did {round(r * 100)}% of your plan in the last {n} days. Ready for a little more?', [('+15 min a day', 'more:15')], 30)
    if len(plans) >= 5:
        for s in [x for x in st if not x['done']]:
            gap = 0
            for i in range(1, 15):
                sd = store['stats'].get(M.add_days(k, -i)) or {}
                if (sd.get('o') or {}).get(s['key'], 0) + (sd.get('p') or {}).get(s['key'], 0) >= 120:
                    break
                gap = i
            if gap >= 5:
                inside = next((x for x in pend if x['s'] == s['key']), None)
                add('💤', f"You haven't studied **{s['title']}** for {'two weeks' if gap >= 14 else str(gap) + ' days'}." + (f" It's in today's plan at {M.fmt_clock(inside['a'])}." if inside else ''),
                    [('▶ Start it', 'go:' + inside['id'])] if inside else [], 50)
                break
    short = [d for d in f['days'][:7] if not d['off'] and d['target'] and d['target'] > d['free'] + 600]
    if short:
        add('🗓', 'On ' + ', '.join(f"**{M.DAYS[M.dow(d['k'])]}** ({M.fmt_dur(d['free'])} free)" for d in short[:3]) + ', your target is more than your free time, so I planned only what fits.', [('⚙ Change targets', 'setup')], 20)
    big = [(d, sum(s['len'] for s in d['sessions'])) for d in f['days'][:7]]
    big = [x for x in big if x[1] >= 7 * 3600]
    if big:
        add('🔥', f"{M.DAYS[M.dow(big[0][0]['k'])]} has **{M.fmt_dur(big[0][1])}** of study. Very long days are hard to keep up.", [('⚙ Change targets', 'setup')], 25)
    if all(x > 0 for x in cfg['days']):
        add('🌿', 'No rest day in your week. One lighter day a week helps you keep going for longer.', [('⚙ Change targets', 'setup')], 8)
    rv = len(M.due_reviews(store, k))
    if rv:
        rs = next((s for s in ss if s.get('rev') and not session_done(store, s, t)), None)
        add('🔁', f"{rv} review{'s' if rv > 1 else ''} due today." + (f" They're your warm-up at {M.fmt_clock(rs['a'])}." if rs else ''), [('Open reviews', 'reviews')], 32)
    sk = M.streak(store, k)
    if sk >= 3:
        add('🔥', f'{sk}-day streak. Even one session today keeps it alive.', w=15)
    if st and not any(s['due'] for s in st):
        add('💡', 'Tip: give your subjects deadlines. Then I can warn you early when one falls behind, and give it more time by myself.', [('⚙ Add deadlines', 'setup')], 6)
    return sorted(out, key=lambda m: -m['w'])


# ---------------- 🛠 a subject that is behind: real options, each worked out ----------------
def fix_options(store: dict, key: str, clock=None, brain=None) -> dict:
    base = copy.deepcopy(store['settings'].get('coach') or {})
    o = M.find_owner(store, key)
    if not o:
        return {'finish': None, 'due': None, 'options': []}
    sub0 = sub_of(store, cfg_of(store, base), o)
    k, now = M.study_clock(store, clock)

    def finish_with(co):
        r = simulate(store, cfg_of(store, co), k, now_min=now, brain=brain)
        s = next((x for x in r['subs'] if x['key'] == key), None)
        late = [x['key'] for x in r['subs'] if x['sub']['due'] and x['total'] and (not x['finish'] or x['finish'] > x['sub']['due'])]
        return (s['finish'] if s else None), late

    def with_sub(patch):
        co = copy.deepcopy(base)
        co.setdefault('subjects', {})
        co['subjects'][key] = {**sub0, **(co['subjects'].get(key) or {}), **patch}
        return co
    fin0, late0 = finish_with(base)
    ok = lambda f: bool(f) and f <= sub0['due']
    opts = []
    if sub0['prio'] < 3:
        co = with_sub({'prio': 3})
        f, late = finish_with(co)
        opts.append({'label': 'Make it High priority', 'finish': f, 'ok': ok(f), 'others': [x for x in late if x != key and x not in late0], 'coach': co})
    if len(sub0['days']) < 7:
        co = with_sub({'days': [0, 1, 2, 3, 4, 5, 6]})
        f, late = finish_with(co)
        opts.append({'label': 'Study it every day', 'finish': f, 'ok': ok(f), 'others': [x for x in late if x != key and x not in late0], 'coach': co})
    if sub0['cap']:
        for c in [sub0['cap'] + x for x in (30, 60, 90, 120, 180, 240) if sub0['cap'] + x <= 600]:
            co = with_sub({'cap': c})
            f, late = finish_with(co)
            if ok(f):
                opts.append({'label': f'Raise its daily limit to {M.fmt_min(c)}', 'finish': f, 'ok': True, 'others': [x for x in late if x != key and x not in late0], 'coach': co})
                break
    for add in (15, 30, 45, 60, 90, 120):
        co = copy.deepcopy(base)
        co['days'] = [min(960, x + add) if x else 0 for x in cfg_of(store, base)['days']]
        f, late = finish_with(co)
        if ok(f):
            opts.append({'label': f'Study {M.fmt_min(add)} more on every study day', 'finish': f, 'ok': True, 'others': [x for x in late if x != key and x not in late0], 'coach': co})
            break
    if fin0:
        opts.append({'label': f'Move the deadline to {M.fmt_day(fin0)}', 'finish': fin0, 'ok': True, 'others': [], 'coach': with_sub({'due': fin0})})
    return {'finish': fin0, 'due': sub0['due'], 'options': opts}
