"""🧭 Coach: today on the clock, the next days, deadlines with their chances, and fixes. Setting it up lives in coach_setup."""
from __future__ import annotations

import datetime as dt
import io

import pandas as pd
import streamlit as st

from .. import coach as C
from .. import model as M
from .. import weekly as WK
from . import coach_setup as CS
from . import state as S
from . import week_review as WR
from . import widgets as W

PRIO_LABEL = {3: 'High', 2: 'Normal', 1: 'Low'}


# ---------------- the page ----------------
def page():
    s = S.store()
    W.running_bar()
    W.rating_box()
    head, btn = st.columns([5, 2], vertical_alignment='bottom')
    head.title('🧭 Coach')
    if not s['videos']:
        st.info('Add a course in 📚 Courses first. Then the coach can plan it.')
        return
    if not C.coach_on(s) or st.session_state.get('show_setup'):
        CS.setup(s)
        return
    if btn.button('⚙ Settings', width='stretch', help='Sleep, your week, study time, subjects'):
        st.session_state.show_setup = True
        st.rerun()
    k, now = S.today_now()
    t = S.plan_today()
    f = S.plan_future(t)
    fc = S.forecast(t, f)
    days28 = C.days_from(s, t, f, 28)
    if st.session_state.get('fix'):
        fix_panel(s, st.session_state.fix)
    W.messages(C.messages(s, t, f, now, fc), 4, key='coach')
    tab_today, tab_days, tab_dead, tab_week = st.tabs(['📍 Today', '📆 Next days', '🎯 Deadlines', '🗓 Week review'])
    with tab_today:
        today(s, t, k, now)
    with tab_days:
        next7(s, days28[:7])
        week(s, days28, now)
    with tab_dead:
        subjects_table(s, t, f, fc)
    with tab_week:
        WR.show(s, WK.review(s, k, C.days_from(s, t, f, 14), C.status(s, t, f)))


def today(s, t, k, now):
    lv = C.energy_today(s, k)
    if C.target_min(s, C.cfg_of(s), k) and not (s['settings'].get('offDays') or {}).get(k):
        e = st.segmented_control('How is your energy today?', list(C.ENERGY), default=lv, format_func=lambda x: f"{C.ENERGY[x]['i']} {C.ENERGY[x]['n']}", key='energy')
        if e and e != lv:
            s['py']['energy'] = {'d': k, 'l': e}
            S.save(f"{C.ENERGY[e]['i']} Today is planned as {C.ENERGY[e]['t']}")
            st.rerun()
    ss = t['sessions']
    dn = [x for x in ss if C.session_done(s, x, t)] + (t.get('early') or [])
    tot = sum(x['len'] for x in ss + (t.get('early') or []))
    st.subheader(f"Today · {M.DAYS[M.dow(k)]} {M.fmt_day(k)}")
    st.caption(f"{len(dn)} of {len(ss) + len(t.get('early') or [])} sessions · {M.fmt_dur(sum(x['len'] for x in dn))} of {M.fmt_dur(tot)} · target {M.fmt_min(C.target_min(s, C.cfg_of(s), k))}")
    if tot:
        st.progress(min(1.0, sum(x['len'] for x in dn) / tot))
    for x in t.get('early') or []:
        st.markdown(f"✅ ~~{C.session_name(s, x)}~~ · done early")
    if ss:
        W.day_timeline({'k': k, 'sessions': ss}, t, now, key='today')
    else:
        st.caption('🏖 Day off.' if (s['settings'].get('offDays') or {}).get(k) else '😌 Rest day.' if not C.target_min(s, C.cfg_of(s), k) else 'No sessions left for today.')
    tools(s, k)


def subjects_table(s, t, f, fc):
    st.subheader('🎯 Subjects & deadlines')
    rows = []
    for x in C.status(s, t, f):
        p = (fc.get('subjects') or {}).get(x['key'], {})
        chance = p.get('p_on_time')
        state = '✅ done' if x['done'] else ('⚠️ ' + ('deadline passed' if x['due'] < t['date'] else f"{M.day_diff(x['due'], x['finish'])} days late" if x['finish'] else 'too late')) if x['late'] \
            else '⏳ just in time' if x['tight'] else '✅ on time' if x['due'] else ''
        rows.append({'Subject': x['title'], 'Video left': M.fmt_dur(x['vleft']) if not x['done'] else '–', 'Study left': M.fmt_dur(x['left']) if not x['done'] else '–',
                     'Priority': PRIO_LABEL[x['sub']['prio']], 'Deadline': M.fmt_day(x['due']) if x['due'] else '–',
                     'Plan finishes': (M.fmt_day(x['finish']) if x['finish'] else 'over a year') if not x['done'] else '–',
                     'Status': state, '🤖 Chance on time': chance if (chance is not None and not x['done']) else None,
                     '🤖 Likely finish': M.fmt_day(p['p50']) if p.get('p50') and not x['done'] else '–', '_key': x['key'], '_late': x['late']})
    if not rows:
        return
    df = pd.DataFrame(rows)
    st.dataframe(df.drop(columns=['_key', '_late']), hide_index=True, width='stretch',
                 column_config={'🤖 Chance on time': st.column_config.ProgressColumn('🤖 Chance on time', min_value=0, max_value=1, format='percent',
                                                                                  help='From your real day-to-day habits: how often you do what is planned')})
    st.caption(f"🤖 Chances come from {fc.get('n', 0)} days of your history ({'your plans' if fc.get('source') == 'plans' else 'your daily targets' if fc.get('source') == 'targets' else 'a starting guess until there is history'}): "
               f"you usually do about **{round(fc.get('adherence', 0.8) * 100)}%** of a day's plan.")
    late = [r for r in rows if r['_late'] or ((r['🤖 Chance on time'] is not None) and r['🤖 Chance on time'] < 0.6 and r['Deadline'] != '–')]
    if late:
        cols = st.columns(min(4, len(late)))
        for col, r in zip(cols, late):
            if col.button(f"🛠 Fix {r['Subject'][:28]}", key=f"fix_{r['_key']}", width='stretch'):
                st.session_state.fix = r['_key']
                st.rerun()


def fix_panel(s, key):
    o = M.find_owner(s, key)
    if not o:
        st.session_state.fix = None
        return
    with st.container(border=True):
        with st.spinner('Working out your options…'):
            res = C.fix_options(s, key, S.clock(), S.brain())
        st.markdown(f"**🛠 {o['title']}** · deadline **{M.fmt_day(res['due']) if res['due'] else '–'}** · at this pace it finishes **{M.fmt_day(res['finish']) if res['finish'] else 'more than a year from now'}**")
        for i, op in enumerate(res['options']):
            a, b = st.columns([8, 2], vertical_alignment='center')
            others = ', '.join(C.subject_title(s, x) for x in op['others'])
            a.markdown(f"**{op['label']}** · " + (f"✅ finishes {M.fmt_day(op['finish'])}, on time" if op['ok'] else (f"⚠️ finishes {M.fmt_day(op['finish'])}: better, still late" if op['finish'] else '⚠️ still late')) +
                       (f' · makes {others} late' if others else ''))
            if b.button('Apply', key=f'fixop_{i}', type='primary' if op['ok'] and not others else 'secondary', width='stretch'):
                s['settings']['coach'] = op['coach']
                st.session_state.fix = None
                S.plan_today(force=True)
                S.save('🛠 Done. Your plan is updated')
                st.rerun()
        if not res['options']:
            st.info('Nothing simple fixes it. Try a later deadline or more study time in ⚙ Coach settings.')
        if st.button('Close', key='fix_close'):
            st.session_state.fix = None
            st.rerun()


def next7(s, days):
    st.subheader('📆 Next 7 days')
    subj: dict[str, list] = {}
    for i, d in enumerate(days):
        for x in d['sessions']:
            name = '🔁 Review & flashcards' if x.get('rev') else '📖 Self study' if x.get('self') else C.subject_title(s, x['s'])
            subj.setdefault(name, [0] * 7)[i] += x['len']
    cols = [('Today' if i == 0 else M.DAYS[M.dow(d['k'])]) + ' ' + M.fmt_day(d['k']) + (' (off)' if d['off'] == 'off' else ' (rest)' if d['off'] == 'rest' else '') for i, d in enumerate(days)]
    rows = [{'Subject': n, **{c: (M.fmt_min(v[i] / 60) if v[i] else '–') for i, c in enumerate(cols)}, 'Total': M.fmt_min(sum(v) / 60)} for n, v in subj.items()]
    tot = [sum(x['len'] for x in d['sessions']) for d in days]
    rows.append({'Subject': 'Total study', **{c: (M.fmt_min(tot[i] / 60) if tot[i] else '–') for i, c in enumerate(cols)}, 'Total': M.fmt_min(sum(tot) / 60)})
    st.dataframe(pd.DataFrame(rows), hide_index=True, width='stretch')


def week(s, days28, now):
    st.subheader('📋 Week timetable')
    ics, n = C.ics(s, days28, now)
    st.download_button('📲 Add the next 4 weeks to my phone calendar (.ics)', ics, file_name='chapterbox-coach.ics', mime='text/calendar', width='stretch', disabled=not n)
    with st.container():
        w = st.segmented_control('Week', [0, 1, 2, 3], default=0, format_func=lambda x: ['This week', 'Next week', 'In 2 weeks', 'In 3 weeks'][x], key='week_sel') or 0
        days = days28[7 * w:7 * (w + 1)]
        rows = C.week_rows(s, days)
        if not rows:
            st.caption('Nothing planned in this week.')
            return
        df = pd.DataFrame(rows)
        show = df[['Date', 'Day', 'Start', 'End', 'Subject', 'What to study', 'Video', 'Study time']].copy()
        show['Date'] = [M.fmt_day(x) for x in show['Date']]
        st.dataframe(show, hide_index=True, width='stretch', height=min(600, 38 * (len(show) + 1)))
        per_day = df.groupby('Date').agg(video=('_video_s', 'sum'), study=('_study_s', 'sum')).reset_index()
        per_sub = df.groupby('Subject').agg(video=('_video_s', 'sum'), study=('_study_s', 'sum')).reset_index()
        tot = per_sub['study'].sum()
        c1, c2 = st.columns(2)
        c1.dataframe(pd.DataFrame({'Day': [M.DAYS[M.dow(x)] + ' ' + M.fmt_day(x) for x in per_day['Date']], 'Video': [M.fmt(x) for x in per_day['video']],
                                   'Study time': [M.fmt(x) for x in per_day['study']]}), hide_index=True, width='stretch')
        c2.dataframe(pd.DataFrame({'Subject': per_sub['Subject'], 'Video': [M.fmt(x) if x else '–' for x in per_sub['video']], 'Study time': [M.fmt(x) for x in per_sub['study']],
                                   'Share': [f'{round(x / tot * 100)}%' if tot else '–' for x in per_sub['study']]}), hide_index=True, width='stretch')
        st.caption(f"Week total: **{M.fmt(df['_video_s'].sum())}** of video · **{M.fmt(df['_study_s'].sum())}** of study. Study time = video × your pace (pausing, notes), plus practice.")
        out = show.copy()
        out['Date'] = df['Date']
        d1, d2 = st.columns(2)
        d1.download_button('⬇️ CSV', out.to_csv(index=False), file_name='chapterbox-week.csv', mime='text/csv', width='stretch')
        d2.download_button('⬇️ Excel', excel(out), file_name='chapterbox-week.xlsx', mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', width='stretch')


@st.cache_data(max_entries=8, show_spinner=False)
def excel(table: pd.DataFrame) -> bytes:
    """The week as an Excel file (made once per timetable, not on every click on the page)."""
    buf = io.BytesIO()
    with pd.ExcelWriter(buf, engine='openpyxl') as xl:
        table.to_excel(xl, index=False, sheet_name='Week')
    return buf.getvalue()


def tools(s, k):
    st.markdown('**Change today**')
    off = bool((s['settings'].get('offDays') or {}).get(k))
    c1, c2 = st.columns(2)
    if c1.button('↩ Undo day off' if off else '🏖 Take today off', width='stretch', help='The plan moves ahead and your streak stays safe'):
        g = s['settings'].setdefault('offDays', {})
        if off:
            g.pop(k, None)
        else:
            g[k] = True
        S.save('🏖 Day off! Your plan moved ahead' if not off else '↩ Today is planned again')
        st.rerun()
    if c2.button('↻ Re-plan the rest of today', width='stretch', help='Plan from now again, e.g. after missing a session'):
        S.plan_today(force=True)
        S.save('↻ Re-planned from now')
        st.rerun()
    de = s['settings'].setdefault('dayEdit', {})
    busy = (de.get(k) or {}).get('busy') or []
    with st.expander(f"📅 Something else happening today?{f' ({len(busy)})' if busy else ''}"):
        st.caption('A class, an errand, going out… I plan today around it (today only).')
        for i, b in enumerate(busy):
            a, x = st.columns([6, 1], vertical_alignment='center')
            a.markdown(f"📌 **{b.get('t') or 'Busy'}** · {M.fmt_clock(b['a'])} – {M.fmt_clock(b['b'])}" + (' (past midnight)' if b['b'] <= b['a'] else ''))
            if x.button('🗑', key=f'act_del_{k}_{i}', help='Remove'):
                busy.pop(i)
                if not busy:
                    de[k].pop('busy', None)
                    if not de[k]:
                        de.pop(k)
                S.save('📅 Removed. Today is planned again')
                st.rerun()
        with st.form(f'act_{k}', clear_on_submit=True, border=False):
            what = st.text_input('What', placeholder='e.g. Doctor, cricket, family function')
            a, b = st.columns(2)
            frm = a.time_input('From', value=dt.time(16, 0), step=900)
            to = b.time_input('To', value=dt.time(17, 0), step=900)
            if st.form_submit_button('➕ Add to today', type='primary'):
                am, bm = frm.hour * 60 + frm.minute, to.hour * 60 + to.minute
                if bm == am or (bm < am and bm + 1440 - am > 720):            # an end before the start: past midnight, up to 12 hours
                    st.error('The end should be after the start')
                else:
                    de.setdefault(k, {}).setdefault('busy', []).append({'t': (what or 'Busy').strip()[:40], 'a': am, 'b': bm})
                    S.save('📅 Added. Today is planned around it')
                    st.rerun()
