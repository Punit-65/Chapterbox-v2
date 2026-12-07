'use client';
// A short walkthrough for someone new: on their first visit to Home (before they have any courses) it lights up one part of the site at a time (where to
// add a YouTube link, Watch, today's study time, Self study, Friends, the Coach) with a line or two on each. Skip it any
// time; once it's finished or skipped it's marked in your data (settings.tour), so it doesn't come back on another
// device either. Settings → Help → "Show the tour again" brings it back.
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from './StoreProvider';

type Step = {
  title: string;
  body: string;
  /** What to light up: CSS selectors, the first one that's on screen wins (a computer and a phone show different ones). */
  at?: string[];
};

const navTo = (href: string, inMore: boolean) => [
  `.nav .links a[href="${href}"]`,
  `.tabbar > a[href="${href}"]`,
  ...(inMore ? ['.tabbar > button[aria-expanded]'] : []),
];

export const STEPS: Step[] = [
  {
    title: 'Welcome to ChapterBox 👋',
    body: 'A quick look around: six stops, under a minute. You can skip it and bring it back from Settings any time.',
  },
  {
    title: 'Start with a YouTube link',
    body: 'In Courses, paste a YouTube playlist or a long lecture. ChapterBox splits it into chapters you can tick off, one at a time.',
    at: ['[data-tour="add-course"]', ...navTo('/courses', true)],
  },
  {
    title: 'Watch one chapter at a time',
    body: 'Watch plays just the chapter you are on, then moves to the next. Take notes under it, turn them into flashcards, and mark moments that confused you.',
    at: navTo('/watch', false),
  },
  {
    title: 'Your study time today',
    body: 'Everything you watch or time here counts towards your daily goal and your streak, like YPT. While a timer runs, ⛶ Focus gives you a full-screen clock.',
    at: ['.todaybox'],
  },
  {
    title: 'Study more than videos',
    body: 'Study has a timer for books, notes and questions, your own material (PDFs and photos too), and the flashcards and reviews that are due today.',
    at: navTo('/study', false),
  },
  {
    title: 'Study with friends',
    body: 'Share a code and see each other’s study time on a live board. Nothing is shared until you press Start there.',
    at: navTo('/friends', false),
  },
  {
    title: 'Let the coach plan your week',
    body: 'Give the Coach your exam dates and the hours you have. It plans each day’s sessions and sets your daily goal, and the plan shows up on Home.',
    at: navTo('/coach', true),
  },
  {
    title: 'You’re all set',
    body: 'Add your first course and press ▶. You can watch this tour again from Settings → Help.',
  },
];

/** Starts by itself once on Home for someone who hasn't seen it; Settings can start it again (startTour). */
const REPLAY = 'chapterbox:tour';
export function startTour() {
  try {
    sessionStorage.setItem(REPLAY, '1');
  } catch {}
}

type Box = { x: number; y: number; w: number; h: number };
const PAD = 6;

function find(sel: string[] | undefined): HTMLElement | null {
  for (const s of sel || []) {
    for (const el of document.querySelectorAll<HTMLElement>(s)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden') return el;
    }
  }
  return null;
}

export default function Tour() {
  const { store, update } = useStore();
  const path = usePathname() || '/';
  const router = useRouter();
  const [i, setI] = useState<number | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [vw, setVw] = useState({ w: 0, h: 0 });
  const card = useRef<HTMLDivElement>(null);
  const [cardH, setCardH] = useState(0);
  // only new people get it by themselves: someone who already has courses (or brought a backup) knows their way around
  const seen = !!store.settings?.tour || !!(store.courses?.length || store.videos?.length);

  // start: on Home, the first time, or when Settings asked for it again
  useEffect(() => {
    if (path !== '/' || i !== null) return;
    let again = false;
    try {
      again = sessionStorage.getItem(REPLAY) === '1';
      sessionStorage.removeItem(REPLAY);
    } catch {}
    if (again || !seen) setI(0);
  }, [path, seen]); // eslint-disable-line react-hooks/exhaustive-deps

  // leaving Home closes it (it comes back next time on Home, unless it was finished or skipped)
  useEffect(() => {
    if (path !== '/') setI(null);
  }, [path]);

  const step = i === null ? null : STEPS[i];

  // where the lit-up part is, kept up to date as the page scrolls or resizes
  const measure = useCallback(() => {
    setVw({ w: window.innerWidth, h: window.innerHeight });
    const el = step && find(step.at);
    if (!el) return setBox(null);
    const r = el.getBoundingClientRect();
    setBox({ x: r.left - PAD, y: r.top - PAD, w: r.width + PAD * 2, h: r.height + PAD * 2 });
  }, [step]);

  useLayoutEffect(() => {
    if (!step) return;
    const el = find(step.at);
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.top < 60 || r.bottom > window.innerHeight - 80) el.scrollIntoView({ block: 'center' });
    }
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [step, measure]);

  useLayoutEffect(() => {
    if (card.current) setCardH(card.current.offsetHeight);
  }, [i, box, vw.w]);

  useEffect(() => {
    if (i !== null) card.current?.focus();
  }, [i]);

  const finish = useCallback(
    (go?: string) => {
      setI(null);
      update((s) => void (s.settings.tour = new Date().toISOString().slice(0, 10)));
      if (go) router.push(go);
    },
    [update, router],
  );

  useEffect(() => {
    if (i === null) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish();
      else if (e.key === 'ArrowRight') setI((x) => (x === null ? x : Math.min(STEPS.length - 1, x + 1)));
      else if (e.key === 'ArrowLeft') setI((x) => (x === null ? x : Math.max(0, x - 1)));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [i, finish]);

  if (i === null || !step) return null;
  const last = i === STEPS.length - 1;
  const noCourses = !(store.courses?.length || store.videos?.length);

  // the card goes below the lit-up part if there's room, else above it; centred when nothing is lit up
  const W = Math.min(340, vw.w - 24);
  let style: React.CSSProperties;
  if (box && vw.w) {
    const below = box.y + box.h + 12;
    const top = below + cardH <= vw.h - 8 ? below : Math.max(8, box.y - 12 - cardH);
    const left = Math.min(Math.max(12, box.x + box.w / 2 - W / 2), vw.w - W - 12);
    style = { top, left, width: W };
  } else {
    style = { top: '50%', left: '50%', width: W, transform: 'translate(-50%, -50%)' };
  }

  return (
    <div className="tour" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body">
      {box ? (
        <div className="tourspot" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />
      ) : (
        <div className="tourshade" />
      )}
      <div className="tourcard" ref={card} tabIndex={-1} style={style}>
        <div className="tourtop">
          <span className="muted small">{i + 1} of {STEPS.length}</span>
          {!last && <button className="link small" onClick={() => finish()}>Skip tour</button>}
        </div>
        <h2 id="tour-title">{step.title}</h2>
        <p id="tour-body">{step.body}</p>
        <div className="tourdots" aria-hidden="true">
          {STEPS.map((_, k) => <i key={k} className={k === i ? 'on' : ''} />)}
        </div>
        <div className="row">
          {i > 0 && <button onClick={() => setI(i - 1)}>Back</button>}
          <span className="grow" />
          {last ? (
            <>
              {noCourses && <button onClick={() => finish()}>Close</button>}
              <button className="primary" onClick={() => finish(noCourses ? '/courses' : undefined)}>
                {noCourses ? 'Add a course' : 'Done'}
              </button>
            </>
          ) : (
            <button className="primary" onClick={() => setI(i + 1)}>{i === 0 ? 'Show me' : 'Next'}</button>
          )}
        </div>
      </div>
    </div>
  );
}
