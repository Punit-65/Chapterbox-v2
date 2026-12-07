import { describe, expect, it } from 'vitest';
import { cleanRef, refFromSearch, shouldTag } from '@/lib/ref';

describe('sign-up source tags', () => {
  it('reads ?ref= first, then utm_source + utm_campaign', () => {
    expect(refFromSearch('?ref=IG-Reel-1')).toBe('ig-reel-1');
    expect(refFromSearch('?utm_source=whatsapp&utm_campaign=jee')).toBe('whatsapp-jee');
    expect(refFromSearch('?utm_source=telegram')).toBe('telegram');
    expect(refFromSearch('?x=1')).toBe('');
  });
  it('keeps tags short and plain', () => {
    expect(cleanRef('<script>alert(1)</script>')).toBe('scriptalert1script');
    expect(cleanRef('a'.repeat(99))).toHaveLength(40);
  });
  it('tags only new accounts without a tag', () => {
    const now = Date.parse('2026-12-07T12:00:00Z');
    expect(shouldTag({}, '2026-12-07T11:00:00Z', now)).toBe(true);
    expect(shouldTag({}, '2026-12-01T11:00:00Z', now)).toBe(false);
    expect(shouldTag({ ref: 'ig' }, '2026-12-07T11:00:00Z', now)).toBe(false);
    expect(shouldTag({}, undefined, now)).toBe(false);
  });
});
