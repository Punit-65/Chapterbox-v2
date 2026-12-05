"""🏠 Home: today at a glance."""
from __future__ import annotations

import streamlit as st

from .. import coach as C
from .. import model as M
from . import state as S
from . import widgets as W


def page():
    s = S.store()
    k, now = S.today_now()
    hour = S.clock().hour
    st.title(['Good morning', 'Good afternoon', 'Good evening'][0 if hour < 12 else 1 if hour < 17 else 2] + '! 👋')
    if not s['videos']:
        st.info('Add your first YouTube lecture or playlist in **📚 Courses** (or import your ChapterBox backup there), '
                'or your own book, notes or topic list in **📖 Self study**.')
        a, b = st.columns(2)
        if a.button('📚 Go to Courses', type='primary', width='stretch'):
            st.switch_page(st.session_state.pages['courses'])
        if b.button('📖 Go to Self study', width='stretch'):
            st.switch_page(st.session_state.pages['self'])
        return
    W.running_bar()
    W.rating_box()
    on = C.coach_on(s)
    cfg = C.cfg_of(s)
    goal = (C.target_min(s, cfg, k) if on else (s['settings'].get('goal') or 60)) * 60
    done = M.studied(s['stats'].get(k))
    c1, c2, c3 = st.columns(3)
    c1.metric("Today's study", M.fmt_dur(done), f'goal {M.fmt_dur(goal)}' if goal else 'rest day', delta_color='off')
    c2.metric('Streak', f'🔥 {M.streak(s, k)} days')
    c3.metric('Studied in total', M.fmt_dur(sum(M.studied(x) for x in s['stats'].values())))
    if goal:
        st.progress(min(1.0, done / goal))
    if not on:
        with st.container(border=True):
            st.markdown('🧭 **Let the coach plan your week.** It fits all your courses into your real free time, learns your pace and best hours, and tells you each day what to do.')
            if st.button('Set up my coach', type='primary'):
                st.session_state.show_setup = True
                st.switch_page(st.session_state.pages['coach'])
    else:
        t = S.plan_today()
        f = S.plan_future(t)
        ss = t['sessions'] + (t.get('early') or [])
        dn = [x for x in ss if x in (t.get('early') or []) or C.session_done(s, x, t)]
        st.subheader('🧭 Today with your coach')
        st.caption(f"{len(dn)} of {len(ss)} sessions · {M.fmt_dur(sum(x['len'] for x in dn))} of {M.fmt_dur(sum(x['len'] for x in ss))}")
        nxt = next((x for x in t['sessions'] if not C.session_done(s, x, t) and x['b'] > now), None)
        if nxt and not S.running():
            with st.container(border=True):
                a, b = st.columns([7, 3], vertical_alignment='center')
                a.markdown(f"{'Now' if nxt['a'] <= now else 'Next'} · **{M.fmt_clock(nxt['a'])} – {M.fmt_clock(nxt['b'])}**  \n{W.dot(nxt['s'])}**{W.md(C.session_name(s, nxt))}**  \n{W.md(C.session_what(s, nxt))}", unsafe_allow_html=True)
                if b.button('▶ Start', type='primary', width='stretch', key='home_start'):
                    S.go_session(nxt['id'])
        msgs = [m for m in C.messages(s, t, f, now, S.forecast(t, f)) if not any(a.startswith('go:') for _, a in m['acts'])]
        W.messages(msgs, 3, key='home')
    due = M.due_reviews(s, k)
    if due:
        with st.expander(f'🔁 {len(due)} review{"s" if len(due) > 1 else ""} due today: read your notes or skim at 2×', expanded=False):
            for i, (v, c, r) in enumerate(due[:15]):
                a, b2, c3 = st.columns([8, 2, 2], vertical_alignment='center')
                o = M.owner_of(s, v)
                a.markdown(f"**{c['title']}** · {o['title']}" + (f"  \n📝 {(v.get('notes') or {}).get(c['key'], '')[:120]}" if (v.get('notes') or {}).get(c['key']) else ''))
                if b2.button('✓ Remembered', key=f'rok{i}', width='stretch'):
                    res = M.reviewed(v, c['key'], True, k)
                    S.save('🏆 Learned for good' if res == 'done' else f'✓ Next review in {res} days')
                    st.rerun()
                if c3.button('↺ Again', key=f'rno{i}', width='stretch'):
                    M.reviewed(v, c['key'], False, k)
                    S.save('↺ It comes back tomorrow')
                    st.rerun()
    self_card(s, k)
    last = M.find_video(s, s.get('currentId')) if s.get('currentId') else None
    if last and not M.is_self(last):
        nxt_c = next((c for c in M.chapters(s, last) if not last['done'].get(c['key'])), None)
        if nxt_c:
            with st.container(border=True):
                a, b = st.columns([7, 3], vertical_alignment='center')
                a.markdown(f"Continue watching · **{W.md(last['title'])}**  \n{W.md(str(nxt_c['idx'] + 1) + '. ' + nxt_c['title'])}")
                if b.button('▶ Continue', width='stretch'):
                    S.select_unit(last['id'], nxt_c['key'], int(M.reach_of(last, nxt_c)), play=True)
                    st.switch_page(st.session_state.pages['watch'])


def self_card(s, k):
    """📖 A way into studying without a video, with today's self-study time and the flashcards that are due."""
    if S.running():
        return
    sd = s['stats'].get(k) or {}
    dc = len(M.due_cards(s, k))
    with st.container(border=True):
        a, b = st.columns([7, 3], vertical_alignment='center')
        a.markdown(f"📖 **Self study** · {M.fmt_dur(sd.get('ss', 0))} today" + (f" · 🃏 {dc} card{'s' if dc != 1 else ''} due" if dc else '') +
                   "  \n<span style='font-size:13px;opacity:.8'>Books, notes, solving questions, flashcards: time it there, it all counts.</span>",
                   unsafe_allow_html=True)
        if b.button('📖 Study on my own', width='stretch', key='home_self'):
            st.switch_page(st.session_state.pages['self'])
