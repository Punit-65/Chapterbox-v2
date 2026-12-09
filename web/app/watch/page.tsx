'use client';
// ▶ Watch, like the old ChapterBox website: the player plays one chapter as its own clip (its own 0:00 → end), the
// lecture's chapters beside it, your playlists with their lectures on the left, and the chapter's buttons, notes,
// ❓ confusing moments and 🃏 flashcards under it. Ported from chapterbox/ui/watch.py.
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import CardsPanel from '@/components/CardsPanel';
import { FirstMinutes } from '@/components/FirstDay';
import Practice from '@/components/Practice';
import { Quiz, useNameParts } from '@/components/Claude';
import Page from '@/components/Page';
import Player, { type PlayerControl } from '@/components/Player';
import { useBrain } from '@/components/Coach';
import { useStore } from '@/components/StoreProvider';
import { ChapterList, LectureList } from '@/components/WatchLists';
import { cardsFor } from '@/lib/cards';
import { unitDone, type PUnit } from '@/lib/coach/planner';
import { followFree, pageFor, runRange, startFree } from '@/lib/coach/session';
import { addDoubt, doubtNote, doubtsIn, sameDoubt, setDoubtNote, type Doubt } from '@/lib/home';
import {
  autoNext, findPart, findVideo, fmt, fmtDur, isCourse, lectureNum, ownerKey, ownerOf, ownerVideos, partLen, partName, parts, rate, reachOf, setDone,
  played, today, toggleStar, watched, ytOwners, type Part, type Store, type Video,
} from '@/lib/model';
import {
  chapterItems, firstOpen, lectureGroups, lectureProgress, lectureToOpen, level, neighbours, nextLecture, playable, resumeAt, thumb, type Spot,
} from '@/lib/watch';
import { isNewcomer } from '@/lib/firstday';
import { brainOf } from '@/lib/ml';
import { finishPart, needsPractice, watchedOnly } from '@/lib/practice';
import { running } from '@/lib/selfstudy';
import { cloudOn } from '@/lib/supabase';
import { splitLectures } from '@/lib/youtube';

export default function WatchPage() {
  return (
    <Suspense>
      <Watch />
    </Suspense>
  );
}

/** What is open: a part of a lecture, where in it to start (seconds into it), and whether to play right away. nonce
 *  changes on every pick, so picking the same part again starts it again. */
type Sel = { vid: string; idx: number; from: number; nonce: number; play: boolean };
const FACES = [[1, '😀 Easy'], [2, '😐 OK'], [3, '😵 Hard']] as const;
/** Auto-play doesn't start the next chapter by itself after this long without you touching the page (ms): chapters
 *  playing on for someone who went away would all count as watched. */
const AWAY = 30 * 60_000;
/** The video as the store holds it now, found again by its id: change that one, not a copy kept from an earlier render
 *  (the store may hold a newer copy of it, so a change to the old one would be lost). */
const inStore = (s: Store, v: Video) => s.videos.find((x) => x.id === v.id);

function Watch() {
  const { store, rev, update, toast } = useStore();
  const brain = useBrain();
  const nameSplit = useNameParts();
  const q = useSearchParams();
  const groups = useMemo(() => lectureGroups(store), [rev]); // eslint-disable-line react-hooks/exhaustive-deps

  /** the part the address asks for (?v= lecture, ?p= part, ?t= seconds into it), if it can be played */
  const asked = (): Sel | null => {
    const vv = store.videos.find((x) => x.id === q.get('v'));
    if (!playable(vv)) return null;
    const ps = parts(store, vv);
    const pi = q.get('p');
    const p = pi !== null && /^\d+$/.test(pi) && ps[+pi] ? ps[+pi] : firstOpen(store, vv);
    const t = q.get('t'); // a moment in it (seconds into the part), e.g. a confusing moment to watch again
    const at = t !== null && /^\d+$/.test(t) ? Math.min(+t, Math.max(0, partLen(vv, p) - 1)) : resumeAt(vv, p);
    return { vid: vv.id, idx: p.idx, from: at, nonce: 0, play: q.get('play') !== '0' };
  };
  const initial = (): Sel | null => {
    const a = asked();
    if (a) return a;
    // where you were last, else your first lecture: at the first part not done yet (where you stopped in it)
    const last = store.videos.find((x) => x.id === store.currentId);
    const v = playable(last) ? last : store.videos.find((x) => playable(x));
    if (!v) return null;
    const p = firstOpen(store, v);
    return { vid: v.id, idx: p.idx, from: resumeAt(v, p), nonce: 0, play: false };
  };
  const [sel, setSel] = useState<Sel | null>(initial);
  const control = useRef<PlayerControl | null>(null);
  // Already on Watch and the address changes (a lecture or moment opened from the bar, 🔎 Search, or Back/Forward):
  // open what it asks for. Not when it only follows what's playing (below), so that doesn't start the part again.
  const addr = `${q.get('v')}|${q.get('p')}|${q.get('t')}`;
  const seenAddr = useRef(addr);
  useEffect(() => {
    if (seenAddr.current === addr) return;
    seenAddr.current = addr;
    const a = asked();
    if (!a || (sel && a.vid === sel.vid && a.idx === sel.idx && q.get('t') === null)) return;
    setSel((old) => ({ ...a, nonce: (old?.nonce ?? 0) + 1 }));
  }, [addr]); // eslint-disable-line react-hooks/exhaustive-deps

  const v = sel ? store.videos.find((x) => x.id === sel.vid) : undefined;
  const ps = v ? parts(store, v) : [];
  const p: Part | undefined = v ? ps[Math.min(sel!.idx, ps.length - 1)] : undefined;
  const owner = v ? ownerOf(store, v) : null;
  const vids = owner ? ownerVideos(store, owner) : [];

  // the address follows what's playing, so reloading or sharing the link opens the same chapter
  useEffect(() => {
    if (v && p) history.replaceState(null, '', `/watch?v=${encodeURIComponent(v.id)}&p=${p.idx}`);
  }, [v?.id, p?.idx]); // eslint-disable-line react-hooks/exhaustive-deps
  // remembered, so Watch opens here next time
  useEffect(() => {
    if (v && store.currentId !== v.id) update((s) => void (s.currentId = v.id), { delay: 5000 });
  }, [v?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  /** open a part (by default where you stopped in it, or at its start when it's done) */
  const go = (vid: string, idx: number, play = true, from?: number) =>
    setSel((old) => {
      const vv = store.videos.find((x) => x.id === vid);
      const pp = vv ? parts(store, vv)[idx] : undefined;
      return { vid, idx, from: from ?? (vv && pp ? resumeAt(vv, pp) : 0), nonce: (old?.nonce ?? 0) + 1, play };
    });
  const goTo = (t: Spot | null, play = true) => t && go(t.v.id, t.p.idx, play);
  /** a lecture picked in the list: its first part not done yet */
  const openLecture = (id: string, play = true) => {
    const vv = store.videos.find((x) => x.id === id);
    if (playable(vv)) go(vv.id, firstOpen(store, vv).idx, play);
  };

  const { prev, next } = useMemo(() => (v && p ? neighbours(store, v, p) : { prev: null, next: null }), [v, p, rev]); // eslint-disable-line react-hooks/exhaustive-deps

  // a coach session that plans only a stretch of this chapter: the player plays that stretch (from where you start it)
  const run = running(store);
  const rr = v && p ? runRange(run, v.id, p.key) : null;
  const to = rr && rr.to != null && rr.to > 0 ? rr.to : null;
  const from = sel ? (to == null || sel.from < to - 1 ? sel.from : Math.min(rr!.from, to - 1)) : 0;
  // ⏱ timing a chapter yourself: the chapters of the same subject you move on to count too
  useEffect(() => {
    if (!v || !p || !run?.free || run.self || run.units?.some((u) => u.vid === v.id && String(u.key) === p.key)) return;
    if (ownerKey(ownerOf(store, v)) === run.s) update((s) => void followFree(s, v.id, p.key), { delay: 5000 });
  }, [v?.id, p?.key, run?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // how far you got: kept every 5 seconds of video, saved a little later
  const lastKept = useRef(-1);
  useEffect(() => {
    lastKept.current = -1;
  }, [sel?.vid, sel?.idx, sel?.nonce]);
  const onPos = (t: number, start: number) => {
    if (!v || !p) return;
    const secs = t - p.start;
    if (Math.abs(secs - lastKept.current) < 5) return;
    lastKept.current = secs;
    update((s) => {
      const vv = inStore(s, v);
      if (vv) watched(s, vv, p, secs, today(s), start - p.start);
    }, { delay: 15000 });
  };
  /** the video really played for secs seconds: that is the study time it counts (not its length, not how far you jumped) */
  const onPlayed = (secs: number) => {
    if (!v) return;
    const id = v.id;
    update((s) => {
      const vv = s.videos.find((x) => x.id === id);
      if (vv) played(s, vv, secs, today(s));
    }, { delay: 15000 });
  };
  /** The chapter (or a session's stretch of it) played to its end. It counts as watched only as far as you really
   *  watched it: a chapter is done when you watched it to its end, not when you jumped there. Then the next one starts
   *  by itself (if you want that): in a session only its own parts, and not for someone who went away a while ago. */
  const onEnd = ({ from: start, at, idle }: { from: number; at: number; idle: number }) => {
    if (!v || !p) return;
    const len = partLen(v, p);
    const end = to ?? (len || Math.max(0, at - p.start)); // where what played ends, in the chapter
    const got = { reach: 0, done: false, was: !!v.done[p.key], prac: false };
    update((s) => {
      const vv = inStore(s, v);
      if (!vv) return;
      watched(s, vv, p, end, today(s), start - p.start);
      got.reach = reachOf(vv, p);
      if ((to == null || to >= len - 5) && got.reach >= (len || end) - 5 && !vv.done[p.key])
        finishPart(s, vv, p, today(s), (x, y) => brainOf(s).difficulty(s, x, y)); // (a coding chapter: once its 🧩 task is solved)
      got.done = !!vv.done[p.key];
      got.prac = needsPractice(s, vv, p);
    });
    const all = got.done || got.reach >= end - 5;
    if (all && got.prac && to == null) {
      // watched, but a coding chapter is done only once you solve its task: no rolling on to the next video
      toast('🧩 Chapter watched. Solve its practice task to finish it');
      document.getElementById('practice')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (!all)
      toast(`⏭ You skipped ahead, so only what you watched counts (up to ${fmt(got.reach)}).` +
        (to == null ? ' Tick Mark done if you already know this chapter' : ' Play on from there to finish this part'));
    else if (to != null && !got.done) toast('✅ Part watched. Press ✓ Done on the session bar when you are done studying');
    else toast(`✓ ${partName(v, p)}`);
    if (!autoNext(store)) return;
    const away = idle >= AWAY;
    if (run && run.units?.length && pageFor(store, run) === 'watch' && !run.free) {
      // a lecture session: only its own parts play on, and its timer stops on ✓ Done (a chapter you time yourself goes
      // on to the next chapter like without a timer, and takes it in)
      const u = run.units.find((x) => !unitDone(store, x as PUnit) && !(x.vid === v.id && String(x.key) === p.key));
      const vv = u ? findVideo(store, u.vid) : null, pp = u && vv ? findPart(store, vv, u.key) : null;
      if (vv && pp) go(vv.id, pp.idx, !away);
      else if (all) toast('🎉 That was all the video of this session. Press ✓ Done on the session bar when you are done studying');
      return;
    }
    if (!next) return;
    goTo(next, !away);
    if (away) toast('⏸ The next chapter is ready. Press ▶ when you are back');
  };
  /** YouTube told the video's length: kept when it wasn't known (the coach then plans with the real length) */
  const onDuration = (secs: number) => {
    if (!v || v.duration) return;
    const id = v.id;
    update((s) => {
      const vv = s.videos.find((x) => x.id === id);
      if (vv && !vv.duration) vv.duration = Math.round(secs);
    }, { delay: 5000 });
  };
  /** ❓ Confused here: mark this moment, to come back to it. */
  const confused = (t: number) => {
    if (!v || !p) return;
    let d: Doubt | null = null;
    update((s) => {
      const vv = s.videos.find((x) => x.id === v.id);
      if (vv) d = addDoubt(vv, t, Date.now());
    });
    toast(d ? `❓ Marked ${fmt(t - p.start)}. Write what confused you under ❓ Confusing moments` : '❓ Already marked here');
  };

  if (!v || !p || !owner)
    return (
      <Page>
        <h1>Watch</h1>
        <div className="card">
          <p style={{ marginTop: 0 }}>Nothing to watch yet.</p>
          <Link className="btn primary" href="/courses">Add a course</Link>
        </div>
      </Page>
    );

  const done = !!v.done[p.key];
  const pending = needsPractice(store, v, p);
  const toggleDone = (vv: Video, pp: Part) => {
    const on = !vv.done[pp.key];
    if (on && needsPractice(store, vv, pp)) {
      // a coding chapter can't be ticked: solving its 🧩 task is what finishes it
      if (vv.id === v.id && pp.key === p.key) document.getElementById('practice')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      else go(vv.id, pp.idx, false);
      toast('🧩 Solve this chapter’s practice task to mark it done');
      return false;
    }
    update((s) => {
      const now = inStore(s, vv);
      if (now) setDone(s, now, pp, on, today(s), (x, y) => brainOf(s).difficulty(s, x, y));
    }, { toast: on ? `✓ ${partName(vv, pp)}` : 'Unticked' });
    return on;
  };
  const star = (vv: Video, pp: Part) => {
    let res = { on: false, days: null as number | null };
    update((s) => {
      const now = inStore(s, vv);
      if (now) res = toggleStar(s, now, pp, today(s), (x, y) => brainOf(s).difficulty(s, x, y));
    });
    toast((res.on ? '⭐ Added to your revise list' : '☆ Removed from your revise list') +
      (res.days ? `. It comes back for a review in ${res.days} day${res.days > 1 ? 's' : ''}` : ''));
  };
  const reviewsOn = store.settings?.revise !== false;
  const nCards = cardsFor(store, v, p.key).length;
  const lp = lectureProgress(store, v);
  const nextLec = nextLecture(store, v);
  const len = partLen(v, p);
  const course = isCourse(owner);
  const pick = (key: string) => {
    const pp = findPart(store, v, key);
    if (pp && pp.idx !== p.idx) go(v.id, pp.idx);
  };
  // someone new (lib/firstday.ts): the line under the player shows their first 5 minutes filling up, so the player tells
  // the time played every 5 seconds instead of 15 (it's still saved only as often as before)
  const newcomer = cloudOn() && isNewcomer(store);

  return (
    <Page wide>
      <div className="watch">
        <aside className="lectures">
          <LectureList groups={groups} current={v.id} currentGroup={ownerKey(owner)} onLecture={(id) => id !== v.id && openLecture(id)} />
        </aside>

        <div className="main">
          {/* on smaller screens (no playlists column): the quick way to switch */}
          <div className="pickers">
            <select aria-label="Course" value={ownerKey(owner)} onChange={(e) => {
              const nv = lectureToOpen(store, e.target.value);
              if (nv) openLecture(nv.id, false);
            }}>
              {ytOwners(store).map((o) => <option key={ownerKey(o)} value={ownerKey(o)}>{o.title}</option>)}
            </select>
            {vids.length > 1 && (
              <select aria-label="Lecture" value={v.id} onChange={(e) => openLecture(e.target.value, false)}>
                {vids.map((x, i) => <option key={x.id} value={x.id}>L{i + 1} · {x.title}</option>)}
              </select>
            )}
          </div>
          <div className="wtop">
            <div className="muted small">{course ? '📚' : '🎬'} {owner.title}{course ? ` · Lecture ${lectureNum(store, v)} of ${vids.length}` : ''}</div>
            <div className="row wtitle">
              <h1 className="grow">{v.title}</h1>
              <span className="muted small">{lp.done}/{lp.total} done{lp.left ? ` · ${fmtDur(lp.left)} left` : ''}</span>
              {nextLec && <button onClick={() => openLecture(nextLec.id)} title="The first part not done yet in the next lecture">Next lecture ⏭</button>}
            </div>
          </div>
          <Player ytId={v.ytId} a={to != null ? p.start + from : p.start} b={to != null ? p.start + to : p.end} at={p.start + from} nonce={sel!.nonce} play={sel!.play}
            onPos={onPos} onEnd={onEnd} onPlayed={onPlayed} tellEvery={newcomer ? 5000 : undefined} onDuration={onDuration} onConfused={confused}
            onNav={(g) => goTo(g === 'next' ? next : prev)} control={control} />
          {cloudOn() && <FirstMinutes />}

          <div className="card winfo">
            <div className="row">
              <h2 className="grow">{ps.length > 1 ? `${p.idx + 1}. ${p.title}` : v.title}</h2>
              <div className="row wbtns">
                <button disabled={!prev} onClick={() => goTo(prev)} title="The part before (Shift+P)">⏮ Prev</button>
                <button onClick={() => go(v.id, p.idx, true, 0)} title={to != null ? 'Play this part of your session from the chapter’s start' : 'Play this part from its start'}>↺ Restart</button>
                <button className={v.stars?.[p.key] ? 'starred' : ''} onClick={() => star(v, p)}
                  title="Your revise list: a starred chapter comes back for spaced reviews after you finish it">
                  {v.stars?.[p.key] ? '★ Revise' : '☆ Revise'}
                </button>
                <button className={done ? '' : 'primary'} title={done ? 'Click again to undo' : pending ? 'A coding chapter is done once you solve its practice task' : 'Mark this chapter done'} onClick={() => {
                  if (toggleDone(v, p) && autoNext(store) && next) goTo(next, false);
                }}>
                  {done ? '✓ Done' : pending ? '🧩 Solve to finish' : 'Mark done'}
                </button>
                <button disabled={!next} onClick={() => goTo(next)} title="The next part (Shift+N)">Next ⏭</button>
              </div>
            </div>
            <p className="muted small">
              Part {p.idx + 1} of {ps.length}{len ? ` · ${fmt(len)} long` : ''}{to != null ? ` · playing ${fmt(from)}–${fmt(to)} of it` : ''} ·{' '}
              {level(brain.difficulty(store, v, p))}{v.rate?.[p.key] ? '' : brain.diffModel.ready ? ' (predicted)' : ''} ·{' '}
              <a href={`https://www.youtube.com/watch?v=${encodeURIComponent(v.ytId)}&t=${Math.trunc(p.start + (to != null ? from : resumeAt(v, p)))}s`} target="_blank" rel="noreferrer">
                Open on YouTube ↗
              </a>
            </p>
            <div className="row">
              <label className="row small grow" style={{ margin: 0 }}>
                <input type="checkbox" checked={autoNext(store)} onChange={(e) => update((s) => {
                  s.settings.autoNext = e.target.checked;
                  if (s.py && 'autonext' in s.py) s.py.autonext = e.target.checked;
                })} />
                Auto-play next chapter
              </label>
              <span className="row small faces">
                How was it?
                {FACES.map(([r, label]) => (
                  <button key={r} className={v.rate?.[p.key] === r ? 'primary' : ''} onClick={() => update((s) => {
                    const vv = inStore(s, v);
                    if (vv) rate(s, vv, p, r, today(s));
                  }, {
                    toast: r === 1 ? '😀 Marked easy' : r === 2 ? '😐 Got it' : reviewsOn ? '😵 Marked hard: it comes back for a quick review' : '😵 Marked hard',
                  })}>{label}</button>
                ))}
              </span>
            </div>
            {!v.rate?.[p.key] && brain.diffModel.ready && <Similar v={v} p={p} />}
            <p className="muted small keys">
              Keys: <kbd>Space</kbd> play/pause · <kbd>←</kbd> <kbd>→</kbd> 5 s · <kbd>Shift</kbd>+<kbd>N</kbd> / <kbd>Shift</kbd>+<kbd>P</kbd> next/prev ·{' '}
              <kbd>F</kbd> full screen
            </p>
            {!run && !done && (
              <button className="wide" onClick={() => update((s) => void startFree(s, v.id, p.key), { toast: '⏱ Timer on. Good luck!' })}>
                ⏱ Time my study of this chapter (teaches the coach my real pace)
              </button>
            )}
          </div>
          {!v.chapters.length && (
            <div className="card small">
              This lecture has no chapters. Split it into equal parts, or get the real chapters with the 📥 bookmark in 📚 Courses.{' '}
              <button disabled={!v.duration} onClick={() => {
                update((s) => {
                  const vv = inStore(s, v);
                  if (vv) splitLectures([vv], 20);
                }, { toast: '✂️ Split into 20-minute parts' });
                go(v.id, 0, false, 0);
                void nameSplit([v], (note) => toast(note.trim()));
              }}>
                ✂️ Split into 20-minute parts
              </button>
              {!v.duration && <span className="muted"> (its length isn&apos;t known yet: add it again from 📚 Courses)</span>}
            </div>
          )}
        </div>

        {/* under the player (on a phone: under the chapter list) */}
        <div className="extra">
          <Practice key={`pr|${v.id}|${p.key}`} v={v} p={p} onNext={next ? () => goTo(next, false) : undefined} />
          <Doubts key={`d|${v.id}|${p.key}`} v={v} p={p} what={ps.length > 1 ? 'chapter' : 'video'} onJump={(t) => control.current?.seek(t)} />
          <Notes key={`${v.id}|${p.key}`} v={v} p={p} />
          <details className="card flash">
            <summary>🃏 Flashcards for this {ps.length > 1 ? 'chapter' : 'video'}{nCards ? ` (${nCards})` : ''}</summary>
            <CardsPanel key={`${v.id}|${p.key}`} v={v} p={p} />
          </details>
          <Quiz key={`q|${v.id}|${p.key}`} v={v} p={p} parts={ps} />
        </div>

        <aside className="chapters">
          <ChapterList items={chapterItems(store, v).map((x) => {
            const pp = findPart(store, v, x.key);
            return { ...x, prac: !!pp && watchedOnly(store, v, pp) };
          })} current={p.key} thumb={thumb(v.ytId)} onPick={pick}
            onDone={(key) => {
              const pp = findPart(store, v, key);
              if (pp) toggleDone(v, pp);
            }}
            onStar={(key) => {
              const pp = findPart(store, v, key);
              if (pp) star(v, pp);
            }} />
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
        <p className="muted small">Press ❓ under the video the moment something doesn&apos;t click. It shows up here so you can come back to it.</p>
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

/** 🤖 Why this chapter's difficulty is predicted the way it is: the chapters you rated that look most like it. */
function Similar({ v, p }: { v: Video; p: Part }) {
  const { store } = useStore();
  const brain = useBrain();
  const names: string[] = [];
  for (const [kk] of brain.diffModel.similarRated(`${v.id}:${p.key}`)) {
    const i = kk.indexOf(':');
    const vv = findVideo(store, kk.slice(0, i));
    const cc = vv ? findPart(store, vv, kk.slice(i + 1)) : null;
    if (vv && cc) names.push(`${cc.title} (${['', '😀', '😐', '😵'][vv.rate?.[cc.key] || 2] || '😐'})`);
  }
  if (!names.length) return null;
  return <p className="muted small">🤖 Difficulty predicted from chapters you rated that look similar: {names.join(', ')}</p>;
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
        update((s) => {
          const vv = inStore(s, v);
          if (!vv) return;
          vv.notes ||= {};
          if (t.trim()) vv.notes[p.key] = t;
          else delete vv.notes[p.key];
        }, { delay: 1500 });
      }} />
    </div>
  );
}
