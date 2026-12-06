"""Makes ml.json: what the Streamlit app's 🤖 models (chapterbox/ml.py) learn in many situations, so tests/ml.test.ts can
check the website learns the same: numpy's sums and random numbers, real pace, best times, the finish forecast, hard
chapters, and the plans the coach makes with what was learned.
Run from the repository's top folder:
    python web/tests/fixtures/ml_fixture.py
"""
import copy
import datetime as dt
import hashlib
import json
import math
import random
import sys
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import KFold

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from chapterbox import coach as C  # noqa: E402
from chapterbox import ml  # noqa: E402
from chapterbox import model as M  # noqa: E402
from tests.fixtures import IST, build, history, seed_store  # noqa: E402
from tests.test_ml import _rated_store, _sessions  # noqa: E402

HERE = Path(__file__).parent
random.seed(11)
SEED = M.ensure(seed_store())
rnd = random.Random(3)


def plain(x):
    """Whole-number floats as ints, so this JSON is the same text JavaScript writes for the same values."""
    if isinstance(x, float) and x.is_integer():
        return int(x)
    if isinstance(x, (list, tuple)):
        return [plain(y) for y in x]
    if isinstance(x, dict):
        return {k: plain(v) for k, v in x.items()}
    return x


def fingerprint(x) -> str:
    return hashlib.sha256(json.dumps(plain(x), ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode()).hexdigest()[:16]


def patch_of(s):
    """What differs from the seed store (the test starts from the seed and puts these back)."""
    out = {k: v for k, v in s.items() if v != SEED.get(k) and k != 'videos'}
    sv, vs = SEED['videos'], s['videos']
    if vs != sv:
        assert [v['id'] for v in vs[:len(sv)]] == [v['id'] for v in sv]
        out['videos'] = {'changed': {i: v for i, v in enumerate(vs[:len(sv)]) if v != sv[i]}, 'added': vs[len(sv):]}
    return copy.deepcopy(out)


# ---------------- numpy: sums, averages, medians, percentiles, random numbers ----------------
arrays = []
for n in [1, 2, 7, 8, 9, 15, 16, 17, 100, 128, 129, 200, 257, 300, 1000]:
    a = [rnd.uniform(-1, 1) * 10 ** rnd.randint(-3, 6) for _ in range(n)]
    w = [rnd.choice([1.0, 0.5, 0.3, 2.0]) for _ in range(n)]
    ints = [rnd.randint(0, 60) for _ in range(n)]
    arr = np.array(a)
    arrays.append({'a': a, 'w': w, 'ints': ints, 'sum': float(np.sum(arr)), 'mean': float(np.mean(arr)), 'avg': float(np.average(arr, weights=np.array(w))),
                   'median': float(np.median(arr)), 'pct': [float(np.percentile(np.array(ints), p)) for p in (20, 50, 80)]})
g = np.random.default_rng(1)
ops = []
for i in range(40):
    n = rnd.choice([1, 5, 7, 33] if i % 10 else [400])
    if rnd.random() < 0.4:
        ops.append(['random', n, g.random(n).tolist()])
    else:
        a = [round(rnd.uniform(0, 1.5), 3) for _ in range(rnd.choice([1, 2, 3, 5, 8, 13, 60]))]
        ops.append(['choice', n, a, g.choice(a, n).tolist()])
seeds = [[sd, np.random.default_rng(sd).random(4).tolist()] for sd in (0, 1, 7, 12345, 2 ** 33 + 5)]
kf = [[n, [[tr.tolist(), te.tolist()] for tr, te in KFold(n_splits=min(5, n), shuffle=True, random_state=0).split(np.arange(n))]]
      for n in list(range(2, 30)) + [40, 57, 100]]
out = {'seed': SEED, 'np': {'arrays': arrays, 'rng': ops, 'seeds': seeds, 'kfold': kf}}


# ---------------- 1. real pace ----------------
def pace_case(s):
    M.ensure(s)
    dm = ml.DifficultyModel().fit(s)
    m = ml.PaceModel().fit(s, diff=lambda v, c: dm.score(v, c))
    keys = [M.owner_key(o) for o in M.owners(s)] + ['c:nope']
    return {'store': patch_of(s), 'ready': m.ready, 'beta': m.beta, 'global_mu': m.global_mu, 'global_n': m.global_n, 'global_by': m.global_by,
            'mu': {k: list(v) for k, v in m.mu.items()}, 'sd': m.sd, 'n': dict(m.n), 'site_pause': m.site_pause, 'self_keys': sorted(m.self_keys),
            'pace': [[k, p, d, m.pace(k, p, d)] for k in keys for p in (1.0, 1.5, 2.25) for d in (1.5, 2.5, 4.0)],
            'report': m.report(s, C.cfg_of(s), C.sub_of)}


pace = {}
s = M.ensure(seed_store())
pace['empty'] = pace_case(s)
s = M.ensure(seed_store())
_sessions(s, 'c:PLcalc1', 2.1, 25)
_sessions(s, 'c:PLnesoC', 1.25, 25, seed=2)
pace['two_subjects'] = pace_case(s)
s = M.ensure(seed_store())
_sessions(s, 'c:PLcalc1', 2.5, 2)
pace['few'] = pace_case(s)
s = M.ensure(history(seed_store(), habits={'hours': [19, 20], 'skip': 0.2, 'pause': 1.7}))
for v in M.course_videos(s, s['courses'][1])[:12]:
    for c in M.chapters(s, v):
        v['done'][c['key']] = True
        v.setdefault('wt', {})[c['key']] = M.chapter_len(v, c) * 1.1
pace['website'] = pace_case(s)
s = M.ensure(seed_store())
v = M.course_videos(s, s['courses'][1])[0]
c = M.chapters(s, v)[0]
v['done'][c['key']], v['wt'] = True, {c['key']: M.chapter_len(v, c)}
s['blk'] = [[i * 10 ** 7, i * 10 ** 7 + 600_000, 400] for i in range(1, 6)]
s['py']['sessions'] = [{'id': 'a', 'status': 'done', 's': 'c:PLnesoC', 'video': 1200, 'elapsed': 3000}]
pace['spread'] = pace_case(s)
s = M.ensure(seed_store())
r = random.Random(4)
for i in range(36):
    d = [1.5, 2.5, 4.0][i % 3]
    video = r.randint(15, 45) * 60
    key = ['c:PLcalc1', 'c:PLbee', 'c:PLstats'][i % 3 if i % 2 else (i // 2) % 3]
    s['py']['sessions'].append({'id': f'd{i}', 'status': 'done', 's': key, 'video': video, 'elapsed': int(video * 1.4 * math.exp(0.18 * (d - 2.5)) * r.uniform(0.9, 1.1)), 'd': d})
s['py']['sessions'].append({'id': 'x1', 'status': 'done', 's': 'c:PLbee', 'video': 1000, 'elapsed': 9000})      # out of range: left out
s['py']['sessions'].append({'id': 'x2', 'status': 'done', 's': 'c:PLbee', 'video': 1000, 'elapsed': 1500, 'prac': True})
s['py']['sessions'].append({'id': 'x3', 'status': 'skipped', 's': 'c:PLbee', 'video': 1000, 'elapsed': 1500})
pace['difficulty_slope'] = pace_case(s)
s = M.ensure(seed_store())
mat = M.new_material(s, 'My physics notes', 'topics', [{'title': f'Topic {i}', 'min': 30 + 5 * i} for i in range(8)], 1_796_000_000_000)
for i in range(9):
    s['py']['sessions'].append({'id': f'm{i}', 'status': 'done', 's': M.owner_key(mat), 'video': 1800, 'elapsed': int(1800 * (0.6 + 0.05 * i))})
_sessions(s, 'c:PLnesoC', 1.6, 6, seed=3)
pace['self_material'] = pace_case(s)
out['pace'] = pace

# ---------------- minutes per hour, per study day ----------------
mbd = []
s = M.ensure(seed_store())
s['settings']['sleep'] = {'on': True, 'wake': [570] * 7, 'bed': [150] * 7}
late = dt.datetime(2026, 12, 5, 1, 0, tzinfo=IST).timestamp()
early = dt.datetime(2026, 12, 5, 10, 0, tzinfo=IST).timestamp()
frac = dt.datetime(2026, 12, 6, 18, 47, 12, tzinfo=IST).timestamp() + 0.123456
mbd.append([patch_of(s), [[late, late + 50 * 60], [early, early + 30 * 60], [frac, frac + 3725.123456], [frac + 0.0000005, frac + 61.5]], None])
ny = M.ensure(seed_store())
ny['py']['tz'] = 'America/New_York'
from zoneinfo import ZoneInfo  # noqa: E402
NY = ZoneInfo('America/New_York')
spring = dt.datetime(2026, 3, 8, 1, 30, tzinfo=NY).timestamp()
fall = dt.datetime(2026, 11, 1, 0, 45, tzinfo=NY).timestamp()
mbd.append([patch_of(ny), [[spring, spring + 160 * 60], [fall, fall + 150 * 60]], None])
owl = M.ensure(seed_store())
owl['settings']['cal'] = {'from': 600, 'to': 60}
t0 = dt.datetime(2026, 12, 7, 23, 20, tzinfo=IST).timestamp()
old = dt.datetime(2026, 7, 1, 20, 0, tzinfo=IST).timestamp()
mbd.append([patch_of(owl), [[t0, t0 + 2.5 * 3600], [old, old + 3600]], '2026-08-09'])
out['minutes_by_day'] = []
for patch, spans, since in mbd:
    st = M.ensure(copy.deepcopy(SEED) | {k: v for k, v in patch.items() if k != 'videos'})
    cut = dt.datetime.combine(M.parse_day(since), dt.time(), tzinfo=M.tz(st)) if since else None
    busy = ml.minutes_by_day(st, [tuple(x) for x in spans], cut)
    out['minutes_by_day'].append({'store': patch, 'spans': spans, 'since': since, 'busy': {k: {str(h): m for h, m in v.items()} for k, v in busy.items()}})


# ---------------- 2. best times ----------------
_fit = LogisticRegression.fit


def time_case(s, today):
    M.ensure(s)
    got = {}

    def spy(self, X, y, sample_weight=None):
        got['X'], got['y'], got['w'] = X, y, sample_weight
        return _fit(self, X, y, sample_weight=sample_weight)
    LogisticRegression.fit = spy
    try:
        m = ml.TimeModel().fit(s, today)
    finally:
        LogisticRegression.fit = _fit
    res = {'store': patch_of(s), 'today': today, 'ready': m.ready, 'days_seen': m.days_seen, 'planned_seen': m.planned_seen,
           'grid': m.grid.tolist() if m.ready else None, 'best': {k: list(v) for k, v in m.best_windows().items()}}
    if m.ready:
        # the exact optimum (scikit-learn stops a little before it): what the website finds
        exact = LogisticRegression(C=0.5, max_iter=100000, tol=1e-14).fit(got['X'], got['y'], sample_weight=got['w'])
        planned = m.planned_seen >= ml.TimeModel.PLANNED_MIN
        res['grid_exact'] = [exact.predict_proba(ml._feats(np.full(24, d), np.arange(24, dtype=float), np.full(24, 50.0 if planned else 0.0),
                                                            np.full(24, 1.0 if planned else 0.0)))[:, 1].tolist() for d in range(7)]
        res['rows'] = len(got['y'])
    return res


times = {}
s = M.ensure(history(seed_store(), days=60, habits={'hours': [19, 20, 21], 'skip': 0.2, 'pause': 1.5}))
s['settings']['cal'] = {'from': 360, 'to': 1380}
times['evenings60'] = time_case(s, '2026-12-07')
s = M.ensure(seed_store())
plans, done = {}, []
for i in range(30):
    k = M.add_days('2026-11-01', i)
    plans[k] = {'plan': 7200, 'sessions': [{'id': f'm{i}', 'a': 420, 'b': 470, 's': 'c:PLcalc1', 'len': 3000}, {'id': f'e{i}', 'a': 1140, 'b': 1190, 's': 'c:PLcalc1', 'len': 3000}]}
    done.append({'id': f'e{i}', 'status': 'done', 's': 'c:PLcalc1'})
s['py']['plans'], s['py']['sessions'] = plans, done
times['planned'] = time_case(s, '2026-12-07')
s = M.ensure(history(seed_store(), days=40, habits={'hours': [19, 20], 'skip': 0.1, 'pause': 1.5}))
s['py']['plans'] = {M.add_days('2026-12-01', i): {'plan': 3000, 'sessions': [{'id': f'p{i}', 'a': 1140, 'b': 1190, 'len': 3000}]} for i in range(3)}
times['three_planned'] = time_case(s, '2026-12-07')
store, when = build('evening_learner')
M.ensure(store)
store['settings']['coach']['pref'] = 540
history(store, days=50, end='2026-12-07', habits={'hours': [19, 20, 21], 'skip': 0.1, 'pause': 1.5})
times['evening_learner'] = time_case(store, '2026-12-08')
s = M.ensure(history(seed_store(), days=45, habits={'hours': [6, 7, 22, 23], 'skip': 0.15, 'pause': 1.3}))
s['settings']['sleep'] = {'on': True, 'wake': [360, 330, 330, 330, 330, 330, 420], 'bed': [1410, 1380, 1380, 1380, 1380, 60, 90]}
base = dt.datetime(2026, 11, 20, 13, 5, 30, tzinfo=IST).timestamp()
s['py']['sessions'] = [{'id': f's{i}', 'status': 'done', 's': 'c:PLbee', 'start': base + i * 86400 + 0.25, 'end': base + i * 86400 + 2900.75} for i in range(12)]
times['sleep_and_sessions'] = time_case(s, '2026-12-07')
s = M.ensure(history(seed_store(), days=3, habits={'hours': [20], 'skip': 0.0, 'pause': 1.5}))
times['not_ready'] = time_case(s, '2026-12-07')
out['times'] = times


# ---------------- 3. finish forecast ----------------
def fit_case(s, today, target):
    M.ensure(s)
    f = ml.Forecast().fit(s, today, lambda k: target)
    return {'store': patch_of(s), 'today': today, 'target': target, 'samples': f.samples, 'by_dow': {str(d): v for d, v in f.by_dow.items()}, 'source': f.source, 'mean': f.mean}


fits = {}
fits['prior'] = fit_case(M.ensure(seed_store()), '2026-12-07', 3600)
fits['targets'] = fit_case(history(M.ensure(seed_store()), days=40, end='2026-12-06', habits={'hours': [20], 'skip': 0.5, 'pause': 1.0}), '2026-12-07', 3600)
s = history(M.ensure(seed_store()), days=50, end='2026-12-06', habits={'hours': [18, 20], 'skip': 0.3, 'pause': 1.4})
s['py']['plans'] = {M.add_days('2026-12-06', -i): {'plan': [5400, 3600, 0, 7200][i % 4]} for i in range(30)}
s['settings']['offDays'] = {'2026-12-01': True, '2026-11-20': True}
fits['plans'] = fit_case(s, '2026-12-07', 2700)
out['forecast_fit'] = fits


def plan_of(days, per_day, keys, start='2026-12-07'):
    return [{'k': M.add_days(start, i), 'q': {k: per_day / len(keys) for k in keys}} for i in range(days)]


def run_case(samples, by_dow, plan, subs, runs=400, seed=1):
    f = ml.Forecast()
    f.samples = list(samples)
    for d, v in by_dow.items():
        f.by_dow[int(d)] = list(v)
    r = f.run(copy.deepcopy(plan), copy.deepcopy(subs), runs=runs, seed=seed)
    return {'samples': samples, 'by_dow': {str(d): v for d, v in by_dow.items()}, 'plan': plan, 'subs': subs, 'runs': runs, 'seed': seed,
            'out': {'adherence': r['adherence'], 'source': r['source'], 'n': r['n'],
                    'subjects': {k: {'p_on_time': x['p_on_time'], 'p20': x['p20'], 'p50': x['p50'], 'p80': x['p80'], 'days': fingerprint(x['days']), 'head': x['days'][:12]}
                                 for k, x in r['subjects'].items()}}}


runs = {}
subs = [{'key': 'a', 'left': 20 * 3600, 'due': '2026-12-21'}, {'key': 'b', 'left': 5 * 3600, 'due': '2027-01-31'}]
plan = plan_of(10, 3 * 3600, ['a', 'a', 'b'])
runs['good'] = run_case([1.0, 1.0, 0.95, 1.05, 1.0, 0.9, 1.1], {}, plan, subs, runs=300)
runs['bad'] = run_case([0.0, 0.3, 0.5, 0.6, 0.4, 0.0, 0.7], {}, plan, subs, runs=300)
lined = [{'k': M.add_days('2026-12-07', i), 'q': dict({'short': 3600} if i < 3 else {}, long=2 * 3600)} for i in range(30)]
lsubs = [{'key': 'short', 'left': 3 * 3600, 'due': ''}, {'key': 'long', 'left': 60 * 3600, 'due': ''}]
runs['lined_up'] = run_case([1.0], {}, lined, lsubs, runs=50)
runs['lined_up_80'] = run_case([0.8], {}, lined, lsubs, runs=50)
fitted = fits['plans']
big, bsubs = [], []
keys9 = [f's{j}' for j in range(9)]
for i in range(40):
    day = {'k': M.add_days('2026-12-07', i), 'q': {k: (1200 + 300 * j) * (1 if (i + j) % 4 else 0) for j, k in enumerate(keys9)}}
    if i % 7 == 3:
        day['extra'] = 900
    if i % 11 == 5:
        day.update(off=True, q={})
    if i:
        day['room'] = None if i % 5 == 0 else 16000 + 500 * (i % 3)
    big.append(day)
for j, k in enumerate(keys9):
    bsubs.append({'key': k, 'left': (20 + 7 * j) * 3600 if j != 8 else 400 * 3600, 'due': '' if j == 4 else M.add_days('2026-12-07', 75 + 6 * j) if j != 6 else '2026-12-01'})
bsubs.append({'key': 'none', 'left': 0, 'due': '2026-12-20'})
runs['nine_subjects'] = run_case(fitted['samples'], {int(d): v for d, v in fitted['by_dow'].items()}, big, bsubs)
runs['slow'] = run_case([0.2, 0.3, 0.4, 0.5, 0.1], {}, plan_of(20, 4 * 3600, ['x', 'y']), [{'key': 'x', 'left': 50 * 3600, 'due': '2027-02-01'}, {'key': 'y', 'left': 30 * 3600, 'due': '2027-06-01'}], runs=120, seed=7)
runs['empty'] = run_case([1.0], {}, [], [{'key': 'x', 'left': 10, 'due': ''}])
out['forecast_run'] = runs


def forecast(s, t, f):
    """chapterbox/ui/state.py forecast(), without Streamlit's cache."""
    cfg = C.cfg_of(s)
    fc = ml.Forecast().fit(s, t['date'], lambda k: C.target_min(s, cfg, k) * 60 if C.coach_on(s) else (s['settings'].get('goal') or 60) * 60)
    days = [{'k': t['date'], 'q': {}}] + [{'k': d['k'], 'q': {}, 'off': bool(d['off']), 'room': d['room']} for d in f['days']]

    def add(day, key, sess):
        if sess.get('rev') or not key:
            return
        if sess.get('prac'):
            day['extra'] = day.get('extra', 0) + sess['len']
        else:
            day['q'][key] = day['q'].get(key, 0) + sess['len']
    for sess in t['sessions']:
        if not C.session_done(s, sess, t):
            add(days[0], sess['s'], sess)
    for i, d in enumerate(f['days']):
        for sess in d['sessions']:
            add(days[i + 1], sess['s']['key'] if sess.get('s') else None, sess)
    st_ = C.status(s, t, f)
    return fc.run(days, [{'key': x['key'], 'left': x['left'], 'due': x['due']} for x in st_ if not x['done']])


def fc_out(r):
    return {'adherence': r['adherence'], 'source': r['source'], 'n': r['n'],
            'subjects': {k: {'p_on_time': x['p_on_time'], 'p20': x['p20'], 'p50': x['p50'], 'p80': x['p80'], 'days': fingerprint(x['days'])} for k, x in r['subjects'].items()}}


fcs = {}
for name in ('college_morning', 'evening_learner', 'progress_reviews', 'impossible_deadline'):
    s, when = build(name)
    M.ensure(s)
    if name != 'impossible_deadline':
        history(s, days=40, end=M.add_days(M.study_clock(s, when)[0], -1), habits={'hours': [18, 19, 20, 21], 'skip': 0.3, 'pause': 1.5}, seed=9)
    store0 = patch_of(s)
    t = C.today_plan(s, when)
    f = C.future(s, when, today=t)
    fcs[name] = {'store': store0, 'when': when.isoformat(), 'out': fc_out(forecast(s, t, f))}
out['forecast_for'] = fcs


# ---------------- 4. hard chapters ----------------
def diff_case(s, ask):
    M.ensure(s)
    before = patch_of(s)
    m = ml.DifficultyModel().fit(s)
    return {'store': before, 'ready': m.ready, 'n_labels': m.n_labels, 'pred': m.pred, 'cv': m.cv, 'labeled': m.labeled,
            'similar': [[k, m.similar_rated(k)] for k in ask]}


diffs = {}
s, vids = _rated_store()
ask = [vids[12]['id'] + ':' + c['key'] for c in M.chapters(s, vids[12])] + [vids[0]['id'] + ':' + M.chapters(s, vids[0])[1]['key'], 'idnope:0']
diffs['rated'] = diff_case(s, ask)
s = M.ensure(seed_store())
cs = M.course_videos(s, s['courses'][2])
for v in cs[:2]:
    for i, c in enumerate(M.chapters(s, v)):
        v['done'][c['key']] = True
        if i < 3:
            v.setdefault('rate', {})[c['key']] = [1, 3, 2][i]
        elif i == 5:
            v.setdefault('diffSet', {})[c['key']] = 4
        else:
            v.setdefault('wt', {})[c['key']] = M.chapter_len(v, c) * (1.8 if i % 2 else 0.7)
    v['doubts'] = [{'t': M.chapters(s, v)[4]['start'] + 30, 'n': 'why'}, {'t': M.chapters(s, v)[4]['start'] + 90}, {'t': 0}]
ask = [cs[3]['id'] + ':' + c['key'] for c in M.chapters(s, cs[3])[:4]]
diffs['weak'] = diff_case(s, ask)
s = M.ensure(seed_store())
v = M.course_videos(s, s['courses'][2])[1]
for i, c in enumerate(M.chapters(s, v)[:3]):
    v['done'][c['key']] = True
    v.setdefault('rate', {})[c['key']] = i + 1
other = M.course_videos(s, s['courses'][2])[4]
diffs['few'] = diff_case(s, [other['id'] + ':' + M.chapters(s, other)[2]['key'], other['id'] + ':' + M.chapters(s, other)[0]['key']])
diffs['plain'] = diff_case(M.ensure(seed_store()), [])
out['difficulty'] = diffs


# ---------------- the coach with what it learned ----------------
VI = {}


def raw(x):
    return [x['a'], x['b'], x['s']['key'] if x.get('s') else None, bool(x.get('rev')), bool(x.get('prac')), bool(x.get('self')), x['len'],
            [[VI[u['v']['id']], u['c']['key'], u['from'], u['vlen'], u['len'], u['cut'], u['est']] for u in x['units']]]


def packed(x):
    return [x['a'], x['b'], x['s'], x['rev'], x['prac'], x.get('self', False), x['len'],
            [[VI.get(u['vid'], u['vid']), u['key'], u['from'], u['to'], u['vlen'], u['len'], u['cut'], u['est']] for u in x['units']]]


def sim(r):
    days = [[d['k'], d['off'], d['target'], d['free'], d['room'], d['alloc'], [raw(x) for x in d['sessions']]] for d in r['days']]
    return {'days': days[:3], 'n': len(days), 'hash': fingerprint(days),
            'subs': [[s['key'], s['finish'], s['total'], s['vtotal'], s['studyDays'], s['rem'], s['L']] for s in r['subs']]}


def brain_case(s, when):
    M.ensure(s)
    VI.clear()
    VI.update({v['id']: i for i, v in enumerate(s['videos'])})
    store0 = patch_of(s)
    k, _ = M.study_clock(s, when)
    b = ml.Brain(s, k)
    pm, tm, dm = b.pace_model, b.time_model, b.diff_model
    t = C.today_plan(s, when, b)
    f = C.future(s, when, b, t)
    return {'store': store0, 'when': when.isoformat(),
            'brain': {'pace': {'ready': pm.ready, 'beta': pm.beta, 'mu': {x: list(y) for x, y in pm.mu.items()}, 'global_by': pm.global_by, 'self_keys': sorted(pm.self_keys)},
                      'grid': tm.grid.tolist() if tm.ready else None, 'diff': dm.pred},
            'today': {'lv': t['lv'], 'sessions': [packed(x) for x in t['sessions']], 'early': [packed(x) for x in t['early']]},
            'future': sim(f), 'status': [[x['key'], x['left'], x['vleft'], x['finish'], x['done'], x['due'], x['late'], x['tight']] for x in C.status(s, t, f)],
            'forecast': fc_out(forecast(s, t, f))}


brains = {}
store, when = build('evening_learner')
M.ensure(store)
store['settings']['coach']['pref'] = 540           # you said 9 AM, but you really study in the evening
history(store, days=50, end='2026-12-07', habits={'hours': [19, 20, 21], 'skip': 0.1, 'pause': 1.5})
brains['best_times'] = brain_case(store, when)
store, when = build('college_morning')
M.ensure(store)
_sessions(store, 'c:PLstats', 2.4, 30)             # Statistics really takes you 2.4× the video
brains['learned_pace'] = brain_case(store, when)
s, vids = _rated_store()
s['settings']['coach'] = C.cfg_of(s) | {'on': True, 'subjects': {'c:PLphys': {'prio': 2, 'due': '2027-01-10', 'pace': 1.5}, 'c:PLcs50': {'prio': 1, 'pace': 1.5}}}
s['settings']['cal'] = {'from': 360, 'to': 1320, 'rules': [], 'meals': []}
brains['hard_first'] = brain_case(s, dt.datetime(2026, 12, 7, 7, 0, tzinfo=IST))
out['brains'] = brains

(HERE / 'ml.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':'), allow_nan=False) + '\n')
print('ml.json', round((HERE / 'ml.json').stat().st_size / 1024), 'KB')
