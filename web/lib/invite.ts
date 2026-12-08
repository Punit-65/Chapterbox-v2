// 👥 Invite links: chapterbox…/join?code=ABCD1234 opens the site, says whose group it is, and joins it after sign-in.
// Sent as a WhatsApp message (or anything the phone's share sheet offers). The ?ref= tag on the link tells which new
// accounts came from an invite (lib/ref.ts).
import type { SupabaseClient } from '@supabase/supabase-js';

const KEY = 'chapterbox:invite';
const WEEK = 7 * 864e5;

/** Invite codes are 8 letters and numbers (supabase/setup.sql makes them); anything else in a link is ignored. */
export function cleanCode(v: string | null | undefined): string {
  const c = String(v || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length >= 6 && c.length <= 20 ? c : '';
}

export function inviteLink(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, '')}/join?code=${encodeURIComponent(cleanCode(code))}&ref=wa-invite`;
}

export function inviteText(group: string, link: string, from?: string): string {
  const who = from ? `${from} here! ` : '';
  return `${who}Let's study together on ChapterBox 📚 Join my study group “${group}”: we see each other's study time live and keep our streaks going. Free, no ads: ${link}`;
}

/** WhatsApp with the message typed in (the app on a phone, WhatsApp Web on a computer): you pick who gets it. */
export const whatsappUrl = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

/** A nudge for a friend who hasn't studied today. */
export function nudgeText(name: string, mine: string, origin: string): string {
  return `Hey ${name}, study with me on ChapterBox today? ${mine ? `I've done ${mine} so far 💪 ` : ''}${origin.replace(/\/+$/, '')}/`;
}

/** The invite you opened (kept for a week), so it's still there after signing in and picking your courses. */
export function rememberInvite(code: string, now = Date.now()) {
  const c = cleanCode(code);
  if (!c) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ code: c, at: now }));
  } catch {
    /* private mode: the link still works when opened again */
  }
}
export function pendingInvite(now = Date.now()): string {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (x && now - +x.at < WEEK) return cleanCode(x.code);
  } catch {
    /* none */
  }
  return '';
}
export function forgetInvite() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* fine */
  }
}

export type Preview = { name: string; about: string; owner: string; members: number };
/** What a code's group is called, whose it is and how many are in it (anyone with the code can see this much). null:
 *  no group with that code, or it couldn't be read. */
export async function previewGroup(sb: SupabaseClient | null, code: string): Promise<Preview | null> {
  const c = cleanCode(code);
  if (!sb || !c) return null;
  try {
    const { data, error } = await sb.rpc('group_preview', { p_code: c });
    if (error || !data || typeof data !== 'object') return null;
    const d = data as Record<string, unknown>;
    return { name: String(d.name || 'A study group'), about: String(d.about || ''), owner: String(d.owner || ''), members: Math.max(0, +(d.members as number) || 0) };
  } catch {
    return null;
  }
}

/** Share with the phone's own share sheet when there is one (WhatsApp, Telegram, …). false: there isn't, or it was
 *  closed without sharing. */
export async function shareSheet(title: string, text: string): Promise<boolean> {
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { share?: (d: ShareData) => Promise<void> }) : null;
  if (!nav?.share) return false;
  try {
    await nav.share({ title, text });
    return true;
  } catch {
    return false;
  }
}
export const canShareSheet = () => typeof navigator !== 'undefined' && typeof (navigator as Navigator & { share?: unknown }).share === 'function';
