// 🔔 Daily reminders: the time you pick (settings.remind), sent as a push notification by the site's Supabase project
// (supabase/reminders.sql + supabase/functions/reminders) even when the site is closed. What the reminder says comes
// from the numbers saved with it (the same as your Friends card: study time today, goal, streak). Where a browser
// can't get push notifications, a repeating event in your calendar does the job: a Google Calendar link or an .ics file.
import { fmtClock, localNow, today, tzOf, type Store } from './model';
import { dailyGoal, myCard } from './social';

export type Remind = { on: boolean; at: string }; // at: "HH:MM" on your clock
export const DEFAULT_AT = '19:00';

/** Your reminder setting (null: never set). */
export function remindOf(s: Store): Remind | null {
  const r = s.settings?.remind;
  return r && typeof r.at === 'string' && atMin(r.at) !== null ? { on: !!r.on, at: r.at } : null;
}
/** "19:30" → 1170 minutes after midnight (null if it isn't a time). */
export function atMin(at: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(at.trim());
  if (!m) return null;
  const h = +m[1], mm = +m[2];
  return h < 24 && mm < 60 ? h * 60 + mm : null;
}
export const atText = (at: string) => fmtClock(atMin(at) ?? 0); // 7:30 PM
/** A good first suggestion: when your study day starts in the coach's calendar (if it's an evening-ish time), else 7 PM. */
export function suggestAt(s: Store): string {
  const from = s.settings?.cal?.from;
  if (typeof from === 'number' && from >= 15 * 60 && from <= 22 * 60) return `${String(Math.floor(from / 60)).padStart(2, '0')}:${String(from % 60).padStart(2, '0')}`;
  return DEFAULT_AT;
}

/** What set_reminder() gets: the setting, and today's numbers so the reminder can say the right thing. */
export function reminderArgs(s: Store, r: Remind) {
  const k = today(s);
  const c = myCard(s, k, dailyGoal(s, k));
  return { p_enabled: r.on, p_at: atMin(r.at) ?? 1140, p_tz: tzOf(s), p_day: c.day, p_today: c.today, p_goal: c.goal, p_streak: c.streak, p_since: c.since };
}
/** Same numbers as last time? (then there's nothing to send) */
export const sameArgs = (a: ReturnType<typeof reminderArgs> | null, b: ReturnType<typeof reminderArgs>) =>
  !!a && (Object.keys(b) as (keyof typeof b)[]).every((k) => a[k] === b[k]);

// ---------------- the calendar way ----------------
const pad = (n: number) => String(n).padStart(2, '0');
/** Today's date on your clock, as YYYYMMDD. */
function startDate(tz: string, now: Date): string {
  const n = localNow(tz, now);
  return `${n.y}${pad(n.m)}${pad(n.d)}`;
}
const stamp = (min: number) => `${pad(Math.floor(min / 60))}${pad(min % 60)}00`;
const TITLE = 'Study on ChapterBox 📚';
const details = (origin: string) => `Your daily study time. Open ChapterBox and press ▶ on your next chapter: ${origin}/`;

/** A Google Calendar link that adds a daily 30-minute event at that time (in your time zone). */
export function googleCalendarUrl(at: string, tz: string, origin: string, now = new Date()): string {
  const d = startDate(tz, now), a = atMin(at) ?? 1140, b = Math.min(a + 30, 1439);
  const q = new URLSearchParams({ action: 'TEMPLATE', text: TITLE, details: details(origin), dates: `${d}T${stamp(a)}/${d}T${stamp(b)}`, ctz: tz, recur: 'RRULE:FREQ=DAILY' });
  return `https://calendar.google.com/calendar/render?${q}`;
}

const esc = (t: string) => t.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
/** The same event as an .ics file (Apple Calendar, Outlook, any calendar app), with an alert at the time. */
export function icsFile(at: string, tz: string, origin: string, now = new Date()): string {
  const d = startDate(tz, now), a = atMin(at) ?? 1140;
  const utc = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ChapterBox//Daily study reminder//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT', `UID:chapterbox-daily-${d}-${stamp(a)}@chapterbox`, `DTSTAMP:${utc}`, `DTSTART;TZID=${tz}:${d}T${stamp(a)}`, 'DURATION:PT30M',
    'RRULE:FREQ=DAILY', `SUMMARY:${esc(TITLE)}`, `DESCRIPTION:${esc(details(origin))}`, `URL:${origin}/`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Time to study', 'TRIGGER:PT0M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}
