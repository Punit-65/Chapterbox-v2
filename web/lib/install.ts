// 📲 Installing ChapterBox as an app (an icon on the home screen, opens full screen). Chrome, Edge and Samsung Internet
// offer it with an event that comes once, early in a visit, so it's caught here as soon as the site loads (this file
// is imported by StoreProvider) and kept for the Install buttons. On iPhone and iPad it's Share → Add to Home Screen.
import { isIOS, standalone } from './push';

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
let deferred: PromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // our own button instead of the browser's bar
    deferred = e as PromptEvent;
    tell();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installed = true;
    tell();
  });
}

/** installed: opened as the app (or just installed). prompt: the browser can install it with one tap. ios: Share → Add
 *  to Home Screen. menu: the browser's own menu may have it (or it can't). */
export type InstallState = 'installed' | 'prompt' | 'ios' | 'menu';
export function installState(): InstallState {
  if (installed || standalone()) return 'installed';
  if (deferred) return 'prompt';
  if (isIOS()) return 'ios';
  return 'menu';
}
export function onInstallChange(f: () => void): () => void {
  listeners.add(f);
  return () => void listeners.delete(f);
}
/** Shows the browser's install question. true: installed. */
export async function install(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  deferred = null;
  await e.prompt();
  const { outcome } = await e.userChoice.catch(() => ({ outcome: 'dismissed' as const }));
  if (outcome === 'accepted') installed = true;
  tell();
  return outcome === 'accepted';
}
