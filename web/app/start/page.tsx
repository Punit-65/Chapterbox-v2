'use client';
// 🚀 The first day: what you're preparing for, your subjects' lectures added with one tap (popular free playlists,
// already split into chapters), study with friends (join the group whose invite you opened, or make yours and send
// its link on WhatsApp), and your first chapter playing in under a minute. Every step can be skipped; once finished
// or skipped it's marked in your data (settings.start) and Home doesn't send you here again.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { FriendsStep } from '@/components/Invite';
import { ReminderOffer } from '@/components/Reminder';
import { ExamButtons, StarterPicker } from '@/components/Starters';
import { useStore } from '@/components/StoreProvider';
import { courseOf, courseVideos, findVideo, fmtDur, today, type Course, type Video } from '@/lib/model';
import { examOf, type Exam } from '@/lib/starters';
import { cloudOn } from '@/lib/supabase';
import { readLink } from '@/lib/ytclient';
import { importLectures } from '@/lib/youtube';

type Step = 'exam' | 'pick' | 'own' | 'friends' | 'go';

export default function Start() {
  const { store, update } = useStore();
  const router = useRouter();
  const [exam, setExam] = useState<Exam | null>(() => examOf(store.settings?.exam));
  const [step, setStep] = useState<Step>('exam');
  useEffect(() => {
    const e = examOf(new URLSearchParams(location.search).get('exam')); // Home's "JEE lectures" button
    if (!e) return;
    setExam(e);
    setStep('pick');
    update((s) => void (s.settings.exam = e.id));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [added, setAdded] = useState<Course[]>([]);
  const [loose, setLoose] = useState<string[]>([]); // a single lecture added by its link (not a playlist)
  const steps: Step[] = ['exam', exam || step !== 'own' ? 'pick' : 'own', ...(cloudOn() ? (['friends'] as Step[]) : []), 'go'];
  const at = Math.max(0, steps.indexOf(step === 'own' ? 'pick' : step));

  const finish = (go?: string) => {
    update((s) => void (s.settings.start = { at: today(s), exam: s.settings.exam || 'other' }));
    router.push(go || '/');
  };
  // you may come back here from Home's "No courses yet": what you added before is there to start
  const courses = added.length ? added : store.courses.filter((c) => courseVideos(store, c).length);
  const lists = [
    ...courses.map((c) => ({ id: c.id, title: c.title, vids: courseVideos(store, c) })),
    ...(loose.length ? [{ id: 'loose', title: 'Your lecture', vids: loose.map((id) => findVideo(store, id)).filter((v): v is Video => !!v && !courseOf(store, v)) }] : []),
  ].filter((l) => l.vids.length);

  return (
    <main className="start">
      <header className="row">
        <div className="logo grow">🎬 ChapterBox</div>
        <div className="sdots" aria-label={`Step ${at + 1} of ${steps.length}`}>{steps.map((s, i) => <i key={s} className={i === at ? 'on' : i < at ? 'done' : ''} />)}</div>
        <button className="link small" onClick={() => finish()}>Skip for now</button>
      </header>

      {step === 'exam' && (
        <>
          <h1>What are you preparing for?</h1>
          <p className="lead">We’ll add free full-syllabus lectures for it, already split into chapters you can tick off.</p>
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
          <h1>Your {exam.name} lectures</h1>
          <p className="lead">The most-watched free one-shot series on YouTube, one per subject. Tap to pick another teacher, or none.</p>
          <StarterPicker exam={exam} button="Add" onAdded={(r) => {
            if (!r.courses.length) return;
            setAdded(r.courses);
            setStep(cloudOn() ? 'friends' : 'go');
          }} />
          <div className="row snav">
            <button className="link" onClick={() => setStep('exam')}>← Back</button>
            {lists.length > 0 && <button className="link" onClick={() => setStep(cloudOn() ? 'friends' : 'go')}>Next →</button>}
          </div>
        </>
      )}

      {step === 'own' && (
        <>
          <h1>Add your own lectures</h1>
          <p className="lead">Paste a YouTube playlist or a long lecture: it’s split into chapters you can tick off.</p>
          <OwnLink onAdded={(c, v) => { setAdded(c); setLoose(v); setStep(cloudOn() ? 'friends' : 'go'); }} />
          <p className="muted small">Studying from books or notes? <Link href="/study?tab=material" onClick={() => update((s) => void (s.settings.start = { at: today(s), exam: 'other' }))}>Add your own material</Link> instead.</p>
          <div className="row snav">
            <button className="link" onClick={() => setStep('exam')}>← Back</button>
            {lists.length > 0 && <button className="link" onClick={() => setStep(cloudOn() ? 'friends' : 'go')}>Next →</button>}
          </div>
        </>
      )}

      {step === 'friends' && (
        <>
          <h1>Study with friends?</h1>
          <p className="lead">A group shows everyone’s study time live, like YPT. It’s easier to keep going when your friends can see your streak.</p>
          <FriendsStep onDone={() => setStep('go')} />
          <div className="row snav">
            <button className="link" onClick={() => setStep(exam ? 'pick' : 'own')}>← Back</button>
            <button className="link" onClick={() => setStep('go')}>Not now →</button>
          </div>
        </>
      )}

      {step === 'go' && <FirstChapter lists={lists} onGo={finish} />}
    </main>
  );
}

/** The last step: the first lectures of what you just added; tap one and it plays (your study time counts while it does). */
type List = { id: string; title: string; vids: Video[] };
function FirstChapter({ lists, onGo }: { lists: List[]; onGo: (to?: string) => void }) {
  const [ci, setCi] = useState(0);
  const c = lists[ci];
  const vids = c?.vids || [];
  useEffect(() => {
    if (ci >= lists.length) setCi(0);
  }, [ci, lists.length]);
  if (!c)
    return (
      <>
        <h1>You’re all set</h1>
        <p className="lead">Add a course any time from Courses, or time your own study from Study.</p>
        <button className="primary" onClick={() => onGo('/')}>Go to Home</button>
      </>
    );
  const watch = (vid: string) => `/watch?v=${encodeURIComponent(vid)}&p=0`;
  return (
    <>
      <h1>Start your first chapter</h1>
      <p className="lead">Pick a topic and press play. Your study time counts while the video plays, and each chapter ticks itself off when it ends.</p>
      {lists.length > 1 && (
        <div className="tabs">
          {lists.map((x, i) => <button key={x.id} className={i === ci ? 'on' : ''} onClick={() => setCi(i)}>{x.title.split(' · ')[0]}</button>)}
        </div>
      )}
      <div className="card">
        <div className="bh"><span>{c.title}</span><span className="hint">{vids.length} lectures</span></div>
        {vids.slice(0, 40).map((v, i) => (
          <button key={v.id} className={`li golec${i === 0 ? ' first' : ''}`} onClick={() => onGo(watch(v.id))}>
            <img src={`https://i.ytimg.com/vi/${v.ytId}/mqdefault.jpg`} alt="" loading="lazy" />
            <span className="grow">
              <span className="t">{v.title}</span>
              <span className="s">{v.chapters.length ? `${v.chapters.length} chapters` : 'one part'}{v.duration ? ` · ${fmtDur(v.duration)}` : ''}</span>
            </span>
            <span className="play" aria-hidden="true">▶</span>
          </button>
        ))}
      </div>
      <div className="row snav">
        <button className="primary" onClick={() => onGo(watch(vids[0]?.id || ''))} disabled={!vids.length}>▶ Start: {vids[0]?.title.slice(0, 60) || 'first lecture'}</button>
        <button className="link" onClick={() => onGo('/')}>Go to Home instead</button>
      </div>
      <ReminderOffer where="start" />
    </>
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
