// 🃏 Flashcards and 🔁 spaced reviews, checked against what the Streamlit app does with the same input
// (fixtures/cards.json, made by fixtures/cards_fixture.py from chapterbox/model.py).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addCards, allCards, cardsCsv, cardsFor, cardsFromNotes, dueCards, gradeCard, nextIv, type Card,
} from '@/lib/cards';
import {
  difficulty, dueReviews, ensure, owners, ownerKey, parts, rate, REV, reviewed, reviewKind, ruleDifficulty, scheduleReview, setDone,
  toggleStar, type Store, type Video,
} from '@/lib/model';
import { finishRun, newMaterial, parseTopics, startSelf } from '@/lib/selfstudy';

/* eslint-disable @typescript-eslint/no-explicit-any */
const FX: { grading: any[]; notes: any[]; review_flows: any[]; [k: string]: any } = JSON.parse(readFileSync(path.join(import.meta.dirname, 'fixtures/cards.json'), 'utf8'));
const backup = () => ensure(JSON.parse(readFileSync(path.join(import.meta.dirname, '../../tests/data/website_backup.json'), 'utf8')));
const T0 = 1_796_000_000_000; // a moment, in ms
const K = '2026-12-05';

describe('the flashcard schedule (SM-2, like the website)', () => {
  it.each(FX.grading.map((g: any, i: number) => [i, g] as [number, any]))('grading run %i matches the Streamlit app', (_, g: any) => {
    const x = { ...g.start } as Card;
    let day = K;
    for (const [i, gr] of g.grades.entries()) {
      gradeCard(x, gr, day);
      const want = g.steps[i];
      expect([x.n, x.iv, x.due]).toEqual([want.n, want.iv, want.due]);
      expect(x.ef).toBeCloseTo(want.ef, 12);
      day = x.due;
    }
  });
  it('rounds halves up like JavaScript (12.5 → 13), and shows the next interval without changing the card', () => {
    const y = { iv: 5, ef: 2.5, n: 3 } as Card;
    gradeCard(y, 3, K);
    expect(y).toMatchObject({ iv: 13, due: '2026-12-18', last: K });
    for (const t of FX.next_iv) {
      const c = { ...t.card };
      expect(nextIv(c, t.gr)).toBe(t.iv);
      expect(c).toEqual(t.card);
    }
  });
});

describe('cards from your notes', () => {
  it.each(FX.notes.map((n: any, i: number) => [i, n] as [number, any]))('notes %i read like the Streamlit app', (_, n: any) => {
    expect(cardsFromNotes(n.text)).toEqual(n.cards);
  });
});

function withBook(): { s: Store; v: Video } {
  const s = ensure({});
  newMaterial(s, 'NCERT Physics', 'book', parseTopics('Units 45m\nMotion 1h'), T0);
  return { s, v: s.videos[0] };
}

describe('cards on a chapter or topic', () => {
  it('are added once per question, due at once, in the website format', () => {
    const { s, v } = withBook();
    const notes = 'Key points\nQ: What is a vector?\nA: A quantity with size and direction\nspeed :: how fast, without direction\nQ: unanswered';
    expect(addCards(s, v, '0', cardsFromNotes(notes), 'notes', K, T0)).toBe(2);
    expect(addCards(s, v, '0', [{ q: 'what is a VECTOR?', a: 'again' }, { q: '  ', a: 'x' }, { q: 'q', a: '' }], 'you', K, T0)).toBe(0);
    const card = s.cards[0];
    expect(Object.keys(card).sort()).toEqual(['a', 'due', 'ef', 'id', 'iv', 'k', 'n', 'q', 'src', 'v']);
    expect(card).toMatchObject({ v: v.id, k: '0', due: K, iv: 0, ef: 2.5, n: 0, src: 'notes' });
    expect(card.id).toMatch(/^k[0-9a-z]{13}$/);
    expect(new Set(s.cards.map((x: Card) => x.id)).size).toBe(2);
    expect(cardsFor(s, v, '0')).toHaveLength(2);
    expect(cardsFor(s, s.videos[1], '0')).toHaveLength(0);
    expect(dueCards(s, K)).toHaveLength(2);
    expect(dueCards(s, '2026-12-04')).toHaveLength(0);
    s.videos = s.videos.filter((x) => x.id !== v.id);
    expect(dueCards(s, K)).toHaveLength(0); // cards of a deleted topic don't come up (but stay in your data)
    expect(allCards(s)).toHaveLength(2);
  });
  it('are cut to 500 and 1500 characters, counting an emoji as one', () => {
    const { s, v } = withBook();
    addCards(s, v, '0', [{ q: '🧪'.repeat(600), a: 'é'.repeat(2000) }], 'you', K, T0);
    expect([...s.cards[0].q]).toHaveLength(500);
    expect(s.cards[0].a).toHaveLength(1500);
  });
  it('export for Anki like the Streamlit app', () => {
    expect(cardsCsv(FX.csv.store)).toBe(FX.csv.csv);
  });
});

describe('how hard a part looks', () => {
  const stores: Record<string, Store> = { backup: backup(), synthetic: ensure(structuredClone(FX.synthetic)) };
  for (const [name, s] of Object.entries(stores))
    it(`the title rules give what the Streamlit app gives (${name})`, () => {
      const os = owners(s);
      expect(os.length).toBeGreaterThan(0);
      for (const o of os) {
        const want = FX.difficulty[ownerKey(o)];
        for (const [which, got] of [['with', ruleDifficulty(s, o)], ['bare', ruleDifficulty(s, o, false)]] as const) {
          expect(Object.keys(got).sort()).toEqual(Object.keys(want[which]).sort());
          for (const [k, x] of Object.entries(got)) expect(x, `${ownerKey(o)} ${k} ${which}`).toBeCloseTo(want[which][k], 9);
        }
      }
    });
  it('of one part: its own rating first', () => {
    const s = stores.synthetic;
    const v = s.videos[1];
    expect(difficulty(s, v, parts(s, v)[0])).toBe(4.5);
  });
});

describe('spaced reviews', () => {
  it('which reviews a part needs', () => {
    for (const t of FX.review_kind) {
      const v = { rate: t.rate ? { k: t.rate } : {}, stars: t.star ? { k: true } : {} } as any;
      expect(reviewKind(v, 'k', t.d), JSON.stringify(t)).toBe(t.kind);
    }
  });
  it.each(FX.review_flows.map((f: any, i: number) => [i, f] as [number, any]))('review run %i moves like the Streamlit app', (_, f: any) => {
    const s = ensure({});
    const v = { id: 'v1', done: { k: true } } as any;
    scheduleReview(s, v, 'k', f.kind, K);
    expect(v.rev).toEqual(f.steps[0]);
    let day = v.rev.k.due;
    for (const [i, ok] of f.answers.entries()) {
      if (!v.rev.k) break;
      const res = reviewed(v, 'k', ok, day);
      expect({ res, rev: v.rev }).toEqual(f.steps[i + 1]);
      day = v.rev.k ? v.rev.k.due : day;
    }
  });
  it('come with ticking a part done, only for parts that need them', () => {
    const s = backup();
    const v = s.videos.find((x) => x.rate && Object.keys(x.rate).length)!;
    const ps = parts(s, v);
    const hard = ps.find((p) => v.rate![p.key] === 3)!, easy = ps.find((p) => v.rate![p.key] === 1)!, ok = ps.find((p) => v.rate![p.key] === 2)!;
    for (const p of [hard, easy, ok]) {
      delete v.done[p.key];
      setDone(s, v, p, true, K);
    }
    expect(v.rev[hard.key]).toEqual({ k: 'h', s: 0, due: '2026-12-06' });
    expect(v.rev[ok.key]).toEqual({ k: 'm', s: 0, due: '2026-12-07' });
    expect(v.rev[easy.key]).toBeUndefined();
    expect(dueReviews(s, '2026-12-06').map((x) => x.p.key)).toContain(hard.key);
    expect(dueReviews(s, '2026-12-06').map((x) => x.p.key)).not.toContain(ok.key);
    setDone(s, v, hard, false, K);
    expect(dueReviews(s, '2026-12-06').map((x) => x.p.key)).not.toContain(hard.key); // unticked: no review until done again
    expect(v.rev[hard.key]).toBeDefined();
  });
  it('rating a finished part changes its reviews; rating replaces a difficulty set by hand', () => {
    const s = backup();
    const v = s.videos.find((x) => x.course === 'PLnesoC')!;
    const p = parts(s, v)[0];
    v.diffSet = { [p.key]: 5 };
    rate(s, v, p, 1, K);
    expect(v.rate![p.key]).toBe(1);
    expect(v.diffSet[p.key]).toBeUndefined();
    expect(v.rev?.[p.key]).toBeUndefined(); // not done yet
    v.done[p.key] = true;
    rate(s, v, p, 3, K);
    expect(v.rev[p.key]).toEqual({ k: 'h', s: 0, due: '2026-12-06' });
    rate(s, v, p, 1, K);
    expect(v.rev[p.key]).toBeUndefined();
  });
  it('the revise star on a finished chapter brings it back for review (like the Streamlit app)', () => {
    const s = backup();
    const v = s.videos.find((x) => x.course === 'PLnesoC')!;
    const p = parts(s, v)[0];
    v.done[p.key] = true;
    v.rate = { [p.key]: 1 }; // rated easy: no review…
    expect(toggleStar(s, v, p, K)).toEqual({ on: true, days: 2 }); // …until you star it
    expect(v.rev[p.key]).toMatchObject({ k: 'm', s: 0 });
    v.rev[p.key].s = 2; // two reviews into it
    v.rate[p.key] = 2;
    expect(toggleStar(s, v, p, K)).toEqual({ on: false, days: null }); // unstarring a chapter rated OK keeps its reviews
    expect(v.rev[p.key]).toMatchObject({ k: 'm', s: 2 });
    v.rate[p.key] = 1;
    toggleStar(s, v, p, K);
    toggleStar(s, v, p, K); // rated easy and unstarred again: nothing to review any more
    expect(v.rev[p.key]).toBeUndefined();
  });
  it('can be switched off', () => {
    const s = backup();
    s.settings.revise = false;
    const v = s.videos.find((x) => x.course === 'PLnesoC')!;
    const p = parts(s, v)[0];
    rate(s, v, p, 3, K);
    setDone(s, v, p, true, K);
    expect(v.rev?.[p.key]).toBeUndefined();
    expect(toggleStar(s, v, p, K).days).toBeNull();
    v.rev = { [p.key]: { k: 'h', s: 0, due: K } }; // one planned before it was switched off waits until it's on again
    expect(dueReviews(s, K)).toEqual([]);
    s.settings.revise = true;
    expect(dueReviews(s, K)).toHaveLength(1);
  });
  it('a topic finished with the ⏱ timer gets its reviews too, from the rating you give it', () => {
    const { s, v } = withBook();
    startSelf(s, 'c:' + s.courses[0].id, 'read', K, { vid: v.id, now: T0 / 1000 });
    finishRun(s, K, { rating: 3, now: T0 / 1000 + 1800 });
    expect(v.done['0']).toBe(true);
    expect(v.rev['0']).toEqual({ k: 'h', s: 0, due: '2026-12-06' });
    expect(REV.h[0]).toBe(1);
  });
});
