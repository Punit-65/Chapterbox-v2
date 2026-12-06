// 🏠 Home's to-dos, 🎯 D-days, 📆 study calendar and ❓ confusing moments, checked against what the Streamlit app works out
// for the same data (fixtures/home.json, made by fixtures/home_fixture.py).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addDday, addDoubt, addTodo, calendarData, dayDiff, ddayRows, delDday, delTodo, dLabel, doubtNote, doubtsIn, fmtDay, level, monthView,
  myDdays, tickTodo, todosFor, validDay,
} from '@/lib/home';
import { ensure, parts, type Store } from '@/lib/model';

/* eslint-disable @typescript-eslint/no-explicit-any */
const FX: any = JSON.parse(readFileSync(path.join(import.meta.dirname, 'fixtures/home.json'), 'utf8'));
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const backup = (): Store => ensure(JSON.parse(readFileSync(path.join(import.meta.dirname, '../../tests/data/website_backup.json'), 'utf8')));
const NOW_MS = 1_796_544_000_000;

function prepare(coach: boolean, hmOpen: boolean | null): Store {
  const s = backup(), x = FX.home_setup;
  (s.py ??= {}).ddays = clone(x.ddays);
  s.settings.coach.on = coach;
  s.settings.coach.subjects = clone(x.subjects);
  for (const k of ['offDays', 'dayEdit', 'goal']) s.settings[k] = clone(x[k]);
  s.settings.hmOpen = hmOpen;
  Object.assign(s.stats, clone(x.stats));
  return s;
}

describe('your own to-dos', () => {
  it("today's list: today's, older ones not done yet, and ones ticked today", () => {
    for (const c of FX.todos_for) expect(todosFor({ py: { todos: clone(c.todos) } } as any, c.k).map((x) => x.id), c.k).toEqual(c.ids);
  });
  it('adding one: spaces tidied, 140 characters at most, a subject only if it exists, old finished ones forgotten', () => {
    const b = backup();
    for (const c of FX.add_todo) {
      const s: any = { videos: b.videos, courses: b.courses, py: { todos: [
        { id: 'old1', text: 'done 61 days ago', day: '2026-10-01', done: true, doneOn: '2026-10-05' },
        { id: 'old2', text: 'done 60 days ago', day: '2026-10-01', done: true, doneOn: '2026-10-07' },
        { id: 'old3', text: 'not done, old', day: '2026-09-01', done: false },
        { id: 'old4', text: 'done, no doneOn', day: '2026-09-01', done: true },
      ] } };
      const x = addTodo(s, c.text, c.key, '2026-12-06', NOW_MS);
      if (c.got === null) expect(x, JSON.stringify(c.text)).toBeNull();
      else {
        const { id, ...rest } = x!;
        expect(rest).toEqual(c.got);
        expect(id).toMatch(/^td[0-9a-z]{13}$/);
      }
      expect(s.py.todos.filter((y: any) => y !== x).map((y: any) => y.id)).toEqual(c.left);
    }
  });
  it('ticking and unticking', () => {
    const s: any = { py: { todos: [{ id: 'a', text: 'A', day: '2026-12-05', done: false }] } };
    FX.tick_todo.forEach((want: any, i: number) => {
      tickTodo(s, 'a', ['2026-12-06', '2026-12-06', '2026-12-07'][i]);
      expect(s.py.todos[0]).toEqual(want);
    });
    expect(tickTodo(s, 'nope', '2026-12-07')).toBeNull();
    expect(delTodo(s, 'a')).toBe(true);
    expect(delTodo(s, 'a')).toBe(false);
    expect(s.py.todos).toEqual([]);
  });
});

describe('🎯 D-days and the 📆 calendar', () => {
  it('the countdown: yours first, then the coach’s subject deadlines, nearest first', () => {
    for (const c of FX.home) {
      const s = prepare(c.coach, c.hmOpen);
      expect(ddayRows(s, c.k), `${c.coach} ${c.k}`).toEqual(c.ddays);
      expect(myDdays(s, c.k)).toEqual(c.mine);
    }
  });
  it('every day you studied, its goal, days off', () => {
    for (const c of FX.home) expect(calendarData(prepare(c.coach, c.hmOpen), c.k), `${c.coach} ${c.k}`).toEqual(c.cal);
  });
  it('dates', () => {
    for (const [k, want] of Object.entries(FX.fmt_day)) expect(fmtDay(k)).toBe(want);
    for (const [a, b, n] of FX.day_diff) expect(dayDiff(a, b)).toBe(n);
    expect([validDay('2026-02-28'), validDay('2028-02-29'), validDay('2026-02-29'), validDay('2026-13-01'), validDay('0000-01-01'), validDay('soon')])
      .toEqual([true, true, false, false, false, false]);
    expect([dLabel(12), dLabel(0), dLabel(-3)]).toEqual(['D-12', 'D-day', 'D+3']);
  });
  it('adding one: tidied, 40 characters at most, kept in date order; not a real date: nothing', () => {
    for (const c of FX.add_dday) {
      const s: any = { py: { ddays: [{ id: 'z', t: 'Z', d: '2027-01-15' }, { id: 'a', t: 'A', d: '2026-12-10' }] } };
      const x = addDday(s, c.title, c.day, NOW_MS);
      if (c.got === null) expect(x).toBeNull();
      else expect({ t: x!.t, d: x!.d }).toEqual(c.got);
      expect(s.py.ddays.map((y: any) => y.t)).toEqual(c.order);
    }
    const s: any = { py: { ddays: [{ id: 'a', t: 'A', d: '2026-12-10' }] } };
    expect(delDday(s, 'a')).toBe(true);
    expect(s.py.ddays).toEqual([]);
  });
  it('a month: its days, colours, goals reached and the numbers above it', () => {
    const c = calendarData(prepare(true, null), '2026-12-06');
    const m = monthView(c, { y: 2026, m: 11 });
    expect(m.days).toHaveLength(31);
    expect(m.blank).toBe(2); // 1 Dec 2026 is a Tuesday
    expect(m.isNow && m.canBack).toBe(true);
    const d6 = m.days[5];
    expect(d6).toMatchObject({ k: '2026-12-06', secs: 1002, future: false, level: 1, goal: 14400, hit: false });
    expect(m.days[0].off).toBe(true);
    expect(m.days[6].future).toBe(true);
    expect(m.past).toBe(6);
    expect(m.total).toBe(Object.entries(c.days).filter(([k]) => k.startsWith('2026-12')).reduce((a, [, v]) => a + v, 0));
    expect(m.best?.secs).toBe(Math.max(...m.days.map((x) => x.secs)));
    expect(monthView(c, { y: 2026, m: 10 }).isNow).toBe(false);
    const first = Object.keys(c.days).sort()[0];
    expect(monthView(c, { y: +first.slice(0, 4), m: +first.slice(5, 7) - 1 }).canBack).toBe(false);
    expect([level(59), level(60), level(3600), level(7199), level(14400), level(21600)]).toEqual([0, 1, 2, 2, 4, 5]);
  });
});

describe('❓ confusing moments', () => {
  it("each chapter's, in order, with what you wrote", () => {
    const v = FX.doubt_video, s = backup();
    const ps = parts(s, v);
    expect(ps.map((p) => p.key)).toEqual(FX.doubts_in.map((c: any) => c.key));
    for (const [i, c] of FX.doubts_in.entries()) {
      expect(doubtsIn(v, ps[i]).map((d) => d.id), c.key).toEqual(c.ids);
      expect(doubtsIn(v, ps[i]).map(doubtNote)).toEqual(c.notes);
    }
  });
  it('marking a moment: not twice within 4 seconds of an open mark, seconds rounded like Python', () => {
    const w: any = { doubts: [{ id: 'q1', t: 100 }, { id: 'q2', t: 200, ok: 1 }] };
    for (const c of FX.add_doubt) {
      const d = addDoubt(w, c.t, NOW_MS);
      if (c.got === null) expect(d, String(c.t)).toBeNull();
      else expect({ t: d!.t, at: d!.at, id: d!.id!.slice(0, -3) }, String(c.t)).toEqual(c.got);
    }
  });
});
