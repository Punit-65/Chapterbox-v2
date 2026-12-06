'use client';
// 🃏 Going through flashcards: the question, then the answer, then how well you knew it (1 again … 4 easy).
// A card you missed comes once more at the end (twice at most). Keys: Space or Enter shows the answer, 1–4 grade it.
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useStore } from './StoreProvider';
import { allCards, gradeCard, nextIv } from '@/lib/cards';
import { isCourse, isSelf, ownerOf, parts, today } from '@/lib/model';

const GRADES: [number, string][] = [[1, '↺ Again'], [2, '😬 Hard'], [3, '🙂 Good'], [4, '😎 Easy']];

export default function CardReview({ ids, onClose, watchLink = true }: { ids: string[]; onClose: () => void; watchLink?: boolean }) {
  const { store, update, toast } = useStore();
  const [deck, setDeck] = useState({ rest: ids, n: 0, again: {} as Record<string, number>, flip: false });
  const byId = new Map(allCards(store).map((x) => [x.id, x]));
  const live = deck.rest.filter((i) => byId.has(i)); // a card deleted meanwhile (here or on another device) is skipped
  const x = live.length ? byId.get(live[0])! : null;

  const close = (n: number, finished: boolean) => {
    if (n) toast(finished ? `🃏 Done! ${n} card${n !== 1 ? 's' : ''} reviewed` : `🃏 ${n} card${n !== 1 ? 's' : ''} reviewed`);
    onClose();
  };
  const finished = !x;
  useEffect(() => {
    if (finished) close(deck.n, true);
  }, [finished]); // eslint-disable-line react-hooks/exhaustive-deps

  const grade = (gr: number) => {
    if (!x) return;
    const id = x.id;
    update((s) => {
      const c = allCards(s).find((y) => y.id === id);
      if (c) gradeCard(c, gr, today(s));
    });
    setDeck((d) => {
      const i = d.rest.indexOf(id); // the card shown: the first one still there (any before it were deleted)
      if (i < 0) return d;
      const rest = d.rest.slice(i + 1);
      const again = { ...d.again };
      if (gr === 1 && (again[id] || 0) < 2) {
        again[id] = (again[id] || 0) + 1;
        rest.push(id); // missed: once more at the end
      }
      return { rest, n: d.n + 1, again, flip: false };
    });
  };

  // keys
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (!x || t?.closest('input, textarea, select, button, a, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!deck.flip && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault();
      setDeck((d) => ({ ...d, flip: true }));
    } else if (deck.flip && ['1', '2', '3', '4'].includes(e.key)) {
      e.preventDefault();
      grade(+e.key);
    } else if (e.key === 'Escape') close(deck.n, false);
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  if (!x) return null;
  const v = store.videos.find((y) => y.id === x.v);
  const p = v ? parts(store, v).find((y) => y.key === String(x.k)) : undefined;
  const o = v ? ownerOf(store, v) : null;
  const where = v && o ? o.title + (p && parts(store, v).length > 1 ? ` · ${p.title}` : isCourse(o) ? ` · ${v.title}` : '') : '';
  return (
    <div className="card review">
      <div className="row">
        <b className="grow">🃏 Flashcards · {deck.n + 1} / {deck.n + live.length}</b>
        <button onClick={() => close(deck.n, false)}>Stop</button>
      </div>
      <div className="q">{x.q}</div>
      {where && <div className="muted small">{where}</div>}
      {!deck.flip ? (
        <button className="primary big" onClick={() => setDeck((d) => ({ ...d, flip: true }))}>Show the answer</button>
      ) : (
        <>
          <div className="a">{x.a}</div>
          <div className="grades">
            {GRADES.map(([gr, label]) => {
              const iv = nextIv(x, gr);
              return (
                <button key={gr} className={gr === 3 ? 'primary' : ''} onClick={() => grade(gr)} title={`Key ${gr}`}>
                  {label} · {gr === 1 ? 'tomorrow' : `${iv} day${iv > 1 ? 's' : ''}`}
                </button>
              );
            })}
          </div>
          {watchLink && v && p && !isSelf(v) && (
            <Link className="small" href={`/watch?v=${encodeURIComponent(v.id)}&p=${p.idx}`}>▶ Watch this part</Link>
          )}
        </>
      )}
      <p className="muted small keys">Keys: Space shows the answer, then 1 (again) to 4 (easy).</p>
    </div>
  );
}
