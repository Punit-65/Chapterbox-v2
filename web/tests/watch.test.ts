// ▶ Watch: the chapter to open, the chapters before and after one, the chapter list beside the player and the playlists
// with their lectures, checked against what the Streamlit app works out for the same data (fixtures/watch.json, made by
// fixtures/watch_fixture.py).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ensure, findVideo, parts, type Store, type Video } from '@/lib/model';
import {
  chapterItems, firstOpen, lectureGroups, lectureProgress, lectureToOpen, level, neighbours, nextLecture, playable, resumeAt, thumb,
} from '@/lib/watch';

/* eslint-disable @typescript-eslint/no-explicit-any */
const FX: any = JSON.parse(readFileSync(path.join(import.meta.dirname, 'fixtures/watch.json'), 'utf8'));
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

function store(): Store {
  const s = ensure(JSON.parse(readFileSync(path.join(import.meta.dirname, '../../tests/data/website_backup.json'), 'utf8')));
  s.videos.push(...clone(FX.store_videos));
  for (const [id, patch] of Object.entries(FX.store_patch)) Object.assign(findVideo(s, id)!, clone(patch));
  return s;
}
const vid = (s: Store, id: string) => findVideo(s, id)!;
const at = (s: Store, id: string, key: string) => {
  const v = vid(s, id);
  return { v, p: parts(s, v).find((x) => x.key === key)! };
};

describe('the same answers as the Streamlit app', () => {
  it('opens each lecture at its first chapter not done, where you stopped in it', () => {
    const s = store();
    for (const c of FX.first_open) {
      const v = vid(s, c.vid), p = firstOpen(s, v);
      expect([p.key, resumeAt(v, p)], c.vid).toEqual([c.key, c.from]);
    }
  });
  it('finds the chapters before and after each one, across the lectures of a playlist', () => {
    const s = store();
    for (const c of FX.neighbours) {
      const { v, p } = at(s, c.vid, c.key), n = neighbours(s, v, p);
      const spot = (x: typeof n.prev) => x && { vid: x.v.id, key: x.p.key };
      expect({ prev: spot(n.prev), next: spot(n.next) }, `${c.vid} ${c.key}`).toEqual({ prev: c.prev, next: c.next });
    }
  });
  it("lists a lecture's chapters: length, done, ⭐, how hard, 📝 and ❓", () => {
    const s = store();
    for (const c of FX.chapters) expect(chapterItems(s, vid(s, c.vid)), c.vid).toEqual(c.items);
  });
  it('lists your playlists and single videos with their lectures (never your own 📖 material)', () => {
    expect(lectureGroups(store())).toEqual(FX.lectures.groups);
  });
});

describe('the rest of the Watch page', () => {
  it('a thumbnail and a difficulty label', () => {
    expect(thumb('abc')).toBe('https://i.ytimg.com/vi/abc/mqdefault.jpg');
    expect([1, 2.29, 2.3, 3.49, 3.5, 5].map(level)).toEqual(['🟢 Easy', '🟢 Easy', '🟡 Medium', '🟡 Medium', '🔴 Hard', '🔴 Hard']);
  });
  it('starts from the beginning of a chapter that is done, or that you stopped right at the end of', () => {
    const s = store();
    const { v, p } = at(s, 'idsingle', '200'); // 100 seconds long
    for (const [reach, from] of [[0, 0], [42.7, 42], [94, 94], [95, 0], [100, 0], [500, 0]]) {
      v.reach = { ...v.reach, 200: reach };
      expect(resumeAt(v, p), String(reach)).toBe(from);
    }
    v.reach = { 200: 50 };
    v.done = { 200: true };
    expect(resumeAt(v, p)).toBe(0);
  });
  it('the next lecture, progress through one, and which lecture a playlist opens at', () => {
    const s = store();
    expect(nextLecture(s, vid(s, 'idv0000000097'))?.id).toBe('idv0000000099');
    expect(nextLecture(s, vid(s, 'idv0000000103'))).toBeNull(); // the last CS50 lecture
    expect(nextLecture(s, vid(s, 'idsingle'))).toBeNull();
    expect(lectureProgress(s, vid(s, 'idv0000000099'))).toEqual({ done: 2, total: 7, left: 9120 - 1800 - 7 });
    expect(lectureProgress(s, vid(s, 'idsingle'))).toEqual({ done: 1, total: 3, left: 60 - 30 + 100 - 98 });
    expect(lectureToOpen(s, 'c:PLcs50')?.id).toBe('idv0000000097'); // lectures 0 and 1 are done
    expect(lectureToOpen(s, 'v:idsingle')?.id).toBe('idsingle');
    expect(lectureToOpen(s, 'c:nope')).toBeNull();
    for (const v of s.videos.filter((x) => x.course === 'PLcs50')) v.done = Object.fromEntries(parts(s, v).map((p) => [p.key, true]));
    expect(lectureToOpen(s, 'c:PLcs50')?.id).toBe('idv0000000093'); // all done: its first lecture
  });
  it('only YouTube videos play here', () => {
    const s = store();
    expect(playable(vid(s, 'idsingle'))).toBe(true);
    expect(playable(vid(s, 'idself'))).toBe(false);
    expect(playable({ ...vid(s, 'idsingle'), ytId: '' } as Video)).toBe(false);
    expect(playable(null)).toBe(false);
  });
});
