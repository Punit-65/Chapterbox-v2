// Where new users come from. A marketing link like chapterbox-v2.pages.dev/?ref=ig-reel-1 (or ?utm_source=…) is
// remembered in this browser, and when that browser signs up, the tag is saved on the new account (in Supabase's user
// metadata, so no new table). Only the first tag counts, and only for accounts made in the last day, so old users who
// click a link later aren't counted as new ones.
import type { Session, SupabaseClient } from '@supabase/supabase-js';

const KEY = 'chapterbox:ref';
const DAY = 24 * 3600 * 1000;

/** Keep only short, plain tags: letters, digits, - _ . (a link can't put anything odd into the account). */
export function cleanRef(v: string | null | undefined): string {
  return (v || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40);
}

/** The tag in a page address: ?ref= first, else utm_source (+ utm_campaign). */
export function refFromSearch(search: string): string {
  const q = new URLSearchParams(search);
  const ref = cleanRef(q.get('ref'));
  if (ref) return ref;
  const src = cleanRef(q.get('utm_source'));
  const camp = cleanRef(q.get('utm_campaign'));
  return src ? cleanRef(camp ? `${src}-${camp}` : src) : '';
}

/** Remember the tag in this page's address, unless an earlier one is already remembered (first touch wins). */
export function captureRef(): void {
  try {
    const ref = refFromSearch(location.search);
    if (ref && !localStorage.getItem(KEY)) localStorage.setItem(KEY, JSON.stringify({ ref, at: new Date().toISOString() }));
  } catch {
    /* private mode: not counted */
  }
}

/** Should this signed-in account get the tag? Only a new account (made in the last day) that has none yet. */
export function shouldTag(meta: Record<string, unknown> | undefined, createdAt: string | undefined, now = Date.now()): boolean {
  if (meta?.ref) return false;
  const made = createdAt ? Date.parse(createdAt) : NaN;
  return Number.isFinite(made) && now - made < DAY;
}

/** After sign-in: put the remembered tag on a brand-new account, once. */
export async function attachRef(sb: SupabaseClient, session: Session): Promise<void> {
  let saved: { ref?: string; at?: string } | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {
    return;
  }
  const ref = cleanRef(saved?.ref);
  if (!ref) return;
  if (shouldTag(session.user.user_metadata, session.user.created_at)) {
    const { error } = await sb.auth.updateUser({ data: { ref, ref_at: saved?.at || null } });
    if (error) return; // try again next time
  }
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* fine */
  }
}
