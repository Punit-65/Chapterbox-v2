"""🗓 The weekly review: on Home every Sunday, and on the Coach page any day."""
from __future__ import annotations

import pandas as pd
import streamlit as st

from .. import coach as C
from .. import model as M
from .. import weekly as WK
from . import state as S
from . import widgets as W


def data(s: dict) -> dict:
    k, _ = S.today_now()
    if C.coach_on(s):
        t = S.plan_today()
        f = S.plan_future(t)
        return WK.review(s, k, C.days_from(s, t, f, 14), C.status(s, t, f))
    return WK.review(s, k)


def home_box(s: dict):
    """On Sundays, below the board: the week, open (it can be folded away)."""
    k, _ = S.today_now()
    if M.dow(k) != 0 or not s['videos']:
        return
    with st.expander('🗓 **Your week in review**', expanded=True):
        show(s, data(s))


def show(s: dict, r: dict):
    st.caption(f"{M.fmt_day(r['from'])} – {M.fmt_day(r['to'])}")
    diff = r['total'] - r['last_total']
    a, b, c, d = st.columns(4)
    a.metric('Studied', M.fmt_dur(r['total']), (('+' if diff >= 0 else '-') + M.fmt_dur(abs(diff)) + ' vs last week') if r['last_total'] or r['total'] else None)
    b.metric('Days studied', f"{r['days_studied']} of {len(r['days'])}")
    c.metric('Chapters done', r['chapters'])
    d.metric('Streak', f"{r['streak']} day{'s' if r['streak'] != 1 else ''}")
    st.bar_chart(pd.DataFrame({'Day': [f"{M.DAYS[M.dow(x['k'])]} {M.fmt_day(x['k'])}" for x in r['days']],
                               'Hours': [round(x['secs'] / 3600, 2) for x in r['days']]}), x='Day', y='Hours', height=180)
    left, right = st.columns(2)
    with left:
        st.markdown('**✅ What you studied**')
        if r['subjects']:
            st.markdown('\n'.join(f"- {W.md(x['title'])}: {M.fmt_dur(x['secs'])}" for x in r['subjects'][:8]))
        else:
            st.caption('Nothing yet this week. A fresh start is one session away.')
        if r['best']:
            st.caption(f"Best day: {M.DAYS[M.dow(r['best']['k'])]} with {M.fmt_dur(r['best']['secs'])}")
    with right:
        st.markdown('**⚠️ What slipped**')
        lines = [f"- {W.md(x['title'])}: {M.fmt_dur(x['done'])} of {M.fmt_dur(x['planned'])} planned ({M.fmt_dur(x['short'])} behind)" for x in r['behind'][:5]]
        if r['missed']:
            lines.append(f"- No study on {', '.join(M.DAYS[M.dow(x)] for x in r['missed'])}")
        lines += [f"- {W.md(x['title'])}: deadline {M.fmt_day(x['due'])} is {'tight' if x['tight'] else 'in danger'}" for x in r['late'][:4]]
        if r['reviews_due'] or r['cards_due']:
            lines.append(f"- Waiting for you: {r['reviews_due']} review{'s' if r['reviews_due'] != 1 else ''} and "
                         f"{r['cards_due']} flashcard{'s' if r['cards_due'] != 1 else ''}")
        st.markdown('\n'.join(lines) if lines else 'Nothing. You kept to the plan 🎉')
    n = r['next']
    st.markdown(f"**📆 Coming next week** ({M.fmt_day(n['from'])} – {M.fmt_day(n['to'])})")
    lines = []
    if n['subjects']:
        lines.append(f"- {n['sessions']} session{'s' if n['sessions'] != 1 else ''}, {M.fmt_dur(n['total'])} in all: "
                     + ', '.join(f"{W.md(x['title'])} {M.fmt_dur(x['secs'])}" for x in n['subjects'][:6]))
    lines += [f"- 🎯 {M.DAYS[M.dow(x['k'])]} {M.fmt_day(x['k'])}: {W.md(x['title'])}" for x in n['dates']]
    if n['reviews'] or n['cards']:
        lines.append(f"- 🔁 {n['reviews']} review{'s' if n['reviews'] != 1 else ''} and {n['cards']} flashcard{'s' if n['cards'] != 1 else ''} come due")
    if lines:
        st.markdown('\n'.join(lines))
    else:
        st.caption('Nothing planned yet. Set up the 🧭 Coach and it plans your week.' if not C.coach_on(s) else 'Nothing planned.')
