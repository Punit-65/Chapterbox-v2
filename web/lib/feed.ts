// 👥 What your friends did today, for Home: "Riya is studying now", "Kabir studied 2h 10m today", "Sneha hasn't
// studied yet: her 12-day streak is on the line". Made from the same profiles as the Friends board (only people in
// your groups can be seen, supabase/setup.sql).
import { fmtDur } from './model';
import { live, type Profile } from './social';

export type FeedItem = { id: string; name: string; text: string; studying: boolean; today: number; streak: number; idle: boolean };

/** Everyone but you, people studying right now first, then by today's time. */
export function feed(people: Profile[], me: string, nowMs: number): FeedItem[] {
  const out: FeedItem[] = [];
  for (const p of people) {
    if (!p || p.id === me) continue;
    const lv = live(p, nowMs);
    const goal = +(p.goal || 0) || 0;
    const t = Math.max(0, Math.floor(lv.today));
    let text: string;
    if (lv.studying) text = `is studying now · ${fmtDur(t)} today`;
    else if (t >= 60) text = `studied ${fmtDur(t)} today${goal && t >= goal ? ' · goal reached ✓' : ''}`;
    else if (lv.streak > 1) text = `hasn’t studied yet today · 🔥 ${lv.streak}-day streak on the line`;
    else text = 'hasn’t studied yet today';
    out.push({ id: p.id, name: p.name || 'Someone', text, studying: lv.studying, today: t, streak: lv.streak, idle: !lv.studying && t < 60 });
  }
  return out.sort((a, b) => Number(b.studying) - Number(a.studying) || b.today - a.today || a.name.localeCompare(b.name));
}

/** One line for the top of the card: "2 friends studying now", "3 of your friends studied today". */
export function headline(items: FeedItem[]): string {
  const on = items.filter((x) => x.studying).length;
  if (on) return `${on} ${on === 1 ? 'friend is' : 'friends are'} studying right now`;
  const did = items.filter((x) => !x.idle).length;
  if (did) return `${did} of ${items.length} ${items.length === 1 ? 'friend' : 'friends'} studied today`;
  return items.length ? 'Nobody has studied yet today: be the first' : '';
}
