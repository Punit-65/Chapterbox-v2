// 🧭 The week as a table, and the coming sessions as a calendar file. Ported from chapterbox/coach/export.py.
import { DAYS, dow, fmt, fmtClock, type Store } from '../model';
import { pySum } from '../py';
import { sessionWhat, subjectTitle } from './advice';
import { sessionDone, type PlanDay, type Today } from './planner';

export type WeekRow = {
  Date: string; Day: string; Start: string; End: string; Subject: string; 'What to study': string; Video: string; 'Study time': string;
  _video_s: number; _study_s: number; _key: string | null;
};

export function weekRows(s: Store, days: PlanDay[], k?: string): WeekRow[] {
  const rows: WeekRow[] = [];
  for (const d of days)
    for (const x of d.sessions) {
      const vid = pySum(x.units.map((u) => u.vlen));
      rows.push({
        Date: d.k, Day: DAYS[dow(d.k)], Start: fmtClock(x.a), End: fmtClock(x.b),
        Subject: (x.prac ? 'Practice · ' : '') + (x.rev ? 'Review' : x.self ? 'Self study' : subjectTitle(s, x.s)),
        'What to study': sessionWhat(s, x, k), Video: vid ? fmt(vid) : '–', 'Study time': fmt(x.len),
        _video_s: vid, _study_s: x.len, _key: x.rev ? 'rev' : x.self ? 'self' : x.s,
      });
    }
  return rows;
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
/** A day's date plus minutes (past 1440 is the next day), as calendar files write a local time: 20261207T183000. */
function when(k: string, m: number): string {
  const [y, mo, d] = k.split('-').map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d, 0, m));
  return `${pad(t.getUTCFullYear(), 4)}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}T${pad(t.getUTCHours())}${pad(t.getUTCMinutes())}00`;
}
const esc = (x: unknown) => String(x).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

/** The coming sessions as a calendar file (.ics), with a reminder 10 minutes before each one. Returns [text, sessions]. */
export function ics(s: Store, days: PlanDay[], now: number, opts: { appUrl?: string; alarm?: boolean; nowMs?: number; k?: string } = {}): [string, number] {
  const alarm = opts.alarm ?? true;
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ChapterBox//Study coach (web)//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:ChapterBox study'];
  let n = 0;
  const u = new Date(opts.nowMs ?? Date.now());
  const utc = `${pad(u.getUTCFullYear(), 4)}${pad(u.getUTCMonth() + 1)}${pad(u.getUTCDate())}T${pad(u.getUTCHours())}${pad(u.getUTCMinutes())}${pad(u.getUTCSeconds())}Z`;
  const today: Today | null = s.py?.today || null;
  for (const day of days)
    day.sessions.forEach((x, i) => {
      if (day.today && (x.b <= now || sessionDone(s, x, today))) return;
      const title = x.rev ? '🔁 Review & flashcards' : x.self ? '📖 Self study' : (x.prac ? '✍️ Practice: ' : '📚 ') + subjectTitle(s, x.s);
      const desc = sessionWhat(s, x, opts.k) + (opts.appUrl ? `\n\nOpen ChapterBox: ${opts.appUrl}` : '');
      // the same event ids as the Python app, so importing again updates the events instead of adding them twice
      L.push('BEGIN:VEVENT', `UID:chapterbox-py-${day.k}-${i + 1}@chapterbox`, `DTSTAMP:${utc}`, `DTSTART:${when(day.k, x.a)}`, `DTEND:${when(day.k, x.b)}`,
        `SUMMARY:${esc(title)}`, `DESCRIPTION:${esc(desc)}`);
      if (alarm) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Study time', 'TRIGGER:-PT10M', 'END:VALARM');
      L.push('END:VEVENT');
      n += 1;
    });
  L.push('END:VCALENDAR');
  return [L.join('\r\n') + '\r\n', n];
}

const CSV_COLS = ['Date', 'Day', 'Start', 'End', 'Subject', 'What to study', 'Video', 'Study time'] as const;
/** The week as a CSV file (opens in Excel and Google Sheets), the same columns as the Python app's download. */
export function weekCsv(rows: WeekRow[]): string {
  const q = (x: unknown) => {
    const t = String(x ?? '');
    return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  };
  return [CSV_COLS.join(','), ...rows.map((r) => CSV_COLS.map((c) => q(r[c])).join(','))].join('\n') + '\n';
}
