// 🗓 The weekly review (on Home every Sunday, and on the 🧭 Coach page any day): what you studied this week, what
// slipped, and what's coming next week. The week runs Monday to Sunday, like the timetable. Ported from
// chapterbox/weekly.py: everything here is read from your data, nothing is changed.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { dueCards } from './cards';
import { subjectTitle } from './coach/advice';
import type { PlanDay, Status } from './coach/planner';
import { cfgOf, coachOn, subOf, targetMin } from './coach/schedule';
import { addDays, dow, dueReviews, findOwner, owners, streak, studied, subjectSecs, type Store } from './model';
import { pyBool, pySum } from './py';

/** A subject 15 minutes or more behind its plan for the week has slipped. */
export const SLIP_MIN = 15 * 60;

/** The 7 days (Monday first) of the week that holds day k. */
export function weekOf(k: string): string[] {
  const start = addDays(k, -((dow(k) + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

const studiedIn = (s: Store, days: string[]) => pySum(days.map((d) => studied(s.stats?.[d])));
const byMost = <T extends Record<string, any>>(xs: T[], f: string) => xs.sort((a, b) => b[f] - a[f]); // stable, like Python's sorted

export type WeekDay = { k: string; secs: number; chapters: number; off: boolean; target: number };
export type Review = {
  from: string; to: string; days: WeekDay[]; total: number; last_total: number; chapters: number; days_studied: number;
  best: WeekDay | null; streak: number; subjects: { key: string; title: string; secs: number }[];
  behind: { key: string; title: string; planned: number; done: number; short: number }[]; missed: string[];
  late: { key: string; title: string; due: string; finish: string | null; tight: boolean }[]; reviews_due: number; cards_due: number;
  next: {
    from: string; to: string; subjects: { title: string; secs: number }[]; total: number; sessions: number;
    dates: { k: string; title: string }[]; reviews: number; cards: number;
  };
};

/** The review of the week holding 'today' (days after today aren't counted yet). upcoming: the coach's planned days
 *  (daysFrom), today first, for "coming next week"; status: the coach's subjects (status), for deadlines in danger. */
export function review(s: Store, today: string, upcoming: PlanDay[] | null = null, status: (Status & { title?: string })[] | null = null): Review {
  const week = weekOf(today);
  const days = week.filter((d) => d <= today);
  const last = week.map((d) => addDays(d, -7)).slice(0, days.length); // the same days of last week, to compare
  const stats: Record<string, any> = s.stats || {};
  const off: Record<string, any> = s.settings?.offDays || {};
  const on = coachOn(s);
  const cfg = on ? cfgOf(s) : null;
  const perDay: WeekDay[] = days.map((d) => ({
    k: d, secs: studied(stats[d]), chapters: Math.trunc(stats[d]?.c || 0), off: pyBool(off[d]),
    target: on ? targetMin(s, cfg!, d) * 60 : Math.trunc(s.settings?.goal || 60) * 60,
  }));
  const total = pySum(perDay.map((x) => x.secs));
  const subj = new Map<string, number>();
  for (const d of days) for (const [key, secs] of Object.entries(subjectSecs(s, d))) subj.set(key, (subj.get(key) ?? 0) + secs);
  const subjects = byMost([...subj].map(([key, secs]) => ({ key, title: subjectTitle(s, key), secs })), 'secs');
  // what slipped: subjects that got less than the coach planned for them, days with a target and no study
  const plans: Record<string, any> = s.py?.plans || {};
  const planned = new Map<string, number>();
  for (const d of days) {
    if (d === today) continue; // today isn't over yet
    for (const x of plans[d]?.sessions || []) if (x?.s && !x.rev) planned.set(x.s, (planned.get(x.s) ?? 0) + (x.len || 0));
  }
  const behind: Review['behind'] = [];
  for (const [key, want] of planned) {
    const got = pySum(days.filter((d) => d !== today).map((d) => subjectSecs(s, d)[key] ?? 0));
    if (want - got >= SLIP_MIN && findOwner(s, key)) behind.push({ key, title: subjectTitle(s, key), planned: want, done: got, short: want - got });
  }
  byMost(behind, 'short');
  const missed = perDay.filter((x) => x.k !== today && !x.off && x.target && x.secs < 60).map((x) => x.k);
  const late = (status || []).filter((x) => x.late || x.tight).map((x) => ({
    key: x.key, title: x.title ?? subjectTitle(s, x.key), due: x.due, finish: x.finish, tight: x.tight,
  }));
  // coming next week
  const nxt = weekOf(addDays(week[0], 7));
  const planNext = new Map<string, number>();
  let sessionsNext = 0;
  for (const d of upcoming || [])
    if (nxt.includes(d.k))
      for (const x of d.sessions) {
        const name = x.rev ? '🔁 Review & flashcards' : x.s ? subjectTitle(s, x.s) : '📖 Self study';
        planNext.set(name, (planNext.get(name) ?? 0) + x.len);
        sessionsNext++;
      }
  const dates: { k: string; title: string }[] = [];
  for (const x of s.py?.ddays || []) if (x && typeof x === 'object' && !Array.isArray(x) && nxt.includes(x.d)) dates.push({ k: x.d, title: x.t || 'D-day' });
  if (on)
    for (const o of owners(s)) {
      const due = subOf(s, cfg!, o).due;
      if (nxt.includes(due)) dates.push({ k: due, title: `Deadline: ${o.title}` });
    }
  const end = nxt[6];
  let revNext = 0;
  for (const v of s.videos)
    for (const [key, r] of Object.entries<any>(v.rev || {})) if (pyBool(r) && v.done?.[key] && today < (r.due || '') && (r.due || '') <= end) revNext++;
  const cardsNext = (s.cards || []).filter((x: any) => x && typeof x === 'object' && !Array.isArray(x) && today < (x.due || '') && (x.due || '') <= end).length;
  let best: WeekDay | null = null;
  for (const x of perDay) if (!best || x.secs > best.secs) best = x;
  return {
    from: days[0], to: week[6], days: perDay, total, last_total: studiedIn(s, last), chapters: perDay.reduce((a, x) => a + x.chapters, 0),
    days_studied: perDay.filter((x) => x.secs >= 60).length, best: best && best.secs >= 60 ? best : null, streak: streak(s, today), subjects,
    behind, missed, late, reviews_due: dueReviews(s, today).length, cards_due: dueCards(s, today).length,
    next: {
      from: nxt[0], to: end, subjects: byMost([...planNext].map(([title, secs]) => ({ title, secs })), 'secs'), total: pySum(planNext.values()),
      sessions: sessionsNext, dates: dates.sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0)), reviews: revNext, cards: cardsNext,
    },
  };
}
