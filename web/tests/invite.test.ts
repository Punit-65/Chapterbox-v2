// 👥 Invite links and Home's friends card.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { feed, headline } from '@/lib/feed';
import { cleanCode, forgetInvite, inviteLink, inviteText, nudgeText, pendingInvite, previewGroup, rememberInvite, whatsappUrl } from '@/lib/invite';
import type { Profile } from '@/lib/social';

describe('invite links', () => {
  it('keep only a plain code', () => {
    expect(cleanCode(' ab12cd34 ')).toBe('AB12CD34');
    expect(cleanCode('AB12-CD34')).toBe('AB12CD34');
    expect(cleanCode('<script>')).toBe('SCRIPT'.slice(0, 6));
    expect(cleanCode('abc')).toBe('');
    expect(cleanCode(null)).toBe('');
  });
  it('make a link that joins the group and is tagged as an invite', () => {
    expect(inviteLink('https://chapterbox-v2.pages.dev/', 'ab12cd34')).toBe('https://chapterbox-v2.pages.dev/join?code=AB12CD34&ref=wa-invite');
  });
  it('make a WhatsApp message with the link in it', () => {
    const t = inviteText('Night owls', 'https://x.dev/join?code=AB12CD34', 'Riya');
    expect(t.startsWith('Riya here! ')).toBe(true);
    expect(t).toContain('“Night owls”');
    expect(t.endsWith('https://x.dev/join?code=AB12CD34')).toBe(true);
    expect(whatsappUrl('a b&c')).toBe('https://wa.me/?text=a%20b%26c');
    expect(nudgeText('Kabir', '1h 5m', 'https://x.dev')).toBe("Hey Kabir, study with me on ChapterBox today? I've done 1h 5m so far 💪 https://x.dev/");
    expect(nudgeText('Kabir', '', 'https://x.dev/')).toBe('Hey Kabir, study with me on ChapterBox today? https://x.dev/');
  });
});

describe('the invite you opened', () => {
  const mem = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });
  afterEach(() => mem.clear());
  it('is kept for a week', () => {
    rememberInvite('ab12cd34', 0);
    expect(pendingInvite(3 * 864e5)).toBe('AB12CD34');
    expect(pendingInvite(8 * 864e5)).toBe('');
    forgetInvite();
    expect(pendingInvite(0)).toBe('');
    rememberInvite('no', 0);
    expect(pendingInvite(0)).toBe('');
  });
  it('shows whose group it is', async () => {
    const asked: unknown[] = [];
    const sb = (data: unknown, error: unknown = null) => ({ rpc: async (fn: string, args: unknown) => (asked.push([fn, args]), { data, error }) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await previewGroup(sb({ name: 'Night owls', about: '', owner: 'Riya Sharma', members: 3 }) as any, 'ab12cd34')).toEqual({ name: 'Night owls', about: '', owner: 'Riya Sharma', members: 3 });
    expect(asked).toEqual([['group_preview', { p_code: 'AB12CD34' }]]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await previewGroup(sb(null) as any, 'ab12cd34')).toBeNull();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await previewGroup(sb(null, { message: 'x' }) as any, 'ab12cd34')).toBeNull();
    expect(await previewGroup(null, 'ab12cd34')).toBeNull();
  });
});

describe("Home's friends card", () => {
  const NOW = Date.parse('2026-12-08T14:30:00Z'); // 8 PM in India
  const p = (id: string, x: Partial<Profile>): Profile => ({ id, name: id, tz: 'Asia/Kolkata', day: '2026-12-08', today: 0, goal: 0, streak: 0, since: null, ...x });
  const people = [
    p('me', { today: 3600 }),
    p('Riya', { today: 7800, goal: 7200 }),
    p('Kabir', { today: 1200, since: new Date(NOW - 600_000).toISOString() }),
    p('Sneha', { today: 0, streak: 12, day: '2026-12-07' }),
    p('Arjun', { today: 9999, day: '2026-12-06' }), // an old day: nothing today
  ];
  it('lists friends studying now first, then by time today, with what they did', () => {
    const f = feed(people, 'me', NOW);
    expect(f.map((x) => x.name)).toEqual(['Kabir', 'Riya', 'Arjun', 'Sneha']);
    expect(f[0].text).toBe('is studying now · 30m today');
    expect(f[1].text).toBe('studied 2h 10m today · goal reached ✓');
    expect(f[2].text).toBe('hasn’t studied yet today');
    expect(f[3].text).toBe('hasn’t studied yet today · 🔥 12-day streak on the line');
    expect(f.filter((x) => x.idle).map((x) => x.name)).toEqual(['Arjun', 'Sneha']);
    expect(headline(f)).toBe('1 friend is studying right now');
  });
  it('says how many studied when nobody is on', () => {
    const f = feed(people.filter((x) => x.id !== 'Kabir'), 'me', NOW);
    expect(headline(f)).toBe('1 of 3 friends studied today');
    expect(headline(feed([p('me', {}), p('Sneha', {})], 'me', NOW))).toBe('Nobody has studied yet today: be the first');
    expect(headline([])).toBe('');
  });
});
