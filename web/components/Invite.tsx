'use client';
// 👥 Inviting friends: a group's link as a WhatsApp message (or the phone's share sheet, or copied), and the friends
// step of the first day: join the group whose invite you opened, or make your own and send its link.
import { useEffect, useMemo, useState } from 'react';
import { sharerFor } from './FriendsSync';
import { useStore } from './StoreProvider';
import { forgetInvite, inviteLink, inviteText, pendingInvite, previewGroup, shareSheet, canShareSheet, whatsappUrl, type Preview } from '@/lib/invite';
import { today, type Store } from '@/lib/model';
import { dailyGoal, Friends, myCard, type Group, type Profile } from '@/lib/social';
import { supabase } from '@/lib/supabase';

const firstName = (n: string) => n.trim().split(/\s+/)[0] || n.trim();

/** Make your Friends profile if you have none yet (what friends see: your name, study time, goal and streak). */
export async function ensureProfile(fr: Friends, store: Store, name: string): Promise<Profile> {
  const have = await fr.profile();
  if (have) return have;
  const k = today(store);
  await fr.saveProfile({ name: name.trim().slice(0, 30) || 'me', ...myCard(store, k, dailyGoal(store, k)) });
  const sh = sharerFor(fr.uid);
  sh?.started();
  void sh?.share(store, k, true);
  return (await fr.profile()) ?? { id: fr.uid, name };
}

/** WhatsApp, the share sheet (on phones) and Copy link, for one group. */
export function InviteButtons({ g, from, big }: { g: Pick<Group, 'name' | 'code'>; from?: string; big?: boolean }) {
  const { toast } = useStore();
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(location.origin), []);
  const link = origin ? inviteLink(origin, g.code) : '';
  const text = inviteText(g.name, link, from ? firstName(from) : undefined);
  const sheet = useMemo(() => canShareSheet(), []);
  return (
    <div className={`row invite${big ? ' big' : ''}`}>
      <a className="btn wa" href={whatsappUrl(text)} target="_blank" rel="noopener noreferrer">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z" /></svg>
        Invite on WhatsApp
      </a>
      {sheet ? (
        <button onClick={() => void shareSheet('Study with me on ChapterBox', text)}>Share…</button>
      ) : (
        <button onClick={() => navigator.clipboard?.writeText(link).then(() => toast('📋 Invite link copied'), () => toast('Couldn’t copy: ' + link))}>Copy link</button>
      )}
    </div>
  );
}

/** The friends step of the first day. Calls onDone when you're in a group (or chose not now). */
export function FriendsStep({ onDone }: { onDone: (joined: boolean) => void }) {
  const { store, user, toast } = useStore();
  const sb = supabase();
  const fr = useMemo(() => (sb && user && !user.guest ? new Friends(sb, user.id) : null), [sb, user]); // guests skip this step
  const [state, setState] = useState<'loading' | 'invite' | 'start' | 'made'>('loading');
  const [code] = useState(() => pendingInvite());
  const [prev, setPrev] = useState<Preview | null>(null);
  const [group, setGroup] = useState<Group | null>(null);
  const [name, setName] = useState((user?.name || (user?.email || '').split('@')[0] || '').slice(0, 30));
  const [askCode, setAskCode] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!fr) return onDone(false);
    let gone = false;
    (async () => {
      try {
        const [p, gs] = await Promise.all([fr.profile(), fr.groups()]);
        if (gone) return;
        if (p && gs.length && !code) return onDone(true); // in a group already
        if (code) {
          const pv = await previewGroup(sb, code);
          if (gone) return;
          if (pv) {
            setPrev(pv);
            return setState('invite');
          }
          forgetInvite();
        }
        setState('start');
      } catch {
        if (!gone) setState('start');
      }
    })();
    return () => void (gone = true);
  }, [fr]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn: () => Promise<void>) => {
    setErr('');
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setErr(String((e as Error)?.message || e));
    } finally {
      setBusy(false);
    }
  };
  const join = (c: string) =>
    run(async () => {
      if (!name.trim()) throw new Error('Type the name your friends will see');
      await ensureProfile(fr!, store, name);
      const g = await fr!.joinGroup(c);
      forgetInvite();
      toast(`👥 You joined ${g?.name || 'the group'}`);
      onDone(true);
    });
  const make = () =>
    run(async () => {
      if (!name.trim()) throw new Error('Type the name your friends will see');
      await ensureProfile(fr!, store, name);
      const g = await fr!.createGroup(`${firstName(name)}’s study group`.slice(0, 40));
      setGroup(g);
      setState('made');
    });

  if (state === 'loading') return <p className="muted">One moment…</p>;
  const nameBox = (
    <label>
      Your name (what friends see)
      <input type="text" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
    </label>
  );
  const shared = <p className="muted small">Friends in your group see your name, study time, daily goal and streak. Never your courses or notes.</p>;

  if (state === 'invite' && prev)
    return (
      <div className="card">
        <p style={{ marginTop: 0 }}>
          <b>{prev.owner ? `${firstName(prev.owner)} invited you` : 'You’re invited'}</b> to <b>“{prev.name}”</b>
          {prev.members ? <span className="muted"> · {prev.members} {prev.members === 1 ? 'person' : 'people'}</span> : null}
        </p>
        {prev.about && <p className="muted small">{prev.about}</p>}
        {nameBox}
        {shared}
        {err && <p className="error small">{err}</p>}
        <div className="row" style={{ marginTop: '.6rem' }}>
          <button className="primary" disabled={busy} onClick={() => void join(code)}>Join “{prev.name}”</button>
          <button className="link" onClick={() => { forgetInvite(); setState('start'); }}>Not this group</button>
        </div>
      </div>
    );

  if (state === 'made' && group)
    return (
      <div className="card">
        <p style={{ marginTop: 0 }}>✓ <b>“{group.name}”</b> is ready. Send its link to your friends: they join with one tap.</p>
        <InviteButtons g={group} from={name} big />
        <p className="muted small">You can invite more people later from Friends.</p>
        <div className="row" style={{ marginTop: '.8rem' }}>
          <button className="primary" onClick={() => onDone(true)}>Next</button>
        </div>
      </div>
    );

  return (
    <div className="card">
      {nameBox}
      {shared}
      {err && <p className="error small">{err}</p>}
      <div className="row" style={{ marginTop: '.6rem' }}>
        <button className="primary" disabled={busy} onClick={() => void make()}>Make my group and invite friends</button>
        <button disabled={busy} onClick={() => setAskCode(!askCode)} aria-expanded={askCode}>I have an invite code</button>
      </div>
      {askCode && (
        <form className="row" style={{ marginTop: '.6rem' }} onSubmit={(e) => { e.preventDefault(); if (typed.trim()) void join(typed); }}>
          <input type="text" value={typed} maxLength={20} placeholder="8 letters and numbers" aria-label="Invite code" onChange={(e) => setTyped(e.target.value)} />
          <button disabled={busy || !typed.trim()}>Join</button>
        </form>
      )}
    </div>
  );
}
