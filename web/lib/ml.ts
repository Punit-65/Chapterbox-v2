// 🤖 What ChapterBox learns from your own study history: the four small models of chapterbox/ml.py, trained on your data
// only (in your browser; nothing leaves it).
//
// 1. Real pace      how long an hour of video really takes you in each subject (pausing, rewinding, notes). With little
//                   data it stays near your setting, with more it follows you.
// 2. Best times     when you really study: a logistic regression over hour of day and weekday, trained on your study
//                   sittings and on which planned sessions you actually did.
// 3. Finish forecast hundreds of possible futures built from your real day-to-day habits, giving each deadline a chance.
// 4. Hard chapters  TF-IDF on chapter titles and a ridge regression that learns your corrections to the title rules from
//                   your 😀😐😵 ratings (❓ marks and rewatching as weaker hints).
//
// The same numbers as the Streamlit app: numpy's arithmetic and random numbers (lib/np.ts), scikit-learn's TF-IDF and
// its ridge solver step by step. One difference on purpose: best times are solved exactly, where scikit-learn stops a
// little early, so its chances can differ in the third decimal (tests/ml.test.ts checks how close).
import { cfgOf, coachOn, subOf, targetMin, type Brain as PlannerBrain, type Cfg } from './coach/schedule';
import { sessionDone, status, type Sim, type Today } from './coach/planner';
import { clip, Generator, kfold, npAverage, npMean, npMedian, npPercentile, npSum } from './np';
import {
  addDays, awakeWindow, dayDiff, dayKey, dow, isSelf, ownerKey, ownerOf, owners, ownerVideos, partLen, parts, PLAIN_PART,
  ruleDifficulty, studied, studyClock, studyClockAt, tzOf, type Owner, type Part, type Store, type Video,
} from './model';

/** Changes whenever anything the models learn from changes (they are trained again only then). */
export function mlSignature(s: Store): string {
  const videos = s.videos || [];
  let done = 0, wt = 0;
  const rates: unknown[] = [];
  const sorted = (o: Record<string, unknown> | undefined) => Object.entries(o || {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const v of videos) {
    done += Object.keys(v.done || {}).length;
    // (the models read the watch time of finished chapters only: playing one that isn't done never trains them again)
    for (const [k, x] of Object.entries<number>(v.wt || {})) if (v.done?.[k]) wt += +x || 0;
    if (Object.keys(v.rate || {}).length || Object.keys(v.diffSet || {}).length) rates.push([v.id, sorted(v.rate), sorted(v.diffSet)]);
  }
  const py = s.py || {}, cal = s.settings?.cal || {};
  return JSON.stringify([
    videos.length, done, rates, Math.round(wt), (s.blk || []).length, (py.sessions || []).length, Object.keys(py.plans || {}).sort().slice(-3),
    Object.keys(s.stats || {}).length, s.settings?.coach?.subjects ?? null, py.tz ?? null, cal.from ?? null, cal.to ?? null, s.settings?.sleep ?? null,
    // the website also learns again when chapters change (a lecture split into parts, chapters grabbed)
    videos.map((v) => (v.chapters || []).length), s.courses.length,
  ]);
}

const selfKeysOf = (s: Store) => new Set(s.courses.filter(isSelf).map(ownerKey));

// =====================================================================================================
// 1. Real pace
// =====================================================================================================
export type PaceRow = { key: string; title: string; setting: number; learned: number; evidence: number; self: boolean; low: number; high: number };

export class PaceModel {
  static K = 4.0; // how many sessions your setting counts as: below that, the setting wins; above it, your data does
  ready = false;
  mu: Record<string, [number, number]> = {};
  sd: Record<string, number> = {};
  n: Record<string, number> = {};
  beta = 0;
  globalMu: number | null = null;
  globalN = 0;
  sitePause: number | null = null;
  selfKeys = new Set<string>();
  globalBy: Record<string, number> = {};

  fit(s: Store, diff?: (v: Video, c: Part) => number): this {
    // 📖 your own material is learned apart: there "video" is your time estimate, so the question is how good your
    // estimates are (you may well be faster than them), not how long a video takes to study
    this.selfKeys = selfKeysOf(s);
    type Obs = [string, number, number, number];
    const obs: Obs[] = []; // (subject, log pace, difficulty, weight)
    for (const x of s.py?.sessions || []) {
      if (x.status !== 'done' || !x.s || x.prac || x.rev) continue;
      const video = x.video || 0, el = x.elapsed || 0;
      if (video >= 120 && el / video >= 0.4 && el / video <= 6) {
        const lo = this.selfKeys.has(x.s) ? 0.5 : 0.8;
        obs.push([x.s, Math.log(Math.min(4.0, Math.max(lo, el / video))), x.d || 2.5, 1.0]);
      }
    }
    // the website's history: how much longer a sitting takes than the video it played (pauses) …
    const q = (s.blk || []).filter((b: any) => Array.isArray(b) && b.length >= 3 && b[2] >= 300 && b[1] > b[0]).map((b: any) => (b[1] - b[0]) / 1000 / b[2]);
    const pause = q.length >= 5 ? clip(npMedian(q), 1.0, 3.0) : null;
    this.sitePause = pause;
    // … times how much of each chapter you replayed (rewinding, rewatching)
    if (pause)
      for (const v of s.videos) {
        const o = ownerOf(s, v);
        for (const c of parts(s, v)) {
          const w = v.wt?.[c.key], length = partLen(v, c);
          if (w && length && length >= 120 && v.done?.[c.key]) {
            const d = diff ? diff(v, c) : 2.5;
            obs.push([ownerKey(o), Math.log(Math.min(4.0, Math.max(0.8, pause * Math.min(3.0, Math.max(0.8, w / length))))), d, 0.5]);
          }
        }
      }
    this.n = {};
    if (!obs.length) return this;
    const ys = obs.map((o) => o[1]), ws = obs.map((o) => o[3]), ds = obs.map((o) => o[2] - 2.5), subj = obs.map((o) => o[0]);
    const means = new Map<string, [number, number]>();
    obs.forEach((o, i) => {
      const m = means.get(o[0]) ?? [0, 0];
      m[0] += ws[i] * ys[i];
      m[1] += ws[i];
      means.set(o[0], m);
    });
    const resid = ys.map((y, i) => {
      const m = means.get(subj[i])!;
      return y - m[0] / m[1];
    });
    const d2 = ds.map((d) => d * d);
    if (npSum(ws) >= 12 && npAverage(d2, ws) > 0.1) {
      // harder chapters take longer: learn by how much
      this.beta = clip(npAverage(resid.map((r, i) => r * ds[i]), ws) / npAverage(d2, ws), -0.05, 0.25);
    }
    const adj = ys.map((y, i) => y - this.beta * ds[i]);
    this.globalN = npSum(ws);
    this.globalMu = npAverage(adj, ws);
    for (const kind of ['video', 'self']) {
      const idx = subj.map((x, i) => [x, i] as const).filter(([x]) => this.selfKeys.has(x) === (kind === 'self')).map(([, i]) => i);
      if (idx.length) this.globalBy[kind] = npAverage(idx.map((i) => adj[i]), idx.map((i) => ws[i]));
    }
    for (const key of new Set(subj)) {
      const idx = subj.map((x, i) => [x, i] as const).filter(([x]) => x === key).map(([, i]) => i);
      const w = idx.map((i) => ws[i]), a = idx.map((i) => adj[i]);
      this.n[key] = npSum(w);
      this.mu[key] = [npSum(w.map((x, j) => x * a[j])), npSum(w)];
      const m = npAverage(a, w);
      this.sd[key] = idx.length > 1 ? Math.sqrt(npAverage(a.map((x) => (x - m) * (x - m)), w)) : 0.25;
    }
    this.ready = this.globalN >= 3;
    return this;
  }

  /** Faster than your own estimate: yes; faster than the video: no. */
  low(key: string): number {
    return this.selfKeys.has(key) ? 0.5 : 1.0;
  }

  pace(key: string, prior: number, d = 2.5): number {
    if (!this.ready) return prior;
    const g = this.globalBy[this.selfKeys.has(key) ? 'self' : 'video'];
    const anchor = g !== undefined ? 0.5 * Math.log(prior) + 0.5 * g : Math.log(prior); // what we'd guess for a subject with no data yet
    const [sm, w] = this.mu[key] ?? [0.0, 0.0];
    const mu = (sm + PaceModel.K * anchor) / (w + PaceModel.K);
    return clip(Math.exp(mu + this.beta * (d - 2.5)), this.low(key), 3.5);
  }

  report(s: Store, cfg: Cfg): PaceRow[] {
    return owners(s).map((o) => {
      const key = ownerKey(o);
      const prior = subOf(s, cfg, o).pace;
      const learned = this.pace(key, prior);
      const n = this.n[key] ?? 0;
      const sd = (this.sd[key] ?? 0.3) / Math.sqrt(n + PaceModel.K);
      const lo = this.low(key);
      return {
        key, title: o.title, setting: prior, learned: pyRound(learned, 2), evidence: pyRound(n, 1), self: this.selfKeys.has(key),
        low: pyRound(clip(learned * Math.exp(-1.28 * sd), lo, 3.5), 2), high: pyRound(clip(learned * Math.exp(1.28 * sd), lo, 3.5), 2),
      };
    });
  }
}

/** Python's round(x, nd): to nd decimals of the exact binary value, an exact half to the even digit. */
export function pyRound(x: number, nd: number): number {
  if (!Number.isFinite(x)) return x;
  const exact = Math.abs(x).toFixed(Math.min(100, nd + 60));
  const cut = exact.indexOf('.') + 1 + nd;
  const tail = exact.slice(cut);
  if (/^50*$/.test(tail)) {
    // exactly halfway: keep the even one
    const lo = Number(exact.slice(0, cut).replace(/\.$/, ''));
    const last = Number(exact[cut - 1] === '.' ? exact[cut - 2] : exact[cut - 1]);
    const r = last % 2 === 0 ? lo : lo + 10 ** -nd;
    return Math.sign(x) * Number(r.toFixed(nd));
  }
  return Math.sign(x) * Number(Math.abs(x).toFixed(nd)) || 0;
}

// =====================================================================================================
// 2. Best times to study
// =====================================================================================================
/** The features of a moment: hour of the day (as waves, different on weekends), the session's length, whether it was
 *  planned, and the weekday. */
function feats(d: number, hour: number, length: number, planned: number): number[] {
  const h = (hour / 24.0) * 2 * Math.PI;
  const wk = d === 0 || d === 6 ? 1 : 0;
  const out = [Math.sin(h), Math.cos(h), Math.sin(2 * h), Math.cos(2 * h), wk * Math.sin(h), wk * Math.cos(h), wk * Math.sin(2 * h), wk * Math.cos(2 * h), length / 60.0, planned];
  for (let x = 0; x < 7; x++) out.push(d === x ? 1 : 0);
  return out;
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
/** A moment (seconds since 1970) as the time on your own clock, in microseconds: Python's datetime.fromtimestamp(t, zone). */
function wallMicros(tz: string, t: number): number {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    fmtCache.set(tz, f);
  }
  const sec = Math.floor(t), f6 = (t - sec) * 1e6;
  let us = Math.round(f6);
  if (f6 - Math.floor(f6) === 0.5 && us % 2) us -= 1; // halves to even, like Python
  const p = Object.fromEntries(f.formatToParts(new Date(sec * 1000)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) * 1000 + us;
}
const HOUR_US = 3.6e9, DAY_US = 8.64e10;
const dayOfWall = (w: number) => {
  const d = new Date(Math.floor(w / DAY_US) * 864e5);
  return dayKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
};

/** Minutes studied in each hour, per study day: {day: {hour: minutes}}. Like the plan, study in the small hours before
 *  your bedtime (or before your study hours end) belongs to the day before. */
export function minutesByDay(s: Store, spans: [number, number][], since: string | null = null): Map<string, Map<number, number>> {
  const tz = tzOf(s);
  const busy = new Map<string, Map<number, number>>();
  const sinceUs = since ? Date.parse(since + 'T00:00:00Z') * 1000 : null;
  for (const [a, b] of spans) {
    let t = wallMicros(tz, a);
    const end = wallMicros(tz, b);
    if (sinceUs !== null && end < sinceUs) continue;
    while (t < end) {
      const nxt = Math.min(end, Math.floor(t / HOUR_US) * HOUR_US + HOUR_US);
      const k = studyClockAt(s, dayOfWall(t), Math.floor((t - Math.floor(t / DAY_US) * DAY_US) / 6e7))[0];
      const hour = Math.floor(t / HOUR_US) % 24;
      let day = busy.get(k);
      if (!day) busy.set(k, (day = new Map()));
      day.set(hour, (day.get(hour) ?? 0) + (nxt - t) / 1e6 / 60);
      t = nxt;
    }
  }
  return busy;
}

const expit = (z: number) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));
const log1pexp = (z: number) => (z > 0 ? z + Math.log1p(Math.exp(-z)) : Math.log1p(Math.exp(z)));

/** L2-regularised logistic regression with an intercept (scikit-learn's LogisticRegression(C)): the weights that
 *  minimise C × Σ wᵢ · loss + ½‖β‖², found exactly with Newton's method. */
export function logistic(F: number[][], y: number[], w: number[], C: number): { coef: number[]; b: number } {
  const n = F.length, p = F[0].length, m = p + 1;
  let th = new Float64Array(m); // β, then the intercept
  const zOf = (t: Float64Array, i: number) => {
    let z = t[p];
    for (let j = 0; j < p; j++) z += F[i][j] * t[j];
    return z;
  };
  const objective = (t: Float64Array) => {
    let L = 0, R = 0;
    for (let i = 0; i < n; i++) {
      const z = zOf(t, i);
      L += w[i] * (y[i] ? log1pexp(-z) : log1pexp(z));
    }
    for (let j = 0; j < p; j++) R += t[j] * t[j];
    return C * L + 0.5 * R;
  };
  let f = objective(th);
  for (let it = 0; it < 100; it++) {
    const g = new Float64Array(m), H = new Float64Array(m * m);
    for (let i = 0; i < n; i++) {
      const pr = expit(zOf(th, i));
      const r = C * w[i] * (pr - y[i]), q = C * w[i] * pr * (1 - pr);
      const x = F[i];
      for (let a = 0; a < m; a++) {
        const xa = a < p ? x[a] : 1;
        if (!xa) continue;
        g[a] += r * xa;
        for (let c = 0; c <= a; c++) {
          const xc = c < p ? x[c] : 1;
          if (xc) H[a * m + c] += q * xa * xc;
        }
      }
    }
    for (let j = 0; j < p; j++) {
      g[j] += th[j];
      H[j * m + j] += 1;
    }
    const dir = cholSolve(H, g, m);
    let step = 1, next = th, fn = f;
    let gd = 0;
    for (let a = 0; a < m; a++) gd += g[a] * dir[a];
    for (; step > 1e-12; step /= 2) {
      next = th.map((x, a) => x - step * dir[a]);
      fn = objective(next);
      if (fn <= f - 1e-4 * step * gd) break;
    }
    let moved = 0;
    for (let a = 0; a < m; a++) moved = Math.max(moved, Math.abs(next[a] - th[a]));
    th = next;
    f = fn;
    if (moved < 1e-12 || step <= 1e-12) break;
  }
  return { coef: Array.from(th.slice(0, p)), b: th[p] };
}

/** Solves H x = g for a symmetric positive definite H (only its lower half is read). */
function cholSolve(H: Float64Array, g: Float64Array, m: number): Float64Array {
  const L = new Float64Array(m * m);
  for (let i = 0; i < m; i++)
    for (let j = 0; j <= i; j++) {
      let sum = H[i * m + j];
      for (let k = 0; k < j; k++) sum -= L[i * m + k] * L[j * m + k];
      L[i * m + j] = i === j ? Math.sqrt(Math.max(sum, 1e-300)) : sum / L[j * m + j];
    }
  const z = new Float64Array(m), x = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    let sum = g[i];
    for (let k = 0; k < i; k++) sum -= L[i * m + k] * z[k];
    z[i] = sum / L[i * m + i];
  }
  for (let i = m - 1; i >= 0; i--) {
    let sum = z[i];
    for (let k = i + 1; k < m; k++) sum -= L[k * m + i] * x[k];
    x[i] = sum / L[i * m + i];
  }
  return x;
}

export class TimeModel {
  static PLANNED_MIN = 10; // planned sessions needed before the grid answers "will a planned session here happen?"
  ready = false;
  grid: number[][] | null = null;
  daysSeen = 0;
  plannedSeen = 0;

  fit(s: Store, today: string): this {
    const cal = s.settings?.cal || {};
    const frm: number = cal.from ?? 360, to: number = cal.to ?? 1320;
    const fh = Math.floor(frm / 60), th = Math.ceil(to / 60);
    let hours = Array.from({ length: 24 }, (_, h) => h).filter((h) => (to > frm ? fh <= h && h < Math.max(fh + 1, th) : h >= fh || h < th));
    const wins = [0, 1, 2, 3, 4, 5, 6].map((d) => awakeWindow(s, d));
    if (wins.every(Boolean)) {
      // with a sleep schedule: every hour you're awake on some day
      const set = new Set<number>();
      for (const [a, b] of wins as [number, number][]) for (let h = Math.floor(a / 60); h < Math.ceil(b / 60); h++) set.add(((h % 24) + 24) % 24);
      hours = [...set].sort((a, b) => a - b);
    }
    const spans: [number, number][] = (s.blk || [])
      .filter((b: any) => Array.isArray(b) && b.length >= 3 && b[2] >= 120 && b[1] > b[0])
      .map((b: any) => [b[0] / 1000, b[1] / 1000]);
    for (const x of s.py?.sessions || []) if (x.start && x.end && x.end > x.start) spans.push([x.start, x.end]);
    const busy = minutesByDay(s, spans, addDays(today, -120));
    const X: [number, number, number, number][] = [], y: number[] = [], w: number[] = [];
    for (const [k, hrs] of busy) {
      if (k >= today) continue;
      const age = dayDiff(k, today), d = dow(k);
      for (const h of hours) {
        X.push([d, h, 0.0, 0.0]);
        y.push((hrs.get(h) ?? 0) >= 10 ? 1 : 0);
        w.push(0.5 ** (age / 30));
      }
    }
    this.daysSeen = [...busy.keys()].filter((k) => k < today).length;
    // planned sessions: did they really happen?
    const plans: Record<string, any> = s.py?.plans || {};
    const doneIds = new Set((s.py?.sessions || []).filter((x: any) => x.status === 'done').map((x: any) => x.id));
    let nPlanned = 0;
    for (const [k, p] of Object.entries(plans)) {
      if (k >= today) continue;
      const age = dayDiff(k, today);
      for (const x of p?.sessions || []) {
        if (x.rev || x.prac) continue;
        X.push([dow(k), ((Math.floor(x.a / 60) % 24) + 24) % 24, x.len / 60.0, 1.0]);
        y.push(doneIds.has(x.id) ? 1 : 0);
        w.push(2 * 0.5 ** (age / 30));
        nPlanned += 1;
      }
    }
    this.plannedSeen = nPlanned;
    if ((this.daysSeen < 5 && nPlanned < 10) || new Set(y).size < 2) return this;
    const fit = logistic(X.map((r) => feats(...r)), y, w, 0.5);
    // with enough planned sessions: the chance a 50-minute planned session at that hour really happens; before that,
    // the chance you study at that hour at all (a couple of early misses can't drag every hour down)
    const planned = nPlanned >= TimeModel.PLANNED_MIN;
    this.grid = [0, 1, 2, 3, 4, 5, 6].map((d) =>
      Array.from({ length: 24 }, (_, h) => {
        const f = feats(d, h, planned ? 50.0 : 0.0, planned ? 1.0 : 0.0);
        let z = fit.b;
        for (let j = 0; j < f.length; j++) z += f[j] * fit.coef[j];
        return expit(z);
      }),
    );
    this.ready = true;
    return this;
  }

  weights(d: number): number[] | null {
    return this.ready && this.grid ? [...this.grid[d]] : null;
  }

  /** The best 2-hour window on weekdays and on weekends: [hour it starts, its chance]. */
  bestWindows(): { weekdays?: [number, number]; weekends?: [number, number] } {
    if (!this.ready || !this.grid) return {};
    const out: { weekdays?: [number, number]; weekends?: [number, number] } = {};
    for (const [name, ds] of [['weekdays', [1, 2, 3, 4, 5]], ['weekends', [0, 6]]] as const) {
      const avg = Array.from({ length: 24 }, (_, h) => {
        let sum = 0;
        for (const d of ds) sum += this.grid![d][h];
        return sum / ds.length;
      });
      let h = 0;
      for (let i = 1; i < 24; i++) if (avg[i] + avg[(i + 1) % 24] > avg[h] + avg[(h + 1) % 24]) h = i;
      out[name] = [h, (avg[h] + avg[(h + 1) % 24]) / 2];
    }
    return out;
  }
}

// =====================================================================================================
// 3. Finish forecast
// =====================================================================================================
export type FDay = { k: string; q: Record<string, number>; extra?: number; off?: boolean; room?: number | null };
export type FSub = { key: string; left: number; due: string };
export type FResult = {
  subjects: Record<string, { p_on_time: number | null; p20: string | null; p50: string | null; p80: string | null; days: (number | null)[] }>;
  adherence: number; source: string; n: number;
};

export class Forecast {
  static PRIOR = [0.0, 0.5, 0.75, 0.9, 1.0, 1.0, 1.0, 1.1]; // before there's any history: most days happen, some don't
  samples: number[] = [];
  byDow = new Map<number, number[]>();
  source = 'prior';

  fit(s: Store, today: string, targetOf: (k: string) => number): this {
    const plans: Record<string, any> = s.py?.plans || {};
    const off = s.settings?.offDays || {};
    const keys = Object.keys(s.stats || {});
    const first = keys.length ? keys.reduce((a, b) => (b < a ? b : a)) : null;
    for (let i = 1; i < 61; i++) {
      const k = addDays(today, -i);
      if (off[k]) continue;
      let planned = plans[k]?.plan || 0;
      let src = 'plans';
      if (!planned) {
        planned = targetOf(k);
        src = 'targets';
        if (!planned || !keys.length || k < first!) continue;
      }
      const r = Math.min(1.5, studied(s.stats[k]) / planned);
      this.samples.push(r);
      const d = dow(k);
      this.byDow.set(d, [...(this.byDow.get(d) ?? []), r]);
      if (this.source === 'prior') this.source = src;
    }
    if (this.samples.length < 5) {
      this.samples = [...Forecast.PRIOR];
      this.byDow = new Map();
      this.source = 'prior';
    }
    return this;
  }

  get mean(): number {
    return npMean(this.samples);
  }

  /** planDays: from today on, each day's planned lecture seconds per subject (q), practice seconds (extra), whether it
   *  is off and the time it has (room); subs: what's left of each subject and its deadline.
   *
   *  When you do less than planned, the coach re-plans and the whole plan slides back by the work you missed (and
   *  forward when you do more). So in each possible future, a subject is done once the study you really did adds up to
   *  all the work planned up to that subject's last planned day. Each day you study the day's usual time × one of your
   *  real days ("how much of the plan did I do"), picked mostly from the same weekday; missed work is caught up in the
   *  time a day has left over (its room), the way the coach re-plans it. */
  run(planDays: FDay[], subs: FSub[], runs = 400, seed = 1): FResult {
    const live = subs.filter((x) => x.left > 0);
    const keys = live.map((x) => x.key);
    if (!keys.length || !planDays.length) return { subjects: {}, adherence: this.mean, source: this.source, n: this.samples.length };
    const rng = new Generator(seed);
    const S = keys.length, D0 = planDays.length;
    const Q = planDays.map((d) => keys.map((k) => +(d.q[k] ?? 0.0))); // D0 × S planned seconds
    const left = live.map((x) => +x.left);
    const extra = planDays.map((d) => +(d.extra || 0)); // practice: takes time, isn't lecture progress
    const Pc: number[][] = []; // planned so far (never more than what's left)
    const cum = new Array<number>(S).fill(0);
    for (let i = 0; i < D0; i++) {
      for (let j = 0; j < S; j++) cum[j] += Q[i][j];
      Pc.push(cum.map((c, j) => Math.min(c, left[j])));
    }
    let ce = 0;
    const T = Pc.map((row, i) => npSum(row) + (ce += extra[i])); // all work planned up to the end of each day
    const tot = Q.map((row, i) => npSum(row) + extra[i]);
    const off = planDays.map((d) => !!d.off);
    const dows0 = planDays.map((d) => dow(d.k));
    const near = Math.min(D0, 29);
    let first: number[] = [];
    for (let i = 1; i < near; i++) if (!off[i] && tot[i] > 0) first.push(i);
    if (!first.length) first = tot.map((x, i) => [x, i]).filter(([x]) => x > 0).map(([, i]) => i);
    const anyday = first.length ? npMedian(first.map((i) => tot[i])) : 0.0;
    const usual: number[] = [];
    for (let d = 0; d < 7; d++) {
      const v = first.filter((i) => dows0[i] === d).map((i) => tot[i]);
      let seen = false;
      for (let i = 1; i < near; i++) if (dows0[i] === d) seen = true;
      usual[d] = v.length ? npMedian(v) : seen ? 0.0 : anyday;
    }
    // when each subject is done, in "total work done" (planned work beyond the plan goes on at each subject's planned pace)
    const last = Pc[D0 - 1];
    const rest = left.map((l, j) => l - last[j]);
    const busyN = Math.max(1, rest.filter((r) => r > 1).length);
    const rate = last.map((p) => (p > 0 ? p / D0 : Math.max(anyday, 1.0) / busyN));
    const theta: number[] = [];
    for (let j = 0; j < S; j++) {
      const need = left[j] - Math.max(60.0, 0.01 * left[j]);
      const i0 = Pc.findIndex((row) => row[j] >= need);
      if (i0 >= 0) theta.push(T[i0]);
      else {
        const e = Math.ceil(rest[j] / rate[j]);
        theta.push(T[D0 - 1] + npSum(rest.map((r, k) => Math.min(Math.max(r, 0), rate[k] * e))));
      }
    }
    const D = D0 + 730;
    const dows = Array.from({ length: D }, (_, i) => dow(addDays(planDays[0].k, i)));
    const room = planDays.map((d, i) =>
      i && off[i] ? 0.0 : Math.max(tot[i], d.room !== undefined && d.room !== null ? +d.room : i === 0 ? tot[i] : Math.max(tot[i], usual[dows[i]])),
    );
    const end = Math.max(T[D0 - 1], Math.max(...theta));
    const pooled = this.samples;
    const G = new Float64Array(runs);
    const Gh: Float64Array[] = []; // each day: where every future stands at its end
    for (let i = 0; i < D; i++) {
      const mine = this.byDow.get(dows[i]) ?? [];
      let pick: Float64Array;
      if (mine.length >= 3) {
        const u = rng.randoms(runs), a = rng.choice(mine, runs), b = rng.choice(pooled, runs);
        pick = u.map((x, r) => (x < 0.7 ? a[r] : b[r]));
      } else pick = rng.choice(pooled, runs);
      const [planned, free, byNow] = i < D0 ? [tot[i], room[i], T[i]] : [0.0, usual[dows[i]], end];
      const bp = byNow - planned;
      let all = true;
      for (let r = 0; r < runs; r++) {
        const behind = Math.max(bp - G[r], 0); // planned before today and not done yet
        const willing = pick[r] * free; // how much of today's time you really use
        const work = planned + behind + Math.max(pick[r] - 1, 0) * planned; // today's plan, catching up, and working ahead on a big day
        G[r] = G[r] + Math.min(willing, Math.min(work, end - G[r]));
        if (!(G[r] >= end - 1)) all = false;
      }
      Gh.push(Float64Array.from(G));
      if (all) break;
    }
    const out: FResult['subjects'] = {};
    keys.forEach((k, j) => {
      const days = new Float64Array(runs);
      for (let r = 0; r < runs; r++) {
        let hit = -1;
        for (let i = 0; i < Gh.length; i++)
          if (Gh[i][r] >= theta[j] - 1) {
            hit = i;
            break;
          }
        // the days after the last one simulated count as "reached" (nothing is left by then), the way numpy's inf does
        days[r] = hit >= 0 ? hit : Gh.length < D ? Gh.length : D;
      }
      const q = (p: number) => {
        const x = npPercentile(days, p);
        return x < D ? addDays(planDays[0].k, Math.trunc(x)) : null;
      };
      const due = live[j].due;
      let pOn: number | null = null;
      if (due) {
        const lim = dayDiff(planDays[0].k, due);
        if (lim >= 0) {
          let c = 0;
          for (const x of days) if (x <= lim) c++;
          pOn = c / runs;
        } else pOn = 0.0;
      }
      out[k] = { p_on_time: pOn, p20: q(20), p50: q(50), p80: q(80), days: Array.from(days, (x) => (x < D ? x : null)) };
    });
    return { subjects: out, adherence: this.mean, source: this.source, n: this.samples.length };
  }
}

/** Chances to finish each subject on time, from your real habits, on today's plan and the days after it (the
 *  Streamlit app's state.forecast). */
export function forecastFor(s: Store, t: Today, f: Sim): FResult {
  const cfg = cfgOf(s);
  const on = coachOn(s);
  const fc = new Forecast().fit(s, t.date, (k) => (on ? targetMin(s, cfg, k) * 60 : (s.settings?.goal || 60) * 60));
  const days: FDay[] = [{ k: t.date, q: {} }, ...f.days.map((d) => ({ k: d.k, q: {}, off: !!d.off, room: d.room }))];
  const add = (day: FDay, key: string | null, x: { rev?: boolean; prac?: boolean; len: number }) => {
    if (x.rev || !key) return;
    if (x.prac) day.extra = (day.extra ?? 0) + x.len;
    else day.q[key] = (day.q[key] ?? 0) + x.len;
  };
  for (const x of t.sessions) if (!sessionDone(s, x, t)) add(days[0], x.s, x);
  f.days.forEach((d, i) => {
    for (const x of d.sessions) add(days[i + 1], x.s ? x.s.key : null, x);
  });
  return fc.run(days, status(s, t, f).filter((x) => !x.done).map((x) => ({ key: x.key, left: x.left, due: x.due })));
}

// =====================================================================================================
// 4. Hard chapter predictor
// =====================================================================================================
// TF-IDF of a chapter's text over letter groups (scikit-learn's TfidfVectorizer(analyzer='char_wb', ngram_range=(3, 5),
// sublinear_tf=True)): rows are sparse vectors, [column, value] pairs
type Row = [number, number][];
const cpLess = (a: string, b: string) => {
  // Python compares text by code points (JavaScript by UTF-16 units)
  const x = Array.from(a), y = Array.from(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++)
    if (x[i] !== y[i]) return x[i].codePointAt(0)! - y[i].codePointAt(0)!;
  return x.length - y.length;
};
function ngrams(doc: string): string[] {
  const out: string[] = [];
  for (const word of doc.toLowerCase().split(/\s+/)) {
    if (!word) continue;
    const w = Array.from(' ' + word + ' ');
    for (let n = 3; n <= 5; n++) {
      let off = 0;
      out.push(w.slice(off, off + n).join(''));
      while (off + n < w.length) {
        off += 1;
        out.push(w.slice(off, off + n).join(''));
      }
      if (off === 0) break; // a short word counts once
    }
  }
  return out;
}
class Tfidf {
  index = new Map<string, number>();
  idf: number[] = [];
  fit(docs: string[]): this {
    const counts = docs.map(countOf);
    const vocab = [...new Set(counts.flatMap((c) => [...c.keys()]))].sort(cpLess);
    vocab.forEach((g, i) => this.index.set(g, i));
    const df = new Array<number>(vocab.length).fill(0);
    for (const c of counts) for (const g of c.keys()) df[this.index.get(g)!] += 1;
    const n = docs.length + 1;
    this.idf = df.map((x) => Math.log(n / (x + 1)) + 1);
    return this;
  }
  transform(docs: string[]): Row[] {
    return docs.map((d) => {
      const row: Row = [];
      for (const [g, c] of countOf(d)) {
        const j = this.index.get(g);
        if (j !== undefined) row.push([j, (1 + Math.log(c)) * this.idf[j]]);
      }
      row.sort((a, b) => a[0] - b[0]);
      let nrm = 0;
      for (const [, x] of row) nrm += x * x;
      nrm = Math.sqrt(nrm);
      return nrm ? row.map(([j, x]) => [j, x / nrm] as [number, number]) : row;
    });
  }
}
function countOf(doc: string): Map<string, number> {
  const c = new Map<string, number>();
  for (const g of ngrams(doc)) c.set(g, (c.get(g) ?? 0) + 1);
  return c;
}

/** scipy's conjugate gradient (cg(A, b, rtol)), step for step. */
function cg(mv: (x: Float64Array) => Float64Array, b: Float64Array, rtol: number, maxiter: number): Float64Array {
  const dot = (a: Float64Array, c: Float64Array) => {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i] * c[i];
    return s;
  };
  const bn = Math.sqrt(dot(b, b));
  const x = new Float64Array(b.length);
  if (bn === 0) return x;
  const atol = rtol * bn;
  const r = Float64Array.from(b);
  let p = new Float64Array(b.length), rhoPrev = 0;
  for (let it = 0; it < maxiter; it++) {
    if (Math.sqrt(dot(r, r)) < atol) break;
    const rho = dot(r, r);
    if (it > 0) {
      const beta = rho / rhoPrev;
      for (let i = 0; i < p.length; i++) p[i] = p[i] * beta + r[i];
    } else p = Float64Array.from(r);
    const q = mv(p);
    const alpha = rho / dot(p, q);
    for (let i = 0; i < x.length; i++) {
      x[i] += alpha * p[i];
      r[i] -= alpha * q[i];
    }
    rhoPrev = rho;
  }
  return x;
}

/** scikit-learn's Ridge(alpha).fit(X, y, sample_weight) on sparse rows, with an intercept: its 'sparse_cg' solver (the
 *  data centred on the fly, the kernel form when there are more columns than rows). */
function ridge(X: Row[], y: number[], w: number[], nfeat: number, alpha = 1.0, tol = 1e-4): (row: Row) => number {
  const n = X.length;
  const sw = npSum(w);
  const xo = new Float64Array(nfeat); // the weighted mean of each column
  X.forEach((row, i) => {
    for (const [j, x] of row) xo[j] += w[i] * x;
  });
  for (let j = 0; j < nfeat; j++) xo[j] /= sw;
  const yo = npAverage(y, w);
  const sq = w.map(Math.sqrt);
  const Xs = X.map((row, i) => row.map(([j, x]) => [j, sq[i] * x] as [number, number]));
  const ys = Float64Array.from(y, (v, i) => sq[i] * (v - yo));
  const matvec = (b: Float64Array) => {
    // (X - X̄) b, rows scaled by √w
    let bo = 0;
    for (let j = 0; j < nfeat; j++) bo += b[j] * xo[j];
    return Float64Array.from(Xs, (row, i) => {
      let z = 0;
      for (const [j, x] of row) z += x * b[j];
      return z - sq[i] * bo;
    });
  };
  const rmatvec = (b: Float64Array) => {
    const out = new Float64Array(nfeat);
    Xs.forEach((row, i) => {
      for (const [j, x] of row) out[j] += x * b[i];
    });
    let bs = 0;
    for (let i = 0; i < n; i++) bs += b[i] * sq[i];
    for (let j = 0; j < nfeat; j++) out[j] -= xo[j] * bs;
    return out;
  };
  let coef: Float64Array;
  if (nfeat > n) {
    // kernel ridge: w = Xᵀ (X Xᵀ + αI)⁻¹ y
    const c = cg((v) => matvec(rmatvec(v)).map((x, i) => x + alpha * v[i]), ys, tol, 10 * n);
    coef = rmatvec(c);
  } else {
    coef = cg((v) => rmatvec(matvec(v)).map((x, i) => x + alpha * v[i]), rmatvec(ys), tol, 10 * nfeat);
  }
  let icpt = yo;
  for (let j = 0; j < nfeat; j++) icpt -= xo[j] * coef[j];
  return (row) => {
    let z = 0;
    for (const [j, x] of row) z += x * coef[j];
    return z + icpt;
  };
}

type DRow = { key: string; txt: string; num: [number, number]; rule: number; own: number; label: number | null; weak: number | null };

export class DifficultyModel {
  static SHRINK = 8.0;
  ready = false;
  pred: Record<string, number> = {};
  rules: Record<string, number> = {};
  nLabels = 0;
  cv: { rule_mae: number; model_mae: number; n: number } | null = null;
  text: Record<string, string> = {};
  labeled: [string, number][] = [];
  private sim: { vec: Tfidf; A: Row[]; keys: string[] } | null = null; // to explain a prediction without fitting again

  fit(s: Store): this {
    const rows: DRow[] = [];
    for (const o of owners(s)) {
      const rules = ruleDifficulty(s, o);
      const bare = ruleDifficulty(s, o, false); // the title rules alone: the model learns your corrections to them
      const vids = ownerVideos(s, o);
      const all = vids.flatMap((v) => parts(s, v).map((c) => [v, c] as const));
      const lens = all.map(([v, c]) => partLen(v, c) || 0).sort((a, b) => a - b);
      const med = lens.length ? lens[lens.length >> 1] : 0;
      all.forEach(([v, c], pos) => {
        const key = v.id + ':' + c.key;
        const title = PLAIN_PART.test(c.title) ? '' : c.title;
        const txt = `${o.title} | ${v.title} | ${title}`;
        const length = partLen(v, c) || 0;
        this.text[key] = txt;
        rows.push({
          key, txt, num: [pos / Math.max(1, all.length - 1), length && med ? Math.log2(length / med) : 0.0], rule: bare[key], own: rules[key],
          label: labelOf(v, c), weak: weakOf(v, c),
        });
        this.rules[key] = rules[key];
      });
    }
    for (const r of rows) this.pred[r.key] = r.own;
    const strong = rows.filter((r) => r.label !== null);
    const weak = rows.filter((r) => r.label === null && r.weak !== null);
    this.nLabels = strong.length;
    this.labeled = strong.map((r) => [r.key, r.label!]);
    if (this.nLabels < 4) return this;
    const train = [...strong, ...weak];
    const vec = new Tfidf().fit(rows.map((r) => r.txt));
    const T = vec.transform(rows.map((r) => r.txt));
    const at = new Map(rows.map((r, i) => [r, i]));
    this.sim = { vec, A: strong.map((r) => T[at.get(r)!]), keys: strong.map((r) => r.key) };
    const nv = vec.idf.length;
    const X = (rs: DRow[]): Row[] => rs.map((r) => [...T[at.get(r)!], [nv, r.num[0]], [nv + 1, r.num[1]]]);
    const target = (rs: DRow[]) => rs.map((r) => (r.label !== null ? r.label : r.weak!) - r.rule);
    const weight = (rs: DRow[]) => rs.map((r) => (r.label !== null ? 1.0 : 0.3));
    const model = ridge(X(train), target(train), weight(train), nv + 2);
    const shrink = this.nLabels / (this.nLabels + DifficultyModel.SHRINK);
    X(rows).forEach((x, i) => {
      const r = rows[i];
      this.pred[r.key] = r.label !== null ? r.own : clip(r.rule + shrink * model(x), 1, 5); // your own rating always wins
    });
    this.ready = true;
    if (this.nLabels >= 12) {
      // honest check: does it beat the title rules on chapters it didn't see?
      const errsRule: number[] = [], errsModel: number[] = [];
      for (const [tr, te] of kfold(strong.length, Math.min(5, strong.length), 0)) {
        const trRows = [...tr.map((i) => strong[i]), ...weak];
        const m = ridge(X(trRows), target(trRows), weight(trRows), nv + 2);
        const sh = tr.length / (tr.length + DifficultyModel.SHRINK);
        const teRows = te.map((i) => strong[i]);
        X(teRows).forEach((x, i) => {
          const r = teRows[i];
          const p = clip(r.rule + sh * m(x), 1, 5);
          errsRule.push(Math.abs(r.rule - r.label!));
          errsModel.push(Math.abs(p - r.label!));
        });
      }
      this.cv = { rule_mae: npMean(errsRule), model_mae: npMean(errsModel), n: strong.length };
    }
    return this;
  }

  score(v: Video, c: Part): number {
    return this.pred[v.id + ':' + c.key] ?? 2.5;
  }

  /** The chapters you rated that look most like this one (why the model thinks what it thinks). */
  similarRated(key: string, n = 3): [string, number][] {
    if (!this.labeled.length || !(key in this.text)) return [];
    if (!this.sim) {
      // fewer than 4 ratings: no model yet, so fit a small vectorizer just for this
      const keys = this.labeled.map(([k]) => k);
      const vec = new Tfidf().fit([...keys.map((k) => this.text[k]), this.text[key]]);
      this.sim = { vec, A: vec.transform(keys.map((k) => this.text[k])), keys };
    }
    const { vec, A, keys } = this.sim;
    const b = new Map(vec.transform([this.text[key]])[0]);
    const sims = A.map((row) => {
      let z = 0;
      for (const [j, x] of row) z += x * (b.get(j) ?? 0);
      return z;
    });
    const order = sims.map((x, i) => [x, i]).sort((p, q) => q[0] - p[0] || p[1] - q[1]).slice(0, n).map(([, i]) => i);
    return order.filter((i) => sims[i] > 0.15).map((i) => [keys[i], sims[i]]);
  }
}

/** Your own say on how hard a chapter is: the difficulty you set, or your 😀😐😵 rating. */
function labelOf(v: Video, c: Part): number | null {
  const set = v.diffSet?.[c.key];
  if (set) return +set;
  const r = v.rate?.[c.key];
  return r === 1 || r === 2 || r === 3 ? [0, 1.5, 3.0, 4.5][r] : null;
}
/** ❓ confusion marks and lots of rewatching are hints that a chapter was hard. */
function weakOf(v: Video, c: Part): number | null {
  if (!v.done?.[c.key]) return null;
  const end = c.end !== null ? c.end : Infinity;
  const doubts = (v.doubts || []).filter((d: any) => c.start <= (d.t || -1) && (d.t || -1) < end).length;
  const w = v.wt?.[c.key], length = partLen(v, c);
  const rw = w && length ? w / length : null;
  if (!doubts && rw === null) return null;
  return clip(2.4 + 0.8 * Math.min(2, doubts) + (rw && rw > 1.6 ? 0.6 : 0) - (rw && rw < 0.9 ? 0.4 : 0), 1, 5);
}

// =====================================================================================================
// All four together, as the coach sees them
// =====================================================================================================
export class Brain implements PlannerBrain {
  diffModel: DifficultyModel;
  paceModel: PaceModel;
  timeModel: TimeModel;
  today: string;

  constructor(s: Store, today: string) {
    this.diffModel = new DifficultyModel().fit(s);
    this.paceModel = new PaceModel().fit(s, (v, c) => this.diffModel.score(v, c));
    this.timeModel = new TimeModel().fit(s, today);
    this.today = today;
  }

  private static opt(cfg: Cfg | null | undefined, name: string): boolean {
    return (cfg?.ml || {})[name] !== false;
  }
  usePace(cfg: Cfg): boolean {
    return Brain.opt(cfg, 'pace') && this.paceModel.ready;
  }
  useTimes(cfg: Cfg): boolean {
    return Brain.opt(cfg, 'times') && this.timeModel.ready;
  }
  pace(key: string, prior: number, d = 2.5): number {
    return this.paceModel.pace(key, prior, d);
  }
  timeWeights(d: number): number[] | null {
    return this.timeModel.weights(d);
  }
  difficulty(_s: Store, v: Video, c: Part): number {
    return this.diffModel.score(v, c);
  }
}

// One brain for the page, trained again only when what it learns from has changed.
let cache: { sig: string; brain: Brain } | null = null;
/** The brain for your data on study day k (trained now if your data changed since). */
export function brainFor(s: Store, k: string): Brain {
  const sig = mlSignature(s) + k;
  if (!cache || cache.sig !== sig) cache = { sig, brain: new Brain(s, k) };
  return cache.brain;
}
/** The brain for your data as it is now (what the Streamlit app's state.brain() gives). */
export const brainOf = (s: Store, now: Date = new Date()) => brainFor(s, studyClock(s, now)[0]);
/** The last brain trained, and what it was trained on. */
export const lastBrain = () => cache;
/** Forget the brain (and the chances worked out with it), so the next use trains it again (⚙️ Settings → Retrain now). */
export const forgetBrain = () => {
  cache = null;
  fcCache = null;
};

// The chances, kept for today's plan as it is (like the Streamlit app, they're worked out again when your data or
// today's plan changes)
let fcCache: { sig: string; res: FResult } | null = null;
export function forecastCached(s: Store, t: Today, f: Sim): FResult {
  const sig = JSON.stringify([mlSignature(s), t.date, t.made, t.sessions.length]);
  if (!fcCache || fcCache.sig !== sig) fcCache = { sig, res: forecastFor(s, t, f) };
  return fcCache.res;
}

export type { Owner };
