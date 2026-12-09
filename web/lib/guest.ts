// 👤 Guests: "Continue as guest" is a Supabase anonymous sign-in (supabase/guests.sql). A guest has a real account id,
// so their data is saved like anyone's; they just can't use 👥 Friends. "Save my progress with Google" links Google to
// that same account (nothing moves). If that Google account already has ChapterBox, the guest's data is carried over:
// kept in this browser, signed in to the Google account, then added to it (adds only, like importing a backup).
import type { SupabaseClient } from '@supabase/supabase-js';
import { mergeBackup } from './backup';
import type { Store } from './model';

const CARRY = 'chapterbox:carry';
const AFTER = 'chapterbox:after';

/** Come back to this page after Google (not /welcome or the sign-in pages). */
function rememberPage() {
  try {
    const p = location.pathname;
    sessionStorage.setItem(AFTER, p.startsWith('/welcome') || p.startsWith('/auth/') ? '/' : p + location.search);
  } catch {
    /* private mode: Home is fine */
  }
}

export function friendlyGuestError(msg: string): string {
  if (/anonymous sign-ins are disabled/i.test(msg)) return 'Guest mode isn’t switched on for this site yet. Use Google for now.';
  if (/manual linking is disabled/i.test(msg)) return 'Saving a guest’s progress to Google isn’t switched on for this site yet.';
  if (/rate limit|too many/i.test(msg)) return 'Too many guests from this network right now. Try again in a while, or use Google.';
  return msg;
}

export async function startGuest(sb: SupabaseClient): Promise<string> {
  const { error } = await sb.auth.signInAnonymously();
  return error ? friendlyGuestError(error.message) : '';
}

/** Add Google to the guest's own account: same id, same data, and Friends unlocks. */
export async function linkGoogle(sb: SupabaseClient): Promise<string> {
  rememberPage();
  const { error } = await sb.auth.linkIdentity({ provider: 'google', options: { redirectTo: `${location.origin}/auth/callback?link=1` } });
  return error ? friendlyGuestError(error.message) : '';
}

/** The Google account already has ChapterBox: keep the guest's data here, then sign in to that account. */
export async function carryToGoogle(sb: SupabaseClient, from: string, data: Store | null): Promise<string> {
  if (data) {
    try {
      localStorage.setItem(CARRY, JSON.stringify({ from, at: Date.now(), data }));
    } catch {
      return 'This browser has no room to keep your guest progress: download a backup in Courses first, then import it after signing in.';
    }
  }
  rememberPage();
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}/auth/callback` } });
  return error ? error.message : '';
}

/** Guest data waiting to be added to the account `uid` (not to the guest it came from), or null. */
export function pendingCarry(uid: string): { from: string; data: Store } | null {
  try {
    const c = JSON.parse(localStorage.getItem(CARRY) || 'null');
    if (!c || !c.data || c.from === uid) return null;
    if (Date.now() - (+c.at || 0) > 86400_000) {
      localStorage.removeItem(CARRY); // a day old: they didn't finish signing in, don't surprise them later
      return null;
    }
    return c;
  } catch {
    return null;
  }
}
export function forgetCarry() {
  try {
    localStorage.removeItem(CARRY);
  } catch {
    /* nothing kept */
  }
}

/** Add a guest's data to an account's: only adds (like importing a backup), and the account's own settings stay. */
export function mergeGuest(store: Store, guest: Store): { added: number; updated: number } {
  const g: any = { ...guest };
  const mine: any = store;
  if (g.settings && typeof g.settings === 'object')
    g.settings = Object.fromEntries(Object.entries(g.settings).filter(([k]) => !(k in (mine.settings || {}))));
  for (const k of ['transcripts', 'docData', 'docs']) if (k in mine) delete g[k];
  return mergeBackup(store, g);
}
