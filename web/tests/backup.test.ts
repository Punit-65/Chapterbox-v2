import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { exportBackup, mergeBackup, mergeInto, summary } from '@/lib/backup';
import { emptyStore, ensure } from '@/lib/model';

const raw = readFileSync(new URL('../../tests/data/website_backup.json', import.meta.url), 'utf8');
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

describe('backups', () => {
  it('imports a website backup into an empty account', () => {
    const s = emptyStore();
    const r = mergeBackup(s, JSON.parse(raw));
    expect(r).toEqual({ added: 76, updated: 0 });
    expect(summary(s)).toEqual(summary(JSON.parse(raw)));
    expect(JSON.parse(exportBackup(s)).stats).toEqual(JSON.parse(raw).stats);
  });
  it('importing again never loses a tick or a note made here', () => {
    const s = emptyStore();
    mergeBackup(s, JSON.parse(raw));
    const v = s.videos[0];
    v.done['0'] = true;
    v.notes['0'] = 'mine';
    s.stats['2026-12-02'].s = 99999;
    mergeBackup(s, JSON.parse(raw));
    expect(s.videos).toHaveLength(76);
    expect(s.videos[0].done['0']).toBe(true);
    expect(s.videos[0].notes['0']).toBe('mine');
    expect(s.stats['2026-12-02'].s).toBe(99999);
  });
  it('importing again keeps your revise stars, reviews under way and flashcards', () => {
    const s = emptyStore();
    mergeBackup(s, JSON.parse(raw));
    const v = s.videos[0];
    v.stars = { '0': true };
    v.rev = { '0': { k: 'h', s: 2, due: '2026-12-20' } };
    s.cards = [{ id: 'k1', v: v.id, k: '0', q: 'Q', a: 'A', due: '2026-12-09', iv: 4, ef: 2.5, n: 2 }];
    const again = JSON.parse(raw);
    again.videos[0].rev = { '0': { k: 'm', s: 0, due: '2026-12-07' }, '1': { k: 'm', s: 0, due: '2026-12-07' } };
    again.cards = [{ id: 'k1', v: v.id, k: '0', q: 'Q', a: 'A', due: '2026-12-05', iv: 0, ef: 2.5, n: 0 }, { id: 'k2', v: v.id, k: '0', q: 'Q2', a: 'A2' }];
    mergeBackup(s, again);
    expect(s.videos[0].stars).toEqual({ '0': true });
    expect(s.videos[0].rev).toEqual({ '0': { k: 'h', s: 2, due: '2026-12-20' }, '1': { k: 'm', s: 0, due: '2026-12-07' } });
    expect(s.cards.map((c: { id: string; due?: string }) => [c.id, c.due])).toEqual([['k1', '2026-12-09'], ['k2', undefined]]);
    expect('stars' in s.videos[1]).toBe(false); // nothing added where neither side had any
  });
  it('importing again keeps your confusing moments, and adds the backup’s new ones', () => {
    const s = emptyStore();
    mergeBackup(s, JSON.parse(raw));
    const v = s.videos[0];
    v.doubts = [{ id: 'q1', t: 10, note: 'mine, cleared', ok: 5 }, { t: 20 }];
    const again = JSON.parse(raw);
    again.videos[0].doubts = [{ id: 'q1', t: 10, note: 'older' }, { t: 20, note: 'old app' }, { id: 'q2', t: 30 }, { t: 40 }];
    mergeBackup(s, again);
    expect(s.videos[0].doubts).toEqual([{ id: 'q1', t: 10, note: 'mine, cleared', ok: 5 }, { t: 20 }, { id: 'q2', t: 30 }, { t: 40 }]);
    expect('doubts' in s.videos[1]).toBe(JSON.parse(raw).videos[1].doubts !== undefined);
  });
  it('refuses something that is not a backup', () => {
    expect(() => mergeBackup(emptyStore(), { hello: 1 })).toThrow("isn't a ChapterBox backup");
  });
  it('keeps the login out of a backup file, and material in py.material', () => {
    const s = ensure({ py: { account: { refresh: 'x' }, tz: 'UTC' }, courses: [{ id: 'm', title: 'Book', order: ['self-1'], kind: 'self' }], videos: [{ id: '1', ytId: 'self-1', kind: 'self', course: 'm', title: 'T', chapters: [] }] });
    const out = JSON.parse(exportBackup(s));
    expect(out.py.account).toBeUndefined();
    expect(out.courses).toEqual([]);
    expect(out.py.material.courses[0].id).toBe('m');
    const back = emptyStore();
    mergeBackup(back, out);
    expect(back.courses.map((c) => c.id)).toEqual(['m']);
    expect(back.videos.map((v) => v.id)).toEqual(['1']);
  });
});

describe('two devices at once', () => {
  it('adds up study time, keeps ticks from both and the farthest point watched', () => {
    const base = ensure(JSON.parse(raw));
    const phone = clone(base), laptop = clone(base);
    phone.stats['2026-12-02'].s! += 600;
    phone.videos[0].done['0'] = true;
    phone.videos[0].reach = { '0': 900 };
    laptop.stats['2026-12-02'].s! += 300;
    laptop.videos[1].done['0'] = true;
    laptop.videos[0].reach = { '0': 400 };
    mergeInto(laptop, base, phone);
    expect(laptop.stats['2026-12-02'].s).toBe(base.stats['2026-12-02'].s! + 900);
    expect(laptop.videos[0].done['0']).toBe(true);
    expect(laptop.videos[1].done['0']).toBe(true);
    expect(laptop.videos[0].reach).toEqual({ '0': 900 });
  });
  it('brings in a course added on the other device, and a removal', () => {
    const base = ensure(JSON.parse(raw));
    const a = clone(base), b = clone(base);
    a.courses.push({ id: 'PLnew', title: 'New', order: [] });
    b.courses = b.courses.filter((c) => c.id !== 'PLcalc1');
    mergeInto(b, base, a);
    expect(b.courses.map((c) => c.id)).toContain('PLnew');
    expect(b.courses.map((c) => c.id)).not.toContain('PLcalc1');
  });
});

describe('two devices, with the database handing objects back in another key order', () => {
  /** What Postgres jsonb does: the same content, keys in another order. */
  const reorder = (x: unknown): unknown =>
    Array.isArray(x) ? x.map(reorder) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).reverse().map((k) => [k, reorder((x as Record<string, unknown>)[k])])) : x;
  it('a course removed on the other device goes, and untouched things stay as they are', () => {
    const mine = ensure(JSON.parse(raw));
    const base = reorder(clone(mine)) as typeof mine; // last saved, as the database returned it
    const theirs = clone(base);
    theirs.courses = theirs.courses.filter((c) => c.id !== 'PLstats');
    theirs.videos = theirs.videos.filter((v) => v.course !== 'PLstats');
    mergeInto(mine, base, theirs);
    expect(mine.courses.map((c) => c.id)).not.toContain('PLstats');
    expect(mine.videos.filter((v) => v.course === 'PLstats')).toEqual([]);
    expect(mine.videos.length).toBe(76 - 12);
  });
  it('a lecture order changed on the other device comes through', () => {
    const mine = ensure(JSON.parse(raw));
    const base = reorder(clone(mine)) as typeof mine;
    const theirs = clone(base);
    theirs.courses[0].order.reverse();
    mergeInto(mine, base, theirs);
    expect(mine.courses[0].order).toEqual(theirs.courses[0].order);
  });
});
