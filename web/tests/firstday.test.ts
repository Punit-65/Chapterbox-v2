// Someone new: their first 5 minutes (all the study time they ever had), who counts as new, the chapter Home's card
// sends them to, and the lecture /start opens after adding courses (lib/firstday.ts). And the page's last words before a
// save when you leave (lib/leave.ts).
import { describe, expect, it } from 'vitest';
import { FIRST_GOAL, firstLecture, firstUp, isNewcomer, studiedEver } from '@/lib/firstday';
import { beforeLeave, leaving } from '@/lib/leave';
import { emptyStore, ensure, parts, type Store } from '@/lib/model';

/** Two courses: Physics (two lectures, the first with chapters) and Maths (one lecture), a single video, and your own
 *  material (📖 self study, not something to watch). A course lists its lectures by their YouTube ids. */
function store(): Store {
  return ensure({
    ...emptyStore(),
    courses: [
      { id: 'phy', title: 'Physics · PW', order: ['aaaaaaaaaaa', 'bbbbbbbbbbb'] },
      { id: 'mat', title: 'Maths · PW', order: ['ccccccccccc'] },
      { id: 'own', title: 'My notes', order: ['eeeeeeeeeee'], kind: 'self' },
    ],
    videos: [
      { id: 'p1', ytId: 'aaaaaaaaaaa', title: 'Units in One Shot', course: 'phy', duration: 3000, chapters: [{ start: 0, title: 'Intro' }, { start: 600, title: 'Units' }, { start: 2000, title: 'PYQs' }], done: {}, notes: {} },
      { id: 'p2', ytId: 'bbbbbbbbbbb', title: 'Motion in One Shot', course: 'phy', duration: 4000, chapters: [], done: {}, notes: {} },
      { id: 'm1', ytId: 'ccccccccccc', title: 'Sets', course: 'mat', duration: 2000, chapters: [], done: {}, notes: {} },
      { id: 'solo', ytId: 'ddddddddddd', title: 'A single lecture', duration: 900, chapters: [], done: {}, notes: {} },
      { id: 'self1', ytId: 'eeeeeeeeeee', title: 'Chapter 1 notes', course: 'own', kind: 'self', chapters: [], done: {}, notes: {} },
    ],
    stats: {},
    settings: { autoNext: true, start: { at: '2026-12-09', exam: 'jee' } },
  });
}

describe('the first 5 minutes', () => {
  it('counts all the study time ever: video played and timed study, every day', () => {
    const s = store();
    expect(studiedEver(s)).toBe(0);
    s.stats['2026-12-08'] = { s: 40, c: 0 };
    s.stats['2026-12-09'] = { s: 100, x: 60, c: 1 };
    expect(studiedEver(s)).toBe(200);
  });
  it('someone is new until 5 minutes, and only if they came in through the first-day page', () => {
    const s = store();
    expect(FIRST_GOAL).toBe(300);
    expect(isNewcomer(s)).toBe(true);
    s.stats['2026-12-09'] = { s: 299 };
    expect(isNewcomer(s)).toBe(true);
    s.stats['2026-12-09'] = { s: 300 };
    expect(isNewcomer(s)).toBe(false);
    const old = store();
    delete old.settings.start; // an account from before the first-day page, or a backup brought in
    expect(isNewcomer(old)).toBe(false);
  });
});

describe('the chapter to go on with', () => {
  it('is the first chapter of the first subject, to begin with', () => {
    const s = store();
    expect(firstUp(s)).toMatchObject({ v: { id: 'p1' }, p: { idx: 0, title: 'Intro' } });
  });
  it('then the next one not done in the lecture you were on', () => {
    const s = store();
    s.currentId = 'm1';
    expect(firstUp(s)?.v.id).toBe('m1');
    s.currentId = 'p1';
    s.videos[0].done = { '0': true }; // (a chapter's key is where it starts)
    expect(firstUp(s)).toMatchObject({ v: { id: 'p1' }, p: { idx: 1, title: 'Units' } });
  });
  it('skips what is all done, and never sends you to your own material', () => {
    const s = store();
    s.currentId = 'self1';
    const tickAll = (id: string) => {
      const v = s.videos.find((x) => x.id === id)!;
      for (const p of parts(s, v)) v.done[p.key] = true;
    };
    tickAll('p1');
    expect(firstUp(s)?.v.id).toBe('p2');
    for (const v of s.videos) tickAll(v.id);
    expect(firstUp(s)).toBeNull();
  });
});

describe('the lecture /start opens', () => {
  it('is the first lecture of the first course added that has one', () => {
    const s = store();
    expect(firstLecture(s, [{ id: 'mat' }, { id: 'phy' }])?.id).toBe('m1');
    expect(firstLecture(s, [{ id: 'gone' }, { id: 'phy' }])?.id).toBe('p1');
    expect(firstLecture(s, [{ id: 'own' }])).toBeNull();
  });
  it('or a single lecture added by its link', () => {
    const s = store();
    expect(firstLecture(s, [], ['nope', 'solo'])?.id).toBe('solo');
    expect(firstLecture(s, [], [])).toBeNull();
  });
});

describe('leaving the page', () => {
  it('runs what the page still has to say, each once per leave, until it stops', () => {
    const said: string[] = [];
    const stopA = beforeLeave(() => said.push('player'));
    const stopB = beforeLeave(() => {
      throw new Error('broken');
    });
    const stopC = beforeLeave(() => said.push('other'));
    leaving();
    expect(said).toEqual(['player', 'other']); // one that fails doesn't stop the rest
    stopA();
    stopB();
    leaving();
    expect(said).toEqual(['player', 'other', 'other']);
    stopC();
    leaving();
    expect(said).toHaveLength(3);
  });
});
