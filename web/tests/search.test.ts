// 🔎 Search, checked against what the Streamlit app's search (chapterbox/search.py) finds for the same data
// (fixtures/search.json, made by fixtures/search_fixture.py).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ensure, parts, type Store } from '@/lib/model';
import { search, snippet, words, type Kind } from '@/lib/search';

/* eslint-disable @typescript-eslint/no-explicit-any */
const FX: { notes: [string, string, string][]; material: any; cards: any[]; results: any[]; snippet: string } =
  JSON.parse(readFileSync(path.join(import.meta.dirname, 'fixtures/search.json'), 'utf8'));

function seeded(): Store {
  const s = ensure(JSON.parse(readFileSync(path.join(import.meta.dirname, '../../tests/data/website_backup.json'), 'utf8')));
  for (const [vid, key, text] of FX.notes) s.videos.find((v) => v.id === vid)!.notes[key] = text;
  s.courses.push(structuredClone(FX.material.course));
  s.videos.push(...structuredClone(FX.material.videos));
  s.cards = structuredClone(FX.cards);
  return s;
}

describe('search', () => {
  const s = seeded();
  it.each(FX.results.map((r, i) => [i, r] as [number, any]))('query %i finds what the Streamlit app finds', (_, r) => {
    expect(search(s, r.q, r.kinds ? new Set<Kind>(r.kinds) : null)).toEqual(r.found);
  });
  it('needs every word, in any order and case', () => {
    expect(words('  Newton   LAW ')).toEqual(['newton', 'law']);
    const got = search(s, 'SORTED binary');
    expect(got.map((r) => r.kind)).toEqual(['note']);
    expect(got[0].text).toContain('sorted array');
    expect(search(s, 'memory', new Set<Kind>(['card'])).every((r) => r.kind === 'card')).toBe(true);
  });
  it('finds a chapter by its numbered name and your own material by its topic', () => {
    const cs = s.videos.find((v) => v.chapters.length)!;
    const got = search(s, 'week 2 part 3');
    expect(got[0]).toMatchObject({ kind: 'chapter', title: '4. Week 2 part 3' });
    expect(parts(s, cs).length).toBeGreaterThan(1);
    expect(search(s, 'newton')[0]).toMatchObject({ self: true, where: 'HC Verma' });
    expect(search(s, 'newton')[0].title.startsWith('Newton laws of motion')).toBe(true);
  });
  it('shows the part of a long note that matched', () => {
    const text = 'x '.repeat(300) + 'the important bit about entropy ' + 'y '.repeat(300);
    const sn = snippet(text, ['entropy']);
    expect(sn).toBe(FX.snippet);
    expect(sn.startsWith('…') && sn.endsWith('…') && sn.length <= 162).toBe(true);
    const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/; // half an emoji
    for (const pre of ['', 'a', 'ab', 'abc'])
      for (const w of [['zz'], ['entropy']]) expect(snippet(pre + '🧪'.repeat(100) + ' entropy ' + '🧪'.repeat(100), w)).not.toMatch(lone);
  });
});
