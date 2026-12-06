// The 🧭 coach makes exactly the plan the Streamlit app makes: fixtures/coach.json holds what chapterbox/coach works out in
// 22 situations (fixtures/coach_fixture.py makes it), and every piece of it is checked here.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as C from '../lib/coach';
import { ensure, fmtClock, fmtMin, ownerKey, owners, studyClock, type Store } from '../lib/model';
import { pySum, roundHalfEven, shortHash, stableJson } from '../lib/py';
import FX from './fixtures/coach.json';

const fx = FX as any;

function storeOf(sc: any): Store {
  const s: any = structuredClone(fx.seed);
  const p = structuredClone(sc.store);
  for (const [k, v] of Object.entries(p)) if (k !== 'videos') s[k] = v;
  if (p.videos) {
    for (const [i, v] of Object.entries(p.videos.changed)) s.videos[+i] = v;
    s.videos.push(...p.videos.added);
  }
  return ensure(s);
}

type VI = Map<string, number>;
const unitRow = (vi: VI, u: C.Unit) => [vi.get(u.v.id), u.c.key, u.from, u.vlen, u.len, u.pace, u.atomic, u.est, u.cut, u.d];
const rawRow = (vi: VI, x: C.Raw) => [
  x.a, x.b, x.s ? x.s.key : null, !!x.rev, !!x.prac, !!x.self, x.len, x.units.map((u) => [vi.get(u.v.id), u.c.key, u.from, u.vlen, u.len, u.cut, u.est]),
];
const packedRow = (vi: VI, x: C.Session) => [
  x.a, x.b, x.s, x.rev, x.prac, x.self ?? false, x.len, x.units.map((u) => [vi.get(u.vid) ?? u.vid, u.key, u.from, u.to, u.vlen, u.len, u.cut, u.est]),
];
const fingerprint = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);
function simOf(vi: VI, r: C.Sim, full: boolean) {
  const days = r.days.map((d) => [d.k, d.off, d.target, d.free, d.room, d.alloc, d.sessions.map((x) => rawRow(vi, x))]);
  return {
    days: full ? days : days.slice(0, 7), n: days.length, hash: fingerprint(days),
    subs: r.subs.map((x) => [x.key, x.finish, x.total, x.vtotal, x.studyDays, x.rem, x.L]),
  };
}
// session ids are random: name sessions by their place in today's plan
const msgRows = (ms: C.Msg[], t: C.Today) =>
  ms.map((m) => [m.icon, m.text, m.acts.map(([a, act]) => [a, act.startsWith('go:') ? `go:#${t.sessions.findIndex((x) => x.id === act.slice(3))}` : act]), m.w]);

describe('the coach plans exactly like the Streamlit app', () => {
  for (const [name, sc] of Object.entries<any>(fx.scenarios)) {
    it(name, () => {
      const s = storeOf(sc);
      const when = new Date(sc.when);
      const vi: VI = new Map(s.videos.map((v, i) => [v.id, i]));
      const cfg = C.cfgOf(s);
      expect(cfg).toEqual(sc.cfg);
      const [k, now] = studyClock(s, when);
      expect([k, now]).toEqual(sc.clock);
      for (const o of owners(s)) expect(C.subOf(s, cfg, o), ownerKey(o)).toEqual(sc.subs[ownerKey(o)]);
      Object.entries<any>(sc.days).forEach(([d, want], i) => {
        expect(C.dayHours(s, d), d).toEqual(want.hours);
        expect(C.busyOn(s, d), d).toEqual(want.busy);
        expect(C.freeSlots(s, d), d).toEqual(want.free);
        expect(C.targetMin(s, cfg, d), d).toBe(want.target);
        expect(C.dayInfo(s, cfg, d, i === 0 ? now : null), d).toEqual(want.info);
      });
      if (sc.units)
        for (const o of owners(s)) expect(C.unitsFor(s, o, C.subOf(s, cfg, o), cfg).map((u) => unitRow(vi, u)), ownerKey(o)).toEqual(sc.units[ownerKey(o)]);
      expect(C.revMap(s, cfg, k)).toEqual(sc.rev_map);
      const everything = !!sc.ics;
      expect(simOf(vi, C.simulate(s, cfg, k, { nowMin: now }), everything)).toEqual(sc.sim);
      const lv = C.energyToday(s, k);
      expect(simOf(vi, C.simulate(s, cfg, k, { days: 1, nowMin: now, energy: C.ENERGY[lv].f, lv }), true)).toEqual(sc.sim_today);

      const t = C.todayPlan(s, when);
      const plan = s.py!.plans[k];
      expect({
        lv: t.lv, made: t.made, sessions: t.sessions.map((x) => packedRow(vi, x)), early: t.early.map((x) => packedRow(vi, x)),
        plan: { plan: plan.plan, target: plan.target, sessions: plan.sessions.map((x: any) => [x.a, x.b, x.s, x.len, x.rev, x.prac, x.self]) },
      }).toEqual(sc.today);
      const f = C.future(s, t);
      expect(simOf(vi, f, everything)).toEqual(sc.future);
      const st = C.status(s, t, f);
      expect(st.map((x) => [x.key, x.left, x.vleft, x.finish, x.done, x.due, x.late, x.tight])).toEqual(sc.status);
      expect(msgRows(C.messages(s, t, f, now), t)).toEqual(sc.messages);
      const fc = { subjects: Object.fromEntries(st.map((x, i) => [x.key, { p_on_time: i % 2 ? 0.42 : 0.9 }])) };
      expect(msgRows(C.messages(s, t, f, now, fc), t)).toEqual(sc.messages_fc);
      const days = C.daysFrom(s, t, f, sc.full ? 7 : 2);
      expect(C.weekRows(s, days, k).map((r) => [r.Date, r.Day, r.Start, r.End, r.Subject, r['What to study'], r.Video, r['Study time'], r._video_s, r._study_s, r._key]))
        .toEqual(sc.week);
      if (sc.ics) {
        const [text, n] = C.ics(s, days, now, { k });
        const stamp = (x: string) => x.replace(/DTSTAMP:\d{8}T\d{6}Z/g, 'DTSTAMP:-');
        expect([stamp(text), n]).toEqual([stamp(sc.ics[0]), sc.ics[1]]);
      }
      expect(t.sessions.map((x) => C.sessionState(s, x, t, now))).toEqual(sc.states);
      expect(t.sessions.map((x) => [C.sessionName(s, x), C.sessionWhat(s, x, k)])).toEqual(sc.names);
      if (sc.ideas) expect(C.selfIdeas(s, k).map((i) => [i.icon, i.text, i.short, i.what])).toEqual(sc.ideas);
      if (sc.fix) {
        const r = C.fixOptions(s, sc.fix.key, when);
        expect({ key: sc.fix.key, finish: r.finish, due: r.due, options: r.options.map((o) => [o.label, o.finish, o.ok, o.others, o.coach]) }).toEqual(sc.fix);
      }
    });
  }
});

describe('settings and small pieces', () => {
  it('reads settings the way the Python app does, however they were written', () => {
    for (const [c, want, sub1, sub2] of fx.cfg_cases) {
      const cfg = C.cfgOf({ settings: {} } as Store, c);
      expect(cfg).toEqual(want);
      const o: any = { id: 'x', title: 'X', order: [], plan: { pace: 1.25 } };
      expect(C.subOf({ settings: { pace: 2.0 } } as unknown as Store, cfg, o)).toEqual(sub1);
      expect(C.subOf({ settings: {} } as unknown as Store, cfg, { ...o, plan: {} })).toEqual(sub2);
    }
  });
  it('finds the best start time like counting minute by minute', () => {
    for (const [slots, pref, need, w, want] of fx.best_start) expect(C.bestStart(slots, pref, need, w), JSON.stringify([slots, pref, need])).toBe(want);
  });
  it('writes clock times and minutes the same way', () => {
    for (const [m, want] of fx.fmt.clock) expect(fmtClock(m)).toBe(want);
    for (const [m, want] of fx.fmt.min) expect(fmtMin(m)).toBe(want);
  });
  it('rounds and adds like Python', () => {
    expect([0.5, 1.5, 2.5, 7.5, 22.5, 3.4, 3.6, -0.5, -1.5, 2.5000000001, 2.4999999999].map(roundHalfEven)).toEqual([0, 2, 2, 8, 22, 3, 4, 0, -2, 3, 2]);
    expect(pySum([0.1, 0.2, 0.3])).toBe(0.6); // Python 3.12+: 0.6 (plain adding gives 0.6000000000000001)
    expect(pySum([1, 2, 3])).toBe(6);
    expect(pySum([])).toBe(0);
  });
  it('fingerprints the same data the same way, whatever the order of its keys', () => {
    expect(stableJson({ b: 1, a: [1, { d: 2, c: null }] })).toBe('{"a":[1,{"c":null,"d":2}],"b":1}');
    expect(shortHash(stableJson({ b: 1, a: 2 }))).toBe(shortHash(stableJson({ a: 2, b: 1 })));
    expect(shortHash('x')).not.toBe(shortHash('y'));
    expect(shortHash('x')).toMatch(/^[0-9a-f]{12}$/);
  });
});

describe("today's plan", () => {
  const base = () => storeOf(fx.scenarios.college_morning);
  const when = new Date(fx.scenarios.college_morning.when);
  it('stays the same until something changes, and is planned again when a setting does', () => {
    const s = base();
    const a = structuredClone(C.todayPlan(s, when).sessions);
    const later = new Date(when.getTime() + 20 * 60_000);
    expect(C.todayPlan(s, later).sessions).toEqual(a);
    s.settings.coach.days[1] = 60; // a smaller Monday target: today is planned again
    const c = C.todayPlan(s, later).sessions;
    expect(pySum(c.map((x) => x.len))).toBeLessThanOrEqual(60 * 60 + 300);
  });
  it('keeps what you did ahead of time out of the clock', () => {
    const s = base();
    const t = C.todayPlan(s, when);
    const later = t.sessions.find((x) => x.a > 17 * 60 && x.units.length)!;
    for (const u of later.units) s.videos.find((v) => v.id === u.vid)!.done[u.key] = true;
    const t2 = C.todayPlan(s, new Date(when.getTime() + 5 * 60_000), null, true);
    expect(t2.early.some((x) => x.id === later.id)).toBe(true);
    for (let i = 1; i < t2.sessions.length; i++) expect(t2.sessions[i - 1].b).toBeLessThanOrEqual(t2.sessions[i].a);
  });
  it('keeps only 120 days of plan history', () => {
    const s = base();
    s.py = { ...(s.py || {}), plans: { '2026-01-01': { plan: 1 }, '2026-11-30': { plan: 2 } } };
    C.todayPlan(s, when);
    expect(Object.keys(s.py.plans).sort()).toEqual(['2026-11-30', '2026-12-07']);
  });
});
