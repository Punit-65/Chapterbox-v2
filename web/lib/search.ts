// 🔎 One search over everything you wrote and study: chapter and lecture names, your notes, and your flashcards.
// Every word you type has to be there (in any order, any case), so "newton law" finds "Newton's second law".
// Results come best first: a match in a name beats one in a note or a card, and a whole-phrase match beats scattered
// words. Ported from chapterbox/search.py.
import { allCards } from './cards';
import { isCourse, isSelf, ownerOf, parts, type Owner, type Part, type Store, type Video } from './model';

export const KINDS = { chapter: '🎬 Chapter', note: '📝 Note', card: '🃏 Flashcard' } as const;
export type Kind = keyof typeof KINDS;
/** A result: what it is (title), where (subject, and the lecture in a course), text (the matching note or the card's
 *  answer), vid and key (the part to open), self (your own material), and for a card its q, a and id. */
export type Hit = {
  kind: Kind; vid: string; key: string; where: string; self: boolean; title: string; text: string; score: number;
  q?: string; a?: string; id?: string;
};

export const words = (q: string) => String(q || '').trim().toLowerCase().split(/\s+/).filter(Boolean);

const hit = (text: string, ws: string[]) => {
  const t = String(text || '').toLowerCase();
  return ws.length > 0 && ws.every((w) => t.includes(w));
};

/** The part of a long text around the first word found, on one line. */
export function snippet(text: string, ws: string[], width = 160): string {
  const t = String(text || '').split(/\s+/).filter(Boolean).join(' ');
  if (t.length <= width) return t;
  const low = t.toLowerCase();
  const found = ws.map((w) => low.indexOf(w)).filter((i) => i >= 0);
  const at = found.length ? Math.min(...found) : 0;
  let a = Math.max(0, at - Math.floor(width / 3));
  let b = Math.min(t.length, a + width);
  a = Math.max(0, b - width);
  const low16 = (i: number) => i < t.length && t.charCodeAt(i) >= 0xdc00 && t.charCodeAt(i) <= 0xdfff;
  if (low16(a)) a++; // never cut an emoji in half
  if (b < t.length && low16(b)) b--;
  return (a ? '…' : '') + t.slice(a, b).trim() + (b < t.length ? '…' : '');
}

function score(kind: Kind, text: string, q: string): number {
  const low = String(text || '').toLowerCase();
  return { chapter: 30, note: 20, card: 10 }[kind] + (low.includes(q) ? 8 : 0) + (low.startsWith(q) ? 4 : 0);
}

/** A part's name with its number in the lecture ("3. Pointers"), or the lecture's title when it is one piece. */
export const partTitle = (s: Store, o: Owner, v: Video, p: Part) =>
  parts(s, v).length > 1 ? `${p.idx + 1}. ${p.title}` : isCourse(o) ? v.title : p.title;

/** A chapter's name as the pages show it; a lecture or topic that is one piece goes by its own title. */
const nameOf = (s: Store, o: Owner, v: Video, p: Part, n: number, own: boolean) => (n <= 1 ? v.title : own ? p.title : partTitle(s, o, v, p));

export function search(s: Store, query: string, kinds: Set<Kind> | null = null, limit = 60): Hit[] {
  const ws = words(query);
  if (!ws.length) return [];
  const q = ws.join(' ');
  const ks = kinds?.size ? kinds : new Set(Object.keys(KINDS) as Kind[]);
  const out: Hit[] = [];
  const byId = new Map(s.videos.map((v) => [v.id, v]));
  for (const v of s.videos) {
    const o = ownerOf(s, v);
    const own = isSelf(v) || isSelf(o);
    const ps = parts(s, v);
    for (const p of ps) {
      const title = nameOf(s, o, v, p, ps.length, own);
      const where = o.title + (isCourse(o) && ps.length > 1 && !own ? ` · ${v.title}` : '');
      const base = { vid: v.id, key: p.key, where, self: own, title };
      // "calculus limits" finds the Limits chapter of Calculus
      if (ks.has('chapter') && hit(`${title} ${v.title} ${o.title}`, ws)) out.push({ ...base, kind: 'chapter', text: '', score: score('chapter', title, q) });
      const note = v.notes?.[p.key] || '';
      if (ks.has('note') && note && hit(note, ws)) out.push({ ...base, kind: 'note', text: snippet(note, ws), score: score('note', note, q) });
    }
  }
  if (ks.has('card'))
    for (const x of allCards(s)) {
      const qa = `${x.q ?? ''}\n${x.a ?? ''}`;
      if (!hit(qa, ws)) continue;
      const v = byId.get(x.v);
      const p = v && parts(s, v).find((y) => y.key === String(x.k));
      if (!v || !p) continue;
      const o = ownerOf(s, v);
      const own = isSelf(v) || isSelf(o);
      const title = nameOf(s, o, v, p, parts(s, v).length, own);
      out.push({
        kind: 'card', vid: v.id, key: p.key, where: title === o.title ? o.title : `${o.title} · ${title}`, self: own, title: String(x.q ?? ''),
        text: String(x.a ?? ''), q: String(x.q ?? ''), a: String(x.a ?? ''), id: x.id, score: score('card', qa, q),
      });
    }
  out.sort((a, b) => b.score - a.score); // stable: the same score keeps the order of your courses
  return out.slice(0, limit);
}
