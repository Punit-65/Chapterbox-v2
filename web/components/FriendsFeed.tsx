'use client';
// 👥 Home's friends card: who is studying right now and what your friends did today ("Riya studied 2h 10m today"),
// a 👋 nudge on WhatsApp for those who haven't started, and, until you're in a group with someone, an invite.
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { InviteButtons } from './Invite';
import { useStore } from './StoreProvider';
import { feed, headline } from '@/lib/feed';
import { nudgeText, whatsappUrl } from '@/lib/invite';
import { fmtDur, studied, today } from '@/lib/model';
import { Friends, type Group, type Profile } from '@/lib/social';
import { supabase } from '@/lib/supabase';

const EVERY = 60_000;

export default function FriendsFeed() {
  const { store, user, update } = useStore();
  const sb = supabase();
  const fr = useMemo(() => (sb && user && !user.guest ? new Friends(sb, user.id) : null), [sb, user]); // guests: no Friends
  const [people, setPeople] = useState<Profile[] | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  const [now, setNow] = useState(() => Date.now());

  const read = useCallback(async () => {
    if (!fr || !sb) return;
    try {
      const { data, error } = await sb.from('profiles').select('*'); // you and the people in your groups (supabase/setup.sql)
      if (error) return;
      setPeople((data as Profile[]) || []);
      setNow(Date.now());
      if ((data || []).length <= 1) setGroups(await fr.groups().catch(() => []));
    } catch {
      /* offline: try again later */
    }
  }, [fr, sb]);
  useEffect(() => {
    void read();
    const t = setInterval(() => document.visibilityState === 'visible' && void read(), EVERY);
    return () => clearInterval(t);
  }, [read]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000); // "studying now" times move on between reads
    return () => clearInterval(t);
  }, []);

  if (!fr || !user || people === null) return null;
  const me = people.find((p) => p.id === user.id);
  const items = feed(people, user.id, now);
  const hidden = store.settings?.hideInvite;

  if (!items.length) {
    if (hidden) return null;
    const g = groups[0];
    return (
      <div className="card feed">
        <div className="bh"><span>Study with friends</span>
          <button className="x" title="Hide" aria-label="Hide this card" onClick={() => update((s) => void (s.settings.hideInvite = today(s)))}>✕</button>
        </div>
        {me && g ? (
          <>
            <p style={{ marginTop: 0 }}>Nobody else is in “{g.name}” yet. Send your friends the link: they join with one tap and you see each other’s study time live.</p>
            <InviteButtons g={g} from={me.name} />
          </>
        ) : (
          <>
            <p style={{ marginTop: 0 }}>Make a group, send the link on WhatsApp, and see each other’s study time and streaks live.</p>
            <Link className="btn primary" href="/friends">Invite friends</Link>
          </>
        )}
      </div>
    );
  }

  const mine = fmtDur(studied(store.stats[today(store)]));
  const origin = typeof location !== 'undefined' ? location.origin : '';
  return (
    <div className="card feed">
      <div className="bh"><span>Friends today</span><Link className="hint" href="/friends">Board →</Link></div>
      <p className="muted small" style={{ marginTop: 0 }}>{headline(items)}</p>
      {items.slice(0, 6).map((x) => (
        <div key={x.id} className="li fi">
          <i className={`live${x.studying ? ' on' : ''}`} aria-hidden="true" />
          <span className="grow"><b>{x.name}</b> {x.text}</span>
          {x.idle && (
            <a className="btn nudge" href={whatsappUrl(nudgeText(x.name.split(' ')[0], studied(store.stats[today(store)]) >= 60 ? mine : '', origin))}
              target="_blank" rel="noopener noreferrer" title={`Ask ${x.name} to study with you, on WhatsApp`}>👋 Nudge</a>
          )}
        </div>
      ))}
      {items.length > 6 && <p className="muted small">and {items.length - 6} more on the board</p>}
    </div>
  );
}
