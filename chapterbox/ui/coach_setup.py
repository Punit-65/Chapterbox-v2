"""⚙ Setting up the coach: five easy steps the first time, the same steps as tabs when you change something later."""
from __future__ import annotations

import datetime as dt

import pandas as pd
import streamlit as st

from .. import coach as C
from .. import model as M
from . import state as S

DAYS7 = [M.DAYS[d] for d in M.WEEK]                                      # Mon … Sun
PACE_LABEL = {1.0: '1 h (just watching)', 1.25: '1 h 15 min', 1.5: '1 h 30 min (with notes)', 1.75: '1 h 45 min (notes + practice)',
              2.0: '2 h (solving along)', 2.5: '2 h 30 min'}
ORDER_LABEL = {'course': 'Course order', 'smart': 'Ideas first, then practice', 'easy': 'Easy → hard'}
PRIO = {'Low': 1, 'Normal': 2, 'High': 3}
WHEN = {'morning': '🌅 Mornings', 'afternoon': '☀️ Afternoons', 'evening': '🌆 Evenings'}
WHEN_PREF = {'morning': None, 'afternoon': 780, 'evening': 1020}
SLEEP_MODES = {'same': 'Same every day', 'weekend': 'Weekdays + weekend', 'each': 'Each day different'}
PRESETS = {'🏫 College': ('College', [1, 2, 3, 4, 5], 540, 1020), '💻 Online class': ('Online class', [1, 2, 3, 4, 5], 1080, 1200),
           '📚 Coaching': ('Coaching', [1, 3, 5], 960, 1080), '🏋️ Gym': ('Gym', [1, 3, 5], 390, 450), '➕ Something else': ('', [6], 600, 660)}
STEPS = ['😴 Sleep', '📅 Your week', '⏱ Study time', '📚 Subjects', '✅ Check & save']


def m2t(m) -> dt.time:
    m = int(m) % 1440
    return dt.time(m // 60, m % 60)


def t2m(t) -> int:
    return t.hour * 60 + t.minute if t is not None else 0


def hm(minutes: float) -> str:
    minutes = int(round(minutes))
    return f'{minutes // 60}h {minutes % 60:02d}m' if minutes >= 60 else f'{minutes}m'


# ---------------- the draft: everything you set, kept while you move between steps ----------------
def begin(s: dict):
    """Fill in every field once, from what you already have (or friendly defaults)."""
    ss = st.session_state
    if ss.get('cz_ready'):
        for k in [k for k in ss.keys() if str(k).startswith('cz_')]:
            ss[k] = ss[k]                               # keep fields of steps that aren't on screen
        return
    first = not s['settings'].get('coach')
    cfg, c = C.cfg_of(s), C.cal(s)
    sl = M.sleep_of(s)
    if sl:
        wake, bed, ready, wind = sl['wake'], sl['bed'], sl['ready'], sl['wind']
    else:                                               # 6:30 AM → 11 PM, unless your old study hours ran past midnight
        owl = (s['settings'].get('cal') or {}).get('from') is not None and c['to'] < c['from']
        w0, b0 = (max(0, c['from'] - 30), M.bed_min((c['to'] + 30) % 1440)) if owl else (390, 1380)
        wake, bed, ready, wind = [w0] * 7, [b0] * 7, 30, 30
    same = len(set(wake)) == 1 and len(set(bed)) == 1
    weekendish = len(set(wake[1:6])) == 1 and wake[6] == wake[0] and len(set(bed[0:5])) == 1 and bed[5] == bed[6]
    ss.cz_sl_mode = 'same' if same else 'weekend' if weekendish else 'each'
    ss.cz_sl_wake_all, ss.cz_sl_bed_all = m2t(wake[1]), m2t(bed[1])
    ss.cz_sl_wake_wd, ss.cz_sl_bed_wd, ss.cz_sl_wake_we, ss.cz_sl_bed_we = m2t(wake[1]), m2t(bed[0]), m2t(wake[6]), m2t(bed[5])
    for d in range(7):
        ss[f'cz_sl_wake_{d}'], ss[f'cz_sl_bed_{d}'] = m2t(wake[d]), m2t(bed[d])
    ss.cz_sl_ready, ss.cz_sl_wind = ready, wind
    ss.cz_rules = []
    for r in c.get('rules') or []:
        add_rule(r.get('t') or 'Busy', r.get('d') or [], r['a'], r['b'])
    for m in C.MEALS:
        mine = next((x for x in c.get('meals') or [] if x['t'] == m['t']), m)
        ss[f"cz_meal_{m['t']}"], ss[f"cz_meal_{m['t']}_a"], ss[f"cz_meal_{m['t']}_b"] = bool(mine.get('on')), m2t(mine['a']), m2t(mine['b'])
    g = s['settings'].get('goal') or 0
    days = ([g] * 7 if g >= 60 else [240, 180, 180, 180, 180, 180, 240]) if first else cfg['days']
    ss.cz_hr_mode = 'weekend' if len(set(days[1:6])) == 1 and days[0] == days[6] else 'each'
    ss.cz_hr_wd, ss.cz_hr_we = days[1] / 60, days[6] / 60
    for d in range(7):
        ss[f'cz_hr_{d}'] = days[d] / 60
    p = cfg['pref']
    ss.cz_when = 'morning' if p is None or p < 720 else 'afternoon' if p < 1020 else 'evening'
    ss.cz_subs = []
    for o in M.owners(s):
        pr = M.owner_progress(s, o)
        if pr['done'] >= pr['total']:
            continue
        sub = C.sub_of(s, cfg, o)
        plan = o.get('plan') or {}
        if first and plan and plan.get('mode') == 'date' and plan.get('date', '') >= S.today_now()[0]:
            sub['due'] = plan['date']                     # a deadline you set on the website
        i = len(ss.cz_subs)
        ss.cz_subs.append(M.owner_key(o))
        ss[f'cz_s{i}_on'] = sub['on']
        ss[f'cz_s{i}_due'] = M.parse_day(sub['due']) if sub['due'] else None
        ss[f'cz_s{i}_prio'] = {1: 'Low', 2: 'Normal', 3: 'High'}[sub['prio']]
        ss[f'cz_s{i}_cap'] = int(sub['cap'] or 0)
        ss[f'cz_s{i}_pace'] = PACE_LABEL[sub['pace']]
        ss[f'cz_s{i}_prac'] = int(sub['prac'] or 0)
        ss[f'cz_s{i}_days'] = [M.DAYS[d] for d in M.WEEK if d in sub['days']]
        ss[f'cz_s{i}_order'] = ORDER_LABEL[sub['order']]
    ss.cz_block, ss.cz_brk, ss.cz_long, ss.cz_every = cfg['block'], cfg['brk'], cfg['longBrk'], cfg['longEvery']
    ss.cz_review, ss.cz_whole, ss.cz_hard = cfg['review'], cfg['whole'], cfg['hardFirst']
    ss.cz_self, ss.cz_self_when = cfg['self'], cfg['selfWhen']
    ss.cz_self_days = [M.DAYS[d] for d in M.WEEK if d in cfg['selfDays']]
    ss.cz_ml_pace, ss.cz_ml_times = cfg['ml'].get('pace', True) is not False, cfg['ml'].get('times', True) is not False
    ss.cz_step = 0
    ss.cz_rid = len(ss.cz_rules)
    ss.cz_ready = True


def finish_editing():
    for k in [k for k in st.session_state.keys() if str(k).startswith('cz_')]:
        del st.session_state[k]
    st.session_state.show_setup = False


def add_rule(name, days, a, b):
    ss = st.session_state
    rid = ss.get('cz_rid', 0) + 1
    ss.cz_rid = rid
    ss.cz_rules = ss.get('cz_rules', []) + [rid]
    ss[f'cz_r{rid}_t'], ss[f'cz_r{rid}_d'] = name, [M.DAYS[d] for d in M.WEEK if d in days]
    ss[f'cz_r{rid}_a'], ss[f'cz_r{rid}_b'] = m2t(a), m2t(b)


def sleep_lists() -> tuple[list[int], list[int]]:
    """Wake-up time of each morning and bedtime of each night (Sun 0 … Sat 6), from whichever way you filled it in."""
    ss = st.session_state
    if ss.cz_sl_mode == 'same':
        wake, bed = [t2m(ss.cz_sl_wake_all)] * 7, [t2m(ss.cz_sl_bed_all)] * 7
    elif ss.cz_sl_mode == 'weekend':                     # weekend mornings: Sat + Sun · weekend nights: Fri + Sat
        we, wd = t2m(ss.cz_sl_wake_we), t2m(ss.cz_sl_wake_wd)
        bwe, bwd = t2m(ss.cz_sl_bed_we), t2m(ss.cz_sl_bed_wd)
        wake = [we, wd, wd, wd, wd, wd, we]
        bed = [bwd, bwd, bwd, bwd, bwd, bwe, bwe]
    else:
        wake, bed = [t2m(ss[f'cz_sl_wake_{d}']) for d in range(7)], [t2m(ss[f'cz_sl_bed_{d}']) for d in range(7)]
    return wake, [M.bed_min(b) for b in bed]


def day_targets() -> list[int]:
    ss = st.session_state
    if ss.cz_hr_mode == 'weekend':
        wd, we = int(round(ss.cz_hr_wd * 60)), int(round(ss.cz_hr_we * 60))
        return [we, wd, wd, wd, wd, wd, we]
    return [int(round((ss[f'cz_hr_{d}'] or 0) * 60)) for d in range(7)]


def collect(s: dict) -> dict:
    """The settings these steps add up to: sleep, your week (commitments + meals) and the coach."""
    ss = st.session_state
    wake, bed = sleep_lists()
    sleep = {'on': True, 'wake': wake, 'bed': bed, 'ready': int(ss.cz_sl_ready), 'wind': int(ss.cz_sl_wind)}
    rules = []
    for rid in ss.cz_rules:
        a, b = t2m(ss[f'cz_r{rid}_a']), t2m(ss[f'cz_r{rid}_b'])
        days = [M.DAYS.index(d) for d in ss[f'cz_r{rid}_d'] or []]
        if b > a and days:
            rules.append({'t': (ss[f'cz_r{rid}_t'] or 'Busy').strip()[:40] or 'Busy', 'a': a, 'b': b, 'd': sorted(days)})
    meals = [{'t': m['t'], 'on': bool(ss[f"cz_meal_{m['t']}"]), 'a': t2m(ss[f"cz_meal_{m['t']}_a"]), 'b': t2m(ss[f"cz_meal_{m['t']}_b"])} for m in C.MEALS]
    mon = M.awake_window({'settings': {'sleep': sleep}}, 1)
    cal = {'from': mon[0], 'to': mon[1] % 1440, 'rules': rules, 'meals': meals}   # the website (no sleep schedule there) uses Monday's hours
    subjects = dict(C.cfg_of(s)['subjects'])
    for i, key in enumerate(ss.cz_subs):
        due = ss[f'cz_s{i}_due']
        subjects[key] = {'on': bool(ss[f'cz_s{i}_on']), 'prio': PRIO.get(ss[f'cz_s{i}_prio'] or 'Normal', 2), 'due': M.day_key(due) if due else '',
                         'cap': int(ss[f'cz_s{i}_cap'] or 0), 'pace': {v: k for k, v in PACE_LABEL.items()}.get(ss[f'cz_s{i}_pace'], 1.5),
                         'prac': int(ss[f'cz_s{i}_prac'] or 0), 'days': sorted(M.DAYS.index(d) for d in ss[f'cz_s{i}_days'] or []) or [0, 1, 2, 3, 4, 5, 6],
                         'order': {v: k for k, v in ORDER_LABEL.items()}.get(ss[f'cz_s{i}_order'], 'course')}
    coach = {'on': True, 'v': 1, 'days': day_targets(), 'pref': WHEN_PREF[ss.cz_when or 'morning'], 'block': ss.cz_block, 'brk': ss.cz_brk,
             'longBrk': ss.cz_long, 'longEvery': ss.cz_every, 'review': ss.cz_review, 'whole': ss.cz_whole, 'hardFirst': ss.cz_hard,
             'subjects': subjects, 'ml': {'pace': ss.cz_ml_pace, 'times': ss.cz_ml_times},
             'selfMin': int(ss.cz_self or 0), 'selfWhen': ss.cz_self_when or 'last',
             'selfDays': sorted(M.DAYS.index(d) for d in ss.cz_self_days or []) or [0, 1, 2, 3, 4, 5, 6]}
    return {'sleep': sleep, 'cal': cal, 'coach': coach}


def view_of(s: dict, draft: dict) -> dict:
    """Your data as it would be with these settings (nothing saved)."""
    return {**s, 'settings': {**s['settings'], 'sleep': draft['sleep'], 'cal': {**s['settings'].get('cal', {}), **draft['cal']}, 'coach': draft['coach']}}


def free_by_day(view: dict) -> dict[int, float]:
    """Free study minutes on the next Mon … Sun, with these settings."""
    k = S.today_now()[0]
    cfg = C.cfg_of(view)
    out = {}
    for i in range(1, 8):
        kk = M.add_days(k, i)
        out[M.dow(kk)] = C.usable(C.free_slots(view, kk), cfg) / 60
    return out


# ---------------- the steps ----------------
def step_sleep(s):
    ss = st.session_state
    st.markdown('#### 😴 When do you sleep?')
    st.caption("I never plan study while you sleep, and I keep some time free after you wake up and before bed.")
    st.segmented_control('Sleep times', list(SLEEP_MODES), format_func=SLEEP_MODES.get, key='cz_sl_mode', label_visibility='collapsed', required=True)
    if ss.cz_sl_mode == 'same':
        a, b = st.columns(2)
        a.time_input('☀️ I wake up at', key='cz_sl_wake_all', step=900)
        b.time_input('🌙 I go to sleep at', key='cz_sl_bed_all', step=900)
    elif ss.cz_sl_mode == 'weekend':
        a, b = st.columns(2)
        a.time_input('☀️ Mon–Fri: I wake up at', key='cz_sl_wake_wd', step=900)
        b.time_input('🌙 Sun–Thu nights: I sleep at', key='cz_sl_bed_wd', step=900)
        a, b = st.columns(2)
        a.time_input('☀️ Sat & Sun: I wake up at', key='cz_sl_wake_we', step=900)
        b.time_input('🌙 Fri & Sat nights: I sleep at', key='cz_sl_bed_we', step=900)
    else:
        for d in M.WEEK:
            a, b, c = st.columns([1, 3, 3], vertical_alignment='bottom')
            a.markdown(f'**{M.DAYS[d]}**')
            b.time_input(f'{M.DAYS[d]}: wake up', key=f'cz_sl_wake_{d}', step=900, label_visibility='collapsed' if d != 1 else 'visible')
            c.time_input(f'{M.DAYS[d]} night: sleep', key=f'cz_sl_bed_{d}', step=900, label_visibility='collapsed' if d != 1 else 'visible')
    a, b = st.columns(2)
    a.selectbox('Free time after waking up', [0, 15, 30, 45, 60, 90], key='cz_sl_ready', format_func=lambda x: 'none' if not x else f'{x} min')
    b.selectbox('Stop studying before bed', [0, 15, 30, 45, 60, 90], key='cz_sl_wind', format_func=lambda x: 'no' if not x else f'{x} min before')
    wake, bed = sleep_lists()
    sl = {'wake': wake, 'bed': bed}
    hrs = {d: M.sleep_hours(sl, d) for d in range(7)}
    short = [M.DAYS[d] for d in M.WEEK if hrs[d] < 6]
    w = (wake[1] + ss.cz_sl_ready, bed[1] - ss.cz_sl_wind)
    st.caption(f"Study can happen **{M.fmt_clock(w[0])} – {M.fmt_clock(w[1])}** on weekdays. "
               f"Sleep: **{hm(min(hrs.values()) * 60)}**" + (f" to **{hm(max(hrs.values()) * 60)}**" if max(hrs.values()) - min(hrs.values()) > 0.2 else '') + ' a night.')
    if short:
        st.warning(f"Less than 6 hours of sleep on {', '.join(short)} night{'s' if len(short) > 1 else ''}. Your brain saves what you studied while you sleep, "
                   'so short nights make study time count for less.')
    if any(h > 14 or h < 2 for h in hrs.values()):
        st.error('Some nights look wrong (under 2 or over 14 hours). Check AM / PM.')


def step_week(s):
    ss = st.session_state
    st.markdown("#### 📅 What's fixed in your week?")
    st.caption('College, classes, coaching, work, gym… I plan around these, with 10 minutes to get there and back. Nothing fixed? Skip this.')
    for rid in list(ss.cz_rules):
        with st.container(border=True):
            a, b = st.columns([5, 1], vertical_alignment='bottom')
            a.text_input('What', key=f'cz_r{rid}_t', placeholder='e.g. College')
            if b.button('🗑', key=f'del_r{rid}', help='Remove'):
                ss.cz_rules = [x for x in ss.cz_rules if x != rid]
                st.rerun()
            st.pills('Days', DAYS7, selection_mode='multi', key=f'cz_r{rid}_d', label_visibility='collapsed')
            a, b = st.columns(2)
            a.time_input('From', key=f'cz_r{rid}_a', step=900)
            b.time_input('To', key=f'cz_r{rid}_b', step=900)
            if not ss[f'cz_r{rid}_d']:
                st.caption('⚠️ Pick the days it happens')
            elif t2m(ss[f'cz_r{rid}_b']) <= t2m(ss[f'cz_r{rid}_a']):
                st.caption('⚠️ The end should be after the start')
    st.caption('Add:')
    cols = st.columns(len(PRESETS))
    for col, (label, (name, days, a, b)) in zip(cols, PRESETS.items()):
        if col.button(label, key=f'add_{label}', width='stretch'):
            add_rule(name, days, a, b)
            st.rerun()
    with st.expander('🍽 Meal times (no study during meals)', expanded=False):
        for m in C.MEALS:
            a, b, c = st.columns([2, 2, 2], vertical_alignment='bottom')
            a.checkbox({'Breakfast': '🥣 Breakfast', 'Lunch': '🍛 Lunch', 'Dinner': '🍽 Dinner'}[m['t']], key=f"cz_meal_{m['t']}")
            b.time_input('from', key=f"cz_meal_{m['t']}_a", step=900, label_visibility='collapsed')
            c.time_input('to', key=f"cz_meal_{m['t']}_b", step=900, label_visibility='collapsed')


def step_hours(s):
    ss = st.session_state
    st.markdown('#### ⏱ How much do you want to study?')
    st.caption('Hours a day, including pausing and taking notes. 0 = rest day.')
    st.segmented_control('Study hours', ['weekend', 'each'], format_func={'weekend': 'Weekdays + weekend', 'each': 'Each day different'}.get,
                         key='cz_hr_mode', label_visibility='collapsed', required=True)
    free = free_by_day(view_of(s, collect(s)))
    if ss.cz_hr_mode == 'weekend':
        a, b = st.columns(2)
        a.slider('Mon–Fri', 0.0, 12.0, step=0.5, key='cz_hr_wd', format='%.1f h')
        b.slider('Sat & Sun', 0.0, 12.0, step=0.5, key='cz_hr_we', format='%.1f h')
    else:
        cols = st.columns(7)
        for col, d in zip(cols, M.WEEK):
            col.number_input(M.DAYS[d], 0.0, 12.0, step=0.5, key=f'cz_hr_{d}', format='%.1f')
    want = day_targets()
    rows = [{'Day': M.DAYS[d], 'You want': hm(want[d]) if want[d] else 'rest', 'Free time': hm(free.get(d, 0)),
             '': '⚠️ only what fits' if want[d] > free.get(d, 0) + 10 else ''} for d in M.WEEK]
    st.caption('Your free time (awake, minus commitments, meals and breaks):')
    st.dataframe(pd.DataFrame(rows), hide_index=True, width='stretch')
    self_time()
    st.markdown('**When do you like to study?**')
    st.segmented_control('When', list(WHEN), format_func=WHEN.get, key='cz_when', label_visibility='collapsed', required=True)
    st.caption("If that part of the day is too short, I start earlier. 🤖 Once I've seen when you really study, I start your day at your best hours "
               '(switch that off in the last step).')


SELF_MIN = [0, 15, 20, 30, 45, 60, 90, 120]


def self_time():
    """📖 Time of your own each day (part of the hours above): revise, solve questions, flashcards, your books."""
    ss = st.session_state
    st.markdown('**📖 Self study**')
    st.caption('Time of your own each day for revising, solving questions, flashcards or your books. It comes out of the hours above, '
               'and the 📖 Self study page suggests what to do with it.')
    a, b = st.columns(2)
    a.selectbox('Self study a day', SELF_MIN if ss.get('cz_self') in SELF_MIN else sorted(SELF_MIN + [ss.get('cz_self') or 0]), key='cz_self',
                format_func=lambda x: 'none' if not x else M.fmt_min(x))
    if ss.cz_self:
        b.segmented_control('When', ['last', 'first'], format_func={'last': 'After my lectures', 'first': 'First thing'}.get, key='cz_self_when', required=True)
        st.pills('Self study on', DAYS7, selection_mode='multi', key='cz_self_days')


def step_subjects(s):
    ss = st.session_state
    st.markdown('#### 📚 What are you studying?')
    if not ss.cz_subs:
        st.info('All your courses are finished. Add a new one in 📚 Courses.')
        return
    st.caption('Give a subject a deadline and I make sure it gets enough time every day to finish by then.')
    for i, key in enumerate(ss.cz_subs):
        o = M.find_owner(s, key)
        if not o:
            continue
        p = M.owner_progress(s, o)
        with st.container(border=True):
            own = M.is_self(o)
            st.toggle(f"**{'📖 ' if own else ''}{o['title']}** · {M.fmt_dur(p['left'])} of {'study' if own else 'video'} left", key=f'cz_s{i}_on')
            if not ss[f'cz_s{i}_on']:
                st.caption('Not planned for now.')
                continue
            a, b = st.columns([1, 1], vertical_alignment='bottom')
            a.date_input('Deadline (optional)', key=f'cz_s{i}_due', format='DD/MM/YYYY')
            b.segmented_control('Priority', list(PRIO), key=f'cz_s{i}_prio', required=True)
            with st.expander('More options'):
                c1, c2 = st.columns(2)
                c1.number_input('Max minutes a day (0 = no limit)', 0, 600, step=15, key=f'cz_s{i}_cap')
                if not own:      # your own material: your time estimates are the study time (the pace model checks them)
                    c2.selectbox('An hour of video takes me', list(PACE_LABEL.values()), key=f'cz_s{i}_pace')
                c1.number_input('Practice minutes a day', 0, 240, step=5, key=f'cz_s{i}_prac')
                c2.selectbox('Order', list(ORDER_LABEL.values()), key=f'cz_s{i}_order')
                st.pills('Study it on', DAYS7, selection_mode='multi', key=f'cz_s{i}_days')


def step_style(s):
    st.markdown('#### ⚙️ Session style')
    c1, c2, c3, c4 = st.columns(4)
    c1.selectbox('Focus block', [25, 30, 40, 45, 50, 60, 75, 90], key='cz_block', format_func=lambda x: f'{x} min')
    c2.selectbox('Short break', [0, 5, 10, 15, 20], key='cz_brk', format_func=lambda x: f'{x} min')
    c3.selectbox('Long break', [15, 20, 30, 45, 60], key='cz_long', format_func=lambda x: f'{x} min')
    c4.selectbox('Long break after', [0, 2, 3, 4], key='cz_every', format_func=lambda x: 'never' if not x else f'{x} blocks')
    c1, c2 = st.columns(2)
    c1.selectbox('Reviews & flashcards a day', [0, 10, 15, 20, 30], key='cz_review', format_func=lambda x: 'none' if not x else f'{x} min')
    c2.selectbox('Keep chapters whole up to', [45, 60, 90, 120, 180], key='cz_whole', format_func=lambda x: f'{x} min')
    st.checkbox('Hardest subject first, while I’m fresh', key='cz_hard')
    st.toggle('🤖 Use my learned pace', key='cz_ml_pace', help='Your timed sessions teach the coach how long an hour of video really takes you')
    st.toggle('🤖 Plan at my best times', key='cz_ml_times', help='The coach starts your day when you usually really study')


def preview(s, draft):
    """What the plan would look like with these settings (nothing is saved yet)."""
    view = view_of(s, draft)
    k, now = S.today_now()
    cfg = C.cfg_of(view)
    r = C.simulate(view, cfg, k, now_min=now, brain=S.brain())
    first7 = r['days'][:7]
    nd = next((d for d in r['days'] if d['sessions']), None)
    if nd:
        st.markdown(f"First study: **{'today' if nd['k'] == k else M.DAYS[M.dow(nd['k'])] + ' ' + M.fmt_day(nd['k'])}**, {len(nd['sessions'])} sessions from "
                    f"**{M.fmt_clock(nd['sessions'][0]['a'])}** to **{M.fmt_clock(nd['sessions'][-1]['b'])}**. "
                    f"Next 7 days: **{M.fmt_dur(sum(x['len'] for d in first7 for x in d['sessions']))}** of study.")
    else:
        st.warning('Nothing fits yet: check your study hours and subjects.')
    rows = []
    for x in r['subs']:
        late = x['sub']['due'] and x['total'] and (not x['finish'] or x['finish'] > x['sub']['due'])
        rows.append({'Subject': x['o']['title'], 'Finishes': (M.fmt_day(x['finish']) if x['finish'] else 'over a year') if x['total'] else 'done',
                     'Deadline': M.fmt_day(x['sub']['due']) if x['sub']['due'] else '–', '': '' if not x['sub']['due'] else ('⚠️ late' if late else '✅ on time')})
    if rows:
        st.dataframe(pd.DataFrame(rows), hide_index=True, width='stretch')
        if any(r[''] == '⚠️ late' for r in rows):
            st.caption('⚠️ late: more study time, a higher priority or a later deadline fixes it. You can also save now and use 🛠 Fix on the Coach page.')


def problems(draft) -> list[str]:
    out = []
    if not any(draft['coach']['days']):
        out.append('Give at least one day some study time (⏱ Study time).')
    if not any(x.get('on', True) for k, x in draft['coach']['subjects'].items() if k in st.session_state.cz_subs) and st.session_state.cz_subs:
        out.append('Switch on at least one subject (📚 Subjects).')
    return out


def save(s, draft):
    first = not C.coach_on(s)
    s['settings']['sleep'] = draft['sleep']
    s['settings']['cal'] = {**s['settings'].get('cal', {}), **draft['cal']}
    s['settings']['coach'] = draft['coach']
    finish_editing()
    S.plan_today(force=True)
    S.save('🧭 Your coach made your plan' if first else '💾 Saved. Your plan is updated')
    st.rerun()


# ---------------- first time: a wizard ----------------
def wizard(s):
    ss = st.session_state
    i = ss.cz_step
    st.progress((i + 1) / len(STEPS), text=f'Step {i + 1} of {len(STEPS)} · {STEPS[i]}')
    with st.container(border=True):
        [step_sleep, step_week, step_hours, step_subjects, lambda s: None][i](s)
        if i == len(STEPS) - 1:
            st.markdown('#### ✅ Here is your plan')
            draft = collect(s)
            preview(s, draft)
            with st.expander('⚙️ Fine-tune sessions (optional)'):
                step_style(s)
    b1, _, b2 = st.columns([2, 3, 2])
    if i > 0 and b1.button('← Back', width='stretch'):
        ss.cz_step = i - 1
        st.rerun()
    if i < len(STEPS) - 1:
        if b2.button('Next →', type='primary', width='stretch'):
            ss.cz_step = i + 1
            st.rerun()
    else:
        draft = collect(s)
        bad = problems(draft)
        for b in bad:
            st.error(b)
        if b2.button('✅ Make my plan', type='primary', width='stretch', disabled=bool(bad)):
            save(s, draft)


# ---------------- later: the same steps as tabs ----------------
def settings(s):
    tabs = st.tabs(STEPS[:4] + ['⚙️ Sessions'])
    with tabs[0]:
        step_sleep(s)
    with tabs[1]:
        step_week(s)
    with tabs[2]:
        step_hours(s)
    with tabs[3]:
        step_subjects(s)
    with tabs[4]:
        step_style(s)
    draft = collect(s)
    with st.expander('👀 Preview with these settings', expanded=False):
        preview(s, draft)
    bad = problems(draft)
    for b in bad:
        st.error(b)
    b1, b2, b3 = st.columns(3)
    if b1.button('💾 Save', type='primary', width='stretch', disabled=bool(bad)):
        save(s, draft)
    if b2.button('Cancel', width='stretch'):
        finish_editing()
        st.rerun()
    if b3.button('⏸ Turn the coach off', width='stretch'):
        s['settings']['coach']['on'] = False
        finish_editing()
        S.save('🧭 The coach is off. Your settings are kept')
        st.rerun()


def setup(s):
    begin(s)
    if C.coach_on(s):
        st.subheader('⚙ Coach settings')
        settings(s)
    else:
        st.markdown("**Let's make your study plan.** Five quick steps: when you sleep, what's fixed in your week, how much you want to study, "
                    'and your subjects. Change anything later.')
        wizard(s)
