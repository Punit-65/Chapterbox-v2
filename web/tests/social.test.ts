// 👥 Friends, checked against what the Streamlit app's chapterbox/social.py works out for the same profiles, groups and
// days (fixtures/social.json, made by fixtures/social_fixture.py), plus the calls it makes to Supabase.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ensure, type Store } from '@/lib/model';
import {
  ago, clock, dailyGoal, friendly, Friends, live, myCard, myDays, periodStart, ranking, Sharer, tsOf, type Profile,
} from '@/lib/social';

/* eslint-disable @typescript-eslint/no-explicit-any */
const FX: any = JSON.parse(readFileSync(path.join(import.meta.dirname, 'fixtures/social.json'), 'utf8'));
const backup = (): Store => ensure(JSON.parse(readFileSync(path.join(import.meta.dirname, '../../tests/data/website_backup.json'), 'utf8')));
const byId = new Map<string, Profile>(FX.people.map((p: Profile) => [p.id, p]));

describe('the board, like the Streamlit app shows it', () => {
  it('each person right now: today in their own time zone, a running timer counted, streaks that lapsed', () => {
    expect(FX.live.length).toBeGreaterThan(20);
    for (const c of FX.live) {
      const got = live(byId.get(c.id)!, Date.parse(c.now));
      expect({ ...got, today: undefined }, `${c.id} at ${c.now}`).toEqual({ ...c.got, today: undefined });
      expect(got.today, `${c.id} at ${c.now}`).toBeCloseTo(c.got.today, 6);
    }
  });
  it('ranks a group for today, this week and this month', () => {
    for (const c of FX.ranking) {
      const rows = ranking(FX.people, FX.days, c.period, Date.parse(c.now), 'u1');
      expect(rows.map((r) => r.id), `${c.period} at ${c.now}`).toEqual(c.rows.map((r: any) => r.id));
      rows.forEach((r, i) => {
        const w = c.rows[i];
        expect({ ...r, total: 0, today: 0, seen: 0 }).toEqual({ ...w, total: 0, today: 0, seen: 0 });
        expect(r.total).toBeCloseTo(w.total, 6);
        expect(r.today).toBeCloseTo(w.today, 6);
        if (w.seen === null) expect(r.seen).toBeNull();
        else expect(r.seen).toBeCloseTo(w.seen, 2); // the browser keeps milliseconds, not microseconds
      });
    }
  });
  it('weeks start on Monday and months on the 1st', () => {
    for (const c of FX.period_start) expect(periodStart(c.day, c.period), `${c.day} ${c.period}`).toBe(c.start);
  });
  it('says when someone was last seen', () => {
    for (const c of FX.ago) expect(ago(c.ts, c.now)).toBe(c.said);
    expect(clock(0)).toBe('0:00:00');
    expect(clock(3725.9)).toBe('1:02:05');
    expect(clock(36000)).toBe('10:00:00');
  });
  it('reads times from the database', () => {
    expect(tsOf('2026-12-06T08:00:00.123456+00:00')).toBeCloseTo(1796544000.123, 3);
    expect(tsOf('2026-12-06 08:00:00+00')).toBe(1796544000);
    expect(tsOf(null)).toBeNull();
    expect(tsOf('soon')).toBeNull();
  });
});

describe('your numbers', () => {
  const s = backup();
  s.py = structuredClone(FX.store_extra.py);
  s.stats['2026-12-03'].x = FX.store_extra.x;
  it('what goes into your profile', () => {
    for (const c of FX.cards) {
      const got = myCard(s, c.day, c.goal);
      expect({ ...got, since: null }).toEqual({ ...c.card, since: null });
      expect(tsOf(got.since)).toBeCloseTo(tsOf(c.card.since)!, 3);
    }
  });
  it('the days that go up', () => {
    for (const c of FX.my_days) expect(myDays(s, c.day, c.n)).toEqual(c.days);
  });
  it("today's goal: the coach's target for the day, or your own (1 hour if none)", () => {
    for (const c of FX.goals) expect(dailyGoal(ensure({ settings: structuredClone(c.settings) }), '2026-12-06'), JSON.stringify(c.settings)).toBe(c.goal);
  });
});

// a pretend Supabase that records what is asked of it
function fakeSb(answers: Record<string, any> = {}) {
  const calls: any[] = [];
  const chain = (rec: any): any => {
    const q: any = {
      select: (cols: string) => chain({ ...rec, select: cols }),
      eq: (c: string, v: any) => chain({ ...rec, eq: [...(rec.eq || []), [c, v]] }),
      in: (c: string, v: any) => chain({ ...rec, in: [c, v] }),
      gte: (c: string, v: any) => chain({ ...rec, gte: [c, v] }),
      order: (c: string) => chain({ ...rec, order: c }),
      maybeSingle: () => chain({ ...rec, single: true }),
      then: (ok: any, bad: any) => {
        calls.push(rec);
        const a = answers[`${rec.table}.${rec.op}`];
        return Promise.resolve(typeof a === 'function' ? a(rec) : a ?? { data: null, error: null }).then(ok, bad);
      },
    };
    return q;
  };
  const sb = {
    from: (table: string) => ({
      select: (cols: string) => chain({ table, op: 'select', select: cols }),
      upsert: (rows: any, o: any) => chain({ table, op: 'upsert', rows, onConflict: o?.onConflict }),
      update: (v: any) => chain({ table, op: 'update', values: v }),
      delete: () => chain({ table, op: 'delete' }),
    }),
    rpc: (fn: string, args: any) => chain({ table: 'rpc', op: fn, args }),
  };
  return { sb: sb as never, calls };
}

describe('talking to Supabase', () => {
  it('makes, joins, edits, leaves and deletes groups with the same calls as the Streamlit app', async () => {
    const { sb, calls } = fakeSb({ 'rpc.create_group': { data: { id: 'g1', code: 'AB12CD34' }, error: null } });
    const f = new Friends(sb, 'me');
    expect(await f.createGroup('JEE 2027', 'night owls')).toEqual({ id: 'g1', code: 'AB12CD34' });
    await f.joinGroup('  ab12cd34 ');
    await f.editGroup('g1', { name: 'New name' });
    await f.leaveGroup('g1');
    await f.leaveGroup('g1', 'them');
    await f.deleteGroup('g1');
    expect(calls).toEqual([
      { table: 'rpc', op: 'create_group', args: { p_name: 'JEE 2027', p_about: 'night owls', p_goal: 0 } },
      { table: 'rpc', op: 'join_group', args: { p_code: 'ab12cd34' } },
      { table: 'groups', op: 'update', values: { name: 'New name' }, eq: [['id', 'g1']] },
      { table: 'members', op: 'delete', eq: [['group_id', 'g1'], ['user_id', 'me']] },
      { table: 'members', op: 'delete', eq: [['group_id', 'g1'], ['user_id', 'them']] },
      { table: 'groups', op: 'delete', eq: [['id', 'g1']] },
    ]);
  });
  it('saves only your own row and your days, rounded and capped', async () => {
    const { sb, calls } = fakeSb();
    const f = new Friends(sb, 'me');
    await f.saveProfile({ name: 'Punit', status: 'hi' });
    await f.saveDays({ '2026-12-06': 100.5, '2026-12-05': 99999, '2026-12-04': -3, '2026-12-03': 101.5 });
    const card = { tz: 'Asia/Kolkata', day: '2026-12-06', today: 60, goal: 3600, streak: 2, since: null };
    await f.shareCard(card);
    expect(calls[0]).toMatchObject({ table: 'profiles', op: 'upsert', onConflict: 'id', rows: { name: 'Punit', status: 'hi', id: 'me' } });
    expect(calls[0].rows.updated_at).toMatch(/^\d{4}-\d\d-\d\dT/);
    // your numbers change the row you have (an upsert without your name is refused by the database, even when the row exists)
    expect(calls[2]).toMatchObject({ table: 'profiles', op: 'update', values: card, eq: [['id', 'me']] });
    expect(calls[2].values.updated_at).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(calls[1]).toEqual({
      table: 'daily', op: 'upsert', onConflict: 'user_id,day', rows: [
        { user_id: 'me', day: '2026-12-03', secs: 102 }, { user_id: 'me', day: '2026-12-04', secs: 0 },
        { user_id: 'me', day: '2026-12-05', secs: 86400 }, { user_id: 'me', day: '2026-12-06', secs: 100 },
      ],
    });
  });
  it("reads a group's board: its members, their profiles and their days", async () => {
    const { sb, calls } = fakeSb({
      'members.select': { data: [{ user_id: 'a' }, { user_id: 'b' }], error: null },
      'profiles.select': { data: [{ id: 'a', name: 'A' }], error: null },
      'daily.select': { data: [{ user_id: 'a', day: '2026-12-06', secs: 5 }], error: null },
    });
    const got = await new Friends(sb, 'a').board('g1', '2026-11-30');
    expect(got).toEqual({ people: [{ id: 'a', name: 'A' }], days: [{ user_id: 'a', day: '2026-12-06', secs: 5 }] });
    expect(calls.slice(1)).toEqual([
      { table: 'profiles', op: 'select', select: '*', in: ['id', ['a', 'b']] },
      { table: 'daily', op: 'select', select: 'user_id,day,secs', in: ['user_id', ['a', 'b']], gte: ['day', '2026-11-30'] },
    ]);
  });
  it('says what went wrong in words', async () => {
    const { sb } = fakeSb({ 'rpc.join_group': { data: null, error: { message: 'No group with that code', code: 'P0001' }, status: 400 } });
    await expect(new Friends(sb, 'me').joinGroup('nope')).rejects.toThrow('No group with that code');
    expect(friendly({ message: 'x' }, 429, 'Joining')).toMatch(/Too many tries/);
    expect(friendly({ code: 'PGRST205', message: "Could not find the table 'public.profiles' in the schema cache" }, 404, 'Reading')).toMatch(/setup\.sql/);
    expect(friendly({}, 500, 'Saving the group')).toBe('Saving the group failed (500)');
  });
});

describe('sharing your numbers', () => {
  function sharer(hasProfile = true) {
    const sent: any[] = [];
    let t = 1_796_544_000_000;
    const f = {
      profile: vi.fn(async () => (hasProfile ? { id: 'me', name: 'Me' } : null)),
      shareCard: vi.fn(async (c: any) => void sent.push(['profile', c])),
      saveDays: vi.fn(async (d: any) => void sent.push(['days', Object.keys(d).length])),
    };
    const sh = new Sharer(f as never, () => t);
    return { sh, sent, f, tick: (ms: number) => (t += ms) };
  }
  it('only once you have a profile (and it looks for one at most every 5 minutes)', async () => {
    const { sh, sent, f, tick } = sharer(false);
    expect(await sh.share(backup(), '2026-12-06')).toBe(false);
    expect(await sh.share(backup(), '2026-12-06')).toBe(false);
    expect(f.profile).toHaveBeenCalledTimes(1);
    tick(300_000);
    await sh.share(backup(), '2026-12-06');
    expect(f.profile).toHaveBeenCalledTimes(2);
    expect(sent).toEqual([]);
    sh.started();
    expect(await sh.share(backup(), '2026-12-06')).toBe(true);
  });
  it('a month of days the first time, then only what changed, at most every 2 minutes (a timer at once)', async () => {
    vi.useFakeTimers();
    try {
      const { sh, sent, tick } = sharer();
      const s = backup();
      expect(await sh.share(s, '2026-12-06')).toBe(true);
      expect(sent[0][0]).toBe('profile');
      expect(sent[1]).toEqual(['days', Object.keys(myDays(s, '2026-12-06', 35)).length]);
      expect(sent[1][1]).toBeGreaterThan(3);
      expect(await sh.share(s, '2026-12-06')).toBe(false); // nothing changed
      s.stats['2026-12-06'] = { s: 600, c: 0 };
      expect(await sh.share(s, '2026-12-06')).toBe(false); // changed, but too soon: it goes when the 2 minutes are over
      expect(sent).toHaveLength(2);
      tick(120_000);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(sent).toHaveLength(4);
      expect(sent[2][1].today).toBe(600);
      expect(sent[3]).toEqual(['days', Object.keys(myDays(s, '2026-12-06', 2)).length]); // then the last 2 days only
      s.py = { run: { start: 1_796_544_100 } }; // a timer started: at once
      expect(await sh.share(s, '2026-12-06')).toBe(true);
      expect(sent[4][1].since).toBe('2026-12-06T08:01:40.000Z');
    } finally {
      vi.useRealTimers();
    }
  });
});
