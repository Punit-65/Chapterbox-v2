"""Makes coach.json: what the Streamlit app's 🧭 coach (chapterbox/coach) plans in many situations, so tests/coach.test.ts
can check the website makes exactly the same plan: settings, free time, parts, every day of the full plan, today's
plan and the days after it, deadlines, the coach's messages, fix options, the week table and the calendar file.
Run from the repository's top folder:
    python web/tests/fixtures/coach_fixture.py
"""
import copy
import hashlib
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from chapterbox import coach as C  # noqa: E402
from chapterbox import model as M  # noqa: E402
from tests.fixtures import SCENARIOS, at, build, history, seed_store  # noqa: E402

HERE = Path(__file__).parent
NOW_MS = 1_796_544_000_000
random.seed(5)
SEED = M.ensure(seed_store())
FIXED = [None]
_now_local = M.now_local
# what the coach shows for a 📖 self-study session reads the clock: make that the situation's clock, not the real one
M.now_local = lambda store, clock=None: _now_local(store, clock if clock is not None else FIXED[0])


VI = {}   # a video's place in the store (shorter than its id in the file)


def unit(u):
    return [VI[u['v']['id']], u['c']['key'], u['from'], u['vlen'], u['len'], u['pace'], u['atomic'], u['est'], u['cut'], u['d']]


def raw(x):
    return [x['a'], x['b'], x['s']['key'] if x.get('s') else None, bool(x.get('rev')), bool(x.get('prac')), bool(x.get('self')), x['len'],
            [[VI[u['v']['id']], u['c']['key'], u['from'], u['vlen'], u['len'], u['cut'], u['est']] for u in x['units']]]


def packed(x):
    return [x['a'], x['b'], x['s'], x['rev'], x['prac'], x.get('self', False), x['len'],
            [[VI.get(u['vid'], u['vid']), u['key'], u['from'], u['to'], u['vlen'], u['len'], u['cut'], u['est']] for u in x['units']]]


def plain(x):
    """Whole-number floats as ints, so this JSON is the same text JavaScript writes for the same values."""
    if isinstance(x, float) and x.is_integer():
        return int(x)
    if isinstance(x, list):
        return [plain(y) for y in x]
    if isinstance(x, dict):
        return {k: plain(v) for k, v in x.items()}
    return x


def fingerprint(x) -> str:
    return hashlib.sha256(json.dumps(plain(x), ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode()).hexdigest()[:16]


def sim(r, full=True):
    """A plan: every day's sessions as a fingerprint (all of it), and the first days spelled out (all of them if full)."""
    days = [[d['k'], d['off'], d['target'], d['free'], d['room'], d['alloc'], [raw(x) for x in d['sessions']]] for d in r['days']]
    return {'days': days if full else days[:7], 'n': len(days), 'hash': fingerprint(days),
            'subs': [[s['key'], s['finish'], s['total'], s['vtotal'], s['studyDays'], s['rem'], s['L']] for s in r['subs']]}


def patch_of(s):
    """What differs from the seed store (the test starts from the seed and puts these back). Videos: the changed ones by
    their place, and the ones added after the seed's."""
    out = {k: v for k, v in s.items() if v != SEED.get(k) and k != 'videos'}
    sv, vs = SEED['videos'], s['videos']
    if vs != sv:
        assert [v['id'] for v in vs[:len(sv)]] == [v['id'] for v in sv]
        out['videos'] = {'changed': {i: v for i, v in enumerate(vs[:len(sv)]) if v != sv[i]}, 'added': vs[len(sv):]}
    return out


def results(s, when, fix=None, ideas=False, full=False, everything=False):
    """Everything for one situation. Not full: the first two weeks of each plan, the parts, week table and calendar file
    left out (the full situations already cover them), so the file stays small."""
    M.ensure(s)
    FIXED[0] = when
    VI.clear()
    VI.update({v['id']: i for i, v in enumerate(s['videos'])})
    out = {'when': when.isoformat(), 'store': patch_of(copy.deepcopy(s)), 'full': full}
    cfg = C.cfg_of(s)
    k, now = M.study_clock(s, when)
    out['cfg'], out['clock'] = cfg, [k, now]
    out['subs'] = {M.owner_key(o): C.sub_of(s, cfg, o) for o in M.owners(s)}
    out['days'] = {}
    for i in range(10 if full else 3):
        d = M.add_days(k, i)
        out['days'][d] = {'hours': list(C.day_hours(s, d)), 'busy': C.busy_on(s, d), 'free': C.free_slots(s, d),
                          'target': C.target_min(s, cfg, d), 'info': C.day_info(s, cfg, d, now if i == 0 else None)}
    if everything or full == 'units':   # the parts of every subject, before planning
        out['units'] = {M.owner_key(o): [unit(u) for u in C.units_for(s, o, C.sub_of(s, cfg, o), cfg)] for o in M.owners(s)}
    out['rev_map'] = C.rev_map(s, cfg, k)
    out['sim'] = sim(C.simulate(s, cfg, k, now_min=now), everything)
    lv = C.energy_today(s, k)
    out['sim_today'] = sim(C.simulate(s, cfg, k, days=1, now_min=now, energy=C.ENERGY[lv]['f'], lv=lv))
    t = C.today_plan(s, when)
    plan = s['py']['plans'][k]
    out['today'] = {'lv': t['lv'], 'made': t['made'], 'sessions': [packed(x) for x in t['sessions']], 'early': [packed(x) for x in t['early']],
                    'plan': {'plan': plan['plan'], 'target': plan['target'], 'sessions': [[x['a'], x['b'], x['s'], x['len'], x['rev'], x['prac'], x['self']] for x in plan['sessions']]}}
    f = C.future(s, when, today=t)
    out['future'] = sim(f, everything)
    out['status'] = [[x['key'], x['left'], x['vleft'], x['finish'], x['done'], x['due'], x['late'], x['tight']] for x in C.status(s, t, f)]
    ids = {x['id']: i for i, x in enumerate(t['sessions'])}     # session ids are random: name sessions by their place

    def msgs(ms):
        return [[m['icon'], m['text'], [[a, f'go:#{ids[act[3:]]}' if act.startswith('go:') else act] for a, act in m['acts']], m['w']] for m in ms]
    out['messages'] = msgs(C.messages(s, t, f, now))
    fc = {'subjects': {x['key']: {'p_on_time': 0.42 if i % 2 else 0.9} for i, x in enumerate(C.status(s, t, f))}}
    out['messages_fc'] = msgs(C.messages(s, t, f, now, fc))
    days = C.days_from(s, t, f, 7 if full else 2)
    out['week'] = [[r['Date'], r['Day'], r['Start'], r['End'], r['Subject'], r['What to study'], r['Video'], r['Study time'], r['_video_s'], r['_study_s'], r['_key']]
                   for r in C.week_rows(s, days)]
    if everything:
        text, n = C.ics(s, days, now)
        out['ics'] = [text.replace('(Python)', '(web)'), n]
    out['states'] = [C.session_state(s, x, t, now) for x in t['sessions']]
    out['names'] = [[C.session_name(s, x), C.session_what(s, x)] for x in t['sessions']]
    if ideas:
        out['ideas'] = [[i['icon'], i['text'], i['short'], list(i['what'])] for i in C.self_ideas(s, k)]
    if fix:
        res = C.fix_options(s, fix, when)
        out['fix'] = {'key': fix, 'finish': res['finish'], 'due': res['due'],
                      'options': [[o['label'], o['finish'], o['ok'], o['others'], o['coach']] for o in res['options']]}
    return out


out = {'seed': SEED, 'scenarios': {}}
for name in SCENARIOS:
    s, when = build(name)
    out['scenarios'][name] = results(s, when, fix='c:PLcs50' if name in ('college_morning', 'impossible_deadline') else None,
                                     ideas=name == 'progress_reviews', full='units' if name == 'short_chapters' else name in ('college_morning', 'impossible_deadline', 'late_night'),
                                     everything=name == 'college_morning')

# ---- sleep: a week with later weekend nights, and a night owl still up after midnight ----
WEEK_SLEEP = {'on': True, 'wake': [540, 360, 360, 360, 360, 360, 540], 'bed': [1380, 1380, 1380, 1380, 1380, 1500, 1500], 'ready': 30, 'wind': 30}
OWL = {'on': True, 'wake': [570] * 7, 'bed': [90] * 7, 'ready': 30, 'wind': 30}
s, when = build('college_morning')
s['settings']['sleep'] = copy.deepcopy(WEEK_SLEEP)
out['scenarios']['sleep_week'] = results(s, when, full=True)
s, _ = build('college_morning')
s['settings']['sleep'] = copy.deepcopy(WEEK_SLEEP)
out['scenarios']['sleep_bedtime'] = results(s, at(2026, 12, 7, 22, 40))
s, _ = build('college_morning')
s['settings']['sleep'] = copy.deepcopy(WEEK_SLEEP)
out['scenarios']['sleep_too_early'] = results(s, at(2026, 12, 8, 2, 0))
s, _ = build('evening_learner')
s['settings']['sleep'] = copy.deepcopy(OWL)
out['scenarios']['owl_after_midnight'] = results(s, at(2026, 12, 8, 0, 45))
s, _ = build('evening_learner')
s['settings']['sleep'] = {'on': True, 'wake': [570] * 7, 'bed': [150] * 7, 'ready': 30, 'wind': 30}
k = M.study_clock(s, at(2026, 12, 8, 9, 0))[0]
s['settings']['dayEdit'] = {k: {'busy': [{'t': 'Late call', 'a': 30, 'b': 90}, {'t': 'Movie', 'a': 1380, 'b': 30}]}}
out['scenarios']['owl_late_call'] = results(s, at(2026, 12, 8, 9, 0))

# ---- a busy life: days changed by hand, energy, smart and easy orders, a playlist that isn't numbered ----
s, when = build('college_afternoon')
k = M.study_clock(s, when)[0]
s['settings']['dayEdit'] = {k: {'busy': [{'t': 'Dentist', 'a': 1110, 'b': 1170}], 'activities': [{'name': 'Gym', 'a': 1290, 'b': 1350}], 'pref': 1000},
                            M.add_days(k, 1): {'max': 90, 'from': 600, 'to': 1200}, M.add_days(k, 2): {'activities': [{'type': 'Run', 'a': 400, 'b': 460}]}}
s['py']['energy'] = {'d': k, 'l': 'low'}
s['settings']['coach']['subjects']['c:PLbee']['order'] = 'easy'
s['settings']['coach']['subjects']['c:PLcs50']['order'] = 'smart'
s['settings']['coach']['subjects']['c:PLstats'] = {'prio': 1, 'cap': 30, 'pace': 1.5, 'on': False}
mix = {'id': 'PLmix', 'title': 'Mixed physics', 'order': []}
for i, (title, d, chs) in enumerate([
        ('Why the sky is blue', 1500, []), ('Advanced quantum field theory proofs', 2400, []), ('Optics overview', 1300, []),
        ('Practice problems on waves', 1800, [{'start': 0, 'title': 'Intro'}, {'start': 300, 'title': 'Problem 12 solved'},
                                             {'start': 900, 'title': 'Theory'}, {'start': 1200, 'title': 'Practice questions'}]),
        ('Thermodynamics basics', 2000, [])]):
    y = f'mixvid{i:05d}'
    s['videos'].append({'id': 'id' + y, 'ytId': y, 'title': title, 'duration': d, 'chapters': chs, 'done': {}, 'notes': {}, 'course': 'PLmix'})
    mix['order'].append(y)
s['courses'].append(mix)
s['settings']['coach']['subjects']['c:PLmix'] = {'prio': 2, 'order': 'smart', 'days': [0, 2, 4, 6], 'prac': 20}
s['videos'].append({'id': 'idsolo000001', 'ytId': 'solo000001', 'title': 'One long talk', 'duration': 15000, 'chapters': [], 'done': {}, 'notes': {}})
s['videos'].append({'id': 'idsolo000002', 'ytId': 'solo000002', 'title': 'Length unknown', 'duration': None, 'chapters': [], 'done': {}, 'notes': {}})
stats1 = M.course_videos(s, next(c for c in s['courses'] if c['id'] == 'PLstats'))
stats1[0]['reach'] = {'0': 695}      # 25 seconds left: still planned
stats1[1]['reach'] = {'0': 825}      # 15 seconds left: counts as watched
s['settings']['coach']['subjects']['c:PLstats'] = {'prio': 1, 'cap': 30, 'pace': 1.5}
out['scenarios']['busy_life'] = results(s, when, full='units')
s['py']['energy'] = {'d': k, 'l': 'high'}
s['py'].pop('today', None)
out['scenarios']['busy_life_high'] = results(s, when)

# ---- 📖 self study: your own material, a daily self-study block first thing or last, ideas for it ----
s, when = build('progress_reviews')
mat = M.new_material(s, 'Physics book', 'book', M.parse_topics('Units — 45m\nVectors p. 12-40\nKinematics 1:30\nLaws of motion - 200', 45, 3), NOW_MS)
tops = M.course_videos(s, mat)
tops[0]['done']['0'] = True
s['videos'][0].setdefault('doubts', []).append({'id': 'q1', 't': 4000, 'at': NOW_MS, 'note': 'Why does the limit exist here?'})
s['videos'][1].setdefault('doubts', []).append({'t': 120, 'at': NOW_MS - 5000})
s['videos'][1].setdefault('stars', {})['0'] = True
s['cards'] = [{'id': 'k1', 'v': s['videos'][3]['id'], 'k': '0', 'q': 'Q?', 'a': 'A', 'due': '2026-12-10', 'iv': 1, 'ef': 2.5, 'n': 1},
              {'id': 'k2', 'v': s['videos'][4]['id'], 'k': '0', 'q': 'Q2?', 'a': 'A2', 'due': '2026-12-01', 'iv': 1, 'ef': 2.5, 'n': 1}]
k = M.study_clock(s, when)[0]
s['stats'][k] = {'s': 1500, 'c': 1, 'o': {'c:PLcalc1': 900, 'c:PLnesoC': 600}}
s['settings']['coach'].update({'selfMin': 45, 'selfWhen': 'first', 'selfDays': [1, 2, 3, 4, 5, '6', 9, 'x']})
s['settings']['coach']['subjects'][M.owner_key(mat)] = {'prio': 2, 'cap': 60, 'pace': 1.0}
out['scenarios']['self_first'] = results(s, when, ideas=True, full=True, everything=True)
s['settings']['coach'].update({'selfMin': 60, 'selfWhen': 'last', 'selfDays': [], 'review': 60})
s['py'].pop('today', None)
out['scenarios']['self_last'] = results(s, when, ideas=True)

# ---- the coach looking back: yesterday's plan, a week of plans, a subject not studied for days, a streak ----
s, when = build('college_morning')
history(s, days=20, end='2026-12-06')
k = M.study_clock(s, when)[0]
s['py']['plans'] = {M.add_days(k, -i): {'plan': 7200 + 600 * i, 'target': 10800, 'sessions': []} for i in range(1, 8)}
for i in (2, 3):
    s['stats'].pop(M.add_days(k, -i), None)
out['scenarios']['history'] = results(s, when)
s['py']['plans'] = {M.add_days(k, -i): {'plan': 3600, 'target': 3600, 'sessions': []} for i in range(1, 8)}
for i in range(1, 8):
    s['stats'][M.add_days(k, -i)] = {'s': 3500, 'c': 1, 'x': 100, 'o': {'c:PLcalc1': 3500}}
s['stats'][M.add_days(k, -6)]['o']['c:PLnesoC'] = 200      # C was last studied 6 days ago
s['py'].pop('today', None)
out['scenarios']['history_good'] = results(s, when)

# ---- everything done, a day off, a rest day ----
s, when = build('rest_sunday_dayoff')
for v in s['videos']:
    for c in M.chapters(s, v):
        v['done'][c['key']] = True
out['scenarios']['all_done'] = results(s, when)
s['settings']['coach']['selfMin'] = 30           # self study goes on after the courses are done: two weeks of it
s['py'].pop('today', None)
out['scenarios']['all_done_self'] = results(s, when)
s, _ = build('rest_sunday_dayoff')
out['scenarios']['day_off'] = results(s, at(2026, 12, 11, 9, 0))
s, _ = build('rest_sunday_dayoff')
out['scenarios']['rest_day'] = results(s, at(2026, 12, 13, 9, 0))

# ---- the best-times search ----
rng = random.Random(11)
cases = []
for _ in range(60):
    t, slots = rng.randint(300, 900), []
    for _ in range(rng.randint(1, 6)):
        a = t + rng.randint(0, 120)
        b = a + rng.randint(1, 300)
        slots.append([a, b])
        t = b + rng.randint(5, 90)
    w = [0.5] * 24 if rng.random() < 0.2 else [round(rng.random(), 2) for _ in range(24)]
    need = rng.choice([0, 0.5, 15, 29.5, 30, 45.2, 90, 240, 600, rng.uniform(0, 400)])
    pref = rng.randint(200, 1400)
    cases.append([slots, pref, need, w, C.best_start(slots, pref, need, w)])
out['best_start'] = cases

# ---- settings as people really write them ----
odd = [{'days': [60, '90', 120.6, -5, 2000, None, 'x'], 'pref': '07:00', 'block': '45', 'brk': 7.5, 'longBrk': None, 'longEvery': '0',
        'hardFirst': None, 'review': 99, 'whole': 10, 'subjects': [], 'ml': 'no', 'selfMin': '30', 'selfDays': ['1', 3, 3, 7], 'selfWhen': 'later'},
       {'days': [1, 2, 3], 'pref': '', 'hardFirst': False, 'review': 0, 'subjects': {'c:x': {'prio': '3', 'due': '2027-01-01', 'cap': '45.5',
        'pace': '1.75', 'prac': 300, 'days': [1, '3', 9], 'order': 'smart', 'on': False}}},
       {'pref': 1500.4, 'block': 1, 'subjects': {'c:x': {'prio': 7, 'due': '2027-1-1', 'pace': 1.6, 'days': [], 'order': 'weird'}}}, {}]
out['cfg_cases'] = []
for c in odd:
    cfg = C.cfg_of({'settings': {}}, c)
    o = {'id': 'x', 'title': 'X', 'order': [], 'plan': {'pace': 1.25}}
    out['cfg_cases'].append([c, cfg, C.sub_of({'settings': {'pace': 2.0}}, cfg, o), C.sub_of({'settings': {}}, cfg, dict(o, plan={}))])
out['fmt'] = {'clock': [[m, M.fmt_clock(m)] for m in (0, 59, 60, 719, 720, 779, 1439, 1440, 1500, 1830)],
              'min': [[m, M.fmt_min(m)] for m in (0, 5, 44.5, 45.5, 59.4, 59.6, 60, 90, 125, 600)]}

(HERE / 'coach.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':'), allow_nan=False) + '\n')
print('wrote coach.json:', len(out['scenarios']), 'situations,', (HERE / 'coach.json').stat().st_size // 1024, 'KB')
