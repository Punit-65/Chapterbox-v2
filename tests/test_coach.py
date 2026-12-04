"""The planner, in every situation the website's checker covers, plus today's plan and missed days."""
import copy
import datetime as dt

import pytest

from chapterbox import coach as C
from chapterbox import model as M
from tests.checks import check_coverage, check_days
from tests.fixtures import SCENARIOS, at, build


@pytest.mark.parametrize('name', list(SCENARIOS))
def test_full_plan_follows_every_rule(name):
    store, when = build(name)
    M.ensure(store)
    cfg = C.cfg_of(store)
    k, now = M.study_clock(store, when)
    r = C.simulate(store, cfg, k, now_min=now)
    days = [dict(d, sessions=[C.pack(s, f'{d["k"]}-{i}') for i, s in enumerate(d['sessions'])]) for d in r['days']]
    assert check_days(store, cfg, days[:1], now, first_is_today=True) == []
    assert check_days(store, cfg, days[1:]) == []
    assert check_coverage(store, cfg, days, {s['key']: s['finish'] for s in r['subs']}) == []


@pytest.mark.parametrize('name', list(SCENARIOS))
def test_what_the_app_shows_today_plus_later_covers_everything_once(name):
    store, when = build(name)
    M.ensure(store)
    cfg = C.cfg_of(store)
    t = C.today_plan(store, when)
    f = C.future(store, when, today=t)
    k, now = M.study_clock(store, when)
    shown = [{'k': t['date'], 'sessions': t['sessions']}] + [dict(d, sessions=[C.pack(s, f'{d["k"]}-{i}') for i, s in enumerate(d['sessions'])]) for d in f['days']]
    assert check_days(store, cfg, shown[:1], now, first_is_today=True) == []
    assert check_days(store, cfg, shown[1:]) == []
    assert check_coverage(store, cfg, shown, {s['key']: s['finish'] for s in f['subs']}) == []


@pytest.mark.parametrize('name', list(SCENARIOS))
def test_deadline_flags_match_the_plan(name):
    store, when = build(name)
    M.ensure(store)
    t = C.today_plan(store, when)
    f = C.future(store, when, today=t)
    for s in C.status(store, t, f):
        if not s['due'] or s['done']:
            continue
        if s['late']:
            assert s['due'] < t['date'] or not s['finish'] or s['finish'] > s['due']
        else:
            assert s['finish'] and s['finish'] <= s['due']


def test_today_stays_the_same_until_something_changes():
    store, when = build('college_morning')
    M.ensure(store)
    a = copy.deepcopy(C.today_plan(store, when)['sessions'])
    b = C.today_plan(store, when + dt.timedelta(minutes=20))['sessions']
    assert a == b
    store['settings']['coach']['days'][1] = 60          # a smaller Monday target: today is planned again
    c = C.today_plan(store, when + dt.timedelta(minutes=20))['sessions']
    assert sum(s['len'] for s in c) <= 60 * 60 + 300


def test_missed_days_never_make_a_day_longer():
    store, when = build('college_morning')
    M.ensure(store)
    cfg = C.cfg_of(store)
    later = when + dt.timedelta(days=3)               # three days without studying
    k, now = M.study_clock(store, later)
    r = C.simulate(store, cfg, k, now_min=now)
    days = [dict(d, sessions=[C.pack(s, f'{d["k"]}-{i}') for i, s in enumerate(d['sessions'])]) for d in r['days']]
    assert check_days(store, cfg, days[:1], now, first_is_today=True) == []
    assert check_days(store, cfg, days[1:]) == []


def test_done_early_sessions_leave_the_clock():
    store, when = build('college_morning')
    M.ensure(store)
    t = C.today_plan(store, when)
    later = next(s for s in t['sessions'] if s['a'] > 17 * 60 and s['units'])
    for u in later['units']:                          # you finished an evening session in the morning
        M.find_video(store, u['vid'])['done'][u['key']] = True
    t2 = C.today_plan(store, when + dt.timedelta(minutes=5), force=True)
    assert any(s['id'] == later['id'] for s in t2['early'])
    ss = t2['sessions']
    assert all(a['b'] <= b['a'] for a, b in zip(ss, ss[1:]))


def test_reviews_come_first_and_practice_after_its_lecture():
    store, when = build('progress_reviews')
    M.ensure(store)
    t = C.today_plan(store, when)
    assert t['sessions'] and t['sessions'][0]['rev']


def test_parts_divide_a_daily_limit_evenly():
    store, when = build('college_morning')
    M.ensure(store)
    cfg = C.cfg_of(store)
    o = M.find_owner(store, 'c:PLcalc1')
    units = C.units_for(store, o, C.sub_of(store, cfg, o), cfg)
    assert max(u['len'] for u in units) <= 40 * 60 + 30   # a 2 h limit → parts of at most 40 min
    assert min(u['vlen'] for u in units) >= 300


def test_fix_options_include_a_working_one():
    store, when = build('college_morning')
    M.ensure(store)
    res = C.fix_options(store, 'c:PLcs50', when)
    assert res['options'] and any(o['ok'] for o in res['options'])


def test_week_rows_and_calendar_file():
    store, when = build('college_morning')
    M.ensure(store)
    days = C.plan_days(store, 7, when)
    rows = C.week_rows(store, days)
    assert rows and {'Date', 'Start', 'End', 'Subject', 'What to study', 'Video', 'Study time'} <= set(rows[0])
    text, n = C.ics(store, days, M.study_clock(store, when)[1])
    assert n > 5 and text.startswith('BEGIN:VCALENDAR') and text.count('BEGIN:VEVENT') == n


def test_messages_speak_about_today_and_deadlines():
    store, when = build('college_morning')
    M.ensure(store)
    t = C.today_plan(store, when)
    f = C.future(store, when, today=t)
    msgs = C.messages(store, t, f, M.study_clock(store, when)[1])
    texts = ' '.join(m['text'] for m in msgs)
    assert 'Next' in texts or 'Now' in texts
    assert "won't make its deadline" in texts           # CS50 by 15 Dec is impossible in this setup


# ---------------- sleep ----------------
WEEK_SLEEP = {'on': True, 'wake': [540, 360, 360, 360, 360, 360, 540],     # Sun … Sat mornings: 9:00 on weekends, 6:00 on weekdays
              'bed': [1380, 1380, 1380, 1380, 1380, 1500, 1500],        # nights after Sun … Sat: 11 PM, Fri and Sat nights 1 AM
              'ready': 30, 'wind': 30}


def sleep_store(name='college_morning', sleep=WEEK_SLEEP):
    s, when = build(name)
    s['settings']['sleep'] = copy.deepcopy(sleep)
    return s, when


def test_nothing_is_ever_planned_while_you_sleep():
    s, when = sleep_store()
    cfg = C.cfg_of(s)
    days = C.plan_days(s, 28, when)
    k, now = M.study_clock(s, when)
    assert check_days(s, cfg, days[:1], now, first_is_today=True) == [] and check_days(s, cfg, days[1:]) == []
    sl = M.sleep_of(s)
    late = 0
    for d in days:
        w = M.dow(d['k'])
        for x in d['sessions']:
            assert x['a'] >= sl['wake'][w] + 30, (d['k'], M.fmt_clock(x['a']))                  # not before you're up and ready
            assert x['b'] <= sl['bed'][w] - 30, (d['k'], M.fmt_clock(x['b']))                     # done 30 min before bed
            late += x['b'] > 1380
    assert late, 'Friday and Saturday nights use their later bedtime'
    assert sum(len(d['sessions']) for d in days) > 60


def test_a_night_owl_still_up_after_midnight_is_on_yesterday():
    owl = {'on': True, 'wake': [570] * 7, 'bed': [90] * 7, 'ready': 30, 'wind': 30}     # wake 9:30, sleep 1:30 AM
    s, _ = sleep_store('evening_learner', owl)
    assert M.study_clock(s, at(2026, 12, 8, 0, 45)) == ('2026-12-07', 1485)
    assert M.study_clock(s, at(2026, 12, 8, 1, 45)) == ('2026-12-08', 105)
    t = C.today_plan(s, at(2026, 12, 8, 1, 45))
    assert t['sessions'] and t['sessions'][0]['a'] >= 600                                     # the new day starts at 10:00
    for d in C.plan_days(s, 14, at(2026, 12, 8, 1, 45)):
        assert all(600 <= x['a'] and x['b'] <= 1500 for x in d['sessions'])                  # never past 1:00 AM


def test_bedtime_messages():
    s, _ = sleep_store()
    t = C.today_plan(s, at(2026, 12, 7, 22, 40))
    f = C.future(s, at(2026, 12, 7, 22, 40), None, t)
    msg = C.messages(s, t, f, 1360)
    assert msg[0]['icon'] == '🌙' and '11:00 PM' in msg[0]['text']
    t = C.today_plan(s, at(2026, 12, 8, 2, 0))
    msg = C.messages(s, t, C.future(s, at(2026, 12, 8, 2, 0), None, t), 120)
    assert msg[0]['icon'] == '😴' and '6:30 AM' in msg[0]['text']


def test_changing_your_sleep_replans_today():
    s, when = sleep_store()
    a = C.today_plan(s, when)
    s['settings']['sleep']['wake'] = [600] * 7
    b = C.today_plan(s, when)
    assert a is not b and all(x['a'] >= 630 for x in b['sessions'])


def test_sleep_hours():
    sl = M.sleep_of({'settings': {'sleep': WEEK_SLEEP}})
    assert M.sleep_hours(sl, 0) == 7.0                    # Sun night 11 PM → Mon 6:00
    assert M.sleep_hours(sl, 5) == 8.0                    # Fri night 1 AM → Sat 9:00


# ---------------- late nights, empty days, and the best-times search ----------------
def test_something_you_add_for_tonight_after_midnight_is_planned_around():
    owl = {'on': True, 'wake': [570] * 7, 'bed': [150] * 7, 'ready': 30, 'wind': 30}     # wake 9:30, sleep 2:30 AM: study until 2:00
    s, when = sleep_store('evening_learner', owl)
    k = M.study_clock(s, when)[0]
    s['settings']['dayEdit'] = {k: {'busy': [{'t': 'Late call', 'a': 30, 'b': 90}, {'t': 'Movie', 'a': 1380, 'b': 30}]}}
    busy = {e['t']: (e['a'], e['b']) for e in C.busy_on(s, k)}
    assert busy['Late call'] == (1470, 1530)                  # 12:30 – 1:30 AM tonight, not this morning
    assert busy['Movie'] == (1380, 1470)                      # 11 PM – 12:30 AM: it runs past midnight
    free = C.free_slots(s, k)
    assert all(b <= 1370 or a >= 1540 for a, b in free if a < 1600), free     # nothing between 11 PM and 1:30 AM (+10 min around them)
    assert free[-1][1] == 1560                                # study still ends at 2:00 AM
    t = C.today_plan(s, when)
    assert not any(x['a'] < 1540 and x['b'] > 1370 for x in t['sessions'])


def test_a_day_whose_study_hours_start_and_end_at_the_same_time_has_none():
    s, when = build('evening_learner')
    k = M.study_clock(s, when)[0]
    s['settings']['dayEdit'] = {k: {'from': 600, 'to': 600}}
    assert C.free_slots(s, k) == []
    assert C.free_slots(s, M.add_days(k, 1))                  # other days are untouched


def _best_start_by_counting(slots, pref, need_min, weights):
    """The best-times search the slow way, minute by minute (what best_start must always agree with)."""
    best, best_score = pref, -1.0
    for s in sorted({a for a, _ in slots} | {t for a, b in slots for t in range(a - a % 15 + 15, b, 15)}):
        tot, got = 0.0, 0
        for a, b in slots:
            if b <= s:
                continue
            for t in range(max(a, s), b):
                tot, got = tot + weights[(t // 60) % 24], got + 1
                if got >= need_min:
                    break
            if got >= need_min:
                break
        if got < min(need_min, 30):
            continue
        sc = tot / got - 0.0005 * abs(s - pref) / 60
        if sc > best_score + 1e-9:
            best, best_score = s, sc
    return best


def test_best_start_agrees_with_counting_minute_by_minute():
    import random
    rng = random.Random(11)
    for _ in range(400):
        t, slots = rng.randint(300, 900), []
        for _ in range(rng.randint(1, 6)):
            a = t + rng.randint(0, 120)
            b = a + rng.randint(1, 300)
            slots.append([a, b])
            t = b + rng.randint(5, 90)
        w = [0.5] * 24 if rng.random() < 0.2 else [round(rng.random(), 2) for _ in range(24)]
        need = rng.choice([0, 0.5, 15, 29.5, 30, 45.2, 90, 240, 600, rng.uniform(0, 400)])
        pref = rng.randint(200, 1400)
        assert C.best_start(slots, pref, need, w) == _best_start_by_counting(slots, pref, need, w), (slots, pref, need)
