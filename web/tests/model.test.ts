import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ensure, parts, progress, played, setDone, streak, studied, today, watched, ytOwners, type Store } from '@/lib/model';

const fixture = () => ensure(JSON.parse(readFileSync(new URL('../../tests/data/website_backup.json', import.meta.url), 'utf8'))) as Store;

describe('the model', () => {
  it('reads a website backup', () => {
    const s = fixture();
    expect(ytOwners(s).map((o) => o.title)).toEqual(['Calculus 1 (Prof. Leonard)', 'C Programming (Neso Academy)', 'CS50x 2026', 'Basic Electrical Engineering', 'Statistics']);
    const cs = s.videos.find((v) => v.title === 'CS50x 2026 - Lecture 0')!;
    expect(parts(s, cs).map((p) => p.key)).toEqual(['0', '300', '1800', '3000', '5100', '6000', '7800']);
    expect(parts(s, cs).at(-1)!.len).toBe(9120 - 7800);
    expect(progress(s, s.courses[2]).done).toBeGreaterThan(0);
  });
  it('a lecture with no chapters plays whole, with key "0"', () => {
    const s = fixture();
    const v = s.videos.find((v) => !v.chapters.length)!;
    expect(parts(s, v)).toEqual([{ start: 0, title: 'Full video', idx: 0, key: '0', end: v.duration, len: v.duration }]);
  });
  it('counts only time really spent: not how far the video got, not what you tick', () => {
    const s = fixture();
    const v = s.videos.find((v) => v.title === 'CS50x 2026 - Lecture 0')!;
    v.done = {};
    const p = parts(s, v)[1]; // 300 → 1800
    watched(s, v, p, 500, '2026-12-05'); // a jump to 8:20 is not 8 minutes of study
    expect(studied(s.stats['2026-12-05'])).toBe(0);
    expect(v.reach?.[p.key]).toBe(500);
    played(s, v, 240, '2026-12-05'); // 4 minutes of real playing
    expect(studied(s.stats['2026-12-05'])).toBe(240);
    setDone(s, v, p, true, '2026-12-05'); // ticking adds no time
    expect(studied(s.stats['2026-12-05'])).toBe(240);
    expect(s.stats['2026-12-05'].c).toBe(1);
    expect(s.stats['2026-12-05'].o).toEqual({ 'c:PLcs50': 240 });
    setDone(s, v, p, false, '2026-12-05');
    setDone(s, v, p, true, '2026-12-05');
    expect(studied(s.stats['2026-12-05'])).toBe(240);
  });
  it('lets the ⏱ timer count the time while it runs', () => {
    const s = fixture();
    const v = s.videos.find((v) => v.title === 'CS50x 2026 - Lecture 0')!;
    (s.py ??= {}).run = { id: 'x', start: 0, s: null, units: [] };
    expect(played(s, v, 300, '2026-12-05')).toBe(false);
    expect(studied(s.stats['2026-12-05'])).toBe(0);
    s.py.run = null;
    expect(played(s, v, 0, '2026-12-05')).toBe(false);
    expect(played(s, v, 10, '2026-12-05')).toBe(true);
  });
  it('counts the streak', () => {
    const s = fixture();
    expect(streak(s, '2026-12-03')).toBe(streak(s, '2026-12-02'));
    expect(streak(s, '2026-12-02')).toBeGreaterThan(0);
  });
  it('knows which day it is where you are, small hours belonging to yesterday when you study past midnight', () => {
    const s = ensure({ py: { tz: 'Asia/Kolkata' }, settings: { cal: { from: 360, to: 120 } } });
    expect(today(s, new Date('2026-12-06T18:00:00Z'))).toBe('2026-12-06'); // 23:30 in India
    expect(today(s, new Date('2026-12-06T19:00:00Z'))).toBe('2026-12-06'); // 00:30 the 7th: still the 6th
    expect(today(s, new Date('2026-12-07T03:00:00Z'))).toBe('2026-12-07');
  });
});
