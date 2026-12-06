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
