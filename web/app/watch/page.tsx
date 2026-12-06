'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import CardsPanel from '@/components/CardsPanel';
import Page from '@/components/Page';
import Player, { type PlayerControl } from '@/components/Player';
import { useStore } from '@/components/StoreProvider';
import { cardsFor } from '@/lib/cards';
import { addDoubt, doubtNote, doubtsIn, hasOpenDoubts, sameDoubt, setDoubtNote, type Doubt } from '@/lib/home';
import {
  autoNext, findOwner, fmt, ownerKey, partName, ownerOf, ownerVideos, parts, progress, rate, resume, setDone, today, toggleStar, watched,
  ytOwners, type Part, type Video,
} from '@/lib/model';
import { splitLectures } from '@/lib/youtube';

export default function WatchPage() {
  return (
    <Suspense>
      <Watch />
    </Suspense>
  );
}

type Sel = { vid: string; idx: number; nonce: number; play: boolean };

function Watch() {
  const { store, update, toast } = useStore();
  const q = useSearchParams();
  const subjects = ytOwners(store);

  const initial = (): Sel | null => {
    const v = store.videos.find((x) => x.id === q.get('v')) ?? store.videos.find((x) => x.id === store.currentId);
    if (v) return { vid: v.id, idx: Math.max(0, +(q.get('p') ?? v.lastChapter ?? 0) || 0), nonce: 0, play: !!q.get('v') && q.get('play') !== '0' };
    const r = subjects[0] && resume(store, subjects[0]);
    return r ? { vid: r.v.id, idx: r.p.idx, nonce: 0, play: false } : null;
  };
  const [sel, setSel] = useState<Sel | null>(initial);
  const [filter, setFilter] = useState<'all' | 'todo'>('all');
  const control = useRef<PlayerControl | null>(null);

  const v = sel ? store.videos.find((x) => x.id === sel.vid) : undefined;
  const ps = v ? parts(store, v) : [];
  const p: Part | undefined = v ? ps[Math.min(sel!.idx, ps.length - 1)] : undefined;
  const owner = v ? ownerOf(store, v) : null;
  const vids = owner ? ownerVideos(store, owner) : [];

  // the address follows what's playing, so reloading or sharing the link opens the same chapter
  useEffect(() => {
    if (v && p) history.replaceState(null, '', `/watch?v=${encodeURIComponent(v.id)}&p=${p.idx}`);
  }, [v?.id, p?.idx]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (vid: string, idx: number, play = true) => setSel((s) => ({ vid, idx, nonce: (s?.nonce ?? 0) + 1, play }));

  /** the part after this one: the next chapter, else the first of the next lecture in the course */
  const next = useMemo(() => {
    if (!v || !p) return null;
    if (p.idx + 1 < ps.length) return { vid: v.id, idx: p.idx + 1 };
    const i = vids.findIndex((x) => x.id === v.id);
    return i >= 0 && i + 1 < vids.length ? { vid: vids[i + 1].id, idx: 0 } : null;
  }, [v, p, ps.length, vids]);
  const prev = useMemo(() => {
    if (!v || !p) return null;
    if (p.idx > 0) return { vid: v.id, idx: p.idx - 1 };
    const i = vids.findIndex((x) => x.id === v.id);
    return i > 0 ? { vid: vids[i - 1].id, idx: parts(store, vids[i - 1]).length - 1 } : null;
  }, [v, p, vids, store]);

  // time watched: kept every 10 seconds, saved a little later
  const lastKept = useRef(0);
  const onTime = (secs: number) => {
    if (!v || !p || Math.abs(secs - lastKept.current) < 10) return;
    lastKept.current = secs;
    update((s) => void watched(s, v, p, secs, today(s)), { delay: 15000 });
  };
  const onEnd = () => {
    if (!v || !p) return;
    update((s) => {
      watched(s, v, p, p.len ?? 0, today(s));
      setDone(s, v, p, true, today(s));
    }, { toast: `✓ ${partName(v, p)}` });
    if (autoNext(store) && next) go(next.vid, next.idx, true);
  };
  useEffect(() => {
    lastKept.current = 0;
  }, [sel?.vid, sel?.idx, sel?.nonce]);

  // keys: Shift+N / Shift+P for the next / previous chapter
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t?.closest('input, textarea, select') || !e.shiftKey) return;
      if (e.key === 'N' && next) go(next.vid, next.idx);
      if (e.key === 'P' && prev) go(prev.vid, prev.idx);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [next, prev]);

  if (!v || !p || !owner)
    return (
      <Page>
        <h1>▶️ Watch</h1>
        <div className="card">
          <p>Nothing to watch yet.</p>
          <Link className="btn primary" href="/courses">📚 Add a course</Link>
        </div>
      </Page>
    );

  const toggle = (vv: Video, pp: Part) => {
    const on = !vv.done[pp.key];
    update((s) => setDone(s, vv, pp, on, today(s)), { toast: on ? `✓ ${partName(vv, pp)}` : 'Unticked' });
  };
  const star = () => {
    let res = { on: false, days: null as number | null };
    update((s) => void (res = toggleStar(s, v, p, today(s))));
    toast((res.on ? '⭐ Added to your revise list' : '☆ Removed from your revise list') +
      (res.days ? `. It comes back for a review in ${res.days} day${res.days > 1 ? 's' : ''}` : ''));
  };
  /** ❓ Confused here: mark this moment, to come back to it. */
  const confused = () => {
    const t = control.current?.now();
    if (t == null) return toast('❓ Play the video first, then press ❓ when something doesn’t click');
    let d: Doubt | null = null;
    update((s) => {
      const vv = s.videos.find((x) => x.id === v.id);
      if (vv) d = addDoubt(vv, t, Date.now());
    });
    toast(d ? `❓ Marked ${fmt(t - p.start)}. Write what confused you under ❓ Confusing moments` : '❓ Already marked here');
  };
  const reviewsOn = store.settings?.revise !== false;
  const nCards = cardsFor(store, v, p.key).length;
  const pr = progress(store, owner);

  return (
    <Page wide>
      <div className="watch">
        <div className="main">
          <Player ytId={v.ytId} start={p.start} end={p.end} nonce={sel!.nonce} autoplay={sel!.play} onTime={onTime} onEnd={onEnd} control={control} />
          <h1 style={{ marginTop: '.8rem', fontSize: '1.25rem' }}>{partName(v, p)}</h1>
          <p className="muted small">
            {partName(v, p) !== v.title && `${v.title} · `}{fmt(p.start)}{p.end ? ` – ${fmt(p.end)}` : ''}
          </p>
          <div className="row" style={{ margin: '.6rem 0' }}>
            <button disabled={!prev} onClick={() => prev && go(prev.vid, prev.idx)} title="Shift+P">⏮ Previous</button>
            <button className={v.done[p.key] ? '' : 'primary'} disabled={!!v.done[p.key] && !next} onClick={() => {
              if (!v.done[p.key]) toggle(v, p);
              if (next) go(next.vid, next.idx);
            }}>
              {v.done[p.key] ? 'Next ⏭' : '✓ Done, next'}
            </button>
            <button disabled={!next} onClick={() => next && go(next.vid, next.idx)} title="Shift+N">Skip ⏭</button>
            <button onClick={confused} title="Confused here? Mark this moment and come back to it">❓ Confused</button>
            <button className={v.stars?.[p.key] ? 'starred' : ''} onClick={star}
              title="Your revise list: a starred chapter comes back for spaced reviews after you finish it">
              {v.stars?.[p.key] ? '★ Revise' : '☆ Revise'}
            </button>
            <label className="row small" style={{ margin: 0 }}>
              <input type="checkbox" checked={autoNext(store)} onChange={(e) => update((s) => {
                s.settings.autoNext = e.target.checked;
                if (s.py && 'autonext' in s.py) s.py.autonext = e.target.checked;
              })} />
              Play the next chapter by itself
            </label>
            <a className="btn" href={`https://www.youtube.com/watch?v=${v.ytId}&t=${p.start}s`} target="_blank" rel="noreferrer">YouTube ↗</a>
          </div>
          <div className="row small">
            How did it go?
            {([[1, '😀 Easy'], [2, '😐 OK'], [3, '😵 Hard']] as const).map(([r, label]) => (
              <button key={r} className={v.rate?.[p.key] === r ? 'primary' : ''} onClick={() => update((s) => rate(s, v, p, r, today(s)), {
                toast: r === 1 ? '😀 Marked easy' : r === 2 ? '😐 Got it' : reviewsOn ? '😵 Marked hard: it comes back for a quick review' : '😵 Marked hard',
              })}>{label}</button>
            ))}
          </div>
          {!v.chapters.length && (
            <div className="card small">
              This lecture has no chapters.{' '}
              <button onClick={() => update((s) => { void s; splitLectures([v], 20); }, { toast: '✂️ Split into 20-minute parts' })} disabled={!v.duration}>
                ✂️ Split into 20-minute parts
              </button>
              {!v.duration && <span className="muted"> (its length isn&apos;t known yet: add it again from 📚 Courses)</span>}
            </div>
          )}
        </div>
        <div className="notes">
          <Doubts key={`d|${v.id}|${p.key}`} v={v} p={p} what={ps.length > 1 ? 'chapter' : 'video'} onJump={(t) => control.current?.seek(t)} />
          <Notes key={`${v.id}|${p.key}`} v={v} p={p} />
          <details className="card flash">
            <summary>🃏 Flashcards for this {ps.length > 1 ? 'chapter' : 'video'}{nCards ? ` (${nCards})` : ''}</summary>
            <CardsPanel key={`${v.id}|${p.key}`} v={v} p={p} />
          </details>
        </div>

        <aside className="parts">
          <div className="head">
            <select value={ownerKey(owner)} onChange={(e) => {
              const o = findOwner(store, e.target.value);
              const r = o && resume(store, o);
              if (r) go(r.v.id, r.p.idx, false);
            }}>
              {subjects.map((o) => <option key={ownerKey(o)} value={ownerKey(o)}>{o.title}</option>)}
            </select>
            <div className="muted small" style={{ marginTop: '.4rem' }}>{pr.done}/{pr.total} done</div>
            <div className="bar"><i style={{ width: `${pr.total ? (pr.done / pr.total) * 100 : 0}%` }} /></div>
            <div className="tabs">
              <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>All</button>
              <button className={filter === 'todo' ? 'on' : ''} onClick={() => setFilter('todo')}>To do</button>
            </div>
          </div>
          {vids.map((vv) => {
            const list = parts(store, vv).filter((pp) => filter === 'all' || !vv.done[pp.key] || (vv.id === v.id && pp.idx === p.idx));
            if (!list.length) return null;
            return (
              <div key={vv.id}>
                {vids.length > 1 && <div className="lecture-title">{vv.title}</div>}
                {list.map((pp) => {
                  const on = vv.id === v.id && pp.idx === p.idx;
                  const done = !!vv.done[pp.key];
                  return (
                    <div key={pp.key} className={`part${on ? ' on' : ''}${done ? ' done' : ''}`} onClick={() => go(vv.id, pp.idx)} ref={on ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}>
                      <button className={`tick${done ? ' on' : ''}`} aria-label={done ? 'Untick' : 'Tick'} onClick={(e) => { e.stopPropagation(); toggle(vv, pp); }}>
                        {done ? '✓' : ''}
                      </button>
                      <span className="t">
                        {pp.title}
                        {vv.stars?.[pp.key] ? <span className="star" title="On your revise list"> ★</span> : null}
                        {hasOpenDoubts(vv, pp) ? <span title="Confusing moments to clear up"> ❓</span> : null}
                      </span>
                      <span className="len">{pp.len ? fmt(pp.len) : ''}</span>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </aside>
      </div>
    </Page>
  );
}

/** ❓ Confusing moments in this chapter: jump back to each one, say what was confusing, clear it or delete it. */
function Doubts({ v, p, what, onJump }: { v: Video; p: Part; what: string; onJump: (secs: number) => void }) {
  const { update } = useStore();
  const ds = doubtsIn(v, p);
  const open = ds.filter((d) => !d.ok);
  /** change a mark in the store (found again by its id: the store may hold a newer copy of the video) */
  const change = (d: Doubt, fn: (dd: Doubt, vv: Video) => void, toast?: string) =>
    update((s) => {
      const vv = s.videos.find((x) => x.id === v.id);
      const dd = vv && (Array.isArray(vv.doubts) ? vv.doubts : []).find((z: Doubt) => sameDoubt(z, d));
      if (vv && dd) fn(dd, vv);
    }, { toast });
  return (
    <details className="card doubts" open={open.length > 0}>
      <summary>❓ Confusing moments in this {what}{open.length ? ` (${open.length})` : ''}</summary>
      {!ds.length && (
        <p className="muted small">Press ❓ Confused under the video the moment something doesn&apos;t click. It shows up here so you can come back to it.</p>
      )}
      {[...open, ...ds.filter((d) => d.ok)].map((d, i) => {
        const rel = Math.max(0, (d.t || 0) - p.start);
        return (
          <div className={`doubt${d.ok ? ' ok' : ''}`} key={d.id || `t${d.t}-${i}`}>
            <button title="Jump back to this moment" onClick={() => onJump(p.start + Math.max(0, Math.trunc(rel) - 5))}>⏱ {fmt(rel)}</button>
            <input type="text" defaultValue={doubtNote(d)} disabled={!!d.ok} maxLength={200} aria-label="What was confusing?"
              placeholder="What was confusing? (Enter to save)"
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              onBlur={(e) => {
                const t = e.target.value.trim();
                if (t !== doubtNote(d)) change(d, (dd) => setDoubtNote(dd, t), '📝 Saved');
              }} />
            <button title={d.ok ? 'Put it back in the queue' : 'It makes sense now: clear it'}
              onClick={() => change(d, (dd) => void (dd.ok = dd.ok ? 0 : Date.now()), d.ok ? '↩ Back in the queue' : '✓ Cleared. Nice!')}>
              {d.ok ? '↩' : '✓'}
            </button>
            <button title="Delete this mark" aria-label="Delete this mark"
              onClick={() => change(d, (dd, vv) => void (vv.doubts = vv.doubts.filter((z: Doubt) => z !== dd)), '🗑 Deleted')}>🗑</button>
          </div>
        );
      })}
    </details>
  );
}

function Notes({ v, p }: { v: Video; p: Part }) {
  const { update } = useStore();
  const [text, setText] = useState(v.notes?.[p.key] || '');
  return (
    <div style={{ marginTop: '1rem' }}>
      <label htmlFor="notes">📝 Notes for this chapter</label>
      <textarea id="notes" value={text} placeholder={'What you want to remember… Lines like "Q: …" then "A: …", or "term :: meaning", can become flashcards (🃏 below).'} onChange={(e) => {
        const t = e.target.value;
        setText(t);
        update(() => {
          if (t.trim()) v.notes[p.key] = t;
          else delete v.notes[p.key];
        }, { delay: 1500 });
      }} />
    </div>
  );
}
