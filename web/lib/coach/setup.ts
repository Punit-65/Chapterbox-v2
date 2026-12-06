// ⚙ Setting up the coach: five easy steps the first time (sleep, your week, study time, subjects, check & save), the
// same steps as tabs later. Ported from chapterbox/ui/coach_setup.py: begin (fill in every field from what you already
// have), collect (the settings the steps add up to), view_of, free_by_day, preview and problems. Nothing here is saved
// until the page calls saveSetup inside update().
/* eslint-disable @typescript-eslint/no-explicit-any */
import { isDay } from '../home';
import {
  addDays, awakeWindow, bedMin, dow, fmtDay, owners, ownerKey, progress, sleepOf, studyClock, WEEK, type Owner, type Store,
} from '../model';
import { pyBool, pyMod, pySum, roundHalfEven } from '../py';
import { simulate, todayPlan } from './planner';
import { cal, cfgOf, coachOn, freeSlots, MEALS, subOf, usable, type Brain } from './schedule';

export const PACE_LABEL: [number, string][] = [
  [1.0, '1 h (just watching)'], [1.25, '1 h 15 min'], [1.5, '1 h 30 min (with notes)'], [1.75, '1 h 45 min (notes + practice)'],
  [2.0, '2 h (solving along)'], [2.5, '2 h 30 min'],
];
export const ORDER_LABEL: Record<string, string> = { course: 'Course order', smart: 'Ideas first, then practice', easy: 'Easy → hard' };
export const PRIO_LABEL: Record<number, string> = { 1: 'Low', 2: 'Normal', 3: 'High' };
export type When = 'morning' | 'afternoon' | 'evening';
export const WHEN: Record<When, string> = { morning: '🌅 Mornings', afternoon: '☀️ Afternoons', evening: '🌆 Evenings' };
export const WHEN_PREF: Record<When, number | null> = { morning: null, afternoon: 780, evening: 1020 };
export type SleepMode = 'same' | 'weekend' | 'each';
export const SLEEP_MODES: Record<SleepMode, string> = { same: 'Same every day', weekend: 'Weekdays + weekend', each: 'Each day different' };
/** Quick ways to add something fixed in your week: [button, name, days (Sun 0 … Sat 6), from, to]. */
export const PRESETS: [string, string, number[], number, number][] = [
  ['🏫 College', 'College', [1, 2, 3, 4, 5], 540, 1020], ['💻 Online class', 'Online class', [1, 2, 3, 4, 5], 1080, 1200],
  ['📚 Coaching', 'Coaching', [1, 3, 5], 960, 1080], ['🏋️ Gym', 'Gym', [1, 3, 5], 390, 450], ['➕ Something else', '', [6], 600, 660],
];
export const STEPS = ['😴 Sleep', '📅 Your week', '⏱ Study time', '📚 Subjects', '✅ Check & save'];
export const SELF_MIN = [0, 15, 20, 30, 45, 60, 90, 120];
export const GAP_MIN = [0, 15, 30, 45, 60, 90]; // free time after waking up, and before bed
export const BLOCKS = [25, 30, 40, 45, 50, 60, 75, 90];
export const BREAKS = [0, 5, 10, 15, 20];
export const LONG_BREAKS = [15, 20, 30, 45, 60];
export const LONG_EVERY = [0, 2, 3, 4];
export const REVIEWS = [0, 10, 15, 20, 30];
export const WHOLE = [45, 60, 90, 120, 180];
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

/** A time of day as the time boxes keep it: minutes after midnight, 0–1439. */
export const m2t = (m: number) => pyMod(Math.trunc(+m || 0), 1440);
/** "2h 05m" or "45m". */
export function hm(minutes: number): string {
  const m = Math.trunc(roundHalfEven(minutes));
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`;
}

export type RuleDraft = { id: number; t: string; d: number[]; a: number; b: number };
export type MealDraft = { t: string; on: boolean; a: number; b: number };
export type SubDraft = { key: string; on: boolean; due: string; prio: number; cap: number; pace: number; prac: number; days: number[]; order: string };
/** Everything the steps ask, kept while you move between them. Times are minutes after midnight, hours are hours, days
 *  are weekday numbers (Sunday 0). */
export type Draft = {
  slMode: SleepMode; wakeAll: number; bedAll: number; wakeWd: number; bedWd: number; wakeWe: number; bedWe: number;
  wake: number[]; bed: number[]; ready: number; wind: number;
  rules: RuleDraft[]; rid: number; meals: MealDraft[];
  hrMode: 'weekend' | 'each'; hrWd: number; hrWe: number; hr: number[]; when: When;
  subs: SubDraft[];
  block: number; brk: number; long: number; every: number; review: number; whole: number; hard: boolean;
  self: number; selfWhen: 'first' | 'last'; selfDays: number[]; mlPace: boolean; mlTimes: boolean;
};

const uniq = (xs: unknown[]) => new Set(xs).size;
const onWeek = (days: unknown[]) => WEEK.filter((d) => days.includes(d)); // Monday first, each day once

/** Something fixed in your week (college, a class, the gym): it goes into the draft with its own id. */
export function addRule(d: Draft, name: string, days: unknown[], a: number, b: number) {
  d.rid += 1;
  d.rules = [...d.rules, { id: d.rid, t: name, d: onWeek(days), a: m2t(a), b: m2t(b) }];
}

/** Fill in every field once, from what you already have (or friendly defaults). k: today. */
export function begin(s: Store, k: string): Draft {
  const st = s.settings || {};
  const first = !pyBool(st.coach);
  const cfg = cfgOf(s), c = cal(s);
  const sl = sleepOf(s);
  let wake: number[], bed: number[], ready: number, wind: number;
  if (sl) ({ wake, bed, ready, wind } = sl);
  else {
    // 6:30 AM → 11 PM, unless your old study hours ran past midnight
    const owl = (st.cal || {}).from != null && c.to < c.from;
    const [w0, b0] = owl ? [Math.max(0, c.from - 30), bedMin(pyMod(c.to + 30, 1440))] : [390, 1380];
    wake = Array(7).fill(w0);
    bed = Array(7).fill(b0);
    ready = 30;
    wind = 30;
  }
  const same = uniq(wake) === 1 && uniq(bed) === 1;
  const weekendish = uniq(wake.slice(1, 6)) === 1 && wake[6] === wake[0] && uniq(bed.slice(0, 5)) === 1 && bed[5] === bed[6];
  const g = st.goal || 0;
  const days: number[] = first ? (g >= 60 ? Array(7).fill(g) : [240, 180, 180, 180, 180, 180, 240]) : cfg.days;
  const p = cfg.pref;
  const d: Draft = {
    slMode: same ? 'same' : weekendish ? 'weekend' : 'each',
    wakeAll: m2t(wake[1]), bedAll: m2t(bed[1]), wakeWd: m2t(wake[1]), bedWd: m2t(bed[0]), wakeWe: m2t(wake[6]), bedWe: m2t(bed[5]),
    wake: wake.map(m2t), bed: bed.map(m2t), ready, wind,
    rules: [], rid: 0,
    meals: MEALS.map((m) => {
      const mine = (Array.isArray(c.meals) ? c.meals : []).find((x: any) => x?.t === m.t) ?? m;
      return { t: m.t, on: pyBool(mine.on), a: m2t(mine.a), b: m2t(mine.b) };
    }),
    hrMode: uniq(days.slice(1, 6)) === 1 && days[0] === days[6] ? 'weekend' : 'each',
    hrWd: days[1] / 60, hrWe: days[6] / 60, hr: days.map((x) => x / 60),
    when: p === null || p < 720 ? 'morning' : p < 1020 ? 'afternoon' : 'evening',
    subs: [],
    block: cfg.block, brk: cfg.brk, long: cfg.longBrk, every: cfg.longEvery, review: cfg.review, whole: cfg.whole, hard: cfg.hardFirst,
    self: cfg.self, selfWhen: cfg.selfWhen, selfDays: onWeek(cfg.selfDays), mlPace: cfg.ml.pace !== false, mlTimes: cfg.ml.times !== false,
  };
  for (const r of Array.isArray(c.rules) ? c.rules : []) addRule(d, r?.t || 'Busy', Array.isArray(r?.d) ? r.d : [], r?.a, r?.b);
  for (const o of owners(s)) {
    const pr = progress(s, o);
    if (pr.done >= pr.total) continue; // finished (or empty)
    const sub = subOf(s, cfg, o);
    const plan: Record<string, any> = o.plan || {};
    if (first && plan.mode === 'date' && isDay(plan.date) && plan.date >= k) sub.due = plan.date; // a deadline you set on the website
    d.subs.push({
      key: ownerKey(o), on: sub.on, due: isDay(sub.due) ? sub.due : '', prio: sub.prio, cap: Math.trunc(sub.cap || 0), pace: sub.pace,
      prac: Math.trunc(sub.prac || 0), days: onWeek(sub.days), order: sub.order,
    });
  }
  return d;
}

/** Wake-up time of each morning and bedtime of each night (Sun 0 … Sat 6), from whichever way you filled it in. */
export function sleepLists(d: Draft): [number[], number[]] {
  let wake: number[], bed: number[];
  if (d.slMode === 'same') {
    wake = Array(7).fill(d.wakeAll);
    bed = Array(7).fill(d.bedAll);
  } else if (d.slMode === 'weekend') {
    // weekend mornings: Sat + Sun · weekend nights: Fri + Sat
    const we = d.wakeWe, wd = d.wakeWd, bwe = d.bedWe, bwd = d.bedWd;
    wake = [we, wd, wd, wd, wd, wd, we];
    bed = [bwd, bwd, bwd, bwd, bwd, bwe, bwe];
  } else {
    wake = [...d.wake];
    bed = [...d.bed];
  }
  return [wake, bed.map(bedMin)];
}

/** The study target of each weekday (Sun 0 … Sat 6), in minutes. */
export function dayTargets(d: Draft): number[] {
  const mins = (h: number) => Math.trunc(roundHalfEven((h || 0) * 60));
  if (d.hrMode === 'weekend') {
    const wd = mins(d.hrWd), we = mins(d.hrWe);
    return [we, wd, wd, wd, wd, wd, we];
  }
  return d.hr.map(mins);
}

const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);
export type SetupSettings = { sleep: Record<string, any>; cal: Record<string, any>; coach: Record<string, any> };

/** The settings these steps add up to: sleep, your week (commitments + meals) and the coach. */
export function collect(s: Store, d: Draft): SetupSettings {
  const [wake, bed] = sleepLists(d);
  const sleep = { on: true, wake, bed, ready: Math.trunc(d.ready), wind: Math.trunc(d.wind) };
  const rules = [];
  for (const r of d.rules)
    if (r.b > r.a && r.d.length) rules.push({ t: Array.from((r.t || 'Busy').trim()).slice(0, 40).join('') || 'Busy', a: r.a, b: r.b, d: sorted(r.d) });
  const meals = MEALS.map((m) => {
    const x = d.meals.find((y) => y.t === m.t) ?? m;
    return { t: m.t, on: !!x.on, a: x.a, b: x.b };
  });
  const mon = awakeWindow({ settings: { sleep } } as unknown as Store, 1)!;
  const calOut = { from: mon[0], to: pyMod(mon[1], 1440), rules, meals }; // the website (no sleep schedule there) uses Monday's hours
  const subjects: Record<string, any> = { ...cfgOf(s).subjects };
  for (const x of d.subs)
    subjects[x.key] = {
      on: !!x.on, prio: x.prio, due: x.due, cap: Math.trunc(x.cap || 0), pace: x.pace, prac: Math.trunc(x.prac || 0),
      days: x.days.length ? sorted(x.days) : [...ALL_DAYS], order: x.order,
    };
  const coach = {
    on: true, v: 1, days: dayTargets(d), pref: WHEN_PREF[d.when || 'morning'], block: d.block, brk: d.brk, longBrk: d.long, longEvery: d.every,
    review: d.review, whole: d.whole, hardFirst: d.hard, subjects, ml: { pace: d.mlPace, times: d.mlTimes },
    selfMin: Math.trunc(d.self || 0), selfWhen: d.selfWhen || 'last', selfDays: d.selfDays.length ? sorted(d.selfDays) : [...ALL_DAYS],
  };
  return { sleep, cal: calOut, coach };
}

/** Your data as it would be with these settings (nothing saved). */
export function viewOf(s: Store, x: SetupSettings): Store {
  const st = s.settings || {};
  return { ...s, settings: { ...st, sleep: x.sleep, cal: { ...(st.cal || {}), ...x.cal }, coach: x.coach } };
}

/** Free study minutes on the next Mon … Sun (by weekday number), with these settings. */
export function freeByDay(view: Store, k: string): Record<number, number> {
  const cfg = cfgOf(view);
  const out: Record<number, number> = {};
  for (let i = 1; i < 8; i++) {
    const kk = addDays(k, i);
    out[dow(kk)] = usable(freeSlots(view, kk), cfg) / 60;
  }
  return out;
}

/** What stops these settings from making a plan. */
export function problems(d: Draft, x: SetupSettings): string[] {
  const out: string[] = [];
  if (!x.coach.days.some((m: number) => m)) out.push('Give at least one day some study time (⏱ Study time).');
  const keys = new Set(d.subs.map((y) => y.key));
  if (d.subs.length && !Object.entries(x.coach.subjects).some(([key, y]: [string, any]) => keys.has(key) && (y?.on ?? true)))
    out.push('Switch on at least one subject (📚 Subjects).');
  return out;
}

export type PreviewRow = { title: string; finishes: string; deadline: string; state: '' | '⚠️ late' | '✅ on time' };
export type Preview = { first: { k: string; n: number; a: number; b: number } | null; week: number; rows: PreviewRow[]; today: string };
/** What the plan would look like with these settings (nothing is saved). */
export function preview(s: Store, x: SetupSettings, clock: Date = new Date(), brain: Brain | null = null): Preview {
  const view = viewOf(s, x);
  const [k, now] = studyClock(s, clock);
  const r = simulate(view, cfgOf(view), k, { nowMin: now, brain });
  const nd = r.days.find((y) => y.sessions.length);
  const rows: PreviewRow[] = r.subs.map((y) => {
    const late = !!y.sub.due && !!y.total && (!y.finish || y.finish > y.sub.due);
    return {
      title: (y.o as Owner).title, finishes: y.total ? (y.finish ? fmtDay(y.finish) : 'over a year') : 'done',
      deadline: y.sub.due ? fmtDay(y.sub.due) : '–', state: !y.sub.due ? '' : late ? '⚠️ late' : '✅ on time',
    };
  });
  return {
    first: nd ? { k: nd.k, n: nd.sessions.length, a: nd.sessions[0].a, b: nd.sessions[nd.sessions.length - 1].b } : null,
    week: pySum(r.days.slice(0, 7).flatMap((y) => y.sessions.map((z) => z.len))), rows, today: k,
  };
}

/** 💾 Save the steps: your sleep, your week and the coach, then today's plan is made again. Returns the words to show. */
export function saveSetup(s: Store, x: SetupSettings, clock: Date = new Date(), brain: Brain | null = null): string {
  const first = !coachOn(s);
  s.settings.sleep = x.sleep;
  s.settings.cal = { ...(s.settings.cal || {}), ...x.cal };
  s.settings.coach = x.coach;
  todayPlan(s, clock, brain, true);
  return first ? '🧭 Your coach made your plan' : '💾 Saved. Your plan is updated';
}

/** 📖 Just the daily self-study time (from the 📖 Self study page). */
export function saveSelfTime(s: Store, mins: number, when: 'first' | 'last', days: number[], clock: Date = new Date(), brain: Brain | null = null) {
  const co = (s.settings.coach ??= {});
  co.selfMin = Math.trunc(mins);
  co.selfWhen = when || 'last';
  co.selfDays = days.length ? sorted(days) : [...ALL_DAYS];
  todayPlan(s, clock, brain, true);
}
