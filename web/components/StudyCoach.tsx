'use client';
// 📖 What the 🧭 coach adds to Self study: today's sessions that happen on this page (practice, reviews, self study, your
// own material), ideas for self-study time, and the daily self-study time it plans. Ported from
// chapterbox/ui/self_study.py (today_box, ideas_box, daily_box).
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { dueCards } from '@/lib/cards';
import { selfIdeas, sessionName, sessionState, sessionWhat } from '@/lib/coach/advice';
import { cfgOf, coachOn } from '@/lib/coach/schedule';
import { pageFor } from '@/lib/coach/session';
import { saveSelfTime } from '@/lib/coach/setup';
import { brainOf } from '@/lib/ml';
import { DAYS, findPart, findVideo, fmtClock, fmtMin, isSelf, ownerKey, ownerOf, today, WEEK } from '@/lib/model';
import { running, startSelf } from '@/lib/selfstudy';
import { Md, useStartSession, useTodayPlan } from './Coach';
import { useStore } from './StoreProvider';

/** 🧭 Today's plan for this page: the coach's practice, review and self-study sessions, with ▶ Start. */
export function TodayBox() {
  const { store } = useStore();
  const { t, now } = useTodayPlan();
  const start = useStartSession();
  if (!coachOn(store) || !t) return null;
  const mine = t.sessions.filter((x) => pageFor(store, x) === 'self');
  if (!mine.length) return null;
  const run = running(store);
  let first = true; // only the next one gets the big button
  return (
    <div className="card">
      <div className="bh">The coach&apos;s plan for today</div>
      {mine.map((x) => {
        const state = sessionState(store, x, t, now);
        const soon = state === 'now' || state === 'next';
        const big = first && soon;
        first = first && !soon;
        const tag = ({ done: '✅ ', missed: '⚠️ ', now: '▶ ' } as Record<string, string>)[state] || '';
        return (
          <div className="row plan-row" key={x.id}>
            <div className="grow">
              {tag}<b>{fmtClock(x.a)} – {fmtClock(x.b)}</b> · {sessionName(store, x)}
              <div className="muted small">{sessionWhat(store, x)}</div>
            </div>
            {run?.id === x.id ? (
              <b className="small">⏱ studying</b>
            ) : state !== 'done' && !run ? (
              <button className={big ? 'primary' : ''} onClick={() => start(x.id, 'stay')}>▶ Start</button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

const LABEL: Record<string, string> = { doubt: '▶ Watch it', reviews: '↓ Reviews', cards: '▶ Review', practice: '⏱ Start', chapter: '▶ Open', topic: '⏱ Study' };

/** 💡 What to do with self-study time, most useful first. */
export function IdeasBox({ onReview }: { onReview: (ids: string[]) => void }) {
  const { store, update } = useStore();
  const router = useRouter();
  const k = today(store);
  const ideas = selfIdeas(store, k);
  if (!ideas.length) return null;
  const busy = !!running(store);
  const watch = (vid: string, key: string, t: number) => {
    const v = findVideo(store, vid), p = v && findPart(store, v, key);
    if (v && p) router.push(`/watch?v=${encodeURIComponent(v.id)}&p=${p.idx}&t=${Math.max(0, Math.trunc(t))}&play=0`);
  };
  const timer = (key: string | null, kind: string, vid?: string) =>
    update((s) => void startSelf(s, key, kind, today(s), { vid: vid ?? null }), { toast: '⏱ Timer on. Good luck!' });
  const act = (what: (string | number)[]) => {
    const [w, a, b, c] = what as [string, string, string, number];
    if (w === 'doubt') watch(a, b, (c || 0) - 5);
    else if (w === 'chapter') {
      const v = findVideo(store, a);
      if (!v) return;
      if (isSelf(v)) timer(ownerKey(ownerOf(store, v)), 'revise', v.id); // a topic of your own material: revise it with the timer on
      else watch(a, b, 0);
    } else if (w === 'cards') onReview(dueCards(store, k).map((x) => x.id));
    else if (w === 'practice') timer(a, 'questions');
    else if (w === 'topic') {
      const v = findVideo(store, a);
      if (v) timer(ownerKey(ownerOf(store, v)), 'read', v.id);
    }
  };
  return (
    <div className="card ideas">
      <div className="bh">Ideas for your self-study time</div>
      {ideas.map((it, i) => {
        const w = String(it.what[0]);
        return (
          <div className="row plan-row" key={i}>
            <span className="grow">{it.icon} <Md text={it.text} /></span>
            {w === 'reviews' ? (
              <span className="muted small">below ↓</span>
            ) : (w === 'practice' || w === 'topic') && busy ? null : (
              <button onClick={() => act(it.what)}>{LABEL[w]}</button>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** ⚙️ The daily self-study time the coach plans (also in 🧭 Coach → ⚙ Settings → Study time). */
export function DailyBox() {
  const { store, update } = useStore();
  const cfg = cfgOf(store);
  const [mins, setMins] = useState(cfg.self);
  const [when, setWhen] = useState<'first' | 'last'>(cfg.selfWhen);
  const [days, setDays] = useState<number[]>(cfg.selfDays);
  if (!coachOn(store)) return null;
  const opts = [...new Set([0, 15, 20, 30, 45, 60, 90, 120, cfg.self])].sort((a, b) => a - b);
  const save = (e: FormEvent) => {
    e.preventDefault();
    update((s) => saveSelfTime(s, mins, when, days, new Date(), brainOf(s)), { toast: mins ? '📖 Saved. Your plan has your self-study time now' : 'Saved: no daily self-study time' });
  };
  return (
    <details className="card">
      <summary>Daily self-study time · {cfg.self ? `${fmtMin(cfg.self)} a day` : 'off'}</summary>
      <p className="muted small">
        The coach keeps this much of each study day for your own study and tells you what to do with it. It comes out of your daily study time.
      </p>
      <form onSubmit={save}>
        <div className="row">
          <label className="field">
            <span>A day</span>
            <select value={mins} onChange={(e) => setMins(+e.target.value)}>
              {opts.map((x) => <option key={x} value={x}>{x ? fmtMin(x) : 'none'}</option>)}
            </select>
          </label>
          <div className="field">
            <span className="small muted">When</span>
            <div className="seg" role="radiogroup" aria-label="When">
              {([['last', 'After my lectures'], ['first', 'First thing']] as const).map(([v, l]) => (
                <button key={v} type="button" role="radio" aria-checked={when === v} className={when === v ? 'on' : ''} onClick={() => setWhen(v)}>{l}</button>
              ))}
            </div>
          </div>
        </div>
        <div className="pills" role="group" aria-label="On">
          {WEEK.map((d) => {
            const on = days.includes(d);
            return (
              <button key={d} type="button" aria-pressed={on} className={on ? 'on' : ''}
                onClick={() => setDays(on ? days.filter((x) => x !== d) : [...days, d].sort((a, b) => a - b))}>{DAYS[d]}</button>
            );
          })}
        </div>
        <button className="primary" type="submit">Save</button>
      </form>
    </details>
  );
}
