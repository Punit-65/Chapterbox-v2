'use client';
// 🚀 Popular free courses to add with one tap: pick JEE or NEET, keep the suggested series for each subject (or pick
// another teacher's, or none), and add them all at once; or pick Programming (or ECE), tap the languages (subjects) you
// want and pick a course for each (in Hindi, Hinglish or English). Used on the first-day page (/start) and in Courses.
import { useState } from 'react';
import { useStore } from './StoreProvider';
import type { Course } from '@/lib/model';
import { addStarter, EXAMS, examOf, facts, hasOption, linkOf, readStarter, type Exam, type StarterOption, type StarterSubject } from '@/lib/starters';
import { supabase } from '@/lib/supabase';
import { readLink } from '@/lib/ytclient';

export type Added = { courses: Course[]; failed: string[] };

/** Adds the playlists of these options (each from its kept copy, else read from YouTube) and says how it went. */
export function useAddStarters() {
  const { update } = useStore();
  return async (opts: StarterOption[], examId: string | null, say: (m: string) => void): Promise<Added> => {
    const courses: Course[] = [], failed: string[] = [];
    for (const o of opts)
      for (const l of o.lists) {
        say(`Adding ${l.name}…`);
        let data = await readStarter(supabase(), l.id);
        if (!data) data = await readLink(linkOf(l), say, fetch, false).then((x) => x.data, () => null);
        if (!data?.v?.length) {
          failed.push(l.name);
          continue;
        }
        const got: { c: Course | null } = { c: null };
        update((s) => void (got.c = addStarter(s, l, data!, examId).course));
        if (got.c) courses.push(got.c);
      }
    return { courses, failed };
  };
}

/** JEE, NEET, Programming or ECE, as big buttons (plus whatever `extra` adds, e.g. "Something else"). */
export function ExamButtons({ onPick, extra }: { onPick: (e: Exam) => void; extra?: React.ReactNode }) {
  return (
    <div className="exams">
      {EXAMS.map((e) => (
        <button key={e.id} className="exam" onClick={() => onPick(e)}>
          <b>{e.name}</b>
          <span>{e.about}: {e.topics ?? e.subjects.map((s) => s.subject).join(', ')}</span>
        </button>
      ))}
      {extra}
    </div>
  );
}

/** Each subject of an exam with its series to choose from, and one button that adds them all. For programming and
 *  ECE (`pick: 'some'`) nothing is picked at first: tap the languages or subjects you want (each then shows its
 *  courses, the first one picked), so it stays short. */
export function StarterPicker({ exam, onAdded, button = 'Add' }: { exam: Exam; onAdded: (a: Added) => void; button?: string }) {
  const { store, toast } = useStore();
  const add = useAddStarters();
  const some = exam.pick === 'some';
  const first = (s: StarterSubject) => (s.options.find((o) => hasOption(store, o)) ?? s.options[0]).id;
  const [pick, setPick] = useState<Record<string, string>>(() =>
    Object.fromEntries(exam.subjects.map((s) => [s.subject, !some || s.options.some((o) => hasOption(store, o)) ? first(s) : ''])),
  );
  const [busy, setBusy] = useState('');
  const chosen = exam.subjects.map((s) => s.options.find((o) => o.id === pick[s.subject])).filter((o): o is StarterOption => !!o);
  const todo = chosen.filter((o) => !hasOption(store, o));
  const shown = some ? exam.subjects.filter((s) => pick[s.subject]) : exam.subjects;
  /** "Add Biology", "Add Communication" (whose course is two playlists), "Add 3 subjects". */
  const what = (opts: StarterOption[]) =>
    opts.length === 1 ? exam.subjects.find((s) => s.options.includes(opts[0]))?.subject ?? opts[0].lists[0].name.split(' · ')[0] : `${opts.length} ${exam.unit}s`;
  const go = async () => {
    setBusy('Adding…');
    try {
      const r = await add(todo, exam.id, setBusy);
      if (r.failed.length) toast(`Couldn’t add ${r.failed.join(', ')} right now. Try again in a minute.`);
      onAdded(r);
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="starters">
      {some && (
        <div className="langs" role="group" aria-label={`Pick ${exam.unit}s`}>
          {exam.subjects.map((s) => {
            const on = !!pick[s.subject];
            return (
              <button key={s.subject} className={`lang${on ? ' on' : ''}`} aria-pressed={on} disabled={!!busy}
                onClick={() => setPick((p) => ({ ...p, [s.subject]: on ? '' : first(s) }))}>
                {s.subject}
              </button>
            );
          })}
        </div>
      )}
      {shown.map((s) => (
        <div key={s.subject} className="ssub">
          <div className="bh">{s.subject}</div>
          {s.options.map((o) => {
            const on = pick[s.subject] === o.id, have = hasOption(store, o);
            return (
              <button key={o.id} className={`sopt${on ? ' on' : ''}`} aria-pressed={on} disabled={!!busy}
                onClick={() => setPick((p) => ({ ...p, [s.subject]: on && !some ? '' : o.id }))}>
                <i className="radio" aria-hidden="true" />
                <span className="grow">
                  <span className="t">{o.series}</span>
                  <span className="s">
                    {[o.channel, ...facts(o).split(' · ')].map((x, i) => <span key={i}>{i ? ' · ' : ''}<span className="nw">{x}</span></span>)}
                  </span>
                </span>
                {have && <span className="okc small">✓ Added</span>}
              </button>
            );
          })}
        </div>
      ))}
      <div className="row sgo">
        <button className="primary" disabled={!todo.length || !!busy} onClick={go}>
          {busy || (todo.length ? `${button} ${what(todo)}` : chosen.length ? 'All added ✓' : `Pick a ${exam.unit}`)}
        </button>
        <span className="muted small">
          Free lectures on YouTube, split into chapters for you{exam.id === 'code' ? ', each with a 🧩 practice task: a chapter is done once you solve it' : ''}.
          Remove or add more any time in Courses.
        </span>
      </div>
    </div>
  );
}

/** Courses' card: what you picked before (or the JEE/NEET/Programming/ECE buttons), then the picker. */
export function StarterCard({ open }: { open: boolean }) {
  const { store, update, toast } = useStore();
  const [exam, setExam] = useState<Exam | null>(() => examOf(store.settings?.exam));
  return (
    <details className="card" open={open}>
      <summary>Popular free courses for JEE, NEET, programming and ECE</summary>
      {!exam ? (
        <ExamButtons onPick={(e) => {
          setExam(e);
          update((s) => void (s.settings.exam = e.id));
        }} />
      ) : (
        <>
          <div className="tabs">
            {EXAMS.map((e) => <button key={e.id} className={e.id === exam.id ? 'on' : ''} onClick={() => setExam(e)}>{e.name}</button>)}
          </div>
          <StarterPicker key={exam.id} exam={exam} onAdded={(r) => r.courses.length && toast(`✓ Added ${r.courses.map((c) => c.title.split(' · ')[0]).join(', ')}`)} />
        </>
      )}
    </details>
  );
}
