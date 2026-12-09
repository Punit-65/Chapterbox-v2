'use client';
// Google sends you back here after sign-in. Supabase reads the ?code= in the address by itself; then it's back to the
// page you signed in from. A guest who pressed "Save my progress with Google" comes back here too (?link=1); if that
// Google account already has ChapterBox, they choose to bring the guest progress into it (lib/guest.ts).
import { useEffect, useState } from 'react';
import { carryToGoogle } from '@/lib/guest';
import { supabase } from '@/lib/supabase';
import { lastCopy } from '@/lib/sync';

export default function Callback() {
  const [err, setErr] = useState('');
  const [taken, setTaken] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const h = new URLSearchParams(location.hash.slice(1));
    const code = q.get('error_code') || h.get('error_code') || '';
    const why = q.get('error_description') || q.get('error') || h.get('error_description') || h.get('error');
    if (code === 'identity_already_exists' || /already linked to another user/i.test(why || '')) {
      setTaken(true);
      return;
    }
    if (why) {
      setErr(why);
      return;
    }
    const sb = supabase();
    if (!sb) {
      location.replace('/');
      return;
    }
    const back = () => {
      let to = '/';
      try {
        const after = sessionStorage.getItem('chapterbox:after') || '';
        sessionStorage.removeItem('chapterbox:after');
        if (after.startsWith('/') && !after.startsWith('//') && !after.startsWith('/auth/')) to = after; // only pages of this site
      } catch {
        /* Home */
      }
      location.replace(to);
    };
    // as soon as the session is there (on a slow phone network swapping the code for it can take a while), with a
    // look now in case it already is, and a message only if nothing came in 20 seconds
    let gone = false;
    const done = () => {
      if (gone) return;
      gone = true;
      back();
    };
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => void (s && done()));
    void sb.auth.getSession().then(({ data }) => void (data.session && done()), () => {});
    const late = setTimeout(() => {
      if (!gone) setErr('Signing in did not finish. Go back and try again.');
    }, 20_000);
    return () => {
      gone = true;
      clearTimeout(late);
      sub.subscription.unsubscribe();
    };
  }, []);
  return (
    <main className="splash">
      <div className="logo">🎬 ChapterBox</div>
      {taken ? (
        <Taken />
      ) : err ? (
        <>
          <p className="error">{err}</p>
          <a href="/">Back to ChapterBox</a>
        </>
      ) : (
        <p>Signing you in…</p>
      )}
    </main>
  );
}

/** The guest tried to save to a Google account that already has ChapterBox. */
function Taken() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const bring = async () => {
    const sb = supabase();
    if (!sb) return;
    setBusy(true);
    setErr('');
    const { data } = await sb.auth.getSession();
    const me = data.session?.user;
    const e = await carryToGoogle(sb, me?.id || '', me?.is_anonymous ? lastCopy(me.id)?.data ?? null : null);
    if (e) {
      setErr(e);
      setBusy(false);
    }
  };
  return (
    <>
      <p>That Google account already has ChapterBox.</p>
      <p className="muted">Sign in to it and your guest progress is added to it: new lectures, ticks and study time. Nothing in the account is removed.</p>
      <button className="primary" disabled={busy} onClick={() => void bring()}>{busy ? 'Opening Google…' : 'Sign in and bring my progress'}</button>
      {err && <p className="error small">{err}</p>}
      <p><a href="/">Stay a guest for now</a></p>
    </>
  );
}
