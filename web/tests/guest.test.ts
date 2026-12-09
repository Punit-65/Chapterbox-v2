import { afterEach, describe, expect, it } from 'vitest';
import { emptyStore } from '@/lib/model';
import { forgetCarry, friendlyGuestError, mergeGuest, pendingCarry } from '@/lib/guest';

const mem = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
};

describe('guests', () => {
  afterEach(() => mem.clear());

  it('adds a guest’s lectures to an account without changing the account’s settings', () => {
    const acct: any = emptyStore();
    acct.settings.goal = 7200;
    acct.videos.push({ id: 'va', ytId: 'aaaaaaaaaaa', chapters: [], done: {}, notes: {} });
    const guest: any = emptyStore();
    guest.settings.goal = 60;
    guest.settings.exam = 'neet';
    guest.videos.push({ id: 'vg', ytId: 'ggggggggggg', chapters: [], done: { 0: true }, notes: {} });
    const r = mergeGuest(acct, guest);
    expect(r.added).toBe(1);
    expect(acct.videos.map((v: any) => v.id)).toEqual(['va', 'vg']);
    expect(acct.settings.goal).toBe(7200);
    expect(acct.settings.exam).toBe('neet');
    expect(guest.settings.goal).toBe(60); // the guest's copy isn't changed
  });

  it('keeps guest data waiting only for another account, and only for a day', () => {
    localStorage.setItem('chapterbox:carry', JSON.stringify({ from: 'g', at: Date.now(), data: emptyStore() }));
    expect(pendingCarry('g')).toBeNull();
    expect(pendingCarry('me')?.from).toBe('g');
    localStorage.setItem('chapterbox:carry', JSON.stringify({ from: 'g', at: Date.now() - 2 * 86400_000, data: emptyStore() }));
    expect(pendingCarry('me')).toBeNull();
    expect(localStorage.getItem('chapterbox:carry')).toBeNull();
    localStorage.setItem('chapterbox:carry', '{}');
    forgetCarry();
    expect(localStorage.getItem('chapterbox:carry')).toBeNull();
  });

  it('explains Supabase’s errors in plain words', () => {
    expect(friendlyGuestError('Anonymous sign-ins are disabled')).toMatch(/isn’t switched on/);
    expect(friendlyGuestError('Manual linking is disabled')).toMatch(/isn’t switched on/);
    expect(friendlyGuestError('something else')).toBe('something else');
  });
});
