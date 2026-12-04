"""🧭 Coach: set it up, see today on the clock, the week, deadlines with their chances, and fixes."""
from __future__ import annotations

import copy
import datetime as dt
import io

import numpy as np
import pandas as pd
import streamlit as st

from .. import coach as C
from .. import model as M
from . import state as S
from . import widgets as W

DAY_NAMES = [M.DAYS[d] for d in M.WEEK]                       # Mon … Sun
PACE_LABEL = {1.0: '1 h (just watching)', 1.25: '1 h 15 min', 1.5: '1 h 30 min (notes)', 1.75: '1 h 45 min (notes + practice)', 2.0: '2 h (solving along)', 2.5: '2 h 30 min'}
ORDER_LABEL = {'course': 'Course order', 'smart': 'Smart: ideas first, then practice', 'easy': 'Easy → hard'}
PRIO_LABEL = {3: 'High', 2: 'Normal', 1: 'Low'}


def t2m(t) -> int | None:
    if t is None or (not isinstance(t, (dt.time, dt.datetime)) and pd.isna(t)):
        return None
    if isinstance(t, str):
        t = dt.time.fromisoformat(t)
    return t.hour * 60 + t.minute


def as_list(x) -> list:
    return list(x) if isinstance(x, (list, tuple, np.ndarray)) else []


def as_int(x) -> int:
    try:
        return 0 if x is None or pd.isna(x) else int(x)
    except (TypeError, ValueError):
        return 0


def m2t(m) -> dt.time:
    m = int(m) % 1440
    return dt.time(m // 60, m % 60)


# ---------------- ⚙ setting up the coach ----------------
def _init_setup(s):
    if 'cs_from' in st.session_state and 'cs_subjects_base' in st.session_state:
        return
    for k in ('cs_rules', 'cs_subjects', 'cs_rules_edit_df'):
        st.session_state.pop(k, None)
    first = not s['settings'].get('coach')
    cfg, c = C.cfg_of(s), C.cal(s)
    g = s['settings'].get('goal') or 60
    days = ([round(g * 0.6 / 15) * 15, g, g, g, g, g, g] if g >= 90 else [120, 180, 180, 180, 180, 180, 240]) if first else cfg['days']
    ss = st.session_state
    ss.cs_from, ss.cs_to = m2t(c['from']), m2t(c['to'])
    ss.cs_pref = m2t(cfg['pref'] if cfg['pref'] is not None else max(c['from'], min(420, (c['to'] if c['to'] > c['from'] else c['to'] + 1440) - 60)))
    for m in C.MEALS:
        mine = next((x for x in c.get('meals') or [] if x['t'] == m['t']), m)
        ss[f"cs_meal_{m['t']}"] = bool(mine.get('on'))
        ss[f"cs_meal_{m['t']}_a"], ss[f"cs_meal_{m['t']}_b"] = m2t(mine['a']), m2t(mine['b'])
    ss.cs_rules_base = pd.DataFrame([{'What': r.get('t') or 'Busy', 'Days': [M.DAYS[d] for d in M.WEEK if d in (r.get('d') or [])], 'From': m2t(r['a']), 'To': m2t(r['b'])}
                                     for r in c.get('rules') or []] or [], columns=['What', 'Days', 'From', 'To'])
    for d in range(7):
        ss[f'cs_day_{d}'] = round(days[d] / 60, 2)
    rows = []
    for o in M.owners(s):
        p = M.owner_progress(s, o)
        if p['done'] >= p['total']:
            continue
        sub = C.sub_of(s, cfg, o)
        plan = o.get('plan') or {}
        if first and plan:      # a course plan made on the website: keep its deadline, practice and days
            if plan.get('mode') == 'date' and plan.get('date', '') >= S.today_now()[0]:
                sub['due'] = plan['date']
            sub['prac'] = plan.get('practice') or sub['prac']
            sub['days'] = plan.get('days') or sub['days']
        rows.append({'key': M.owner_key(o), 'Subject': o['title'], 'Left': M.fmt_dur(p['left']), 'Include': sub['on'], 'Priority': PRIO_LABEL[sub['prio']],
                     'Deadline': M.parse_day(sub['due']) if sub['due'] else None, 'Max a day (min)': sub['cap'] or None, 'An hour of video takes me': PACE_LABEL[sub['pace']],
                     'Practice a day (min)': sub['prac'] or None, 'Days': [M.DAYS[d] for d in M.WEEK if d in sub['days']], 'Order': ORDER_LABEL[sub['order']]})
    df = pd.DataFrame(rows)
    for col in ('Max a day (min)', 'Practice a day (min)'):
        if col in df:
            df[col] = pd.to_numeric(df[col], errors='coerce').astype('Float64')
    ss.cs_subjects_base = df
    ss.cs_block, ss.cs_brk, ss.cs_long, ss.cs_every = cfg['block'], cfg['brk'], cfg['longBrk'], cfg['longEvery']
    ss.cs_review, ss.cs_whole, ss.cs_hard = cfg['review'], cfg['whole'], cfg['hardFirst']
    ss.cs_ml_pace, ss.cs_ml_times = cfg['ml'].get('pace', True) is not False, cfg['ml'].get('times', True) is not False


def _read_setup(s, rules_df, subj_df) -> dict:
    ss = st.session_state
    frm, to = t2m(ss.cs_from), t2m(ss.cs_to)
    rules = []
    for _, r in rules_df.iterrows():
        a, b = t2m(r.get('From')), t2m(r.get('To'))
        days = [M.DAYS.index(d) for d in as_list(r.get('Days')) if d in M.DAYS]
        if a is not None and b is not None and b > a and days:
            what = r.get('What')
            rules.append({'t': ('Busy' if what is None or (isinstance(what, float) and pd.isna(what)) else str(what)).strip()[:40] or 'Busy', 'a': a, 'b': b, 'd': days})
    meals = [{'t': m['t'], 'on': bool(ss[f"cs_meal_{m['t']}"]), 'a': t2m(ss[f"cs_meal_{m['t']}_a"]), 'b': t2m(ss[f"cs_meal_{m['t']}_b"])} for m in C.MEALS]
    subjects = copy.deepcopy(C.cfg_of(s)['subjects'])
    inv_p = {v: k for k, v in PRIO_LABEL.items()}
    inv_pace = {v: k for k, v in PACE_LABEL.items()}
    inv_o = {v: k for k, v in ORDER_LABEL.items()}
    for _, r in subj_df.iterrows():
        due = r.get('Deadline')
        due = '' if due is None or (not isinstance(due, (dt.date, dt.datetime)) and pd.isna(due)) else M.day_key(pd.Timestamp(due).date())
        subjects[r['key']] = {'on': bool(r.get('Include')), 'prio': inv_p.get(r.get('Priority'), 2), 'due': due,
                              'cap': as_int(r.get('Max a day (min)')), 'pace': inv_pace.get(r.get('An hour of video takes me'), 1.5),
                              'prac': as_int(r.get('Practice a day (min)')),
                              'days': [M.DAYS.index(d) for d in as_list(r.get('Days')) if d in M.DAYS] or [0, 1, 2, 3, 4, 5, 6], 'order': inv_o.get(r.get('Order'), 'course')}
    co = {'on': True, 'v': 1, 'days': [int(round(float(ss[f'cs_day_{d}'] or 0) * 12)) * 5 for d in range(7)], 'pref': t2m(ss.cs_pref),
          'block': ss.cs_block, 'brk': ss.cs_brk, 'longBrk': ss.cs_long, 'longEvery': ss.cs_every, 'review': ss.cs_review, 'whole': ss.cs_whole,
          'hardFirst': ss.cs_hard, 'subjects': subjects, 'ml': {'pace': ss.cs_ml_pace, 'times': ss.cs_ml_times}}
    return {'cal': {'from': frm, 'to': to, 'rules': rules, 'meals': meals}, 'coach': co}


def setup(s):
    _init_setup(s)
    ss = st.session_state
    first = not C.coach_on(s)
    st.subheader('⚙ ' + ('Set up your coach' if first else 'Coach settings'))
    st.caption("Tell me how your week looks. I'll plan every course together inside the time you really have, and keep the plan updated as you go.")
    with st.container(border=True):
        st.markdown('**1 · Your day**')
        c1, c2, c3 = st.columns(3)
        c1.time_input('Earliest study time', key='cs_from', step=300)
        c2.time_input('Latest study time', key='cs_to', step=300, help='Earlier than the start (like 1:00 AM) means past midnight')
        c3.time_input('I like to start at', key='cs_pref', step=300)
        for m in C.MEALS:
            a, b, c = st.columns([2, 2, 2], vertical_alignment='bottom')
            a.checkbox({'Breakfast': '🥣 Breakfast', 'Lunch': '🍛 Lunch', 'Dinner': '🍽 Dinner'}[m['t']], key=f"cs_meal_{m['t']}")
            b.time_input('from', key=f"cs_meal_{m['t']}_a", step=300, label_visibility='collapsed')
            c.time_input('to', key=f"cs_meal_{m['t']}_b", step=300, label_visibility='collapsed')
    with st.container(border=True):
        st.markdown('**2 · Fixed commitments** · college, classes, coaching, work, gym. I never plan study over them (plus 10 minutes on each side).')
        q1, q2, q3, _ = st.columns([2, 2, 2, 3])
        presets = {'🏫 College 9–5': {'What': 'College', 'Days': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], 'From': dt.time(9), 'To': dt.time(17)},
                   '💻 Online classes 2 h': {'What': 'Online classes', 'Days': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], 'From': dt.time(18), 'To': dt.time(20)},
                   '🏋️ Gym 1 h': {'What': 'Gym', 'Days': ['Mon', 'Wed', 'Fri'], 'From': dt.time(6, 30), 'To': dt.time(7, 30)}}
        for col, (label, row) in zip((q1, q2, q3), presets.items()):
            if col.button(label, width='stretch'):
                cur = ss.get('cs_rules_edit_df', ss.cs_rules_base)
                ss.cs_rules_base = pd.concat([cur, pd.DataFrame([row])], ignore_index=True)
                ss.pop('cs_rules', None)
                st.rerun()
        rules_df = st.data_editor(ss.cs_rules_base, key='cs_rules', num_rows='dynamic', width='stretch', hide_index=True,
                                  column_config={'What': st.column_config.TextColumn('What', required=True),
                                                 'Days': st.column_config.MultiselectColumn('Days', options=DAY_NAMES),
                                                 'From': st.column_config.TimeColumn('From', format='h:mm a', step=300),
                                                 'To': st.column_config.TimeColumn('To', format='h:mm a', step=300)})
        ss.cs_rules_edit_df = rules_df
    with st.container(border=True):
        st.markdown('**3 · How much to study each day** (hours, including pausing and notes · 0 = rest day)')
        cols = st.columns(7)
        for col, d in zip(cols, M.WEEK):
            col.number_input(M.DAYS[d], min_value=0.0, max_value=16.0, step=0.25, key=f'cs_day_{d}')
    with st.container(border=True):
        st.markdown('**4 · Your subjects** · a deadline makes sure a subject gets enough time every day; "max a day" stops one subject from taking over.')
        subj_df = st.data_editor(ss.cs_subjects_base, key='cs_subjects', width='stretch', hide_index=True, disabled=['Subject', 'Left'],
                                 column_order=['Include', 'Subject', 'Left', 'Priority', 'Deadline', 'Max a day (min)', 'An hour of video takes me', 'Practice a day (min)', 'Days', 'Order'],
                                 column_config={'key': None,
                                                'Include': st.column_config.CheckboxColumn('Plan it'),
                                                'Priority': st.column_config.SelectboxColumn('Priority', options=list(PRIO_LABEL.values()), required=True),
                                                'Deadline': st.column_config.DateColumn('Deadline', format='D MMM YYYY'),
                                                'Max a day (min)': st.column_config.NumberColumn('Max a day (min)', min_value=0, max_value=600, step=5),
                                                'An hour of video takes me': st.column_config.SelectboxColumn('An hour of video takes me', options=list(PACE_LABEL.values()), required=True),
                                                'Practice a day (min)': st.column_config.NumberColumn('Practice a day (min)', min_value=0, max_value=240, step=5),
                                                'Days': st.column_config.MultiselectColumn('Study days', options=DAY_NAMES),
                                                'Order': st.column_config.SelectboxColumn('Order', options=list(ORDER_LABEL.values()), required=True)}) if len(ss.cs_subjects_base) else ss.cs_subjects_base
    with st.container(border=True):
        st.markdown('**5 · Session style and learning**')
        c1, c2, c3, c4 = st.columns(4)
        c1.selectbox('Focus block (min)', [25, 30, 40, 45, 50, 60, 75, 90], key='cs_block')
        c2.selectbox('Short break (min)', [0, 5, 10, 15, 20], key='cs_brk')
        c3.selectbox('Long break (min)', [15, 20, 30, 45, 60], key='cs_long')
        c4.selectbox('Long break after', [0, 2, 3, 4], key='cs_every', format_func=lambda x: 'never' if not x else f'{x} blocks')
        c1, c2, c3 = st.columns(3)
        c1.selectbox('Reviews & flashcards a day (min)', [0, 10, 15, 20, 30], key='cs_review')
        c2.selectbox('Keep chapters whole up to (min)', [45, 60, 90, 120, 180], key='cs_whole')
        c3.checkbox('Hardest subject first, while fresh', key='cs_hard')
        c1, c2 = st.columns(2)
        c1.toggle('🤖 Use my learned pace', key='cs_ml_pace', help='Your own study sessions teach the coach how long an hour of video really takes you, per subject')
        c2.toggle('🤖 Plan at my best times', key='cs_ml_times', help='The coach starts your day when you usually really study')
    draft = _read_setup(s, rules_df, subj_df)
    preview(s, draft)
    b1, b2, b3 = st.columns([2, 2, 3])
    if b1.button('💾 ' + ('Save and make my plan' if first else 'Save and re-plan'), type='primary', width='stretch'):
        if not any(x.get('on', True) for x in draft['coach']['subjects'].values()) and len(subj_df):
            st.error('Tick at least one subject')
        elif not any(draft['coach']['days']):
            st.error('Give at least one day some study time')
        else:
            s['settings']['cal'] = {**s['settings'].get('cal', {}), **draft['cal']}
            s['settings']['coach'] = draft['coach']
            for k in [k for k in ss.keys() if str(k).startswith('cs_')]:
                del ss[k]
            ss.show_setup = False
            S.plan_today(force=True)
            S.save('🧭 Your coach made your plan')
            st.rerun()
    if b2.button('Cancel', width='stretch', disabled=first):
        for k in [k for k in ss.keys() if str(k).startswith('cs_')]:
            del ss[k]
        ss.show_setup = False
        st.rerun()
    if not first and b3.button('⏸ Turn the coach off', width='stretch'):
        s['settings']['coach']['on'] = False
        for k in [k for k in ss.keys() if str(k).startswith('cs_')]:
            del ss[k]
        ss.show_setup = False
        S.save('🧭 The coach is off. Your settings are kept')
        st.rerun()


def preview(s, draft):
    """What the plan would look like with these settings (nothing is saved yet)."""
    view = {**s, 'settings': {**s['settings'], 'cal': {**s['settings'].get('cal', {}), **draft['cal']}, 'coach': draft['coach']}}
    k, now = S.today_now()
    cfg = C.cfg_of(view)
    r = C.simulate(view, cfg, k, now_min=now, brain=S.brain())
    first7 = r['days'][:7]
    free = []
    for d in M.WEEK:
        kk = next(M.add_days(k, i) for i in range(1, 8) if M.dow(M.add_days(k, i)) == d)
        fr = C.usable(C.free_slots(view, kk), cfg) / 60
        free.append(f"{M.DAYS[d]} {M.fmt_min(fr)}" + (' ⚠️' if cfg['days'][d] > fr + 10 else ''))
    nd = next((d for d in r['days'] if d['sessions']), None)
    with st.container(border=True):
        st.markdown('**Preview**')
        st.caption('Free time each day (⚠️ = your target is more than that, I will plan only what fits): ' + ' · '.join(free))
        if nd:
            st.markdown(f"First day: **{'today' if nd['k'] == k else M.DAYS[M.dow(nd['k'])] + ' ' + M.fmt_day(nd['k'])}**, {len(nd['sessions'])} sessions from **{M.fmt_clock(nd['sessions'][0]['a'])}** "
                        f"({M.fmt_dur(sum(x['len'] for x in nd['sessions']))}). Next 7 days: **{M.fmt_dur(sum(x['len'] for d in first7 for x in d['sessions']))}** of study.")
        else:
            st.warning('Nothing fits yet: check your study hours and targets.')
        rows = []
        for x in r['subs']:
            late = x['sub']['due'] and x['total'] and (not x['finish'] or x['finish'] > x['sub']['due'])
            wk = sum(y['len'] for d in first7 for y in d['sessions'] if y.get('s') is x)
            rows.append({'Subject': x['o']['title'], 'Next 7 days': M.fmt_min(wk / 60) if x['total'] else '–', 'Finishes': (M.fmt_day(x['finish']) if x['finish'] else 'over a year') if x['total'] else 'done',
                         'Deadline': M.fmt_day(x['sub']['due']) if x['sub']['due'] else '–', '': '' if not x['sub']['due'] else ('⚠️ late' if late else '✅ on time')})
        if rows:
            st.dataframe(pd.DataFrame(rows), hide_index=True, width='stretch')


# ---------------- the page ----------------
def page():
    s = S.store()
    W.running_bar()
    W.rating_box()
    st.title('🧭 Coach')
    if not s['videos']:
        st.info('Add a course in 📚 Courses first. Then the coach can plan it.')
        return
    if not C.coach_on(s) or st.session_state.get('show_setup'):
        if not C.coach_on(s):
            st.markdown('One plan for all your courses, inside the time you really have:\n'
                        '- **Fits your real day:** commitments and meals are blocked out, and no day gets more than its free time. Nothing piles up.\n'
                        '- **Deadlines first:** each subject gets the share it needs every day; the rest is shared by priority, within daily limits.\n'
                        '- **Sessions that make sense:** subjects take turns, hardest first while you are fresh, long lectures in equal parts, breaks built in.\n'
                        '- **🤖 It learns you:** your real pace, the hours you really study, your chances to make each deadline, and which chapters will be hard.')
        setup(s)
        return
    k, now = S.today_now()
    t = S.plan_today()
    f = S.plan_future(t)
    fc = S.forecast(t, f)
    b1, b2, b3 = st.columns([2, 2, 2])
    if b1.button('⚙ Coach settings', width='stretch'):
        st.session_state.show_setup = True
        st.rerun()
    if b2.button('↻ Re-plan today', width='stretch', help='Plan the rest of today again from now'):
        S.plan_today(force=True)
        S.save('↻ Re-planned from now')
        st.rerun()
    days28 = C.days_from(s, t, f, 28)
    ics, n = C.ics(s, days28, now)
    b3.download_button('📲 Calendar file (4 weeks)', ics, file_name='chapterbox-coach.ics', mime='text/calendar', width='stretch', disabled=not n)
    if st.session_state.get('fix'):
        fix_panel(s, st.session_state.fix)
    W.messages(C.messages(s, t, f, now, fc), 6, key='coach')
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
    subjects_table(s, t, f, fc)
    next7(s, days28[:7])
    week(s, days28)
    tools(s, k)


def subjects_table(s, t, f, fc):
    st.subheader('📚 Subjects & deadlines')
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
            name = '🔁 Review & flashcards' if x.get('rev') else C.subject_title(s, x['s'])
            subj.setdefault(name, [0] * 7)[i] += x['len']
    cols = [('Today' if i == 0 else M.DAYS[M.dow(d['k'])]) + ' ' + M.fmt_day(d['k']) + (' (off)' if d['off'] == 'off' else ' (rest)' if d['off'] == 'rest' else '') for i, d in enumerate(days)]
    rows = [{'Subject': n, **{c: (M.fmt_min(v[i] / 60) if v[i] else '–') for i, c in enumerate(cols)}, 'Total': M.fmt_min(sum(v) / 60)} for n, v in subj.items()]
    tot = [sum(x['len'] for x in d['sessions']) for d in days]
    rows.append({'Subject': 'Total study', **{c: (M.fmt_min(tot[i] / 60) if tot[i] else '–') for i, c in enumerate(cols)}, 'Total': M.fmt_min(sum(tot) / 60)})
    st.dataframe(pd.DataFrame(rows), hide_index=True, width='stretch')


def week(s, days28):
    with st.expander('📋 Week timetable: every session with its clock time, exact video length and study time', expanded=False):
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
        buf = io.BytesIO()
        with pd.ExcelWriter(buf, engine='openpyxl') as xl:
            out.to_excel(xl, index=False, sheet_name='Week')
        d1, d2 = st.columns(2)
        d1.download_button('⬇️ CSV', out.to_csv(index=False), file_name='chapterbox-week.csv', mime='text/csv', width='stretch')
        d2.download_button('⬇️ Excel', buf.getvalue(), file_name='chapterbox-week.xlsx', mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', width='stretch')


def tools(s, k):
    st.subheader('Your day')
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
    with c2.popover("📅 Today's activities", width='stretch'):
        st.caption('Classes, errands, anything happening today. The coach plans around them (today only).')
        ov = (s['settings'].get('dayEdit') or {}).get(k) or {}
        base = pd.DataFrame([{'What': b.get('t', 'Busy'), 'From': m2t(b['a']), 'To': m2t(b['b'])} for b in ov.get('busy') or []], columns=['What', 'From', 'To'])
        ed = st.data_editor(base, num_rows='dynamic', hide_index=True, key=f'acts_{k}', width='stretch',
                            column_config={'From': st.column_config.TimeColumn(format='h:mm a', step=300), 'To': st.column_config.TimeColumn(format='h:mm a', step=300)})
        if st.button('Save my day', type='primary'):
            busy = [{'t': str(r['What'] or 'Busy')[:40], 'a': t2m(r['From']), 'b': t2m(r['To'])} for _, r in ed.iterrows() if t2m(r['From']) is not None and t2m(r['To']) is not None and t2m(r['To']) > t2m(r['From'])]
            de = s['settings'].setdefault('dayEdit', {})
            de.setdefault(k, {})['busy'] = busy
            if not busy:
                de[k].pop('busy', None)
                if not de[k]:
                    de.pop(k)
            S.save('📅 Saved. Today is planned around it')
            st.rerun()
