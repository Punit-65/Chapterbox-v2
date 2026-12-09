'use client';
// 🧩 A coding chapter's practice task, under the video: solve it and the chapter is done (watching it isn't enough).
// Programs: write it on your computer, run it, type what it prints. HTML/CSS: write the page here; it is built in the box
// beside it (no scripts run there) and checked.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useStore } from './StoreProvider';
import { brainOf } from '@/lib/ml';
import { today, type Part, type Video } from '@/lib/model';
import { checkAnswer, checkPage, langOf, practiceFor, solve, solved, type PageTask, type Task } from '@/lib/practice';

const LANG_NAME: Record<string, string> = { c: 'C', cpp: 'C++', java: 'Java', python: 'Python', js: 'JavaScript', html: 'HTML', css: 'CSS' };

export default function Practice({ v, p, onNext }: { v: Video; p: Part; onNext?: () => void }) {
  const { store, update, toast } = useStore();
  const [just, setJust] = useState(false); // solved just now: stays open, with the way on
  const a = practiceFor(store, v, p);
  if (!a) return null;
  const done = solved(v, p);
  const finish = (t: Task) => {
    update((s) => {
      const vv = s.videos.find((x) => x.id === v.id);
      if (vv) solve(s, vv, p, t.id, today(s), (x, y) => brainOf(s).difficulty(s, x, y));
    });
    setJust(true);
    toast('🧩 Solved! This chapter is done');
  };
  return (
    <details className="card practice" id="practice" data-task={a.task.id} open={!done || just}>
      <summary>
        🧩 Practice: {a.topic.name}{done ? ' · ✓ solved' : ''}
      </summary>
      {!done && <p className="muted small">This chapter counts as done once you solve this. Watching it isn&apos;t enough: solving it shows you can do it.</p>}
      <p className="ptask">{a.task.q}</p>
      {done ? (
        <div className="row">
          <span className="grow small">{just ? '🎉 Solved! This chapter is done.' : '✓ You solved this.'}</span>
          {onNext && <button className="primary" onClick={onNext}>Next chapter ⏭</button>}
        </div>
      ) : a.task.kind === 'out' ? (
        <Answer key={a.task.id} task={a.task} lang={LANG_NAME[langOf(store, v) ?? ''] ?? ''} onSolved={() => finish(a.task)} />
      ) : (
        <PageEditor key={a.task.id} task={a.task} onSolved={() => finish(a.task)} />
      )}
    </details>
  );
}

/** Run it on your computer, type what it printed. The hint shows after a wrong try (or when asked). */
function Answer({ task, lang, onSolved }: { task: Extract<Task, { kind: 'out' }>; lang: string; onSolved: () => void }) {
  const [given, setGiven] = useState('');
  const [tries, setTries] = useState(0);
  const [hint, setHint] = useState(false);
  const [wrong, setWrong] = useState(false);
  const check = (e: FormEvent) => {
    e.preventDefault();
    if (!given.trim()) return;
    if (checkAnswer(task, given)) return onSolved();
    setTries((n) => n + 1);
    setWrong(true);
    setHint(true);
  };
  return (
    <form onSubmit={check}>
      <p className="muted small">Write it{lang ? ` in ${lang}` : ''} in your editor (or an online compiler), run it, and type what it prints.</p>
      <div className="row">
        <input className="grow" type="text" value={given} aria-label="What your program prints" placeholder="What your program prints"
          onChange={(e) => {
            setGiven(e.target.value);
            setWrong(false);
          }} />
        <button className="primary" type="submit" disabled={!given.trim()}>Check</button>
      </div>
      {wrong && <p className="small pwrong">Not yet{tries > 1 ? ` (try ${tries})` : ''}. Check your program and run it again.</p>}
      {hint ? <p className="small muted">💡 {task.hint}</p> : <button type="button" className="link small" onClick={() => setHint(true)}>💡 Hint</button>}
    </form>
  );
}

/** Write the page; it is built beside the box (scripts don't run there) and checked. Your draft is kept on this device. */
function PageEditor({ task, onSolved }: { task: PageTask; onSolved: () => void }) {
  const draftKey = `chapterbox:prac:${task.id}`;
  const [code, setCode] = useState(task.start);
  const [res, setRes] = useState<boolean[] | null>(null);
  const [hint, setHint] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    try {
      const d = localStorage.getItem(draftKey);
      if (d) setCode(d);
    } catch {
      /* no storage: start from the task's code */
    }
  }, [draftKey]);
  const edit = (t: string) => {
    setCode(t);
    setRes(null);
    try {
      localStorage.setItem(draftKey, t);
    } catch {
      /* full or blocked: the draft just isn't kept */
    }
  };
  const check = () => {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    const r = checkPage(task, doc);
    setRes(r);
    if (r.every(Boolean)) onSolved();
    else setHint(true);
  };
  return (
    <div>
      <div className="pgrid">
        <textarea className="pcode" spellCheck={false} value={code} aria-label="Your HTML and CSS" onChange={(e) => edit(e.target.value)} />
        <iframe ref={frame} className="pview" title="Your page" sandbox="allow-same-origin" srcDoc={code} />
      </div>
      <div className="row">
        <button className="primary" onClick={check}>Check my page</button>
        <button onClick={() => edit(task.start)} title="Start again from the code you were given">↺ Start over</button>
        <span className="grow" />
        {!hint && <button className="link small" onClick={() => setHint(true)}>💡 Hint</button>}
      </div>
      {res && (
        <ul className="pchecks small">
          {task.checks.map((c, i) => <li key={i} className={res[i] ? 'ok' : 'no'}>{res[i] ? '✓' : '✗'} {c.say}</li>)}
        </ul>
      )}
      {hint && <p className="small muted">💡 {task.hint}</p>}
    </div>
  );
}
