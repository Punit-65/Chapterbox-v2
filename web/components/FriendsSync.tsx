'use client';
// Keeps your numbers on the 👥 Friends board current while you use the site (only once you've made your profile there).
import { useEffect } from 'react';
import { useStore } from './StoreProvider';
import { today } from '@/lib/model';
import { Friends, Sharer } from '@/lib/social';
import { supabase } from '@/lib/supabase';

let current: { uid: string; sharer: Sharer } | null = null;
/** The one Sharer for whoever is signed in (null without Supabase). */
export function sharerFor(uid: string): Sharer | null {
  const sb = supabase();
  if (!sb) return null;
  if (current?.uid !== uid) {
    current?.sharer.stop();
    current = { uid, sharer: new Sharer(new Friends(sb, uid)) };
  }
  return current.sharer;
}

export default function FriendsSync() {
  const { store, rev, user } = useStore();
  useEffect(() => {
    const sh = user && sharerFor(user.id);
    if (sh) void sh.share(store, today(store));
  }, [rev, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      current?.sharer.stop(); // signed out: nothing more goes up
      current = null;
    },
    [],
  );
  return null;
}
