'use client';
// 🃏 Flashcards for one chapter or topic: its cards, a new one, cards from your notes ("Q: …" + "A: …" lines or
// "term :: meaning"), and practising them right here.
import { useState, type FormEvent } from 'react';
import CardReview from './CardReview';
import { useStore } from './StoreProvider';
import { addCards, cardsFor, cardsFromNotes } from '@/lib/cards';
import { today, type Part, type Video } from '@/lib/model';

export default function CardsPanel({ v, p }: { v: Video; p: Part }) {
  const { store, update, toast } = useStore();
  const cards = cardsFor(store, v, p.key);
  const [q, setQ] = useState('');
  const [a, setA] = useState('');
  const [sure, setSure] = useState('');
  const [practise, setPractise] = useState<string[] | null>(null);
  if (practise) return <CardReview ids={practise} onClose={() => setPractise(null)} watchLink={false} />;

  /** Adds the cards to this part (as it is in your data now) and says how many were new. */
  const addAll = (items: { q: string; a: string }[], src: string) => {
    let n = 0;
    update((s) => {
      const vv = s.videos.find((x) => x.id === v.id);
      if (vv) n = addCards(s, vv, p.key, items, src, today(s), Date.now());
    });
    return n;
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!q.trim() || !a.trim()) return toast('Write a question and an answer');
    if (!addAll([{ q, a }], 'you')) return toast('That question is already here');
    toast('🃏 Card added');
    setQ('');
    setA('');
  };
  const fromNotes = () => {
    const found = cardsFromNotes(v.notes?.[p.key] || '');
    const n = found.length ? addAll(found, 'notes') : 0;
    toast(n ? `🃏 Made ${n} card${n > 1 ? 's' : ''} from your notes` : found.length ? 'Those cards are already here'
      : 'No "Q: … / A: …" or "term :: meaning" lines in your notes yet');
  };

  return (
    <div className="cardsbox">
      {cards.map((x) => (
        <div className="fc" key={x.id}>
          <div className="grow">
            <b className="pre">{x.q}</b>
            <div className="pre muted">{x.a}</div>
          </div>
          {sure !== x.id ? (
            <button className="link" title="Delete this card" onClick={() => setSure(x.id)}>🗑</button>
          ) : (
            <span className="row">
              <button className="danger" onClick={() => {
                update((s) => void (s.cards = (s.cards || []).filter((y: { id?: string }) => y?.id !== x.id)), { toast: '🗑 Card deleted' });
                setSure('');
              }}>Delete</button>
              <button onClick={() => setSure('')}>Keep</button>
            </span>
          )}
        </div>
      ))}
      {!cards.length && <p className="muted small">No cards here yet.</p>}
      <form onSubmit={add}>
        <input type="text" value={q} maxLength={500} placeholder="Question (front)" aria-label="Question" onChange={(e) => setQ(e.target.value)} />
        <textarea value={a} maxLength={1500} rows={2} placeholder="Answer (back)" aria-label="Answer" onChange={(e) => setA(e.target.value)} />
        <div className="row">
          <button type="submit">➕ Add card</button>
          <button type="button" onClick={fromNotes} title='Lines in your notes like "Q: …" with "A: …" on the next line, or "term :: meaning"'>
            📝 Make cards from my notes
          </button>
          {cards.length > 0 && (
            <button type="button" className="primary" onClick={() => setPractise(cards.map((x) => x.id))}>▶ Practise these ({cards.length})</button>
          )}
        </div>
      </form>
    </div>
  );
}
