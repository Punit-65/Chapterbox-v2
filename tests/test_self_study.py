"""📖 Self study: own material, the self-study timer and log, the daily self-study block, flashcards, backups."""
import copy
import datetime as dt
import json
import logging

import pytest
import streamlit as st

from chapterbox import coach as C
from chapterbox import ml
from chapterbox import model as M
from chapterbox import storage as ST
from chapterbox.ui import state as S
from tests.fixtures import build

logging.getLogger('streamlit').setLevel(logging.ERROR)
NOW_MS = 1764900000000

BOOK = """Ch 1 · Units and measurement — 45m
Ch 2 · Motion in a straight line (1h 30m)
Ch 3 · Motion in a plane p. 52-80
Exercise 3.1 questions, 1:15"""


def with_book(s, text=BOOK, title='NCERT Physics'):
    return M.new_material(s, title, 'book', M.parse_topics(text, 45, 4), NOW_MS)


# ---------------- reading a topic list ----------------
@pytest.mark.parametrize('line,title,minutes,pages', [
    ('1. Units and dimensions — 45m', '1. Units and dimensions', 45, ''),
    ('- Vectors (1h 30m)', 'Vectors', 90, ''),
    ('* Kinematics, 1:30', 'Kinematics', 90, ''),
    ('Laws of motion - 90', 'Laws of motion', 90, ''),
    ('Integration 1h30', 'Integration', 90, ''),
    ('Gravitation 1.5h', 'Gravitation', 90, ''),
    ('Class 12 revision: 3 h 15 min', 'Class 12 revision', 195, ''),
    ('Probability [45 mins]', 'Probability', 45, ''),
    ('Work, energy and power p. 120-150', 'Work, energy and power', 124, 'p. 120–150'),
    ('Chapter 3', 'Chapter 3', 40, ''),                       # a number without - or : before it is part of the title
    ('Ch 2: 1D motion', 'Ch 2: 1D motion', 40, ''),
    ("Newton's 3 laws", "Newton's 3 laws", 40, ''),
    ('Exercise 4.2', 'Exercise 4.2', 40, ''),
    ('Matrices (m x n)', 'Matrices (m x n)', 40, ''),
])
def test_topic_lines_are_read_with_their_time_and_pages(line, title, minutes, pages):
    assert M.parse_topics(line, 40, 4) == [{'title': title, 'min': minutes, 'pages': pages}]


def test_empty_lines_are_skipped_and_times_stay_sensible():
    got = M.parse_topics('\n  \n---\nTiny 1m\nHuge 20h\n', 30)
    assert [(t['title'], t['min']) for t in got] == [('Tiny', 5), ('Huge', 600)]


# ---------------- your own material as a subject ----------------
def test_own_material_is_a_subject_but_not_a_youtube_course():
    s, _ = build('evening_learner')
    M.ensure(s)
    o = with_book(s)
    vids = M.course_videos(s, o)
    assert [v['title'] for v in vids] == ['Ch 1 · Units and measurement', 'Ch 2 · Motion in a straight line', 'Ch 3 · Motion in a plane', 'Exercise 3.1 questions']
    assert [v['duration'] for v in vids] == [2700, 5400, 116 * 60, 4500] and vids[2]['pages'] == 'p. 52–80'
    assert o in M.owners(s) and o not in M.yt_owners(s) and M.materials(s) == [o]
    assert all(M.is_self(v) and v['ytId'].startswith('self-') for v in vids)
    assert M.owner_progress(s, o) == {'done': 0, 'total': 4, 'left': sum(v['duration'] for v in vids)}
    assert C.sub_of(s, C.cfg_of(s), o)['pace'] == 1.0              # your estimates are study time already


def test_editing_material_keeps_progress_and_order():
    s = M.ensure(M.empty_store())
    o = with_book(s)
    a, b, c, d = M.course_videos(s, o)
    a['done']['0'] = True
    b['reach'] = {'0': 600}
    rows = [{'id': b['id'], 'title': 'Motion (1D)', 'min': 100, 'pages': '', 'done': False},
            {'id': a['id'], 'title': a['title'], 'min': 45, 'pages': '', 'done': True},
            {'id': None, 'title': 'Revision test', 'min': 60, 'pages': 'p. 1–10', 'done': False}]
    res = M.update_material(s, o, rows, NOW_MS)
    vids = M.course_videos(s, o)
    assert res == {'added': 1, 'removed': 2}
    assert [v['title'] for v in vids] == ['Motion (1D)', 'Ch 1 · Units and measurement', 'Revision test']
    assert vids[0] is b and vids[0]['reach'] == {'0': 600} and vids[0]['duration'] == 6000 and vids[1]['done'] == {'0': True}
    assert not any(v['id'] in (c['id'], d['id']) for v in s['videos'])


def test_self_study_time_counts_like_any_study_and_can_be_taken_back():
    s = M.ensure(M.empty_store())
    M.credit_self(s, '2026-12-05', 1800, 'c:book', 'questions')
    M.credit_self(s, '2026-12-05', 600, None, 'read')
    sd = s['stats']['2026-12-05']
    assert (sd['x'], sd['ss'], sd['sk'], sd['p']) == (2400, 2400, {'questions': 1800, 'read': 600}, {'c:book': 1800})
    assert M.studied(sd) == 2400 and M.streak(s, '2026-12-05') == 1          # a day of only self study keeps the streak
    M.credit_self(s, '2026-12-05', -5000, 'c:book', 'questions')
    assert (sd['x'], sd['ss'], sd['sk']['questions'], sd['p']['c:book']) == (0, 0, 0, 0)


# ---------------- 🃏 flashcards: the website's format and schedule ----------------
def test_flashcards_follow_the_websites_schedule():
    x = {'iv': 0, 'ef': 2.5, 'n': 0}
    steps = []
    for g in (3, 3, 3, 4, 2, 1, 3):
        M.grade_card(x, g, '2026-12-05')
        steps.append((x['iv'], round(x['ef'], 2), x['n']))
    assert steps == [(1, 2.5, 1), (3, 2.5, 2), (8, 2.5, 3), (26, 2.65, 4), (31, 2.5, 5), (1, 2.3, 0), (1, 2.3, 1)]     # 7.5 → 8: rounds like JavaScript
    assert x['due'] == '2026-12-06' and x['last'] == '2026-12-05'
    y = {'iv': 5, 'ef': 2.5, 'n': 3}
    M.grade_card(y, 3, '2026-12-05')
    assert y['iv'] == 13                         # 12.5 rounds up like JavaScript's Math.round (Python's round gives 12)
    assert M.next_iv({'iv': 0, 'ef': 2.5, 'n': 0}, 4) == 3


def test_cards_from_notes_and_where_they_belong():
    notes = 'Key points\nQ: What is a vector?\nA: A quantity with size and direction\nspeed :: how fast, without direction\nQ: unanswered'
    assert M.cards_from_notes(notes) == [{'q': 'What is a vector?', 'a': 'A quantity with size and direction'}, {'q': 'speed', 'a': 'how fast, without direction'}]
    s = M.ensure(M.empty_store())
    o = with_book(s)
    v = M.course_videos(s, o)[0]
    assert M.add_cards(s, v, '0', M.cards_from_notes(notes), 'notes', '2026-12-05', NOW_MS) == 2
    assert M.add_cards(s, v, '0', [{'q': 'what is a VECTOR?', 'a': 'again'}], 'you', '2026-12-05', NOW_MS) == 0     # no duplicates
    card = s['cards'][0]
    assert set(card) == {'id', 'v', 'k', 'q', 'a', 'due', 'iv', 'ef', 'n', 'src'} and card['id'].startswith('k')
    assert len(M.due_cards(s, '2026-12-05')) == 2 and M.due_cards(s, '2026-12-04') == []
    csv = M.cards_csv(s)
    assert csv.startswith('#separator:Comma\n#html:false\n#tags column:3\n') and '"ChapterBox::NCERT_Physics"' in csv
    s['videos'] = [x for x in s['videos'] if x['id'] != v['id']]
    assert M.due_cards(s, '2026-12-05') == []                                         # cards of a deleted topic don't come up


# ---------------- the planner: a daily self-study block, and your own material ----------------
def coach_store(scenario='evening_learner', **co):
    s, when = build(scenario)
    M.ensure(s)
    s['settings']['coach'].update(co)
    return s, when


def lectures(t):
    return [x for x in t['sessions'] if x['units']]


def test_a_daily_self_study_block_comes_after_the_lectures():
    s, when = coach_store(selfMin=45)
    t = C.today_plan(s, when)
    mine = [x for x in t['sessions'] if x.get('self')]
    assert len(mine) == 1 and mine[0]['len'] == 45 * 60
    assert mine[0]['a'] >= max(x['b'] for x in lectures(t))
    k = M.study_clock(s, when)[0]
    target = C.target_min(s, C.cfg_of(s), k) * 60
    assert sum(x['len'] for x in t['sessions']) <= target + 300                       # it is part of the day's study time
    assert C.session_name(s, mine[0]) == '📖 Self study'
    assert not any(a['a'] < b['b'] and b['a'] < a['b'] for a in t['sessions'] for b in t['sessions'] if a is not b)


def test_self_study_first_thing_and_only_on_chosen_days():
    s, when = coach_store(selfMin=30, selfWhen='first')
    t = C.today_plan(s, when)
    first = [x for x in t['sessions'] if not x.get('rev')][0]
    assert first.get('self') and first['len'] == 1800
    k = M.study_clock(s, when)[0]
    s2, _ = coach_store(selfMin=30, selfDays=[d for d in range(7) if d != M.dow(k)])
    assert not any(x.get('self') for x in C.today_plan(s2, when)['sessions'])
    f = C.future(s2, when, None, C.today_plan(s2, when))
    assert all(any(x.get('self') for x in d['sessions']) for d in f['days'][:6] if d['k'] != k and not d['off'] and d['sessions'])


def test_a_finished_self_study_block_isnt_planned_again_today():
    s, when = coach_store(selfMin=45)
    t = C.today_plan(s, when)
    blk = next(x for x in t['sessions'] if x.get('self'))
    t['marks'] = {blk['id']: True}
    assert C.session_done(s, blk, t)
    t2 = C.today_plan(s, when, force=True)
    assert [x['id'] for x in t2['sessions'] + t2['early'] if x.get('self')] == [blk['id']]


def test_self_study_goes_on_after_every_course_is_done():
    s, when = coach_store(selfMin=30)
    for v in s['videos']:
        v['done'] = {c['key']: True for c in M.chapters(s, v)}
    t = C.today_plan(s, when, force=True)
    f = C.future(s, when, None, t)
    assert any(x.get('self') for x in t['sessions'])
    assert len(f['days']) == 14 and sum(1 for d in f['days'] if any(x.get('self') for x in d['sessions'])) >= 10


def test_less_time_for_lectures_means_later_finishes():
    s0, when = coach_store()
    s1, _ = coach_store(selfMin=90)
    f0, f1 = (C.future(x, when, None, C.today_plan(x, when)) for x in (s0, s1))
    fin = lambda f: {x['key']: x['finish'] or '9999' for x in f['subs']}
    assert all(fin(f1)[k] >= v for k, v in fin(f0).items())
    assert any(fin(f1)[k] > v for k, v in fin(f0).items())


def test_own_material_is_planned_like_a_course():
    s, when = coach_store()
    s['videos'], s['courses'] = [], []                                 # only a book, no YouTube at all
    o = with_book(s)
    t = C.today_plan(s, when, force=True)
    us = [u for x in t['sessions'] for u in x['units']]
    assert us and {x['s'] for x in t['sessions'] if x['units']} == {M.owner_key(o)}
    v1 = M.course_videos(s, o)[0]
    first = next(u for u in us if u['vid'] == v1['id'])
    assert first['vlen'] == 2700 and next(x for x in t['sessions'] if x['units'])['len'] >= 2700   # pace 1.0: 45 minutes of study
    assert C.session_name(s, t['sessions'][0]).startswith('📖 ')
    assert C.unit_label(s, first) == 'Ch 1 · Units and measurement'
    v3 = M.course_videos(s, o)[2]
    assert C.unit_label(s, {'vid': v3['id'], 'key': '0', 'from': 0, 'to': 3480, 'cut': True}) == 'Ch 3 · Motion in a plane (p. 52–66)'
    st_ = {x['key']: x for x in C.status(s, t, C.future(s, when, None, t))}
    assert st_[M.owner_key(o)]['finish']


def test_ideas_for_self_study_time():
    s, when = coach_store()
    k = M.study_clock(s, when)[0]
    v = next(x for x in s['videos'] if x.get('course') == 'PLcs50')
    c = M.chapters(s, v)[1]
    v['doubts'] = [{'id': 'q1', 't': c['start'] + 70, 'at': 5, 'note': 'why malloc?'}]
    v['stars'] = {c['key']: True}
    s['stats'][k] = {'s': 1500, 'c': 1, 'o': {'c:PLcs50': 1500}}
    o = with_book(s)
    M.add_cards(s, v, c['key'], [{'q': 'a', 'a': 'b'}], 'you', k, NOW_MS)
    ideas = C.self_ideas(s, k)
    assert [i['icon'] for i in ideas][:3] == ['❓', '🃏', '✍️']
    assert ideas[0]['what'] == ('doubt', v['id'], c['key'], 70) and 'why malloc?' in ideas[0]['text']
    assert any(i['what'] == ('topic', M.course_videos(s, o)[0]['id']) for i in ideas)
    assert any(i['icon'] == '⭐' for i in ideas)
    blk = {'self': True, 'units': [], 's': None}
    assert C.session_what(s, blk).startswith('❓ 1 to clear up')


# ---------------- the timer, the log, sessions on your own material ----------------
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


def test_the_timer_for_studying_without_a_video(app):
    s, when = app
    S.start_self('c:PLcalc1', 'questions', goal=300)
    run = s['py']['run']
    assert run['self'] and run['goal'] == 300 and run['kind'] == 'questions' and run['units'] == []
    later(when, 200)                                                     # forgot to stop it
    S.finish_session(minutes=50, note='Exercise 2.3, Q1–Q12', kind='questions')
    k = M.study_clock(s, S.clock())[0]
    sd = s['stats'][k]
    assert (sd['ss'], sd['x'], sd['sk'], sd['p']) == (3000, 3000, {'questions': 3000}, {'c:PLcalc1': 3000})
    assert not sd.get('s') and not s.get('blk') and sum(s.get('hours') or [0]) == 0      # not video: the website's watch stats stay clean
    rec = s['py']['sessions'][-1]
    assert rec['self'] and rec['kind'] == 'questions' and rec['note'] == 'Exercise 2.3, Q1–Q12' and rec['elapsed'] == 3000 and rec['video'] == 0
    assert rec['end'] - rec['start'] == 3000                            # the corrected time, for the best-times model too


def test_adding_time_afterwards_and_taking_it_back(app):
    s, when = app
    k = M.study_clock(s, when)[0]
    y = M.add_days(k, -1)
    S.log_self(y, 40, None, 'read', 'chapter 4 summary')
    assert s['stats'][y]['ss'] == 2400 and M.studied(s['stats'][y]) >= 2400
    rec = s['py']['sessions'][-1]
    assert rec['manual'] and rec['start'] is None and rec['day'] == y
    S.delete_log(rec['id'])
    assert s['stats'][y]['ss'] == 0 and rec not in s['py']['sessions']


def test_studying_a_topic_of_your_own_material(app):
    s, when = app
    o = with_book(s)
    v = M.course_videos(s, o)[0]
    S.start_self(M.owner_key(o), 'read', vid=v['id'])
    later(when, 50)
    S.finish_session(rating=3)
    k = M.study_clock(s, S.clock())[0]
    sd = s['stats'][k]
    assert v['done'] == {'0': True} and v['rate'] == {'0': 3} and v['rev']['0']['k'] == 'h'
    assert sd['c'] == 1 and sd['ss'] == 3000 and sd['p'][M.owner_key(o)] == 3000 and not sd.get('s')
    rec = s['py']['sessions'][-1]
    assert rec['video'] == 2700 and rec['s'] == M.owner_key(o)           # how long you said vs how long it took: the pace model learns it


def test_a_topic_you_didnt_finish_moves_on_by_the_time_you_studied(app):
    s, when = app
    o = with_book(s)
    v = M.course_videos(s, o)[1]                                         # 90 minutes
    S.start_self(M.owner_key(o), 'read', vid=v['id'])
    later(when, 30)
    S.finish_session(partial=True)
    assert not v['done'] and v['reach']['0'] == 1800
    assert s['py']['sessions'][-1]['video'] == 0
    S.start_self(M.owner_key(o), 'read', vid=v['id'])
    assert s['py']['run']['units'][0]['from'] == 1800                    # next time it starts where you stopped


def test_planned_self_study_practice_and_material_sessions(app):
    s, when = app
    s['settings']['coach'].update(selfMin=45, subjects={**s['settings']['coach'].get('subjects', {}), 'c:PLcalc1': {'prac': 20}})
    o = with_book(s)
    t = S.plan_today(force=True)
    blk = next(x for x in t['sessions'] if x.get('self'))
    assert S.page_for(blk) == 'self'
    assert all(S.page_for(x) == ('self' if (x.get('prac') or x.get('rev') or x['s'] == M.owner_key(o)) else 'watch') for x in t['sessions'] if not x.get('self'))
    S.start_session(blk['id'])
    later(when, 10)
    S.finish_session(kind='revise', partial=True)                        # stopped early: it stays on today's plan
    assert not C.session_done(s, blk, s['py']['today'])
    S.start_session(blk['id'])
    later(when, 55)
    S.finish_session(kind='revise')
    assert C.session_done(s, blk, s['py']['today'])
    k = M.study_clock(s, S.clock())[0]
    assert s['stats'][k]['sk'] == {'revise': 3300}


def test_ticking_a_topic_adds_no_study_time(app):
    """Only time really spent counts: ticking a topic doesn't add its time estimate."""
    s, when = app
    o = with_book(s)
    v = M.course_videos(s, o)[0]
    S.mark_done(v, M.chapters(s, v)[0])
    sd = s['stats'][M.study_clock(s, when)[0]]
    assert v['done']['0'] and sd['c'] == 1 and not sd.get('ss') and not sd.get('x') and not sd.get('s') and not sd.get('p')


# ---------------- the pace model: your estimates are learned apart ----------------
def test_your_estimates_are_learned_apart_from_video_pace():
    s, _ = build('evening_learner')
    M.ensure(s)
    o = with_book(s)
    key = M.owner_key(o)
    s['py']['sessions'] = [{'id': f'v{i}', 'status': 'done', 's': 'c:PLcs50', 'video': 1800, 'elapsed': 3600, 'd': 2.5} for i in range(6)]
    pm = ml.PaceModel().fit(s)
    assert pm.ready and pm.pace('c:PLcs50', 1.5) > 1.6
    assert pm.pace(key, 1.0) == 1.0                                       # no timed topics yet: your own estimate, not the video pace
    s['py']['sessions'] += [{'id': f'b{i}', 'status': 'done', 's': key, 'video': 2700, 'elapsed': 1900, 'd': 2.5, 'self': True} for i in range(8)]
    pm = ml.PaceModel().fit(s)
    assert 0.5 <= pm.pace(key, 1.0) < 0.85                                # faster than you thought: plans for it get shorter
    rep = {r['key']: r for r in pm.report(s, C.cfg_of(s), C.sub_of)}
    assert rep[key]['self'] and rep[key]['low'] >= 0.5


# ---------------- backups: the website never sees your own material, and it comes back ----------------
def test_backups_keep_own_material_out_of_the_websites_lists_and_bring_it_back():
    s, _ = build('evening_learner')
    M.ensure(s)
    o = with_book(s)
    M.course_videos(s, o)[0]['done']['0'] = True
    s['stats']['2026-12-01'] = {'s': 100, 'c': 1, 'x': 900, 'ss': 800, 'sk': {'read': 800}}
    out = json.loads(ST.export_backup(s))
    assert not any(M.is_self(x) for x in out['courses'] + out['videos'])
    assert out['py']['material']['courses'][0]['id'] == o['id'] and len(out['py']['material']['videos']) == 4
    assert any(M.is_self(x) for x in s['videos'])                          # (the app's own copy is untouched)
    fresh = M.ensure(M.empty_store())
    ST.merge_backup(fresh, copy.deepcopy(out))
    back = M.find_owner(fresh, M.owner_key(o))
    assert back and [v['done'] for v in M.course_videos(fresh, back)][0] == {'0': True}
    assert fresh['stats']['2026-12-01']['ss'] == 800 and fresh['stats']['2026-12-01']['sk'] == {'read': 800}
    ST.merge_backup(fresh, copy.deepcopy(out))                             # importing again doesn't double anything
    assert len(M.materials(fresh)) == 1 and len(M.course_videos(fresh, back)) == 4


def test_two_devices_add_up_self_study_too():
    base = {'stats': {'d': {'s': 0, 'c': 0, 'x': 100, 'ss': 100, 'sk': {'read': 100}}}}
    mine, theirs = copy.deepcopy(base), copy.deepcopy(base)
    M.credit_self(mine, 'd', 300, None, 'read')
    M.credit_self(theirs, 'd', 600, None, 'questions')
    for x in (mine, theirs):
        x.setdefault('settings', {})
    ST.merge_into(mine, {**base, 'settings': {}}, theirs)
    assert mine['stats']['d']['ss'] == 1000 and mine['stats']['d']['x'] == 1000 and mine['stats']['d']['sk'] == {'read': 400, 'questions': 600}


def test_only_real_playing_time_counts_for_a_video(app):
    """How far the video got adds no time (a jump ahead isn't study); the time the player really played does."""
    s, when = app
    v = next(x for x in s['videos'] if not M.is_self(x))
    c = M.chapters(s, v)[0]
    k = M.study_clock(s, when)[0]
    S.watched(v, c, 500)
    assert not (s['stats'].get(k) or {}).get('s')
    S.played(v, 240)
    sd = s['stats'][k]
    assert sd['s'] == 240 and sd['o'] == {M.owner_key(M.owner_of(s, v)): 240}
    S.mark_done(v, c)
    assert s['stats'][k]['s'] == 240
