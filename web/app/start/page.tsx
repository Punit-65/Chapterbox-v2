'use client';
// 🚀 The first day: what you study for (JEE, NEET, programming or something else), your subjects' lectures added with
// one tap (popular free courses, already split into chapters), and then straight into Watch with the first chapter
// playing: nothing in between, as most people who left did so before they had watched a minute. Friends come later:
// an invite link joins its group before this page (/join), and Home offers making a group and the daily reminder.
// Every step can be skipped; once finished or skipped it's marked in your data (settings.start) and Home doesn't send
// you here again.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { ExamButtons, StarterPicker } from '@/components/Starters';
import { useStore } from '@/components/StoreProvider';
import { firstLecture } from '@/lib/firstday';
import { courseVideos, today, type Course } from '@/lib/model';
import { examOf, type Exam } from '@/lib/starters';
import { readLink } from '@/lib/ytclient';
import { importLectures } from '@/lib/youtube';

type Step = 'exam' | 'pick' | 'own';

export default function Start() {
  const { store, update } = useStore();
  const router = useRouter();
  const [exam, setExam] = useState<Exam | null>(() => examOf(store.settings?.exam));
  const [step, setStep] = useState<Step>('exam');
  useEffect(() => {
    const e = examOf(new URLSearchParams(location.search).get('exam')); // Home's "JEE lectures" (…) buttons
    if (!e) return;
    setExam(e);
    setStep('pick');
    update((s) => void (s.settings.exam = e.id));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const at = step === 'exam' ? 0 : 1;

  /** Done with the first day: marked in your data, and on to `go` (Home by default). */
  const finish = (go?: string) => {
    update((s) => void (s.settings.start = { at: today(s), exam: s.settings.exam || 'other' }));
    router.push(go || '/');
  };
  /** Lectures just added (these courses, or single lectures by id): the first one opens in Watch and plays, at its
   *  first chapter not done yet. */
  const watch = (courses: Pick<Course, 'id'>[], loose: string[] = []) => {
    let to = '/';
    update((s) => {
      const v = firstLecture(s, courses, loose);
      if (v) to = `/watch?v=${encodeURIComponent(v.id)}`;
    });
    finish(to);
  };
  // you may come back here from Home's "JEE lectures" (…) buttons with lectures added before: start with those
  const had = store.courses.filter((c) => courseVideos(store, c).length);

  return (
    <main className="start">
      <header className="row">
        <div className="logo grow">🎬 ChapterBox</div>
        <div className="sdots" aria-label={`Step ${at + 1} of 2`}>{[0, 1].map((i) => <i key={i} className={i === at ? 'on' : i < at ? 'done' : ''} />)}</div>
        <button className="link small" onClick={() => finish()}>Skip for now</button>
      </header>

      {step === 'exam' && (
        <>
          <h1>What do you want to study?</h1>
          <p className="lead">We’ll add free full courses for it from YouTube, already split into chapters you can tick off, and start the first one.</p>
          <ExamButtons
            onPick={(e) => {
              setExam(e);
              update((s) => void (s.settings.exam = e.id));
              setStep('pick');
            }}
            extra={
              <button className="exam" onClick={() => { setExam(null); update((s) => void (s.settings.exam = 'other')); setStep('own'); }}>
                <b>Something else</b>
                <span>Boards, college, a language: your own YouTube playlists and books</span>
              </button>
            }
          />
        </>
      )}

      {step === 'pick' && exam && (
        <>
          {exam.pick === 'some' ? (
            <>
              <h1>Learn to code</h1>
              <p className="lead">Tap the languages you want to learn. Each has the most-watched free full courses on YouTube, in Hindi or English, already split into chapters. The first chapter starts right after you add them.</p>
            </>
          ) : (
            <>
              <h1>Your {exam.name} lectures</h1>
              <p className="lead">The most-watched free one-shot series on YouTube, one per subject. Tap to pick another teacher, or none. The first chapter starts right after you add them.</p>
            </>
          )}
          <StarterPicker exam={exam} button="Add" onAdded={(r) => r.courses.length && watch(r.courses)} />
          <div className="row snav">
            <button className="link" onClick={() => setStep('exam')}>← Back</button>
            {had.length > 0 && <button className="link" onClick={() => watch(had)}>Start watching →</button>}
          </div>
        </>
      )}

      {step === 'own' && (
        <>
          <h1>Add your own lectures</h1>
          <p className="lead">Paste a YouTube playlist or a long lecture: it’s split into chapters you can tick off, and the first one starts.</p>
          <OwnLink onAdded={(c, v) => watch(c, v)} />
          <p className="muted small">Studying from books or notes? <Link href="/study?tab=material" onClick={() => update((s) => void (s.settings.start = { at: today(s), exam: 'other' }))}>Add your own material</Link> instead.</p>
          <div className="row snav">
            <button className="link" onClick={() => setStep('exam')}>← Back</button>
            {had.length > 0 && <button className="link" onClick={() => watch(had)}>Start watching →</button>}
          </div>
        </>
      )}
    </main>
  );
}

/** "Something else": paste any YouTube playlist or lecture. */
function OwnLink({ onAdded }: { onAdded: (c: Course[], videos: string[]) => void }) {
  const { update } = useStore();
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const go = async (e: FormEvent) => {
    e.preventDefault();
    if (!link.trim()) return;
    setErr('');
    setBusy('Reading YouTube…');
    try {
      const { data, warn } = await readLink(link.trim(), setBusy);
      const got: { c: Course | null; v: string[] } = { c: null, v: [] };
      update((s) => {
        const r = importLectures(s, data, 30);
        got.c = r.course;
        got.v = r.videos.map((v) => v.id);
      });
      if (warn) setErr(warn);
      if (got.c) onAdded([got.c], []);
      else if (got.v.length) onAdded([], got.v);
    } catch (e2) {
      setErr(String((e2 as Error).message));
    } finally {
      setBusy('');
    }
  };
  return (
    <form className="card" onSubmit={go}>
      <div className="row">
        <input type="url" value={link} placeholder="https://www.youtube.com/playlist?list=…" aria-label="YouTube link" onChange={(e) => setLink(e.target.value)} />
        <button className="primary" disabled={!link.trim() || !!busy}>{busy ? 'Reading…' : 'Add'}</button>
      </div>
      {busy && <p className="muted small">{busy}</p>}
      {err && <p className="error small">{err}</p>}
    </form>
  );
}
