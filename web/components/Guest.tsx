'use client';
// 👤 Guest buttons: "Continue as guest" on the landing page, "Save my progress with Google" for a guest, and the locked
// 👥 Friends card guests see. How guests work: lib/guest.ts and supabase/guests.sql.
import { useState } from 'react';
import { linkGoogle, startGuest } from '@/lib/guest';
import { supabase } from '@/lib/supabase';
import { useStore } from './StoreProvider';

export function GuestButton() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    const sb = supabase();
    if (!sb) return void (location.href = '/');
    setBusy(true);
    setErr('');
    const e = await startGuest(sb);
    if (e) {
      setErr(e);
      setBusy(false);
    } else if (location.pathname.startsWith('/welcome')) location.href = '/'; // the static page: the app is at Home
  };
  return (
    <div className="guest">
      <button className="link" onClick={go} disabled={busy}>{busy ? 'Opening…' : 'Continue as guest'}</button>
      <span className="muted small"> · everything except Friends, no account needed</span>
      {err && <p className="error small">{err}</p>}
    </div>
  );
}

/** For a guest: link Google to this same account, so the progress is kept and works on every device. */
export function SaveWithGoogle({ label = 'Save my progress with Google', primary = true }: { label?: string; primary?: boolean }) {
  const { flush } = useStore();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    const sb = supabase();
    if (!sb) return;
    setBusy(true);
    setErr('');
    await flush().catch(() => {}); // everything saved to the account before leaving for Google
    const e = await linkGoogle(sb);
    if (e) {
      setErr(e);
      setBusy(false);
    }
  };
  return (
    <>
      <button className={primary ? 'primary' : ''} onClick={go} disabled={busy}>{busy ? 'Opening Google…' : label}</button>
      {err && <p className="error small">{err}</p>}
    </>
  );
}

/** What guests see instead of 👥 Friends. */
export function FriendsLocked({ title = 'Study groups need a Google account.' }: { title?: string }) {
  return (
    <div className="card locked">
      <p style={{ marginTop: 0 }}>🔒 <b>{title}</b></p>
      <p className="muted">
        You&apos;re using ChapterBox as a guest. Friends shows your name and study time to other people, so it&apos;s only for
        signed-in accounts. Save your progress with Google to unlock it: your courses, ticks and study time stay exactly as
        they are.
      </p>
      <SaveWithGoogle label="Sign in with Google to unlock Friends" />
    </div>
  );
}
