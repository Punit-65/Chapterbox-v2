'use client';
// ⏱ What you're studying right now, on every page: a live clock, ✓ Done (then how it was, or a short form for study
// without a video), ⛶ Focus (a full-screen timer, like YPT's) and ✕ Cancel. Ported from chapterbox/ui/widgets.py
// (running_bar, rating_box, finish_box).
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { runHref, runWhat, runWho } from '@/lib/coach/session';
import { brainOf } from '@/lib/ml';
import { hms } from '@/lib/home';
import { fmt, fmtDur, fmtMin, studied, today } from '@/lib/model';
import { finishRun, cancelRun, KINDS, running, runProgress, suggestMinutes, type Run } from '@/lib/selfstudy';
import { useStore } from './StoreProvider';

export default function RunningBar() {
  const { store, update } = useStore();
  const path = usePathname();
  const run = running(store);
  const [, tick] = useState(0);
  const [finishing, setFinishing] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // ■ on Home's board (and anywhere else that asks): finish here, where it asks how it went
    const ask = () => {
      setFinishing(true);
      bar.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    window.addEventListener('cb:finish', ask);
    return () => window.removeEventListener('cb:finish', ask);
  }, []);
  const [sure, setSure] = useState(false);
  const [focus, setFocus] = useState(false);
  useEffect(() => {
    if (!run) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [run]);
  if (!run) return null;
  const secs = Math.max(0, Date.now() / 1000 - run.start);
  const goal = run.goal || 0;
  const own = !!(run.self || run.prac || run.rev); // study without a video: a short form when you're done
  const href = runHref(store, run);
  const away = path !== href.split('?')[0]; // not on the page where this session happens
  return (
    <div className="runbar" role="status" ref={bar}>
      <div className="grow">
        <div>
          <b className="clockish">⏱ {fmt(secs)}</b> · {runWho(store, run)}
          {away && <> · <Link href={href}>↗ Open</Link></>}
        </div>
        <div className="muted small">
          {runWhat(store, run).slice(0, 240)}
          {goal > 0 &&
            (secs >= goal
              ? ` · 🌱 ${fmtMin(goal / 60)}: done! Stop here or keep going, both count.`
              : ` · 🌱 ${Math.max(1, Math.floor((goal - secs) / 60) + 1)} min to go, that's all you promised.`)}
        </div>
      </div>
      {!finishing && !sure && (
        <div className="row">
          <button className="primary" onClick={() => setFinishing(true)}>✓ Done</button>
          <button onClick={() => setFocus(true)} title="A full-screen timer, like YPT's">⛶ Focus</button>
          <button onClick={() => setSure(true)}>✕ Cancel</button>
        </div>
      )}
      {focus && <Focus run={run} onStop={() => { setFocus(false); setSure(false); setFinishing(true); }} onExit={() => setFocus(false)} />}
      {sure && (
        <div className="row small">
          Throw this timer away (nothing is counted)?
          <button className="danger" onClick={() => { update((s) => cancelRun(s), { toast: 'Session cancelled' }); setSure(false); }}>Yes</button>
          <button onClick={() => setSure(false)}>No, keep it</button>
        </div>
      )}
      {finishing && (own ? <FinishBox mins={Math.max(1, Math.round(secs / 60))} onClose={() => setFinishing(false)} /> : <RatingBox onClose={() => setFinishing(false)} />)}
    </div>
  );
}

/** ⛶ The timer on the whole screen (true full screen where the browser allows it), and the screen kept on. */
function Focus({ run, onStop, onExit }: { run: Run; onStop: () => void; onExit: () => void }) {
  const { store } = useStore();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    let lock: { release: () => Promise<void> } | null = null, was = false, gone = false;
    try {
      if (el?.requestFullscreen && !document.fullscreenElement) el.requestFullscreen().then(() => void (was = true), () => {});
    } catch {
      /* the overlay covers the page anyway */
    }
    try {
      (navigator as Navigator & { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock
        ?.request('screen').then((l) => (gone ? void l.release().catch(() => {}) : void (lock = l)), () => {});
    } catch {
      /* no wake lock here */
    }
    const fs = () => {
      if (was && !document.fullscreenElement) onExit(); // Esc left full screen: leave focus too
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onExit();
    document.addEventListener('fullscreenchange', fs);
    document.addEventListener('keydown', key);
    return () => {
      gone = true;
      document.removeEventListener('fullscreenchange', fs);
      document.removeEventListener('keydown', key);
      if (document.fullscreenElement === el) document.exitFullscreen().catch(() => {});
      lock?.release().catch(() => {});
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const secs = Math.max(0, Date.now() / 1000 - run.start);
  const goal = run.goal || 0;
  const k = today(store);
  return (
    <div className="focus" ref={box} role="dialog" aria-label="Focus timer">
      <div className="fsub">{runWho(store, run)}</div>
      <div className="fwhat">{runWhat(store, run)}</div>
      <div className="ftime">{hms(secs)}</div>
      <div className="ftotal">Today {hms(studied(store.stats[k]) + secs)}</div>
      {goal > 0 && (
        <div className="fseed">
          {secs >= goal ? '🌱 Done! Stop here or keep going: both count.' : `🌱 ${Math.max(1, Math.ceil((goal - secs) / 60))} min to go, that's all you promised.`}
        </div>
      )}
      <div className="row" style={{ justifyContent: 'center', marginTop: '1.6rem' }}>
        <button className="primary" onClick={onStop}>■ Stop</button>
        <button onClick={onExit}>Exit focus</button>
      </div>
    </div>
  );
}

/** ✓ Done on a lecture: how much of its video you really watched (only that counts, the rest stays to do), the time to
 *  count (fix it if the timer kept running while you were away) and how it was (the hard-chapter predictor learns from
 *  it, and hard parts come back for review). */
function RatingBox({ onClose }: { onClose: () => void }) {
  const { store, update } = useStore();
  const run = running(store)!;
  const [sugg] = useState(() => ({ ...suggestMinutes(run, Date.now() / 1000), elapsed: Date.now() / 1000 - run.start }));
  const [minutes, setMinutes] = useState(sugg.minutes);
  const [edited, setEdited] = useState(false);
  const prog = runProgress(store, run);
  const done = (rating: number | null) => {
    // the clock's own time, unless you changed it or the timer ran far longer than the video played
    const m = edited || sugg.capped ? minutes : null;
    update((s) => void finishRun(s, today(s), { rating, minutes: m, brain: brainOf(s) }), { toast: '✓ Session saved. Nice work!' });
    onClose();
  };
  return (
    <div className="finish card">
      {prog && (
        <p className="small" style={{ marginTop: 0 }}>
          {prog.all
            ? '✅ You watched all of its video.'
            : `▶ You watched ${fmt(prog.watched)} of its ${fmt(prog.planned)} of video. Only that counts: the rest stays to do.`}
        </p>
      )}
      <label>
        Minutes to count <span className="muted">(the time you really studied)</span>
        <input type="number" min={1} max={600} value={minutes}
          onChange={(e) => { setEdited(true); setMinutes(Math.max(1, Math.min(600, +e.target.value || 1))); }} />
      </label>
      {sugg.capped && (
        <p className="muted small">
          The timer ran {fmtDur(sugg.elapsed)} but the video played only {fmtDur(sugg.played || 0)}, so this counts {fmtMin(sugg.minutes)}. Change it if you
          really studied longer.
        </p>
      )}
      <b>How was it?</b>{' '}
      <span className="muted small">Your answer teaches the hard-chapter predictor and brings hard parts back for review.</span>
      <div className="row" style={{ marginTop: '.5rem' }}>
        {([[1, '😀 Easy'], [2, '😐 OK'], [3, '😵 Hard'], [null, 'Skip']] as const).map(([r, label]) => (
          <button key={label} className={r === null ? '' : 'primary'} onClick={() => done(r)}>{label}</button>
        ))}
        <button onClick={onClose}>← Keep going</button>
      </div>
    </div>
  );
}

function FinishBox({ mins, onClose }: { mins: number; onClose: () => void }) {
  const { store, update } = useStore();
  const run = running(store)!;
  const [minutes, setMinutes] = useState(Math.min(600, mins));
  const [kind, setKind] = useState(run.kind && run.kind in KINDS ? run.kind : 'other');
  const [note, setNote] = useState('');
  const topic = !!run.units?.length;
  // a planned session of the coach (practice, reviews, self study): one you didn't finish stays on today's plan
  const plan = topic || run.free ? 0 : Math.trunc(run.len || 0);
  // until you pick, one you studied for well under half its planned time counts as not finished yet
  const planned = topic ? run.units.reduce((a, u) => a + Math.max(0, u.to - u.from), 0) : plan;
  const [picked, setPicked] = useState<boolean | null>(null);
  const partial = picked ?? (planned > 0 && minutes * 60 < planned / 2);
  const [rating, setRating] = useState<number | null>(null);
  const save = () => {
    update((s) => void finishRun(s, today(s), { minutes, note, kind, partial, rating, brain: brainOf(s) }), { toast: '✓ Session saved. Nice work!' });
    onClose();
  };
  return (
    <div className="finish card">
      <b>✓ Nice work! What did you do?</b>
      <div className="row">
        <label className="grow">
          Minutes <span className="muted">(forgot to stop the timer? put the real time)</span>
          <input type="number" min={1} max={600} value={minutes} onChange={(e) => setMinutes(Math.max(1, Math.min(600, +e.target.value || 1)))} />
        </label>
        <label className="grow">
          What you did
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            {Object.entries(KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </label>
      </div>
      <label>
        Note (optional)
        <input type="text" value={note} maxLength={300} placeholder="e.g. solved Q1–Q12 of exercise 4.2" onChange={(e) => setNote(e.target.value)} />
      </label>
      {(topic || plan > 0) && (
        <div className="row small" style={{ marginTop: '.5rem' }}>
          {topic ? 'The topic:' : 'This session:'}
          <button className={!partial ? 'primary' : ''} onClick={() => setPicked(false)}>✓ Finished</button>
          <button className={partial ? 'primary' : ''} onClick={() => setPicked(true)}>◐ Not finished yet</button>
          {topic && <span style={{ marginLeft: '.5rem' }}>How was it?</span>}
          {topic && ([[1, '😀'], [2, '😐'], [3, '😵']] as const).map(([r, face]) => (
            <button key={r} className={rating === r ? 'primary' : ''} onClick={() => setRating(rating === r ? null : r)}>{face}</button>
          ))}
        </div>
      )}
      <div className="row" style={{ marginTop: '.6rem' }}>
        <button className="primary" onClick={save}>💾 Save</button>
        <button onClick={onClose}>← Keep going</button>
      </div>
    </div>
  );
}
