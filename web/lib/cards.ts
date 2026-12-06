// 🃏 Flashcards: the website's format and its spaced repetition (a simple SM-2), so cards move between the old
// website, the Streamlit app and here. Ported from chapterbox/model.py.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { addDays, ownerOf, type Store, type Video } from './model';
import { newId } from './selfstudy';

/** A card: question q, answer a, for part k of video v. due: the day it comes up next; iv: days between, ef: how
 *  easy it is for you (SM-2's ease), n: right answers in a row, src: where it came from (you, notes, ai). */
export type Card = { id: string; v: string; k: string; q: string; a: string; due: string; iv: number; ef: number; n: number; src?: string; last?: string; [x: string]: any };
export type QA = { q: string; a: string };

const isObj = (x: any): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x);
/** The first n characters, counted like Python counts them (an emoji is one, not two). */
const cut = (t: string, n: number) => {
  const cs = [...t];
  return cs.length > n ? cs.slice(0, n).join('') : t;
};

export const allCards = (s: Store): Card[] => (Array.isArray(s.cards) ? s.cards.filter(isObj) : []) as Card[];
export const cardsFor = (s: Store, v: Video, key: string): Card[] => allCards(s).filter((x) => x.v === v.id && String(x.k) === String(key));

/** Add cards to a part, skipping empty ones and questions it already has. Returns how many were added. */
export function addCards(s: Store, v: Video, key: string, items: QA[], src: string, today: string, nowMs: number): number {
  const have = new Set(cardsFor(s, v, key).map((x) => String(x.q ?? '').trim().toLowerCase()));
  let n = 0;
  for (const it of items) {
    const q = String(it?.q || '').trim(), a = String(it?.a || '').trim();
    if (!q || !a || have.has(q.toLowerCase())) continue;
    if (!Array.isArray(s.cards)) s.cards = [];
    s.cards.push({ id: newId('k', nowMs), v: v.id, k: key, q: cut(q, 500), a: cut(a, 1500), due: today, iv: 0, ef: 2.5, n: 0, src });
    have.add(q.toLowerCase());
    n++;
  }
  return n;
}

/** Cards that come up today (or are late), of lectures and topics you still have. */
export function dueCards(s: Store, today: string): Card[] {
  const ids = new Set(s.videos.map((v) => v.id));
  return allCards(s).filter((x) => (x.due || '') <= today && ids.has(x.v));
}

/** JavaScript's Math.round, which the website used (the Python app copies it: 2.5 → 3). */
const jround = (x: number) => Math.floor(x + 0.5);

/** How well you knew it: 1 again (tomorrow), 2 hard, 3 good, 4 easy. Moves the card to the day it should come back. */
export function gradeCard(x: Card, gr: number, today: string) {
  let n = Math.trunc(+x.n || 0), iv: number = x.iv || 0, ef = +x.ef || 2.5;
  if (gr === 1) {
    n = 0;
    iv = 1;
    ef = Math.max(1.3, ef - 0.2);
  } else if (gr === 2) {
    iv = Math.max(1, jround((iv || 1) * 1.2));
    ef = Math.max(1.3, ef - 0.15);
    n += 1;
  } else if (gr === 3) {
    iv = n === 0 ? 1 : n === 1 ? 3 : jround(iv * ef);
    n += 1;
  } else {
    iv = n === 0 ? 3 : jround(Math.max(1, iv) * ef * 1.3);
    ef += 0.15;
    n += 1;
  }
  Object.assign(x, { n, iv, ef, due: addDays(today, iv), last: today });
}

/** The days until a card comes back if you grade it gr now. */
export function nextIv(x: Card, gr: number): number {
  const y = { ...x };
  gradeCard(y, gr, '2000-01-01');
  return y.iv;
}

/** Cards written in notes: a line "Q: …" and the next "A: …", or "word :: meaning". */
export function cardsFromNotes(text: string): QA[] {
  const out: QA[] = [];
  let q: string | null = null;
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    let m = line.match(/^Q\s*[:.)-]\s*(.+)$/isu);
    if (m) {
      q = m[1];
      continue;
    }
    if (q) {
      m = line.match(/^A\s*[:.)-]\s*(.+)$/isu);
      if (m) {
        out.push({ q, a: m[1] });
        q = null;
        continue;
      }
    }
    m = line.match(/^(.{2,160}?)\s*::\s*(.+)$/su);
    if (m) out.push({ q: m[1], a: m[2] });
  }
  return out;
}

/** Every card for Anki (File → Import), tagged with its course, like the website's export. */
export function cardsCsv(s: Store): string {
  const q = (x: unknown) => '"' + String(x ?? '').replace(/"/g, '""') + '"';
  const rows = ['#separator:Comma', '#html:false', '#tags column:3'];
  for (const x of allCards(s)) {
    const v = s.videos.find((y) => y.id === x.v);
    const tag = v ? 'ChapterBox::' + cut(String(ownerOf(s, v).title ?? '').replace(/\s+/g, '_'), 40) : 'ChapterBox';
    rows.push([q(x.q ?? ''), q(x.a ?? ''), q(tag)].join(','));
  }
  return rows.join('\n') + '\n';
}
