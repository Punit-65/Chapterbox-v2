// ▶ The coach's sessions: starting one, where it happens, what a running one is about, and the buttons (in the coach's
// messages and on its page) that change today. Ported from chapterbox/ui/state.py (start_session, start_free, page_for,
// coach_action), chapterbox/ui/widgets.py (run_what) and chapterbox/ui/coach_page.py (the tools for today).
// Everything here that changes the store must run inside update().
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  findOwner, findPart, findVideo, isSelf, ownerKey, ownerOf, owners, ownerVideos, partLen, reachOf, removeOwner, studyClock, type Owner, type Store,
} from '../model';
import { roundHalfEven } from '../py';
import { KINDS, snapshot, type Run, type Unit } from '../selfstudy';
import { sessionWhat, subjectTitle } from './advice';
import { daySig, todayPlan, unitDone, type PUnit, type Session } from './planner';
import { cfgOf, coachOn, ENERGY, type Brain, type Level } from './schedule';

const hex8 = () => Array.from({ length: 8 }, () => Math.floor(Math.random() * 16).toString(16)).join('');

/** Is today's plan made and up to date? Then a page can show it without changing anything; otherwise it has to be
 *  (re)made first, inside update() (todayPlan changes the store). */
export function planIsCurrent(s: Store, clock: Date = new Date()): boolean {
  const k = studyClock(s, clock)[0];
  const t = s.py?.today;
  return !!t && t.date === k && t.sig === daySig(s, k);
}

/** ▶ Start a planned session: its timer runs (it lives in your data, so your other devices see it too) and it remembers
 *  where each of its parts stood. null when the plan changed and the session isn't in it any more. */
export function startSession(s: Store, sid: string, clock: Date = new Date(), brain: Brain | null = null): Run | null {
  const t = todayPlan(s, clock, brain);
  const x = t.sessions.find((y) => y.id === sid);
  if (!x) return null;
  const own = x.s ? isSelf(findOwner(s, x.s)) : false; // a part of your own material
  const units = (x.units || []).map((u) => ({ ...u }));
  const run: Run = {
    id: x.id, start: clock.getTime() / 1000, s: x.s, a: x.a, b: x.b, len: x.len, units, prac: !!x.prac, rev: !!x.rev, day: t.date,
    self: !!(x.self || own), kind: own ? 'read' : x.prac ? 'questions' : x.rev ? 'revise' : 'other', ...snapshot(s, units),
  };
  if (!run.self && !run.prac && !run.rev) run.played = 0; // a lecture: how long its video really plays (see played())
  (s.py ??= {}).run = run;
  return run;
}

/** ⏱ Studying a chapter that isn't in the plan: it still counts (and teaches the coach your real pace). */
export function startFree(s: Store, vid: string, key: string, clock: Date = new Date()): Run | null {
  const v = findVideo(s, vid);
  const p = v && findPart(s, v, key);
  if (!v || !p) return null;
  const len = partLen(v, p), reach = reachOf(v, p);
  const u: Unit = { vid, key: p.key, from: Math.trunc(reach), to: Math.trunc(len), vlen: Math.trunc(len - reach), cut: false, est: false };
  const run: Run = {
    id: 'free-' + hex8(), start: clock.getTime() / 1000, s: ownerKey(ownerOf(s, v)), units: [u], prac: false, rev: false,
    day: studyClock(s, clock)[0], free: true, ...snapshot(s, [u]), played: 0,
  };
  (s.py ??= {}).run = run;
  return run;
}

/** ⏱ A chapter you time yourself takes in the chapters of the same subject you move on to (the next one playing by
 *  itself, or one you pick), so what you watch of them counts too: like its first one, from where each stood then.
 *  Returns true when it took one in. */
export function followFree(s: Store, vid: string, key: string): boolean {
  const run = s.py?.run as Run | null | undefined;
  if (!run || !run.free || run.self || run.prac || run.rev || !run.units?.length || run.units.length >= 60) return false;
  const v = findVideo(s, vid);
  const p = v && findPart(s, v, key);
  if (!v || !p || ownerKey(ownerOf(s, v)) !== run.s || run.units.some((u) => u.vid === vid && String(u.key) === p.key)) return false;
  const len = partLen(v, p), reach = reachOf(v, p);
  const u: Unit = { vid, key: p.key, from: Math.trunc(reach), to: Math.trunc(len), vlen: Math.trunc(len - reach), cut: false, est: false };
  const snap = snapshot(s, [u]);
  run.units.push(u);
  run.start_reach = { ...(run.start_reach || {}), ...snap.start_reach };
  run.already_done = [...(run.already_done || []), ...snap.already_done];
  return true;
}

type Where = { self?: boolean; prac?: boolean; rev?: boolean; s?: string | null } | null | undefined;
/** Where a session happens: lectures on ▶ Watch; practice, reviews, self study and your own material on 📖 Self study. */
export function pageFor(s: Store, x: Where): 'watch' | 'self' {
  if (!x) return 'watch';
  if (x.self || x.prac || x.rev || (x.s && isSelf(findOwner(s, x.s)))) return 'self';
  return 'watch';
}

/** The address to open for a running session: a lecture at its first part not done yet (the player plays the planned
 *  stretch of it), anything else on 📖 Self study. */
export function runHref(s: Store, run: Run): string {
  if (pageFor(s, run) === 'self' || !run.units?.length) return '/study';
  const u = run.units.find((x) => !unitDone(s, x as PUnit)) ?? run.units[0];
  const v = findVideo(s, u.vid), p = v && findPart(s, v, u.key);
  return v && p ? `/watch?v=${encodeURIComponent(v.id)}&p=${p.idx}` : '/watch';
}

/** The stretch of a chapter a running session plans for it: from/to in seconds into the chapter (to: null for all of
 *  it). null when the chapter isn't part of the running session. A session with two planned parts of the same chapter
 *  (one after the other) plays them as one stretch. */
export function runRange(run: Run | null, vid: string, key: string): { from: number; to: number | null } | null {
  const us = (run?.units || []).filter((x) => x.vid === vid && String(x.key) === String(key));
  if (!us.length) return null;
  return { from: Math.min(...us.map((u) => u.from || 0)), to: us.every((u) => u.cut) ? Math.max(...us.map((u) => u.to)) : null };
}

/** What a running session is about, in a line. */
export function runWhat(s: Store, run: Run): string {
  if (run.self && run.free && !run.units?.length)
    return (KINDS[run.kind as string] ?? '') + (run.s ? ' · ' + subjectTitle(s, run.s) : ' · on my own');
  const x = {
    id: run.id, a: 0, b: 0, len: 0, units: (run.units || []) as PUnit[], prac: !!run.prac, rev: !!run.rev, s: run.s ?? null,
    self: !!run.self && !run.units?.length,
  } as Session;
  return sessionWhat(s, x);
}

/** Who a running session is for, in a few words. */
export const runWho = (s: Store, run: Run) => (run.s ? subjectTitle(s, run.s) : run.rev ? 'Review' : '📖 Self study');

// ---------------- the buttons that change today ----------------
/** 🎯 Every study day's target times f (0.3–1.5), in steps of 15 minutes and at least 15: small wins first. */
export function scaleTargets(s: Store, f: number) {
  f = Math.max(0.3, Math.min(1.5, f));
  const days = cfgOf(s).days.map((x) => (x ? Math.max(15, roundHalfEven((x * f) / 15) * 15) : 0));
  (s.settings.coach ??= {}).days = days;
}

/** 🚀 m more minutes on every study day (up to 16 hours). */
export function moreTargets(s: Store, m: number) {
  const days = cfgOf(s).days.map((x) => (x ? Math.min(960, x + m) : 0));
  (s.settings.coach ??= {}).days = days;
}

/** How your energy is today: the plan for today follows it. */
export function setEnergy(s: Store, k: string, e: Level) {
  if (Object.hasOwn(ENERGY, e)) (s.py ??= {}).energy = { d: k, l: e };
}

/** 🏖 Take day k off (or plan it again). Returns whether it is off now. */
export function toggleDayOff(s: Store, k: string): boolean {
  const g: Record<string, any> = (s.settings.offDays ??= {});
  if (g[k]) delete g[k];
  else g[k] = true;
  return !!g[k];
}

export type BusyItem = { t: string; a: number; b: number };
/** 📅 Something else happening on day k (a class, an errand): the plan goes around it. a/b: minutes after midnight; an
 *  end before the start runs past midnight (up to 12 hours). Returns a problem to show, or null when it was added. */
export function addBusy(s: Store, k: string, what: string, a: number, b: number): string | null {
  if (b === a || (b < a && b + 1440 - a > 720)) return 'The end should be after the start';
  const de: Record<string, any> = (s.settings.dayEdit ??= {});
  const day = (de[k] ??= {});
  (day.busy ??= []).push({ t: Array.from((what || 'Busy').trim()).slice(0, 40).join(''), a, b });
  return null;
}

export const busyToday = (s: Store, k: string): BusyItem[] => s.settings?.dayEdit?.[k]?.busy || [];

export function delBusy(s: Store, k: string, i: number) {
  const de: Record<string, any> = s.settings?.dayEdit || {};
  const busy: any[] | undefined = de[k]?.busy;
  if (!busy || i < 0 || i >= busy.length) return;
  busy.splice(i, 1);
  if (!busy.length) {
    delete de[k].busy;
    if (!Object.keys(de[k]).length) delete de[k];
  }
}

/** ⏸ The coach off: your settings are kept for when you switch it on again. */
export function coachOff(s: Store) {
  if (s.settings.coach) s.settings.coach.on = false;
}

// ---------------- colours, and things that change what the coach plans ----------------
const COLORS = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767'];
/** Each subject's colour (the same on every page). */
export function colorOf(s: Store, key: string | null | undefined): string {
  if (!key) return '#8a8a8a';
  const i = owners(s).findIndex((o) => ownerKey(o) === key);
  return i >= 0 ? COLORS[i % COLORS.length] : '#8a8a8a';
}

/** After a change to what there is to study (a course added, your material edited): today is planned again from now,
 *  when the coach is on. */
export function replanIfOn(s: Store, clock: Date = new Date(), brain: Brain | null = null) {
  if (coachOn(s)) todayPlan(s, clock, brain, true);
}

/** Delete a course (or a single video, or your own material) and everything that pointed at it: its coach settings, a
 *  timer running on it, the lecture the app would open; today is planned again without it. */
export function deleteOwner(s: Store, o: Owner, clock: Date = new Date(), brain: Brain | null = null) {
  const key = ownerKey(o);
  const ids = new Set(ownerVideos(s, o).map((v) => v.id));
  removeOwner(s, o);
  const subs = s.settings?.coach?.subjects;
  if (subs && typeof subs === 'object') delete subs[key];
  const run = s.py?.run;
  if (run && (run.s === key || (run.units || []).some((u: any) => ids.has(u?.vid)))) s.py!.run = null;
  if (s.currentId && ids.has(s.currentId)) s.currentId = null;
  replanIfOn(s, clock, brain);
}
