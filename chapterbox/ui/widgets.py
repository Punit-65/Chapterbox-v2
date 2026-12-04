"""Pieces several pages share: the running-session bar, coach messages, the day's timeline."""
from __future__ import annotations

import html
import re

import streamlit as st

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


@st.fragment(run_every=30)
def running_bar():
    """What you're studying right now, with a live timer."""
    run = S.running()
    if not run:
        return
    s = S.store()
    mins = int(max(0, S.now_ts() - run['start']) // 60)
    what = C.session_what(s, {'units': run.get('units') or [], 'prac': run.get('prac'), 'rev': run.get('rev'), 's': run.get('s')})
    with st.container(border=True):
        c1, c2, c3 = st.columns([6, 2, 2], vertical_alignment='center')
        c1.markdown(f"**⏱ Studying for {mins} min** · {C.subject_title(s, run.get('s')) if run.get('s') else 'Review'}  \n{what[:140]}")
        if c2.button('✓ Done', type='primary', key=f'run_done_{run["id"]}', width='stretch'):
            st.session_state.ask_rating = True
            st.rerun()
        if c3.button('✕ Cancel', key=f'run_cancel_{run["id"]}', width='stretch'):
            S.cancel_session()
            st.rerun()


def rating_box():
    """After ✓ Done: how was it? (the hard-chapter model learns from this)."""
    if not st.session_state.get('ask_rating') or not S.running():
        return
    run = S.running()
    with st.container(border=True):
        st.markdown('**How was it?** Your answer teaches the hard-chapter predictor and brings hard parts back for review.')
        cols = st.columns(4)
        choice = None
        for i, (r, label) in enumerate([(1, '😀 Easy'), (2, '😐 OK'), (3, '😵 Hard'), (None, 'Skip')]):
            if cols[i].button(label, key=f'rate_{run["id"]}_{i}', width='stretch'):
                choice = ('set', r)
        if choice:
            S.finish_session(rating=choice[1])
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
                    S.start_session(x['id'])
                    st.switch_page(st.session_state.pages['watch'])
    if sl:
        bed = sl['bed'][dw]
        st.caption((f"🌙 Wind down from {M.fmt_clock(bed - sl['wind'])} · " if sl['wind'] else '') + f"😴 Sleep · {M.fmt_clock(bed)}")
