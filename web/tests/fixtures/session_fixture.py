"""Makes session.json: what the Streamlit app does when you start and finish the 🧭 coach's sessions (and when you time a
chapter yourself), what the coach's setup steps fill in and save, the weekly review, the coach's buttons and what Home's
board lists, so tests/session.test.ts can check the website does exactly the same.
Run from the repository's top folder:
    python web/tests/fixtures/session_fixture.py
"""
import copy
import datetime as dt
import json
import logging
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
import streamlit as st  # noqa: E402

from chapterbox import coach as C  # noqa: E402
from chapterbox import model as M  # noqa: E402
from chapterbox import weekly as WK  # noqa: E402
from chapterbox.ui import coach_setup as CS  # noqa: E402
from chapterbox.ui import home as H  # noqa: E402
from chapterbox.ui import state as S  # noqa: E402
from tests.fixtures import at, build, history, seed_store  # noqa: E402

for name in ('streamlit', 'streamlit.runtime.scriptrunner_utils.script_run_context', 'streamlit.runtime.state.session_state_proxy'):
    logging.getLogger(name).setLevel(logging.ERROR)      # "no ScriptRunContext": fine, this runs without a browser
HERE = Path(__file__).parent
NOW_MS = 1_796_544_000_000


class Rules:
    """The coach without the 🤖 models (the website doesn't have them yet): how hard a part is comes from the title rules,
    as they are when it is asked (the real brain is also made again whenever your data changes)."""

    def __init__(self, s):
        self.pred = {}
        for o in M.owners(s):
            self.pred.update(M.rule_difficulty(s, o))

    def difficulty(self, store, v, c):
        return self.pred.get(v['id'] + ':' + c['key'], 2.5)

    def use_pace(self, cfg):
        return False

    def use_times(self, cfg):
        return False


S.brain = lambda: Rules(S.store())
S.save = lambda msg=None: None          # nothing to save to here


def plain(x):
    """Whole-number floats as ints, so this JSON is the same text JavaScript writes for the same values."""
    if isinstance(x, float) and x.is_integer():
        return int(x)
    if isinstance(x, list):
        return [plain(y) for y in x]
    if isinstance(x, dict):
        return {k: plain(v) for k, v in x.items()}
    return x


def delta(before, after):
    """What changed: top-level parts that differ, 'py' by its own parts, videos by their place."""
    out = {}
    for k in sorted(set(before) | set(after)):
        if k in ('videos', 'py') or before.get(k) == after.get(k):
            continue
        out[k] = after.get(k)
    bp, ap = before.get('py') or {}, after.get('py') or {}
    py = {k: ap.get(k) for k in sorted(set(bp) | set(ap)) if bp.get(k) != ap.get(k)}
    if py:
        out['py'] = py
    vids = {i: v for i, v in enumerate(after['videos']) if i >= len(before['videos']) or v != before['videos'][i]}
    if vids:
        out['videos'] = vids
    return out


def names(s, x):
    """Session ids are random: name today's sessions by their place, timers by their kind."""
    ids = {}
    for i, sess in enumerate(((s.get('py') or {}).get('today') or {}).get('sessions') or []):
        ids[sess['id']] = f'#{i}'
    for i, sess in enumerate(((s.get('py') or {}).get('today') or {}).get('early') or []):
        ids.setdefault(sess['id'], f'#e{i}')

    def fix(v):
        if isinstance(v, str):
            if v in ids:
                return ids[v]
            for p in ('free-', 'self-', 'log-'):
                if v.startswith(p) and len(v) == len(p) + 8:
                    return p + '#'
            return v
        if isinstance(v, list):
            return [fix(y) for y in v]
        if isinstance(v, dict):
            return {fix(k): fix(y) for k, y in v.items()}
        return v
    return fix(x)


def run_case(s, when, ops):
    """Do ops one after the other (as the pages would) and keep what changed after each one."""
    st.session_state.clear()
    M.ensure(s)
    st.session_state.store = s
    st.session_state._clock = when
    start = copy.deepcopy(s)
    steps = []
    for op in ops:
        kind = op[0]
        t = (s.get('py') or {}).get('today')
        if kind == 'plan':
            S.plan_today(force=bool(op[1:] and op[1]))
        elif kind == 'start':
            S.start_session(t['sessions'][op[1]]['id'])
        elif kind == 'free':
            S.start_free(s['videos'][op[1]]['id'], op[2])
        elif kind == 'self':
            S.start_self(op[1], op[2], goal=op[3], vid=s['videos'][op[4]]['id'] if op[4] is not None else None)
        elif kind == 'watch':            # the player got op[3] seconds into the part (playing on from op[4], if given)
            v = s['videos'][op[1]]
            S.watched(v, M.find_chapter(s, v, op[2]), op[3], op[4] if len(op) > 4 else None)
        elif kind == 'played':           # the video really played op[2] seconds of clock time
            S.played(s['videos'][op[1]], op[2])
        elif kind == 'follow':           # the Watch page moved on to another chapter while a chapter timer runs
            v = s['videos'][op[1]]
            S.follow_free(v, M.find_chapter(s, v, op[2]))
        elif kind == 'done':
            v = s['videos'][op[1]]
            S.set_done(v, M.find_chapter(s, v, op[2]), op[3])
        elif kind == 'tick':              # ticked earlier, somewhere else (no time counted)
            s['videos'][op[1]]['done'][op[2]] = True
        elif kind == 'later':
            st.session_state._clock = st.session_state._clock + dt.timedelta(minutes=op[1])
        elif kind == 'finish':
            S.finish_session(**op[1])
        elif kind == 'cancel':
            S.cancel_session()
        elif kind == 'oldrun':           # a timer started by an older version, which didn't keep where the parts stood
            s['py']['run'].pop('start_reach', None)
            s['py']['run'].pop('already_done', None)
        elif kind == 'action':
            S.coach_action(op[1])
        elif kind == 'energy':
            s['py']['energy'] = {'d': S.today_now()[0], 'l': op[1]}
        elif kind == 'log':
            S.log_self(op[1], op[2], op[3], op[4], op[5])
        else:
            raise ValueError(kind)
        steps.append(names(s, delta(start, s)))
    return {'when': when.isoformat(), 'ops': ops, 'steps': plain(steps)}


def first(t, f):
    return next(i for i, x in enumerate(t['sessions']) if f(x))


def lecture(x, cut=None):
    return x['units'] and not x['prac'] and not x['rev'] and not x.get('self') and (cut is None or any(u['cut'] for u in x['units']) == cut)


VI = {}


def vi(s, vid):
    return next(i for i, v in enumerate(s['videos']) if v['id'] == vid)


def planned(name, pick, ops_after, setup=None, when=None):
    """A case on today's plan: plan, then pick a session and do ops_after(s, t, i) with it."""
    s, w = build(name)
    if setup:
        setup(s)
    w = when or w
    st.session_state.clear()
    M.ensure(s)
    st.session_state.store = s
    st.session_state._clock = w
    probe = copy.deepcopy(s)                      # find the session on a copy (the case itself starts from the same store)
    st.session_state.store = probe
    t = C.today_plan(probe, w, Rules(probe))
    i = first(t, pick)
    ops = [['plan']] + ops_after(probe, t, i)
    return {'store': copy.deepcopy(s), **run_case(s, w, ops)}


out = {'seed': None, 'cases': {}}

SEED = M.ensure(seed_store())
out['seed'] = SEED


def patch_of(s):
    o = {k: v for k, v in s.items() if v != SEED.get(k) and k != 'videos'}
    sv, vs = SEED['videos'], s['videos']
    if vs != sv:
        o['videos'] = {'changed': {i: v for i, v in enumerate(vs[:len(sv)]) if v != sv[i]}, 'added': vs[len(sv):]}
    return o


def add(name, case):
    case['store'] = patch_of(case['store'])
    out['cases'][name] = case


def watch_all(s, t, i, back=5):
    return [['watch', vi(s, u['vid']), u['key'], u['to'] - back] for u in t['sessions'][i]['units']]


# ---- lectures ----
add('lecture', planned('evening_learner', lambda x: lecture(x, False), lambda s, t, i: [
    ['start', i], *watch_all(s, t, i), ['later', 50], ['finish', {'rating': 2}]]))
add('lecture_cut', planned('evening_learner', lambda x: lecture(x, True), lambda s, t, i: [
    ['start', i], *watch_all(s, t, i, 3), ['later', 41], ['finish', {'rating': 3}]]))
add('lecture_cut_middle', planned('short_chapters', lambda x: lecture(x, True) and x['units'][0]['from'] > 0, lambda s, t, i: [
    ['start', i], ['watch', vi(s, t['sessions'][i]['units'][0]['vid']), t['sessions'][i]['units'][0]['key'], t['sessions'][i]['units'][0]['from'] + 600],
    ['later', 15], ['finish', {}]]))


def watched_before(s, t, i):
    u = t['sessions'][i]['units'][0]
    return [['watch', vi(s, u['vid']), u['key'], u['from'] + 400], ['start', i], *watch_all(s, t, i, 3), ['later', 33], ['finish', {}]]


add('watched_before', planned('evening_learner', lambda x: lecture(x, True), watched_before))


def old_timer(s, t, i):
    u = t['sessions'][i]['units'][0]
    return [['watch', vi(s, u['vid']), u['key'], u['from'] + 250], ['start', i], ['oldrun'], *watch_all(s, t, i, 3), ['later', 33], ['finish', {}]]


add('old_timer', planned('evening_learner', lambda x: lecture(x, True), old_timer))
add('lecture_cut_end', planned('short_chapters', lambda x: lecture(x, True) and x['units'][0]['to'] == 2100, lambda s, t, i: [
    ['start', i], *watch_all(s, t, i, 2), ['later', 13], ['finish', {'rating': 2}]]))


def ticked_by_player(s, t, i):
    u = t['sessions'][i]['units'][0]
    v = s['videos'][vi(s, u['vid'])]
    return [['start', i], ['watch', vi(s, u['vid']), u['key'], M.chapter_len(v, M.find_chapter(s, v, u['key']))],
            ['done', vi(s, u['vid']), u['key'], True], ['later', 40], ['finish', {}]]


add('player_ticked', planned('evening_learner', lambda x: lecture(x, False), ticked_by_player))


def already_done(s, t, i):
    u = t['sessions'][i]['units'][0]
    return [['tick', vi(s, u['vid']), u['key']], ['start', i], *watch_all(s, t, i), ['later', 45], ['finish', {'rating': 1}]]


add('already_done', planned('evening_learner', lambda x: lecture(x, False) and len(x['units']) >= 2, already_done))
add('minutes_fixed', planned('evening_learner', lambda x: lecture(x, False), lambda s, t, i: [
    ['start', i], *watch_all(s, t, i), ['later', 200], ['finish', {'minutes': 95.5, 'rating': 2}]]))
add('other_chapter_done', planned('evening_learner', lambda x: lecture(x, False), lambda s, t, i: [
    ['start', i], ['done', 0, '0', True], ['later', 30], ['finish', {}]]))
add('cancel', planned('evening_learner', lambda x: lecture(x, False), lambda s, t, i: [['start', i], ['later', 5], ['cancel']]))


# ---- leaving before the end: only what you really watched counts ----
def left_early(s, t, i):
    u = t['sessions'][i]['units'][0]
    return [['start', i], ['played', vi(s, u['vid']), 600], ['watch', vi(s, u['vid']), u['key'], u['from'] + 400, u['from']], ['later', 20], ['finish', {'rating': 3}]]


add('left_early', planned('evening_learner', lambda x: lecture(x, False) and len(x['units']) >= 2, left_early))


def left_early_cut(s, t, i):
    u = t['sessions'][i]['units'][0]
    return [['start', i], ['watch', vi(s, u['vid']), u['key'], u['from'] + 300, u['from']], ['later', 9], ['finish', {'rating': 2}]]


add('left_early_cut', planned('evening_learner', lambda x: lecture(x, True), left_early_cut))


def skipped_ahead(s, t, i):
    u = t['sessions'][i]['units'][0]
    a, z, vix = u['from'], u['to'], vi(s, u['vid'])
    # watched 2 minutes, jumped 8 minutes ahead and on to the end (not watched), came back and watched on a little
    return [['start', i], ['watch', vix, u['key'], a + 120, a], ['watch', vix, u['key'], a + 900, a + 600], ['watch', vix, u['key'], z, a + 900],
            ['watch', vix, u['key'], a + 200, a + 145], ['later', 25], ['finish', {'rating': 2}]]


add('skipped_ahead', planned('short_chapters', lambda x: lecture(x) and x['units'][0]['to'] - x['units'][0]['from'] >= 1200, skipped_ahead))
add('nothing_watched', planned('evening_learner', lambda x: lecture(x, True), lambda s, t, i: [['start', i], ['later', 180], ['finish', {'rating': 1}]]))

# ---- practice, reviews, self study ----
add('practice', planned('college_afternoon', lambda x: x['prac'], lambda s, t, i: [
    ['start', i], ['later', 20], ['finish', {'minutes': 16.675, 'note': '  solved Q1–Q12 of exercise 4.2  ', 'kind': 'questions'}]]))
add('review', planned('progress_reviews', lambda x: x['rev'], lambda s, t, i: [['start', i], ['later', 15], ['finish', {'kind': 'bogus'}]]))
add('practice_unfinished', planned('college_afternoon', lambda x: x['prac'], lambda s, t, i: [   # stays on today's plan
    ['start', i], ['later', 5], ['finish', {'partial': True, 'kind': 'questions'}], ['plan']]))


def with_material(s):
    mat = M.new_material(s, 'Physics book', 'book', M.parse_topics('Units — 45m\nVectors p. 12-40\nKinematics 1:30\nLaws of motion - 200', 45, 3), NOW_MS)
    M.course_videos(s, mat)[0]['done']['0'] = True
    s['settings']['coach'].update({'selfMin': 45, 'selfWhen': 'first'})
    s['settings']['coach']['subjects'][M.owner_key(mat)] = {'prio': 3, 'cap': 120, 'pace': 1.0, 'due': '2026-12-15'}
    s['settings']['coach']['subjects']['c:PLcs50']['on'] = False


add('topic_partial', planned('progress_reviews', lambda x: x['s'] and x['s'].startswith('c:sm') and not x['prac'], lambda s, t, i: [
    ['start', i], ['later', 30], ['finish', {'minutes': 30, 'partial': True, 'rating': 1, 'note': 'half of it'}]], setup=with_material))
add('topic_partial_long', planned('progress_reviews', lambda x: x['s'] and x['s'].startswith('c:sm') and not x['prac'], lambda s, t, i: [
    ['start', i], ['later', 300], ['finish', {'minutes': 290, 'partial': True}]], setup=with_material))
add('topic_done', planned('progress_reviews', lambda x: x['s'] and x['s'].startswith('c:sm') and not x['prac'], lambda s, t, i: [
    ['start', i], ['later', 50], ['finish', {'rating': 3}]], setup=with_material))
add('self_block', planned('progress_reviews', lambda x: x.get('self'), lambda s, t, i: [
    ['start', i], ['later', 25], ['finish', {'minutes': 25, 'kind': 'notes', 'note': 'summary'}]], setup=with_material))

# ---- a chapter you time yourself, and plain timers ----
s, w = build('college_morning')
s['videos'][5]['reach'] = {'0': 300}
add('free', {'store': copy.deepcopy(s), **run_case(s, w, [['free', 5, '0'], ['watch', 5, '0', 900], ['later', 12], ['finish', {'rating': 1}]])})
s, w = build('college_morning')
s['settings']['coach']['on'] = False
add('free_coach_off', {'store': copy.deepcopy(s), **run_case(s, w, [['free', 47, '300'], ['later', 30], ['finish', {}]])})
s, w = build('college_morning')
s['videos'][5]['reach'] = {'0': 300}
add('free_left_early', {'store': copy.deepcopy(s), **run_case(s, w, [['free', 5, '0'], ['played', 5, 200], ['watch', 5, '0', 500, 300], ['later', 6],
                                                                     ['played', 0, 30], ['finish', {'minutes': 4}]])})
s, w = build('college_morning')
M.ensure(s)
fv = next(i for i, v in enumerate(s['videos']) if len(M.chapters(s, v)) >= 3 and not any(v['done'].values()) and not v.get('reach'))
f0, f1, f2 = M.chapters(s, s['videos'][fv])[:3]
fo = next(i for i, v in enumerate(s['videos']) if M.owner_key(M.owner_of(s, v)) != M.owner_key(M.owner_of(s, s['videos'][fv])))
add('free_follows', {'store': copy.deepcopy(s), **run_case(s, w, [   # it takes in the next chapters of the subject, and counts what you watch of them
    ['free', fv, f0['key']], ['watch', fv, f0['key'], M.chapter_len(s['videos'][fv], f0), 0], ['done', fv, f0['key'], True],
    ['follow', fv, f1['key']], ['watch', fv, f1['key'], 240, 0], ['follow', fv, f2['key']], ['follow', fv, f1['key']],
    ['follow', fo, M.chapters(s, s['videos'][fo])[0]['key']], ['later', 30], ['finish', {'rating': 2}]])})
s, w = build('college_morning')
s['settings'].pop('coach')
add('free_no_coach', {'store': copy.deepcopy(s), **run_case(s, w, [['free', 0, '0'], ['watch', 0, '0', 400.5], ['later', 7], ['finish', {}]])})
s, w = build('progress_reviews')
with_material(s)
mv = next(i for i, v in enumerate(s['videos']) if v.get('kind') == 'self' and not v['done'])
add('self_timer', {'store': copy.deepcopy(s), **run_case(s, w, [
    ['self', None, 'other', 300, None], ['later', 9], ['finish', {'minutes': 9}],
    ['self', 'c:PLcalc1', 'questions', 0, None], ['later', 33], ['finish', {}],
    ['self', None, 'read', 0, mv], ['later', 61], ['finish', {'partial': True, 'minutes': 60}],
    ['log', '2026-12-13', 16.675, 'c:PLnesoC', 'read', 'chapter 4'], ['log', '2026-12-14', 0.2, None, 'weird', '']])})

# ---- the coach's buttons ----
s, w = build('college_morning')
add('actions', {'store': copy.deepcopy(s), **run_case(s, w, [['plan'], ['action', 'scale:0.8'], ['plan'], ['action', 'more:15'], ['action', 'scale:9'],
                                                              ['energy', 'low'], ['plan'], ['later', 120], ['action', 'replan']])})

# ---- 🏠 Home's board: your subjects and today's tasks ----
out['board'] = {}


def board_case(s, when, ops):
    """Do ops (as the pages would), then what Home's board lists."""
    start = copy.deepcopy(s)
    run_case(s, when, ops)
    k, now = S.today_now()
    t = S.plan_today() if C.coach_on(s) else None
    run = S.running()
    rows = {'subjects': H.subject_rows(s, k, t, now, run), 'tasks': H.task_rows(s, k, t, now, run)}
    return plain({'store': patch_of(start), 'when': when.isoformat(), 'ops': ops, **names(s, rows)})


def todos(s, k):
    s['py']['todos'] = [{'id': 't1', 'text': 'Revise pointers', 'day': M.add_days(k, -2), 'done': False, 's': 'c:PLcs50'},
                        {'id': 't2', 'text': 'Buy pens', 'day': k, 'done': True, 'doneOn': k},
                        {'id': 't3', 'text': 'For a course I deleted', 'day': k, 'done': False, 's': 'c:gone'},
                        {'id': 't4', 'text': 'Old and done', 'day': M.add_days(k, -3), 'done': True, 'doneOn': M.add_days(k, -1)}]


s, w = build('college_morning')
out['board']['planned'] = board_case(s, w, [['plan']])
s, w = build('college_morning')
todos(s, M.study_clock(s, w)[0])
out['board']['later_with_todos'] = board_case(s, w, [['plan'], ['later', 300]])
s, w = build('evening_learner')
probe = copy.deepcopy(s)
i = first(C.today_plan(probe, w, Rules(probe)), lambda x: lecture(x, False))
out['board']['running'] = board_case(s, w, [['plan'], ['start', i], ['later', 20]])
s, w = build('evening_learner')
probe = copy.deepcopy(s)
tp = C.today_plan(probe, w, Rules(probe))
i = first(tp, lambda x: lecture(x, False))
out['board']['finished'] = board_case(s, w, [['plan'], ['start', i], *watch_all(probe, tp, i), ['later', 50], ['finish', {'rating': 2}]])
s, w = build('college_morning')
s['settings']['coach']['on'] = False
todos(s, M.study_clock(s, w)[0])
out['board']['coach_off'] = board_case(s, w, [['free', 47, '300'], ['later', 30], ['finish', {}]])
s, w = build('progress_reviews')
out['board']['reviews_planned'] = board_case(s, w, [['plan']])
s, w = build('progress_reviews')
probe = copy.deepcopy(s)
i = first(C.today_plan(probe, w, Rules(probe)), lambda x: x['rev'])
out['board']['review_done'] = board_case(s, w, [['plan'], ['start', i], ['later', 15], ['finish', {}]])
s, w = build('progress_reviews')
with_material(s)
out['board']['material_other'] = board_case(s, w, [['plan'], ['self', None, 'other', 0, None], ['later', 12], ['finish', {'minutes': 12}],
                                                   ['self', None, 'other', 0, None], ['later', 3]])

# ---- ⚙ setup: what the steps fill in, and what they save ----
st.session_state.clear()


def fill(d):
    """Put a change made on the steps (written the website's way) into the Streamlit fields."""
    ss = st.session_state
    t = lambda m: dt.time(m // 60, m % 60)  # noqa: E731
    simple = {'slMode': 'cz_sl_mode', 'hrMode': 'cz_hr_mode', 'hrWd': 'cz_hr_wd', 'hrWe': 'cz_hr_we', 'when': 'cz_when', 'ready': 'cz_sl_ready',
              'wind': 'cz_sl_wind', 'block': 'cz_block', 'brk': 'cz_brk', 'long': 'cz_long', 'every': 'cz_every', 'review': 'cz_review',
              'whole': 'cz_whole', 'hard': 'cz_hard', 'self': 'cz_self', 'selfWhen': 'cz_self_when', 'mlPace': 'cz_ml_pace', 'mlTimes': 'cz_ml_times'}
    times = {'wakeAll': 'cz_sl_wake_all', 'bedAll': 'cz_sl_bed_all', 'wakeWd': 'cz_sl_wake_wd', 'bedWd': 'cz_sl_bed_wd', 'wakeWe': 'cz_sl_wake_we', 'bedWe': 'cz_sl_bed_we'}
    for k, v in d.items():
        if k in simple:
            ss[simple[k]] = v
        elif k in times:
            ss[times[k]] = t(v)
        elif k in ('wake', 'bed'):
            for i, m in enumerate(v):
                ss[f'cz_sl_{k}_{i}'] = t(m)
        elif k == 'hr':
            for i, h in enumerate(v):
                ss[f'cz_hr_{i}'] = h
        elif k == 'selfDays':
            ss.cz_self_days = [M.DAYS[x] for x in v]
        elif k == 'addRules':
            for r in v:
                CS.add_rule(r[0], r[1], r[2], r[3])
        elif k == 'dropRule':
            ss.cz_rules = [x for j, x in enumerate(ss.cz_rules) if j != v]
        elif k == 'meal':
            ss[f"cz_meal_{v['t']}"], ss[f"cz_meal_{v['t']}_a"], ss[f"cz_meal_{v['t']}_b"] = v['on'], t(v['a']), t(v['b'])
        elif k.startswith('sub'):
            i = int(k[3:])
            for f, x in v.items():
                if f == 'due':
                    ss[f'cz_s{i}_due'] = M.parse_day(x) if x else None
                elif f == 'prio':
                    ss[f'cz_s{i}_prio'] = {1: 'Low', 2: 'Normal', 3: 'High'}[x]
                elif f == 'pace':
                    ss[f'cz_s{i}_pace'] = CS.PACE_LABEL[x]
                elif f == 'order':
                    ss[f'cz_s{i}_order'] = CS.ORDER_LABEL[x]
                elif f == 'days':
                    ss[f'cz_s{i}_days'] = [M.DAYS[y] for y in x]
                else:
                    ss[f'cz_s{i}_{f}'] = x
        else:
            raise ValueError(k)


def setup_case(s, when, change=None):
    st.session_state.clear()
    M.ensure(s)
    st.session_state.store = s
    st.session_state._clock = when
    CS.begin(s)
    if change:
        fill(change)
    draft = CS.collect(s)
    res = {'store': patch_of(copy.deepcopy(s)), 'when': when.isoformat(), 'change': change, 'collect': draft,
           'free': {str(d): m for d, m in CS.free_by_day(CS.view_of(s, draft)).items()}, 'problems': CS.problems(draft)}
    before = copy.deepcopy(s)
    first_time = not C.coach_on(s)
    s['settings']['sleep'] = draft['sleep']
    s['settings']['cal'] = {**s['settings'].get('cal', {}), **draft['cal']}
    s['settings']['coach'] = draft['coach']
    S.plan_today(force=True)
    res['saved'] = names(s, delta(before, s))
    res['first'] = first_time
    return plain(res)


out['setup'] = {}
s = M.ensure(seed_store())
out['setup']['fresh'] = setup_case(s, at(2026, 12, 7, 7, 0))
s = M.ensure(seed_store())
s['settings']['goal'] = 90
s['courses'][1]['plan'] = {'mode': 'date', 'date': '2027-02-01', 'pace': 1.75}
s['courses'][2]['plan'] = {'mode': 'date', 'date': '2026-11-01'}
for c in M.chapters(s, s['videos'][-1]):
    s['videos'][-1]['done'][c['key']] = True
out['setup']['website_goal'] = setup_case(s, at(2026, 12, 7, 7, 0))
s, w = build('late_night')
s['settings'].pop('coach')
out['setup']['owl_no_sleep'] = setup_case(s, w)
s, w = build('college_morning')
out['setup']['college'] = setup_case(s, w)
s, w = build('college_morning')
s['settings']['sleep'] = {'on': True, 'wake': [540, 360, 360, 360, 360, 360, 540], 'bed': [1380, 1380, 1380, 1380, 1380, 1500, 1500], 'ready': 30, 'wind': 30}
s['settings']['coach']['selfMin'] = 30
s['settings']['coach']['selfDays'] = [6, 0]
s['settings']['coach']['ml'] = {'pace': False}
out['setup']['sleep_week'] = setup_case(s, w)
s, w = build('college_morning')
s['settings']['sleep'] = {'on': True, 'wake': [400, 410, 420, 430, 440, 450, 460], 'bed': [1300, 1310, 60, 1330, 1340, 1350, 1360], 'ready': 45, 'wind': 15}
out['setup']['sleep_each'] = setup_case(s, w)
s, w = build('college_morning')
out['setup']['changed'] = setup_case(s, w, {
    'slMode': 'weekend', 'wakeWd': 375, 'bedWd': 1395, 'wakeWe': 510, 'bedWe': 75, 'ready': 15, 'wind': 45,
    'addRules': [['  Coaching institute with a very long name indeed ok  ', [5, 1, 3], 960, 1080], ['No days', [], 600, 700], ['   ', [0], 300, 330]],
    'dropRule': 0,
    'meal': {'t': 'Lunch', 'on': False, 'a': 750, 'b': 810},
    'hrMode': 'each', 'hr': [0, 2.25, 3.5, 1.75, 4.0, 0.5, 6.5], 'when': 'evening',
    'sub0': {'due': '2027-03-15', 'prio': 1, 'cap': 45, 'pace': 2.0, 'prac': 20, 'days': [6, 2, 4], 'order': 'easy'},
    'sub1': {'on': False}, 'block': 30, 'brk': 5, 'long': 20, 'every': 2, 'review': 0, 'whole': 60, 'hard': False,
    'self': 45, 'selfWhen': 'first', 'selfDays': [], 'mlPace': False, 'mlTimes': True})
s, w = build('college_morning')
out['setup']['nothing'] = setup_case(s, w, {'hrMode': 'weekend', 'hrWd': 0.0, 'hrWe': 0.0, 'sub0': {'on': False}, 'sub1': {'on': False}, 'sub2': {'on': False},
                                            'sub3': {'on': False}, 'sub4': {'on': False}, 'addRules': [['Broken', [2], 600, 500]]})
s, w = build('college_morning')
s['settings']['sleep'] = {'on': True, 'wake': [540, 360, 360, 360, 360, 360, 480], 'bed': [1380, 1380, 1380, 1380, 1380, 1500, 1500], 'ready': 30, 'wind': 30}
out['setup']['sleep_almost_weekend'] = setup_case(s, w)
s = M.ensure(seed_store())
s['settings']['cal'] = {'to': 60}
out['setup']['cal_without_from'] = setup_case(s, at(2026, 12, 7, 7, 0))
s = M.ensure(seed_store())
s['settings']['goal'] = 60
s['settings']['coach'] = {}
out['setup']['goal_60_empty_coach'] = setup_case(s, at(2026, 12, 7, 7, 0))
s, w = build('college_morning')
out['setup']['weekend_hours'] = setup_case(s, w, {'hrMode': 'weekend', 'hrWd': 2.5, 'hrWe': 4.0, 'when': 'afternoon', 'slMode': 'same', 'wakeAll': 300, 'bedAll': 30})

# ---- 🗓 the weekly review ----
out['weekly'] = {}


def week_case(s, when, coach=True):
    M.ensure(s)
    k = M.study_clock(s, when)[0]
    if coach and C.coach_on(s):
        t = C.today_plan(s, when)
        f = C.future(s, when, today=t)
        r = WK.review(s, k, C.days_from(s, t, f, 14), C.status(s, t, f))
    else:
        r = WK.review(s, k)
    return plain({'store': patch_of(copy.deepcopy(s)), 'when': when.isoformat(), 'coach': coach, 'review': r})


def week_store(day):
    """A believable study history up to the day before 'day', the coach's plans for this week so far, a lecture session and
    some self study yesterday, D-days and things coming due next week."""
    s, _ = build('college_morning')
    y = M.add_days(day, -1)
    history(s, days=20, end=y)
    s['py']['plans'] = {M.add_days(day, -i): {'plan': 7200, 'target': 10800, 'sessions': [
        {'s': 'c:PLcalc1', 'len': 3000.5}, {'s': 'c:PLnesoC', 'len': 2400}, {'s': None, 'len': 600, 'rev': True}, {'s': 'c:gone', 'len': 5000},
        {'s': 'c:PLcs50', 'len': 600}]} for i in range(0, 9)}
    s['py']['sessions'] = [{'id': 'x', 'day': y, 's': 'c:PLcalc1', 'status': 'done', 'elapsed': 4000, 'video': 3000},
                           {'id': 'y', 'day': y, 's': 'c:PLnesoC', 'status': 'done', 'elapsed': 900, 'video': 0, 'self': True},
                           {'id': 'z', 'day': y, 's': 'c:PLbee', 'status': 'done', 'elapsed': 100.5, 'video': 0},
                           {'id': 'r', 'day': y, 's': 'c:PLcalc1', 'status': 'done', 'elapsed': 700, 'video': 0, 'rev': True},
                           {'id': 'q', 'day': y, 's': 'c:PLcalc1', 'status': 'done', 'elapsed': 800, 'video': 0, 'prac': True}]
    s['stats'].setdefault(y, {'s': 0, 'c': 0})
    s['stats'][y]['o'] = {'c:PLcalc1': 1000, 'c:PLnesoC': 400.25, 'c:PLbee': True}
    s['stats'][y]['p'] = {'c:PLnesoC': 300, 'c:PLstats': -5}
    s['py']['ddays'] = [{'id': 'd1', 't': 'Mid-terms', 'd': M.add_days(day, 9)}, {'id': 'd2', 'd': M.add_days(day, 7)}, 'junk',
                        {'id': 'd3', 'd': M.add_days(day, 30)}]
    s['cards'] = [{'id': 'k1', 'v': s['videos'][0]['id'], 'k': '0', 'q': 'Q', 'a': 'A', 'due': M.add_days(day, 8)}, {'id': 'k2', 'due': day}]
    s['videos'][0]['done']['0'] = True
    s['videos'][0]['rev'] = {'0': {'k': 'h', 's': 1, 'due': M.add_days(day, 10)}}
    return s


s = week_store('2026-12-07')
w = at(2026, 12, 7, 6, 30)
out['weekly']['monday'] = week_case(copy.deepcopy(s), w)
out['weekly']['monday_no_coach'] = week_case(copy.deepcopy(s), w, coach=False)
s = week_store('2026-12-13')
w = at(2026, 12, 13, 20, 0)
out['weekly']['sunday'] = week_case(copy.deepcopy(s), w)
s['settings']['coach']['on'] = False
s['settings']['goal'] = 45
out['weekly']['coach_off'] = week_case(s, w)
s = week_store('2026-12-11')
s['settings']['offDays'] = {'2026-12-09': True}
s['stats'].pop('2026-12-08', None)
s['stats'].pop('2026-12-09', None)
s['stats']['2026-12-07'] = {'s': 30000, 'c': 1}
s['stats']['2026-12-10'] = {'s': 29000, 'c': 2, 'x': 1000}
out['weekly']['thursday'] = week_case(s, at(2026, 12, 11, 23, 0))
s4, w4 = build('progress_reviews')
out['weekly']['reviews'] = week_case(s4, w4)

(HERE / 'session.json').write_text(json.dumps(plain(out), ensure_ascii=False, separators=(',', ':'), allow_nan=False) + '\n')
print('wrote session.json:', len(out['cases']), 'session cases,', len(out['setup']), 'setups,', len(out['weekly']), 'weeks,', len(out['board']), 'boards,',
      (HERE / 'session.json').stat().st_size // 1024, 'KB')
