'use client';
// Someone new, until they have studied 5 minutes (isNewcomer, lib/firstday.ts): Home's one card (the chapter to go on with, and how
// far they are) and Watch's line under the player (how far they are; time counts only while the video plays). Right when
// the 5 minutes are done, Watch offers the daily reminder: the moment it's most worth it, and the one thing that brings
// someone back the next day.
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ReminderOffer } from './Reminder';
import { useStore } from './StoreProvider';
import { FIRST_GOAL, firstUp, isNewcomer, studiedEver } from '@/lib/firstday';
import { fmt, ownerOf, parts } from '@/lib/model';
import { running } from '@/lib/selfstudy';

const GOAL = fmt(FIRST_GOAL);

/** Home's card while you're new: ▶ the next chapter, and your first 5 minutes filling up. */
export function FirstSteps() {
  const { store } = useStore();
  const run = running(store);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!run) return;
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [run]);
  const secs = studiedEver(store) + (run?.start ? Math.max(0, Date.now() / 1000 - run.start) : 0);
  const up = firstUp(store);
  const owner = up ? ownerOf(store, up.v) : null;
  const many = up ? parts(store, up.v).length > 1 : false;
  const pct = Math.min(100, (secs / FIRST_GOAL) * 100);
  return (
    <div className="card todaybox first">
      <div className="bh"><span>Your first 5 minutes</span><span className="hint">{fmt(Math.min(secs, FIRST_GOAL))} / {GOAL}</span></div>
      {up && owner ? (
        <>
          <div className="ft">{many ? up.p.title : up.v.title}</div>
          <div className="muted small">{owner.title}{many && owner !== up.v ? ` · ${up.v.title}` : ''}</div>
          <div className="row" style={{ margin: '.8rem 0 .2rem' }}>
            <Link className="btn primary" href={`/watch?v=${encodeURIComponent(up.v.id)}&p=${up.p.idx}`}>▶ {secs >= 1 ? 'Continue' : 'Start'}</Link>
          </div>
        </>
      ) : (
        <p style={{ marginTop: 0 }}>Press ▶ next to a subject below to start its timer.</p>
      )}
      <div className="bar"><i style={{ width: `${pct.toFixed(1)}%` }} /></div>
      <div className="muted small">Study time counts while the video plays. After 5 minutes, Home shows your whole day: tasks, calendar and coach.</div>
    </div>
  );
}

/** Watch, under the player, while you're new: your first 5 minutes filling up as the video plays. Reaching them here
 *  says so, and then offers the daily reminder (once: closing it or setting one ends that). */
export function FirstMinutes() {
  const { store, toast } = useStore();
  const secs = studiedEver(store);
  const fresh = isNewcomer(store);
  const was = useRef(fresh);
  const [reached, setReached] = useState(false);
  useEffect(() => {
    if (was.current && !fresh) {
      setReached(true);
      toast('🔥 First 5 minutes done. Your streak has started!');
    }
    was.current = fresh;
  }, [fresh]); // eslint-disable-line react-hooks/exhaustive-deps
  if (reached) return <ReminderOffer where="watch" />;
  if (!fresh || running(store)) return null;
  const pct = Math.min(100, (secs / FIRST_GOAL) * 100);
  return (
    <div className="firstmin">
      <div className="fm">
        <b className="grow">Your first 5 minutes</b>
        <span className="muted">{fmt(secs)} / {GOAL}</span>
      </div>
      <div className="bar" role="progressbar" aria-label="Your first 5 minutes" aria-valuemin={0} aria-valuemax={FIRST_GOAL} aria-valuenow={Math.round(secs)}>
        <i style={{ width: `${pct.toFixed(1)}%` }} />
      </div>
      <div className="muted small">{secs >= 1 ? 'Study time counts while the video plays.' : 'Press ▶ to start. Study time counts while the video plays.'}</div>
    </div>
  );
}
