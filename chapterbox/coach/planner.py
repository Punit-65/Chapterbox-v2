"""The planner: the work left in each subject as parts that fit, each day filled on the clock, day after day from
what is really left; today's plan (kept steady) and the days after it; where each subject stands."""
from __future__ import annotations

import hashlib
import json
import math

from .. import model as M
from .schedule import ENERGY, PRIO, cal, cfg_of, day_info, fit_cap, sub_of, target_min


# ---------------- the work left in a subject, as parts the timetable can place ----------------
def make_diff(store: dict, brain=None):
    cache: dict[str, dict] = {}

    def diff(v, c):
        if brain is not None:
            return brain.difficulty(store, v, c)
        o = M.owner_of(store, v)
        k = M.owner_key(o)
        if k not in cache:
            cache[k] = M.rule_difficulty(store, o)
        return cache[k].get(v['id'] + ':' + c['key'], 2.5)
    return diff


def split_unit(u: dict, parts: int) -> list[dict]:
    out = []
    for i in range(parts):
        a = u['from'] + round(u['vlen'] * i / parts)
        b = u['from'] + u['vlen'] if i == parts - 1 else u['from'] + round(u['vlen'] * (i + 1) / parts)
        out.append(dict(u, **{'from': a, 'vlen': b - a, 'len': max(60, round((b - a) * u['pace'])), 'atomic': False, 'cut': True, 'fail': 0}))
    return out


def units_for(store, o, sub, cfg, reserved=None, brain=None, diff=None) -> list[dict]:
    diff = diff or make_diff(store, brain)
    block_s = cfg['block'] * 60
    whole_s = max(cfg['whole'], cfg['block']) * 60
    cap_v = max(600, sub['cap'] * 60 - sub['prac'] * 60) if sub['cap'] else 0
    part_s = cap_v / math.ceil(cap_v / block_s) if cap_v else block_s   # parts that divide a daily limit evenly
    key, out = M.owner_key(o), []
    items = M.order_items(store, o, M.remaining_items(store, o), sub['order'], diff)
    for x in items:
        frm, length = x['from'], x['len']
        r = reserved.get(x['v']['id'] + ':' + x['c']['key']) if reserved else None
        if r is not None:
            end = frm + length
            if r >= end - 20:
                continue
            if r > frm:
                length, frm = end - r, r
        full = M.chapter_len(x['v'], x['c']) or 0
        d = diff(x['v'], x['c'])
        pace = brain.pace(key, sub['pace'], d) if brain is not None and brain.use_pace(cfg) else sub['pace']
        u = {'key': key, 'v': x['v'], 'c': x['c'], 'li': x['li'], 'from': frm, 'vlen': length, 'len': max(60, round(length * pace)),
             'pace': pace, 'atomic': x['atomic'], 'est': x['est'], 'cut': frm > 0.5 or (bool(full) and frm + length < full - 5), 'd': d, 'fail': 0}
        split = not u['est'] and (u['len'] > whole_s if u['atomic'] else u['len'] > part_s * 1.25)
        out += split_unit(u, math.ceil(u['len'] / part_s)) if split else [u]
    return out


def rev_map(store: dict, cfg: dict, today: str) -> dict:
    """Spaced reviews and flashcards due on each date (what is known today), capped by your review time."""
    m: dict[str, float] = {}
    if not cfg['review']:
        return m
    if store['settings'].get('revise') is not False:
        for v in store['videos']:
            for key, r in (v.get('rev') or {}).items():
                if not r or not r.get('due') or not (v.get('done') or {}).get(key):
                    continue
                c = M.find_chapter(store, v, key)
                k = today if r['due'] < today else r['due']
                m[k] = m.get(k, 0) + max(120, ((c or {}).get('len') or 600) / 2)
    ids = {v['id'] for v in store['videos']}
    for x in store.get('cards') or []:
        if isinstance(x, dict) and x.get('due') and x.get('v') in ids:
            k = today if x['due'] < today else x['due']
            m[k] = m.get(k, 0) + 12
    return {k: min(cfg['review'] * 60, max(300, round(s / 300) * 300)) for k, s in m.items()}


# ---------------- one day on the clock ----------------
def fill_day(di, el, cfg, start, room, opt) -> dict:
    block_s, brk, lb, every = cfg['block'] * 60, cfg['brk'], max(cfg['brk'], cfg['longBrk']), cfg['longEvery']
    up5 = lambda m: int(math.ceil(m / 5) * 5)
    st = {s['key']: {'i': 0, 'credit': s['credit'], 'used': 0, 'prac': False, 'must': s.get('must', 0), 'share': max(900, s.get('share', 0))} for s in el}
    lim = lambda s: s['sub']['cap'] * 66 if s['sub']['cap'] else math.inf
    prac_of = lambda s: s['sub']['prac'] * 60 if s['sub']['prac'] and not (opt.get('pracDone') and s['key'] in opt['pracDone']) else 0
    lim_v = lambda s: lim(s) - (0 if st[s['key']]['prac'] else prac_of(s))
    direction = -1 if opt.get('lv') == 'low' else 1 if (opt.get('lv') == 'high' or cfg['hardFirst']) else 0
    slots = [[max(a, start), b] for a, b in di['slots'] if b - max(a, start) >= 10]
    out = []
    state = {'budget': room + 300, 'last': None, 'run': 0, 'end': None, 'streak': 0, 'need': 0, 'rev': opt.get('rev') or 0, 'pend': None,
             'self': opt.get('self') or 0}

    def put(t, length, x):
        m = math.ceil(length / 60)
        out.append(dict(x, a=t, b=t + m, len=length))
        state['end'] = t + m
        state['streak'] += 1
        state['need'] = lb if every > 0 and state['streak'] % every == 0 else brk
        state['budget'] -= length
        return up5(state['end'] + state['need'])

    for a, b in slots:
        t = a
        if state['end'] is not None:
            if a - state['end'] >= lb:
                state['streak'] = 0
            t = max(a, state['end'] + state['need'])
        t = up5(t)
        for _ in range(80):
            gap = (b - t) * 60
            if gap < 600 or state['budget'] < 600:
                break
            if state['rev'] and state['rev'] <= gap:
                t = put(t, state['rev'], {'rev': True, 's': None, 'units': []})
                state['rev'] = 0
                continue
            if state['self'] and opt.get('selfWhen') == 'first' and state['self'] <= gap:     # 📖 self study first thing
                n = state['self']
                t = put(t, n, {'self': True, 's': None, 'units': []})
                state['budget'] += n          # it has its own time: the lectures keep theirs
                state['self'] = 0
                continue
            p = state['pend']
            if p is not None:
                plen = min(p['sub']['prac'] * 60, state['budget'], lim(p) - st[p['key']]['used'])
                if plen < 600:
                    state['pend'] = None
                elif plen <= gap:
                    x = st[p['key']]
                    t = put(t, plen, {'prac': True, 's': p, 'units': []})
                    x['prac'] = True
                    x['used'] += plen
                    state['last'] = p
                    state['pend'] = None
                    continue
            cands = []
            for s in el:
                x = st[s['key']]
                u = s['q'][x['i']] if x['i'] < len(s['q']) else None
                if not u or u['len'] > gap or u['len'] > state['budget'] or (x['used'] and x['used'] + u['len'] > lim_v(s)):
                    continue
                cands.append(s)
            if not cands:
                break
            pool = [s for s in cands if st[s['key']]['credit'] >= s['q'][st[s['key']]['i']]['len'] * 0.5] or cands
            last = state['last']
            if last is not None and state['run'] >= (4 if last.get('crit') else 2) and any(s is not last for s in cands):
                pool = [s for s in pool if s is not last] or [s for s in cands if s is not last]
            early = len([x for x in out if not x.get('rev')]) < 2

            def score(s):
                x = st[s['key']]
                return ((1000 if x['must'] > 60 else 0) + (150 if s.get('crit') else 0) + 100 * max(-1, min(3, x['credit'] / x['share']))
                        + PRIO[s['sub']['prio']] * 5 + ((direction * (s['q'][x['i']]['d'] - 2.5) * 25) if (early and direction) else 0)
                        - ((10 if s.get('crit') else 40) if s is last else 0))
            s = max(pool, key=score)
            x = st[s['key']]
            units = [s['q'][x['i']]]
            length = units[0]['len']
            x['i'] += 1
            while x['i'] < len(s['q']):
                n = s['q'][x['i']]
                if n['len'] < block_s * 0.8 and length + n['len'] <= min(gap, block_s * 1.15, state['budget']) and x['used'] + length + n['len'] <= lim_v(s):
                    units.append(n); length += n['len']; x['i'] += 1
                else:
                    break
            t = put(t, length, {'s': s, 'units': units})
            x['credit'] -= length
            x['used'] += length
            x['must'] -= length
            state['run'] = state['run'] + 1 if s is state['last'] else 1
            state['last'] = s
            if prac_of(s) and not x['prac']:
                state['pend'] = s
    if state['self']:     # 📖 self study after your lectures (or, if the day is full after them, in the latest free stretch)
        n, m = state['self'], math.ceil(state['self'] / 60)
        free = []
        busy = sorted((x['a'], x['b']) for x in out)
        for a, b in slots:
            t = a
            for x, y in busy:
                if y <= t or x >= b:
                    continue
                if x - brk > t:
                    free.append((t, x - brk))
                t = max(t, y + brk)
            if t < b:
                free.append((t, b))
        fits = [(up5(a), b) for a, b in free if b - up5(a) >= m]
        last = max((x['b'] for x in out if not x.get('rev')), default=None)
        after = [f for f in fits if last is None or f[0] >= last]
        pick = (after[0] if after else fits[-1]) if fits else None
        if pick:
            out.append({'self': True, 's': None, 'units': [], 'a': pick[0], 'b': pick[0] + m, 'len': n})
            out.sort(key=lambda x: x['a'])
    return {'sessions': out, 'st': st, 'placed': sum(x['len'] for x in out)}


def plan_day(di, el, cfg, room, opt) -> dict:
    """Start at your start time; only when the day's work doesn't fit after it, start a little earlier (never more than needed)."""
    best = fill_day(di, el, cfg, di['pref'], room, opt)
    first = di['slots'][0][0] if di['slots'] else di['pref']
    extra = (opt.get('rev') or 0) + (opt.get('self') or 0)
    if room + extra - best['placed'] >= 900 and first < di['pref']:
        s = di['pref'] - 15
        while s > first - 15:
            r = fill_day(di, el, cfg, max(s, first), room, opt)
            if r['placed'] >= best['placed'] + 600:
                best = r
            if room + extra - best['placed'] < 900:
                break
            s -= 15
    return best


# ---------------- the planner: day by day, from what is really left ----------------
def simulate(store: dict, cfg: dict, start: str, days: int = 366, now_min: int | None = None, energy: float = 1.0, lv: str | None = None,
             review: float | None = None, prac_done: set | None = None, reserved: dict | None = None, brain=None, self_done: bool = False) -> dict:
    diff = make_diff(store, brain)
    block_s = cfg['block'] * 60
    subs = []
    for o in M.owners(store):
        sub = sub_of(store, cfg, o)
        if not sub['on']:
            continue
        q = units_for(store, o, sub, cfg, reserved, brain, diff)
        lens = sorted(u['len'] / 60 for u in q[:15])
        tot = sum(u['len'] for u in q)
        subs.append({'o': o, 'key': M.owner_key(o), 'sub': sub, 'q': q, 'rem': tot, 'total': tot, 'vtotal': sum(u['vlen'] for u in q),
                     'L': max(5, lens[len(lens) // 2] if lens else cfg['block']), 'credit': 0, 'finish': None, 'studyDays': 0})
    live = [s for s in subs if s['q']]
    rv = rev_map(store, cfg, start)
    infos: dict[int, dict] = {}

    def info(i):
        if i not in infos:
            infos[i] = day_info(store, cfg, M.add_days(start, i), now_min if i == 0 else None, energy if i == 0 else 1.0, brain)
        return infos[i]
    lim = lambda s: s['sub']['cap'] * 60 if s['sub']['cap'] else math.inf
    lim_vid = lambda s: max(600, s['sub']['cap'] * 60 - s['sub']['prac'] * 60) if s['sub']['cap'] else math.inf

    def self_of(d, before=0):
        """📖 The day's self-study block: its share of the day's study time (after reviews), at least 10 minutes or none."""
        if d['off'] or not cfg['self'] or d['dow'] not in cfg['selfDays']:
            return 0
        n = min(cfg['self'] * 60, max(0, min(d['target'], d['usable']) - before))
        return n if n >= 600 else 0
    day_cap = lambda d: 0 if d['off'] else max(0, min(d['target'], d['usable']) - rv.get(d['k'], 0) - self_of(d, rv.get(d['k'], 0)))
    sub_cap = lambda s, d: min(lim_vid(s), day_cap(d), fit_cap(d, s['L'], cfg)) if d['dow'] in s['sub']['days'] else 0
    for s in live:   # study time each deadline subject can still get before its deadline (looking ahead even when planning one day)
        if not s['sub']['due'] or s['sub']['due'] < start:
            continue
        n = min(400, M.day_diff(start, s['sub']['due']) + 1)
        a = [sub_cap(s, info(i)) for i in range(n)]
        for i in range(len(a) - 2, -1, -1):
            a[i] += a[i + 1]
        s['ahead'] = a

    def roomy(s, i):
        m = 0
        for j in range(i, i + 14):
            d = info(j)
            if d['dow'] in s['sub']['days'] and day_cap(d) >= 600:
                m = max(m, min(d['maxSlot'] * 60, day_cap(d), s['sub']['cap'] * 66 if s['sub']['cap'] else math.inf))
        return m
    out = []
    i = 0
    horizon = min(days, 14) if cfg['self'] else 0       # self study goes on after the courses are done: plan two weeks of it
    while i < days and (any(s['q'] for s in live) or i < horizon):
        di = info(i)
        day = {'k': di['k'], 'off': di['off'], 'target': di['target'], 'free': di['usable'], 'sessions': [], 'room': 0, 'alloc': {}}
        out.append(day)
        i0, i = i, i + 1
        if di['off'] or not di['slots']:
            continue
        rev_len = review if (i0 == 0 and review is not None) else rv.get(di['k'], 0)
        room0 = min(di['target'], di['usable'])
        rev_s = rev_len if (rev_len and room0 >= rev_len + 900) else 0
        room0 -= rev_s
        self_s = 0 if (i0 == 0 and self_done) else self_of(di, rev_s)
        room0 -= self_s
        if room0 < 600 and not rev_s and not self_s:
            continue
        el = [s for s in live if s['q'] and di['dow'] in s['sub']['days']] if room0 >= 600 else []
        for s in el:   # a part too long for every free stretch of the next two weeks is cut into parts that fit
            u, fit = s['q'][0], roomy(s, i0)
            if u and fit >= 600 and u['len'] > fit + 120:
                s['q'][0:1] = split_unit(u, math.ceil(u['len'] / max(600, min(block_s, fit))))
        # 1. deadlines: what must happen today, then earliest deadline first at its steady pace
        alloc = {s['key']: 0.0 for s in el}
        free = room0
        for s in el:
            s['crit'] = s['lost'] = False
            s['must'] = 0
        dues = sorted([s for s in el if s['sub']['due']], key=lambda s: s['sub']['due'])
        top_of, rho_of = {}, {}
        for s in dues:
            mine = min(sub_cap(s, di), room0, s['rem'])
            past = s['sub']['due'] < di['k']
            ahead = 0 if past else (s['ahead'][i0] if s.get('ahead') and i0 < len(s['ahead']) else 0)
            rho = s['rem'] / (ahead * 0.9) if ahead > 0 else 2
            s['crit'], s['lost'] = rho >= 0.85, rho >= 1
            top_of[s['key']] = min(mine, room0 * 0.6) if s['lost'] else mine
            rho_of[s['key']] = rho
            later = 0 if (past or not s.get('ahead')) else (s['ahead'][i0 + 1] if i0 + 1 < len(s['ahead']) else 0) * 0.85
            must = max(0, min(top_of[s['key']], s['rem'] - later))
            q = min(must, free)
            alloc[s['key']] = q
            free -= q
            s['must'] = q
        for s in dues:
            want = top_of[s['key']] if s['lost'] else min(top_of[s['key']], math.ceil(rho_of[s['key']] * min(sub_cap(s, di), room0) * 1.1))
            x = max(0, min(want - alloc[s['key']], free))
            alloc[s['key']] += x
            free -= x
        for s in dues:
            if s['crit'] and free > 0:
                x = max(0, min(top_of[s['key']] - alloc[s['key']], free))
                alloc[s['key']] += x
                free -= x
        # 2. what is left is shared by priority, never past a daily limit
        pool = [s for s in el if lim(s) - alloc[s['key']] > 30 and s['rem'] - alloc[s['key']] > 30]
        for _ in range(8):
            if free <= 60 or not pool:
                break
            W = sum(PRIO[s['sub']['prio']] for s in pool)
            used = 0
            for s in pool:
                give = min(free * PRIO[s['sub']['prio']] / W, lim(s) - alloc[s['key']], s['rem'] - alloc[s['key']])
                alloc[s['key']] += give
                used += give
            free -= used
            if used < 1:
                break
            pool = [s for s in pool if lim(s) - alloc[s['key']] > 30 and s['rem'] - alloc[s['key']] > 30]
        # 3. shares become owed time (saved up, so small subjects still come up every few days)
        for s in el:
            a = alloc[s['key']]
            s['share'] = a
            s['credit'] = max(-2 * block_s, min(s['credit'] + a, max(1.5 * a, (s['q'][0]['len'] if s['q'] else 0) + a, 1800)))
        # 4. on the clock
        r = plan_day(di, el, cfg, room0, {'rev': rev_s, 'self': self_s, 'selfWhen': cfg['selfWhen'], 'lv': lv if i0 == 0 else None,
                                          'pracDone': prac_done if i0 == 0 else None})
        day['sessions'], day['room'], day['alloc'] = r['sessions'], room0, {k: round(v) for k, v in alloc.items()}
        for s in el:
            x = r['st'][s['key']]
            if x['i']:
                took = s['q'][:x['i']]
                del s['q'][:x['i']]
                s['rem'] -= sum(u['len'] for u in took)
            s['credit'] = x['credit']
            if x['used']:
                s['studyDays'] += 1
            if not s['q'] and not s['finish']:
                s['finish'] = di['k']
    return {'start': start, 'days': out, 'subs': subs}


# ---------------- today (kept steady) and the days after it ----------------
def pack(s: dict, sid: str) -> dict:
    return {'id': sid, 'a': s['a'], 'b': s['b'], 's': s['s']['key'] if s.get('s') else None, 'prac': bool(s.get('prac')), 'rev': bool(s.get('rev')),
            'self': bool(s.get('self')),
            'len': s['len'], 'units': [{'vid': u['v']['id'], 'key': u['c']['key'], 'from': round(u['from']), 'to': round(u['from'] + u['vlen']),
                                        'vlen': round(u['vlen']), 'len': u['len'], 'cut': bool(u['cut']), 'est': bool(u['est'])} for u in s.get('units') or []]}


def unit_done(store: dict, u: dict) -> bool:
    v = M.find_video(store, u['vid'])
    if not v:
        return True
    if (v.get('done') or {}).get(u['key']):
        return True
    c = M.find_chapter(store, v, u['key'])
    if not c:
        return True
    return bool(u.get('cut')) and M.reach_of(v, c) >= u['to'] - 5


def removed(store: dict, s: dict) -> bool:
    """A session whose lectures were all deleted (it isn't 'done', it's gone)."""
    return bool(s.get('units')) and not any(M.find_video(store, u['vid']) for u in s['units'])


def session_done(store: dict, s: dict, today: dict | None) -> bool:
    if s.get('prac') or s.get('rev') or s.get('self'):
        return bool(((today or {}).get('marks') or {}).get(s['id']))
    return bool(s['units']) and all(unit_done(store, u) for u in s['units'])


def energy_today(store: dict, k: str) -> str:
    e = (store.get('py') or {}).get('energy') or {}
    return e.get('l') if e.get('d') == k and e.get('l') in ENERGY else 'med'


def day_sig(store: dict, k: str) -> str:
    c = cal(store)
    raw = json.dumps([store['settings'].get('coach'), energy_today(store, k), bool((store['settings'].get('offDays') or {}).get(k)),
                      (store['settings'].get('dayEdit') or {}).get(k), c.get('from'), c.get('to'), c.get('rules'), c.get('meals'), c.get('buf'),
                      store['settings'].get('sleep')],
                     sort_keys=True, default=str)
    return hashlib.sha1(raw.encode()).hexdigest()[:12]


def today_plan(store: dict, clock=None, brain=None, force: bool = False) -> dict:
    """Today's plan, made once and then kept steady; it changes only when your settings or the day change (or you re-plan)."""
    k, now = M.study_clock(store, clock)
    py = store.setdefault('py', {})
    t = py.get('today')
    sig = day_sig(store, k)
    if force or not t or t.get('date') != k or t.get('sig') != sig:
        prev = t if t and t.get('date') == k else None
        keep = [s for s in (prev or {}).get('sessions', []) if session_done(store, s, prev) and not removed(store, s)]
        past = [s for s in keep if s['b'] <= now + 1]
        early = [s for s in (prev or {}).get('early') or [] if not removed(store, s)] + [s for s in keep if s['b'] > now + 1]   # done ahead of time: that time is free again
        cfg = cfg_of(store)
        lv = energy_today(store, k)
        r = simulate(store, cfg, k, days=1, now_min=now, energy=ENERGY[lv]['f'], lv=lv,
                     review=0 if any(s.get('rev') for s in keep + early) else rev_map(store, cfg, k).get(k, 0),
                     prac_done={s['s'] for s in keep + early if s.get('prac')}, brain=brain, self_done=any(s.get('self') for s in keep + early))
        tag = hashlib.sha1(f'{k}{now}{len(keep)}{force}'.encode()).hexdigest()[:6]
        fresh = [pack(s, f'{tag}-{i}') for i, s in enumerate(r['days'][0]['sessions'] if r['days'] else [])]
        t = {'date': k, 'sig': sig, 'made': now, 'lv': lv, 'sessions': sorted(past + fresh, key=lambda s: s['a']), 'early': early,
             'marks': (prev or {}).get('marks') or {}}
        py['today'] = t
        plans = py.setdefault('plans', {})
        plan_secs = sum(s['len'] for s in t['sessions'] + early)
        old = plans.get(k) or {}
        plans[k] = {'plan': max(plan_secs, old.get('plan', 0)) if force else plan_secs, 'target': target_min(store, cfg, k) * 60,
                    'sessions': [{'id': s['id'], 'a': s['a'], 'b': s['b'], 's': s['s'], 'len': s['len'], 'rev': s['rev'], 'prac': s['prac'],
                                  'self': s.get('self', False)} for s in t['sessions']]}
        for d in list(plans):
            if d < M.add_days(k, -120):
                del plans[d]
    return t


def future(store: dict, clock=None, brain=None, today: dict | None = None) -> dict:
    """The days after today, planned from everything today's plan doesn't already hold."""
    t = today or today_plan(store, clock, brain)
    reserved = {}
    for s in t['sessions']:
        if not session_done(store, s, t):
            for u in s['units']:
                key = u['vid'] + ':' + str(u['key'])
                reserved[key] = max(reserved.get(key, 0), u['to'])
    return simulate(store, cfg_of(store), M.add_days(t['date'], 1), reserved=reserved, brain=brain)


def plan_days(store: dict, n: int, clock=None, brain=None) -> list[dict]:
    """Today plus the next days, every session packed and with its clock times."""
    t = today_plan(store, clock, brain)
    return days_from(store, t, future(store, clock, brain, t), n)


def days_from(store: dict, t: dict, f: dict, n: int) -> list[dict]:
    """The same, from today's plan and the future you already have."""
    cfg = cfg_of(store)
    by = {d['k']: d for d in f['days']}
    out = []
    for i in range(n):
        k = M.add_days(t['date'], i)
        d = by.get(k)
        tg = target_min(store, cfg, k) * 60
        off = 'off' if (store['settings'].get('offDays') or {}).get(k) else ('rest' if not tg else None)
        out.append({'k': k, 'today': i == 0, 'off': off, 'target': tg, 'free': d['free'] if d else None,
                    'sessions': t['sessions'] if i == 0 else [pack(s, f'{k}-{j}') for j, s in enumerate(d['sessions'])] if d else []})
    return out


def status(store: dict, t: dict, f: dict) -> list[dict]:
    """Each subject: what's left, when it finishes and whether its deadline holds."""
    k = t['date']
    tl, tv = {}, {}
    for s in t['sessions']:
        if s['s'] and not s.get('prac') and not session_done(store, s, t):     # lecture study left (practice isn't progress)
            tl[s['s']] = tl.get(s['s'], 0) + s['len']
            tv[s['s']] = tv.get(s['s'], 0) + sum(u['vlen'] for u in s['units'] if not unit_done(store, u))
    out = []
    for s in f['subs']:
        left, vleft = s['total'] + tl.get(s['key'], 0), s['vtotal'] + tv.get(s['key'], 0)
        done = left <= 0
        finish = s['finish'] if s['total'] > 0 else (k if tl.get(s['key']) else None)
        due = s['sub']['due']
        late = bool(due) and not done and (due < k or not finish or finish > due)
        tight = bool(due) and not late and not done and bool(finish) and M.day_diff(finish, due) <= 1
        out.append({'o': s['o'], 'key': s['key'], 'title': s['o']['title'], 'sub': s['sub'], 'left': left, 'vleft': vleft,
                    'finish': finish, 'done': done, 'due': due, 'late': late, 'tight': tight})
    return out
