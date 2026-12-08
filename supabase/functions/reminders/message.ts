// 🔔 What a daily reminder says, from what the site last saved about your day (supabase/reminders.sql: your study time
// today, goal and streak, the same numbers as your Friends card) and the friend who studied most today. No reminder
// when you've reached today's goal or a timer is running.

/** One reminder that is due, as reminders_due() gives it. Times are seconds; day and local_day are 'YYYY-MM-DD'. */
export type Due = {
  user_id: string;
  local_day: string; // today, on the clock of your time zone
  day: string | null; // the day the numbers below are for
  today: number | null; // seconds studied on that day (finished sessions)
  goal: number | null; // that day's goal in seconds (0: a day off)
  streak: number | null; // days in a row, that day included if it counts
  since: string | null; // a timer running since then
  friend?: { name: string; today: number } | null;
};
export type Note = { title: string; body: string; url: string; tag: string };

export function dur(sec: number): string {
  const s = Math.max(0, Math.round(sec)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}
const prevDay = (k: string) => new Date(Date.parse(k + 'T00:00:00Z') - 86400_000).toISOString().slice(0, 10);
const first = (name: string) => name.trim().split(/\s+/)[0] || 'A friend';

export function reminderFor(d: Due, nowMs = Date.now()): Note | null {
  const since = d.since ? Date.parse(d.since) : NaN;
  if (Number.isFinite(since) && nowMs - since < 12 * 3600_000) return null; // studying right now
  const isToday = d.day === d.local_day;
  const done = isToday ? Math.max(0, d.today || 0) : 0;
  const goal = isToday ? Math.max(0, d.goal || 0) : 0;
  if (isToday && d.goal === 0) return null; // a day off
  if (goal && done >= goal) return null; // goal reached
  // the streak you'd keep by studying today: the numbers are from today, or from yesterday when yesterday counted
  const alive = isToday || (d.day === prevDay(d.local_day) && (d.today || 0) >= 60);
  const streak = alive ? Math.max(0, d.streak || 0) : 0;
  const friend = d.friend && d.friend.today >= 1800 ? `${first(d.friend.name)} studied ${dur(d.friend.today)} today. ` : '';
  const base = { url: '/?from=reminder', tag: 'daily-reminder' };
  if (done >= 60) {
    return {
      ...base,
      title: 'Almost there 💪',
      body: `${friend}You’ve studied ${dur(done)} today. ${goal ? `${dur(goal - done)} more reaches your ${dur(goal)} goal.` : 'Keep going!'}`,
    };
  }
  if (streak >= 2)
    return { ...base, title: `🔥 Keep your ${streak}-day streak`, body: `${friend}Study for just 5 minutes today to keep it going.` };
  return { ...base, title: 'Time to study 📚', body: `${friend}Start with just 5 minutes: your next chapter is ready.` };
}
