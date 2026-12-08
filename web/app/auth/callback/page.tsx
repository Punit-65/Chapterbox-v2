'use client';
// Google sends you back here after sign-in. Supabase reads the ?code= in the address by itself; then it's back to the
// page you signed in from.
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

export default function Callback() {
  const [err, setErr] = useState('');
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const why = q.get('error_description') || q.get('error');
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
      {err ? (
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
