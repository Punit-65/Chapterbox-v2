'use client';
// Holds your data for every page: loads it after sign-in, saves a moment after each change, and brings in what you did
// on another device when you come back to this tab.
import type { Session } from '@supabase/supabase-js';
import { usePathname } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { forgetTranscripts } from '@/lib/aiclient';
import { forgetFiles } from '@/lib/files';
import { forgetCarry, mergeGuest, pendingCarry } from '@/lib/guest';
import '@/lib/install'; // catches the browser's "install this app" offer as early as it comes
import { registerWorker, unsubscribe } from '@/lib/push';
import { leaving } from '@/lib/leave';
import { attachRef, captureRef } from '@/lib/ref';
import { type Store } from '@/lib/model';
import { cloudOn, supabase } from '@/lib/supabase';
import { BrowserPlace, CloudPlace, forgetCopy, type Place } from '@/lib/sync';
import FriendsSync from './FriendsSync';
import { ReminderSync } from './Reminder';
import SignIn from './SignIn';

type SaveState = 'saved' | 'waiting' | 'saving' | 'error';
type Ctx = {
  store: Store;
  rev: number;
  /** Change your data: fn changes the store in place. It's saved after `delay` ms (default 800). */
  update: (fn: (s: Store) => void, opts?: { delay?: number; toast?: string }) => void;
  toast: (msg: string) => void;
  place: string;
  /** guest: signed in with "Continue as guest" (no 👥 Friends until they add Google) */
  user: { id: string; email?: string; name?: string; guest: boolean } | null;
  saveState: SaveState;
  saveError: string;
  signOut: () => Promise<void>;
  flush: () => Promise<void>;
};
const StoreCtx = createContext<Ctx | null>(null);
export const useStore = () => {
  const c = useContext(StoreCtx);
  if (!c) throw new Error('useStore outside StoreProvider');
  return c;
};

export default function StoreProvider({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [session, setSession] = useState<Session | null | undefined>(cloudOn() ? undefined : null);
  const [store, setStore] = useState<Store | null>(null);
  const [rev, setRev] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [saveError, setSaveError] = useState('');
  const [toastMsg, setToastMsg] = useState('');
  const place = useRef<Place | null>(null);
  const storeRef = useRef<Store | null>(null);
  const dirty = useRef(false);
  const saving = useRef<Promise<void> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const due = useRef(0); // when the planned save happens
  const urgent = useRef(false); // a change worth warning about if the tab closes before it's saved (not just watch time)
  const urgentSaving = useRef(false);
  const failed = useRef(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const updateRef = useRef<Ctx['update']>(() => {});

  // ---- who is signed in ----
  useEffect(() => {
    captureRef(); // a ?ref= tag from a marketing link, saved on the account if this visit signs up
    void registerWorker()?.catch(() => {}); // public/sw.js: opens offline, shows 🔔 reminders, makes the site installable
    const sb = supabase();
    if (!sb) return;
    sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession((old) => (old?.user.id === s?.user.id && old?.access_token === s?.access_token ? old : s)));
    return () => data.subscription.unsubscribe();
  }, []);
  const uid = session?.user.id;
  useEffect(() => {
    const sb = supabase();
    if (sb && session) void attachRef(sb, session).catch(() => {});
  }, [uid]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- load the data ----
  useEffect(() => {
    if (session === undefined) return;
    const sb = supabase();
    let p: Place;
    if (sb && uid) p = new CloudPlace(sb, uid);
    else if (!cloudOn()) p = new BrowserPlace();
    else {
      place.current = null;
      storeRef.current = null;
      setStore(null);
      return;
    }
    place.current = p;
    setLoadError('');
    p.load().then(
      (s) => {
        storeRef.current = s;
        setStore(s);
        setRev((r) => r + 1);
        // signed in to Google from a guest whose Google account already had ChapterBox: add the guest's progress
        const carry = uid && !session?.user.is_anonymous ? pendingCarry(uid) : null;
        if (carry) {
          try {
            const r = mergeGuest(s, carry.data);
            forgetCopy(carry.from);
            updateRef.current((x) => void x, { delay: 0, toast: `👤 Your guest progress is added (${r.added} new lecture${r.added === 1 ? '' : 's'})` });
          } catch {
            /* not usable: leave the account as it is */
          }
          forgetCarry();
        }
      },
      (e) => setLoadError(String(e?.message || e)),
    );
  }, [uid, session === undefined]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- saving ----
  /** Save within `delay` ms. An earlier planned save is kept, so steady small changes (watch time) can't put it off forever. */
  const schedule = useCallback((delay: number) => {
    const at = Date.now() + delay;
    if (timer.current && due.current <= at) return;
    if (timer.current) clearTimeout(timer.current);
    due.current = at;
    timer.current = setTimeout(() => {
      timer.current = null;
      void saveRef.current();
    }, delay);
  }, []);
  const saveRef = useRef<() => Promise<void>>(async () => {});

  const doSave = useCallback(async () => {
    if (saving.current) {
      await saving.current;
      if (!dirty.current) return;
    }
    const p = place.current, s = storeRef.current;
    if (!p || !s || !dirty.current) return;
    dirty.current = false;
    urgentSaving.current = urgent.current;
    urgent.current = false;
    setSaveState('saving');
    saving.current = (async () => {
      try {
        await p.save(s);
        failed.current = false;
        setSaveError('');
        setSaveState(dirty.current ? 'waiting' : 'saved');
        setRev((r) => r + 1); // a save may have brought in another device's changes
      } catch (e) {
        dirty.current = true;
        urgent.current ||= urgentSaving.current;
        failed.current = true;
        setSaveError(String((e as Error)?.message || e));
        setSaveState('error');
      } finally {
        saving.current = null;
        urgentSaving.current = false;
      }
    })();
    await saving.current;
    if (dirty.current) schedule(failed.current ? 15000 : 1000); // changed while saving, or the save failed: again soon
  }, [schedule]);
  saveRef.current = doSave;

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    await doSave();
  }, [doSave]);

  /** A message at the bottom for 3.5 s (the same one again shows it for 3.5 s more, not just what was left). */
  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => {
      toastTimer.current = null;
      setToastMsg('');
    }, 3500);
  }, []);
  useEffect(() => () => void (toastTimer.current && clearTimeout(toastTimer.current)), []);

  const update = useCallback<Ctx['update']>(
    (fn, opts) => {
      const s = storeRef.current;
      if (!s) return;
      fn(s);
      dirty.current = true;
      const delay = opts?.delay ?? 800;
      if (delay < 5000) urgent.current = true;
      setSaveState('waiting');
      setRev((r) => r + 1);
      if (opts?.toast) toast(opts.toast);
      schedule(delay);
    },
    [schedule, toast],
  );
  updateRef.current = update;

  // ---- leaving and coming back ----
  useEffect(() => {
    // Leaving: first what the page still has to tell (the player: the seconds it played since it last said, lib/leave.ts),
    // then the save, so it has them.
    const away = () => {
      if (document.visibilityState === 'hidden') {
        leaving();
        void flush();
      } else void catchUp();
    };
    const catchUp = async () => {
      const p = place.current, s = storeRef.current;
      if (!p || !s || dirty.current || saving.current) return;
      try {
        if (await p.newer()) {
          await p.pull(s);
          setRev((r) => r + 1);
        }
      } catch {
        /* offline: try again later */
      }
    };
    const unload = (e: BeforeUnloadEvent) => {
      leaving();
      if (dirty.current) void flush();
      if (urgent.current || urgentSaving.current) e.preventDefault(); // "Leave site?": a tick or a note isn't saved yet
    };
    document.addEventListener('visibilitychange', away);
    window.addEventListener('beforeunload', unload);
    const every = setInterval(catchUp, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', away);
      window.removeEventListener('beforeunload', unload);
      clearInterval(every);
    };
  }, [flush]);

  const signOut = useCallback(async () => {
    await flush();
    const id = session?.user.id;
    await unsubscribe(supabase()).catch(() => {}); // this browser stops getting your 🔔 reminders
    await supabase()?.auth.signOut();
    if (id) forgetCopy(id); // signed out on purpose: leave none of your data in this browser
    forgetTranscripts();
    forgetFiles();
  }, [flush, session?.user.id]);

  if (path?.startsWith('/auth/') || path?.startsWith('/welcome')) return <>{children}</>;
  if (session === undefined) return <Splash text="Opening ChapterBox…" />;
  if (cloudOn() && !session) return <SignIn />;
  if (loadError)
    return (
      <Splash text="Your data couldn't be loaded.">
        <p className="muted">{loadError}</p>
        <button onClick={() => location.reload()}>Try again</button>
      </Splash>
    );
  if (!store) return <Splash text="Loading your courses…" />;

  const meta = session?.user.user_metadata || {};
  const value: Ctx = {
    store,
    rev,
    update,
    toast,
    place: place.current?.describe || '',
    user: session ? { id: session.user.id, email: session.user.email, name: meta.full_name || meta.name, guest: !!session.user.is_anonymous } : null,
    saveState,
    saveError,
    signOut,
    flush,
  };
  return (
    <StoreCtx.Provider value={value}>
      {children}
      {session && !session.user.is_anonymous && <FriendsSync />}
      {session && <ReminderSync />}
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </StoreCtx.Provider>
  );
}

function Splash({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <main className="splash">
      <div className="logo">🎬 ChapterBox</div>
      <p>{text}</p>
      {children}
    </main>
  );
}
