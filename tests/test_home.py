"""🏠 Home, YPT style: time per subject today, the board's subjects, tasks, D-days and calendar, and what each tap does."""
import copy
import datetime as dt
import json
import logging

import pytest
import streamlit as st

from chapterbox import coach as C
from chapterbox import model as M
from chapterbox import storage as ST
from chapterbox.ui import home as H
from chapterbox.ui import state as S
from tests.fixtures import build

logging.getLogger('streamlit').setLevel(logging.ERROR)      # "no ScriptRunContext": fine, these run without a browser
NOW_MS = 1765180000000


@pytest.fixture
def app(tmp_path):
    st.session_state.clear()
    s, when = build('evening_learner')
    M.ensure(s)
    st.session_state.storage = ST.LocalStorage(str(tmp_path / 'data.json'))
    st.session_state.store = s
    st.session_state._clock = when
    yield s, when
    st.session_state.clear()


def later(when, minutes):
    st.session_state._clock = when + dt.timedelta(minutes=minutes)


def board(s):
    k, now = S.today_now()
    return H.board_data(s, k, now)


def row(b, key):
    return next(x for x in b['subjects'] if x['key'] == key)


# ---------------- the time per subject adds up to the day's total ----------------
def test_time_per_subject_adds_up_to_the_days_total(app):
    s, when = app
    k = M.study_clock(s, when)[0]
    t = S.plan_today()
    lec = next(x for x in t['sessions'] if x['units'] and not x['prac'])
    S.start_session(lec['id'])
    later(when, 70)                                             # 70 minutes for this lecture session (video + notes)
    S.finish_session(rating=2)
    S.start_self('c:PLcalc1', 'questions')
    later(when, 100)
    S.finish_session(minutes=25)
    S.start_self(None, 'read')                                 # no subject
    later(when, 120)
    S.finish_session(minutes=15)
    S.log_self(k, 10, 'c:PLcs50', 'notes')
    per = M.subject_secs(s, k)
    total = M.studied(s['stats'][k])
    assert per[lec['s']] >= 70 * 60 - 1                         # the whole session, not just the video in it
    assert per['c:PLcalc1'] == 25 * 60 and per.get('c:PLcs50', 0) >= 10 * 60
    assert sum(per.values()) == pytest.approx(total - 15 * 60)  # what's left is the time without a subject
    b = board(s)
    assert row(b, H.OTHER)['secs'] == pytest.approx(15 * 60, abs=1)
    assert sum(x['secs'] for x in b['subjects']) == pytest.approx(total, abs=1)


def test_next_up_prefers_the_lecture_you_were_on():
    s, _ = build('evening_learner')
    M.ensure(s)
    o = M.find_owner(s, 'c:PLcs50')
    vids = M.course_videos(s, o)
    assert M.next_up(s, o)[0] is vids[0]
    s['currentId'] = vids[2]['id']
    v, c = M.next_up(s, o)
    assert v is vids[2] and c['key'] == M.chapters(s, vids[2])[0]['key']
    for v in vids:
        v['done'] = {c['key']: True for c in M.chapters(s, v)}
    assert M.next_up(s, o) is None


# ---------------- ✏️ to-dos and 🎯 D-days ----------------
def test_todos_carry_over_until_done():
    s = M.ensure(M.empty_store())
    a = M.add_todo(s, '  Finish   assignment 3 ', None, '2026-12-07', NOW_MS)
    b = M.add_todo(s, 'Revise integration', None, '2026-12-07', NOW_MS + 1)
    assert a['text'] == 'Finish assignment 3' and M.add_todo(s, '   ', None, '2026-12-07', NOW_MS) is None
    M.tick_todo(s, b['id'], '2026-12-07')
    assert [x['id'] for x in M.todos_for(s, '2026-12-07')] == [a['id'], b['id']]     # done ones go to the end
    assert [x['id'] for x in M.todos_for(s, '2026-12-08')] == [a['id']]              # yesterday's undone one carries over
    M.tick_todo(s, a['id'], '2026-12-08')
    assert [x['id'] for x in M.todos_for(s, '2026-12-08')] == [a['id']]              # ticked today: still in today's list
    assert M.todos_for(s, '2026-12-09') == []
    M.tick_todo(s, a['id'], '2026-12-09')                                            # unticked: back again
    assert 'doneOn' not in a and M.todos_for(s, '2026-12-09') == [a]
    assert M.del_todo(s, a['id']) and not M.del_todo(s, a['id'])
    M.add_todo(s, 'new', 'c:nope', '2027-03-01', NOW_MS + 2)                         # a subject that doesn't exist isn't kept
    assert all(x['id'] != b['id'] for x in s['py']['todos']) and 's' not in s['py']['todos'][-1]   # done ones are forgotten after 60 days


def test_d_days():
    s = M.ensure(M.empty_store())
    assert M.add_dday(s, 'Finals', 'not a date', NOW_MS) is None
    x = M.add_dday(s, '  Board   exams ', '2027-02-15', NOW_MS)
    M.add_dday(s, '', '2027-01-10', NOW_MS + 1)
    assert [y['t'] for y in s['py']['ddays']] == ['D-day', 'Board exams']
    assert M.del_dday(s, x['id']) and len(s['py']['ddays']) == 1


def test_todos_and_d_days_from_two_devices_merge_and_backups_bring_them_once():
    base = M.ensure(M.empty_store())
    M.add_todo(base, 'shared', None, '2026-12-07', NOW_MS)
    mine, theirs = copy.deepcopy(base), copy.deepcopy(base)
    M.add_todo(mine, 'on my laptop', None, '2026-12-07', NOW_MS + 1)
    M.add_todo(theirs, 'on my phone', None, '2026-12-07', NOW_MS + 2)
    M.tick_todo(theirs, theirs['py']['todos'][0]['id'], '2026-12-07')
    M.add_dday(theirs, 'Finals', '2027-03-01', NOW_MS)
    ST.merge_into(mine, copy.deepcopy(base), theirs)
    assert [x['text'] for x in mine['py']['todos']] == ['shared', 'on my laptop', 'on my phone']
    assert mine['py']['todos'][0]['done'] and mine['py']['ddays'][0]['t'] == 'Finals'
    fresh = M.ensure(M.empty_store())
    for _ in range(2):
        ST.merge_backup(fresh, json.loads(ST.export_backup(mine)))
    assert len(fresh['py']['todos']) == 3 and len(fresh['py']['ddays']) == 1


# ---------------- what the board shows ----------------
def test_the_board_lists_todays_subjects_first_with_what_start_does(app):
    s, when = app
    b = board(s)
    t = S.plan_today()
    planned = list(dict.fromkeys(x['s'] for x in t['sessions'] if x.get('s')))
    keys = [x['key'] for x in b['subjects']]
    assert keys[:len(planned)] == planned and keys[-1] == H.OTHER                         # in the order you'll do them, "Other" last
    first = next(x for x in t['sessions'] if x['s'] == planned[0])
    assert row(b, planned[0])['sub'] == f"{M.fmt_clock(first['a'])} · {C.session_what(s, first)}"
    rest = [x for x in b['subjects'] if x['key'] not in planned and x['key'] != H.OTHER]
    assert all(x['sub'].startswith('Up next · ') for x in rest)
    assert b['total'] == 0 and b['goal'] == C.target_min(s, C.cfg_of(s), b['cal']['today']) * 60 and b['run'] is None
    assert b['date'] == 'Tuesday, 8 Dec' and b['hello'].startswith('Good morning')


def test_the_board_shows_whats_running_and_ticks_from_it(app):
    s, when = app
    S.start_self('c:PLcalc1', 'questions', goal=300)
    later(when, 3)
    r = board(s)['run']
    assert r['s'] == 'c:PLcalc1' and r['elapsed'] == 180 and r['goal'] == 300 and r['page'] == 'home'
    assert r['title'] == 'Calculus 1 (Prof. Leonard)' and 'Solving questions' in r['what']
    S.cancel_session()
    S.start_self(None, 'other')
    assert board(s)['run']['s'] == H.OTHER and board(s)['run']['title'] == '✏️ Other study'


def test_tasks_are_the_plan_then_your_todos_then_reviews_due(app):
    s, when = app
    k = M.study_clock(s, when)[0]
    t = S.plan_today()
    M.add_todo(s, 'Email the professor', 'c:PLcs50', k, NOW_MS)
    M.add_todo(s, 'From yesterday', None, M.add_days(k, -1), NOW_MS + 1)
    b = board(s)
    plan = [x for x in b['tasks'] if x['kind'] == 'plan']
    assert [x['id'] for x in plan] == [x['id'] for x in t['sessions']]
    assert [x['hl'] for x in plan].count(True) == 1 and plan[0]['hl'] and plan[0]['state'] == 'next'
    todos = [x for x in b['tasks'] if x['kind'] == 'todo']
    assert [(x['title'], x['sub']) for x in todos] == [('From yesterday', f"from {M.fmt_day(M.add_days(k, -1))}"), ('Email the professor', 'CS50x 2026')]
    assert not any(x['kind'] == 'link' for x in b['tasks'])
    v = next(x for x in s['videos'] if M.chapters(s, x))
    M.add_cards(s, v, M.chapters(s, v)[0]['key'], [{'q': 'a?', 'a': 'b'}], 'you', k, NOW_MS)
    link = next(x for x in board(s)['tasks'] if x['kind'] == 'link')
    assert link['page'] == 'self' and link['sub'] == '1 card due'


def test_d_days_mine_first_then_subject_deadlines(app):
    s, when = app
    k = M.study_clock(s, when)[0]
    s['settings']['coach']['subjects']['c:PLcs50']['due'] = M.add_days(k, 10)
    M.add_dday(s, 'Finals', M.add_days(k, 30), NOW_MS)
    M.add_dday(s, 'Old one', M.add_days(k, -2), NOW_MS + 1)
    b = board(s)
    assert [(x['t'], x['n'], x['mine']) for x in b['ddays'][:2]] == [('Finals', 30, True), ('CS50x 2026', 10, False)]
    assert sorted(x['n'] for x in b['mine']) == [-2, 30]                                 # (the past one can still be removed)


def test_the_calendar_gets_every_day_you_studied_and_its_goal(app):
    s, when = app
    k = M.study_clock(s, when)[0]
    s['stats'][M.add_days(k, -1)] = {'s': 3000, 'c': 1, 'x': 600}
    s['stats'][M.add_days(k, -2)] = {'s': 30, 'c': 0}
    s['settings']['offDays'] = {M.add_days(k, -3): True}
    c = board(s)['cal']
    assert c['days'][M.add_days(k, -1)] == 3600 and M.add_days(k, -2) not in c['days']
    assert c['goals'][M.add_days(k, -1)] == C.target_min(s, C.cfg_of(s), M.add_days(k, -1)) * 60
    assert c['off'] == [M.add_days(k, -3)] and c['today'] == k and c['open'] is True


# ---------------- what a tap does ----------------
def test_start_on_a_subject_starts_its_planned_session_in_the_player(app):
    s, when = app
    t = S.plan_today()
    first = t['sessions'][0]
    assert H.act({'t': 'start', 'key': first['s']}) == 'watch'
    assert s['py']['run']['id'] == first['id'] and st.session_state.watch['play']
    assert H.act({'t': 'start', 'key': 'c:PLcalc1'}) is None                     # one timer at a time
    H.act({'t': 'stop'})
    assert st.session_state.ask_rating


def test_start_on_a_subject_without_a_plan_continues_where_you_were(app):
    s, when = app
    s['settings']['coach']['on'] = False
    o = M.find_owner(s, 'c:PLcalc1')
    v, c = M.next_up(s, o)
    assert H.act({'t': 'start', 'key': 'c:PLcalc1'}) == 'watch'
    run = s['py']['run']
    assert run['free'] and run['s'] == 'c:PLcalc1' and run['units'][0]['vid'] == v['id'] and st.session_state.watch['vid'] == v['id']
    H.act({'t': 'cancel'})
    assert s['py']['run'] is None


def test_start_on_your_own_material_and_on_other_is_a_timer_right_here(app):
    s, when = app
    o = M.new_material(s, 'NCERT Physics', 'book', M.parse_topics('Units 45m\nMotion 1h', 45), NOW_MS)
    key = M.owner_key(o)
    if C.coach_on(s):
        s['settings']['coach']['on'] = False
    assert H.act({'t': 'start', 'key': key}) is None
    run = s['py']['run']
    assert run['self'] and run['s'] == key and run['units'][0]['vid'] == M.course_videos(s, o)[0]['id']
    S.cancel_session()
    assert H.act({'t': 'start', 'key': H.OTHER}) is None
    assert s['py']['run']['self'] and s['py']['run']['s'] is None and s['py']['run']['kind'] == 'other'


def test_starting_planned_tasks_goes_where_they_happen(app):
    s, when = app
    s['settings']['coach'].update(review=15, subjects={**s['settings']['coach']['subjects'], 'c:PLnesoC': {**s['settings']['coach']['subjects'].get('c:PLnesoC', {}), 'prac': 20}})
    t = S.plan_today(force=True)
    prac = next(x for x in t['sessions'] if x.get('prac'))
    assert H.act({'t': 'task', 'id': prac['id']}) is None and s['py']['run']['id'] == prac['id']     # practice: just the timer
    S.cancel_session()
    lec = next(x for x in t['sessions'] if x['units'] and not x.get('prac'))
    assert H.act({'t': 'task', 'id': lec['id']}) == 'watch'
    S.cancel_session()
    assert H.act({'t': 'task', 'id': 'gone'}) is None and s['py']['run'] is None


def test_todo_d_day_calendar_and_page_taps(app):
    s, when = app
    k = M.study_clock(s, when)[0]
    H.act({'t': 'todo_add', 'text': 'Lab record', 'key': 'c:PLcs50'})
    x = s['py']['todos'][-1]
    assert x['text'] == 'Lab record' and x['s'] == 'c:PLcs50' and x['day'] == k
    H.act({'t': 'todo_tick', 'id': x['id']})
    assert x['done'] and x['doneOn'] == k
    H.act({'t': 'todo_del', 'id': x['id']})
    assert s['py']['todos'] == []
    H.act({'t': 'dday_add', 'text': 'Finals', 'date': M.add_days(k, 20)})
    assert board(s)['ddays'][0] == {'t': 'Finals', 'n': 20, 'date': M.fmt_day(M.add_days(k, 20)), 'mine': True}
    H.act({'t': 'dday_del', 'id': s['py']['ddays'][0]['id']})
    assert s['py']['ddays'] == []
    H.act({'t': 'hm', 'open': False})
    assert s['settings']['hmOpen'] is False and board(s)['cal']['open'] is False
    assert H.act({'t': 'page', 'p': 'self'}) == 'self' and H.act({'t': 'page', 'p': 'evil'}) is None
    assert H.act({'t': 'setup'}) == 'coach' and st.session_state.show_setup
    saved = json.loads(open(st.session_state.storage.path).read())
    assert saved['settings']['hmOpen'] is False                                     # every tap is saved
