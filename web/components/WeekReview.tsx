'use client';
// 🗓 The week in review: on Home every Sunday, and on the 🧭 Coach page any day. Ported from chapterbox/ui/week_review.py.
import { useMemo } from 'react';
import { daysFrom, status, type Sim, type Today } from '@/lib/coach/planner';
import { coachOn } from '@/lib/coach/schedule';
import { DAYS, dow, fmtDay, fmtDur } from '@/lib/model';
import { review, type Review } from '@/lib/weekly';
import { useFuture, useTodayPlan } from './Coach';
import { useStore } from './StoreProvider';

/** The review of this week: with the coach's plan (what slipped, what's coming) when it is on. */
export function useWeekReview(t: Today | null, f: Sim | null, k: string): Review {
  const { store, rev } = useStore();
  return useMemo(
    () => (coachOn(store) && t && f ? review(store, k, daysFrom(store, t, f, 14), status(store, t, f)) : review(store, k)),
    [t, f, k, rev], // eslint-disable-line react-hooks/exhaustive-deps
  );
}

export function WeekReview({ r }: { r: Review }) {
  const { store } = useStore();
  const diff = r.total - r.last_total;
  const most = Math.max(3600, ...r.days.map((x) => x.secs));
  const slipped = [
    ...r.behind.slice(0, 5).map((x) => `${x.title}: ${fmtDur(x.done)} of ${fmtDur(x.planned)} planned (${fmtDur(x.short)} behind)`),
    ...(r.missed.length ? [`No study on ${r.missed.map((x) => DAYS[dow(x)]).join(', ')}`] : []),
    ...r.late.slice(0, 4).map((x) => `${x.title}: deadline ${fmtDay(x.due)} is ${x.tight ? 'tight' : 'in danger'}`),
    ...(r.reviews_due || r.cards_due
      ? [`Waiting for you: ${r.reviews_due} review${r.reviews_due !== 1 ? 's' : ''} and ${r.cards_due} flashcard${r.cards_due !== 1 ? 's' : ''}`]
      : []),
  ];
  const n = r.next;
  const coming = [
    ...(n.subjects.length
      ? [`${n.sessions} session${n.sessions !== 1 ? 's' : ''}, ${fmtDur(n.total)} in all: ` + n.subjects.slice(0, 6).map((x) => `${x.title} ${fmtDur(x.secs)}`).join(', ')]
      : []),
    ...n.dates.map((x) => `🎯 ${DAYS[dow(x.k)]} ${fmtDay(x.k)}: ${x.title}`),
    ...(n.reviews || n.cards ? [`🔁 ${n.reviews} review${n.reviews !== 1 ? 's' : ''} and ${n.cards} flashcard${n.cards !== 1 ? 's' : ''} come due`] : []),
  ];
  return (
    <div className="weekrev">
      <p className="muted small">{fmtDay(r.from)} – {fmtDay(r.to)}</p>
      <div className="chips">
        <div>
          <b>{fmtDur(r.total)}</b>
          <span>studied{r.last_total || r.total ? ` · ${diff >= 0 ? '+' : '-'}${fmtDur(Math.abs(diff))} vs last week` : ''}</span>
        </div>
        <div><b>{r.days_studied}<small> of {r.days.length}</small></b><span>days studied</span></div>
        <div><b>{r.chapters}</b><span>chapters done</span></div>
        <div><b>{r.streak}</b><span>day{r.streak !== 1 ? 's' : ''} in a row</span></div>
      </div>
      <div className="week" style={{ marginTop: '.6rem' }}>
        {r.days.map((x) => (
          <div className="d" key={x.k} title={`${DAYS[dow(x.k)]} ${fmtDay(x.k)}: ${fmtDur(x.secs)}`}>
            <i style={{ height: `${(x.secs / most) * 60}px` }} />
            {DAYS[dow(x.k)]}
          </div>
        ))}
      </div>
      <div className="two">
        <div>
          <b>✅ What you studied</b>
          {r.subjects.length ? (
            <ul>{r.subjects.slice(0, 8).map((x) => <li key={x.key}>{x.title}: {fmtDur(x.secs)}</li>)}</ul>
          ) : (
            <p className="muted small">Nothing yet this week. A fresh start is one session away.</p>
          )}
          {r.best && <p className="muted small">Best day: {DAYS[dow(r.best.k)]} with {fmtDur(r.best.secs)}</p>}
        </div>
        <div>
          <b>⚠️ What slipped</b>
          {slipped.length ? <ul>{slipped.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p>Nothing. You kept to the plan 🎉</p>}
        </div>
      </div>
      <b>📆 Coming next week</b> <span className="muted small">({fmtDay(n.from)} – {fmtDay(n.to)})</span>
      {coming.length ? (
        <ul>{coming.map((x, i) => <li key={i}>{x}</li>)}</ul>
      ) : (
        <p className="muted small">{coachOn(store) ? 'Nothing planned.' : 'Nothing planned yet. Set up the 🧭 Coach and it plans your week.'}</p>
      )}
    </div>
  );
}

/** On Sundays, on Home: the week, open (it can be folded away). */
export function WeekReviewSunday() {
  const { store } = useStore();
  const { t, k } = useTodayPlan();
  const f = useFuture(t);
  const r = useWeekReview(t, f, k);
  if (dow(k) !== 0 || !store.videos.length) return null;
  return (
    <details className="card" open>
      <summary><b>🗓 Your week in review</b></summary>
      <WeekReview r={r} />
    </details>
  );
}
