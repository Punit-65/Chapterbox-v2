// 📖 Self study: your own material (books, notes, question banks, topic lists) and time studied without a video, with a
// timer that lives in your data (py.run), so it keeps running on your other devices too. Ported from
// chapterbox/model.py (material, credit_self) and chapterbox/ui/state.py (start_self, finish_session, log_self).
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  courseVideos, findOwner, isSelf, ownerKey, ownerOf, owners, partLen, parts, progress, rate, reachOf, reviewKind, scheduleReview,
  localNow, statDay, tzOf, type Course, type Part, type Store, type Video,
} from './model';
import { makeDiff, todayPlan } from './coach/planner';
import type { Brain } from './coach/schedule';
import { pySum, roundHalfEven } from './py';
import { needsPractice } from './practice';

export const MATERIAL_TYPES: Record<string, string> = { book: '📘 Book', notes: '📝 Notes or PDF', questions: '🧩 Question bank', topics: '📋 Topic list' };
export const KINDS: Record<string, string> = {
  read: '📖 Reading', questions: '✏️ Solving questions', notes: '📝 Making notes', revise: '🔁 Revising', cards: '🃏 Flashcards', other: '💡 Something else',
};

const B36 = '0123456789abcdefghijklmnopqrstuvwxyz';
const b36 = (n: number) => Math.max(0, Math.trunc(n)).toString(36);
/** An id like the website makes them: a letter or two, the time in base 36, a few random characters. */
export const newId = (prefix: string, nowMs: number) =>
  prefix + b36(nowMs) + Array.from({ length: 5 }, () => B36[Math.floor(Math.random() * 36)]).join('');

export { roundHalfEven }; // Python's round(), so both apps make the same minutes
const clampMin = (m: number) => Math.trunc(Math.max(5, Math.min(600, roundHalfEven(m))));

// ---------------- your own material ----------------
const H = '(?:h|hr|hrs|hour|hours)', M = '(?:m|min|mins|minute|minutes)';
const TIME_RES = [
  /(\d+)\s*h(\d{2})\b/gi, // 1h30
  new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${H}\\b\\.?(?:\\s*(\\d+)\\s*${M}\\b\\.?)?`, 'gi'), // 1h 30m · 1.5 h · 2 hours
  new RegExp(`(\\d+)\\s*${M}\\b\\.?`, 'gi'), // 45m · 45 min
  /(?<![\d:])(\d{1,2}):([0-5]\d)(?![\d:])/g, // 1:30
  /(?:\s[-–—|]|[:,;|])\s*(\d{1,3})\s*$/g, // "Vectors - 90" (minutes)
];
const PAGES_RE = /\b(?:pp?|pages?|pg)\.?\s*(\d+)\s*(?:-|–|—|to)\s*(\d+)/i;

export type Topic = { title: string; min: number; pages: string };

/** One topic per line, with its time and pages if you wrote them: "Ch 1 · Units — 45m", "Vectors (1h 30m)",
 *  "Kinematics, 1:30", "Laws of motion - 90", "Work and energy p. 120-150". A line with pages but no time takes
 *  pages × perPage minutes; otherwise defaultMin. "Chapter 3" stays a title (a bare number needs a - or : before it). */
export function parseTopics(text: string, defaultMin = 45, perPage: number | null = null): Topic[] {
  const out: Topic[] = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    let line = raw.replace(/^\s*[-*•–·]\s+/, '').trim();
    if (!/[\p{L}\p{N}_]/u.test(line)) continue;
    let pages = '', nPages = 0;
    const pm = line.match(PAGES_RE);
    if (pm && pm.index !== undefined) {
      pages = `p. ${pm[1]}–${pm[2]}`;
      nPages = Math.abs(+pm[2] - +pm[1]) + 1;
      line = (line.slice(0, pm.index) + line.slice(pm.index + pm[0].length)).trim();
    }
    let minutes: number | null = null;
    for (let i = 0; i < TIME_RES.length; i++) {
      const all = [...line.matchAll(TIME_RES[i])];
      const m = all.at(-1); // the last one on the line (a time is usually written at the end)
      if (!m || m.index === undefined) continue;
      if (i === 0 || i === 3) minutes = +m[1] * 60 + +m[2];
      else if (i === 1) minutes = parseFloat(m[1]) * 60 + (m[2] ? +m[2] : 0);
      else minutes = +m[1];
      line = (line.slice(0, m.index) + line.slice(m.index + m[0].length)).trim();
      break;
    }
    let title = line.replace(/\(\s*\)|\[\s*\]/g, '');
    title = title.replace(/[\s\-–—:|,;([]+$/, '').trim() || 'Topic';
    if (minutes === null) minutes = pages && perPage ? nPages * perPage : defaultMin;
    out.push({ title: title.slice(0, 200), min: clampMin(minutes), pages });
  }
  return out;
}

function topicVideo(cid: string, t: Partial<Topic>, nowMs: number): Video {
  const id = newId('st', nowMs);
  const v: Video = {
    id, ytId: 'self-' + id, kind: 'self', course: cid, title: String(t.title || 'Topic').slice(0, 200),
    duration: clampMin(+(t.min || 45)) * 60, done: {}, notes: {}, chapters: [], added: Math.trunc(nowMs),
  };
  if (t.pages) v.pages = String(t.pages).slice(0, 40);
  return v;
}

/** Your own material as a subject: each topic is a part with your time estimate as its length. */
export function newMaterial(s: Store, title: string, mtype: string, topics: Topic[], nowMs: number): Course {
  const cid = newId('sm', nowMs);
  const vids = topics.map((t) => topicVideo(cid, t, nowMs));
  const c: Course = {
    id: cid, kind: 'self', type: mtype in MATERIAL_TYPES ? mtype : 'topics', title: String(title || 'My material').slice(0, 120),
    order: vids.map((v) => v.ytId), added: Math.trunc(nowMs),
  };
  s.courses.push(c);
  s.videos.push(...vids);
  return c;
}

export type TopicRow = { id?: string | null; title: string; min: number; pages?: string; done?: boolean };

/** Topics as edited (in order; id for the ones that were there). Returns what changed. */
export function updateMaterial(s: Store, c: Course, rows: TopicRow[], nowMs: number): { added: number; removed: number } {
  const have = new Map(courseVideos(s, c).map((v) => [v.id, v]));
  const keep = new Set<string>(), order: string[] = [];
  let added = 0;
  for (const r of rows) {
    const title = String(r.title || '').trim();
    if (!title) continue;
    let v = r.id ? have.get(r.id) : undefined;
    if (!v) {
      v = topicVideo(c.id, { title, min: r.min, pages: r.pages }, nowMs);
      s.videos.push(v);
      added++;
    }
    v.title = title.slice(0, 200);
    v.duration = clampMin(+(r.min || 45)) * 60;
    if (r.pages) v.pages = String(r.pages).slice(0, 40);
    else delete v.pages;
    if (r.done) v.done['0'] = true;
    else delete v.done['0'];
    keep.add(v.id);
    order.push(v.ytId);
  }
  const gone = new Set([...have.keys()].filter((i) => !keep.has(i)));
  s.videos = s.videos.filter((v) => !gone.has(v.id));
  c.order = order;
  return { added, removed: gone.size };
}

export const materials = (s: Store): Course[] => s.courses.filter(isSelf);

/** Self-study time on day k: it counts as study (x, which the website counts too), is kept apart as self study (ss, by
 *  kind in sk), and per subject as practice (p). A negative amount takes it back (never below zero). */
export function creditSelf(s: Store, k: string, secs: number, key: string | null = null, kind = 'other') {
  const sd = statDay(s, k);
  const add = (d: Record<string, any>, f: string) => (d[f] = Math.max(0, (d[f] || 0) + secs));
  add(sd, 'x');
  add(sd, 'ss');
  add((sd.sk ??= {}), kind in KINDS ? kind : 'other');
  if (key) add((sd.p ??= {}), key);
}

/** Every subject you can pick for the timer: courses, single videos and your material that have something in them. */
export const subjects = (s: Store) => owners(s).filter((o) => progress(s, o).total > 0);

export function subjectName(s: Store, key: string | null | undefined): string {
  if (!key) return 'Nothing in particular';
  const o = findOwner(s, key);
  return o ? (isSelf(o) ? '📖 ' : '📚 ') + o.title : 'A removed course';
}

// ---------------- the timer ----------------
export type Unit = { vid: string; key: string; from: number; to: number; vlen: number; cut: boolean; est: boolean };
/** A running timer (py.run): a 📖 self-study timer, a planned session of the 🧭 coach, or ⏱ a chapter you time yourself. */
export type Run = {
  id: string; start: number; s: string | null; units: Unit[]; prac: boolean; rev: boolean; self?: boolean; kind?: string;
  goal?: number; day: string; free?: boolean; start_reach: Record<string, number>; already_done: string[]; [k: string]: any;
};
export const running = (s: Store): Run | null => (s.py?.run as Run) || null;
const nowTs = () => Date.now() / 1000;
const rid = (prefix: string) => prefix + Math.random().toString(16).slice(2, 10).padEnd(8, '0');

/** Where each part stood when the timer started: how far you had got, and whether it was already done. */
export function snapshot(s: Store, units: Unit[]) {
  const reach: Record<string, number> = {}, done: string[] = [];
  for (const u of units) {
    const v = s.videos.find((x) => x.id === u.vid);
    const p = v && parts(s, v).find((x) => x.key === String(u.key));
    if (v && p) {
      const uk = `${v.id}:${p.key}`;
      reach[uk] = reachOf(v, p);
      if (v.done[p.key]) done.push(uk);
    }
  }
  return { start_reach: reach, already_done: done };
}

/** 📖 A timer for studying without a video, for a subject or in general. On a topic of your own material it counts
 *  like a session on it: the topic is done when you finish (or partly done). goal: a small first goal in seconds. */
export function startSelf(s: Store, key: string | null, kind: string, today: string, opts: { goal?: number; vid?: string | null; now?: number } = {}): Run {
  const units: Unit[] = [];
  if (opts.vid) {
    const v = s.videos.find((x) => x.id === opts.vid);
    if (v) {
      const p = parts(s, v)[0];
      units.push({ vid: v.id, key: p.key, from: Math.trunc(reachOf(v, p)), to: Math.trunc(partLen(v, p)), vlen: Math.trunc(partLen(v, p) - reachOf(v, p)), cut: false, est: false });
      key = ownerKey(ownerOf(s, v));
    }
  }
  const run: Run = {
    id: rid('self-'), start: opts.now ?? nowTs(), s: key, units, prac: false, rev: false, self: true,
    kind: kind in KINDS ? kind : 'other', goal: Math.trunc(opts.goal || 0), day: today, free: true, ...snapshot(s, units),
  };
  (s.py ??= {}).run = run;
  return run;
}

export function cancelRun(s: Store) {
  if (s.py) s.py.run = null;
}

/** ✓ Done. Ported from chapterbox/ui/state.py finish_session: tick the parts the session finished, count the time, and
 *  keep a record (the 🤖 pace model learns from it). What counts is measured from where each part stood when the timer
 *  started (the player moves 'reach' while you watch). Study without a video (📖 self study, ✍️ practice, 🔁 reviews,
 *  your own material) counts as self study; a lecture session counts the video you really watched (what the player saw
 *  you play, never just what was planned: stopping halfway leaves the rest to do, and a part ends up done only when
 *  you watched it to its end or ticked it yourself) and the rest of the time (pausing, notes) as extra. minutes fixes
 *  a timer you forgot to stop; partial: a topic you didn't finish moves on by the time studied (and a planned session
 *  you didn't finish stays on today's plan); rating: how it was (1 easy, 2 OK, 3 hard), for the parts you studied. A
 *  planned session without parts is ticked off in today's plan when you finish it. */
export function finishRun(
  s: Store, today: string,
  opts: { minutes?: number | null; note?: string; kind?: string | null; partial?: boolean; rating?: number | null; now?: number; brain?: Brain | null } = {},
) {
  const run = running(s);
  if (!run) return null;
  const end = opts.now ?? nowTs();
  const elapsed = opts.minutes == null ? Math.max(60, end - run.start) : Math.max(60, roundHalfEven(opts.minutes * 60));
  const own = !!(run.self || run.prac || run.rev);
  const t = todayPlan(s, new Date(end * 1000), opts.brain ?? null); // the Python app re-plans today here too (if a setting changed)
  const snap = 'start_reach' in run; // timers started before this was kept count the old way
  const startReach = run.start_reach || {}, before = new Set(run.already_done || []);
  const units = (run.units || []).map((u) => ({ ...u }));
  // how hard each part is, as it was when you pressed ✓ Done (your rating below changes it only for the next time)
  const diffOf = makeDiff(s, opts.brain ?? null);
  for (const u of units) {
    const v = s.videos.find((x) => x.id === u.vid);
    const p = v && parts(s, v).find((x) => x.key === String(u.key));
    if (v && p) diffOf(v, p);
  }
  let video = 0, chaptersDone = 0;
  const diffs: number[] = [];
  if (opts.partial && own) {
    // part of a topic: it moves on by the time studied (your estimate is in study time)
    const share = elapsed / Math.max(1, units.length);
    for (const u of units) {
      const v = s.videos.find((x) => x.id === u.vid);
      const p = v && parts(s, v).find((x) => x.key === String(u.key));
      const full = v && p ? partLen(v, p) : u.to;
      u.to = Math.trunc(Math.min(full - 30, Math.max(u.from, startReach[`${u.vid}:${u.key}`] ?? u.from) + share));
      u.cut = true;
    }
  }
  for (const u of units) {
    const v = s.videos.find((x) => x.id === u.vid);
    const p: Part | undefined = v && parts(s, v).find((x) => x.key === String(u.key));
    if (!v || !p) continue;
    const uk = `${v.id}:${p.key}`, full = partLen(v, p), reach = reachOf(v, p);
    const wasDone = snap ? before.has(uk) : !!v.done[p.key];
    const from = snap ? (startReach[uk] ?? u.from) : reach < u.to ? reach : u.from;
    // how far into the part this session got: for study without a video, what you said; for a lecture, how far the
    // player saw you watch (the end of the planned stretch when you got to within 5 seconds of it)
    let upto = u.to, finished = !u.cut || u.to >= full - 5;
    if (!own) {
      const reached = full ? reach >= u.to - 5 : !!v.done[p.key]; // (a part whose length isn't known: the player ticks it at its end)
      if (!reached) upto = Math.min(reach, u.to); // stopped before the end: nothing is ticked or moved on
      finished &&= reached;
    }
    if (finished) {
      if (!v.done[p.key] && !needsPractice(s, v, p)) { // (a coding chapter is done once its 🧩 task is solved)
        v.done[p.key] = true;
        scheduleReview(s, v, p.key, reviewKind(v, p.key, diffOf(v, p)), today);
      }
    } else if (u.cut && upto >= u.to - 5) (v.reach ??= {})[p.key] = Math.max(reach, u.to);
    if (v.done[p.key] && !wasDone) chaptersDone++; // finished in this session (by the player, by you or just now)
    const did = Math.max(0, upto - Math.max(u.from, from));
    if ((opts.rating === 1 || opts.rating === 2 || opts.rating === 3) && (own || did > 0 || (v.done[p.key] && !wasDone)))
      rate(s, v, p, opts.rating, today);
    video += did;
    diffs.push(diffOf(v, p));
  }
  if (run.prac || run.rev || (run.self && !run.units?.length) || opts.partial) {
    video = 0; // (a part of a topic, measured by the time you studied, would teach the pace model nothing)
    if (!opts.partial && t.sessions.some((x) => x.id === run.id)) (t.marks ??= {})[run.id] = true; // one you didn't finish stays on today's plan
  }
  const sd = statDay(s, today);
  sd.c = (sd.c || 0) + chaptersDone;
  const kind = opts.kind && opts.kind in KINDS ? opts.kind : run.kind || 'other';
  if (own) creditSelf(s, today, elapsed, run.s, kind); // no video: all of it is self study
  else {
    // the day gets the time you really spent: at 2× speed (or after jumping ahead) more video goes by than that
    const seen = Math.min(video, elapsed);
    sd.s = (sd.s || 0) + seen;
    sd.x = (sd.x || 0) + Math.max(0, elapsed - seen);
    if (run.s && seen) {
      const o = (sd.o ??= {});
      o[run.s] = (o[run.s] || 0) + seen;
    }
    if (!Array.isArray(s.hours)) s.hours = Array(24).fill(0);
    const h = Math.floor(localNow(tzOf(s), new Date(run.start * 1000)).min / 60);
    s.hours[h] = (s.hours[h] || 0) + seen;
    // the website learns from sittings too (a timer you fixed ends when you said)
    (s.blk ??= []).push([Math.trunc(run.start * 1000), Math.trunc((opts.minutes == null ? end : run.start + elapsed) * 1000), Math.trunc(video)]);
  }
  const rec: Record<string, any> = {
    id: run.id, day: run.day || today, s: run.s, start: run.start, end: opts.minutes == null ? end : run.start + elapsed, elapsed, video,
    status: 'done', prac: !!run.prac, rev: !!run.rev, planned_a: run.a ?? null, d: diffs.length ? pySum(diffs) / diffs.length : 2.5,
    rating: opts.rating ?? null,
  };
  if (own) {
    rec.self = true;
    rec.kind = kind;
    if (opts.note?.trim()) rec.note = opts.note.trim().slice(0, 300);
  }
  ((s.py ??= {}).sessions ??= []).push(rec);
  s.py.run = null;
  return rec;
}

/** A lecture session so far: the video it plans (seconds), how much of that you have really watched (what the player saw
 *  you play, or parts you ticked), and whether all of it is watched. null for study without a video. A chapter you time
 *  yourself counts the chapters it moved on to only once you watched some of them. */
export function runProgress(s: Store, run: Run): { planned: number; watched: number; all: boolean } | null {
  if (run.self || run.prac || run.rev || !run.units?.length) return null;
  let planned = 0, got = 0, all = true;
  for (const [i, u] of run.units.entries()) {
    const v = s.videos.find((x) => x.id === u.vid);
    const p = v && parts(s, v).find((x) => x.key === String(u.key));
    if (!v || !p) continue;
    const full = partLen(v, p), reach = reachOf(v, p), uk = `${v.id}:${p.key}`;
    if (run.free && i > 0 && ((run.already_done || []).includes(uk) || (!v.done[p.key] && reach <= (run.start_reach?.[uk] ?? u.from) + 1))) continue;
    const ok = !!v.done[p.key] || (!!full && reach >= u.to - 5);
    planned += Math.max(0, u.to - u.from);
    got += ok ? Math.max(0, u.to - u.from) : Math.max(0, Math.min(reach, u.to) - u.from);
    all &&= ok;
  }
  return { planned, watched: got, all };
}

/** The minutes to count when you stop a timer: the time since it started, except when a lecture session's video
 *  played far less than that (the timer was left running while you were away): then the time the video really played
 *  plus as much again for pausing (notes, thinking), at least 10 minutes of it. capped says which. */
export function suggestMinutes(run: Run, now: number): { minutes: number; capped: boolean; played: number | null } {
  const elapsed = Math.max(0, now - run.start);
  const played = typeof run.played === 'number' && !(run.self || run.prac || run.rev) ? run.played : null;
  const fair = played === null ? Infinity : played + Math.max(600, played);
  const secs = Math.min(elapsed, fair);
  return { minutes: Math.max(1, Math.min(600, Math.round(secs / 60))), capped: elapsed > fair, played };
}

/** Self study you did without the timer: it counts on that day like timed study. */
export function logSelf(s: Store, day: string, minutes: number, key: string | null, kind: string, note = '') {
  const secs = Math.max(60, roundHalfEven(minutes * 60));
  kind = kind in KINDS ? kind : 'other';
  creditSelf(s, day, secs, key, kind);
  const rec: Record<string, any> = { id: rid('log-'), day, s: key, start: null, end: null, elapsed: secs, video: 0, status: 'done', self: true, kind, manual: true };
  if (note.trim()) rec.note = note.trim().slice(0, 300);
  ((s.py ??= {}).sessions ??= []).push(rec);
  return rec;
}

/** Take back a self-study entry: its time leaves that day (topics you finished stay finished). */
export function deleteLog(s: Store, id: string): boolean {
  const list: any[] = s.py?.sessions || [];
  const rec = list.find((x) => x?.id === id && x.self);
  if (!rec) return false;
  creditSelf(s, rec.day, -(+rec.elapsed || 0), rec.s ?? null, rec.kind || 'other');
  s.py!.sessions = list.filter((x) => x !== rec);
  return true;
}

/** Self-study entries from `since` on, newest first. */
export const selfLog = (s: Store, since: string) =>
  ((s.py?.sessions as any[]) || [])
    .filter((x) => x?.self && (x.day || '') >= since)
    .sort((a, b) => ((b.day || '') + String(b.start ?? 0).padStart(14, '0')).localeCompare((a.day || '') + String(a.start ?? 0).padStart(14, '0')));

/** The topic of your material to study next. */
export const nextTopic = (s: Store, c: Course) => courseVideos(s, c).find((v) => !v.done['0']) ?? null;
