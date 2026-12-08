// 🔔 Daily reminders: what a reminder says (supabase/functions/reminders/message.ts), the setting and the numbers the
// site saves with it (lib/remind.ts), the calendar fallback, and 🔥 the best streak on Home.
import { describe, expect, it } from 'vitest';
import { reminderFor, type Due } from '../../supabase/functions/reminders/message';
import { bestStreak } from '@/lib/home';
import { emptyStore, type Store } from '@/lib/model';
import { atMin, atText, googleCalendarUrl, icsFile, reminderArgs, remindOf, sameArgs, suggestAt } from '@/lib/remind';

const due = (x: Partial<Due>): Due => ({ user_id: 'u', local_day: '2026-12-08', day: '2026-12-08', today: 0, goal: 7200, streak: 0, since: null, friend: null, ...x });
const NOW = Date.parse('2026-12-08T14:00:00Z');

describe('what a reminder says', () => {
  it('nothing studied yet today: time to study', () => {
    expect(reminderFor(due({}), NOW)).toEqual({ title: 'Time to study 📚', body: 'Start with just 5 minutes: your next chapter is ready.', url: '/?from=reminder', tag: 'daily-reminder' });
  });
  it('a streak on the line (from yesterday, when yesterday counted)', () => {
    expect(reminderFor(due({ day: '2026-12-07', today: 3600, streak: 5 }), NOW)?.title).toBe('🔥 Keep your 5-day streak');
    expect(reminderFor(due({ day: '2026-12-08', today: 0, streak: 5 }), NOW)?.title).toBe('🔥 Keep your 5-day streak');
    // yesterday didn't count, or the numbers are older: that streak is gone
    expect(reminderFor(due({ day: '2026-12-07', today: 10, streak: 5 }), NOW)?.title).toBe('Time to study 📚');
    expect(reminderFor(due({ day: '2026-12-01', today: 9000, streak: 30 }), NOW)?.title).toBe('Time to study 📚');
  });
  it('some study today: how much is left of the goal', () => {
    expect(reminderFor(due({ today: 2400, streak: 6 }), NOW)).toMatchObject({ title: 'Almost there 💪', body: 'You’ve studied 40m today. 1h 20m more reaches your 2h goal.' });
  });
  it('quiet when the goal is reached, on a day off, or while a timer runs', () => {
    expect(reminderFor(due({ today: 7200 }), NOW)).toBeNull();
    expect(reminderFor(due({ goal: 0 }), NOW)).toBeNull();
    expect(reminderFor(due({ since: '2026-12-08T13:30:00Z' }), NOW)).toBeNull();
    // a timer "running" since yesterday morning was left on by mistake: remind anyway
    expect(reminderFor(due({ since: '2026-12-07T08:00:00Z' }), NOW)).not.toBeNull();
  });
  it('the friend who studied most today, from 30 minutes on', () => {
    expect(reminderFor(due({ friend: { name: 'Riya Sharma', today: 7800 } }), NOW)?.body).toBe('Riya studied 2h 10m today. Start with just 5 minutes: your next chapter is ready.');
    expect(reminderFor(due({ friend: { name: 'Kabir', today: 600 } }), NOW)?.body).toBe('Start with just 5 minutes: your next chapter is ready.');
  });
});

const store = (over: Partial<Store> = {}): Store => ({ ...emptyStore(), ...over });

describe('the reminder setting', () => {
  it('reads times', () => {
    expect(atMin('19:30')).toBe(1170);
    expect(atMin('7:05')).toBe(425);
    expect(atMin('24:00')).toBeNull();
    expect(atMin('ten')).toBeNull();
    expect(atText('19:30')).toBe('7:30 PM');
    expect(remindOf(store())).toBeNull();
    expect(remindOf(store({ settings: { remind: { on: true, at: '06:30' } } }))).toEqual({ on: true, at: '06:30' });
    expect(remindOf(store({ settings: { remind: { on: true, at: 'x' } } }))).toBeNull();
  });
  it('suggests when your study day starts in the evening, else 7 PM', () => {
    expect(suggestAt(store())).toBe('19:00');
    expect(suggestAt(store({ settings: { cal: { from: 17 * 60 + 30 } } }))).toBe('17:30');
    expect(suggestAt(store({ settings: { cal: { from: 360 } } }))).toBe('19:00');
  });
  it('saves your numbers with it: the same as your Friends card', () => {
    const s = store({ py: { tz: 'Asia/Kolkata' }, settings: { goal: 120 }, stats: {} });
    const now = new Date();
    const k = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
    s.stats[k] = { s: 1500 };
    const a = reminderArgs(s, { on: true, at: '20:15' });
    expect(a).toMatchObject({ p_enabled: true, p_at: 1215, p_tz: 'Asia/Kolkata', p_day: k, p_goal: 7200, p_since: null });
    expect(typeof a.p_today).toBe('number');
    expect(sameArgs(null, a)).toBe(false);
    expect(sameArgs({ ...a }, a)).toBe(true);
    expect(sameArgs({ ...a, p_at: 1200 }, a)).toBe(false);
  });
});

describe('a reminder in your calendar', () => {
  const now = new Date('2026-12-08T20:00:00Z'); // 9 Dec, 1:30 AM in India
  it('Google Calendar: a daily event at that time, in your time zone', () => {
    const u = new URL(googleCalendarUrl('19:00', 'Asia/Kolkata', 'https://chapterbox-v2.pages.dev', now));
    expect(u.origin + u.pathname).toBe('https://calendar.google.com/calendar/render');
    expect(u.searchParams.get('action')).toBe('TEMPLATE');
    expect(u.searchParams.get('dates')).toBe('20261209T190000/20261209T193000');
    expect(u.searchParams.get('ctz')).toBe('Asia/Kolkata');
    expect(u.searchParams.get('recur')).toBe('RRULE:FREQ=DAILY');
    expect(u.searchParams.get('details')).toContain('https://chapterbox-v2.pages.dev/');
  });
  it('.ics: the same, with an alert', () => {
    const f = icsFile('06:45', 'Asia/Kolkata', 'https://chapterbox-v2.pages.dev', now);
    expect(f).toContain('DTSTART;TZID=Asia/Kolkata:20261209T064500\r\n');
    expect(f).toContain('RRULE:FREQ=DAILY\r\n');
    expect(f).toContain('BEGIN:VALARM\r\nACTION:DISPLAY');
    expect(f).toContain('DESCRIPTION:Your daily study time. Open ChapterBox and press ▶ on your next chapter: https://chapterbox-v2.pages.dev/');
    expect(f.startsWith('BEGIN:VCALENDAR\r\n') && f.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
});

describe('🔥 best streak', () => {
  it('the longest run of days with a minute of study; days off do not break it', () => {
    const s = store({
      stats: {
        '2026-11-01': { s: 600 }, '2026-11-02': { s: 600 }, '2026-11-03': { s: 30 }, // 2 (the 3rd: under a minute)
        '2026-11-10': { s: 100 }, '2026-11-11': { s: 100 }, '2026-11-13': { s: 100 }, '2026-11-14': { s: 100 }, // 12th off: 4
      },
      settings: { offDays: { '2026-11-12': true } },
    });
    expect(bestStreak(s)).toBe(4);
    expect(bestStreak(store())).toBe(0);
  });
});
