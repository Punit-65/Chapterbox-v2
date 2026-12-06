// YouTube links, chapter lists, what the 📥 Grab chapters bookmark sends, and adding lectures to your data.
// Ported from chapterbox/youtube.py, with the same rules.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { ckey, type Chapter, type Course, type Store, type Video } from './model';

const ID_RE = /^[\w-]{11}$/;

function asUrl(s: string): URL | null {
  try {
    return new URL(/^https?:\/\//.test(s) ? s : 'https://' + s);
  } catch {
    return null;
  }
}

export function ytId(s: string): string | null {
  s = (s || '').trim();
  if (ID_RE.test(s)) return s;
  const u = asUrl(s);
  if (!u) return null;
  if (u.hostname.includes('youtu.be')) return u.pathname.slice(1, 12) || null;
  const v = u.searchParams.get('v');
  if (v) return v.slice(0, 11);
  const m = u.pathname.match(/\/(embed|shorts|live|v)\/([\w-]{11})/);
  return m ? m[2] : null;
}

export function playlistId(s: string): string | null {
  s = (s || '').trim();
  const l = asUrl(s)?.searchParams.get('list');
  if (l) return l;
  return /^(PL|UU|OL|FL)[\w-]{10,}$/.test(s) ? s : null;
}

/** Chapters from a description ("54:00 Problem 8", "Problem 8 - 54:00") or YouTube's chapter panel. */
export function parseChapters(text: string): Chapter[] {
  const out: Chapter[] = [];
  let lastText = '';
  for (const raw of (text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?!\d)/);
    if (!m || m.index === undefined) {
      lastText = line;
      continue;
    }
    const sec = +(m[1] || 0) * 3600 + +m[2] * 60 + +m[3];
    let title = line.slice(0, m.index) + ' ' + line.slice(m.index + m[0].length);
    title = title.replace(/^[\s\-–—|:.,)\]•*>]+/, '').replace(/[\s\-–—|:([•*]+$/, '').replace(/\s+/g, ' ').trim();
    if (!title && lastText) title = lastText;
    lastText = '';
    out.push({ start: sec, title });
  }
  out.sort((a, b) => a.start - b.start);
  const dedup = out.filter((c, i) => i === 0 || c.start !== out[i - 1].start);
  if (dedup.length && dedup[0].start > 0) dedup.unshift({ start: 0, title: 'Intro' });
  dedup.forEach((c, i) => (c.title ||= `Part ${i + 1}`));
  return dedup;
}

/** Timestamps in a description count as chapters the way YouTube counts them: from 0:00, at least 3. */
export function officialChapters(text: string): [number, string][] {
  const chs = parseChapters(text || '');
  const stamps = chs.filter((c) => c.title !== 'Intro' || c.start !== 0);
  if (chs.length < 3 || !/(^|\s|\()0?0:00\b/.test(text || '')) return [];
  return stamps.length >= 2 ? chs.map((c) => [c.start, c.title]) : [];
}

export function autoSplit(duration: number, minutes: number): Chapter[] {
  const step = Math.max(1, minutes) * 60, out: Chapter[] = [];
  for (let t = 0, i = 1; t < duration - 30; t += step, i++) out.push({ start: t, title: `Part ${i}` });
  return out;
}

/** 'PT1H2M3S' → 3723 (the YouTube API's video length). */
export function isoSeconds(s: string): number {
  const m = (s || '').match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return 0;
  const [d, h, mi, se] = m.slice(1).map((x) => +(x || 0));
  return ((d * 24 + h) * 60 + mi) * 60 + se;
}

// ---------------- what the 📥 bookmark sends ----------------
export type Share = {
  p?: { id: string; t?: string } | null;
  v: { y: string; t?: string; d?: number; c?: any[]; ok?: boolean }[];
  /** What is said in lectures that have no chapters, by YouTube id (for 🏷 topic names and 🧠 quizzes; never saved). */
  tx?: Record<string, unknown>;
};
const MAX_GRAB = 8_000_000;

async function inflate(b64: string): Promise<string> {
  const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > MAX_GRAB) throw new Error('That is far too big for what the 📥 bookmark sends');
    chunks.push(value);
  }
  return new TextDecoder().decode(await new Blob(chunks as BlobPart[]).arrayBuffer());
}

/** What the bookmark sends (a link with ?addz=…, the copied 'chapterbox:…' text, or plain JSON) → the share format.
 *  Lectures with no chapters may come with what is said in them: that goes to .tx, by YouTube id. */
export async function decodeGrab(text: string): Promise<Share> {
  let t = (text || '').trim();
  const m = t.match(/addz=([\w-]+)/);
  t = m ? m[1] : t.startsWith('chapterbox:') ? t.slice('chapterbox:'.length) : t;
  if (t.length > MAX_GRAB) throw new Error('That is far too big for what the 📥 bookmark sends');
  let data: any;
  if (t.startsWith('{')) data = JSON.parse(t);
  else {
    let raw: string;
    try {
      raw = await inflate(t);
    } catch (e: any) {
      if (/too big/.test(e?.message)) throw e;
      throw new Error("That isn't what the 📥 bookmark copies");
    }
    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error("That isn't what the 📥 bookmark copies");
    }
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.v)) throw new Error("That isn't what the 📥 bookmark copies");
  const said: Record<string, unknown> = {};
  for (const it of data.v) {
    if (!it || typeof it !== 'object') continue;
    it.ok = true;
    if (!it.c?.length && typeof it.dl === 'string') it.c = officialChapters(it.dl);
    delete it.dl;
    const tx = it.tx;
    delete it.tx;
    if (!it.c?.length && Array.isArray(tx) && typeof it.y === 'string') said[it.y] = tx;
  }
  data.tx = said;
  return data;
}

// ---------------- lectures without chapters ----------------
/** When a lecture's chapters change (parts → real chapters), keep what you did: a new chapter is done when every old
 *  chapter it overlaps was done, and notes move to the new chapter where they started. */
export function remapProgress(v: Video, old: Chapter[], neu: Chapter[]) {
  const dur = v.duration || Math.max(0, ...[...old, ...neu].map((c) => c.start)) + 1;
  const spans = (chs: Chapter[]): [string, number, number][] => {
    if (!chs.length) return [['0', 0, dur]];
    const s = [...chs].sort((a, b) => a.start - b.start);
    return s.map((c, i) => [ckey(c.start), c.start, i + 1 < s.length ? s[i + 1].start : dur]);
  };
  const before = spans(old), after = spans(neu);
  const done = v.done || {}, notes = v.notes || {};
  const nd: Record<string, boolean> = {}, nn: Record<string, string> = {};
  for (const [key, a, b] of after) {
    const over = before.filter(([, oa, ob]) => oa < b && ob > a).map(([k]) => k);
    if (over.length && over.every((k) => done[k])) nd[key] = true;
  }
  for (const [k, oa, ob] of before) {
    void ob;
    if (notes[k]) {
      const target = (after.find(([, a, b]) => a <= oa && oa < b) ?? after[0])[0];
      nn[target] = ((nn[target] || '') + '\n' + notes[k]).trim();
    }
  }
  for (const [k] of before) {
    delete done[k];
    delete notes[k];
  }
  v.done = { ...done, ...nd };
  v.notes = { ...notes, ...nn };
}

export function setChapters(v: Video, chs: Chapter[]) {
  const old = v.chapters || [];
  if (old.map((c) => c.start).join() !== chs.map((c) => c.start).join()) remapProgress(v, old, chs);
  v.chapters = chs;
}

function clean(c: any): Chapter[] {
  const out: Chapter[] = [];
  for (const x of Array.isArray(c) ? c : [])
    if (Array.isArray(x) && typeof x[0] === 'number') out.push({ start: Math.max(0, Math.trunc(x[0])), title: String(x[1] ?? '').slice(0, 200) });
  out.sort((a, b) => a.start - b.start);
  return out.filter((x, i) => i === 0 || x.start !== out[i - 1].start);
}

export type ImportResult = { course: Course | null; videos: Video[]; real: number; split: number; none: number };

/** Add (or update) lectures, like the website's import. */
export function importLectures(s: Store, data: Share, autoSplitMin: number | null = null, nowMs = Date.now()): ImportResult {
  let course: Course | null = null;
  const p = data.p;
  if (p?.id) {
    course = s.courses.find((c) => c.id === String(p.id)) ?? null;
    if (!course) {
      course = { id: String(p.id).slice(0, 100), title: String(p.t || 'Playlist').slice(0, 200), order: [] };
      s.courses.push(course);
    } else if (p.t) course.title = String(p.t).slice(0, 200);
  }
  const vids: Video[] = [];
  let real = 0, split = 0, none = 0;
  (data.v || []).forEach((d, i) => {
    if (!d || !ID_RE.test(d.y || '')) return;
    const c = clean(d.c);
    let v = s.videos.find((x) => x.ytId === d.y);
    if (v) {
      if (c.length) setChapters(v, c);
      if (d.d) v.duration = d.d;
      if (d.t && !v.titleSet) {
        v.title = String(d.t).slice(0, 200);
        v.titleSet = true;
      }
    } else {
      v = {
        id: `v${nowMs.toString(16)}${i}`, ytId: d.y, title: String(d.t || 'Untitled video').slice(0, 200), titleSet: !!d.t,
        duration: d.d || null, chapters: c, done: {}, notes: {}, lastChapter: 0, lastTime: 0, added: nowMs,
      };
      s.videos.push(v);
    }
    if (c.length) real++;
    else if (!v.chapters.length && autoSplitMin && v.duration) {
      v.chapters = autoSplit(v.duration, autoSplitMin);
      split++;
    } else if (!v.chapters.length) none++;
    if (course) v.course = course.id;
    vids.push(v);
  });
  if (course) {
    const mine = new Set(vids.map((v) => v.ytId));
    course.order = [...vids.map((v) => v.ytId), ...course.order.filter((y) => !mine.has(y))];
  }
  return { course, videos: vids, real, split, none };
}

/** Split lectures that have no chapters into equal parts. */
export function splitLectures(videos: Video[], minutes: number): number {
  let n = 0;
  for (const v of videos)
    if (!v.chapters?.length && v.duration) {
      setChapters(v, autoSplit(v.duration, minutes));
      n++;
    }
  return n;
}
