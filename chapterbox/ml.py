"""🤖 What ChapterBox learns from your own study history.

Four small models, each trained on your data only (nothing leaves the app):

1. Real pace          – how long an hour of video really takes you in each subject (pausing, rewinding, notes).
                         Bayesian shrinkage: with little data it stays near your setting, with more it follows you.
2. Best times         – when you really study: a logistic regression over hour of day and weekday, trained on
                         your study sittings and on which planned sessions you actually did.
3. Finish forecast    – Monte Carlo: hundreds of possible futures built from your real day-to-day adherence,
                         giving each deadline a probability ("80% chance by 31 Dec").
4. Hard chapters      – TF-IDF on chapter titles + a ridge regression that learns your corrections to the title
                         rules from your 😀😐😵 ratings (and ❓ marks / rewatching as weaker hints).
"""
from __future__ import annotations

import datetime as dt
import math
from collections import defaultdict

import numpy as np

from . import model as M


def _hash(*parts) -> str:
    import hashlib
    import json
    return hashlib.sha1(json.dumps(parts, sort_keys=True, default=str).encode()).hexdigest()[:16]


def signature(store: dict) -> str:
    """Changes whenever anything the models learn from changes (to retrain only then)."""
    done = sum(len(v.get('done') or {}) for v in store['videos'])
    rates = [(v['id'], sorted((v.get('rate') or {}).items()), sorted((v.get('diffSet') or {}).items())) for v in store['videos'] if v.get('rate') or v.get('diffSet')]
    wt = round(sum(sum((v.get('wt') or {}).values()) for v in store['videos']))
    py = store.get('py') or {}
    return _hash(len(store['videos']), done, rates, wt, len(store.get('blk') or []), len(py.get('sessions') or []),
                 sorted((py.get('plans') or {}).keys())[-3:], len(store['stats']), (store['settings'].get('coach') or {}).get('subjects'), py.get('tz'),
                 (store['settings'].get('cal') or {}).get('from'), (store['settings'].get('cal') or {}).get('to'), store['settings'].get('sleep'))


# =====================================================================================================
# 1. Real pace
# =====================================================================================================
class PaceModel:
    K = 4.0      # how many sessions your setting counts as: below that, the setting wins; above it, your data does

    def __init__(self):
        self.ready, self.mu, self.sd, self.n, self.beta, self.global_mu, self.global_n = False, {}, {}, {}, 0.0, None, 0.0
        self.site_pause = None
        self.self_keys, self.global_by = set(), {}

    def fit(self, store: dict, diff=None) -> 'PaceModel':
        # 📖 your own material is learned apart: there "video" is your time estimate, so the question is how good your
        # estimates are (you may well be faster than them), not how long a video takes to study
        self.self_keys = {M.owner_key(o) for o in M.materials(store)}
        obs = []   # (subject, log pace, difficulty, weight, source)
        for s in (store.get('py') or {}).get('sessions') or []:
            if s.get('status') != 'done' or not s.get('s') or s.get('prac') or s.get('rev'):     # (self study without a topic has no 'video')
                continue
            video, el = s.get('video') or 0, s.get('elapsed') or 0
            if video >= 120 and 0.4 <= el / video <= 6:
                lo = 0.5 if s['s'] in self.self_keys else 0.8
                obs.append((s['s'], math.log(min(4.0, max(lo, el / video))), s.get('d') or 2.5, 1.0, 'app'))
        # the website's history: how much longer a sitting takes than the video it played (pauses) …
        q = [((b[1] - b[0]) / 1000) / b[2] for b in store.get('blk') or [] if isinstance(b, list) and len(b) >= 3 and b[2] >= 300 and b[1] > b[0]]
        pause = float(np.clip(np.median(q), 1.0, 3.0)) if len(q) >= 5 else None
        self.site_pause = pause
        # … times how much of each chapter you replayed (rewinding, rewatching)
        if pause:
            for v in store['videos']:
                o = M.owner_of(store, v)
                for c in M.chapters(store, v):
                    w, length = (v.get('wt') or {}).get(c['key']), M.chapter_len(v, c)
                    if w and length and length >= 120 and (v.get('done') or {}).get(c['key']):
                        d = diff(v, c) if diff else 2.5
                        obs.append((M.owner_key(o), math.log(min(4.0, max(0.8, pause * min(3.0, max(0.8, w / length))))), d, 0.5, 'site'))
        self.n = defaultdict(float)
        if not obs:
            return self
        ys = np.array([o[1] for o in obs])
        ws = np.array([o[3] for o in obs])
        ds = np.array([o[2] for o in obs]) - 2.5
        subj = [o[0] for o in obs]
        means = defaultdict(lambda: [0.0, 0.0])
        for y, w, s in zip(ys, ws, subj):
            means[s][0] += w * y
            means[s][1] += w
        resid = np.array([y - means[s][0] / means[s][1] for y, s in zip(ys, subj)])
        if ws.sum() >= 12 and np.average(ds ** 2, weights=ws) > 0.1:   # harder chapters take longer: learn by how much
            self.beta = float(np.clip(np.average(resid * ds, weights=ws) / np.average(ds ** 2, weights=ws), -0.05, 0.25))
        adj = ys - self.beta * ds
        self.global_n = float(ws.sum())
        self.global_mu = float(np.average(adj, weights=ws))
        for kind in ('video', 'self'):
            idx = [i for i, x in enumerate(subj) if (x in self.self_keys) == (kind == 'self')]
            if idx:
                self.global_by[kind] = float(np.average(adj[idx], weights=ws[idx]))
        for s in set(subj):
            idx = [i for i, x in enumerate(subj) if x == s]
            w = ws[idx]
            self.n[s] = float(w.sum())
            self.mu[s] = (float((w * adj[idx]).sum()), float(w.sum()))
            m = np.average(adj[idx], weights=w)
            self.sd[s] = float(np.sqrt(np.average((adj[idx] - m) ** 2, weights=w))) if len(idx) > 1 else 0.25
        self.ready = self.global_n >= 3
        return self

    def low(self, key: str) -> float:
        return 0.5 if key in self.self_keys else 1.0       # faster than your own estimate: yes; faster than the video: no

    def pace(self, key: str, prior: float, d: float = 2.5) -> float:
        if not self.ready:
            return prior
        g = self.global_by.get('self' if key in self.self_keys else 'video')
        anchor = 0.5 * math.log(prior) + 0.5 * g if g is not None else math.log(prior)   # what we'd guess for a subject with no data yet
        s, w = self.mu.get(key, (0.0, 0.0))
        mu = (s + self.K * anchor) / (w + self.K)
        return float(np.clip(math.exp(mu + self.beta * (d - 2.5)), self.low(key), 3.5))

    def report(self, store: dict, cfg: dict, sub_of) -> list[dict]:
        out = []
        for o in M.owners(store):
            key = M.owner_key(o)
            prior = sub_of(store, cfg, o)['pace']
            learned = self.pace(key, prior)
            n = self.n.get(key, 0)
            sd = self.sd.get(key, 0.3) / math.sqrt(n + self.K)
            lo = self.low(key)
            out.append({'key': key, 'title': o['title'], 'setting': prior, 'learned': round(learned, 2), 'evidence': round(n, 1), 'self': key in self.self_keys,
                        'low': round(float(np.clip(learned * math.exp(-1.28 * sd), lo, 3.5)), 2), 'high': round(float(np.clip(learned * math.exp(1.28 * sd), lo, 3.5)), 2)})
        return out


# =====================================================================================================
# 2. Best times to study
# =====================================================================================================
def _feats(dow: np.ndarray, hour: np.ndarray, length: np.ndarray, planned: np.ndarray) -> np.ndarray:
    h = hour / 24.0 * 2 * np.pi
    wk = ((dow == 0) | (dow == 6)).astype(float)
    cols = [np.sin(h), np.cos(h), np.sin(2 * h), np.cos(2 * h), wk * np.sin(h), wk * np.cos(h), wk * np.sin(2 * h), wk * np.cos(2 * h),
            length / 60.0, planned]
    cols += [(dow == d).astype(float) for d in range(7)]
    return np.column_stack(cols)


def minutes_by_day(store: dict, spans, since: dt.datetime | None = None) -> dict:
    """Minutes studied in each hour, per study day: {day: {hour: minutes}}. Like the plan, study in the small hours
    before your bedtime (or before your study hours end) belongs to the day before."""
    zone = M.tz(store)
    busy = defaultdict(lambda: defaultdict(float))
    for a, b in spans:
        t = dt.datetime.fromtimestamp(a, zone)
        end = dt.datetime.fromtimestamp(b, zone)
        if since is not None and end < since:
            continue
        while t < end:
            nxt = min(end, (t + dt.timedelta(hours=1)).replace(minute=0, second=0, microsecond=0))
            busy[M.study_clock(store, t)[0]][t.hour] += (nxt - t).total_seconds() / 60
            t = nxt
    return busy


class TimeModel:
    PLANNED_MIN = 10     # planned sessions needed before the grid answers "will a planned session here happen?"

    def __init__(self):
        self.ready, self.grid, self.days_seen, self.planned_seen, self.clf = False, None, 0, 0, None

    def fit(self, store: dict, today: str) -> 'TimeModel':
        zone = M.tz(store)
        cal = (store['settings'].get('cal') or {})
        frm, to = cal.get('from', 360), cal.get('to', 1320)
        hours = [h for h in range(24) if (frm // 60) <= h < max(frm // 60 + 1, math.ceil(to / 60))] if to > frm else [h for h in range(24) if h >= frm // 60 or h < math.ceil(to / 60)]
        wins = [M.awake_window(store, d) for d in range(7)]
        if all(wins):                                   # with a sleep schedule: every hour you're awake on some day
            hours = sorted({h % 24 for a, b in wins for h in range(a // 60, math.ceil(b / 60))})
        spans = [(b[0] / 1000, b[1] / 1000) for b in store.get('blk') or [] if isinstance(b, list) and len(b) >= 3 and b[2] >= 120 and b[1] > b[0]]
        for s in (store.get('py') or {}).get('sessions') or []:
            if s.get('start') and s.get('end') and s['end'] > s['start']:
                spans.append((s['start'], s['end']))
        cutoff = dt.datetime.combine(M.parse_day(today), dt.time(), tzinfo=zone) - dt.timedelta(days=120)
        busy = minutes_by_day(store, spans, cutoff)
        X, y, w = [], [], []
        for k, hrs in busy.items():
            if k >= today:
                continue
            age = M.day_diff(k, today)
            d = M.dow(k)
            for h in hours:
                X.append((d, h, 0.0, 0.0)); y.append(1 if hrs.get(h, 0) >= 10 else 0); w.append(0.5 ** (age / 30))
        self.days_seen = len([k for k in busy if k < today])
        # planned sessions: did they really happen?
        plans = (store.get('py') or {}).get('plans') or {}
        done_ids = {s.get('id') for s in (store.get('py') or {}).get('sessions') or [] if s.get('status') == 'done'}
        n_planned = 0
        for k, p in plans.items():
            if k >= today:
                continue
            age = M.day_diff(k, today)
            for s in p.get('sessions') or []:
                if s.get('rev') or s.get('prac'):
                    continue
                X.append((M.dow(k), (s['a'] // 60) % 24, s['len'] / 60.0, 1.0)); y.append(1 if s.get('id') in done_ids else 0); w.append(2 * 0.5 ** (age / 30))
                n_planned += 1
        self.planned_seen = n_planned
        if (self.days_seen < 5 and n_planned < 10) or len(set(y)) < 2:
            return self
        from sklearn.linear_model import LogisticRegression
        A = np.array(X, dtype=float)
        F = _feats(A[:, 0], A[:, 1], A[:, 2], A[:, 3])
        self.clf = LogisticRegression(C=0.5, max_iter=500).fit(F, np.array(y), sample_weight=np.array(w))
        # with enough planned sessions: the chance a 50-minute planned session at that hour really happens; before that, the
        # chance you study at that hour at all (a couple of early misses can't drag every hour down)
        planned = n_planned >= self.PLANNED_MIN
        grid = np.zeros((7, 24))
        for d in range(7):
            hh = np.arange(24, dtype=float)
            grid[d] = self.clf.predict_proba(_feats(np.full(24, d), hh, np.full(24, 50.0 if planned else 0.0), np.full(24, 1.0 if planned else 0.0)))[:, 1]
        self.grid = grid
        self.ready = True
        return self

    def weights(self, d: int) -> list[float] | None:
        return [float(x) for x in self.grid[d]] if self.ready else None

    def best_windows(self) -> dict:
        """The best 2-hour window on weekdays and on weekends, in words."""
        if not self.ready:
            return {}
        out = {}
        for name, ds in (('weekdays', [1, 2, 3, 4, 5]), ('weekends', [0, 6])):
            avg = self.grid[ds].mean(axis=0)
            h = int(np.argmax([avg[i] + avg[(i + 1) % 24] for i in range(24)]))
            out[name] = (h, float((avg[h] + avg[(h + 1) % 24]) / 2))
        return out


# =====================================================================================================
# 3. Finish forecast
# =====================================================================================================
class Forecast:
    PRIOR = [0.0, 0.5, 0.75, 0.9, 1.0, 1.0, 1.0, 1.1]   # before there's any history: most days happen, some don't

    def __init__(self):
        self.samples, self.by_dow, self.source = [], defaultdict(list), 'prior'

    def fit(self, store: dict, today: str, target_of) -> 'Forecast':
        plans = (store.get('py') or {}).get('plans') or {}
        off = store['settings'].get('offDays') or {}
        for i in range(1, 61):
            k = M.add_days(today, -i)
            if off.get(k):
                continue
            p = plans.get(k)
            planned = (p or {}).get('plan') or 0
            src = 'plans'
            if not planned:
                planned = target_of(k)
                src = 'targets'
                if not planned or not store['stats'] or k < min(store['stats']):
                    continue
            r = min(1.5, M.studied(store['stats'].get(k)) / planned)
            self.samples.append(r)
            self.by_dow[M.dow(k)].append(r)
            self.source = src if self.source == 'prior' else self.source
        if len(self.samples) < 5:
            self.samples, self.by_dow, self.source = list(self.PRIOR), defaultdict(list), 'prior'
        return self

    @property
    def mean(self) -> float:
        return float(np.mean(self.samples))

    def run(self, plan_days: list[dict], subs: list[dict], runs: int = 400, seed: int = 1) -> dict:
        """plan_days: [{'k', 'q': {subject: planned lecture seconds}, 'extra': practice seconds, 'off', 'room'}] from today on;
        subs: [{'key', 'left', 'due'}].

        When you do less than planned, the coach re-plans and the whole plan slides back by the work you missed (and
        forward when you do more). So in each possible future, a subject is done once the study you really did adds up
        to all the work planned up to that subject's last planned day. Each day you study the day's usual time × one of
        your real days ("how much of the plan did I do"), picked mostly from the same weekday; missed work is caught up in
        the time a day has left over (its room), the way the coach re-plans it."""
        live = [x for x in subs if x['left'] > 0]
        keys = [x['key'] for x in live]
        if not keys or not plan_days:
            return {'subjects': {}, 'adherence': self.mean, 'source': self.source, 'n': len(self.samples)}
        rng = np.random.default_rng(seed)
        S, D0 = len(keys), len(plan_days)
        Q = np.array([[d['q'].get(k, 0.0) for k in keys] for d in plan_days], dtype=float)   # D0 × S planned seconds
        left = np.array([x['left'] for x in live], dtype=float)
        extra = np.array([float(d.get('extra') or 0) for d in plan_days])                    # practice: takes time, isn't lecture progress
        Pc = np.minimum(np.cumsum(Q, axis=0), left[None, :])                                 # planned so far (never more than what's left)
        T = Pc.sum(axis=1) + np.cumsum(extra)                                                  # all work planned up to the end of each day
        tot = Q.sum(axis=1) + extra
        off = np.array([bool(d.get('off')) for d in plan_days])
        dows0 = [M.dow(d['k']) for d in plan_days]
        first = [i for i in range(1, min(D0, 29)) if not off[i] and tot[i] > 0] or [i for i in range(D0) if tot[i] > 0]
        anyday = float(np.median(tot[first])) if first else 0.0
        usual = {}
        for d in range(7):
            v = [tot[i] for i in first if dows0[i] == d]
            usual[d] = float(np.median(v)) if v else (0.0 if any(dows0[i] == d for i in range(1, min(D0, 29))) else anyday)
        # when each subject is done, in "total work done" (planned work beyond the plan goes on at each subject's planned pace)
        rest = left - Pc[-1]
        rate = np.where(Pc[-1] > 0, Pc[-1] / D0, max(anyday, 1.0) / max(1, int((rest > 1).sum())))
        theta = np.empty(S)
        for j in range(S):
            idx = np.nonzero(Pc[:, j] >= left[j] - max(60.0, 0.01 * left[j]))[0]
            if len(idx):
                theta[j] = T[idx[0]]
            else:
                e = math.ceil(rest[j] / rate[j])
                theta[j] = T[-1] + float(np.minimum(np.clip(rest, 0, None), rate * e).sum())
        D = D0 + 730
        dows = [M.dow(M.add_days(plan_days[0]['k'], i)) for i in range(D)]
        room = np.array([0.0 if (i and off[i]) else max(tot[i], float(d['room']) if d.get('room') is not None else (tot[i] if i == 0 else max(tot[i], usual[dows[i]])))
                         for i, d in enumerate(plan_days)])
        end = max(T[-1], float(theta.max()))
        pooled = np.array(self.samples)
        G = np.zeros(runs)
        Gh = np.full((runs, D), np.inf)
        for i in range(D):
            mine = self.by_dow.get(dows[i]) or []
            pick = np.where(rng.random(runs) < 0.7, rng.choice(mine, runs), rng.choice(pooled, runs)) if len(mine) >= 3 else rng.choice(pooled, runs)
            planned, free, by_now = (tot[i], room[i], T[i]) if i < D0 else (0.0, usual[dows[i]], end)
            behind = np.clip(by_now - planned - G, 0, None)                                  # planned before today and not done yet
            willing = pick * free                                                            # how much of today's time you really use
            work = planned + behind + np.clip(pick - 1, 0, None) * planned                   # today's plan, catching up, and working ahead on a big day
            G = G + np.minimum(willing, np.minimum(work, end - G))
            Gh[:, i] = G
            if (G >= end - 1).all():
                break
        out = {}
        for j, k in enumerate(keys):
            hit = Gh >= theta[j] - 1
            days = np.where(hit.any(axis=1), hit.argmax(axis=1), D)
            q = lambda p: M.add_days(plan_days[0]['k'], int(np.percentile(days, p))) if np.percentile(days, p) < D else None
            due = live[j].get('due')
            p_on = None
            if due:
                lim = M.day_diff(plan_days[0]['k'], due)
                p_on = float(np.mean(days <= lim)) if lim >= 0 else 0.0
            out[k] = {'p_on_time': p_on, 'p20': q(20), 'p50': q(50), 'p80': q(80), 'days': [int(x) if x < D else None for x in days]}
        return {'subjects': out, 'adherence': self.mean, 'source': self.source, 'n': len(self.samples)}


# =====================================================================================================
# 4. Hard chapter predictor
# =====================================================================================================
class DifficultyModel:
    SHRINK = 8.0

    def __init__(self):
        self.ready, self.pred, self.rules, self.n_labels, self.cv, self.text, self.labeled = False, {}, {}, 0, None, {}, []
        self._sim = None     # (vectorizer, rated chapters' vectors, their keys): to explain a prediction without refitting

    def fit(self, store: dict) -> 'DifficultyModel':
        rows = []
        for o in M.owners(store):
            rules = M.rule_difficulty(store, o)
            bare = M.rule_difficulty(store, o, use_ratings=False)     # the title rules alone: the model learns your corrections to them
            vids = M.owner_videos(store, o)
            n_all = sum(len(M.chapters(store, v)) for v in vids)
            lens = sorted(M.chapter_len(v, c) or 0 for v in vids for c in M.chapters(store, v))
            med = lens[len(lens) // 2] if lens else 0
            pos = 0
            for v in vids:
                for c in M.chapters(store, v):
                    key = v['id'] + ':' + c['key']
                    title = c['title'] if not M.PLAIN_PART.match(c['title']) else ''
                    txt = f"{o['title']} | {v['title']} | {title}"
                    length = M.chapter_len(v, c) or 0
                    num = [pos / max(1, n_all - 1), math.log2(length / med) if (length and med) else 0.0]
                    self.text[key] = txt
                    rule = bare[key]
                    rows.append({'key': key, 'txt': txt, 'num': num, 'rule': rule, 'own': rules[key], 'label': self._label(store, v, c), 'weak': self._weak(store, v, c)})
                    pos += 1
            self.rules.update({r['key']: r['own'] for r in rows[-n_all:]})
        self.pred = {r['key']: r['own'] for r in rows}
        strong = [r for r in rows if r['label'] is not None]
        weak = [r for r in rows if r['label'] is None and r['weak'] is not None]
        self.n_labels = len(strong)
        self.labeled = [(r['key'], r['label']) for r in strong]
        if self.n_labels < 4:
            return self
        from scipy.sparse import csr_matrix, hstack
        from sklearn.feature_extraction.text import TfidfVectorizer
        from sklearn.linear_model import Ridge
        train = strong + weak
        vec = TfidfVectorizer(analyzer='char_wb', ngram_range=(3, 5), sublinear_tf=True, min_df=1)
        vec.fit([r['txt'] for r in rows])
        self._sim = (vec, vec.transform([r['txt'] for r in strong]), [r['key'] for r in strong])

        def X(rs):
            return hstack([vec.transform([r['txt'] for r in rs]), csr_matrix(np.array([r['num'] for r in rs]))]).tocsr()
        y = np.array([r['label'] if r['label'] is not None else r['weak'] for r in train]) - np.array([r['rule'] for r in train])
        w = np.array([1.0 if r['label'] is not None else 0.3 for r in train])
        model = Ridge(alpha=1.0).fit(X(train), y, sample_weight=w)
        shrink = self.n_labels / (self.n_labels + self.SHRINK)
        corr = model.predict(X(rows))
        for r, c in zip(rows, corr):
            if r['label'] is not None:
                self.pred[r['key']] = r['own']            # your own rating always wins
            else:
                self.pred[r['key']] = float(np.clip(r['rule'] + shrink * c, 1, 5))
        self.ready = True
        if self.n_labels >= 12:                            # honest check: does it beat the title rules on chapters it didn't see?
            from sklearn.model_selection import KFold
            errs_rule, errs_model = [], []
            idx = np.arange(len(strong))
            for tr, te in KFold(n_splits=min(5, len(strong)), shuffle=True, random_state=0).split(idx):
                tr_rows = [strong[i] for i in tr] + weak
                yy = np.array([r['label'] if r['label'] is not None else r['weak'] for r in tr_rows]) - np.array([r['rule'] for r in tr_rows])
                ww = np.array([1.0 if r['label'] is not None else 0.3 for r in tr_rows])
                m = Ridge(alpha=1.0).fit(X(tr_rows), yy, sample_weight=ww)
                sh = len(tr) / (len(tr) + self.SHRINK)
                te_rows = [strong[i] for i in te]
                for r, c in zip(te_rows, m.predict(X(te_rows))):
                    p = float(np.clip(r['rule'] + sh * c, 1, 5))
                    errs_rule.append(abs(r['rule'] - r['label']))
                    errs_model.append(abs(p - r['label']))
            self.cv = {'rule_mae': float(np.mean(errs_rule)), 'model_mae': float(np.mean(errs_model)), 'n': len(strong)}
        return self

    @staticmethod
    def _label(store, v, c):
        s = (v.get('diffSet') or {}).get(c['key'])
        if s:
            return float(s)
        r = (v.get('rate') or {}).get(c['key'])
        return [0, 1.5, 3.0, 4.5][int(r)] if r in (1, 2, 3) else None

    @staticmethod
    def _weak(store, v, c):
        """❓ confusion marks and lots of rewatching are hints that a chapter was hard."""
        if not (v.get('done') or {}).get(c['key']):
            return None
        end = c['end'] if c['end'] is not None else math.inf
        doubts = sum(1 for d in v.get('doubts') or [] if c['start'] <= (d.get('t') or -1) < end)
        w, length = (v.get('wt') or {}).get(c['key']), M.chapter_len(v, c)
        rw = (w / length) if (w and length) else None
        if not doubts and rw is None:
            return None
        return float(np.clip(2.4 + 0.8 * min(2, doubts) + (0.6 if rw and rw > 1.6 else 0) - (0.4 if rw and rw < 0.9 else 0), 1, 5))

    def score(self, v: dict, c: dict) -> float:
        return self.pred.get(v['id'] + ':' + c['key'], 2.5)

    def similar_rated(self, key: str, n: int = 3) -> list[tuple[str, float]]:
        """The chapters you rated that look most like this one (why the model thinks what it thinks)."""
        if not self.labeled or key not in self.text:
            return []
        if self._sim is None:            # fewer than 4 ratings: no model yet, so fit a small vectorizer just for this
            from sklearn.feature_extraction.text import TfidfVectorizer
            keys = [k for k, _ in self.labeled]
            vec = TfidfVectorizer(analyzer='char_wb', ngram_range=(3, 5), sublinear_tf=True).fit([self.text[k] for k in keys] + [self.text[key]])
            self._sim = (vec, vec.transform([self.text[k] for k in keys]), keys)
        vec, A, keys = self._sim
        b = vec.transform([self.text[key]])
        sims = (A @ b.T).toarray().ravel()
        order = np.argsort(-sims)[:n]
        return [(keys[i], float(sims[i])) for i in order if sims[i] > 0.15]


# =====================================================================================================
# All four together, as the coach sees them
# =====================================================================================================
class Brain:
    def __init__(self, store: dict, today: str, sub_of=None, cfg=None):
        self.diff_model = DifficultyModel().fit(store)
        self.pace_model = PaceModel().fit(store, diff=lambda v, c: self.diff_model.score(v, c))
        self.time_model = TimeModel().fit(store, today)
        self.forecast = Forecast()
        self.today = today

    @staticmethod
    def _opt(cfg, name):
        return ((cfg or {}).get('ml') or {}).get(name, True) is not False

    def use_pace(self, cfg) -> bool:
        return self._opt(cfg, 'pace') and self.pace_model.ready

    def use_times(self, cfg) -> bool:
        return self._opt(cfg, 'times') and self.time_model.ready

    def pace(self, key: str, prior: float, d: float = 2.5) -> float:
        return self.pace_model.pace(key, prior, d)

    def time_weights(self, d: int):
        return self.time_model.weights(d)

    def difficulty(self, store: dict, v: dict, c: dict) -> float:
        return self.diff_model.score(v, c)
