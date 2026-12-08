// Starting and finishing the 🧭 coach's sessions, the coach's setup steps, its buttons and the weekly review do exactly
// what the Streamlit app does: fixtures/session.json holds what chapterbox/ui/state.py, coach_setup.py and weekly.py do
// in many situations (fixtures/session_fixture.py makes it), and each step is replayed here.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import { daysFrom, future, status, todayPlan } from '../lib/coach/planner';
import { coachOn } from '../lib/coach/schedule';
import {
  addBusy, busyToday, delBusy, followFree, moreTargets, pageFor, planIsCurrent, runHref, runRange, runWhat, scaleTargets, setEnergy, startFree,
  startSession, toggleDayOff,
} from '../lib/coach/session';
import { addRule, begin, collect, freeByDay, hm, problems, saveSetup, viewOf, type Draft } from '../lib/coach/setup';
import { subjectRows, taskRows } from '../lib/board';
import { ensure, findPart, played, setDone, studyClock, today, watched, type Store } from '../lib/model';
import { cancelRun, finishRun, logSelf, running, startSelf } from '../lib/selfstudy';
import { review, weekOf } from '../lib/weekly';
import FX from './fixtures/session.json';

const fx = FX as any;

function storeOf(c: any): Store {
  const s: any = structuredClone(fx.seed);
  const p = structuredClone(c.store);
  for (const [k, v] of Object.entries(p)) if (k !== 'videos') s[k] = v;
  if (p.videos) {
    for (const [i, v] of Object.entries(p.videos.changed)) s.videos[+i] = v;
    s.videos.push(...p.videos.added);
  }
  return ensure(s);
}

const keysOf = (a: any, b: any) => [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])].sort();
/** What changed: top-level parts that differ, 'py' by its own parts, videos by their place (like the fixture's delta). */
function delta(before: any, after: any) {
  const out: any = {};
  const same = (a: any, b: any) => isDeepStrictEqual(a ?? null, b ?? null); // (Python's get: missing is None)
  for (const k of keysOf(before, after)) if (k !== 'videos' && k !== 'py' && !same(before[k], after[k])) out[k] = after[k] ?? null;
  const bp = before.py || {}, ap = after.py || {};
  const py: any = {};
  for (const k of keysOf(bp, ap)) if (!same(bp[k], ap[k])) py[k] = ap[k] ?? null;
  if (Object.keys(py).length) out.py = py;
  const vids: any = {};
  after.videos.forEach((v: any, i: number) => {
    if (i >= before.videos.length || !isDeepStrictEqual(v, before.videos[i])) vids[i] = v;
  });
  if (Object.keys(vids).length) out.videos = vids;
  return out;
}

/** Session ids are random: today's sessions by their place, timers by their kind. */
function names(s: Store, x: any): any {
  const ids = new Map<string, string>();
  (s.py?.today?.sessions || []).forEach((y: any, i: number) => ids.set(y.id, `#${i}`));
  (s.py?.today?.early || []).forEach((y: any, i: number) => ids.has(y.id) || ids.set(y.id, `#e${i}`));
  const fix = (v: any): any => {
    if (typeof v === 'string') {
      if (ids.has(v)) return ids.get(v);
      for (const p of ['free-', 'self-', 'log-']) if (v.startsWith(p) && v.length === p.length + 8) return p + '#';
      return v;
    }
    if (Array.isArray(v)) return v.map(fix);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, y]) => [fix(k), fix(y)]));
    return v;
  };
  return fix(JSON.parse(JSON.stringify(x)));
}

/** Does a case's steps (as the pages would) and says what changed after each; the store and clock at the end. */
function play(c: any) {
  const s = storeOf(c);
  let clock = new Date(c.when);
  const before = structuredClone(s);
  const k = () => today(s, clock);
  const steps = c.ops.map((op: any[]) => {
    const t = s.py?.today;
    switch (op[0]) {
      case 'plan':
        todayPlan(s, clock, null, !!op[1]);
        break;
      case 'start':
        expect(startSession(s, t.sessions[op[1]].id, clock)).not.toBeNull();
        break;
      case 'free':
        startFree(s, s.videos[op[1]].id, op[2], clock);
        break;
      case 'self':
        startSelf(s, op[1], op[2], k(), { goal: op[3], vid: op[4] != null ? s.videos[op[4]].id : null, now: clock.getTime() / 1000 });
        break;
      case 'watch': { // the player got op[3] seconds into the part (playing on from op[4], if given)
        const v = s.videos[op[1]];
        watched(s, v, findPart(s, v, op[2])!, op[3], k(), op.length > 4 ? op[4] : undefined);
        break;
      }
      case 'played': // the video really played op[2] seconds of clock time
        played(s, s.videos[op[1]], op[2], k());
        break;
      case 'follow': // the Watch page moved on to another chapter while a chapter timer runs
        followFree(s, s.videos[op[1]].id, op[2]);
        break;
      case 'done': {
        const v = s.videos[op[1]];
        setDone(s, v, findPart(s, v, op[2])!, op[3], k());
        break;
      }
      case 'tick':
        s.videos[op[1]].done[op[2]] = true;
        break;
      case 'later':
        clock = new Date(clock.getTime() + op[1] * 60_000);
        break;
      case 'finish':
        finishRun(s, k(), { ...op[1], now: clock.getTime() / 1000 });
        break;
      case 'cancel':
        cancelRun(s);
        break;
      case 'oldrun': // a timer started by an older version, which didn't keep where the parts stood
        delete s.py!.run.start_reach;
        delete s.py!.run.already_done;
        break;
      case 'action': {
        const [cmd, arg] = String(op[1]).split(':');
        if (cmd === 'scale') scaleTargets(s, parseFloat(arg));
        else if (cmd === 'more') moreTargets(s, parseInt(arg, 10));
        else if (cmd === 'replan') todayPlan(s, clock, null, true);
        break;
      }
      case 'energy':
        setEnergy(s, k(), op[1]);
        break;
      case 'log':
        logSelf(s, op[1], op[2], op[3], op[4], op[5]);
        break;
      default:
        throw new Error(op[0]);
    }
    return names(s, delta(before, s));
  });
  return { s, clock, steps };
}
const replay = (c: any) => play(c).steps;

/** Today's plan keeps a fingerprint of the settings it was made from; each app makes its own kind (not compared). */
function nosig(x: any) {
  if (x?.py?.today?.sig) x.py.today.sig = '…';
  return x;
}

describe('sessions: starting, finishing, timers and the coach’s buttons do what the Streamlit app does', () => {
  for (const [name, c] of Object.entries<any>(fx.cases))
    it(name, () => {
      const got = replay(c);
      c.steps.forEach((want: any, i: number) => expect(nosig(got[i]), `${name}: after ${JSON.stringify(c.ops[i])}`).toEqual(nosig(structuredClone(want))));
    });
});

/** A change made on the setup steps, written the way the fixture writes it. */
function change(d: Draft, ch: Record<string, any>) {
  for (const [k, v] of Object.entries(ch)) {
    if (k === 'addRules') for (const r of v) addRule(d, r[0], r[1], r[2], r[3]);
    else if (k === 'dropRule') d.rules = d.rules.filter((_, j) => j !== v);
    else if (k === 'meal') Object.assign(d.meals.find((m) => m.t === v.t)!, { on: v.on, a: v.a, b: v.b });
    else if (k.startsWith('sub')) Object.assign(d.subs[+k.slice(3)], v);
    else (d as any)[k] = v;
  }
}

describe('⚙ the setup steps fill in and save what the Streamlit app’s do', () => {
  for (const [name, c] of Object.entries<any>(fx.setup))
    it(name, () => {
      const s = storeOf(c);
      const when = new Date(c.when);
      const k = today(s, when);
      const d = begin(s, k);
      if (c.change) change(d, c.change);
      const x = collect(s, d);
      expect(x).toEqual(c.collect);
      expect(freeByDay(viewOf(s, x), k)).toEqual(Object.fromEntries(Object.entries(c.free).map(([a, b]) => [+a, b])));
      expect(problems(d, x)).toEqual(c.problems);
      const before = structuredClone(s);
      const first = !coachOn(s);
      expect(saveSetup(s, x, when)).toBe(first ? '🧭 Your coach made your plan' : '💾 Saved. Your plan is updated');
      expect(first).toBe(c.first);
      expect(nosig(names(s, delta(before, s)))).toEqual(nosig(structuredClone(c.saved)));
      expect(planIsCurrent(s, when)).toBe(true);
    });

  it('hours and minutes', () => {
    expect([hm(0), hm(59.4), hm(59.6), hm(60), hm(125), hm(600.5)]).toEqual(['0m', '59m', '1h 00m', '1h 00m', '2h 05m', '10h 00m']);
  });
});

describe('🗓 the weekly review is the Streamlit app’s', () => {
  for (const [name, c] of Object.entries<any>(fx.weekly))
    it(name, () => {
      const s = storeOf(c);
      const when = new Date(c.when);
      const k = today(s, when);
      let r;
      if (c.coach && coachOn(s)) {
        const t = todayPlan(s, when);
        const f = future(s, t);
        r = review(s, k, daysFrom(s, t, f, 14), status(s, t, f));
      } else r = review(s, k);
      expect(JSON.parse(JSON.stringify(r))).toEqual(c.review);
    });

  it('weeks run Monday to Sunday', () => {
    expect(weekOf('2026-12-06')).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    expect(weekOf('2026-12-07')[0]).toBe('2026-12-07');
    expect(weekOf('2026-12-13')[6]).toBe('2026-12-13');
  });
});

describe("🏠 Home's board lists what the Streamlit app's does", () => {
  for (const [name, c] of Object.entries<any>(fx.board))
    it(name, () => {
      const { s, clock } = play(c);
      const [k, now] = studyClock(s, clock);
      const t = coachOn(s) ? todayPlan(s, clock) : null;
      const run = running(s);
      const got = names(s, { subjects: subjectRows(s, k, t, now, run), tasks: taskRows(s, k, t, now, run) });
      expect(got.subjects, `${name}: subjects`).toEqual(c.subjects);
      expect(got.tasks, `${name}: tasks`).toEqual(c.tasks);
    });
});

describe('the pieces the pages use', () => {
  const sc = fx.cases.lecture;
  it('a lecture session opens in the player, on its planned stretch', () => {
    const s = storeOf(sc);
    const when = new Date(sc.when);
    expect(planIsCurrent(s, when)).toBe(false);
    const t = todayPlan(s, when);
    expect(planIsCurrent(s, when)).toBe(true);
    const x = t.sessions.find((y) => y.units.some((u) => u.cut))!;
    const run = startSession(s, x.id, when)!;
    expect(running(s)).toBe(run);
    expect(pageFor(s, run)).toBe('watch');
    const u = x.units[0];
    const v = s.videos.find((y) => y.id === u.vid)!;
    expect(runHref(s, run)).toBe(`/watch?v=${v.id}&p=${findPart(s, v, u.key)!.idx}`);
    expect(runRange(run, u.vid, u.key)).toEqual({ from: u.from, to: u.to });
    expect(runRange(run, u.vid, 'nope')).toBeNull();
    expect(runWhat(s, run)).toContain(v.title.split(' ')[0]);
    // the plan's own copy of the session isn't changed by what the timer does
    run.units[0].to = -1;
    expect(t.sessions.find((y) => y.id === x.id)!.units[0].to).toBe(u.to);
  });

  it('a session that is gone from the plan does not start', () => {
    const s = storeOf(sc);
    expect(startSession(s, 'not-a-session', new Date(sc.when))).toBeNull();
    expect(running(s)).toBeNull();
  });

  it('practice, reviews, self study and your own material happen on 📖 Self study', () => {
    const s = storeOf(sc);
    expect(pageFor(s, { prac: true })).toBe('self');
    expect(pageFor(s, { rev: true })).toBe('self');
    expect(pageFor(s, { self: true })).toBe('self');
    expect(pageFor(s, { s: 'c:PLcs50' })).toBe('watch');
    expect(pageFor(s, null)).toBe('watch');
  });

  it('📅 something else today: added, checked and taken away', () => {
    const s = storeOf(sc);
    const k = '2026-12-08';
    expect(addBusy(s, k, 'Doctor', 600, 600)).toBe('The end should be after the start');
    expect(addBusy(s, k, 'Doctor', 1200, 600)).toBe('The end should be after the start'); // more than 12 hours past midnight
    expect(addBusy(s, k, 'Late class', 1200, 300)).toBeNull();
    delBusy(s, k, 0);
    expect(addBusy(s, k, '   ', 1380, 60)).toBeNull(); // past midnight
    expect(addBusy(s, k, 'A very long name for something that happens today indeed', 960, 1020)).toBeNull();
    expect(busyToday(s, k)).toEqual([{ t: '', a: 1380, b: 60 }, { t: 'A very long name for something that happ', a: 960, b: 1020 }]);
    delBusy(s, k, 0);
    delBusy(s, k, 5);
    expect(busyToday(s, k)).toHaveLength(1);
    delBusy(s, k, 0);
    expect(s.settings.dayEdit?.[k]).toBeUndefined();
  });

  it('🏖 a day off and back', () => {
    const s = storeOf(sc);
    expect(toggleDayOff(s, '2026-12-08')).toBe(true);
    expect(s.settings.offDays['2026-12-08']).toBe(true);
    expect(toggleDayOff(s, '2026-12-08')).toBe(false);
    expect('2026-12-08' in s.settings.offDays).toBe(false);
  });

  it('a timer for a chapter you time yourself', () => {
    const s = storeOf(sc);
    const v = s.videos[46];
    (v.reach ??= {})['300'] = 120.7;
    const run = startFree(s, v.id, '300', new Date(sc.when))!;
    expect(run.units).toEqual([{ vid: v.id, key: '300', from: 120, to: 1500, vlen: 1379, cut: false, est: false }]);
    expect(run.free).toBe(true);
    expect(run.start_reach).toEqual({ [`${v.id}:300`]: 120.7 });
    expect(runRange(run, v.id, '300')).toEqual({ from: 120, to: null });
    expect(startFree(s, 'nope', '0')).toBeNull();
  });
});
