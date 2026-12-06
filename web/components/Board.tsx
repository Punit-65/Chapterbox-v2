'use client';
// 🏠 Home's board, like YPT's: your subjects with a ▶ and their time today (the ones in today's plan first), and today's
// tasks (the coach's sessions on the clock, your own to-dos, and reviews that are due). What the lists hold is
// lib/board.ts; this is how they look and what a tap does. Ported from chapterbox/ui/home.py (act, start_subject,
// start_task, coach_box) and chapterbox/ui/assets/today.js.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { messages } from '@/lib/coach/advice';
import { sessionDone, type Today } from '@/lib/coach/planner';
import { coachOn } from '@/lib/coach/schedule';
import { startFree } from '@/lib/coach/session';
import { finished, OTHER, SHOWN, subjectRows, taskRows } from '@/lib/board';
import { addTodo, delTodo, hms, tickTodo } from '@/lib/home';
import { findOwner, isSelf, nextUp, ownerKey, owners, today } from '@/lib/model';
import { running, startSelf } from '@/lib/selfstudy';
import { CoachMessages, useForecast, useFuture, useStartSession, useTodayPlan } from './Coach';
import { useStore } from './StoreProvider';

/** Ask the ⏱ bar at the top to finish the running session (it asks how it went). */
export const askFinish = () => window.dispatchEvent(new Event('cb:finish'));

/** ▶ on a subject: today's next planned session for it if there is one, else the next chapter (in the player) or the
 *  next topic of your own material (a timer right here). ▶ on "Other study" is a plain timer. */
export function useStartSubject(t: Today | null) {
  const { store, update, toast } = useStore();
  const router = useRouter();
  const startSession = useStartSession();
  return (key: string) => {
    if (running(store)) return toast('A timer is already running: press ✓ Done or ✕ Cancel on it first');
    if (key === OTHER) return update((s) => void startSelf(s, null, 'other', today(s)), { toast: '⏱ Timer on. Good luck!' });
    const o = findOwner(store, key);
    if (!o) return;
    if (coachOn(store) && t) {
      const x = t.sessions.find((y) => y.s === key && !sessionDone(store, y, t));
      if (x) return startSession(x.id, 'home');
    }
    const nxt = nextUp(store, o);
    if (!nxt) return toast('✓ Everything in it is done');
    if (isSelf(o)) return update((s) => void startSelf(s, key, 'read', today(s), { vid: nxt.v.id }), { toast: '⏱ Timer on. Good luck!' });
    update((s) => void startFree(s, nxt.v.id, nxt.p.key), { toast: '⏱ Timer on. Good luck!' });
    router.push(`/watch?v=${encodeURIComponent(nxt.v.id)}&p=${nxt.p.idx}`);
  };
}

/** The time studied today, ticking every second while a timer runs. */
function useTick(on: boolean) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!on) return;
    const i = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(i);
  }, [on]);
}

/** Your subjects like YPT's list: a ▶ each, what it would start, and its time today. */
export function Subjects() {
  const { store } = useStore();
  const { t, k, now } = useTodayPlan();
  const run = running(store);
  const start = useStartSubject(t);
  const [all, setAll] = useState(false);
  useTick(!!run);
  const rows = subjectRows(store, k, t, now, run);
  const list = rows.filter((x) => x.key !== OTHER), other = rows.filter((x) => x.key === OTHER);
  const runKey = run ? run.s || OTHER : null;
  const shown = all ? list : list.filter((x, i) => i < SHOWN || x.key === runKey);
  const live = run ? Math.max(0, Date.now() / 1000 - run.start) : 0;
  return (
    <div className="card hboard">
      <div className="bh"><span>SUBJECTS</span><span className="hint">{run ? 'studying…' : 'tap ▶ to start'}</span></div>
      {[...shown, ...other].map((x) => {
        const on = x.key === runKey;
        const secs = x.secs + (on ? live : 0);
        return (
          <div className={`sub${on ? ' on' : ''}`} key={x.key} style={{ ['--c' as string]: x.color }}>
            <button className="play" disabled={!!run && !on} onClick={() => (on ? askFinish() : start(x.key))}
              title={on ? 'Stop' : run ? 'Stop the timer first' : `Start: ${x.title}`} aria-label={`${on ? 'Stop' : 'Start'} ${x.title}`}>
              <i className={on ? 'sq' : 'tri'} />
            </button>
            <div className="sb">
              <div className="st">{x.title}</div>
              {x.sub && <div className="ss">{x.sub}</div>}
            </div>
            <div className={`stime${secs >= 1 || on ? '' : ' zero'}`}>{hms(secs)}</div>
          </div>
        );
      })}
      {list.length > SHOWN && <button className="more" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length} subjects`}</button>}
    </div>
  );
}

/** Today's tasks: the coach's sessions (▶ Start the one to do now), your own to-dos and reviews that are due. */
export function Tasks() {
  const { store, update, toast } = useStore();
  const { t, k, now } = useTodayPlan();
  const run = running(store);
  const start = useStartSession();
  const [text, setText] = useState('');
  const [key, setKey] = useState('');
  const rows = taskRows(store, k, t, now, run);
  const real = rows.filter((x) => x.kind !== 'link');
  const done = real.filter((x) => x.state === 'done').length;
  const pick = owners(store).filter((o) => !finished(store, o));
  const on = coachOn(store);
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    update((s) => void addTodo(s, text, key || null, today(s), Date.now()), { toast: '✏️ Added to today' });
    setText('');
  };
  return (
    <div className="card hboard tasks">
      <div className="bh"><span>TODAY&apos;S TASKS</span><span className="hint">{real.length ? `${done}/${real.length} done` : ''}</span></div>
      {rows.map((x) => {
        const mark = ({ done: '✓', missed: '!', now: '●' } as Record<string, string>)[x.state] || '';
        return (
          <div className={`task ${x.state}${x.hl ? ' hl' : ''}`} key={x.id} style={{ ['--c' as string]: x.color || '#8a8a8a' }}>
            {x.kind === 'todo' ? (
              <button className={`chk${x.state === 'done' ? ' on' : ''}`} aria-label={(x.state === 'done' ? 'Not done: ' : 'Done: ') + x.title}
                title={x.state === 'done' ? 'Not done after all' : 'Done'}
                onClick={() => {
                  const got = { on: false };
                  update((s) => void (got.on = !!tickTodo(s, x.id, today(s))?.done));
                  toast(got.on ? '✅ Done!' : '↩ Not done');
                }}>
                {x.state === 'done' ? '✓' : ''}
              </button>
            ) : (
              <span className="chk" aria-hidden="true">{x.kind === 'link' ? '' : mark}</span>
            )}
            <div className="grow tb">
              <div className="t">{x.color && <i />}{x.title}</div>
              {x.sub && <div className="muted small">{x.sub}</div>}
            </div>
            {x.kind === 'plan' && x.on ? (
              <span className="now">⏱ now</span>
            ) : x.kind === 'plan' && x.state !== 'done' && !run ? (
              <button className={`go${x.hl ? ' hl' : ''}`} onClick={() => start(x.id, 'home')}>▶ Start</button>
            ) : x.kind === 'todo' ? (
              <button className="x" title="Remove" aria-label={`Remove ${x.title}`} onClick={() => update((s) => void delTodo(s, x.id), { toast: 'Removed' })}>✕</button>
            ) : x.kind === 'link' ? (
              <Link className="btn go" href="/study">Open</Link>
            ) : null}
          </div>
        );
      })}
      {!rows.length && (
        <p className="muted small">
          {on ? 'Nothing planned for today.' : 'No tasks yet.'} Add one below{on ? '' : <>, or <Link href="/coach?setup=1">let the coach plan your days</Link></>}.
          {' '}They carry over to the next day until you tick them.
        </p>
      )}
      <form className="row add" onSubmit={add}>
        <input type="text" value={text} maxLength={140} placeholder="＋ Add a task" aria-label="New task" enterKeyHint="done" onChange={(e) => setText(e.target.value)} />
        <select value={key} aria-label="Subject" onChange={(e) => setKey(e.target.value)}>
          <option value="">No subject</option>
          {pick.map((o) => <option key={ownerKey(o)} value={ownerKey(o)}>{Array.from(o.title).slice(0, 40).join('')}</option>)}
        </select>
        <button>Add</button>
      </form>
    </div>
  );
}

/** Below the board: an invitation to set up the coach, or what it has to say today (without its ▶ buttons: the tasks
 *  above have those). */
export function CoachBox() {
  const { store } = useStore();
  const { t, now } = useTodayPlan();
  const f = useFuture(t);
  const fc = useForecast(t, f);
  if (!store.videos.length) return null;
  if (!coachOn(store))
    return (
      <div className="card row coachbox">
        <p className="grow">
          🧭 <b>Let the coach plan your days.</b> It fits all your subjects into your real free time, learns your pace and best
          hours, and fills <b>Today&apos;s tasks</b> for you.
        </p>
        <Link className="btn primary" href="/coach?setup=1">Set up my coach</Link>
      </div>
    );
  if (!t || !f) return null;
  const msgs = messages(store, t, f, now, fc).filter((m) => !m.acts.some(([, a]) => a.startsWith('go:')));
  return <CoachMessages msgs={msgs} n={3} />;
}
