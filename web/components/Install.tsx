'use client';
// 📲 Install ChapterBox as an app: the Settings card (one tap where the browser offers it, the steps on iPhone and
// elsewhere) and a one-line offer on Home for phones.
import { useEffect, useState } from 'react';
import { useStore } from './StoreProvider';
import { install, installState, onInstallChange, type InstallState } from '@/lib/install';
import { pushState } from '@/lib/push';
import { remindOf } from '@/lib/remind';
import { today } from '@/lib/model';
import { cloudOn } from '@/lib/supabase';

export function useInstall(): InstallState | null {
  const [s, setS] = useState<InstallState | null>(null);
  useEffect(() => {
    const f = () => setS(installState());
    f();
    return onInstallChange(f);
  }, []);
  return s;
}

const IOS_STEPS = (
  <>In Safari, tap <b>Share</b> <span aria-hidden="true">(the square with an arrow ⬆)</span>, then <b>Add to Home Screen</b>.</>
);

/** Settings → Install the app. */
export function InstallCard() {
  const s = useInstall();
  const { toast } = useStore();
  if (!s) return null;
  return (
    <div className="card" id="install">
      <div className="bh">Install the app</div>
      {s === 'installed' ? (
        <p style={{ margin: 0 }}>✓ ChapterBox is installed on this device. Open it from your home screen or app list.</p>
      ) : (
        <>
          <p style={{ marginTop: 0 }}>
            An icon on your home screen that opens ChapterBox full screen, like an app. Nothing to download from a store, and it
            stays up to date by itself.{cloudOn() ? ' On iPhone and iPad it’s also what daily reminders need.' : ''}
          </p>
          {s === 'prompt' && (
            <button className="primary" onClick={() => void install().then((ok) => ok && toast('📲 Installed'))}>Install ChapterBox</button>
          )}
          {s === 'ios' && <p className="small" style={{ margin: 0 }}>{IOS_STEPS}</p>}
          {s === 'menu' && (
            <p className="small muted" style={{ margin: 0 }}>
              In Chrome or Edge: the install icon at the right end of the address bar, or the menu (⋮) → <b>Install ChapterBox</b> (on phones: <b>Add to Home screen</b>).
              Some browsers, like Firefox on computers, can’t install sites.
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** Home, on phones: "Put ChapterBox on your home screen" until it's installed or you close this. */
export function InstallOffer() {
  const { store, update, toast } = useStore();
  const s = useInstall();
  const [phone, setPhone] = useState(false);
  useEffect(() => setPhone(matchMedia('(hover: none)').matches), []);
  if (!phone || (s !== 'prompt' && s !== 'ios') || store.settings?.installAsk) return null;
  if (cloudOn() && pushState() === 'ready' && !remindOf(store) && !store.settings?.remindAsk) return null; // the reminder offer first
  return (
    <div className="card remindbar">
      <span className="grow offer">
        <b>📲 Put ChapterBox on your home screen</b>
        <span className="muted">
          {s === 'ios' ? <>It opens like an app{cloudOn() ? ', and can remind you to study' : ''}. {IOS_STEPS}</> : 'It opens like an app, full screen.'}
        </span>
      </span>
      {s === 'prompt' && <button className="primary" onClick={() => void install().then((ok) => ok && toast('📲 Installed'))}>Install</button>}
      <button className="x" title="Not now" aria-label="Not now" onClick={() => update((x) => void (x.settings.installAsk = today(x)))}>✕</button>
    </div>
  );
}
