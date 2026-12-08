// The ChapterBox data model: the same JSON as a ChapterBox backup (videos, courses, stats, settings, ...), so a backup
// from the website or the Streamlit app imports here, and a backup from here imports there. Fields this app doesn't
// know are kept untouched. Ported from chapterbox/model.py.

/* eslint-disable @typescript-eslint/no-explicit-any */
import { pyMod, pySum, roundHalfEven } from './py';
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
/** Days from a to b. */
export const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "6 Dec" */
export const fmtDay = (k: string) => `${+k.slice(8, 10)} ${MONTHS[+k.slice(5, 7) - 1]}`;
/** Day of the week like JavaScript: Sunday 0 … Saturday 6. */
export const dow = (k: string) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

/** A bedtime in minutes from that evening's midnight: times before noon mean after midnight (1:00 AM → 1500). */
export const bedMin = (x: number) => {
  x = pyMod(Math.trunc(x), 1440);
  return x < 720 ? x + 1440 : x;
};

export type Sleep = { wake: number[]; bed: number[]; ready: number; wind: number };
/** Your sleep schedule: for each weekday (Sun 0 … Sat 6) when you wake up that morning and go to bed that night (a
 *  bedtime after midnight is more than 1440), plus time kept free after waking ('ready') and before bed ('wind').
 *  null when it isn't set. */
export function sleepOf(s: Store): Sleep | null {
  const sl = s.settings?.sleep || {};
  if (!sl.on) return null;
  const seven = (v: any, dflt: number) => {
    const lst: any[] = typeof v === 'number' || typeof v === 'boolean' ? Array(7).fill(v) : Array.isArray(v) ? v : [];
    const out = lst.slice(0, 7).filter((x) => typeof x === 'number' || typeof x === 'boolean').map((x) => Math.trunc(+x));
    while (out.length < 7) out.push(dflt);
    return out;
  };
  const clamp = (x: any, lo: number, hi: number) => {
    const n = Math.trunc(Number(x));
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : 30;
  };
  return {
    wake: seven(sl.wake, 390).map((x) => pyMod(x, 1440)), bed: seven(sl.bed, 1380).map(bedMin),
    ready: clamp(sl.ready ?? 30, 0, 180), wind: clamp(sl.wind ?? 30, 0, 180),
  };
}
/** The hours study can happen on weekday d: from waking up (plus getting ready) to bedtime (minus winding down).
 *  The end can be past midnight (more than 1440). */
export function awakeWindow(s: Store, d: number): [number, number] | null {
  const sl = sleepOf(s);
  if (!sl) return null;
  const a = sl.wake[d] + sl.ready;
  return [a, Math.max(a + 30, sl.bed[d] - sl.wind)];
}
/** Hours of sleep in the night after weekday d. */
export const sleepHours = (sl: Sleep, d: number) => (sl.wake[(d + 1) % 7] + 1440 - sl.bed[d]) / 60;

/** [today's study date, minutes since that date's midnight]. If your study hours (or your bedtime) run past midnight,
 *  the small hours still belong to the day before, like on the website and in the Python app. */
export function studyClock(s: Store, now = new Date()): [string, number] {
  const n = localNow(tzOf(s), now);
  return studyClockAt(s, dayKey(n.y, n.m, n.d), n.min);
}
/** studyClock for a time already on your own clock: date k, m minutes after its midnight. */
export function studyClockAt(s: Store, k: string, m: number): [string, number] {
  const sl = sleepOf(s);
  if (sl) {
    const yb = sl.bed[dow(addDays(k, -1))];
    if (yb > 1440 && m < yb - 1440) {
      k = addDays(k, -1);
      m += 1440;
    }
    return [k, m];
  }
  const cal = s.settings?.cal || {};
  const frm = cal.from ?? 360, to = cal.to ?? 1320;
  const shift = to && to < frm ? Math.min(to, 480) : 0;
  if (shift && m < shift) {
    k = addDays(k, -1);
    m += 1440;
  }
  return [k, m];
}
/** Today's study date (see studyClock). */
export const today = (s: Store, now = new Date()): string => studyClock(s, now)[0];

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
/** 45 min, 1h 30m */
export function fmtMin(m: number): string {
  m = Math.trunc(roundHalfEven(m || 0));
  return m >= 60 ? fmtDur(m * 60) : `${m} min`;
}
/** 7:05 AM (minutes after midnight; past 1440 is the next morning). */
export function fmtClock(m: number): string {
  const h = pyMod(Math.floor(m / 60), 24);
  return `${((h + 11) % 12) + 1}:${pad(pyMod(m, 60))} ${h < 12 ? 'AM' : 'PM'}`;
}
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']; // like JavaScript's getDay(): Sunday is 0
export const WEEK = [1, 2, 3, 4, 5, 6, 0]; // Monday first on screen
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

export const findVideo = (s: Store, id: string): Video | null => s.videos.find((v) => v.id === id) ?? null;
export const findPart = (s: Store, v: Video, key: string): Part | null => parts(s, v).find((p) => String(p.key) === String(key)) ?? null;
/** Real chapter markers (they stay whole in plans). */
export const isMarked = (s: Store, v: Video) => !!v.chapters?.length && !isWhole(s, v);
/** A part's title in a list of its subject: "3. Pointers" in a lecture with chapters, else the lecture's title. */
export const partTitle = (s: Store, o: Owner, v: Video, p: Part) =>
  parts(s, v).length > 1 ? `${p.idx + 1}. ${p.title}` : isCourse(o) ? v.title : p.title;
/** Which lecture of its playlist a video is (1, 2, …), 0 for a single video. */
export function lectureNum(s: Store, v: Video): number {
  const c = courseOf(s, v);
  if (!c) return 0;
  return courseVideos(s, c).indexOf(v) + 1;
}

/** A part still to study: from where you got to (seconds into the part), how long is left, whether its length is only
 *  a guess (est), and whether it must stay whole (atomic: a real chapter). li: its lecture's place in the subject. */
export type Item = { v: Video; c: Part; li: number; from: number; len: number; est: boolean; atomic: boolean };
export function remainingItems(s: Store, o: Owner): Item[] {
  const out: Item[] = [];
  ownerVideos(s, o).forEach((v, li) => {
    const atomic = isMarked(s, v);
    for (const c of parts(s, v)) {
      if (v.done?.[c.key]) continue;
      const length = partLen(v, c);
      if (!length) {
        out.push({ v, c, li, from: 0, len: 1800, est: true, atomic });
        continue;
      }
      const frm = Math.floor(reachOf(v, c));
      if (length - frm < 20) continue;
      out.push({ v, c, li, from: frm, len: length - frm, est: false, atomic });
    }
  });
  return out;
}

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

/** What is left of a subject: of its video (or, for your own material, of your time estimates), in seconds. */
export function leftOf(s: Store, o: Owner): number {
  let left = 0;
  for (const v of ownerVideos(s, o)) for (const p of parts(s, v)) if (!v.done?.[p.key]) left += Math.max(0, partLen(v, p) - reachOf(v, p));
  return left;
}

/** The next chapter (or topic) to study in a subject: in the lecture you were last on if it's from here and not finished,
 *  else the first one not done. null when everything is done. */
export function nextUp(s: Store, o: Owner): { v: Video; p: Part } | null {
  const vids = ownerVideos(s, o);
  const cur = vids.filter((v) => v.id === s.currentId);
  for (const v of [...cur, ...vids.filter((x) => x.id !== s.currentId)]) {
    const p = parts(s, v).find((x) => !v.done?.[x.key]);
    if (p) return { v, p };
  }
  return null;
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

/** How long you studied each subject on day k: the video watched in it, practice and self study on it, and the extra time
 *  of timed lecture sessions (pausing, notes). Time with no subject isn't in here (Home shows it as "Other"). */
export function subjectSecs(s: Store, k: string): Record<string, number> {
  const sd: Record<string, any> = s.stats?.[k] || {};
  const out: Record<string, number> = {};
  for (const part of ['o', 'p'])
    for (const [key, secs] of Object.entries(sd[part] || {}))
      if ((typeof secs === 'number' || typeof secs === 'boolean') && +secs > 0) out[key] = (out[key] ?? 0) + +secs; // (true counts as 1, like in Python)
  for (const r of (s.py?.sessions as any[]) || [])
    if (r?.day === k && r.s && r.status === 'done' && !(r.self || r.prac || r.rev)) out[r.s] = (out[r.s] ?? 0) + Math.max(0, (r.elapsed || 0) - (r.video || 0));
  return out;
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

/** Tick or untick a part. Ticking marks it done and plans its 🔁 spaced reviews if it needs them. It adds no study time:
 *  only time you really spent counts (the player measures how long a video really played, the ⏱ timer how long you
 *  studied), never a part's length or a topic's time estimate. */
export function setDone(s: Store, v: Video, p: Part, done: boolean, k: string, diff: (v: Video, p: Part) => number = (x, y) => difficulty(s, x, y)) {
  if (done && !v.done[p.key]) {
    v.done[p.key] = true;
    scheduleReview(s, v, p.key, reviewKind(v, p.key, diff(v, p)), k);
    const run = s.py?.run;
    const inRun = !!run && (run.units || []).some((u: any) => u.vid === v.id && String(u.key) === p.key);
    if (!inRun) {
      const sd = statDay(s, k);
      sd.c = (sd.c || 0) + 1; // (a part of the running session is counted when it ends)
    }
    if (!run) (v.reach ??= {})[p.key] = Math.round(partLen(v, p));
  } else if (!done) {
    delete v.done[p.key];
  }
}

/** How far past what you have watched (seconds) the player may start playing and still count as watching on: a short
 *  skip is fine (the → key jumps 5 seconds), a jump further ahead is not watching what it skipped. */
export const SKIP = 30;

/** The player got 'upto' seconds into part p, playing on from 'from' (seconds into the part where it last started
 *  playing: after opening the part, a jump, or a pause): remember how far you really watched. Only playing counts: when
 *  it started more than SKIP seconds past what you had watched, you jumped ahead, and how far it got isn't watched (the
 *  part you skipped is still to do). Without 'from' (older callers) any position counts. It adds no study time: 2×
 *  speed would count time you didn't spend; played() counts the real time. */
export function watched(s: Store, v: Video, p: Part, upto: number, _k?: string, from?: number | null): boolean {
  const length = partLen(v, p) || upto;
  const old = reachOf(v, p), now = Math.min(length, Math.max(0, upto));
  const onward = from == null || from <= old + SKIP;
  let changed = false;
  if (onward && now > old + 1) {
    (v.reach ??= {})[p.key] = roundHalfEven(now);
    changed = true;
  }
  const lt = roundHalfEven(p.start + now);
  if (v.lastChapter !== p.idx || v.lastTime !== lt || s.currentId !== v.id) {
    v.lastChapter = p.idx;
    v.lastTime = lt;
    s.currentId = v.id;
    changed = true;
  }
  return changed;
}

/** The video of v really played for secs seconds (clock time, measured by the player; paused time is not in it): that
 *  counts as studied on day k. While the ⏱ timer runs, the timer counts the time instead (a lecture session keeps how
 *  long its video really played, in run.played: a timer left running while you were away shows up against it).
 *  Returns whether the day got the time. */
export function played(s: Store, v: Video, secs: number, k: string): boolean {
  if (!(secs > 0)) return false;
  const run = s.py?.run;
  if (run) {
    if (typeof run.played === 'number') run.played += Math.min(secs, 3600);
    return false;
  }
  credit(s, k, v, Math.min(secs, 3600));
  return true;
}

/** Remove a course (and its lectures) or a single video. */
export function removeOwner(s: Store, o: Owner) {
  if (isCourse(o)) {
    s.videos = s.videos.filter((v) => v.course !== o.id);
    s.courses = s.courses.filter((c) => c.id !== o.id);
  } else s.videos = s.videos.filter((v) => v.id !== o.id);
}

// ---------------- how hard a part is, from its title (the rules the website uses) ----------------
// Python's \b counts letters in any language as part of a word, JavaScript's only a–z: these lookarounds do it Python's way.
const WORD = '[\\p{L}\\p{N}_]';
const words = (body: string) => new RegExp(`(?<!${WORD})(?:${body})(?!${WORD})`, 'iu');
const EASY_RE = words(
  'intro(?:duction)?|basics?|overview|what is|getting started|set ?up|install(?:ation|ing)?|history|syllabus|welcome|recap|summary|' +
    'revision|conclusion|outro|fundamentals?|definitions?|terminology|orientation',
);
const HARD_RE = words(
  `advanced?|pointers?|recursion|recursive|dynamic|dp|graphs?|trees?|proofs?|prove|derivations?|derive|theorems?|optimi[sz]${WORD}*|` +
    `complex(?:ity)?|tricky|hard|difficult|challenge|memory|bit ?manipulation|series|epsilon|matri(?:x|ces)|eigen${WORD}*|differential|` +
    'integration by parts|transforms?|laplace|fourier|algorithms?|linked lists?|stacks?|queues?|heaps?|hashing|backtracking|thevenin|' +
    'norton|superposition|three[- ]phase|transients?|vectors? calculus|multivariable',
);
const PRACTICE_RE = words(
  'problems?|questions?|q\\s?\\d+|exercises?|practice|homework|hw|assignments?|examples?|numericals?|mcqs?|quiz|solve|solving|' +
    'solutions?|pyqs?|tests?|worksheet',
);
const NUMBERED = new RegExp(`(?<!${WORD})(?:problem|question|q|exercise|homework|hw|example)\\s*#?\\s*(\\d+)`, 'iu');
export const PLAIN_PART = /^(Whole video|Full video|Part \d+( of \d+)?)$/;

/** 1 = very easy … 5 = very hard for each part of a subject (keys "videoId:partKey"): your own rating first, then
 *  words in the title, its length and its place in the course. useRatings false: the title rules alone. */
export function ruleDifficulty(s: Store, o: Owner, useRatings = true): Record<string, number> {
  const items: [Video, Part, number][] = [];
  for (const v of ownerVideos(s, o)) for (const p of parts(s, v)) items.push([v, p, partLen(v, p) || 0]);
  const lens = items.map((x) => x[2]).filter(Boolean).sort((a, b) => a - b);
  const med = lens.length ? lens[Math.floor(lens.length / 2)] : 0;
  const n = items.length, out: Record<string, number> = {};
  items.forEach(([v, p, length], i) => {
    const set = useRatings ? +(v.diffSet?.[p.key] || 0) : 0, r = useRatings ? v.rate?.[p.key] : null;
    let sc: number;
    if (set) sc = set;
    else if (r === 1 || r === 2 || r === 3) sc = [0, 1.5, 3, 4.5][r];
    else {
      const t = PLAIN_PART.test(p.title) ? v.title : p.title;
      sc = 2.4;
      if (EASY_RE.test(t)) sc -= 1.1;
      if (HARD_RE.test(t)) sc += 1.2;
      if (PRACTICE_RE.test(t)) sc += 0.3;
      const m = t.match(NUMBERED);
      if (m) sc += Math.min(0.6, +m[1] * 0.03);
      if (med && length) sc += Math.max(-0.6, Math.min(0.8, 0.5 * Math.log2(length / med)));
      sc += n > 1 ? (0.5 * i) / (n - 1) - 0.25 : 0;
    }
    out[`${v.id}:${p.key}`] = Math.max(1, Math.min(5, sc));
  });
  return out;
}
// Python's \d and \s match digits and spaces in every script; JavaScript's only the ASCII ones
const D = '\\p{Nd}', S = '[\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]';
const NUMBERED_TITLE = new RegExp(
  `(?<!${WORD})(?:lecture|lec|part|chapter|ch|day|class|session|module|unit|episode|ep|video|lesson|week|l)${S}*[-#.:]?${S}*${D}+|` +
    `(?<!${WORD})${D}+\\.${D}+(?!${WORD})|^${S}*${D}+${S}*[.:)\\-]`,
  'iu',
);
/** Does a playlist go in order (most titles are numbered: "Lecture 3", "2.1", "4) …")? */
export function sequential(s: Store, o: Owner): boolean {
  const vids = ownerVideos(s, o);
  if (vids.length < 3) return true;
  return vids.filter((v) => NUMBERED_TITLE.test(v.title)).length / vids.length >= 0.5;
}

/** The order to study a subject's parts in: the course's own order, easiest first ('easy'), or 'smart' (ideas first,
 *  then practice from easy to hard; a playlist that isn't numbered goes from its easiest lectures to its hardest). */
export function orderItems(s: Store, o: Owner, items: Item[], mode: string, diff: (v: Video, c: Part) => number): Item[] {
  if (mode === 'course' || items.length < 2) return items;
  const pos = new Map(items.map((x, i) => [x, i] as [Item, number]));
  const sc = (x: Item) => diff(x.v, x.c);
  const byScore = (a: Item, b: Item) => sc(a) - sc(b) || pos.get(a)! - pos.get(b)!;
  if (mode === 'easy') return [...items].sort(byScore);
  const groups: { li: number; items: Item[] }[] = [];
  for (const x of items) {
    const g = groups[groups.length - 1];
    if (g && g.li === x.li) g.items.push(x);
    else groups.push({ li: x.li, items: [x] });
  }
  if (!sequential(s, o)) {
    const mean = (g: { items: Item[] }) => pySum(g.items.map(sc)) / g.items.length;
    groups.sort((a, b) => mean(a) - mean(b) || a.li - b.li);
  }
  const prac = (x: Item) => !PLAIN_PART.test(x.c.title) && PRACTICE_RE.test(x.c.title);
  const out: Item[] = [];
  for (const g of groups) out.push(...g.items.filter((x) => !prac(x)), ...g.items.filter(prac).sort(byScore));
  return out;
}
/** How hard a part looks (1 … 5) by the title rules and your own ratings. Pages pass what the 🤖 models learned
 *  instead (lib/ml.ts: they also learn from your ratings once you have rated 4 or more). */
export const difficulty = (s: Store, v: Video, p: Part) => ruleDifficulty(s, ownerOf(s, v))[`${v.id}:${p.key}`] ?? 2.5;

// ---------------- 🔁 spaced review (the website's intervals) ----------------
/** Days until each review: hard parts come back after 1, 3, 7, 16 and 35 days, OK ones after 2, 7 and 21. */
export const REV: Record<string, number[]> = { h: [1, 3, 7, 16, 35], m: [2, 7, 21] };
export type Review = { k: string; s: number; due: string; last?: string };

/** Which reviews a finished part needs: rated 😵 hard (or starred, or hard-looking and unrated) → 'h', rated 😐 OK
 *  (or 😀 easy but starred) → 'm', else none. */
export function reviewKind(v: Video, key: string, diffScore: number): 'h' | 'm' | null {
  const r = v.rate?.[key], star = !!v.stars?.[key];
  if (r === 3) return 'h';
  if (r === 2) return 'm';
  if (r === 1) return star ? 'm' : null;
  return star || diffScore >= 3.5 ? 'h' : null;
}

export function scheduleReview(s: Store, v: Video, key: string, kind: string | null, today: string) {
  const rev: Record<string, Review> = (v.rev ??= {});
  if (!kind || !Object.hasOwn(REV, kind) || s.settings?.revise === false) {
    delete rev[key];
    return;
  }
  rev[key] = { k: kind, s: 0, due: addDays(today, REV[kind][0]) };
}

/** Finished parts whose review is due today or earlier, the most overdue first. None while spaced review is switched
 *  off in ⚙️ Settings (the Streamlit app still shows the ones planned before; here they wait until it's on again). */
export function dueReviews(s: Store, today: string): { v: Video; p: Part; r: Review }[] {
  const out: { v: Video; p: Part; r: Review }[] = [];
  if (s.settings?.revise === false) return out;
  for (const v of s.videos)
    for (const [key, r] of Object.entries<Review>(v.rev || {})) {
      if (!r || typeof r !== 'object' || (r.due ?? '9') > today || !v.done?.[key]) continue;
      const p = parts(s, v).find((x) => x.key === key);
      if (p) out.push({ v, p, r });
    }
  return out.sort((a, b) => (a.r.due < b.r.due ? -1 : a.r.due > b.r.due ? 1 : 0));
}

/** A review done: remembered → the next one comes later ('done' after the last); not → it comes back tomorrow.
 *  Returns 'again', 'done' or the days to the next one. */
export function reviewed(v: Video, key: string, ok: boolean, today: string): string {
  const r: Review | undefined = v.rev?.[key];
  if (!r) return 'done';
  const iv = Object.hasOwn(REV, r.k) ? REV[r.k] : REV.h;
  r.last = today;
  if (!ok) {
    r.s = 0;
    r.due = addDays(today, 1);
    return 'again';
  }
  r.s = (r.s || 0) + 1;
  if (r.s >= iv.length) {
    delete v.rev[key];
    return 'done';
  }
  r.due = addDays(today, iv[r.s]);
  return String(iv[r.s]);
}

/** How a part went: 1 😀 easy, 2 😐 OK, 3 😵 hard. It replaces a difficulty set by hand, and a finished part gets the
 *  reviews it now needs. */
export function rate(s: Store, v: Video, p: Part, r: number, today: string) {
  (v.rate ??= {})[p.key] = r;
  if (v.diffSet) delete v.diffSet[p.key];
  if (v.done[p.key]) scheduleReview(s, v, p.key, reviewKind(v, p.key, 2.5), today);
}

/** ⭐ Your revise list. A part you already finished gets its spaced reviews from the star (or loses the ones it only had
 *  because of it); reviews already under way stay as they are. Returns the days to the first review if one was planned. */
export function toggleStar(
  s: Store, v: Video, p: Part, today: string, diff: (v: Video, p: Part) => number = (x, y) => difficulty(s, x, y),
): { on: boolean; days: number | null } {
  const stars: Record<string, boolean> = (v.stars ??= {});
  const on = !stars[p.key];
  if (on) stars[p.key] = true;
  else delete stars[p.key];
  let days: number | null = null;
  if (v.done[p.key] && s.settings?.revise !== false) {
    const kind = reviewKind(v, p.key, diff(v, p));
    if ((v.rev?.[p.key]?.k ?? null) !== kind) {
      scheduleReview(s, v, p.key, kind, today);
      if (kind) days = REV[kind][0];
    }
  }
  return { on, days };
}
