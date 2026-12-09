'use client';
// 👥 An invite link: /join?code=ABCD1234. Signed out, the landing page says whose group it is (components/Landing.tsx)
// and Google brings you back here; signed in, one tap joins the group (making your Friends profile first if you have
// none). Someone brand new goes on to pick their courses (/start); everyone else to the group's board.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { FriendsLocked } from '@/components/Guest';
import { FriendsStep } from '@/components/Invite';
import Page from '@/components/Page';
import { useStore } from '@/components/StoreProvider';
import { cleanCode, previewGroup, rememberInvite } from '@/lib/invite';
import { supabase } from '@/lib/supabase';

export default function Join() {
  const { store, user } = useStore();
  const router = useRouter();
  const [state, setState] = useState<'loading' | 'ok' | 'bad' | 'none'>('loading');
  useEffect(() => {
    const code = cleanCode(new URLSearchParams(location.search).get('code'));
    if (!code) return setState('none');
    rememberInvite(code);
    void previewGroup(supabase(), code).then((p) => setState(p ? 'ok' : 'bad'));
  }, []);
  const fresh = !store.settings?.start && !store.courses.length && !store.videos.length;
  return (
    <Page>
      <h1>Join a study group</h1>
      {state === 'loading' && <p className="muted">Reading the invite…</p>}
      {state === 'ok' && user?.guest && <FriendsLocked title="Joining a study group needs a Google account." />}
      {state === 'ok' && !user?.guest && <FriendsStep onDone={(joined) => router.replace(joined && !fresh ? '/friends' : '/start')} />}
      {(state === 'bad' || state === 'none') && (
        <div className="card">
          <p style={{ marginTop: 0 }}>
            {state === 'bad' ? 'That invite link doesn’t work any more: the group may have been deleted, or the link was cut short.' : 'This link has no invite code in it.'}
          </p>
          <p className="muted small">Ask your friend to send it again, or make your own group and invite them.</p>
          <Link className="btn primary" href="/friends">Go to Friends</Link>
        </div>
      )}
    </Page>
  );
}
