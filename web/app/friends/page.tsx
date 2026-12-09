'use client';
// 👥 Friends, like YPT's groups: make a group or join one with its code, and see everyone's study time today (this week,
// this month), who is studying right now, goals and streaks. The same groups as the Streamlit app's 👥 Friends.
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { sharerFor } from '@/components/FriendsSync';
import { FriendsLocked } from '@/components/Guest';
import { InviteButtons } from '@/components/Invite';
import Page from '@/components/Page';
import { useStore } from '@/components/StoreProvider';
import { addDays, fmtDur, studied, today } from '@/lib/model';
import { running } from '@/lib/selfstudy';
import {
  ago, clock, dailyGoal, Friends, myCard, periodStart, PERIODS, ranking, type DayRow, type Group, type Period, type Profile,
} from '@/lib/social';
import { supabase } from '@/lib/supabase';

const FRESH = 60_000; // a group's board is read again after this long
const msg = (e: unknown) => String((e as Error)?.message || e);

export default function FriendsPage() {
  const { user } = useStore();
  return (
    <Page>
      <h1>Friends</h1>
      {user?.guest ? (
        <FriendsLocked />
      ) : user && supabase() ? (
        <FriendsMain key={user.id} uid={user.id} />
      ) : (
        <div className="card">
          <p style={{ marginTop: 0 }}>Study with friends, like YPT: groups you join with a code, and a live board of everyone&apos;s study time.</p>
          <p className="muted small">
            It needs this site&apos;s Supabase settings and Google sign-in (web/README.md, steps 1 to 4). Then everyone signs in with
            Google, and friends on the ChapterBox Streamlit app can be in the same groups.
          </p>
        </div>
      )}
    </Page>
  );
}

function FriendsMain({ uid }: { uid: string }) {
  const { store, user, toast } = useStore();
  const fr = useMemo(() => new Friends(supabase()!, uid), [uid]);
  const [me, setMe] = useState<Profile | null | undefined>(undefined); // undefined: loading; null: no profile yet
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [pick, setPick] = useState('');
  const [err, setErr] = useState('');

  const loadGroups = useCallback(async (select?: string) => {
    try {
      const gs = await fr.groups();
      setGroups(gs);
      if (select) setPick(select);
      setErr('');
    } catch (e) {
      setErr(msg(e));
    }
  }, [fr]);
  const load = useCallback(async () => {
    setErr('');
    try {
      const p = await fr.profile();
      setMe(p);
      if (p) {
        void sharerFor(uid)?.share(store, today(store), true); // your own tile up to date
        await loadGroups();
      }
    } catch (e) {
      setErr(msg(e));
    }
  }, [fr, uid, loadGroups]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void load();
  }, [load]);

  if (me === undefined)
    return err ? (
      <div className="card">
        <p className="error">Couldn&apos;t reach your study groups: {err}</p>
        <button onClick={() => void load()}>Try again</button>
      </div>
    ) : (
      <p className="muted">Loading your groups…</p>
    );
  if (me === null)
    return <Start fr={fr} name={user?.name || (user?.email || 'me').split('@')[0]} onDone={(p) => {
      setMe(p);
      const sh = sharerFor(uid);
      sh?.started();
      void sh?.share(store, today(store), true);
      void loadGroups();
      toast('👥 Welcome! Make a group or join one');
    }} />;

  const g = groups?.find((x) => x.id === pick) ?? groups?.[0];
  return (
    <>
      {err && <p className="error">{err}</p>}
      <You me={me} />
      {groups === null ? (
        <p className="muted">Loading your groups…</p>
      ) : !groups.length ? (
        <div className="card">You aren&apos;t in a group yet. Make one and send its code to your friends, or join theirs with the code they sent you.</div>
      ) : (
        <>
          {groups.length > 1 && (
            <div className="tabs">
              {groups.map((x) => <button key={x.id} className={x.id === g?.id ? 'on' : ''} onClick={() => setPick(x.id)}>{x.name}</button>)}
            </div>
          )}
          {g && <GroupView key={g.id} fr={fr} g={g} uid={uid} onChanged={loadGroups} />}
        </>
      )}
      {groups !== null && <NewOrJoin fr={fr} open={!groups.length} onDone={loadGroups} />}
      <MyProfile fr={fr} me={me} onSaved={setMe} />
    </>
  );
}

/** The first time: what's shared, and the name your friends will see. */
function Start({ fr, name, onDone }: { fr: Friends; name: string; onDone: (p: Profile) => void }) {
  const { store } = useStore();
  const [n, setN] = useState(name.slice(0, 30));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async (e: FormEvent) => {
    e.preventDefault();
    if (!n.trim()) return setErr('Pick a name your friends will recognise');
    setBusy(true);
    try {
      const k = today(store);
      await fr.saveProfile({ name: n.trim().slice(0, 30), ...myCard(store, k, dailyGoal(store, k)) });
      onDone((await fr.profile()) ?? { id: fr.uid, name: n.trim() });
    } catch (e2) {
      setErr(msg(e2));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="card" onSubmit={go}>
      <div className="bh">Study with your friends</div>
      <p style={{ marginTop: 0 }}>Groups, a live board of everyone&apos;s study time, streaks.</p>
      <p className="muted small">
        Shared with people in your groups: your name, a status line, your study time per day, your daily goal, your streak and
        whether a timer is running. Never your courses or notes.
      </p>
      <label htmlFor="fname">Your name (what friends see)</label>
      <input id="fname" type="text" value={n} maxLength={30} onChange={(e) => setN(e.target.value)} />
      {err && <p className="error small">{err}</p>}
      <button className="primary" style={{ marginTop: '.8rem' }} disabled={busy}>Start</button>
    </form>
  );
}

/** You, today (with the timer that is running now). */
function You({ me }: { me: Profile }) {
  const { store } = useStore();
  const [, tick] = useState(0);
  const run = running(store);
  useEffect(() => {
    if (!run) return;
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [run]);
  const secs = studied(store.stats[today(store)]) + (run?.start ? Math.max(0, Date.now() / 1000 - run.start) : 0);
  return (
    <div className="card row you">
      <div className="grow">
        <h3 style={{ margin: 0 }}><i className={`live${run ? ' on' : ''}`} title={run ? 'Studying now' : 'Not studying'} />{me.name || 'You'}</h3>
        {me.status && <div className="muted small">{me.status}</div>}
      </div>
      <div style={{ textAlign: 'right' }}>
        <div className="muted small">You today</div>
        <div className="n big-clock">{clock(secs)}</div>
      </div>
    </div>
  );
}

/** A group: its board, and its invite code and settings. */
function GroupView({ fr, g, uid, onChanged }: { fr: Friends; g: Group; uid: string; onChanged: (select?: string) => Promise<void> }) {
  const { store } = useStore();
  const [period, setPeriod] = useState<Period>('today');
  const [data, setData] = useState<{ people: Profile[]; days: DayRow[] } | null>(null);
  const [err, setErr] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const k = today(store);
  const read = useCallback(async () => {
    try {
      setData(await fr.board(g.id, addDays(periodStart(k, period), -1))); // a day early: friends in other time zones
      setErr('');
    } catch (e) {
      setErr(msg(e));
    }
  }, [fr, g.id, k, period]);
  useEffect(() => {
    void read();
    const t = setInterval(() => document.visibilityState === 'visible' && void read(), FRESH);
    return () => clearInterval(t);
  }, [read]);
  const rows = data ? ranking(data.people, data.days, period, now, uid) : [];
  const on = rows.filter((r) => r.studying).length;
  useEffect(() => {
    // the clocks of people studying now keep ticking every second; with nobody studying, once a minute is enough
    const t = setInterval(() => setNow(Date.now()), on ? 1000 : 60_000);
    return () => clearInterval(t);
  }, [on > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="row" style={{ marginTop: '.4rem' }}>
        <div className="tabs grow" style={{ marginTop: 0 }}>
          {(Object.keys(PERIODS) as Period[]).map((p) => <button key={p} className={period === p ? 'on' : ''} onClick={() => setPeriod(p)}>{PERIODS[p]}</button>)}
        </div>
        <button className="x" title="Refresh now" aria-label="Refresh now" onClick={() => void read()}>↻</button>
      </div>
      {err && <p className="error">Couldn&apos;t read the group: {err}</p>}
      {data && <p className="muted small">{rows.length} member{rows.length !== 1 ? 's' : ''} · {on} studying now</p>}
      {data && rows.length <= 1 && (
        <div className="card">
          <p style={{ marginTop: 0 }}>Just you so far. Send your friends the link: they join with one tap, then you see each other’s study time here.</p>
          <InviteButtons g={g} from={data.people.find((p) => p.id === uid)?.name} />
        </div>
      )}
      <div className="board">
        {rows.map((r, i) => (
          <div className={`card mate${r.me ? ' me' : ''}`} key={r.id}>
            <div>{['🥇', '🥈', '🥉'][i] ?? `${i + 1}.`} <i className={`live${r.studying ? ' on' : ''}`} /><b>{r.name}</b>{r.me ? ' (you)' : ''}</div>
            <div className="big-clock">{clock(r.total)}</div>
            {period === 'today' && r.goal > 0 && (
              <>
                <div className="bar"><i style={{ width: `${Math.min(100, (100 * r.today) / r.goal)}%` }} /></div>
                <div className="muted small">{Math.floor((100 * r.today) / r.goal)}% of {fmtDur(r.goal)}</div>
              </>
            )}
            <div className="muted small">🔥 {r.streak} · {r.studying ? 'studying now' : ago(r.seen, now / 1000)}</div>
            {r.status && <div className="small">{r.status}</div>}
          </div>
        ))}
      </div>
      <GroupBox fr={fr} g={g} uid={uid} people={data?.people || []} onChanged={async () => {
        await onChanged();
        await read(); // someone taken out: off the board at once
      }} />
    </>
  );
}

function GroupBox({ fr, g, uid, people, onChanged }: { fr: Friends; g: Group; uid: string; people: Profile[]; onChanged: () => Promise<void> }) {
  const { toast } = useStore();
  const mine = g.owner === uid;
  const [name, setName] = useState(g.name);
  const [about, setAbout] = useState(g.about || '');
  const [who, setWho] = useState('');
  const [sure, setSure] = useState('');
  const [err, setErr] = useState('');
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setErr('');
    try {
      await fn();
      toast(done);
      setSure('');
      await onChanged();
    } catch (e) {
      setErr(msg(e));
    }
  };
  const others = people.filter((p) => p.id !== uid);
  return (
    <details className="card">
      <summary>{g.name}: invite friends, {mine ? 'settings' : 'leave'}</summary>
      {g.about && <p className="pre">{g.about}</p>}
      <p className="small"><b>Invite friends</b> · the link joins this group with one tap</p>
      <InviteButtons g={g} from={people.find((p) => p.id === uid)?.name} />
      <p className="small"><b>Invite code</b> · or friends type it in Friends → Make a group or join one</p>
      <div className="row">
        <code className="code">{g.code}</code>
        <button onClick={() => navigator.clipboard?.writeText(g.code).then(() => toast('📋 Code copied'), () => toast('Select the code and copy it'))}>Copy</button>
      </div>
      {err && <p className="error small">{err}</p>}
      {mine ? (
        <>
          <form onSubmit={(e) => {
            e.preventDefault();
            void act(() => fr.editGroup(g.id, { name: name.trim().slice(0, 40) || g.name, about: about.trim().slice(0, 200) }), 'Saved');
          }}>
            <label>Name<input type="text" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
            <label>About<textarea value={about} maxLength={200} rows={2} onChange={(e) => setAbout(e.target.value)} /></label>
            <button>Save</button>
          </form>
          {others.length > 0 && (
            <div className="row" style={{ marginTop: '.8rem' }}>
              <select value={who} onChange={(e) => setWho(e.target.value)} style={{ width: 'auto' }}>
                <option value="">Take someone out of the group…</option>
                {others.map((p) => <option key={p.id} value={p.id}>{p.name || 'Someone'}</option>)}
              </select>
              {who && <button className="danger" onClick={() => void act(() => fr.leaveGroup(g.id, who), 'Taken out of the group').then(() => setWho(''))}>Take out</button>}
            </div>
          )}
          <div className="row" style={{ marginTop: '.8rem' }}>
            {sure !== 'delete' ? (
              <button className="link" onClick={() => setSure('delete')} title="For everyone in it. Their own study time stays.">Delete this group…</button>
            ) : (
              <>
                <span className="small">Delete “{g.name}” for everyone? Their own study time stays.</span>
                <button className="danger" onClick={() => void act(() => fr.deleteGroup(g.id), 'Group deleted')}>Yes, delete it</button>
                <button onClick={() => setSure('')}>Keep it</button>
              </>
            )}
          </div>
        </>
      ) : (
        <div className="row" style={{ marginTop: '.8rem' }}>
          {sure !== 'leave' ? (
            <button onClick={() => setSure('leave')}>Leave this group…</button>
          ) : (
            <>
              <span className="small">Leave “{g.name}”? You can join again with its code.</span>
              <button className="danger" onClick={() => void act(() => fr.leaveGroup(g.id), 'You left the group')}>Leave</button>
              <button onClick={() => setSure('')}>Stay</button>
            </>
          )}
        </div>
      )}
    </details>
  );
}

function NewOrJoin({ fr, open, onDone }: { fr: Friends; open: boolean; onDone: (select?: string) => Promise<void> }) {
  const { toast } = useStore();
  const [name, setName] = useState('');
  const [about, setAbout] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<Group>, done: string, clear: () => void) => {
    setErr('');
    setBusy(true);
    try {
      const g = await fn();
      clear();
      toast(done);
      await onDone(g?.id);
    } catch (e) {
      setErr(msg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="card" open={open}>
      <summary>Make a group or join one</summary>
      {err && <p className="error small">{err}</p>}
      <div className="two">
        <form onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return setErr('Give it a name');
          void act(() => fr.createGroup(name.trim().slice(0, 40), about.trim().slice(0, 200)), '👥 Group made. Send your friends its link', () => {
            setName('');
            setAbout('');
          });
        }}>
          <h3>Make a group</h3>
          <label>Group name<input type="text" value={name} maxLength={40} placeholder="e.g. JEE 2027 night owls" onChange={(e) => setName(e.target.value)} /></label>
          <label>About (optional)<input type="text" value={about} maxLength={200} onChange={(e) => setAbout(e.target.value)} /></label>
          <button className="primary" style={{ marginTop: '.6rem' }} disabled={busy}>Make it</button>
        </form>
        <form onSubmit={(e) => {
          e.preventDefault();
          if (!code.trim()) return setErr('Paste the code your friend sent you');
          void act(() => fr.joinGroup(code), '👥 You joined', () => setCode(''));
        }}>
          <h3>Join a group</h3>
          <label>Invite code<input type="text" value={code} maxLength={20} placeholder="8 letters and numbers" onChange={(e) => setCode(e.target.value)} /></label>
          <button style={{ marginTop: '.6rem' }} disabled={busy}>Join</button>
        </form>
      </div>
    </details>
  );
}

function MyProfile({ fr, me, onSaved }: { fr: Friends; me: Profile; onSaved: (p: Profile) => void }) {
  const { user, toast } = useStore();
  const [name, setName] = useState(me.name || '');
  const [status, setStatus] = useState(me.status || '');
  const [err, setErr] = useState('');
  return (
    <details className="card">
      <summary>Your profile</summary>
      <form onSubmit={async (e) => {
        e.preventDefault();
        setErr('');
        const p = { name: name.trim().slice(0, 30) || me.name || 'me', status: status.trim().slice(0, 80) };
        try {
          await fr.saveProfile(p);
          onSaved({ ...me, ...p });
          toast('Saved');
        } catch (e2) {
          setErr(msg(e2));
        }
      }}>
        <label>Name<input type="text" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} /></label>
        <label>Status (a short line friends see)<input type="text" value={status} maxLength={80} placeholder="e.g. Boards in 40 days 💪" onChange={(e) => setStatus(e.target.value)} /></label>
        {err && <p className="error small">{err}</p>}
        <button style={{ marginTop: '.6rem' }}>Save</button>
      </form>
      <p className="muted small">
        Signed in as {user?.email || 'you'}. Only people in your groups see your numbers; leave a group and they no longer do.
      </p>
    </details>
  );
}
