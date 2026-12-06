// Backups (the website's JSON, both ways) and bringing in what another device saved. Ported from chapterbox/storage.py.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { ensure, isSelf, studied, type Store } from './model';

const clone = <T,>(x: T): T => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
const isObj = (x: any): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x);
const num = (x: any): x is number => typeof x === 'number' && Number.isFinite(x);
const GONE = Symbol('gone');

// ---------------- two devices at once ----------------
type Rule = string[];
const COUNTERS: Rule[] = [['stats', '*', 's'], ['stats', '*', 'c'], ['stats', '*', 'x'], ['stats', '*', 'o', '*'], ['stats', '*', 'p', '*'], ['stats', '*', 'ss'], ['stats', '*', 'sk', '*']];
const FARTHEST: Rule[] = [['videos', '*', 'reach', '*'], ['videos', '*', 'wt', '*']];
const WHOLE: Rule[] = [['py', 'today'], ['py', 'run'], ['py', 'energy'], ['py', 'plans', '*'], ['py', 'account']];
const BY_ID: Rule[] = [['videos'], ['courses'], ['courses', '*', 'files'], ['cards'], ['py', 'sessions'], ['py', 'todos'], ['py', 'ddays']];
const is = (path: string[], rules: Rule[]) => rules.some((r) => r.length === path.length && r.every((a, i) => a === '*' || a === path[i]));
/** Equal in content. Key order doesn't count: Postgres (jsonb) hands objects back with their keys in another order. */
export function deepEqual(a: any, b: any): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return Number.isNaN(a) && Number.isNaN(b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
}
const same = (a: any, b: any) => a === b || (a !== GONE && b !== GONE && deepEqual(a, b));

/** Bring the changes another device made (from base to remote) into local, in place: your own changes since base win
 *  where both changed the same thing, time studied on both adds up, and the farthest point watched wins. */
export function mergeInto(local: Record<string, any>, base: Record<string, any>, remote: Record<string, any>, path: string[] = []) {
  const keys = [...new Set([...Object.keys(local), ...Object.keys(remote), ...Object.keys(base)])];
  for (const k of keys) {
    const b = k in base ? base[k] : GONE, mine = k in local ? local[k] : GONE, theirs = k in remote ? remote[k] : GONE;
    const p = [...path, k];
    if (same(theirs, b)) continue; // they didn't change it
    if (same(mine, b)) {
      // only they changed it: take theirs
      if (theirs === GONE) delete local[k];
      else if (isObj(mine) && isObj(theirs) && !is(p, WHOLE)) mergeInto(mine, isObj(b) ? b : {}, theirs, p);
      else if (Array.isArray(mine) && Array.isArray(theirs) && is(p, BY_ID)) mergeList(mine, Array.isArray(b) ? b : [], theirs, p);
      else local[k] = clone(theirs);
      continue;
    }
    if (mine === GONE || theirs === GONE || is(p, WHOLE)) continue; // both changed it: yours wins
    if (isObj(mine) && isObj(theirs)) mergeInto(mine, isObj(b) ? b : {}, theirs, p);
    else if (is(p, COUNTERS) && num(mine) && num(theirs)) local[k] = mine + theirs - (num(b) ? b : 0);
    else if (is(p, FARTHEST) && num(mine) && num(theirs)) local[k] = Math.max(mine, theirs);
    else if (Array.isArray(mine) && Array.isArray(theirs)) mergeList(mine, Array.isArray(b) ? b : [], theirs, p);
  }
  return local;
}

function mergeList(mine: any[], base: any[], theirs: any[], path: string[]) {
  if (is(path, BY_ID)) {
    const ids = (xs: any[]) => new Map(xs.filter((x) => isObj(x) && x.id != null).map((x) => [x.id, x]));
    const bi = ids(base), mi = ids(mine), ti = ids(theirs);
    const out: any[] = [];
    for (const x of mine) {
      const i = isObj(x) ? x.id : undefined;
      if (i != null && bi.has(i) && !ti.has(i) && same(x, bi.get(i))) continue; // they deleted it, you didn't touch it
      if (i != null && ti.has(i)) mergeInto(x, bi.get(i) ?? {}, ti.get(i), [...path, String(i)]);
      out.push(x);
    }
    for (const [i, x] of ti) if (!mi.has(i) && !bi.has(i)) out.push(clone(x)); // new on their side
    mine.splice(0, mine.length, ...out);
  } else if (path.join('.') === 'blk') {
    const seen = new Set([...mine, ...base].filter(Array.isArray).map((x) => `${x[0]}|${x[1]}`));
    for (const x of theirs) if (Array.isArray(x) && !seen.has(`${x[0]}|${x[1]}`)) mine.push(clone(x));
    mine.sort((a, b) => (Array.isArray(a) ? a[0] : 0) - (Array.isArray(b) ? b[0] : 0));
  } else if (path.join('.') === 'hours' && mine.length === theirs.length) {
    mine.splice(0, mine.length, ...mine.map((m, i) => (num(m) && num(theirs[i]) ? m + theirs[i] - (num(base[i]) ? base[i] : 0) : m)));
  }
}

// ---------------- backups ----------------
/** A backup the website and the Streamlit app can open. Your own material (📖 self study) travels in py.material. */
export function exportBackup(s: Store): string {
  const out: any = { ...s };
  if (s.py) {
    out.py = { ...s.py };
    delete out.py.account; // a login never goes in a backup file
  }
  const mats = s.courses.filter(isSelf);
  if (mats.length) {
    out.courses = s.courses.filter((c) => !isSelf(c));
    out.videos = s.videos.filter((v) => !isSelf(v));
    out.py = { ...(out.py || {}), material: { courses: mats, videos: s.videos.filter(isSelf) } };
  }
  return JSON.stringify(out);
}

export type Summary = { lectures: number; done: number; notes: number; days: number; last: string | null };
export function summary(s: any): Summary {
  const vids = (Array.isArray(s?.videos) ? s.videos : []).filter(isObj);
  const days = Object.entries(isObj(s?.stats) ? s.stats : {}).filter(([, x]) => studied(x as any) >= 60).map(([k]) => k).sort();
  return {
    lectures: vids.filter((v: any) => !isSelf(v)).length,
    done: vids.reduce((a: number, v: any) => a + Object.values(v.done || {}).filter(Boolean).length, 0),
    notes: vids.reduce((a: number, v: any) => a + Object.values(v.notes || {}).filter((n) => String(n || '').trim()).length, 0),
    days: days.length,
    last: days.at(-1) ?? null,
  };
}

/** Bring a ChapterBox backup in without losing anything you already have here: lectures in both keep every tick and
 *  note from both sides, study history keeps the larger number for each day, settings come from the backup.
 *  Returns how many lectures were added and updated. */
export function mergeBackup(store: Store, data: any): { added: number; updated: number } {
  if (!isObj(data) || !Array.isArray(data.videos)) throw new Error("That file isn't a ChapterBox backup");
  data = clone(data);
  let added = 0, updated = 0;
  for (const v of data.videos) {
    if (!isObj(v) || !v.ytId) continue;
    v.done ??= {};
    v.notes ??= {};
    v.chapters ??= [];
    v.id ??= 'v' + v.ytId;
    const have = store.videos.find((x) => x.id === v.id || x.ytId === v.ytId);
    if (!have) {
      store.videos.push(v as any);
      added++;
      continue;
    }
    updated++;
    const done = { ...have.done, ...v.done };
    const notes: Record<string, string> = { ...v.notes };
    for (const [k, n] of Object.entries(have.notes || {})) if (String(n || '').trim()) notes[k] = notes[k] && notes[k] !== n ? `${n}\n${notes[k]}` : n;
    const reach: Record<string, number> = { ...(v.reach || {}) };
    for (const [k, r] of Object.entries(have.reach || {})) reach[k] = Math.max(+r || 0, +reach[k] || 0);
    const rate = { ...(v.rate || {}), ...(have.rate || {}) };
    const keep: Record<string, any> = { id: have.id, done, notes, reach, rate, chapters: v.chapters.length ? v.chapters : have.chapters };
    for (const f of ['stars', 'rev']) if (v[f] || have[f]) keep[f] = { ...(v[f] || {}), ...(have[f] || {}) }; // a review under way here keeps its progress
    // ❓ confusing moments: yours stay as they are, and the backup's new ones are added (marks without an id: by their time)
    const doubts: any[] = Array.isArray(have.doubts) ? [...have.doubts] : [];
    const seen = (d: any) => doubts.some((z) => isObj(z) && (d.id ? z.id === d.id : !z.id && z.t === d.t));
    for (const d of Array.isArray(v.doubts) ? v.doubts : []) if (isObj(d) && !seen(d)) doubts.push(d);
    if (doubts.length || 'doubts' in have || 'doubts' in v) keep.doubts = doubts;
    Object.assign(have, v, keep);
  }
  for (const c of data.courses || []) {
    if (!isObj(c) || !c.id || !Array.isArray(c.order)) continue;
    const i = store.courses.findIndex((x) => x.id === c.id);
    if (i < 0) store.courses.push(c as any);
    else store.courses[i] = { ...store.courses[i], ...c };
  }
  if (isObj(data.settings)) Object.assign(store.settings, data.settings);
  for (const [k, x] of Object.entries<any>(data.stats || {})) {
    if (!isObj(x)) continue;
    const m: any = store.stats[k] || { s: 0, c: 0 };
    const merged: any = { ...m };
    for (const f of ['s', 'c', 'x', 'ss']) if (f in x || f in m) merged[f] = Math.max(+m[f] || 0, +x[f] || 0);
    for (const f of ['o', 'p', 'sk'])
      if (isObj(x[f]) || isObj(m[f])) {
        const d: any = { ...(m[f] || {}) };
        for (const [kk, vv] of Object.entries<any>(x[f] || {})) d[kk] = Math.max(+d[kk] || 0, +vv || 0);
        merged[f] = d;
      }
    store.stats[k] = merged;
  }
  if (Array.isArray(data.blk)) {
    const seen = new Set<string>(), out: any[] = [];
    for (const b of [...(store.blk || []), ...data.blk]) {
      if (!Array.isArray(b) || b.length < 3) continue;
      const key = `${Math.round(b[0] / 1000)}|${Math.round(b[1] / 1000)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(b);
    }
    store.blk = out.sort((a, b) => a[0] - b[0]).slice(-1000);
  }
  if (Array.isArray(data.cards)) {
    const ids = new Set((store.cards || []).map((c: any) => c?.id));
    store.cards = [...(store.cards || []), ...data.cards.filter((c: any) => isObj(c) && !ids.has(c.id))];
  }
  if (Array.isArray(data.hours)) store.hours = data.hours.map((b: any, i: number) => Math.max(+(store.hours?.[i] || 0), +b || 0));
  for (const k of ['transcripts', 'docData', 'docs']) if (k in data) store[k] = data[k];
  if (isObj(data.py)) {
    const py = data.py, mine = (store.py ??= {});
    for (const name of ['sessions', 'todos', 'ddays']) {
      const ids = new Set((mine[name] || []).filter(isObj).map((x: any) => x.id));
      const got = (py[name] || []).filter((x: any) => isObj(x) && x.id && !ids.has(x.id));
      if (got.length) mine[name] = [...(mine[name] || []), ...got];
    }
    mine.plans = { ...(mine.plans || {}), ...(py.plans || {}) };
    for (const [k, v] of Object.entries(py)) if (!(k in mine) && !['account', 'material'].includes(k)) mine[k] = v;
    const mat = py.material;
    if (isObj(mat)) {
      const hc = new Set(store.courses.map((c) => c.id));
      store.courses.push(...(mat.courses || []).filter((c: any) => isObj(c) && !hc.has(c.id)));
      const hv = new Set(store.videos.map((v) => v.id));
      for (const v of mat.videos || []) if (isObj(v) && v.id && !hv.has(v.id)) store.videos.push({ done: {}, notes: {}, chapters: [], ...v } as any);
    }
  }
  ensure(store);
  return { added, updated };
}
