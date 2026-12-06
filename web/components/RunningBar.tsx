'use client';
// ⏱ What you're studying right now, on every page: a live clock, ✓ Done (then a short form) and ✕ Cancel.
import { useEffect, useState } from 'react';
import { fmt, today } from '@/lib/model';
import { finishRun, cancelRun, KINDS, running, runWhat, subjectName } from '@/lib/selfstudy';
import { useStore } from './StoreProvider';

export default function RunningBar() {
  const { store, update } = useStore();
  const run = running(store);
  const [, tick] = useState(0);
  const [finishing, setFinishing] = useState(false);
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!run) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [run]);
  if (!run) return null;
  const secs = Math.max(0, Date.now() / 1000 - run.start);
  const goal = run.goal || 0;
  return (
    <div className="runbar" role="status">
      <div className="grow">
        <div>
          <b className="clockish">⏱ {fmt(secs)}</b> · {run.s ? subjectName(store, run.s) : '📖 Self study'}
        </div>
        <div className="muted small">
          {runWhat(store, run)}
          {goal > 0 &&
            (secs >= goal
              ? ' · 🌱 5 minutes done! Stop here or keep going, both count.'
              : ` · 🌱 ${Math.max(1, Math.floor((goal - secs) / 60) + 1)} min to go, that's all you promised.`)}
        </div>
      </div>
      {!finishing && !sure && (
        <div className="row">
          <button className="primary" onClick={() => setFinishing(true)}>✓ Done</button>
          <button onClick={() => setSure(true)}>✕ Cancel</button>
        </div>
      )}
      {sure && (
        <div className="row small">
          Throw this timer away (nothing is counted)?
          <button className="danger" onClick={() => { update((s) => cancelRun(s), { toast: 'Timer cancelled' }); setSure(false); }}>Yes</button>
          <button onClick={() => setSure(false)}>No, keep it</button>
        </div>
      )}
      {finishing && <FinishBox mins={Math.max(1, Math.round(secs / 60))} onClose={() => setFinishing(false)} />}
    </div>
  );
}

function FinishBox({ mins, onClose }: { mins: number; onClose: () => void }) {
  const { store, update } = useStore();
  const run = running(store)!;
  const [minutes, setMinutes] = useState(Math.min(600, mins));
  const [kind, setKind] = useState(run.kind in KINDS ? run.kind : 'other');
  const [note, setNote] = useState('');
  const [partial, setPartial] = useState(false);
  const [rating, setRating] = useState<number | null>(null);
  const topic = !!run.units?.length;
  const save = () => {
    update((s) => void finishRun(s, today(s), { minutes, note, kind, partial, rating }), { toast: '✓ Saved. Nice work!' });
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
      {topic && (
        <div className="row small" style={{ marginTop: '.5rem' }}>
          The topic:
          <button className={!partial ? 'primary' : ''} onClick={() => setPartial(false)}>✓ Finished</button>
          <button className={partial ? 'primary' : ''} onClick={() => setPartial(true)}>◐ Not finished yet</button>
          <span style={{ marginLeft: '.5rem' }}>How was it?</span>
          {([[1, '😀'], [2, '😐'], [3, '😵']] as const).map(([r, face]) => (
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
