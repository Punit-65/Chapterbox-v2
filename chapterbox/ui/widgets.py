"""Pieces several pages share: the running-session bar, coach messages, the day's timeline."""
from __future__ import annotations

import html
import re

import streamlit as st

from .. import ai as AI
from .. import coach as C
from .. import model as M
from . import state as S

COLORS = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767']


def md(text) -> str:
    """A title shown inside markdown that allows HTML: '<stdio.h>' stays text, *, _, $ (maths), [ ] stay plain characters,
    and a line starting with "1." or "#" doesn't turn into a list or a heading."""
    t = re.sub(r'([\\`*_{}\[\]~$|])', r'\\\1', html.escape(str(text or ''), quote=False))
    return re.sub(r'^(\s*)([#+-]|\d+(?=[.)]))', lambda m: m.group(1) + (m.group(2) + '\\' if m.group(2)[0].isdigit() else '\\' + m.group(2)), t)


def color_of(key: str | None) -> str:
    if not key:
        return '#8a8a8a'
    keys = [M.owner_key(o) for o in M.owners(S.store())]
    return COLORS[keys.index(key) % len(COLORS)] if key in keys else '#8a8a8a'


def dot(key: str | None) -> str:
    return f'<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:{color_of(key)};margin-right:6px"></span>'


def run_what(s: dict, run: dict) -> str:
    """What a running session is about, in a line."""
    if run.get('self') and run.get('free') and not run.get('units'):
        return M.KINDS.get(run.get('kind'), '') + (' · ' + C.subject_title(s, run['s']) if run.get('s') else ' · on my own')
    return C.session_what(s, {'units': run.get('units') or [], 'prac': run.get('prac'), 'rev': run.get('rev'), 's': run.get('s'),
                              'self': run.get('self') and not run.get('units')})


@st.fragment(run_every=30)
def running_bar():
    """What you're studying right now, with a live timer."""
    run = S.running()
    if not run:
        return
    s = S.store()
    secs = max(0, S.now_ts() - run['start'])
    mins = int(secs // 60)
    what = run_what(s, run)
    goal = run.get('goal') or 0
    if goal:          # 🌱 the small first goal: done means done, and going on is a bonus
        what += f"  \n🌱 {M.fmt_min(goal / 60)}: " + ('done! Stop here or keep going, both count.' if secs >= goal else f"{max(1, int((goal - secs) // 60) + 1)} min to go, that's all you promised.")
    who = C.subject_title(s, run.get('s')) if run.get('s') else 'Review' if run.get('rev') else '📖 Self study'
    with st.container(border=True):
        c1, c2, c3 = st.columns([6, 2, 2], vertical_alignment='center')
        c1.markdown(f"**⏱ Studying for {mins} min** · {md(who)}  \n{md(what[:200]) if not goal else what[:240]}")
        if c2.button('✓ Done', type='primary', key=f'run_done_{run["id"]}', width='stretch'):
            st.session_state.ask_rating = True
            st.rerun()
        if c3.button('✕ Cancel', key=f'run_cancel_{run["id"]}', width='stretch'):
            S.cancel_session()
            st.rerun()


def rating_box():
    """After ✓ Done on a lecture: how much of its video you really watched (only that counts, the rest stays to do), the
    minutes to count (fix them if the timer kept running while you were away) and how it was (the hard-chapter model
    learns from this). Study without a video gets a short form instead."""
    if not st.session_state.get('ask_rating') or not S.running():
        return
    run = S.running()
    if run.get('self') or run.get('prac') or run.get('rev'):
        finish_box(run)
        return
    with st.container(border=True):
        prog = S.run_progress(S.store(), run)
        if prog:
            st.markdown('✅ You watched all of its video.' if prog['all'] else
                        f"▶ You watched {M.fmt(prog['watched'])} of its {M.fmt(prog['planned'])} of video. Only that counts: the rest stays to do.")
        sug = S.suggest_minutes(run, S.now_ts())
        first = st.session_state.setdefault(f'rate_min0_{run["id"]}', sug['minutes'])
        mins = st.number_input('Minutes to count (the time you really studied)', 1, 600, first, key=f'rate_min_{run["id"]}')
        if sug['capped']:
            st.caption(f"The timer ran {M.fmt_dur(S.now_ts() - run['start'])} but the video played only {M.fmt_dur(sug['played'] or 0)}, "
                       f"so this counts {M.fmt_min(first)}. Change it if you really studied longer.")
        st.markdown('**How was it?** Your answer teaches the hard-chapter predictor and brings hard parts back for review.')
        cols = st.columns(4)
        choice = None
        for i, (r, label) in enumerate([(1, '😀 Easy'), (2, '😐 OK'), (3, '😵 Hard'), (None, 'Skip')]):
            if cols[i].button(label, key=f'rate_{run["id"]}_{i}', width='stretch'):
                choice = ('set', r)
        if choice:
            # the clock's own time, unless you changed it or the timer ran far longer than the video played
            S.finish_session(rating=choice[1], minutes=mins if mins != first or sug['capped'] else None)
            st.session_state.ask_rating = False
            st.rerun()


def messages(msgs: list[dict], n: int = 6, key: str = 'm'):
    if not msgs:
        return
    with st.container(border=True):
        st.markdown('**🧭 Coach says**')
        for i, m in enumerate(msgs[:n]):
            cols = st.columns([1, 14, 5] if m['acts'] else [1, 19], vertical_alignment='center')
            cols[0].markdown(f"<div style='font-size:20px'>{m['icon']}</div>", unsafe_allow_html=True)
            cols[1].markdown(m['text'])
            if m['acts']:
                with cols[2]:
                    for j, (label, act) in enumerate(m['acts']):
                        if st.button(label, key=f'{key}_{i}_{j}', type='primary' if act.startswith('go:') else 'secondary', width='stretch'):
                            S.coach_action(act)
                            st.rerun()


def day_timeline(day: dict, t: dict | None, now: int | None, key: str):
    """A day's sessions on the clock, with your commitments and meals in between."""
    s = S.store()
    cfg = C.cfg_of(s)
    frm, to = C.day_hours(s, day['k'])
    end = to if to > frm else to + 1440
    evs = [e for e in C.busy_on(s, day['k']) if e['b'] > frm and e['a'] < end]
    evs = [e for e in evs if not any(f is not e and not f.get('meal') and f['a'] <= e['a'] and f['b'] >= e['b'] and f['b'] - f['a'] > e['b'] - e['a'] for f in evs)]
    floor = now if now is not None else -1440
    evs = [e for e in evs if e['b'] > floor]
    items = sorted([('s', x['a'], x) for x in day['sessions']] + [('e', e['a'], e) for e in evs], key=lambda x: (x[1], x[0] == 's'))
    first_next = True
    prev_end, prev_busy = (now, False) if now is not None else (None, False)
    sl, dw = M.sleep_of(s), M.dow(day['k'])
    if sl and (now is None or now < sl['wake'][dw] + sl['ready']):
        st.caption(f"☀️ Wake up · {M.fmt_clock(sl['wake'][dw])}" + (f" · first study from {M.fmt_clock(sl['wake'][dw] + sl['ready'])}" if sl['ready'] else ''))
    for kind, _, x in items:
        if kind == 'e':
            icon = '🍽' if x.get('meal') else '📌' if x.get('mine') else '🗓'
            st.caption(f"{icon} {x['t']} · {M.fmt_clock(x['a'])} – {M.fmt_clock(x['b'])}")
            prev_end, prev_busy = max(prev_end or 0, x['b'], floor), True
            continue
        if prev_end is not None and x['a'] - prev_end >= 5 and (not prev_busy or x['a'] - prev_end > cfg['longBrk'] + 5):
            g = x['a'] - prev_end
            st.caption(f"{'☕ Break' if g <= cfg['brk'] + 3 else '🚶 Long break' if g <= cfg['longBrk'] + 5 else '🕊 Free time'} · {M.fmt_min(g)}")
        prev_end, prev_busy = max(x['b'], floor), False
        state = C.session_state(s, x, t, now) if (t is not None and now is not None) else 'plan'
        is_next = state == 'next' and first_next
        if state in ('next', 'now'):
            first_next = False
        vid = sum(u['vlen'] for u in x['units'])
        with st.container(border=state in ('now',) or is_next):
            c1, c2, c3 = st.columns([3, 10, 3], vertical_alignment='center')
            tag = {'done': '✅', 'missed': '⚠️ missed', 'now': '▶ now'}.get(state, '')
            c1.markdown(f"**{M.fmt_clock(x['a'])}** – {M.fmt_clock(x['b'])}  \n<span style='font-size:12px;opacity:.8'>{tag}</span>", unsafe_allow_html=True)
            name = C.session_name(s, x)
            what = C.session_what(s, x)
            meta = M.fmt_dur(x['len']) if (x.get('rev') or x.get('prac')) else f"{M.fmt(vid)} of video · {M.fmt_dur(x['len'])} of study"
            strike = '~~' if state == 'done' else ''
            c2.markdown(f"{dot(x['s'])}**{strike}{md(name)}{strike}**  \n{md(what)}  \n<span style='font-size:12px;opacity:.75'>{meta}</span>", unsafe_allow_html=True)
            if state in ('next', 'now', 'missed'):
                running = S.running()
                if running and running['id'] == x['id']:
                    c3.markdown('⏱ **studying**')
                elif c3.button('▶ Start', key=f'{key}_{x["id"]}', type='primary' if (state == 'now' or is_next) else 'secondary', width='stretch'):
                    S.go_session(x['id'])
    if sl:
        bed = sl['bed'][dw]
        st.caption((f"🌙 Wind down from {M.fmt_clock(bed - sl['wind'])} · " if sl['wind'] else '') + f"😴 Sleep · {M.fmt_clock(bed)}")


def finish_box(run: dict):
    """✓ Done on self study: how long (fix a timer you forgot), what you did, a note; for a topic of your own material,
    whether you finished it and how it was; for a planned session (practice, reviews, self study), whether you finished it
    (one you didn't stays on today's plan)."""
    rid = run['id']
    mins = int(max(1, round((S.now_ts() - run['start']) / 60)))
    topic = bool(run.get('units'))
    plan = 0 if topic or run.get('free') else int(run.get('len') or 0)          # a planned session of the coach: its length
    with st.container(border=True):
        st.markdown('**✓ Nice work! What did you do?**')
        a, b = st.columns(2)
        m = a.number_input('Minutes', 1, 600, value=min(600, mins), key=f'fin_m_{rid}', help='Forgot to stop the timer? Put the real time here.')
        kinds = list(M.KINDS)
        kind = b.selectbox('What you did', kinds, index=kinds.index(run.get('kind')) if run.get('kind') in kinds else len(kinds) - 1,
                           format_func=M.KINDS.get, key=f'fin_k_{rid}')
        note = st.text_input('Note (optional)', key=f'fin_n_{rid}', placeholder='e.g. solved Q1–Q12 of exercise 4.2')
        partial, rating = False, None
        if topic or plan:
            c, d = st.columns(2)
            # until you pick, one you studied for well under half its planned time counts as not finished yet
            planned = sum(max(0, u['to'] - u['from']) for u in run['units']) if topic else plan
            pk = f'fin_p_{rid}'
            if not st.session_state.get(f'{pk}_picked'):
                st.session_state[pk] = 'part' if planned > 0 and m * 60 < planned / 2 else 'done'
            partial = c.segmented_control('The topic' if topic else 'This session', ['done', 'part'],
                                          format_func={'done': '✓ Finished', 'part': '◐ Not finished yet'}.get,
                                          key=pk, required=True, on_change=lambda: st.session_state.update({f'{pk}_picked': True})) == 'part'
            if topic:
                face = d.segmented_control('How was it?', ['😀 Easy', '😐 OK', '😵 Hard'], key=f'fin_r_{rid}')
                rating = {'😀 Easy': 1, '😐 OK': 2, '😵 Hard': 3}.get(face)
        x, y = st.columns(2)
        if x.button('💾 Save', type='primary', key=f'fin_save_{rid}', width='stretch'):
            S.finish_session(rating=rating, minutes=m, note=note, kind=kind, partial=partial)
            st.session_state.ask_rating = False
            st.rerun()
        if y.button('← Keep going', key=f'fin_back_{rid}', width='stretch'):
            st.session_state.ask_rating = False
            st.rerun()


def cards_panel(v: dict, c: dict, key: str, notes: str = ''):
    """🃏 Flashcards for a chapter or a topic: the cards, a new one, cards from your notes (Q:/A: lines or term :: meaning),
    and practising them (on the 📖 Self study page)."""
    s = S.store()
    k = S.today_now()[0]
    cards = M.cards_for(s, v, c['key'])
    for x in cards:
        a, b = st.columns([12, 1], vertical_alignment='center')
        a.markdown(f"**{md(x['q'])}**  \n{md(x['a'])}")
        if b.button('🗑', key=f"{key}_del_{x['id']}", help='Delete this card'):
            s['cards'] = [y for y in s.get('cards') or [] if y is not x]
            S.save('🗑 Card deleted')
            st.rerun()
    if not cards:
        st.caption('No cards here yet.')
    with st.form(f'{key}_new', clear_on_submit=True, border=False):
        q = st.text_input('Question (front)', placeholder='Question (front)', label_visibility='collapsed')
        ans = st.text_area('Answer (back)', placeholder='Answer (back)', height=68, label_visibility='collapsed')
        if st.form_submit_button('➕ Add card'):
            if q.strip() and ans.strip():
                M.add_cards(s, v, c['key'], [{'q': q, 'a': ans}], 'you', k, int(S.now_ts() * 1000))
                S.save('🃏 Card added')
                st.rerun()
            else:
                st.warning('Write a question and an answer')
    a, b = st.columns(2)
    if a.button('📝 Make cards from my notes', key=f'{key}_notes', width='stretch',
                help='Lines in your notes like "Q: …" with "A: …" on the next line, or "term :: meaning"'):
        found = M.cards_from_notes(notes)
        n = M.add_cards(s, v, c['key'], found, 'notes', k, int(S.now_ts() * 1000))
        if n:
            S.save(f"🃏 Made {n} card{'s' if n > 1 else ''} from your notes")
            st.rerun()
        else:
            st.toast('Those cards are already here' if found else 'No "Q: … / A: …" or "term :: meaning" lines in your notes yet')
    if cards and b.button(f'▶ Practise these ({len(cards)})', key=f'{key}_rev', width='stretch'):
        start_review([x['id'] for x in cards])
        st.switch_page(st.session_state.pages['self'])


def quiz_panel(v: dict, c: dict, chs: list[dict], notes: str = ''):
    """🧠 Claude asks a few questions about this chapter (only when the app has an Anthropic API key). Answer them here, and keep
    the ones worth remembering as 🃏 flashcards. The questions last until you leave the app; the cards are saved."""
    key = S.ai_key()
    if not key:
        return
    s = S.store()
    qk = f"quiz_{v['id']}_{c['key']}"
    qz = st.session_state.get(qk)
    tx = S.transcripts().get(v['ytId'])
    said = AI.transcript_between(tx, c['start'], c.get('end')) if tx else ''
    with st.expander('🧠 Quiz me on this chapter', expanded=bool(qz)):
        if not qz:
            src = ('what is said in it (from its subtitles)' if said else
                   'its title' + (' and your notes' if notes.strip() else '') + '. Grab the lecture with the 📥 bookmark first and I can use what is said in it')
            st.caption(f'Claude writes 5 questions on this chapter from {src}.')
            if not said and not notes.strip() and AI.PART_RE.match(c['title']):
                st.caption('⚠️ This part has no name and no notes yet, so the questions can only follow the lecture\'s title.')
        if st.button('↻ New questions' if qz else '🧠 Make 5 questions', key=f'{qk}_go', width='stretch'):
            try:
                with st.spinner('Claude is writing questions…'):
                    qs = AI.quiz(key, M.owner_of(s, v)['title'], v['title'], c['title'], [x['title'] for x in chs if x is not c], notes, said)
                st.session_state[qk] = {'gen': (qz or {}).get('gen', 0) + 1, 'qs': qs}
                st.rerun()
            except AI.AIError as e:
                st.error(f'🧠 {e}')
        if not qz:
            return
        missed = []
        answered = 0
        for i, x in enumerate(qz['qs']):
            st.markdown(f"**{i + 1}. {md(x['q'])}**")
            pick = st.radio(f'Question {i + 1}', range(len(x['choices'])), index=None, key=f"{qk}_{qz['gen']}_{i}",
                            format_func=lambda j, x=x: x['choices'][j], label_visibility='collapsed')
            if pick is None:
                continue
            answered += 1
            why = f" {md(x['why'])}" if x.get('why') else ''
            if pick == x['answer']:
                st.success('✅ Right.' + why)
            else:
                missed.append(x)
                st.error(f"❌ It's **{md(x['choices'][x['answer']])}**." + why)
        if answered:
            st.caption(f'{answered - len(missed)} of {answered} right' + (f" · {len(qz['qs']) - answered} to go" if answered < len(qz['qs']) else ''))
        a, b = st.columns(2)
        k, now = S.today_now()[0], int(S.now_ts() * 1000)
        if a.button('🃏 Keep the ones I missed as flashcards', key=f'{qk}_miss', width='stretch', disabled=not missed):
            n = M.add_cards(s, v, c['key'], [AI.as_card(x) for x in missed], 'ai', k, now)
            if n:
                S.save(f"🃏 Made {n} card{'s' if n != 1 else ''}")
                st.rerun()
            st.toast('Those cards are already here')
        if b.button('🃏 Keep all as flashcards', key=f'{qk}_all', width='stretch'):
            n = M.add_cards(s, v, c['key'], [AI.as_card(x) for x in qz['qs']], 'ai', k, now)
            if n:
                S.save(f"🃏 Made {n} card{'s' if n != 1 else ''}")
                st.rerun()
            st.toast('Those cards are already here')


def start_review(ids: list[str]):
    """Start going through flashcards (shown on the 📖 Self study page)."""
    st.session_state.fc = {'q': list(ids), 'i': 0, 'flip': False, 'n': 0, 'again': {}} if ids else None
