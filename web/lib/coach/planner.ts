// 🧭 The planner: the work left in each subject as parts that fit, each day filled on the clock, day after day from what
// is really left; today's plan (kept steady) and the days after it; where each subject stands.
// Ported from chapterbox/coach/planner.py: the same rules, the same arithmetic, so both apps make the same plan.
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  addDays, dayDiff, findPart, findVideo, ownerKey, ownerOf, owners, orderItems, partLen, reachOf, remainingItems, ruleDifficulty, studyClock,
  type Owner, type Part, type Store, type Video,
} from '../model';
import { pySum, roundHalfEven, shortHash, stableJson } from '../py';
import { watchedOnly } from '../practice';
import {
  ENERGY, PRIO, cal, cfgOf, dayInfo, fitCap, subOf, targetMin, type Brain, type Cfg, type DayInfo, type Level, type Sub,
} from './schedule';

// ---------------- the work left in a subject, as parts the timetable can place ----------------
/** A part of a lecture to study in one go: the video seconds from..from+vlen, len seconds of study (video × pace). */
export type Unit = {
  key: string; v: Video; c: Part; li: number; from: number; vlen: number; len: number; pace: number; atomic: boolean; est: boolean;
  cut: boolean; d: number; fail: number;
};
/** A subject while it is being planned. */
export type Subj = {
  o: Owner; key: string; sub: Sub; q: Unit[]; rem: number; total: number; vtotal: number; L: number; credit: number;
  finish: string | null; studyDays: number; ahead?: number[]; crit?: boolean; lost?: boolean; must?: number; share?: number;
};
export type Diff = (v: Video, c: Part) => number;

export function makeDiff(s: Store, brain: Brain | null = null): Diff {
  const cache = new Map<string, Record<string, number>>();
  return (v, c) => {
    if (brain) return brain.difficulty(s, v, c);
    const o = ownerOf(s, v), k = ownerKey(o);
    if (!cache.has(k)) cache.set(k, ruleDifficulty(s, o));
    return cache.get(k)![`${v.id}:${c.key}`] ?? 2.5;
  };
}

export function splitUnit(u: Unit, n: number): Unit[] {
  const out: Unit[] = [];
  for (let i = 0; i < n; i++) {
    const a = u.from + roundHalfEven((u.vlen * i) / n);
    const b = i === n - 1 ? u.from + u.vlen : u.from + roundHalfEven((u.vlen * (i + 1)) / n);
    out.push({ ...u, from: a, vlen: b - a, len: Math.max(60, roundHalfEven((b - a) * u.pace)), atomic: false, cut: true, fail: 0 });
  }
  return out;
}

export function unitsFor(
  s: Store, o: Owner, sub: Sub, cfg: Cfg, reserved: Record<string, number> | null = null, brain: Brain | null = null, diff: Diff | null = null,
): Unit[] {
  const df = diff || makeDiff(s, brain);
  const blockS = cfg.block * 60;
  const wholeS = Math.max(cfg.whole, cfg.block) * 60;
  const capV = sub.cap ? Math.max(600, sub.cap * 60 - sub.prac * 60) : 0;
  const partS = capV ? capV / Math.ceil(capV / blockS) : blockS; // parts that divide a daily limit evenly
  const key = ownerKey(o), out: Unit[] = [];
  const hasReserved = !!reserved && Object.keys(reserved).length > 0;
  for (const x of orderItems(s, o, remainingItems(s, o), sub.order, df)) {
    let frm = x.from, length = x.len;
    const r = hasReserved ? reserved![`${x.v.id}:${x.c.key}`] : undefined;
    if (r !== undefined && r !== null) {
      const end = frm + length;
      if (r >= end - 20) continue;
      if (r > frm) [length, frm] = [end - r, r];
    }
    const full = partLen(x.v, x.c) || 0;
    const d = df(x.v, x.c);
    const pace = brain && brain.usePace(cfg) ? brain.pace(key, sub.pace, d) : sub.pace;
    const u: Unit = {
      key, v: x.v, c: x.c, li: x.li, from: frm, vlen: length, len: Math.max(60, roundHalfEven(length * pace)), pace, atomic: x.atomic, est: x.est,
      cut: frm > 0.5 || (!!full && frm + length < full - 5), d, fail: 0,
    };
    const split = !u.est && (u.atomic ? u.len > wholeS : u.len > partS * 1.25);
    if (split) out.push(...splitUnit(u, Math.ceil(u.len / partS)));
    else out.push(u);
  }
  return out;
}

/** Spaced reviews and flashcards due on each date (what is known today), capped by your review time. */
export function revMap(s: Store, cfg: Cfg, today: string): Record<string, number> {
  const m = new Map<string, number>();
  if (!cfg.review) return {};
  const add = (k: string, secs: number) => m.set(k, (m.get(k) ?? 0) + secs);
  if (s.settings?.revise !== false) {
    for (const v of s.videos)
      for (const [key, r] of Object.entries<any>(v.rev || {})) {
        if (!r || !r.due || !v.done?.[key]) continue;
        const c = findPart(s, v, key);
        add(r.due < today ? today : r.due, Math.max(120, (c?.len || 600) / 2));
      }
  }
  const ids = new Set(s.videos.map((v) => v.id));
  for (const x of Array.isArray(s.cards) ? s.cards : [])
    if (x && typeof x === 'object' && x.due && ids.has(x.v)) add(x.due < today ? today : x.due, 12);
  const out: Record<string, number> = {};
  for (const [k, secs] of m) out[k] = Math.min(cfg.review * 60, Math.max(300, roundHalfEven(secs / 300) * 300));
  return out;
}

// ---------------- one day on the clock ----------------
/** A session as the planner places it: video parts of a subject, or practice, reviews, or self study. a/b in minutes. */
export type Raw = { s: Subj | null; units: Unit[]; a: number; b: number; len: number; rev?: boolean; prac?: boolean; self?: boolean };
type St = { i: number; credit: number; used: number; prac: boolean; must: number; share: number };
export type DayOpt = { rev?: number; self?: number; selfWhen?: string; lv?: string | null; pracDone?: Set<string> | null };
export type Filled = { sessions: Raw[]; st: Record<string, St>; placed: number };

export function fillDay(di: DayInfo, el: Subj[], cfg: Cfg, start: number, room: number, opt: DayOpt): Filled {
  const blockS = cfg.block * 60, brk = cfg.brk, lb = Math.max(cfg.brk, cfg.longBrk), every = cfg.longEvery;
  const up5 = (m: number) => Math.ceil(m / 5) * 5;
  const st: Record<string, St> = {};
  for (const s of el) st[s.key] = { i: 0, credit: s.credit, used: 0, prac: false, must: s.must ?? 0, share: Math.max(900, s.share ?? 0) };
  const lim = (s: Subj) => (s.sub.cap ? s.sub.cap * 66 : Infinity);
  const pracOf = (s: Subj) => (s.sub.prac && !(opt.pracDone && opt.pracDone.has(s.key)) ? s.sub.prac * 60 : 0);
  const limV = (s: Subj) => lim(s) - (st[s.key].prac ? 0 : pracOf(s));
  const direction = opt.lv === 'low' ? -1 : opt.lv === 'high' || cfg.hardFirst ? 1 : 0;
  const slots = di.slots.filter(([a, b]) => b - Math.max(a, start) >= 10).map(([a, b]) => [Math.max(a, start), b]);
  const out: Raw[] = [];
  let budget = room + 300, last: Subj | null = null, run = 0, end: number | null = null, streak = 0, need = 0;
  let rev = opt.rev || 0, pend: Subj | null = null, self = opt.self || 0;

  const put = (t: number, length: number, x: { s: Subj | null; units: Unit[]; rev?: boolean; prac?: boolean; self?: boolean }) => {
    const m = Math.ceil(length / 60);
    out.push({ ...x, a: t, b: t + m, len: length });
    end = t + m;
    streak += 1;
    need = every > 0 && streak % every === 0 ? lb : brk;
    budget -= length;
    return up5(end + need);
  };

  for (const [a, b] of slots) {
    let t = a;
    if (end !== null) {
      if (a - end >= lb) streak = 0;
      t = Math.max(a, end + need);
    }
    t = up5(t);
    for (let iter = 0; iter < 80; iter++) {
      const gap = (b - t) * 60;
      if (gap < 600 || budget < 600) break;
      if (rev && rev <= gap) {
        t = put(t, rev, { rev: true, s: null, units: [] });
        rev = 0;
        continue;
      }
      if (self && opt.selfWhen === 'first' && self <= gap) {
        // 📖 self study first thing; it has its own time: the lectures keep theirs
        const n = self;
        t = put(t, n, { self: true, s: null, units: [] });
        budget += n;
        self = 0;
        continue;
      }
      const p: Subj | null = pend;
      if (p !== null) {
        const plen = Math.min(p.sub.prac * 60, budget, lim(p) - st[p.key].used);
        if (plen < 600) pend = null;
        else if (plen <= gap) {
          const x = st[p.key];
          t = put(t, plen, { prac: true, s: p, units: [] });
          x.prac = true;
          x.used += plen;
          last = p;
          pend = null;
          continue;
        }
      }
      const cands = el.filter((s) => {
        const x = st[s.key];
        const u = x.i < s.q.length ? s.q[x.i] : null;
        return !(!u || u.len > gap || u.len > budget || (x.used && x.used + u.len > limV(s)));
      });
      if (!cands.length) break;
      let pool = cands.filter((s) => st[s.key].credit >= s.q[st[s.key].i].len * 0.5);
      if (!pool.length) pool = cands;
      const L: Subj | null = last;
      if (L !== null && run >= (L.crit ? 4 : 2) && cands.some((s) => s !== L)) {
        const other = pool.filter((s) => s !== L);
        pool = other.length ? other : cands.filter((s) => s !== L);
      }
      const early = out.filter((x) => !x.rev).length < 2;
      const score = (s: Subj) => {
        const x = st[s.key];
        return (
          (x.must > 60 ? 1000 : 0) + (s.crit ? 150 : 0) + 100 * Math.max(-1, Math.min(3, x.credit / x.share)) + PRIO[s.sub.prio] * 5 +
          (early && direction ? direction * (s.q[x.i].d - 2.5) * 25 : 0) - (s === L ? (s.crit ? 10 : 40) : 0)
        );
      };
      let s = pool[0], top = score(s);
      for (let j = 1; j < pool.length; j++) {
        const sc = score(pool[j]);
        if (sc > top) [s, top] = [pool[j], sc];
      }
      const x = st[s.key];
      const units = [s.q[x.i]];
      let length = units[0].len;
      x.i += 1;
      while (x.i < s.q.length) {
        const n = s.q[x.i];
        if (n.len < blockS * 0.8 && length + n.len <= Math.min(gap, blockS * 1.15, budget) && x.used + length + n.len <= limV(s)) {
          units.push(n);
          length += n.len;
          x.i += 1;
        } else break;
      }
      t = put(t, length, { s, units });
      x.credit -= length;
      x.used += length;
      x.must -= length;
      run = s === last ? run + 1 : 1;
      last = s;
      if (pracOf(s) && !x.prac) pend = s;
    }
  }
  if (self) {
    // 📖 self study after your lectures (or, if the day is full after them, in the latest free stretch)
    const n = self, m = Math.ceil(self / 60);
    const free: number[][] = [];
    const busy = out.map((x) => [x.a, x.b]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    for (const [a, b] of slots) {
      let t = a;
      for (const [x, y] of busy) {
        if (y <= t || x >= b) continue;
        if (x - brk > t) free.push([t, x - brk]);
        t = Math.max(t, y + brk);
      }
      if (t < b) free.push([t, b]);
    }
    const fits = free.filter(([a, b]) => b - up5(a) >= m).map(([a, b]) => [up5(a), b]);
    const ends = out.filter((x) => !x.rev).map((x) => x.b);
    const lastEnd = ends.length ? Math.max(...ends) : null;
    const after = fits.filter((f) => lastEnd === null || f[0] >= lastEnd);
    const pick = fits.length ? (after.length ? after[0] : fits[fits.length - 1]) : null;
    if (pick) {
      out.push({ self: true, s: null, units: [], a: pick[0], b: pick[0] + m, len: n });
      out.sort((p, q) => p.a - q.a);
    }
  }
  return { sessions: out, st, placed: pySum(out.map((x) => x.len)) };
}

/** Start at your start time; only when the day's work doesn't fit after it, start a little earlier (never more than needed). */
export function planDay(di: DayInfo, el: Subj[], cfg: Cfg, room: number, opt: DayOpt): Filled {
  let best = fillDay(di, el, cfg, di.pref, room, opt);
  const first = di.slots.length ? di.slots[0][0] : di.pref;
  const extra = (opt.rev || 0) + (opt.self || 0);
  if (room + extra - best.placed >= 900 && first < di.pref) {
    let s = di.pref - 15;
    while (s > first - 15) {
      const r = fillDay(di, el, cfg, Math.max(s, first), room, opt);
      if (r.placed >= best.placed + 600) best = r;
      if (room + extra - best.placed < 900) break;
      s -= 15;
    }
  }
  return best;
}

// ---------------- the planner: day by day, from what is really left ----------------
export type SimDay = { k: string; off: DayInfo['off']; target: number; free: number; sessions: Raw[]; room: number; alloc: Record<string, number> };
export type Sim = { start: string; days: SimDay[]; subs: Subj[] };
export type SimOpts = {
  days?: number; nowMin?: number | null; energy?: number; lv?: string | null; review?: number | null; pracDone?: Set<string> | null;
  reserved?: Record<string, number> | null; brain?: Brain | null; selfDone?: boolean;
};

export function simulate(s: Store, cfg: Cfg, start: string, opts: SimOpts = {}): Sim {
  const days = opts.days ?? 366, nowMin = opts.nowMin ?? null, energy = opts.energy ?? 1.0, brain = opts.brain ?? null;
  const diff = makeDiff(s, brain);
  const blockS = cfg.block * 60;
  const subs: Subj[] = [];
  for (const o of owners(s)) {
    const sub = subOf(s, cfg, o);
    if (!sub.on) continue;
    const q = unitsFor(s, o, sub, cfg, opts.reserved ?? null, brain, diff);
    const lens = q.slice(0, 15).map((u) => u.len / 60).sort((a, b) => a - b);
    const tot = pySum(q.map((u) => u.len));
    subs.push({
      o, key: ownerKey(o), sub, q, rem: tot, total: tot, vtotal: pySum(q.map((u) => u.vlen)),
      L: Math.max(5, lens.length ? lens[Math.floor(lens.length / 2)] : cfg.block), credit: 0, finish: null, studyDays: 0,
    });
  }
  const live = subs.filter((x) => x.q.length);
  const rv = revMap(s, cfg, start);
  const rvOf = (k: string) => rv[k] ?? 0;
  const infos = new Map<number, DayInfo>();
  const info = (i: number) => {
    let d = infos.get(i);
    if (!d) {
      d = dayInfo(s, cfg, addDays(start, i), i === 0 ? nowMin : null, i === 0 ? energy : 1.0, brain);
      infos.set(i, d);
    }
    return d;
  };
  const lim = (x: Subj) => (x.sub.cap ? x.sub.cap * 60 : Infinity);
  const limVid = (x: Subj) => (x.sub.cap ? Math.max(600, x.sub.cap * 60 - x.sub.prac * 60) : Infinity);
  /** 📖 The day's self-study block: its share of the day's study time (after reviews), at least 10 minutes or none. */
  const selfOf = (d: DayInfo, before = 0) => {
    if (d.off || !cfg.self || !cfg.selfDays.includes(d.dow)) return 0;
    const n = Math.min(cfg.self * 60, Math.max(0, Math.min(d.target, d.usable) - before));
    return n >= 600 ? n : 0;
  };
  const dayCap = (d: DayInfo) => (d.off ? 0 : Math.max(0, Math.min(d.target, d.usable) - rvOf(d.k) - selfOf(d, rvOf(d.k))));
  const subCap = (x: Subj, d: DayInfo) => (x.sub.days.includes(d.dow) ? Math.min(limVid(x), dayCap(d), fitCap(d, x.L, cfg)) : 0);
  for (const x of live) {
    // study time each deadline subject can still get before its deadline (looking ahead even when planning one day)
    if (!x.sub.due || x.sub.due < start) continue;
    const n = Math.min(400, dayDiff(start, x.sub.due) + 1);
    const a: number[] = [];
    for (let i = 0; i < n; i++) a.push(subCap(x, info(i)));
    for (let i = a.length - 2; i >= 0; i--) a[i] += a[i + 1];
    x.ahead = a;
  }
  const roomy = (x: Subj, i: number) => {
    let m = 0;
    for (let j = i; j < i + 14; j++) {
      const d = info(j);
      if (x.sub.days.includes(d.dow) && dayCap(d) >= 600)
        m = Math.max(m, Math.min(d.maxSlot * 60, dayCap(d), x.sub.cap ? x.sub.cap * 66 : Infinity));
    }
    return m;
  };
  const out: SimDay[] = [];
  let i = 0;
  const horizon = cfg.self ? Math.min(days, 14) : 0; // self study goes on after the courses are done: plan two weeks of it
  while (i < days && (live.some((x) => x.q.length) || i < horizon)) {
    const di = info(i);
    const day: SimDay = { k: di.k, off: di.off, target: di.target, free: di.usable, sessions: [], room: 0, alloc: {} };
    out.push(day);
    const i0 = i;
    i += 1;
    if (di.off || !di.slots.length) continue;
    const revLen = i0 === 0 && opts.review !== undefined && opts.review !== null ? opts.review : rvOf(di.k);
    let room0 = Math.min(di.target, di.usable);
    const revS = revLen && room0 >= revLen + 900 ? revLen : 0;
    room0 -= revS;
    const selfS = i0 === 0 && opts.selfDone ? 0 : selfOf(di, revS);
    room0 -= selfS;
    if (room0 < 600 && !revS && !selfS) continue;
    const el = room0 >= 600 ? live.filter((x) => x.q.length && x.sub.days.includes(di.dow)) : [];
    for (const x of el) {
      // a part too long for every free stretch of the next two weeks is cut into parts that fit
      const u = x.q[0], fit = roomy(x, i0);
      if (u && fit >= 600 && u.len > fit + 120) x.q.splice(0, 1, ...splitUnit(u, Math.ceil(u.len / Math.max(600, Math.min(blockS, fit)))));
    }
    // 1. deadlines: what must happen today, then earliest deadline first at its steady pace
    const alloc: Record<string, number> = {};
    for (const x of el) alloc[x.key] = 0;
    let free = room0;
    for (const x of el) {
      x.crit = x.lost = false;
      x.must = 0;
    }
    const dues = el.filter((x) => x.sub.due).sort((a, b) => (a.sub.due < b.sub.due ? -1 : a.sub.due > b.sub.due ? 1 : 0));
    const topOf: Record<string, number> = {}, rhoOf: Record<string, number> = {};
    for (const x of dues) {
      const mine = Math.min(subCap(x, di), room0, x.rem);
      const past = x.sub.due < di.k;
      const ahead = past ? 0 : x.ahead?.length && i0 < x.ahead.length ? x.ahead[i0] : 0;
      const rho = ahead > 0 ? x.rem / (ahead * 0.9) : 2;
      x.crit = rho >= 0.85;
      x.lost = rho >= 1;
      topOf[x.key] = x.lost ? Math.min(mine, room0 * 0.6) : mine;
      rhoOf[x.key] = rho;
      const later = past || !x.ahead?.length ? 0 : (i0 + 1 < x.ahead.length ? x.ahead[i0 + 1] : 0) * 0.85;
      const must = Math.max(0, Math.min(topOf[x.key], x.rem - later));
      const q = Math.min(must, free);
      alloc[x.key] = q;
      free -= q;
      x.must = q;
    }
    for (const x of dues) {
      const want = x.lost ? topOf[x.key] : Math.min(topOf[x.key], Math.ceil(rhoOf[x.key] * Math.min(subCap(x, di), room0) * 1.1));
      const g = Math.max(0, Math.min(want - alloc[x.key], free));
      alloc[x.key] += g;
      free -= g;
    }
    for (const x of dues)
      if (x.crit && free > 0) {
        const g = Math.max(0, Math.min(topOf[x.key] - alloc[x.key], free));
        alloc[x.key] += g;
        free -= g;
      }
    // 2. what is left is shared by priority, never past a daily limit
    const open = (x: Subj) => lim(x) - alloc[x.key] > 30 && x.rem - alloc[x.key] > 30;
    let pool = el.filter(open);
    for (let r = 0; r < 8; r++) {
      if (free <= 60 || !pool.length) break;
      const W = pySum(pool.map((x) => PRIO[x.sub.prio]));
      let used = 0;
      for (const x of pool) {
        const give = Math.min((free * PRIO[x.sub.prio]) / W, lim(x) - alloc[x.key], x.rem - alloc[x.key]);
        alloc[x.key] += give;
        used += give;
      }
      free -= used;
      if (used < 1) break;
      pool = pool.filter(open);
    }
    // 3. shares become owed time (saved up, so small subjects still come up every few days)
    for (const x of el) {
      const a = alloc[x.key];
      x.share = a;
      x.credit = Math.max(-2 * blockS, Math.min(x.credit + a, Math.max(1.5 * a, (x.q.length ? x.q[0].len : 0) + a, 1800)));
    }
    // 4. on the clock
    const r = planDay(di, el, cfg, room0, {
      rev: revS, self: selfS, selfWhen: cfg.selfWhen, lv: i0 === 0 ? opts.lv ?? null : null, pracDone: i0 === 0 ? opts.pracDone ?? null : null,
    });
    day.sessions = r.sessions;
    day.room = room0;
    day.alloc = Object.fromEntries(Object.entries(alloc).map(([k, v]) => [k, roundHalfEven(v)]));
    for (const x of el) {
      const y = r.st[x.key];
      if (y.i) {
        const took = x.q.splice(0, y.i);
        x.rem -= pySum(took.map((u) => u.len));
      }
      x.credit = y.credit;
      if (y.used) x.studyDays += 1;
      if (!x.q.length && !x.finish) x.finish = di.k;
    }
  }
  return { start, days: out, subs };
}

// ---------------- today (kept steady) and the days after it ----------------
/** A planned part as it is kept in your data. from/to: seconds into the part. */
export type PUnit = { vid: string; key: string; from: number; to: number; vlen: number; len: number; cut: boolean; est: boolean };
/** A session as it is kept in your data (py.today) and shown: a/b in minutes after midnight, s the subject's key. */
export type Session = { id: string; a: number; b: number; s: string | null; prac: boolean; rev: boolean; self: boolean; len: number; units: PUnit[] };
export type Today = {
  date: string; sig: string; made: number; lv: Level; sessions: Session[]; early: Session[]; marks: Record<string, any>; [k: string]: any;
};

export function pack(x: Raw, sid: string): Session {
  return {
    id: sid, a: x.a, b: x.b, s: x.s ? x.s.key : null, prac: !!x.prac, rev: !!x.rev, self: !!x.self, len: x.len,
    units: (x.units || []).map((u) => ({
      vid: u.v.id, key: u.c.key, from: roundHalfEven(u.from), to: roundHalfEven(u.from + u.vlen), vlen: roundHalfEven(u.vlen), len: u.len,
      cut: !!u.cut, est: !!u.est,
    })),
  };
}

export function unitDone(s: Store, u: PUnit): boolean {
  const v = findVideo(s, u.vid);
  if (!v) return true;
  if (v.done?.[u.key]) return true;
  const c = findPart(s, v, u.key);
  if (!c) return true;
  if (watchedOnly(s, v, c)) return true; // the video is watched; only its 🧩 practice task is left (that's on Watch)
  return !!u.cut && reachOf(v, c) >= u.to - 5;
}

/** A session whose lectures were all deleted (it isn't 'done', it's gone). */
export const removed = (s: Store, x: Session) => !!x.units?.length && !x.units.some((u) => findVideo(s, u.vid));

export function sessionDone(s: Store, x: Session, today: Today | null | undefined): boolean {
  if (x.prac || x.rev || x.self) return !!today?.marks?.[x.id];
  return !!x.units?.length && x.units.every((u) => unitDone(s, u));
}

export function energyToday(s: Store, k: string): Level {
  const e = s.py?.energy || {};
  return e.d === k && Object.hasOwn(ENERGY, e.l) ? e.l : 'med';
}

/** A fingerprint of everything today's plan depends on besides your progress: when it changes, today is planned again. */
export function daySig(s: Store, k: string): string {
  const c = cal(s);
  return shortHash(stableJson([
    s.settings?.coach ?? null, energyToday(s, k), !!s.settings?.offDays?.[k], s.settings?.dayEdit?.[k] ?? null, c.from, c.to, c.rules, c.meals,
    c.buf, s.settings?.sleep ?? null,
  ]));
}

/** Today's plan, made once and then kept steady; it changes only when your settings or the day change (or you re-plan).
 *  It is kept in your data (py.today, and py.plans for the history), so this changes the store: call it inside a save. */
export function todayPlan(s: Store, clock: Date = new Date(), brain: Brain | null = null, force = false): Today {
  const [k, now] = studyClock(s, clock);
  const py = (s.py ??= {});
  let t: Today | undefined = py.today;
  const sig = daySig(s, k);
  if (force || !t || t.date !== k || t.sig !== sig) {
    const prev = t && t.date === k ? t : null;
    const keep = (prev?.sessions || []).filter((x) => sessionDone(s, x, prev) && !removed(s, x));
    const past = keep.filter((x) => x.b <= now + 1);
    // done ahead of time: that time is free again
    const early = [...(prev?.early || []).filter((x) => !removed(s, x)), ...keep.filter((x) => x.b > now + 1)];
    const cfg = cfgOf(s);
    const lv = energyToday(s, k);
    const both = [...keep, ...early];
    const r = simulate(s, cfg, k, {
      days: 1, nowMin: now, energy: ENERGY[lv].f, lv, review: both.some((x) => x.rev) ? 0 : revMap(s, cfg, k)[k] ?? 0,
      pracDone: new Set(both.filter((x) => x.prac).map((x) => x.s as string)), brain, selfDone: both.some((x) => x.self),
    });
    const tag = shortHash(`${k}${now}${keep.length}${force}${clock.getTime()}`, 6);
    const fresh = (r.days.length ? r.days[0].sessions : []).map((x, i) => pack(x, `${tag}-${i}`));
    t = { date: k, sig, made: now, lv, sessions: [...past, ...fresh].sort((a, b) => a.a - b.a), early, marks: prev?.marks || {} };
    py.today = t;
    const plans = (py.plans ??= {});
    const planSecs = pySum([...t.sessions, ...early].map((x) => x.len));
    const old = plans[k] || {};
    plans[k] = {
      plan: force ? Math.max(planSecs, old.plan ?? 0) : planSecs, target: targetMin(s, cfg, k) * 60,
      sessions: t.sessions.map((x) => ({ id: x.id, a: x.a, b: x.b, s: x.s, len: x.len, rev: x.rev, prac: x.prac, self: x.self ?? false })),
    };
    const cutoff = addDays(k, -120);
    for (const d of Object.keys(plans)) if (d < cutoff) delete plans[d];
  }
  return t;
}

/** The days after today, planned from everything today's plan doesn't already hold. */
export function future(s: Store, t: Today, brain: Brain | null = null): Sim {
  const reserved: Record<string, number> = {};
  for (const x of t.sessions)
    if (!sessionDone(s, x, t))
      for (const u of x.units) {
        const key = `${u.vid}:${u.key}`;
        reserved[key] = Math.max(reserved[key] ?? 0, u.to);
      }
  return simulate(s, cfgOf(s), addDays(t.date, 1), { reserved, brain });
}

export type PlanDay = { k: string; today: boolean; off: 'off' | 'rest' | null; target: number; free: number | null; sessions: Session[] };
/** Today plus the next days, every session packed and with its clock times, from today's plan and the future. */
export function daysFrom(s: Store, t: Today, f: Sim, n: number): PlanDay[] {
  const cfg = cfgOf(s);
  const by = new Map(f.days.map((d) => [d.k, d]));
  const out: PlanDay[] = [];
  for (let i = 0; i < n; i++) {
    const k = addDays(t.date, i);
    const d = by.get(k);
    const tg = targetMin(s, cfg, k) * 60;
    const off = s.settings?.offDays?.[k] ? 'off' : !tg ? 'rest' : null;
    out.push({
      k, today: i === 0, off, target: tg, free: d ? d.free : null,
      sessions: i === 0 ? t.sessions : d ? d.sessions.map((x, j) => pack(x, `${k}-${j}`)) : [],
    });
  }
  return out;
}

export type Status = {
  o: Owner; key: string; title: string; sub: Sub; left: number; vleft: number; finish: string | null; done: boolean; due: string; late: boolean; tight: boolean;
};
/** Each subject: what's left, when it finishes and whether its deadline holds. */
export function status(s: Store, t: Today, f: Sim): Status[] {
  const k = t.date;
  const tl: Record<string, number> = {}, tv: Record<string, number> = {};
  for (const x of t.sessions)
    if (x.s && !x.prac && !sessionDone(s, x, t)) {
      // lecture study left (practice isn't progress)
      tl[x.s] = (tl[x.s] ?? 0) + x.len;
      tv[x.s] = (tv[x.s] ?? 0) + pySum(x.units.filter((u) => !unitDone(s, u)).map((u) => u.vlen));
    }
  return f.subs.map((x) => {
    const left = x.total + (tl[x.key] ?? 0), vleft = x.vtotal + (tv[x.key] ?? 0);
    const done = left <= 0;
    const finish = x.total > 0 ? x.finish : tl[x.key] ? k : null;
    const due = x.sub.due;
    const late = !!due && !done && (due < k || !finish || finish > due);
    const tight = !!due && !late && !done && !!finish && dayDiff(finish, due) <= 1;
    return { o: x.o, key: x.key, title: x.o.title, sub: x.sub, left, vleft, finish, done, due, late, tight };
  });
}
