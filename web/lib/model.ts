// The ChapterBox data model: the same JSON as a ChapterBox backup (videos, courses, stats, settings, ...), so a backup
// from the website or the Streamlit app imports here, and a backup from here imports there. Fields this app doesn't
// know are kept untouched. Ported from chapterbox/model.py.

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Chapter = { start: number; title: string };
export type Video = {
  id: string;
  ytId: string;
  title: string;
  titleSet?: boolean;
  duration?: number | null;
  chapters: Chapter[];
  done: Record<string, boolean>;
  notes: Record<string, string>;
  reach?: Record<string, number>;
  rate?: Record<string, number>;
  lastChapter?: number;
  lastTime?: number;
  added?: number;
  course?: string;
  whole?: boolean;
  kind?: string;
  [k: string]: any;
};
export type Course = { id: string; title: string; order: string[]; whole?: boolean; kind?: string; [k: string]: any };
export type DayStat = { s?: number; c?: number; x?: number; o?: Record<string, number>; [k: string]: any };
export type Store = {
  videos: Video[];
  courses: Course[];
  stats: Record<string, DayStat>;
  settings: Record<string, any>;
  currentId: string | null;
  py?: Record<string, any>;
  [k: string]: any;
};
export type Owner = Course | Video;
export type Part = { start: number; title: string; idx: number; key: string; end: number | null; len: number | null };

export const emptyStore = (): Store => ({ videos: [], courses: [], stats: {}, settings: { autoNext: true }, currentId: null });

/** Fill in what a store needs, without touching anything else. */
export function ensure(store: any): Store {
  const s = store && typeof store === 'object' && !Array.isArray(store) ? store : {};
  if (!Array.isArray(s.videos)) s.videos = [];
  if (!Array.isArray(s.courses)) s.courses = [];
  if (!s.stats || typeof s.stats !== 'object') s.stats = {};
  if (!s.settings || typeof s.settings !== 'object') s.settings = {};
  if (s.settings.autoNext === undefined) s.settings.autoNext = true;
  if (s.currentId === undefined) s.currentId = null;
  s.videos = s.videos.filter((v: any) => v && typeof v === 'object');
  for (const v of s.videos) {
    v.done ??= {};
    v.notes ??= {};
    v.chapters ??= [];
    v.id ??= 'v' + (v.ytId || 'x');
  }
  s.courses = s.courses.filter((c: any) => c && typeof c === 'object');
  for (const c of s.courses) c.order ??= [];
  return s as Store;
}

export const autoNext = (s: Store) =>
  s.py && 'autonext' in s.py ? !!s.py.autonext : s.settings?.autoNext !== false;

// ---------------- time ----------------
export const tzOf = (s: Store): string => {
  const z = s.py?.tz || 'Asia/Kolkata';
  try {
    new Intl.DateTimeFormat('en', { timeZone: z });
    return z;
  } catch {
    return 'Asia/Kolkata';
  }
};

/** The date and minutes since midnight in time zone tz. */
export function localNow(tz: string, now = new Date()): { y: number; m: number; d: number; min: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  );
  return { y: +p.year, m: +p.month, d: +p.day, min: +p.hour * 60 + +p.minute };
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
export const dayKey = (y: number, m: number, d: number) => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
export function addDays(k: string, n: number): string {
  const [y, m, d] = k.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return dayKey(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}
/** Day of the week like JavaScript: Sunday 0 … Saturday 6. */
export const dow = (k: string) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

const bedMin = (x: number) => {
  x = Math.trunc(x) % 1440;
  return x < 720 ? x + 1440 : x;
};

/** Today's study date. Like the Python app: if your study hours (or your bedtime) run past midnight, the small hours
 *  still belong to the day before. */
export function today(s: Store, now = new Date()): string {
  const n = localNow(tzOf(s), now);
  let k = dayKey(n.y, n.m, n.d);
  const sl = s.settings?.sleep;
  if (sl?.on) {
    const beds = Array.isArray(sl.bed) ? sl.bed : Array(7).fill(typeof sl.bed === 'number' ? sl.bed : 1380);
    const yb = bedMin(beds[dow(addDays(k, -1))] ?? 1380);
    if (yb > 1440 && n.min < yb - 1440) k = addDays(k, -1);
    return k;
  }
  const cal = s.settings?.cal || {};
  const frm = cal.from ?? 360, to = cal.to ?? 1320;
  const shift = to && to < frm ? Math.min(to, 480) : 0;
  if (shift && n.min < shift) k = addDays(k, -1);
  return k;
}

// ---------------- formatting ----------------
export function fmt(sec: number): string {
  sec = Math.max(0, Math.trunc(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), x = sec % 60;
  return h ? `${h}:${pad(m)}:${pad(x)}` : `${m}:${pad(x)}`;
}
export function fmtDur(sec: number): string {
  sec = Math.round(sec || 0);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}
/** A chapter's key as JavaScript writes it (754 → "754"). */
export const ckey = (start: number) => String(start);

// ---------------- courses, videos and chapters ----------------
export const isCourse = (o: Owner): o is Course => 'order' in o;
export const ownerKey = (o: Owner) => (isCourse(o) ? 'c:' : 'v:') + o.id;
export const isSelf = (o?: Owner | null) => !!o && o.kind === 'self';

export function courseVideos(s: Store, c: Course): Video[] {
  const by = new Map<string, Video>();
  for (const v of s.videos) if (v.course === c.id && !by.has(v.ytId)) by.set(v.ytId, v);
  const out: Video[] = [], seen = new Set<string>();
  for (const y of c.order || []) {
    const v = by.get(y);
    if (v && !seen.has(y)) {
      out.push(v);
      seen.add(y);
    }
  }
  return out;
}
export const courseOf = (s: Store, v: Video) => (v.course ? s.courses.find((c) => c.id === v.course) ?? null : null);
export const ownerOf = (s: Store, v: Video): Owner => courseOf(s, v) ?? v;
export const ownerVideos = (s: Store, o: Owner) => (isCourse(o) ? courseVideos(s, o) : [o]);
/** Every subject: each playlist with lectures, each single video, and your own material (📖 self study). */
export const owners = (s: Store): Owner[] => [...s.courses.filter((c) => courseVideos(s, c).length), ...s.videos.filter((v) => !courseOf(s, v))];
/** The YouTube subjects: each playlist with lectures and each single video (not 📖 self-study material). */
export const ytOwners = (s: Store): Owner[] =>
  [...s.courses.filter((c) => courseVideos(s, c).length), ...s.videos.filter((v) => !courseOf(s, v))].filter((o) => !isSelf(o));
export function findOwner(s: Store, key: string): Owner | null {
  if (key.startsWith('c:')) return s.courses.find((c) => c.id === key.slice(2)) ?? null;
  if (key.startsWith('v:')) return s.videos.find((v) => v.id === key.slice(2)) ?? null;
  return null;
}

export const isWhole = (s: Store, v: Video) => {
  const c = courseOf(s, v);
  return c ? !!c.whole : !!v.whole;
};

/** The parts a video plays in: its chapters, or the whole video. */
export function parts(s: Store, v: Video): Part[] {
  const has = !!v.chapters?.length;
  const whole = !has || isWhole(s, v);
  const lst = whole ? [{ start: 0, title: has ? 'Whole video' : 'Full video' }] : [...v.chapters].sort((a, b) => a.start - b.start);
  return lst.map((c, i) => {
    const end = i < lst.length - 1 ? lst[i + 1].start : v.duration || null;
    return {
      start: c.start,
      title: c.title || `Part ${i + 1}`,
      idx: i,
      key: whole ? (has ? 'w' : '0') : ckey(c.start),
      end,
      len: end != null ? end - c.start : null,
    };
  });
}
/** A part's name to show on its own: the lecture's title when it plays whole. */
export const partName = (v: Video, p: Part) => (p.key === '0' && !v.chapters?.length) || p.key === 'w' ? v.title : p.title;
export const partLen = (v: Video, p: Part) => (p.len != null ? p.len : Math.max(0, (v.duration || 0) - p.start));
export const reachOf = (v: Video, p: Part) => Math.min(partLen(v, p) || Infinity, Math.max(0, +(v.reach?.[p.key] ?? 0) || 0));

export function progress(s: Store, o: Owner): { done: number; total: number; secsDone: number; secsTotal: number } {
  let done = 0, total = 0, secsDone = 0, secsTotal = 0;
  for (const v of ownerVideos(s, o))
    for (const p of parts(s, v)) {
      total++;
      const l = partLen(v, p);
      secsTotal += l;
      if (v.done?.[p.key]) {
        done++;
        secsDone += l;
      }
    }
  return { done, total, secsDone, secsTotal };
}

/** Where to pick up a subject: the video and part you left off at, else the first part not done. */
export function resume(s: Store, o: Owner): { v: Video; p: Part } | null {
  const vids = ownerVideos(s, o);
  const cur = vids.find((v) => v.id === s.currentId);
  if (cur) {
    const ps = parts(s, cur);
    const p = ps[cur.lastChapter ?? 0] ?? ps[0];
    if (p && !cur.done[p.key]) return { v: cur, p };
  }
  for (const v of vids) for (const p of parts(s, v)) if (!v.done?.[p.key]) return { v, p };
  return vids.length ? { v: vids[0], p: parts(s, vids[0])[0] } : null;
}

// ---------------- study time ----------------
export const studied = (sd?: DayStat | null) => (sd ? (sd.s || 0) + (sd.x || 0) : 0);
export function statDay(s: Store, k: string): DayStat {
  return (s.stats[k] ??= { s: 0, c: 0 });
}
function credit(s: Store, k: string, v: Video, secs: number) {
  if (secs <= 0) return;
  const sd = statDay(s, k);
  sd.s = (sd.s || 0) + secs;
  const per = (sd.o ??= {});
  const ok = ownerKey(ownerOf(s, v));
  per[ok] = (per[ok] || 0) + secs;
}

/** Days in a row with at least a minute of study. Days off don't break it. */
export function streak(s: Store, todayKey: string): number {
  const off = s.settings?.offDays || {};
  const ok = (k: string) => studied(s.stats[k]) >= 60;
  let k = ok(todayKey) ? todayKey : addDays(todayKey, -1), n = 0;
  for (let i = 0; i < 4000; i++) {
    if (ok(k)) n++;
    else if (!off[k]) break;
    k = addDays(k, -1);
  }
  return n;
}

/** Self-study time (the same bookkeeping as lib/selfstudy creditSelf, kept here so the model needs nothing else). */
function creditSelfTime(s: Store, k: string, secs: number, key: string) {
  const sd = statDay(s, k);
  const add = (d: Record<string, any>, f: string) => (d[f] = Math.max(0, (d[f] || 0) + secs));
  add(sd, 'x');
  add(sd, 'ss');
  add((sd.sk ??= {}), 'read');
  add((sd.p ??= {}), key);
}

/** Tick or untick a part. Ticking counts what you hadn't watched of it yet as studied today (a topic of your own
 *  material: its time estimate as self study). While the ⏱ timer runs, the timer counts the time instead. */
export function setDone(s: Store, v: Video, p: Part, done: boolean, k: string) {
  if (done && !v.done[p.key]) {
    v.done[p.key] = true;
    const run = s.py?.run;
    const inRun = !!run && (run.units || []).some((u: any) => u.vid === v.id && String(u.key) === p.key);
    const sd = statDay(s, k);
    if (!inRun) sd.c = (sd.c || 0) + 1;
    if (!run) {
      const left = Math.max(0, partLen(v, p) - reachOf(v, p));
      if (isSelf(v)) creditSelfTime(s, k, left, ownerKey(ownerOf(s, v)));
      else credit(s, k, v, left);
      (v.reach ??= {})[p.key] = Math.round(partLen(v, p));
    }
  } else if (!done) {
    delete v.done[p.key];
  }
}

/** The player got 'upto' seconds into part p: remember it and count the new part as watched today. */
export function watched(s: Store, v: Video, p: Part, upto: number, k: string): boolean {
  const length = partLen(v, p) || upto;
  const old = reachOf(v, p), now = Math.min(length, Math.max(0, upto));
  let changed = false;
  if (now > old + 1) {
    (v.reach ??= {})[p.key] = Math.round(now);
    if (!v.done[p.key] && !s.py?.run) credit(s, k, v, now - old); // with the ⏱ timer on, the timer counts the time
    changed = true;
  }
  const lt = Math.round(p.start + now);
  if (v.lastChapter !== p.idx || v.lastTime !== lt || s.currentId !== v.id) {
    v.lastChapter = p.idx;
    v.lastTime = lt;
    s.currentId = v.id;
    changed = true;
  }
  return changed;
}

/** Remove a course (and its lectures) or a single video. */
export function removeOwner(s: Store, o: Owner) {
  if (isCourse(o)) {
    s.videos = s.videos.filter((v) => v.course !== o.id);
    s.courses = s.courses.filter((c) => c.id !== o.id);
  } else s.videos = s.videos.filter((v) => v.id !== o.id);
}
