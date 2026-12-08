// 🏠 Home's extras, ported from chapterbox/model.py and chapterbox/ui/home.py: your own to-dos (today's tasks), 🎯 D-days,
// the 📆 study calendar, and ❓ confusing moments in a chapter. All in the website's backup format, so they move both ways.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { addDays, dayDiff, findOwner, fmtDay, ownerKey, owners, progress, studied, type Owner, type Part, type Store, type Video } from './model';
import { newId, roundHalfEven } from './selfstudy';
import { dailyGoal } from './social';

export type Todo = { id: string; text: string; day: string; done: boolean; s?: string; doneOn?: string };
export type Dday = { id: string; t: string; d: string };
export type Doubt = { id?: string; t?: number; at?: number; note?: string; q?: string; ok?: number };

const obj = (x: any): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x);
// Python's str.split() whitespace, and cutting at n characters (not halves of an emoji)
const WS = /[\t\n\v\f\r\x1c-\x1f \x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/;
const squash = (x: unknown) => String(x ?? '').split(WS).filter(Boolean).join(' ');
const cut = (x: string, n: number) => Array.from(x).slice(0, n).join('');
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const pad2 = (n: number) => String(n).padStart(2, '0');
/** 01:02:03, like YPT shows study time */
export function hms(sec: number): string {
  sec = Math.max(0, Math.floor(sec || 0));
  return `${pad2(Math.floor(sec / 3600))}:${pad2(Math.floor((sec % 3600) / 60))}:${pad2(sec % 60)}`;
}
/** 2h 5m, 2h, 45m */
export function short(sec: number): string {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}

export { dayDiff, fmtDay };
export const isDay = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);

/** 🔥 Your longest streak ever: days in a row with at least a minute of study, days off not breaking it (like streak()). */
export function bestStreak(s: Store): number {
  const off = s.settings?.offDays || {};
  const days = Object.keys(s.stats || {}).filter((d) => isDay(d) && studied(s.stats[d]) >= 60).sort();
  let best = 0, run = 0, prev = '';
  for (const d of days) {
    let x = prev ? addDays(prev, 1) : d;
    for (let i = 0; x < d && off[x] && i < 400; i++) x = addDays(x, 1);
    run = prev && x === d ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return best;
}
/** A real date written as 2026-12-06. */
export function validDay(x: unknown): x is string {
  if (!isDay(x)) return false;
  const [y, m, d] = x.split('-').map(Number), t = new Date(0);
  t.setUTCFullYear(y, m - 1, d);
  return y >= 1 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
const finished = (s: Store, o: Owner) => {
  const p = progress(s, o);
  return !!p.total && p.done >= p.total;
};

// ---------------- your own to-dos ----------------
/** Your tasks for day k: the ones you added that day, and older ones you haven't done yet (they carry over; one you tick
 *  today stays in today's list, ticked). Not done first. */
export function todosFor(s: Store, k: string): Todo[] {
  const out: Todo[] = [];
  for (const x of s.py?.todos || []) {
    if (!obj(x) || !x.id) continue;
    const day = x.day || k;
    if (day === k || (day < k && (!x.done || x.doneOn === k))) out.push(x as Todo);
  }
  return out.sort((a, b) => Number(!!a.done) - Number(!!b.done) || cmp(a.day || '', b.day || '') || cmp(String(a.id), String(b.id)));
}

export function addTodo(s: Store, text: string, key: string | null, k: string, nowMs: number): Todo | null {
  const t = cut(squash(text), 140);
  if (!t) return null;
  const xs: any[] = ((s.py ??= {}).todos ??= []);
  const x: Todo = { id: newId('td', nowMs), text: t, day: k, done: false };
  if (key && findOwner(s, key)) x.s = key;
  xs.push(x);
  const old = addDays(k, -60); // finished ones are forgotten after two months
  const keep = xs.filter((y) => !(obj(y) && y.done && (y.doneOn || y.day || k) < old));
  xs.splice(0, xs.length, ...keep);
  return x;
}

export function tickTodo(s: Store, id: string, k: string): Todo | null {
  const x = (s.py?.todos || []).find((y: any) => obj(y) && y.id === id);
  if (!x) return null;
  x.done = !x.done;
  if (x.done) x.doneOn = k;
  else delete x.doneOn;
  return x;
}

export function delTodo(s: Store, id: string): boolean {
  const xs: any[] = s.py?.todos || [];
  const i = xs.findIndex((y) => obj(y) && y.id === id);
  if (i >= 0) xs.splice(i, 1);
  return i >= 0;
}

// ---------------- 🎯 D-days ----------------
/** An exam or a goal date you count down to. */
export function addDday(s: Store, title: string, day: string, nowMs: number): Dday | null {
  if (!validDay(day)) return null;
  const xs: any[] = ((s.py ??= {}).ddays ??= []);
  const x: Dday = { id: newId('dd', nowMs), t: cut(squash(title), 40) || 'D-day', d: day };
  xs.push(x);
  xs.sort((a, b) => cmp(String((obj(a) && a.d) || ''), String((obj(b) && b.d) || '')));
  return x;
}

export function delDday(s: Store, id: string): boolean {
  const xs: any[] = s.py?.ddays || [];
  const i = xs.findIndex((y) => obj(y) && y.id === id);
  if (i >= 0) xs.splice(i, 1);
  return i >= 0;
}

export type DdayRow = { t: string; n: number; date: string; mine: boolean };
/** What you count down to: your own D-days first, then the 🧭 coach's subject deadlines (when the coach is on), nearest first. */
export function ddayRows(s: Store, k: string): DdayRow[] {
  const out: DdayRow[] = [];
  for (const x of s.py?.ddays || []) if (obj(x) && isDay(x.d) && x.d >= k) out.push({ t: x.t || 'D-day', n: dayDiff(k, x.d), date: fmtDay(x.d), mine: true });
  const coach = s.settings?.coach;
  if (coach?.on) {
    const subs = obj(coach.subjects) ? coach.subjects : {};
    for (const o of owners(s)) {
      const sub = subs[ownerKey(o)];
      const due = obj(sub) && typeof sub.due === 'string' && sub.due.length === 10 ? sub.due : '';
      if (isDay(due) && due >= k && !finished(s, o)) out.push({ t: o.title, n: dayDiff(k, due), date: fmtDay(due), mine: false });
    }
  }
  return out.sort((a, b) => Number(!a.mine) - Number(!b.mine) || a.n - b.n);
}

/** Your own D-days, past ones too (to remove them). */
export const myDdays = (s: Store, k: string): { id: string; t: string; date: string; n: number }[] =>
  (s.py?.ddays || []).filter((x: any) => obj(x) && x.id && isDay(x.d)).map((x: any) => ({ id: String(x.id), t: x.t || 'D-day', date: fmtDay(x.d), n: dayDiff(k, x.d) }));

/** D-12, D-day, D+3 */
export const dLabel = (n: number) => (n > 0 ? `D-${n}` : n === 0 ? 'D-day' : `D+${-n}`);

// ---------------- 📆 the study calendar ----------------
export type Cal = { days: Record<string, number>; goals: Record<string, number>; off: string[]; today: string; open: boolean };
/** Every day you studied (a minute or more) and that day's goal (✓ when reached), days off, and whether it's shown. */
export function calendarData(s: Store, k: string): Cal {
  const days: Record<string, number> = {}, goals: Record<string, number> = {};
  for (const [d, sd] of Object.entries(s.stats || {})) {
    const secs = studied(sd);
    if (isDay(d) && d <= k && secs >= 60) {
      days[d] = roundHalfEven(secs);
      const g = dailyGoal(s, d);
      if (g) goals[d] = g;
    }
  }
  const off = Object.entries(s.settings?.offDays || {}).filter(([d, v]) => v && isDay(d)).map(([d]) => d).sort();
  return { days, goals, off, today: k, open: s.settings?.hmOpen !== false };
}

/** Calendar colours start at 1 minute, 1 h, 2 h, 4 h and 6 h (the website's). */
export const LEVELS = [60, 3600, 7200, 14400, 21600];
export const LEVEL_NAMES = ['under 1h', '1–2h', '2–4h', '4–6h', '6h+'];
export const level = (secs: number) => LEVELS.reduce((n, t) => n + (secs >= t ? 1 : 0), 0);

export type Month = { y: number; m: number }; // m: 0 for January
export type MonthDay = { d: number; k: string; secs: number; future: boolean; level: number; goal: number; hit: boolean; off: boolean };
/** One month of the calendar: its days, and the numbers above it. */
export function monthView(c: Cal, at: Month) {
  const pad = (x: number) => String(x).padStart(2, '0');
  const n = new Date(Date.UTC(at.y, at.m + 1, 0)).getUTCDate();
  const off = new Set(c.off);
  const days: MonthDay[] = [];
  for (let d = 1; d <= n; d++) {
    const k = `${at.y}-${pad(at.m + 1)}-${pad(d)}`, secs = c.days[k] || 0, lv = level(secs), goal = c.goals[k] || 0;
    days.push({ d, k, secs, future: k > c.today, level: lv, goal, hit: !!(lv && goal && secs >= goal), off: off.has(k) });
  }
  const total = days.reduce((a, x) => a + x.secs, 0), studiedDays = days.filter((x) => x.secs >= 60);
  const past = Math.max(1, days.filter((x) => !x.future).length);
  const best = studiedDays.reduce<MonthDay | null>((b, x) => (!b || x.secs > b.secs ? x : b), null);
  const first = Object.keys(c.days).sort()[0] || c.today;
  return {
    days, total, average: total / past, studied: studiedDays.length, past, best,
    blank: new Date(Date.UTC(at.y, at.m, 1)).getUTCDay(), // empty cells before the 1st (weeks start on Sunday)
    canBack: at.y * 12 + at.m > +first.slice(0, 4) * 12 + +first.slice(5, 7) - 1,
    isNow: at.y === +c.today.slice(0, 4) && at.m === +c.today.slice(5, 7) - 1,
  };
}

// ---------------- ❓ confusing moments (the website's format: {id, t: seconds into the video, at, note, ok}) ----------------
export function doubtsIn(v: Video, p: Part): Doubt[] {
  const end = p.end ?? Infinity;
  return (Array.isArray(v.doubts) ? v.doubts : [])
    .filter((d: any) => obj(d) && p.start <= (d.t || 0) && (d.t || 0) < end)
    .sort((a: Doubt, b: Doubt) => (a.t || 0) - (b.t || 0));
}
/** What you wrote about it ('q': what the Streamlit app wrote before). */
export const doubtNote = (d: Doubt) => d.note || d.q || '';

/** Mark t seconds into the video as confusing. null when an open mark is already within 4 seconds of it. */
export function addDoubt(v: Video, t: number, nowMs: number): Doubt | null {
  if (!Array.isArray(v.doubts)) v.doubts = [];
  const ds: any[] = v.doubts;
  if (ds.some((d) => obj(d) && !d.ok && Math.abs((d.t || 0) - t) < 4)) return null;
  const abc = '0123456789abcdefghijklmnopqrstuvwxyz';
  const rand = Array.from({ length: 3 }, () => abc[Math.floor(Math.random() * 36)]).join('');
  const d: Doubt = { id: 'q' + Math.trunc(nowMs).toString(36) + rand, t: roundHalfEven(t), at: Math.trunc(nowMs) };
  ds.push(d);
  return d;
}

/** What you wrote about it, 200 characters at most. */
export function setDoubtNote(d: Doubt, text: string) {
  d.note = cut(String(text ?? '').trim(), 200);
  delete d.q;
}
/** The same mark (marks from older versions have no id: their time is just as steady). */
export const sameDoubt = (a: Doubt, b: Doubt) => a === b || (a.id ? a.id === b.id : !b.id && a.t === b.t);
/** Any confusing moments still open in this part? */
export const hasOpenDoubts = (v: Video, p: Part) => doubtsIn(v, p).some((d) => !d.ok);
