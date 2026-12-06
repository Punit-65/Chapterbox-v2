// 🧭 Your week as the planner sees it: the coach settings (the website's keys, so a backup carries them both ways),
// your study hours, sleep, commitments and meals, the free stretches between them, and where in a day to start.
// Ported from chapterbox/coach/schedule.py.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { addDays, awakeWindow, dow, isSelf, ownerKey, studied, type Owner, type Part, type Store, type Video } from '../model';
import { pyFloat, pyInt, roundHalfEven } from '../py';

export const PRIO: Record<number, number> = { 1: 1.0, 2: 2.0, 3: 3.5 };
export const PNAME: Record<number, string> = { 1: 'Low', 2: 'Normal', 3: 'High' };
export const PACES = [1.0, 1.25, 1.5, 1.75, 2.0, 2.5];
export type Level = 'low' | 'med' | 'high';
export const ENERGY: Record<Level, { i: string; n: string; f: number; t: string }> = {
  low: { i: '🪫', n: 'Low', f: 0.7, t: 'a lighter day: about 70% of the plan, easier subjects first' },
  med: { i: '🔋', n: 'Normal', f: 1.0, t: 'your normal plan' },
  high: { i: '⚡', n: 'High', f: 1.2, t: 'a bigger day: about 120% of the plan, hardest subjects first' },
};
export type Meal = { t: string; a: number; b: number; on: boolean };
export const MEALS: Meal[] = [
  { t: 'Breakfast', a: 480, b: 510, on: false },
  { t: 'Lunch', a: 780, b: 840, on: true },
  { t: 'Dinner', a: 1230, b: 1290, on: true },
];

const obj = (x: any): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x);

/** A whole number from a setting, kept between lo and hi; d when it isn't a number. */
export function num<T extends number | null>(v: any, lo: number, hi: number, d: T): number | T {
  if (v === null || v === undefined || v === '') return d;
  const f = pyFloat(v);
  if (f === null || Number.isNaN(f)) return d;
  return Math.max(lo, Math.min(hi, roundHalfEven(f)));
}

/** What the ML brain (🤖 Insights) tells the planner, once it has learned enough. */
export interface Brain {
  difficulty(s: Store, v: Video, c: Part): number;
  pace(key: string, prior: number, d: number): number;
  usePace(cfg: Cfg): boolean;
  useTimes(cfg: Cfg): boolean;
  timeWeights(d: number): number[] | null;
}

// ---------------- settings ----------------
export type Cfg = {
  on: boolean; days: number[]; pref: number | null; block: number; brk: number; longBrk: number; longEvery: number; hardFirst: boolean;
  review: number; whole: number; subjects: Record<string, any>; ml: Record<string, any>; self: number; selfDays: number[]; selfWhen: 'first' | 'last';
};
export function cfgOf(s: Store, c?: any): Cfg {
  c = c !== undefined && c !== null ? c : s.settings?.coach || {};
  const days = Array.isArray(c.days) && c.days.length === 7 ? c.days.map((x: any) => num(x, 0, 960, 0)) : [120, 180, 180, 180, 180, 180, 240];
  const sd = c.selfDays;
  return {
    on: !!c.on, days, pref: c.pref === undefined || c.pref === null || c.pref === '' ? null : num(c.pref, 0, 1439, null),
    block: num(c.block, 15, 120, 50), brk: num(c.brk, 0, 30, 10), longBrk: num(c.longBrk, 0, 90, 30), longEvery: num(c.longEvery, 0, 8, 3),
    hardFirst: c.hardFirst !== false, review: num(c.review, 0, 60, 15), whole: num(c.whole, 30, 240, 90),
    subjects: obj(c.subjects) ? c.subjects : {}, ml: obj(c.ml) ? c.ml : {},
    // 📖 daily self-study time: minutes, on which days, and first thing or after your lectures
    self: num(c.selfMin, 0, 240, 0),
    selfDays: Array.isArray(sd) && sd.length
      ? [...new Set(sd.filter((d: any) => /^\d+$/.test(String(d)) && +d >= 0 && +d <= 6).map((d: any) => +d))].sort((a, b) => (a as number) - (b as number)) as number[]
      : [0, 1, 2, 3, 4, 5, 6],
    selfWhen: c.selfWhen === 'first' ? 'first' : 'last',
  };
}
export const coachOn = (s: Store) => !!s.settings?.coach?.on;

const paceOf = (x: any): number | null => {
  const f = pyFloat(x);
  return f !== null && PACES.includes(f) ? f : null;
};

export type Sub = { on: boolean; prio: number; due: string; cap: number; pace: number; prac: number; days: number[]; order: string };
/** A subject's coach settings: on, priority 1-3, deadline, daily limit (minutes, 0 = none), pace (study time per minute
 *  of video), practice minutes after its lectures, the weekdays it's studied on, and the order of its parts. */
export function subOf(s: Store, cfg: Cfg, o: Owner): Sub {
  const raw = cfg.subjects[ownerKey(o)];
  const x: Record<string, any> = obj(raw) ? raw : {};
  const old = paceOf(o.plan?.pace); // a course plan made on the website
  const site = paceOf(s.settings?.pace);
  const pace = isSelf(o) // your own material: the time you wrote for each topic already is study time
    ? paceOf(x.pace) || 1.0
    : paceOf(x.pace) || (old && old > 1 ? old : null) || (site && site > 1 ? site : 1.5);
  const days = x.days;
  return {
    on: x.on !== false, prio: ['1', '2', '3'].includes(String(x.prio)) ? +x.prio : 2,
    due: typeof x.due === 'string' && x.due.length === 10 ? x.due : '',
    cap: num(x.cap, 0, 600, 0), pace, prac: num(x.prac, 0, 240, 0),
    days: Array.isArray(days) && days.length ? days.map(pyInt).filter((d): d is number => d !== null && d >= 0 && d <= 6) : [0, 1, 2, 3, 4, 5, 6],
    order: ['course', 'smart', 'easy'].includes(x.order) ? x.order : 'course',
  };
}

export type Rule = { t?: string; a: number; b: number; d?: number[] };
export type CalSettings = { from: number; to: number; buf: number; rules: Rule[]; meals: Meal[]; [k: string]: any };
export function cal(s: Store): CalSettings {
  return { from: 360, to: 1320, buf: 10, rules: [], meals: MEALS.map((m) => ({ ...m })), ...(s.settings?.cal || {}) };
}

/** Minutes to study on a date: 0 on a day off, else that day's own target or the weekday's. */
export function targetMin(s: Store, cfg: Cfg, k: string): number {
  if (s.settings?.offDays?.[k]) return 0;
  const ov = s.settings?.dayEdit?.[k] || {};
  return ov.max ? Math.trunc(+ov.max) : cfg.days[dow(k)];
}

// ---------------- free time ----------------
/** When study can happen on a date: from your sleep schedule if you set one (else your study hours), unless you changed
 *  that day. An end earlier than the start means past midnight. */
export function dayHours(s: Store, k: string): [number, number] {
  const c = cal(s), ov = s.settings?.dayEdit?.[k] || {};
  const w = awakeWindow(s, dow(k));
  const [frm, to] = w ? [w[0], w[1] >= 1440 ? w[1] - 1440 : w[1]] : [c.from, c.to];
  return [ov.from !== undefined && ov.from !== null ? ov.from : frm, ov.to !== undefined && ov.to !== null ? ov.to : to];
}

export type Busy = { a: number; b: number; t: string; meal?: boolean; mine?: boolean };
/** Everything that blocks study on a date: weekly commitments, meals, and what you added for that day. */
export function busyOn(s: Store, k: string): Busy[] {
  const c = cal(s), d = dow(k), out: Busy[] = [];
  const [frm, to] = dayHours(s, k);
  for (const r of c.rules || []) if ((r.d || []).includes(d)) out.push({ a: r.a, b: r.b, t: r.t || 'Busy' });
  for (const m of c.meals || []) if (m.on && m.b > m.a) out.push({ a: m.a, b: m.b, t: m.t, meal: true });
  if (to < frm) {
    // study hours past midnight: the next morning's commitments count too, 1440 minutes later
    const d2 = dow(addDays(k, 1));
    for (const r of c.rules || []) if ((r.d || []).includes(d2) && r.a < to) out.push({ a: r.a + 1440, b: r.b + 1440, t: r.t || 'Busy' });
  }
  const ov = s.settings?.dayEdit?.[k] || {};
  // Something you added for this date, on the day's own clock: an end before the start runs past midnight, and when
  // study runs past midnight, something in the small hours (before the day's end) is that night, 1440 minutes later.
  const tonight = (a: number, b: number): [number, number] => {
    if (b <= a) b += 1440;
    if (to < frm && a < to) return [a + 1440, b + 1440];
    return [a, b];
  };
  for (const b of ov.busy || []) {
    const [a, z] = tonight(b.a, b.b);
    out.push({ a, b: z, t: b.t || 'Busy', mine: true });
  }
  for (const b of ov.activities || []) {
    const [a, z] = tonight(b.a, b.b);
    out.push({ a, b: z, t: b.t || b.name || b.type || 'Activity', mine: true });
  }
  return out.sort((x, y) => x.a - y.a);
}

/** The free stretches of a date ([start, end] in minutes), from fromMin on. */
export function freeSlots(s: Store, k: string, fromMin = 0): number[][] {
  const c = cal(s);
  const [frm, to] = dayHours(s, k);
  if (to === frm) return []; // no study hours that day (not 24 of them)
  const end = to > frm ? to : to + 1440;
  const buf = c.buf ?? 10;
  const busy = busyOn(s, k)
    .map((e) => (e.meal ? [e.a, e.b] : [e.a - buf, e.b + buf]))
    .sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let t = Math.max(frm, fromMin || 0);
  const out: number[][] = [];
  for (const [a, b] of busy) {
    if (a >= end) break;
    if (a > t) out.push([t, a]);
    t = Math.max(t, b);
  }
  if (t < end) out.push([t, end]);
  return out.filter(([a, b]) => b - a >= 1).map(([a, b]) => [Math.ceil(a), Math.floor(b)]);
}

/** Free seconds once the breaks between sessions are taken out. */
export function usable(slots: number[][], cfg: Cfg): number {
  let u = 0;
  for (const [a, b] of slots) {
    const n = b - a;
    if (n >= 10) u += Math.max(0, n - cfg.brk * Math.floor(n / (cfg.block + cfg.brk)));
  }
  return u * 60;
}

export type DayInfo = { k: string; dow: number; off: null | 'off' | 'rest'; target: number; slots: number[][]; usable: number; maxSlot: number; pref: number };

/** How much of a day a subject can really use when its parts are about L minutes (short gaps don't fit long parts). */
export function fitCap(day: DayInfo, L: number, cfg: Cfg): number {
  if (day.off || !day.slots.length) return 0;
  let m = 0;
  for (const [a, b] of day.slots) m += Math.floor((b - a + cfg.brk) / (L + cfg.brk)) * L;
  return Math.min(day.target, day.usable, m * 60);
}

/** With the ML 'best times' model: start where the next needMin free minutes are most likely to really happen. Each
 *  candidate start (every slot's start and every quarter hour) is scored by the average chance over the free minutes
 *  from there on, added up from running totals. */
export function bestStart(slots: number[][], pref: number, needMin: number, weights: number[] | null): number {
  if (!weights || !slots.length) return pref;
  const sorted = [...slots].sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const mins: number[] = [];
  for (const [a, b] of sorted) for (let t = a; t < b; t++) mins.push(t);
  if (!mins.length) return pref;
  const run = [0];
  for (const t of mins) run.push(run[run.length - 1] + weights[Math.floor(t / 60) % 24]);
  const need = Math.max(1, Math.ceil(needMin));
  let best = pref, bestScore = -1;
  const cs = new Set<number>();
  for (const [a] of slots) cs.add(a);
  for (const [a, b] of slots) for (let t = a - (a % 15) + 15; t < b; t += 15) cs.add(t);
  for (const st of [...cs].sort((x, y) => x - y)) {
    let lo = 0, hi = mins.length; // the first free minute from st on
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (mins[mid] < st) lo = mid + 1;
      else hi = mid;
    }
    const got = Math.min(need, mins.length - lo);
    if (got <= 0 || got < Math.min(needMin, 30)) continue;
    const sc = (run[lo + got] - run[lo]) / got - (0.0005 * Math.abs(st - pref)) / 60; // ties go to your own start time
    if (sc > bestScore + 1e-9) {
      best = st;
      bestScore = sc;
    }
  }
  return best;
}

export function dayInfo(s: Store, cfg: Cfg, k: string, nowMin: number | null = null, energy = 1.0, brain: Brain | null = null): DayInfo {
  const d = dow(k);
  if (s.settings?.offDays?.[k]) return { k, dow: d, off: 'off', target: 0, slots: [], usable: 0, maxSlot: 0, pref: 0 };
  let target = targetMin(s, cfg, k) * 60;
  if (!target) return { k, dow: d, off: 'rest', target: 0, slots: [], usable: 0, maxSlot: 0, pref: 0 };
  if (nowMin !== null) target = Math.max(0, target * energy - studied(s.stats?.[k]));
  const slots = freeSlots(s, k, nowMin !== null ? nowMin + 1 : 0);
  const ov = s.settings?.dayEdit?.[k] || {};
  const [frm] = dayHours(s, k);
  const hasPref = ov.pref !== undefined && ov.pref !== null;
  let pref: number = hasPref ? ov.pref : cfg.pref !== null ? cfg.pref : frm;
  if (!hasPref && brain && brain.useTimes(cfg)) pref = bestStart(slots, pref, Math.min(target, usable(slots, cfg)) / 60, brain.timeWeights(d));
  pref = Math.max(pref, nowMin !== null ? nowMin + 1 : 0);
  return { k, dow: d, off: null, target, slots, usable: usable(slots, cfg), maxSlot: Math.max(0, ...slots.map(([a, b]) => b - a)), pref };
}
