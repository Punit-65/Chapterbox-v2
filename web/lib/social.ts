// 👥 Friends, like YPT: groups you make or join with a code, and a board of everyone's study time, who is studying right
// now, goals and streaks. It uses the same Supabase tables as the Streamlit app (supabase/setup.sql), so friends on either
// app see each other. What goes up: your name, a short status line, today's study time, your daily goal, your streak,
// when a timer you are running started, your time zone, and one number per day (seconds studied). Never your courses,
// notes or anything else. Ported from chapterbox/social.py.
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays, dayKey, dow, localNow, streak, studied, type Store } from './model';
import { roundHalfEven } from './selfstudy';

export const STALE_RUN = 8 * 3600; // "studying now" for longer than this: they forgot to stop the timer, don't count it
export const BACKFILL = 35; // days of history sent the first time (enough for "this month")
export const SHARE_EVERY = 120; // seconds between updates of your numbers (starting or stopping a timer goes out at once)

export type Profile = {
  id: string; name: string; status?: string; tz?: string; day?: string | null; today?: number; goal?: number; streak?: number;
  since?: string | null; updated_at?: string;
};
export type Group = { id: string; name: string; about?: string; code: string; owner: string; goal?: number; created_at?: string };
export type DayRow = { user_id: string; day: string; secs: number };
/** What goes into your profile row. */
export type ShareCard = { tz: string; day: string; today: number; goal: number; streak: number; since: string | null };
export type Period = 'today' | 'week' | 'month';
export const PERIODS: Record<Period, string> = { today: 'Today', week: 'This week', month: 'This month' };

// ---------------- your numbers ----------------
const num = (v: any, lo: number, hi: number, d: number) => {
  if (v === null || v === undefined || v === '') return d;
  const x = Number(v);
  return Number.isFinite(x) ? Math.max(lo, Math.min(hi, roundHalfEven(x))) : d;
};
/** Today's goal in seconds: the 🧭 coach's target for the day when the coach is on (as the Streamlit app sets it up), or
 *  the goal you set yourself (1 hour if none). */
export function dailyGoal(s: Store, k: string): number {
  const coach = s.settings?.coach;
  if (coach?.on) {
    if (s.settings.offDays?.[k]) return 0;
    const ov = s.settings.dayEdit?.[k] || {};
    if (ov.max) return Math.trunc(+ov.max) * 60;
    const days = Array.isArray(coach.days) && coach.days.length === 7 ? coach.days.map((x: any) => num(x, 0, 960, 0)) : [120, 180, 180, 180, 180, 180, 240];
    return days[dow(k)] * 60;
  }
  return Math.trunc(+s.settings?.goal || 60) * 60;
}

const iso = (ts: number) => new Date(ts * 1000).toISOString();
/** A time from the database ("2026-12-06T08:00:00.123456+00:00") in seconds, or null. */
export function tsOf(x: any): number | null {
  if (!x) return null;
  const t = Date.parse(String(x).replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1').replace(/([+-]\d\d)$/, '$1:00'));
  return Number.isFinite(t) ? t / 1000 : null;
}

/** 'today' is finished study only; a running timer goes as 'since', and each app adds the time since then itself (so the
 *  board keeps ticking without sending every minute). */
export function myCard(s: Store, day: string, goal: number): ShareCard {
  const run = s.py?.run;
  return {
    tz: s.py?.tz || 'Asia/Kolkata', day, today: Math.trunc(Math.min(86400, roundHalfEven(studied(s.stats?.[day])))),
    goal: Math.trunc(Math.min(86400, roundHalfEven(goal || 0))), streak: streak(s, day), since: run?.start ? iso(run.start) : null,
  };
}

/** Seconds studied on the last n days (days with nothing left out, except today). */
export function myDays(s: Store, day: string, n: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const k = addDays(day, -i), v = studied(s.stats?.[k]);
    if (v || i === 0) out[k] = v;
  }
  return out;
}

// ---------------- a person as they stand right now ----------------
const zone = (z: any) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: String(z) });
    return String(z);
  } catch {
    return 'UTC';
  }
};
const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
function secsSinceMidnight(tz: string, nowMs: number) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(nowMs)).map((x) => [x.type, x.value]),
  );
  return +p.hour * 3600 + +p.minute * 60 + +p.second + (nowMs % 1000) / 1000;
}

/** Someone's profile right now: a row from an earlier day (their time zone) means nothing studied yet today, and a running
 *  timer adds the time since it started (from midnight, if it started yesterday). */
export function live(p: Profile, nowMs: number): { today: number; studying: boolean; streak: number; day: string } {
  const z = zone(p.tz);
  const n = localNow(z, new Date(nowMs));
  const theirDay = dayKey(n.y, n.m, n.d);
  const day = String(p.day || '');
  const out = { today: 0, studying: false, streak: Math.trunc(+(p.streak || 0)) || 0, day: theirDay };
  if (day === theirDay) out.today = +(p.today || 0) || 0;
  else if (!day || dayDiff(day, theirDay) > 1) out.streak = 0; // a whole day missed since (or their app hasn't been opened)
  const since = tsOf(p.since), ts = nowMs / 1000;
  if (since !== null && ts - since >= 0 && ts - since <= STALE_RUN) {
    const midnight = ts - secsSinceMidnight(z, nowMs);
    out.studying = true;
    out.today += ts - Math.max(since, midnight);
  }
  return out;
}

/** The first day of a period ending on 'day': this week from Monday (like YPT), this month from the 1st. */
export function periodStart(day: string, period: Period | string): string {
  if (period === 'week') return addDays(day, -((dow(day) + 6) % 7));
  if (period === 'month') return day.slice(0, 8) + '01';
  return day;
}

export type BoardRow = {
  id: string; name: string; status: string; me: boolean; total: number; today: number; studying: boolean; streak: number; goal: number;
  seen: number | null;
};
/** Everyone in a group, most studied first: each person's own today (live), plus their earlier days in the period
 *  (counted in their own calendar). */
export function ranking(people: Profile[], days: DayRow[], period: Period | string, nowMs: number, me: string | null = null): BoardRow[] {
  const per = new Map<string, Map<string, number>>();
  for (const d of days) {
    const u = String(d.user_id);
    if (!per.has(u)) per.set(u, new Map());
    per.get(u)!.set(String(d.day), +d.secs || 0);
  }
  const out: BoardRow[] = people.map((p) => {
    const lv = live(p, nowMs);
    const start = periodStart(lv.day, period);
    let earlier = 0;
    for (const [k, v] of per.get(String(p.id)) || []) if (start <= k && k < lv.day) earlier += v;
    return {
      id: p.id, name: p.name || 'Someone', status: p.status || '', me: p.id === me, total: lv.today + earlier, today: lv.today,
      studying: lv.studying, streak: lv.streak, goal: +(p.goal || 0) || 0, seen: tsOf(p.updated_at),
    };
  });
  const low = (x: string) => x.toLowerCase();
  return out.sort((a, b) => b.total - a.total || (low(a.name) < low(b.name) ? -1 : low(a.name) > low(b.name) ? 1 : 0));
}

export function ago(ts: number | null, now: number): string {
  if (!ts) return 'not seen yet';
  const s = Math.max(0, now - ts);
  if (s < 120) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

/** Study time like YPT shows it: 0:00:00. */
export function clock(sec: number): string {
  sec = Math.max(0, Math.trunc(sec || 0));
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${Math.floor(sec / 3600)}:${pad(Math.floor((sec % 3600) / 60))}:${pad(sec % 60)}`;
}

// ---------------- talking to Supabase ----------------
export class FriendsError extends Error {}
/** What went wrong, in words: Supabase's own message, or what to do about it. */
export function friendly(error: any, status: number | undefined, doing: string): string {
  const said = String(error?.message || error?.error_description || error?.msg || '').slice(0, 200);
  if (status === 429) return 'Too many tries just now. Wait a minute and try again';
  if (error?.code === '42P01' || error?.code === 'PGRST205' || error?.code === 'PGRST202' || /does not exist|schema cache/i.test(said))
    return "👥 Friends isn't set up in your Supabase project yet: run supabase/setup.sql there (web/README.md, step 1)";
  if (/failed to fetch|network|load failed/i.test(said)) return `${doing} failed: no connection. Try again in a moment`;
  return said || `${doing} failed${status ? ` (${status})` : ''}`;
}

/** Your groups and their boards, through your Google sign-in. What you can see and change is decided by the rules in
 *  supabase/setup.sql: you see only the people in your groups, and change only your own numbers. */
export class Friends {
  constructor(private sb: SupabaseClient, readonly uid: string) {}

  private async run<T>(q: PromiseLike<{ data: any; error: any; status?: number }>, doing: string): Promise<T> {
    const { data, error, status } = await q;
    if (error) throw new FriendsError(friendly(error, status, doing));
    return data as T;
  }
  profile() {
    return this.run<Profile | null>(this.sb.from('profiles').select('*').eq('id', this.uid).maybeSingle(), 'Reading your profile');
  }
  /** Makes or changes your row. It must have your name: the database checks a row's required fields before it looks for
   *  the one you already have. Only your own row can be written: the database checks that too. */
  saveProfile(fields: Partial<Profile> & { name: string }) {
    return this.run<null>(
      this.sb.from('profiles').upsert({ ...fields, id: this.uid, updated_at: new Date().toISOString() }, { onConflict: 'id' }),
      'Saving your profile',
    );
  }
  /** Your numbers, into the row you already have (nothing happens if you have none). */
  shareCard(card: ShareCard) {
    return this.run<null>(
      this.sb.from('profiles').update({ ...card, updated_at: new Date().toISOString() }).eq('id', this.uid),
      'Saving your profile',
    );
  }
  saveDays(days: Record<string, number>) {
    const rows = Object.entries(days).sort().map(([day, v]) => ({ user_id: this.uid, day, secs: Math.trunc(Math.min(86400, Math.max(0, roundHalfEven(v)))) }));
    if (!rows.length) return Promise.resolve(null);
    return this.run<null>(this.sb.from('daily').upsert(rows, { onConflict: 'user_id,day' }), 'Saving your study time');
  }
  async groups() {
    return (await this.run<Group[] | null>(this.sb.from('groups').select('*').order('created_at'), 'Reading your groups')) || [];
  }
  createGroup(name: string, about = '', goal = 0) {
    return this.run<Group>(this.sb.rpc('create_group', { p_name: name, p_about: about, p_goal: Math.trunc(goal) }), 'Making the group');
  }
  joinGroup(code: string) {
    return this.run<Group>(this.sb.rpc('join_group', { p_code: code.trim() }), 'Joining the group');
  }
  editGroup(gid: string, fields: Partial<Group>) {
    return this.run<null>(this.sb.from('groups').update(fields).eq('id', gid), 'Saving the group');
  }
  /** Leave (or, as its owner, take someone out of) a group. */
  leaveGroup(gid: string, uid?: string) {
    return this.run<null>(this.sb.from('members').delete().eq('group_id', gid).eq('user_id', uid || this.uid), 'Leaving the group');
  }
  deleteGroup(gid: string) {
    return this.run<null>(this.sb.from('groups').delete().eq('id', gid), 'Deleting the group');
  }
  /** Everyone in a group: their profiles, and their days from sinceDay on. */
  async board(gid: string, sinceDay: string): Promise<{ people: Profile[]; days: DayRow[] }> {
    const ms = (await this.run<{ user_id: string }[] | null>(this.sb.from('members').select('user_id,joined_at').eq('group_id', gid), 'Reading the group')) || [];
    const ids = ms.map((m) => m.user_id);
    if (!ids.length) return { people: [], days: [] };
    const [people, days] = await Promise.all([
      this.run<Profile[] | null>(this.sb.from('profiles').select('*').in('id', ids), 'Reading the group'),
      this.run<DayRow[] | null>(this.sb.from('daily').select('user_id,day,secs').in('user_id', ids).gte('day', sinceDay), 'Reading the group'),
    ]);
    return { people: people || [], days: days || [] };
  }
}

// ---------------- keeping your numbers current ----------------
/** Sends your numbers when something changed (at most every SHARE_EVERY seconds, at once when a timer starts or stops),
 *  but only once you have a profile, which you make on the 👥 Friends page. One per tab. */
export class Sharer {
  private exists: boolean | null = null;
  private checked = 0; // when we last looked for your profile (not there: look again after 5 minutes)
  private last: ShareCard | null = null;
  private at = 0;
  private backfilled = false;
  private busy: Promise<void> | null = null;
  private again = false;
  private later: ReturnType<typeof setTimeout> | null = null;
  error = '';
  constructor(readonly friends: Friends, private now = () => Date.now()) {}

  /** You just made your profile: start sharing. */
  started() {
    this.exists = true;
  }
  stop() {
    if (this.later) clearTimeout(this.later);
    this.later = null;
  }
  /** Check whether your numbers need to go up (force: send them even if they look the same). */
  async share(s: Store, day: string, force = false): Promise<boolean> {
    if (this.busy) {
      this.again = true;
      await this.busy;
      return false;
    }
    let sent = false;
    this.busy = (async () => {
      try {
        if (this.exists !== true) {
          if (this.checked && this.now() - this.checked < 300_000) return;
          this.checked = this.now();
          this.exists = !!(await this.friends.profile());
          if (!this.exists) return;
        }
        const c = myCard(s, day, dailyGoal(s, day));
        const same = !!this.last && (Object.keys(c) as (keyof ShareCard)[]).every((k) => this.last![k] === c[k]);
        if (!force && same) return;
        const wait = this.at + SHARE_EVERY * 1000 - this.now();
        if (!force && this.last?.since === c.since && wait > 0) {
          // too soon: send it when the wait is over (unless something else sends it first)
          this.later ??= setTimeout(() => {
            this.later = null;
            void this.share(s, day);
          }, wait);
          return;
        }
        await this.friends.shareCard(c);
        await this.friends.saveDays(myDays(s, day, this.backfilled ? 2 : BACKFILL));
        this.backfilled = true;
        this.last = c;
        this.at = this.now();
        this.error = '';
        sent = true;
      } catch (e) {
        this.error = String((e as Error)?.message || e); // no connection, the project paused...: try again with the next change
      }
    })();
    await this.busy;
    this.busy = null;
    if (this.again) {
      this.again = false;
      await this.share(s, day);
    }
    return sent;
  }
}
