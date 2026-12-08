// 🔔 This browser and push notifications: can it get them, turn them on (asks your permission, then gives the site's
// Supabase project an address to send to), turn them off. The service worker (public/sw.js) shows them.
import type { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_URL } from './supabase';

export type PushState = 'ready' | 'ios-install' | 'denied' | 'unsupported';

export const isIOS = () =>
  typeof navigator !== 'undefined' && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
/** Opened from the home screen (or as an installed app on a computer). */
export const standalone = () =>
  typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);

/** ready: can be turned on here. ios-install: an iPhone/iPad gets them only once ChapterBox is on the Home Screen.
 *  denied: notifications are blocked for this site. unsupported: this browser can't. */
export function pushState(): PushState {
  if (typeof window === 'undefined') return 'unsupported';
  const can = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (!can) return isIOS() && !standalone() ? 'ios-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return 'ready';
}

/** The service worker, registered once per page load (it's what shows notifications and opens the site offline). */
let reg: Promise<ServiceWorkerRegistration> | null = null;
export function registerWorker(): Promise<ServiceWorkerRegistration> | null {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  reg ??= navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(() => navigator.serviceWorker.ready);
  reg.catch(() => (reg = null));
  return reg;
}

function unb64u(s: string): Uint8Array<ArrayBuffer> {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);

export class PushError extends Error {}

/** The site's public push key (made by the reminders function the first time it runs). */
async function siteKey(sb: SupabaseClient): Promise<string | null> {
  const get = async () => ((await sb.rpc('push_key')).data as string | null) || null;
  let key = await get().catch(() => null);
  if (!key && SUPABASE_URL) {
    await fetch(`${SUPABASE_URL}/functions/v1/reminders`).catch(() => null); // wakes it up: it makes the key pair
    key = await get().catch(() => null);
  }
  return key;
}

/** Subscribe this browser and give its address to the site. ask: show the permission question (needs a tap). */
export async function subscribe(sb: SupabaseClient, ask = true): Promise<void> {
  if (pushState() === 'ios-install') throw new PushError('On iPhone and iPad, add ChapterBox to your Home Screen first (Share → Add to Home Screen), then open it from there and turn this on.');
  if (pushState() !== 'ready') throw new PushError('This browser can’t show notifications from websites. Use the calendar reminder below instead.');
  const perm = ask ? await Notification.requestPermission() : Notification.permission; // first, while the tap still counts
  if (perm !== 'granted')
    throw new PushError(perm === 'denied' ? 'Notifications are blocked for this site. Allow them in your browser’s site settings (the icon left of the address), or use the calendar reminder below.' : 'Allow notifications when your browser asks, or use the calendar reminder below.');
  const r = await registerWorker();
  if (!r) throw new PushError('This browser can’t show notifications from websites.');
  const key = await siteKey(sb);
  if (!key) throw new PushError('Reminders aren’t switched on for this site yet. Use the calendar reminder below for now.');
  const appKey = unb64u(key);
  let sub = await r.pushManager.getSubscription();
  if (sub && !same(sub.options.applicationServerKey, appKey)) {
    await sub.unsubscribe().catch(() => {});
    sub = null;
  }
  sub ??= await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appKey });
  const j = sub.toJSON();
  const { error } = await sb.rpc('save_push_sub', { p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth });
  if (error) throw new PushError(error.message);
}

/** This browser stops getting reminders. */
export async function unsubscribe(sb: SupabaseClient | null): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const r = await navigator.serviceWorker.getRegistration();
  const sub = await r?.pushManager?.getSubscription();
  if (!sub) return;
  await sb?.rpc('drop_push_sub', { p_endpoint: sub.endpoint });
  await sub.unsubscribe().catch(() => {});
}

/** Is this browser subscribed right now? */
export async function subscribed(): Promise<boolean> {
  if (pushState() !== 'ready' || Notification.permission !== 'granted') return false;
  const r = await navigator.serviceWorker.getRegistration().catch(() => undefined);
  return !!(await r?.pushManager?.getSubscription().catch(() => null));
}

/** Shows a notification right away (to see what reminders look like). */
export async function showNow(title: string, body: string): Promise<void> {
  const r = await registerWorker();
  await r?.showNotification(title, { body, icon: '/icon-192.png', badge: '/badge-72.png', tag: 'chapterbox-test', data: { url: '/' } });
}
