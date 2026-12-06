// 🏠 What Home's board lists: your subjects (the ones in today's plan first, in the order you'll do them, each with what ▶
// would start and its time today) and today's tasks (the coach's sessions on the clock, your own to-dos, and reviews that
// are due when the plan has no time for them). Ported from chapterbox/ui/home.py (subject_rows, subject_sub, task_rows).
import { dueCards } from './cards';
import { sessionName, sessionState, sessionWhat, subjectTitle, unitLabel } from './coach/advice';
import { sessionDone, type PUnit, type Session, type Today } from './coach/planner';
import { colorOf } from './coach/session';
import { fmtDay, todosFor } from './home';
import {
  dueReviews, findOwner, fmtClock, isSelf, nextUp, ownerKey, owners, partLen, progress, reachOf, studied, subjectSecs, type Owner, type Store,
} from './model';
import { pySum } from './py';
import type { Run } from './selfstudy';

export const OTHER = '__other'; // time with no subject ("Other study")
export const SHOWN = 7; // subjects listed before "Show all"

export const finished = (s: Store, o: Owner) => {
  const p = progress(s, o);
  return !!p.total && p.done >= p.total;
};

export type SubjectRow = { key: string; title: string; color: string; secs: number; sub: string };

/** Your subjects like YPT's list: the ones in today's plan first (in the order you'll do them), then the rest; each with
 *  its time today and what ▶ would start. Finished ones only show if you studied them today. "Other study" comes last. */
export function subjectRows(s: Store, k: string, t: Today | null, now: number, run: Run | null): SubjectRow[] {
  const per = subjectSecs(s, k);
  const plan = t ? t.sessions : [];
  const first = new Map<string, number>();
  for (const x of plan) if (x.s && !first.has(x.s)) first.set(x.s, x.a);
  const rows: { at: [number, number]; row: SubjectRow }[] = [];
  owners(s).forEach((o, i) => {
    const key = ownerKey(o);
    const on = !!run && run.s === key;
    if (finished(s, o) && (per[key] ?? 0) < 1 && !on) return;
    rows.push({
      at: first.has(key) ? [0, first.get(key)!] : [1, i],
      row: { key, title: (isSelf(o) ? '📖 ' : '') + o.title, color: colorOf(s, key), secs: per[key] ?? 0, sub: subjectSub(s, o, key, plan, t, now) },
    });
  });
  rows.sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1]);
  const out = rows.map((r) => r.row);
  const other = Math.max(0, studied(s.stats?.[k]) - pySum(Object.values(per)));
  out.push({ key: OTHER, title: '✏️ Other study', color: '#8a8a8a', secs: other, sub: 'Anything without a subject: just time it' });
  return out;
}

/** The line under a subject: its next session today (and when), else what comes next in it. */
export function subjectSub(s: Store, o: Owner, key: string, plan: Session[], t: Today | null, now: number): string {
  const mine = plan.filter((x) => x.s === key);
  const left = mine.filter((x) => !sessionDone(s, x, t));
  if (left.length) {
    const x = left[0];
    const when = x.a <= now && now < x.b ? 'Now' : x.b <= now ? `Missed ${fmtClock(x.a)}` : fmtClock(x.a);
    return `${when} · ${sessionWhat(s, x)}`;
  }
  if (mine.length) return "✓ Today's part done";
  const nxt = nextUp(s, o);
  if (!nxt) return '✓ All done';
  const { v, p } = nxt;
  const u = { vid: v.id, key: p.key, from: Math.trunc(reachOf(v, p)), to: Math.trunc(partLen(v, p)), cut: false } as PUnit;
  return 'Up next · ' + unitLabel(s, u);
}

export type TaskRow = {
  id: string; kind: 'plan' | 'todo' | 'link'; state: string; title: string; color: string; sub: string; hl?: boolean; on?: boolean; page?: string;
};

/** Today's tasks: the coach's sessions on the clock, then your own to-dos (older undone ones carry over), and reviews or
 *  flashcards that are due if the plan has no time for them. */
export function taskRows(s: Store, k: string, t: Today | null, now: number, run: Run | null): TaskRow[] {
  const rows: TaskRow[] = [];
  if (t) {
    let hl = false;
    for (const x of t.sessions) {
      const state = sessionDone(s, x, t) ? 'done' : sessionState(s, x, t, now);
      const cur: boolean = !hl && (state === 'now' || state === 'next'); // the one to do now
      hl = hl || cur;
      rows.push({
        id: x.id, kind: 'plan', state, hl: cur, on: !!run && run.id === x.id, title: sessionName(s, x), color: colorOf(s, x.s),
        sub: `${fmtClock(x.a)} – ${fmtClock(x.b)} · ${sessionWhat(s, x)}`,
      });
    }
    for (const x of t.early || [])
      rows.push({ id: x.id, kind: 'plan', state: 'done', title: sessionName(s, x), color: colorOf(s, x.s), sub: 'Done ahead of plan · ' + sessionWhat(s, x) });
  }
  for (const x of todosFor(s, k)) {
    const bits = [x.s && findOwner(s, x.s) ? subjectTitle(s, x.s) : '', x.day === k ? '' : 'from ' + fmtDay(x.day)];
    rows.push({ id: x.id, kind: 'todo', state: x.done ? 'done' : 'todo', title: x.text, color: x.s ? colorOf(s, x.s) : '', sub: bits.filter(Boolean).join(' · ') });
  }
  const dr = dueReviews(s, k).length, dc = dueCards(s, k).length;
  if ((dr || dc) && !reviewPlanned(s, t))
    rows.push({
      id: 'due', kind: 'link', page: 'self', state: 'todo', title: '🔁 Reviews & flashcards', color: '',
      sub: [dr ? `${dr} review${dr !== 1 ? 's' : ''} due` : '', dc ? `${dc} card${dc !== 1 ? 's' : ''} due` : ''].filter(Boolean).join(' · '),
    });
  return rows;
}

/** Is there a review session still to do in today's plan? (Then reviews that are due wait for it.) */
export const reviewPlanned = (s: Store, t: Today | null) => !!t && t.sessions.some((x) => x.rev && !sessionDone(s, x, t));
