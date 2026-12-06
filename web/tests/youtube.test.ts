import { describe, expect, it } from 'vitest';
import { emptyStore, parts } from '@/lib/model';
import { autoSplit, decodeGrab, importLectures, isoSeconds, officialChapters, parseChapters, playlistId, setChapters, ytId } from '@/lib/youtube';

async function deflate(s: string) {
  const z = new Uint8Array(await new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  return btoa(String.fromCharCode(...z)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

describe('links', () => {
  it('finds video and playlist ids', () => {
    expect(ytId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123')).toBe('dQw4w9WgXcQ');
    expect(ytId('youtu.be/dQw4w9WgXcQ?t=3')).toBe('dQw4w9WgXcQ');
    expect(ytId('https://youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(ytId('dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(ytId('hello')).toBeNull();
    expect(playlistId('https://www.youtube.com/playlist?list=PLabcdefghijk')).toBe('PLabcdefghijk');
    expect(playlistId('PLabcdefghijk')).toBe('PLabcdefghijk');
    expect(playlistId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
  });
  it('reads API lengths', () => {
    expect(isoSeconds('PT1H2M3S')).toBe(3723);
    expect(isoSeconds('PT45S')).toBe(45);
    expect(isoSeconds('P1DT1S')).toBe(86401);
    expect(isoSeconds('')).toBe(0);
  });
});

describe('chapters', () => {
  it('parses descriptions like the website', () => {
    expect(parseChapters('0:00 Intro\n5:30 - Limits\nDerivatives 1:02:03')).toEqual([
      { start: 0, title: 'Intro' }, { start: 330, title: 'Limits' }, { start: 3723, title: 'Derivatives' },
    ]);
    expect(parseChapters('Limits\n5:30\n10:00 Next')[0]).toEqual({ start: 0, title: 'Intro' });
  });
  it('counts description timestamps as chapters only the way YouTube does', () => {
    expect(officialChapters('00:00 a\n1:00 b\n2:00 c')).toEqual([[0, 'a'], [60, 'b'], [120, 'c']]);
    expect(officialChapters('1:00 b\n2:00 c\n3:00 d')).toEqual([]); // no 0:00
    expect(officialChapters('0:00 a\n1:00 b')).toEqual([]); // fewer than 3
  });
  it('splits into equal parts', () => {
    expect(autoSplit(2500, 20).map((c) => c.start)).toEqual([0, 1200, 2400]);
    expect(autoSplit(2420, 20).map((c) => c.start)).toEqual([0, 1200]);
  });
  it('keeps progress when real chapters replace parts', () => {
    const v = { id: 'a', ytId: 'aaaaaaaaaaa', title: 'x', duration: 3600, chapters: autoSplit(3600, 20), done: { '0': true, '1200': true } as Record<string, boolean>, notes: { '1200': 'hi' } as Record<string, string> };
    setChapters(v, [{ start: 0, title: 'A' }, { start: 600, title: 'B' }, { start: 2000, title: 'C' }]);
    expect(v.done).toEqual({ '0': true, '600': true });
    expect(v.notes).toEqual({ '600': 'hi' });
  });
});

describe('the 📥 bookmark', () => {
  const share = { p: { id: 'PLabcdefghijk', t: 'Course' }, v: [{ y: 'aaaaaaaaaaa', t: 'L1', d: 3000, c: [[0, 'Intro'], [600, 'Two']] }, { y: 'bbbbbbbbbbb', t: 'L2', d: 1800, c: [], dl: '0:00 a\n5:00 b\n9:00 c' }], bv: 2 };
  it('reads a link, copied text and plain JSON', async () => {
    const code = await deflate(JSON.stringify(share));
    for (const t of [`https://chapterbox.pages.dev/courses?addz=${code}`, `chapterbox:${code}`, JSON.stringify(share)]) {
      const d = await decodeGrab(t);
      expect(d.p?.t).toBe('Course');
      expect(d.v[1].c).toEqual([[0, 'a'], [300, 'b'], [540, 'c']]);
    }
  });
  it('says so when it is something else', async () => {
    await expect(decodeGrab('chapterbox:nonsense!!')).rejects.toThrow("isn't what the 📥 bookmark copies");
  });
  it('adds a course, then updates it without losing ticks', () => {
    const s = emptyStore();
    const r = importLectures(s, share as never, 20, 1000);
    expect(r.course?.title).toBe('Course');
    expect(s.courses[0].order).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb']);
    expect(parts(s, s.videos[0]).map((p) => p.key)).toEqual(['0', '600']);
    expect(parts(s, s.videos[1]).map((p) => p.key)).toEqual(['0', '1200']); // split, since no chapters came
    s.videos[0].done['600'] = true;
    importLectures(s, { p: share.p, v: [{ y: 'aaaaaaaaaaa', c: [[0, 'Intro'], [600, 'Two']] }] });
    expect(s.videos).toHaveLength(2);
    expect(s.videos[0].done).toEqual({ '600': true });
  });
});
