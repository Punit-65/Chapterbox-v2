"""The four ML features: each must learn a known pattern from synthetic history, and stay sensible without data."""
import datetime as dt
import random

from chapterbox import coach as C
from chapterbox import ml
from chapterbox import model as M
from tests.fixtures import IST, build, history, seed_store


def _sessions(store, key, pace, n, start='2026-11-01', d=2.5, seed=1):
    rng = random.Random(seed)
    for i in range(n):
        video = rng.randint(15, 45) * 60
        store['py']['sessions'].append({'id': f'{key}-{i}', 'status': 'done', 's': key, 'video': video, 'elapsed': int(video * pace * rng.uniform(0.9, 1.1)),
                                        'd': d, 'day': M.add_days(start, i)})


# ---------------- 1. real pace ----------------
def test_pace_follows_your_data_and_stays_near_the_setting_without_it():
    s = M.ensure(seed_store())
    m = ml.PaceModel().fit(s)
    assert not m.ready and m.pace('c:PLcalc1', 1.5) == 1.5            # no history: your setting
    _sessions(s, 'c:PLcalc1', 2.1, 25)
    _sessions(s, 'c:PLnesoC', 1.25, 25, seed=2)
    m = ml.PaceModel().fit(s)
    assert m.ready
    assert 1.9 <= m.pace('c:PLcalc1', 1.5) <= 2.2                     # lots of evidence: follows you
    assert 1.15 <= m.pace('c:PLnesoC', 1.5) <= 1.4
    few = M.ensure(seed_store())
    _sessions(few, 'c:PLcalc1', 2.5, 2)
    p = ml.PaceModel().fit(few)
    assert p.pace('c:PLcalc1', 1.5) < 2.2                             # two sessions: moves toward you, carefully


def test_pace_learns_from_the_websites_history():
    s = M.ensure(history(seed_store(), habits={'hours': [19, 20], 'skip': 0.2, 'pause': 1.7}))
    for v in M.course_videos(s, s['courses'][1])[:12]:                # C videos watched, some rewatched
        for c in M.chapters(s, v):
            v['done'][c['key']] = True
            v.setdefault('wt', {})[c['key']] = M.chapter_len(v, c) * 1.1
    m = ml.PaceModel().fit(s)
    assert m.site_pause and 1.5 <= m.site_pause <= 1.9
    assert m.ready and 1.6 <= m.pace('c:PLnesoC', 1.5) <= 2.0


# ---------------- 2. best times ----------------
def test_best_times_find_your_evenings():
    s = M.ensure(history(seed_store(), days=60, habits={'hours': [19, 20, 21], 'skip': 0.2, 'pause': 1.5}))
    s['settings']['cal'] = {'from': 360, 'to': 1380}
    m = ml.TimeModel().fit(s, '2026-12-07')
    assert m.ready and m.days_seen >= 30
    w = m.weights(2)                                                    # a Tuesday
    assert max(range(24), key=lambda h: w[h]) in (19, 20, 21)
    assert w[20] > 3 * w[8]
    assert 18 <= m.best_windows()['weekdays'][0] <= 21


def test_best_times_learn_which_planned_sessions_happen():
    s = M.ensure(seed_store())
    plans, done = {}, []
    for i in range(30):                                                 # mornings planned and skipped, evenings planned and done
        k = M.add_days('2026-11-01', i)
        plans[k] = {'plan': 7200, 'sessions': [{'id': f'm{i}', 'a': 420, 'b': 470, 's': 'c:PLcalc1', 'len': 3000}, {'id': f'e{i}', 'a': 1140, 'b': 1190, 's': 'c:PLcalc1', 'len': 3000}]}
        done.append({'id': f'e{i}', 'status': 'done', 's': 'c:PLcalc1'})
    s['py']['plans'], s['py']['sessions'] = plans, done
    m = ml.TimeModel().fit(s, '2026-12-07')
    assert m.ready and m.weights(3)[19] > 0.6 > 0.4 > m.weights(3)[7]


def test_best_times_move_the_coachs_start_time():
    store, when = build('evening_learner')
    M.ensure(store)
    store['settings']['coach']['pref'] = 540                            # you said 9 AM, but you really study in the evening
    history(store, days=50, end='2026-12-07', habits={'hours': [19, 20, 21], 'skip': 0.1, 'pause': 1.5})
    brain = ml.Brain(store, '2026-12-08')
    t = C.today_plan(store, when, brain)
    first = min(s['a'] for s in t['sessions'])
    assert first >= 15 * 60, M.fmt_clock(first)                         # the day starts when you actually study
    store['settings']['coach']['ml'] = {'times': False}
    t2 = C.today_plan(store, when, brain, force=True)
    assert min(s['a'] for s in t2['sessions']) < 12 * 60                 # switched off: back to your own start time


# ---------------- 3. finish forecast ----------------
def _plan(days, per_day, keys):
    return [{'k': M.add_days('2026-12-07', i), 'q': {k: per_day / len(keys) for k in keys}} for i in range(days)]


def test_forecast_chances_follow_your_real_habits():
    subs = [{'key': 'a', 'left': 20 * 3600, 'due': '2026-12-21'}, {'key': 'b', 'left': 5 * 3600, 'due': '2027-01-31'}]
    plan = _plan(10, 3 * 3600, ['a', 'a', 'b'])
    good, bad = ml.Forecast(), ml.Forecast()
    good.samples, bad.samples = [1.0, 1.0, 0.95, 1.05, 1.0, 0.9, 1.1], [0.0, 0.3, 0.5, 0.6, 0.4, 0.0, 0.7]
    g, b = good.run(plan, subs, runs=300), bad.run(plan, subs, runs=300)
    assert g['subjects']['a']['p_on_time'] > 0.8
    assert b['subjects']['a']['p_on_time'] < 0.3
    assert g['subjects']['b']['p_on_time'] >= b['subjects']['b']['p_on_time']
    assert g['subjects']['a']['p50'] <= b['subjects']['a']['p50']


def test_forecast_uses_history_or_a_prior():
    s = M.ensure(seed_store())
    f = ml.Forecast().fit(s, '2026-12-07', lambda k: 3600)
    assert f.source == 'prior' and 0.6 < f.mean < 0.9
    history(s, days=40, end='2026-12-06', habits={'hours': [20], 'skip': 0.5, 'pause': 1.0})
    f2 = ml.Forecast().fit(s, '2026-12-07', lambda k: 3600)
    assert f2.source == 'targets' and len(f2.samples) >= 20 and 0.0 in f2.samples   # skipped days count as zero


# ---------------- 4. hard chapters ----------------
def _rated_store():
    """A course where every 'Lab' chapter is hard for you (the title rules don't know that word) and 'Intro' ones are easy."""
    s = M.ensure(seed_store())
    vids = []
    for i in range(14):
        chs, t = [], 0
        for j, (name, l) in enumerate([('Intro', 300), ('Theory', 1200), (f'Lab {i}', 1500), ('Summary', 300)]):
            chs.append({'start': t, 'title': name}); t += l
        y = f'lab{i:08d}'[:11]
        vids.append({'id': 'id' + y, 'ytId': y, 'title': f'Physics Lecture {i + 1}', 'duration': t, 'chapters': chs, 'done': {}, 'notes': {}, 'course': 'PLphys'})
    s['videos'] += vids
    s['courses'].append({'id': 'PLphys', 'title': 'Physics', 'order': [v['ytId'] for v in vids]})
    for v in vids[:10]:                                                 # you rated the first 10 lectures
        for c in M.chapters(s, v):
            v['done'][c['key']] = True
            v.setdefault('rate', {})[c['key']] = 3 if c['title'].startswith('Lab') else 1 if c['title'] in ('Intro', 'Summary') else 2
    return s, vids


def test_hard_chapter_predictor_learns_your_ratings():
    s, vids = _rated_store()
    m = ml.DifficultyModel().fit(s)
    assert m.ready and m.n_labels == 40
    v = vids[12]                                                        # a lecture you haven't rated
    chs = {c['title'].split()[0]: c for c in M.chapters(s, v)}
    lab, intro = m.score(v, chs['Lab']), m.score(v, chs['Intro'])
    rule_lab = M.rule_difficulty(s, M.owner_of(s, v))[v['id'] + ':' + chs['Lab']['key']]
    assert lab > rule_lab + 0.4 and lab >= 3.3                          # it learned "Lab" means hard for you
    assert intro < 2.0
    assert m.cv and m.cv['model_mae'] < m.cv['rule_mae']                 # and it beats the title rules on unseen chapters
    sim = m.similar_rated(v['id'] + ':' + chs['Lab']['key'])
    assert sim and all('Lab' in m.text[k] for k, _ in sim)


def test_hard_chapter_predictor_waits_for_ratings():
    s = M.ensure(seed_store())
    m = ml.DifficultyModel().fit(s)
    assert not m.ready
    v = s['videos'][0]
    c = M.chapters(s, v)[0]
    assert m.score(v, c) == M.rule_difficulty(s, M.owner_of(s, v))[v['id'] + ':' + c['key']]


# ---------------- the brain inside the coach ----------------
def test_learned_pace_changes_the_plan():
    store, when = build('college_morning')
    M.ensure(store)
    _sessions(store, 'c:PLstats', 2.4, 30)                              # Statistics really takes you 2.4× the video
    brain = ml.Brain(store, '2026-12-07')
    cfg = C.cfg_of(store)
    o = M.find_owner(store, 'c:PLstats')
    with_ml = C.units_for(store, o, C.sub_of(store, cfg, o), cfg, brain=brain)
    without = C.units_for(store, o, C.sub_of(store, cfg, o), cfg)
    assert sum(u['len'] for u in with_ml) > 1.4 * sum(u['len'] for u in without)
    store['settings']['coach']['ml'] = {'pace': False}
    cfg = C.cfg_of(store)
    off = C.units_for(store, o, C.sub_of(store, cfg, o), cfg, brain=brain)
    assert sum(u['len'] for u in off) == sum(u['len'] for u in without)


def test_forecast_lines_up_with_the_plan_and_missed_work_slides_it():
    """Doing the whole plan finishes on the plan's days; missing some makes each subject a bit late, not all at the very end."""
    plan = [{'k': M.add_days('2026-12-07', i), 'q': dict({'short': 3600} if i < 3 else {}, long=2 * 3600)} for i in range(30)]
    subs = [{'key': 'short', 'left': 3 * 3600, 'due': ''}, {'key': 'long', 'left': 60 * 3600, 'due': ''}]
    f = ml.Forecast()
    f.samples = [1.0]
    r = f.run(plan, subs, runs=50)
    assert r['subjects']['short']['p50'] == '2026-12-09' and r['subjects']['long']['p50'] == M.add_days('2026-12-07', 29)
    f.samples = [0.8]
    r = f.run(plan, subs, runs=50)
    assert '2026-12-09' < r['subjects']['short']['p50'] <= '2026-12-11'
    assert M.add_days('2026-12-07', 29) < r['subjects']['long']['p50'] <= M.add_days('2026-12-07', 40)


# ---------------- fixes: what the models count, and what they never touch ----------------
def test_pace_spread_is_measured_around_the_weighted_average():
    s = M.ensure(seed_store())
    v = M.course_videos(s, s['courses'][1])[0]                         # a C video you watched on the website…
    c = M.chapters(s, v)[0]
    v['done'][c['key']], v['wt'] = True, {c['key']: M.chapter_len(v, c)}
    s['blk'] = [[i * 10 ** 7, i * 10 ** 7 + 600_000, 400] for i in range(1, 6)]        # …where a sitting takes 1.5× its video
    s['py']['sessions'] = [{'id': 'a', 'status': 'done', 's': 'c:PLnesoC', 'video': 1200, 'elapsed': 3000}]   # and here it took 2.5×
    m = ml.PaceModel().fit(s)
    y1, y2 = __import__('math').log(2.5), __import__('math').log(1.5)                  # weights 1 (this app) and 0.5 (website)
    assert abs(m.sd['c:PLnesoC'] - (1 * 0.5) ** 0.5 / 1.5 * abs(y1 - y2)) < 1e-9


def test_study_after_midnight_counts_for_the_day_before_like_in_the_plan():
    s = M.ensure(seed_store())
    s['settings']['sleep'] = {'on': True, 'wake': [570] * 7, 'bed': [150] * 7}         # up until 2:30 AM
    late = dt.datetime(2026, 12, 5, 1, 0, tzinfo=IST).timestamp()                       # Saturday 1:00 AM = Friday night
    early = dt.datetime(2026, 12, 5, 10, 0, tzinfo=IST).timestamp()
    by = ml.minutes_by_day(s, [(late, late + 50 * 60), (early, early + 30 * 60)])
    assert dict(by['2026-12-04']) == {1: 50.0} and dict(by['2026-12-05']) == {10: 30.0}


def test_best_times_answer_for_planned_sessions_only_once_there_are_enough():
    s = M.ensure(history(seed_store(), days=40, habits={'hours': [19, 20], 'skip': 0.1, 'pause': 1.5}))
    s['py']['plans'] = {M.add_days('2026-12-01', i): {'plan': 3000, 'sessions': [{'id': f'p{i}', 'a': 1140, 'b': 1190, 'len': 3000}]} for i in range(3)}
    m = ml.TimeModel().fit(s, '2026-12-07')                             # 3 planned sessions, all missed
    assert m.ready and m.planned_seen == 3
    f = ml._feats(ml.np.full(24, 2), ml.np.arange(24, dtype=float), ml.np.zeros(24), ml.np.zeros(24))
    assert ml.np.allclose(m.grid[2], m.clf.predict_proba(f)[:, 1])     # "do you study at this hour", not "does a plan happen"
    as_plans = m.clf.predict_proba(ml._feats(ml.np.full(24, 2), ml.np.arange(24, dtype=float), ml.np.full(24, 50.0), ml.np.ones(24)))[:, 1]
    assert m.weights(2)[19] > as_plans[19]                              # three early misses don't drag your evenings down


def test_the_hard_chapter_model_never_changes_your_data(monkeypatch):
    s, vids = _rated_store()
    before = __import__('json').dumps(s, sort_keys=True)
    m = ml.DifficultyModel().fit(s)
    assert __import__('json').dumps(s, sort_keys=True) == before
    calls = []
    monkeypatch.setattr(M, 'rule_difficulty', lambda *a, **k: calls.append(1) or {})
    try:
        ml.DifficultyModel().fit(s)
    except KeyError:
        pass
    assert len(calls) <= 2 * len(M.owners(s))                          # the rules once per course (not once per rating)
    monkeypatch.undo()
    import sklearn.feature_extraction.text as T
    monkeypatch.setattr(T.TfidfVectorizer, 'fit', lambda *a, **k: (_ for _ in ()).throw(AssertionError('refitted')))
    v = vids[12]
    assert m.similar_rated(v['id'] + ':' + M.chapters(s, v)[0]['key']) is not None     # explained without refitting
