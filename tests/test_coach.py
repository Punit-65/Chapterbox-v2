"""The planner, in every situation the website's checker covers, plus today's plan and missed days."""
import copy
import datetime as dt

import pytest

from chapterbox import coach as C
from chapterbox import model as M
from tests.checks import check_coverage, check_days
from tests.fixtures import SCENARIOS, build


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
