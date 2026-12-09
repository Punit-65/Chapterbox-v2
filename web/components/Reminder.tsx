'use client';
// 🔔 Daily reminders: the Settings card (on or off, the time, this device, a calendar event instead), the one-line
// offer on Home and the first-day page, and the sync that keeps the reminder's numbers (study time today, goal,
// streak) up to date, so it says the right thing and stays quiet once you've reached your goal.
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useStore } from './StoreProvider';
import { pushState, PushError, showNow, subscribe, subscribed, unsubscribe, type PushState } from '@/lib/push';
import { atMin, atText, googleCalendarUrl, icsFile, reminderArgs, remindOf, sameArgs, suggestAt, type Remind } from '@/lib/remind';
import { tzOf, today } from '@/lib/model';
import { cloudOn, supabase } from '@/lib/supabase';

const mark = (uid: string) => `chapterbox:push:${uid}`; // this browser was subscribed for you

function useReminder() {
  const { store, update, toast, user } = useStore();
  const sb = supabase();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async (next: Remind) => {
    const { error } = await sb!.rpc('set_reminder', reminderArgs(store, next));
    if (error) throw new PushError(error.message);
    update((s) => void (s.settings.remind = next));
  };
  const run = async (fn: () => Promise<void>) => {
    setErr('');
    setBusy(true);
    try {
      await fn();
      return true;
    } catch (e) {
      setErr(String((e as Error)?.message || e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return {
    busy,
    err,
    /** Turn on (or add this device): asks for permission, subscribes this browser, saves the reminder. */
    on: (at: string) =>
      run(async () => {
        if (!sb || !user) throw new PushError('Reminders need an account on this site. Use a calendar reminder instead.');
        await subscribe(sb, true);
        try {
          localStorage.setItem(mark(user.id), '1');
        } catch {}
        await save({ on: true, at });
        toast(`🔔 Reminder on: every day at ${atText(at)}`);
        void showNow('🔔 Reminders are on', `You’ll get one every day at ${atText(at)}, unless you’ve already reached your goal.`).catch(() => {});
      }),
    /** Off everywhere (and this browser unsubscribes). */
    off: (at: string) =>
      run(async () => {
        if (sb) await save({ on: false, at });
        else update((s) => void (s.settings.remind = { on: false, at }));
        await unsubscribe(sb).catch(() => {});
        try {
          if (user) localStorage.removeItem(mark(user.id));
        } catch {}
        toast('Reminder off');
      }),
    /** A new time (already on: nothing to ask). */
    time: (at: string) =>
      run(async () => {
        await save({ on: true, at });
        toast(`🔔 Every day at ${atText(at)}`);
      }),
  };
}

/** Settings → Daily reminder. */
export function ReminderCard() {
  const { store, update } = useStore();
  const r = remindOf(store);
  const [at, setAt] = useState(r?.at || suggestAt(store));
  const [state, setState] = useState<PushState | null>(null);
  const [here, setHere] = useState<boolean | null>(null);
  const [origin, setOrigin] = useState('');
  const rm = useReminder();
  useEffect(() => {
    setState(pushState());
    setOrigin(location.origin);
    void subscribed().then(setHere);
  }, [rm.busy]);
  const on = !!r?.on;
  const cloud = cloudOn();
  // a new time is saved once you stop changing it (read when it's saved: you may have turned it on meanwhile)
  const now = useRef({ rm, saved: r });
  now.current = { rm, saved: r };
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const changeAt = (v: string) => {
    setAt(v);
    if (timer.current) clearTimeout(timer.current);
    if (atMin(v) === null) return;
    timer.current = setTimeout(() => {
      const { rm, saved } = now.current;
      if (v === saved?.at) return;
      if (saved?.on) void rm.time(v);
      else update((s) => void (s.settings.remind = { on: false, at: v }));
    }, 900);
  };
  const tz = tzOf(store);
  const valid = atMin(at) !== null;

  const ics = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([icsFile(at, tz, origin)], { type: 'text/calendar' }));
    a.download = 'chapterbox-daily-study.ics';
    a.click();
  };

  return (
    <div className="card" id="reminder">
      <div className="bh">Daily reminder</div>
      <div className="li remindrow">
        <span className="grow">
          <span className="t">Remind me to study every day</span><br />
          <span className="s">A notification at this time, even when ChapterBox is closed. None on days you’ve already reached your goal.</span>
        </span>
        <input type="time" className="fit" value={at} step={300} aria-label="Reminder time" onChange={(e) => changeAt(e.target.value)} />
        {cloud && (on || state === 'ready' || state === 'denied') && (
          <input type="checkbox" className="switch" aria-label="Daily reminder" checked={on} disabled={rm.busy || !valid}
            onChange={(e) => {
              if (timer.current) clearTimeout(timer.current);
              void (e.target.checked ? rm.on(at) : rm.off(at));
            }} />
        )}
      </div>
      {cloud && on && here === false && state === 'ready' && (
        <p className="small" style={{ margin: '.4rem 0 0' }}>
          On for your account, but this device doesn’t get it yet. <button className="link" disabled={rm.busy} onClick={() => void rm.on(at)}>Get it here too</button>
        </p>
      )}
      {cloud && on && here && <p className="small muted" style={{ margin: '.4rem 0 0' }}>✓ On, every day at {atText(r!.at)}, on this device{' '}and any other where you turned it on.</p>}
      {cloud && state === 'ios-install' && (
        <p className="small" style={{ margin: '.4rem 0 0' }}>On iPhone and iPad, reminders work once ChapterBox is on your Home Screen: <Link href="/settings#install">see how</Link>, then open it from there and turn this on.</p>
      )}
      {cloud && state === 'denied' && <p className="small error" style={{ margin: '.4rem 0 0' }}>Notifications are blocked for this site. Allow them in your browser’s site settings (the icon left of the address), or use your calendar below.</p>}
      {(!cloud || state === 'unsupported') && <p className="small muted" style={{ margin: '.4rem 0 0' }}>This browser can’t get reminders from the site. Your calendar can remind you instead:</p>}
      {rm.err && <p className="small error" style={{ margin: '.4rem 0 0' }}>{rm.err}</p>}
      <details style={{ marginTop: '.5rem' }} open={!cloud || state === 'unsupported' || state === 'denied'}>
        <summary className="small">Or a reminder in your calendar</summary>
        <p className="small muted">A 30-minute event every day at {valid ? atText(at) : 'your time'}, with an alert, that opens ChapterBox.</p>
        <div className="row">
          <a className="btn" href={valid && origin ? googleCalendarUrl(at, tz, origin) : undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!valid}>Google Calendar</a>
          <button onClick={ics} disabled={!valid || !origin}>Apple or Outlook (.ics)</button>
        </div>
      </details>
    </div>
  );
}

/** One line on Home, and on Watch right after your first 5 minutes: "A reminder at 7:00 PM [Turn on]". Only where it
 *  can work (signed in, a browser that can get notifications), until you've set one or closed this. */
export function ReminderOffer({ where }: { where: 'home' | 'watch' }) {
  const { store, update } = useStore();
  const [state, setState] = useState<PushState | null>(null);
  const [at, setAt] = useState(() => suggestAt(store));
  const [done, setDone] = useState(false);
  const rm = useReminder();
  useEffect(() => setState(pushState()), []);
  if (!cloudOn() || state !== 'ready' || (remindOf(store) && !done) || store.settings?.remindAsk) return null;
  if (done) return <div className="card remindbar"><span className="grow">🔔 Done: a reminder every day at {atText(at)}. Change it in <Link href="/settings#reminder">Settings</Link>.</span></div>;
  return (
    <div className="card remindbar">
      <span className="grow offer">
        <b>🔔 {where === 'watch' ? 'Want a nudge tomorrow too?' : 'Never miss a day'}</b>
        <span className="at">
          <span className="muted">A reminder at</span>
          <input type="time" value={at} step={300} aria-label="Reminder time" onChange={(e) => setAt(e.target.value)} />
        </span>
      </span>
      <button className="primary" disabled={rm.busy || atMin(at) === null} onClick={() => void rm.on(at).then((ok) => ok && setDone(true))}>Turn on</button>
      <button className="x" title="Not now" aria-label="Not now" onClick={() => update((s) => void (s.settings.remindAsk = today(s)))}>✕</button>
      {rm.err && <p className="small error" style={{ flexBasis: '100%', margin: 0 }}>{rm.err}</p>}
    </div>
  );
}

/** Keeps the reminder's numbers current while you use the site, and this browser's subscription alive (browsers renew
 *  them now and then). Mounted for signed-in visits (StoreProvider). */
export function ReminderSync() {
  const { store, rev, user } = useStore();
  const last = useRef<ReturnType<typeof reminderArgs> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const checked = useRef(false);
  useEffect(() => {
    const r = remindOf(store), sb = supabase();
    if (!r?.on || !sb || !user) return;
    if (!checked.current && pushState() === 'ready' && Notification.permission === 'granted') {
      checked.current = true;
      let mine = false;
      try {
        mine = localStorage.getItem(mark(user.id)) === '1';
      } catch {}
      if (mine) void subscribe(sb, false).catch(() => {}); // same address: nothing changes; a renewed one: saved
    }
    const args = reminderArgs(store, r);
    if (sameArgs(last.current, args)) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void sb.rpc('set_reminder', args).then(({ error }) => {
        if (!error) last.current = args;
      });
    }, 3000);
  }, [rev, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  return null;
}
