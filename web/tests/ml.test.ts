// The 🤖 models learn what the Streamlit app's learn: fixtures/ml.json holds what chapterbox/ml.py works out in many
// situations (fixtures/ml_fixture.py makes it). numpy's arithmetic and random numbers match to the last digit, so the
// forecast draws the very same futures; the rest matches to many decimals (scikit-learn's solvers, ported step by step),
// except best times, which the website solves exactly where scikit-learn stops a little early.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as C from '../lib/coach';
import { Brain, DifficultyModel, Forecast, forecastFor, minutesByDay, PaceModel, pyRound, TimeModel, type FDay } from '../lib/ml';
import { ensure, findPart, findVideo, type Store } from '../lib/model';
import { Generator, kfold, npAverage, npMean, npMedian, npPercentile, npSum } from '../lib/np';
import FX from './fixtures/ml.json';

const fx = FX as any;

function storeOf(patch: any): Store {
  const s: any = structuredClone(fx.seed);
  const p = structuredClone(patch);
  for (const [k, v] of Object.entries(p)) if (k !== 'videos') s[k] = v;
  if (p.videos) {
    for (const [i, v] of Object.entries(p.videos.changed)) s.videos[+i] = v;
    s.videos.push(...p.videos.added);
  }
  return ensure(s);
}
const fingerprint = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);
/** Close to many decimals: what's left over is the last digit of a logarithm (the browser's and C's differ there). */
const near = (a: number, b: number, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
function expectNear(a: any, b: any, tol = 1e-9, path = '') {
  if (typeof b === 'number') {
    expect(typeof a, path).toBe('number');
    expect(near(a, b, tol), `${path}: ${a} vs ${b}`).toBe(true);
  } else if (Array.isArray(b)) {
    expect(a?.length, path).toBe(b.length);
    b.forEach((x, i) => expectNear(a[i], x, tol, `${path}[${i}]`));
  } else if (b && typeof b === 'object') {
    expect(Object.keys(a || {}).sort(), path).toEqual(Object.keys(b).sort());
    for (const k of Object.keys(b)) expectNear(a[k], b[k], tol, `${path}.${k}`);
  } else expect(a, path).toEqual(b);
}

describe('numpy, to the last digit', () => {
  it('sums, means, weighted averages, medians and percentiles', () => {
    for (const x of fx.np.arrays) {
      expect(npSum(x.a)).toBe(x.sum);
      expect(npMean(x.a)).toBe(x.mean);
      expect(npAverage(x.a, x.w)).toBe(x.avg);
      expect(npMedian(x.a)).toBe(x.median);
      expect([20, 50, 80].map((p) => npPercentile(x.ints, p))).toEqual(x.pct);
    }
  });
  it('the same random numbers as np.random.default_rng', () => {
    const g = new Generator(1);
    for (const op of fx.np.rng) {
      if (op[0] === 'random') expect(Array.from(g.randoms(op[1]))).toEqual(op[2]);
      else expect(Array.from(g.choice(op[2], op[1]))).toEqual(op[3]);
    }
    for (const [seed, want] of fx.np.seeds) expect(Array.from(new Generator(seed).randoms(4))).toEqual(want);
  });
  it("the same folds as scikit-learn's shuffled KFold", () => {
    for (const [n, want] of fx.np.kfold) expect(kfold(n, Math.min(5, n), 0)).toEqual(want);
  });
  it("Python's round()", () => {
    expect([pyRound(2.675, 2), pyRound(0.125, 2), pyRound(0.375, 2), pyRound(0.25, 1), pyRound(1.005, 2), pyRound(-1.5, 0), pyRound(3.14159, 2)])
      .toEqual([2.67, 0.12, 0.38, 0.2, 1.0, -2, 3.14]);
  });
});

describe('⏱ real pace learns what the Streamlit app learns', () => {
  for (const [name, x] of Object.entries<any>(fx.pace)) {
    it(name, () => {
      const s = storeOf(x.store);
      const dm = new DifficultyModel().fit(s);
      const m = new PaceModel().fit(s, (v, c) => dm.score(v, c));
      expect(m.ready).toBe(x.ready);
      expect([...m.selfKeys].sort()).toEqual(x.self_keys);
      expectNear(m.beta, x.beta, 1e-9, 'beta');
      if (x.global_mu === null) expect(m.globalMu).toBeNull();
      else expectNear(m.globalMu, x.global_mu, 1e-9, 'global_mu');
      expectNear(m.globalN, x.global_n, 1e-12, 'global_n');
      expectNear(m.globalBy, x.global_by, 1e-9, 'global_by');
      expectNear(m.mu, x.mu, 1e-9, 'mu');
      expectNear(m.sd, x.sd, 1e-9, 'sd');
      expectNear(m.n, x.n, 1e-12, 'n');
      expect(m.sitePause).toBe(x.site_pause);
      for (const [k, p, d, want] of x.pace) expectNear(m.pace(k, p, d), want, 1e-9, `pace ${k} ${p} ${d}`);
      expect(m.report(s, C.cfgOf(s))).toEqual(x.report);
    });
  }
});

describe('🕐 best times', () => {
  it('counts study minutes per hour on your own clock, the small hours for the day before', () => {
    for (const x of fx.minutes_by_day) {
      const busy = minutesByDay(storeOf(x.store), x.spans, x.since);
      const got = Object.fromEntries([...busy].map(([k, v]) => [k, Object.fromEntries([...v].map(([h, m]) => [String(h), m]))]));
      expect(got).toEqual(x.busy);
    }
  });
  for (const [name, x] of Object.entries<any>(fx.times)) {
    it(`learns when you really study: ${name}`, () => {
      const m = new TimeModel().fit(storeOf(x.store), x.today);
      expect([m.ready, m.daysSeen, m.plannedSeen]).toEqual([x.ready, x.days_seen, x.planned_seen]);
      if (!x.ready) return expect(m.grid).toBeNull();
      // the exact optimum, like scikit-learn run to the end …
      for (let d = 0; d < 7; d++) for (let h = 0; h < 24; h++) expect(Math.abs(m.grid![d][h] - x.grid_exact[d][h]), `${d} ${h}`).toBeLessThan(2e-6);
      // … which is within a thousandth of where scikit-learn stops
      for (let d = 0; d < 7; d++) for (let h = 0; h < 24; h++) expect(Math.abs(m.grid![d][h] - x.grid[d][h]), `${d} ${h}`).toBeLessThan(2e-3);
      const bw = m.bestWindows();
      for (const k of Object.keys(x.best)) {
        expect((bw as any)[k][0]).toBe(x.best[k][0]);
        expect(Math.abs((bw as any)[k][1] - x.best[k][1])).toBeLessThan(2e-3);
      }
    });
  }
});

describe('📈 the finish forecast draws the same futures', () => {
  for (const [name, x] of Object.entries<any>(fx.forecast_fit)) {
    it(`learns how much of a day's plan you do: ${name}`, () => {
      const f = new Forecast().fit(storeOf(x.store), x.today, () => x.target);
      expect(f.samples).toEqual(x.samples);
      expect(Object.fromEntries([...f.byDow].map(([d, v]) => [String(d), v]))).toEqual(x.by_dow);
      expect([f.source, f.mean]).toEqual([x.source, x.mean]);
    });
  }
  const summary = (r: ReturnType<Forecast['run']>, head: boolean) => ({
    adherence: r.adherence, source: r.source, n: r.n,
    subjects: Object.fromEntries(Object.entries(r.subjects).map(([k, v]) => [k, {
      p_on_time: v.p_on_time, p20: v.p20, p50: v.p50, p80: v.p80, days: fingerprint(v.days), ...(head ? { head: v.days.slice(0, 12) } : {}),
    }])),
  });
  for (const [name, x] of Object.entries<any>(fx.forecast_run)) {
    it(`futures: ${name}`, () => {
      const f = new Forecast();
      f.samples = x.samples;
      f.byDow = new Map(Object.entries<number[]>(x.by_dow).map(([d, v]) => [+d, v]));
      expect(summary(f.run(x.plan as FDay[], x.subs, x.runs, x.seed), true)).toEqual(x.out);
    });
  }
  for (const [name, x] of Object.entries<any>(fx.forecast_for)) {
    it(`chances on the coach's plan: ${name}`, () => {
      const s = storeOf(x.store), when = new Date(x.when);
      const t = C.todayPlan(s, when);
      const f = C.future(s, t);
      expect(summary(forecastFor(s, t, f), false)).toEqual(x.out);
    });
  }
});

describe('🔴 hard chapters', () => {
  for (const [name, x] of Object.entries<any>(fx.difficulty)) {
    it(name, () => {
      const s = storeOf(x.store);
      const before = JSON.stringify(s);
      const m = new DifficultyModel().fit(s);
      expect(JSON.stringify(s)).toBe(before); // it never changes your data
      expect([m.ready, m.nLabels]).toEqual([x.ready, x.n_labels]);
      expect(m.labeled).toEqual(x.labeled);
      expectNear(m.pred, x.pred, 1e-9, 'pred');
      if (x.cv === null) expect(m.cv).toBeNull();
      else expectNear(m.cv, x.cv, 1e-9, 'cv');
      for (const [k, want] of x.similar) {
        const got = m.similarRated(k);
        expectNear(got.map(([, v]) => v), want.map((w: any) => w[1]), 1e-9, k);
        // chapters that look exactly as similar may come in another order (numpy's sort doesn't keep the order of ties,
        // and which one it puts first depends on the computer; here the earlier chapter comes first)
        const all = new Map(m.similarRated(k, 1000));
        got.forEach(([kk, v], i) => {
          if (kk !== want[i][0]) expectNear(all.get(want[i][0]), v, 1e-12, `${k}: ${want[i][0]} ties with ${kk}`);
        });
      }
    });
  }
});

describe('🧭 the coach plans with what was learned, like the Streamlit app', () => {
  /** The Streamlit app's brain, as it learned it (best times are solved a little differently here: see above). */
  function theirs(b: any): Brain {
    const pm = new PaceModel();
    Object.assign(pm, { ready: b.pace.ready, beta: b.pace.beta, mu: b.pace.mu, globalBy: b.pace.global_by, selfKeys: new Set(b.pace.self_keys) });
    const tm = new TimeModel();
    Object.assign(tm, { ready: b.grid !== null, grid: b.grid });
    const dm = new DifficultyModel();
    dm.pred = b.diff;
    const brain = Object.create(Brain.prototype) as Brain;
    return Object.assign(brain, { paceModel: pm, timeModel: tm, diffModel: dm });
  }
  type VI = Map<string, number>;
  const rawRow = (vi: VI, x: C.Raw) => [
    x.a, x.b, x.s ? x.s.key : null, !!x.rev, !!x.prac, !!x.self, x.len, x.units.map((u) => [vi.get(u.v.id), u.c.key, u.from, u.vlen, u.len, u.cut, u.est]),
  ];
  const packedRow = (vi: VI, x: C.Session) => [
    x.a, x.b, x.s, x.rev, x.prac, x.self ?? false, x.len, x.units.map((u) => [vi.get(u.vid) ?? u.vid, u.key, u.from, u.to, u.vlen, u.len, u.cut, u.est]),
  ];
  for (const [name, x] of Object.entries<any>(fx.brains)) {
    it(name, () => {
      const s = storeOf(x.store), when = new Date(x.when);
      const vi: VI = new Map(s.videos.map((v, i) => [v.id, i]));
      const brain = theirs(x.brain);
      const t = C.todayPlan(s, when, brain);
      expect({ lv: t.lv, sessions: t.sessions.map((y) => packedRow(vi, y)), early: t.early.map((y) => packedRow(vi, y)) }).toEqual(x.today);
      const f = C.future(s, t, brain);
      const days = f.days.map((d) => [d.k, d.off, d.target, d.free, d.room, d.alloc, d.sessions.map((y) => rawRow(vi, y))]);
      expect({ days: days.slice(0, 3), n: days.length, hash: fingerprint(days), subs: f.subs.map((y) => [y.key, y.finish, y.total, y.vtotal, y.studyDays, y.rem, y.L]) })
        .toEqual(x.future);
      expect(C.status(s, t, f).map((y) => [y.key, y.left, y.vleft, y.finish, y.done, y.due, y.late, y.tight])).toEqual(x.status);
      const r = forecastFor(s, t, f);
      expect(Object.fromEntries(Object.entries(r.subjects).map(([k, v]) => [k, [v.p_on_time, v.p50]])))
        .toEqual(Object.fromEntries(Object.entries<any>(x.forecast.subjects).map(([k, v]) => [k, [v.p_on_time, v.p50]])));
    });
  }

  it('our own brain moves the day to when you really study, and off again when you switch it off', () => {
    const x = fx.brains.best_times;
    const s = storeOf(x.store), when = new Date(x.when);
    const [k] = [C.todayPlan(structuredClone(s), when).date];
    const brain = new Brain(s, k);
    const t = C.todayPlan(s, when, brain, true);
    expect(Math.min(...t.sessions.map((y) => y.a))).toBeGreaterThanOrEqual(15 * 60);
    s.settings.coach.ml = { times: false };
    const t2 = C.todayPlan(s, when, brain, true);
    expect(Math.min(...t2.sessions.map((y) => y.a))).toBeLessThan(12 * 60);
  });

  it('our own brain learns your pace and the hard chapters too', () => {
    const lp = fx.brains.learned_pace;
    const s = storeOf(lp.store);
    const b = new Brain(s, '2026-12-07');
    expect(b.usePace(C.cfgOf(s))).toBe(true);
    expectNear(b.pace('c:PLstats', 1.5), new PaceModel().fit(s).pace('c:PLstats', 1.5), 1e-12);
    const hf = fx.brains.hard_first;
    const s2 = storeOf(hf.store);
    const b2 = new Brain(s2, '2026-12-07');
    expectNear(b2.diffModel.pred, hf.brain.diff, 1e-9, 'diff');
    const v = findVideo(s2, Object.keys(hf.brain.diff)[0].split(':')[0])!;
    const p = findPart(s2, v, Object.keys(hf.brain.diff)[0].split(':')[1])!;
    expect(b2.difficulty(s2, v, p)).toBe(b2.diffModel.pred[`${v.id}:${p.key}`]);
  });
});
