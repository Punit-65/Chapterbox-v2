'use client';
// What a new visitor sees before signing in (on Home and on /welcome, the page marketing links point to): what
// ChapterBox does, a few screenshots made with demo data, and the Google button. /welcome is plain static HTML, so link
// previews and search engines can read it too.
import { useEffect, useState } from 'react';
import { cleanCode, pendingInvite, previewGroup, rememberInvite, type Preview } from '@/lib/invite';
import { supabase } from '@/lib/supabase';
import { GuestButton } from './Guest';

const FEATURES: [string, string, string][] = [
  ['▶', 'Lectures, chapter by chapter', 'Paste a YouTube playlist or lecture. Every video is split into its chapters, each plays as its own clip and ticks itself off when it ends. No chapters? It cuts the video into parts.'],
  ['📊', 'Know exactly what is left', '"8/40 done · 7h 34m left" for every subject, a Continue button that drops you at the next chapter, and ⭐ to mark what to revise.'],
  ['⏱', 'Study time like YPT', 'A big ticking clock, a daily goal, 🔥 streaks, a study calendar, D-day countdowns and a full-screen focus timer for books and questions.'],
  ['🧭', 'A coach that plans your week', 'Tell it when you sleep, what is fixed and your exam dates. It fits every subject into the hours you really have, and re-plans when a day goes wrong.'],
  ['🃏', 'Flashcards that come back', 'Make cards from any chapter. Spaced reviews bring each one back right before you would forget it.'],
  ['👥', 'Study with friends', 'Make a group, share the code, and see who studied most today and who is studying right now. Only your name, time and streak are shared.'],
];

const FAQ: [string, string][] = [
  ['Is it really free?', 'Yes. No ads, no paid plan. The code is open source on GitHub (MIT).'],
  ['Does it work for JEE, NEET, boards or college?', 'Any course that lives on YouTube works: PW, Unacademy, Vedantu, NPTEL, Khan Academy or your teacher’s own playlist. You can add your own books and topic lists too.'],
  ['Can I learn programming on it?', 'Yes. Pick C, Python, C++, Java, HTML, CSS or JavaScript and a free full course from YouTube, in Hindi or English, is added in one tap, already split into chapters you can tick off.'],
  ['I’m in ECE. Is there something for me?', 'Yes. Tap the subjects you’re studying, for your semester or for GATE: network theory, electronic devices, analog and digital electronics, signals and systems, control, communication, electromagnetics, microprocessors and DSP. The most-watched free courses on YouTube, in English, Hindi or Hinglish, are added in one tap.'],
  ['Does it work on my phone?', 'Yes, it is a website that works in your phone’s browser. Your progress is saved to your account and follows you to every device.'],
  ['What do you do with my data?', 'Your courses and progress are stored in your own account. Friends in your group see only your name, study time and streak.'],
];

export function GoogleButton({ label = 'Continue with Google' }: { label?: string }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const google = async () => {
    const sb = supabase();
    if (!sb) {
      location.href = '/';
      return;
    }
    setBusy(true);
    setErr('');
    // come back to this page afterwards (e.g. Courses with chapters from the 📥 bookmark in its address); /welcome goes Home
    try {
      const here = location.pathname.startsWith('/welcome') ? '/' : location.pathname + location.search;
      sessionStorage.setItem('chapterbox:after', here);
    } catch {
      /* private mode: Home is fine */
    }
    const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}/auth/callback` } });
    if (error) {
      setErr(error.message);
      setBusy(false);
    }
  };
  return (
    <>
      <button className="google" onClick={google} disabled={busy}>
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
          <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
          <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
          <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
        </svg>
        {busy ? 'Opening Google…' : label}
      </button>
      {err && <p className="error">{err}</p>}
    </>
  );
}

/** Opened from a friend's invite link (/join?code=…): whose group it is, so you know why you're here. */
function InviteBanner() {
  const [p, setP] = useState<Preview | null>(null);
  useEffect(() => {
    const fromLink = location.pathname.startsWith('/join') ? cleanCode(new URLSearchParams(location.search).get('code')) : '';
    if (fromLink) rememberInvite(fromLink);
    const code = fromLink || pendingInvite();
    if (code) void previewGroup(supabase(), code).then(setP);
  }, []);
  if (!p) return null;
  const who = p.owner ? p.owner.trim().split(/\s+/)[0] : 'A friend';
  return (
    <div className="invitebar" role="status">
      <b>{who} invited you to study together</b> in “{p.name}”{p.members > 1 ? ` (${p.members} people so far)` : ''}.
      <span className="muted"> Sign in to join, and you’ll see each other’s study time live.</span>
    </div>
  );
}

export default function Landing() {
  return (
    <main className="landing">
      <header className="lhero">
        <div className="logo">🎬 ChapterBox</div>
        <InviteBanner />
        <h1>Turn long YouTube lectures into a study plan you can actually finish.</h1>
        <p className="lead">
          ChapterBox splits lectures and playlists into chapters you can tick off, times your study like YPT, and lets you
          see your friends’ study hours live. Free, no ads, open source.
        </p>
        <GoogleButton label="Start free with Google" />
        <p className="muted small">Takes 10 seconds. Works on phone and laptop.</p>
        <GuestButton />
      </header>

      <figure className="lshot">
        <img src="/shots/watch.png" alt="A 1.5-hour lecture split into chapters, each one ticked off as you finish it" width="1280" height="720" />
        <figcaption className="muted small">One lecture, split into chapters. Screenshots use demo data.</figcaption>
      </figure>

      <section className="lgrid" aria-label="What it does">
        {FEATURES.map(([icon, title, text]) => (
          <div className="card" key={title}>
            <div className="licon" aria-hidden="true">{icon}</div>
            <h2>{title}</h2>
            <p className="muted">{text}</p>
          </div>
        ))}
      </section>

      <section className="lpair">
        <img src="/shots/home.png" alt="Home: today's study time, streak, D-days, to-dos and every subject's next chapter" loading="lazy" />
        <img src="/shots/phone-home.png" alt="ChapterBox on a phone" loading="lazy" />
      </section>

      <section className="lfaq">
        <h2>Questions</h2>
        {FAQ.map(([q, a]) => (
          <details key={q}>
            <summary>{q}</summary>
            <p className="muted">{a}</p>
          </details>
        ))}
      </section>

      <footer className="lend">
        <h2>Your next lecture is 3 hours long. Make it 9 chapters.</h2>
        <GoogleButton label="Start free with Google" />
        <GuestButton />
        <p className="muted small">
          Made by a student. <a href="https://github.com/Punit-65/Chapterbox-v2">Open source on GitHub</a>.
        </p>
      </footer>
    </main>
  );
}
