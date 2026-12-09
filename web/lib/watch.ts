// ▶ What the Watch page shows, like the old ChapterBox website: the chapter to open, the parts before and after it (across
// the lectures of a course), the lecture's chapters for the list beside the player, and your playlists with their
// lectures. Ported from chapterbox/ui/watch.py (first_open, neighbours, chapter_data, lecture_data).
import {
  difficulty, fmt, fmtDur, isCourse, isSelf, ownerKey, ownerOf, ownerVideos, partLen, parts, reachOf, ytOwners, type Part, type Store, type Video,
} from './model';
import { roundHalfEven } from './py';

export const thumb = (ytId: string) => `https://i.ytimg.com/vi/${encodeURIComponent(ytId)}/mqdefault.jpg`;

/** 🟢 Easy, 🟡 Medium or 🔴 Hard, from a difficulty score (1 easy … 5 hard). */
export const level = (score: number) => (score < 2.3 ? '🟢 Easy' : score < 3.5 ? '🟡 Medium' : '🔴 Hard');

/** Where to start a part: where you stopped in it, unless it's done (or you were at its very end). Seconds into it. */
export function resumeAt(v: Video, p: Part): number {
  if (v.done?.[p.key]) return 0;
  const r = Math.trunc(reachOf(v, p)), len = partLen(v, p);
  return r && (!len || r < len - 5) ? r : 0;
}

/** The part to open in a lecture: the first one not done yet. */
export function firstOpen(s: Store, v: Video): Part {
  const ps = parts(s, v);
  return ps.find((p) => !v.done?.[p.key]) ?? ps[0];
}

export type Spot = { v: Video; p: Part };
/** The parts before and after this one: in this lecture, else the last of the lecture before / the first of the next. */
export function neighbours(s: Store, v: Video, p: Part): { prev: Spot | null; next: Spot | null } {
  const ps = parts(s, v);
  let prev: Spot | null = p.idx > 0 ? { v, p: ps[p.idx - 1] } : null;
  let next: Spot | null = p.idx < ps.length - 1 ? { v, p: ps[p.idx + 1] } : null;
  const vids = ownerVideos(s, ownerOf(s, v));
  const i = Math.max(0, vids.findIndex((x) => x.id === v.id));
  if (!prev && i > 0) {
    const pv = vids[i - 1], pps = parts(s, pv);
    prev = { v: pv, p: pps[pps.length - 1] };
  }
  if (!next && i < vids.length - 1) {
    const nv = vids[i + 1];
    next = { v: nv, p: parts(s, nv)[0] };
  }
  return { prev, next };
}

/** The lecture after this one in its course (null for the last one, and for a single video). */
export function nextLecture(s: Store, v: Video): Video | null {
  const vids = ownerVideos(s, ownerOf(s, v));
  const i = vids.findIndex((x) => x.id === v.id);
  return i >= 0 && i < vids.length - 1 ? vids[i + 1] : null;
}

export type ChapterItem = {
  key: string; n: number; title: string; len: string; done: boolean; star: boolean; diff: 0 | 1 | 2; note: boolean; q: boolean;
  /** watched, but its 🧩 practice task is still to solve */
  prac?: boolean;
};
/** The lecture's chapters for the list beside the player: number, length, done, ⭐ revise, how hard, 📝 notes, ❓ marks. */
export function chapterItems(s: Store, v: Video): ChapterItem[] {
  const ps = parts(s, v);
  const doubts = (Array.isArray(v.doubts) ? v.doubts : []).filter((d) => d && typeof d === 'object' && !d.ok).map((d) => +d.t || 0); // still confusing
  return ps.map((x) => {
    const end = x.end != null ? x.end : v.duration || 1e9;
    const sc = difficulty(s, v, x);
    const len = partLen(v, x);
    return {
      key: x.key, n: x.idx + 1, title: ps.length > 1 ? x.title : v.title, len: len ? fmt(len) : '', done: !!v.done?.[x.key],
      star: !!v.stars?.[x.key], diff: sc < 2.3 ? 0 : sc < 3.5 ? 1 : 2, note: !!v.notes?.[x.key], q: doubts.some((t) => x.start <= t && t < end),
    };
  });
}

/** A lecture's chapters done, how many there are and the video left in it. */
export function lectureProgress(s: Store, v: Video): { done: number; total: number; left: number } {
  let done = 0, left = 0;
  const ps = parts(s, v);
  for (const p of ps) {
    if (v.done?.[p.key]) done++;
    else left += Math.max(0, partLen(v, p) - reachOf(v, p));
  }
  return { done, total: ps.length, left };
}

export type LectureItem = { id: string; n: number; title: string; thumb: string; done: number; total: number };
export type LectureGroup = { key: string; title: string; info: string; pct: number; items: LectureItem[] };
/** Your playlists (and single videos) with their lectures, for the column beside the player. */
export function lectureGroups(s: Store): LectureGroup[] {
  return ytOwners(s).map((o) => {
    const vids = ownerVideos(s, o);
    let doneAll = 0, totalAll = 0, secs = 0;
    const items = vids.map((x, i) => {
      const ps = parts(s, x);
      const d = ps.filter((p) => x.done?.[p.key]).length;
      doneAll += d;
      totalAll += ps.length;
      secs += x.duration || 0;
      return { id: x.id, n: isCourse(o) ? i + 1 : 0, title: x.title, thumb: thumb(x.ytId), done: d, total: ps.length };
    });
    const info = (isCourse(o) ? `${vids.length} lecture${vids.length !== 1 ? 's' : ''} · ` : '') + `${doneAll}/${totalAll} chapters` + (secs ? ` · ${fmtDur(secs)}` : '');
    return { key: ownerKey(o), title: (isCourse(o) ? '📚 ' : '🎬 ') + o.title, info, pct: totalAll ? roundHalfEven((100 * doneAll) / totalAll) : 0, items };
  });
}

/** The lecture to open for a playlist you pick: the first one with something left, else its first. */
export function lectureToOpen(s: Store, key: string): Video | null {
  const o = ytOwners(s).find((x) => ownerKey(x) === key);
  if (!o) return null;
  const vids = ownerVideos(s, o);
  return vids.find((x) => parts(s, x).some((p) => !x.done?.[p.key])) ?? vids[0] ?? null;
}

/** A video that can play here (your own 📖 material can't). */
export const playable = (v: Video | null | undefined): v is Video => !!v && !isSelf(v) && !!v.ytId;
