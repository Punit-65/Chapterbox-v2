"""What a study session saves, ticking chapters, the clock, the cached plan, and deleting a course (the app's actions)."""
import copy
import datetime as dt
import logging

import pytest
import streamlit as st

from chapterbox import coach as C
from chapterbox import model as M
from chapterbox import storage as ST
from chapterbox.ui import courses
from chapterbox.ui import state as S
from chapterbox.ui import watch
from tests.fixtures import build

logging.getLogger('streamlit').setLevel(logging.ERROR)      # "no ScriptRunContext": fine, these run without a browser


@pytest.fixture
def app(tmp_path):
    """The app's state without a browser: data in a file, the clock pinned to the scenario's morning."""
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


def chapter(s, u):
    v = M.find_video(s, u['vid'])
    return v, M.find_chapter(s, v, u['key'])


def lecture_session(t):
    """A planned session of whole chapters (not parts of one)."""
    return next(x for x in t['sessions'] if x['units'] and not x['prac'] and not x['rev'] and not any(u['cut'] for u in x['units']))


def test_a_session_counts_the_whole_part_even_though_the_player_moved_on(app):
    s, when = app
    sess = lecture_session(S.plan_today())
    S.start_session(sess['id'])
    for u in sess['units']:                    # while you watch, the player keeps saying how far you got
        v, c = chapter(s, u)
        S.watched(v, c, u['to'] - u['from'] - 5)
    later(when, 50)
    S.finish_session(rating=2)
    sd = s['stats'][M.study_clock(s, S.clock())[0]]
    video = sum(u['to'] - u['from'] for u in sess['units'])
    assert sd['s'] == video                    # not just the last few seconds that were left
    assert sd['c'] == len(sess['units'])
    assert sd['x'] == 50 * 60 - video
    assert M.streak(s, M.study_clock(s, S.clock())[0]) == 1
    assert all(chapter(s, u)[0]['done'][u['key']] for u in sess['units'])


def test_a_chapter_the_player_finished_during_the_session_still_counts(app):
    s, when = app
    sess = lecture_session(S.plan_today())
    S.start_session(sess['id'])
    v, c = chapter(s, sess['units'][0])
    S.watched(v, c, M.chapter_len(v, c))       # the chapter played to its end…
    S.set_done(v, c, True)                     # …and the Watch page ticked it
    later(when, 40)
    S.finish_session()
    assert s['stats'][M.study_clock(s, S.clock())[0]]['c'] == 1     # the others weren't watched: still to do
    assert not any(chapter(s, u)[0]['done'].get(u['key']) for u in sess['units'][1:])


def test_leaving_a_session_halfway_leaves_the_rest_to_do(app):
    """✓ Done after watching only part of a session: what you watched counts, nothing else is ticked or moved on, and the
    session stays in today's plan (it isn't done)."""
    s, when = app
    t = S.plan_today()
    sess = next(x for x in t['sessions'] if len(x['units']) >= 2 and not x['prac'] and not x['rev'] and not x.get('self'))
    S.start_session(sess['id'])
    u = sess['units'][0]
    v, c = chapter(s, u)
    half = u['from'] + (u['to'] - u['from']) // 2
    S.watched(v, c, half, u['from'])
    later(when, 20)
    S.finish_session(rating=3)
    k = M.study_clock(s, S.clock())[0]
    assert not v['done'].get(c['key']) and M.reach_of(v, c) == half
    assert (v.get('rate') or {}).get(c['key']) == 3
    for x in sess['units'][1:]:
        vv, cc = chapter(s, x)
        assert not vv['done'].get(cc['key']) and M.reach_of(vv, cc) == (vv.get('reach') or {}).get(cc['key'], 0) and not (vv.get('rate') or {}).get(cc['key'])
    assert s['stats'][k]['c'] == 0 and s['py']['sessions'][-1]['video'] == half - u['from']
    assert not C.session_done(s, sess, s['py']['today'])


def test_jumping_ahead_isnt_watching(app):
    s, when = app
    v = next(x for x in s['videos'] if not M.is_self(x) and M.chapter_len(x, M.chapters(s, x)[0]) > 900)
    c = M.chapters(s, v)[0]
    v.pop('reach', None)
    S.watched(v, c, 100, 0)
    S.watched(v, c, 800, 400)                  # started playing 5 minutes past what you had watched
    assert M.reach_of(v, c) == 100
    S.watched(v, c, 150, 125)                  # a short skip (under half a minute) is fine
    assert M.reach_of(v, c) == 150
    S.watched(v, c, 700)                       # (without knowing where it started playing: any position counts)
    assert M.reach_of(v, c) == 700


def test_a_lecture_session_keeps_how_long_its_video_really_played(app):
    s, when = app
    sess = lecture_session(S.plan_today())
    S.start_session(sess['id'])
    v, c = chapter(s, sess['units'][0])
    S.played(v, 240)
    S.played(v, 30)
    k = M.study_clock(s, S.clock())[0]
    assert s['py']['run']['played'] == 270 and not (s['stats'].get(k) or {}).get('s')    # the timer counts the time


def test_a_sessions_part_starts_where_you_stopped(app):
    """Only what you really watched counts, so a part planned after a stretch you haven't watched yet starts with it."""
    s, _ = app
    v = next(x for x in s['videos'] if not M.is_self(x) and any(M.chapter_len(x, c) >= 3600 and not x['done'].get(c['key']) for c in M.chapters(s, x)))
    c = next(c for c in M.chapters(s, v) if M.chapter_len(v, c) >= 3600 and not v['done'].get(c['key']))
    u = {'vid': v['id'], 'key': c['key'], 'from': 1800, 'to': 3000, 'cut': True}
    v.setdefault('reach', {})[c['key']] = 0
    assert S.unit_start(s, u) == 0
    v['reach'][c['key']] = 1200
    assert S.unit_start(s, u) == 1200
    v['reach'][c['key']] = 2400
    assert S.unit_start(s, u) == 2400
    v['reach'][c['key']] = 3000                # watched to the part's end already: it plays again from its start
    assert S.unit_start(s, u) == 1800


def test_what_was_already_done_before_the_session_isnt_counted_again(app):
    s, when = app
    t = S.plan_today()
    sess = next(x for x in t['sessions'] if len(x['units']) >= 2 and not any(u['cut'] for u in x['units']))
    v, c = chapter(s, sess['units'][0])
    v['done'][c['key']] = True                 # finished earlier (e.g. on the website)
    S.start_session(sess['id'])
    for u in sess['units'][1:]:
        vv, cc = chapter(s, u)
        S.watched(vv, cc, u['to'], u['from'])
    later(when, 30)
    S.finish_session()
    sd = s['stats'][M.study_clock(s, S.clock())[0]]
    assert sd['c'] == len(sess['units']) - 1


def test_ticking_a_chapter_that_isnt_part_of_the_session_counts_it_today(app):
    s, when = app
    sess = lecture_session(S.plan_today())
    S.start_session(sess['id'])
    inside = {(u['vid'], u['key']) for u in sess['units']}
    v = next(x for x in s['videos'] if not any((x['id'], c['key']) in inside for c in M.chapters(s, x)))
    c = M.chapters(s, v)[0]
    S.set_done(v, c, True)
    assert v['done'][c['key']] and s['stats'][M.study_clock(s, S.clock())[0]]['c'] == 1


def test_a_session_started_before_this_update_still_finishes(app):
    s, when = app
    sess = lecture_session(S.plan_today())
    S.start_session(sess['id'])
    for k in ('start_reach', 'already_done'):
        s['py']['run'].pop(k)
    for u in sess['units']:
        v, c = chapter(s, u)
        S.watched(v, c, u['to'])
    later(when, 30)
    S.finish_session()
    assert s['py']['run'] is None and s['stats'][M.study_clock(s, S.clock())[0]]['c'] == len(sess['units'])


def test_session_times_come_from_the_apps_clock(app):
    s, when = app
    sess = lecture_session(S.plan_today())
    S.start_session(sess['id'])
    assert s['py']['run']['start'] == when.timestamp()
    v, c = chapter(s, sess['units'][0])
    S.watched(v, c, sess['units'][0]['from'] + 300, sess['units'][0]['from'])
    later(when, 25)
    S.finish_session()
    rec = s['py']['sessions'][-1]
    assert rec['elapsed'] == 25 * 60 and rec['end'] - rec['start'] == 25 * 60
    assert s['blk'][-1][:2] == [int(when.timestamp() * 1000), int((when.timestamp() + 1500) * 1000)]
    assert s['hours'][when.hour] > 0


def test_the_days_after_today_are_planned_once_until_something_changes(app, monkeypatch):
    s, when = app
    calls = []
    real = C.future
    monkeypatch.setattr(C, 'future', lambda *a, **k: calls.append(1) or real(*a, **k))
    t = S.plan_today()
    f1, f2 = S.plan_future(t), S.plan_future(t)
    assert f1 is f2 and len(calls) == 1
    sess = lecture_session(t)
    v, c = chapter(s, sess['units'][0])
    v['done'][c['key']] = True                 # something the plan depends on changed
    S.plan_future(t)
    assert len(calls) == 2


def test_rating_a_chapter_replaces_a_difficulty_set_by_hand(app):
    s, _ = app
    v = s['videos'][0]
    c = M.chapters(s, v)[0]
    v['diffSet'] = {c['key']: 5}
    S.rate(v, c, 1)
    assert v['rate'][c['key']] == 1 and c['key'] not in v['diffSet']


def test_the_revise_star_on_a_finished_chapter_brings_it_back_for_review(app):
    s, _ = app
    v = next(x for x in s['videos'] if x.get('course') == 'PLnesoC')
    c = M.chapters(s, v)[0]
    v['done'][c['key']] = True
    v['rate'] = {c['key']: 1}                  # rated easy: no review…
    watch.toggle_star(v, c)                    # …until you star it
    assert v['rev'][c['key']]['k'] == 'm' and v['rev'][c['key']]['s'] == 0
    v['rev'][c['key']]['s'] = 2                # two reviews into it
    v['rate'][c['key']] = 2
    watch.toggle_star(v, c)                    # unstarring a chapter rated OK keeps its reviews (and their progress)
    assert v['rev'][c['key']] == {'k': 'm', 's': 2, 'due': v['rev'][c['key']]['due']}
    v['rate'][c['key']] = 1
    watch.toggle_star(v, c)
    watch.toggle_star(v, c)                    # rated easy and unstarred again: nothing to review any more
    assert c['key'] not in v['rev']


def test_deleting_a_course_leaves_nothing_pointing_at_it(app):
    s, when = app
    t = S.plan_today()
    sess = lecture_session(t)
    key = sess['s']
    o = M.find_owner(s, key)
    S.start_session(sess['id'])
    st.session_state.fix = key
    st.session_state.ask_rating = True
    s['currentId'] = sess['units'][0]['vid']
    assert key in s['settings']['coach']['subjects']
    courses.delete_owner(s, o)
    assert M.find_owner(s, key) is None and not any(v.get('course') == o['id'] for v in s['videos'])
    assert key not in s['settings']['coach']['subjects']
    assert s['py']['run'] is None and not st.session_state.ask_rating
    assert s['currentId'] is None and st.session_state.watch is None and st.session_state.fix is None
    t2 = s['py']['today']
    assert not any(x['s'] == key for x in t2['sessions'] + t2.get('early', []))      # not shown as "done" either
    assert t2['sessions']                                                           # the rest of today is planned again


def test_sessions_of_deleted_lectures_dont_show_as_done():
    s, when = build('evening_learner')
    M.ensure(s)
    t = C.today_plan(s, when)
    gone = lecture_session(t)
    ids = {u['vid'] for u in gone['units']}
    s['videos'] = [v for v in s['videos'] if v['id'] not in ids]
    assert C.removed(s, gone)
    t2 = C.today_plan(s, when, force=True)
    assert gone['id'] not in [x['id'] for x in t2['sessions'] + t2['early']]
    assert copy.deepcopy(t2) == t2
