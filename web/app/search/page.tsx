'use client';
// 🔎 Search: one box for your chapter names, your notes and your flashcards.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import Page from '@/components/Page';
import { useStore } from '@/components/StoreProvider';
import { search, words, type Hit, type Kind } from '@/lib/search';
import { parts } from '@/lib/model';

const FILTERS: [Kind | 'all', string][] = [['all', 'Everything'], ['chapter', 'Chapters'], ['note', 'Notes'], ['card', 'Flashcards']];
const KIND: Record<Kind, string> = { chapter: 'Chapter', note: 'Note', card: 'Flashcard' };

export default function SearchPage() {
  const { store } = useStore();
  const [q, setQ] = useState(() => (typeof location !== 'undefined' ? new URLSearchParams(location.search).get('q') || '' : ''));
  const [f, setF] = useState<Kind | 'all'>('all');
  // the address keeps the words, so ← back from a result comes back to them
  useEffect(() => {
    history.replaceState(null, '', q.trim() ? `/search?q=${encodeURIComponent(q.trim())}` : '/search');
  }, [q]);
  const found = words(q).length ? search(store, q, f === 'all' ? null : new Set([f])) : [];
  return (
    <Page>
      <h1>Search</h1>
      <input type="search" className="big" autoFocus value={q} aria-label="Search" placeholder="A chapter, a word in your notes, a flashcard…" onChange={(e) => setQ(e.target.value)} />
      <div className="tabs" style={{ marginTop: '.6rem' }}>
        {FILTERS.map(([k, label]) => <button key={k} className={f === k ? 'on' : ''} onClick={() => setF(k)}>{label}</button>)}
      </div>
      {!words(q).length ? (
        <p className="muted small">Every word has to be there, in any order: &quot;newton law&quot; finds &quot;Newton&apos;s second law&quot;.</p>
      ) : !found.length ? (
        <p className="muted">Nothing found for “{q.trim()}”.</p>
      ) : (
        <div className="card">
          <div className="bh">{found.length}{found.length >= 60 ? '+' : ''} found</div>
          {found.map((r, i) => <Result key={`${r.kind}|${r.vid}|${r.key}|${r.id || ''}|${i}`} r={r} />)}
        </div>
      )}
    </Page>
  );
}

function Result({ r }: { r: Hit }) {
  const { store } = useStore();
  const v = store.videos.find((x) => x.id === r.vid);
  const p = v ? parts(store, v).find((x) => x.key === r.key) : undefined;
  const href = r.self ? '/study?tab=material' : `/watch?v=${encodeURIComponent(r.vid)}&p=${p?.idx ?? 0}&play=0`;
  return (
    <div className="li result">
      <div className="grow">
        <div className="s">{KIND[r.kind]} · {r.where}</div>
        <div className="t pre">{r.title}</div>
        {r.kind === 'note' && <div className="small snippet">{r.text}</div>}
        {r.kind === 'card' && (
          <details className="small">
            <summary>Show the answer</summary>
            <div className="pre">{r.a}</div>
          </details>
        )}
      </div>
      <Link className="btn" href={href} title={r.self ? 'Open it in Self study' : 'Open this chapter on Watch'}>Open</Link>
    </div>
  );
}
