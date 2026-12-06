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
    let tries = 0;
    const check = async () => {
      const { data } = await sb.auth.getSession();
      if (data.session) back();
      else if (++tries < 20) setTimeout(check, 250);
      else setErr('Signing in did not finish. Go back and try again.');
    };
    void check();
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
