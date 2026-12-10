'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ClaudeCard } from '@/components/Claude';
import { SaveWithGoogle } from '@/components/Guest';
import { InstallCard } from '@/components/Install';
import Page from '@/components/Page';
import { ReminderCard } from '@/components/Reminder';
import { useStore } from '@/components/StoreProvider';
import { startTour } from '@/components/Tour';
import { brainOf, forgetBrain } from '@/lib/ml';
import { tzOf } from '@/lib/model';
import { cloudOn } from '@/lib/supabase';
import { lastCopy } from '@/lib/sync';
import { youtubeKey } from '@/lib/ytclient';

const ZONES: string[] = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['Asia/Kolkata', 'UTC'];

export default function Settings() {
  const { store, update, user, place, signOut, saveError, toast } = useStore();
  const router = useRouter();
  const [copyMsg, setCopyMsg] = useState('');
  const tz = tzOf(store);

  const downloadCopy = () => {
    const c = user && lastCopy(user.id);
    if (!c) return setCopyMsg('No copy in this browser yet.');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(c.data)], { type: 'application/json' }));
    a.download = `chapterbox-browser-copy-${new Date(c.at).toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <Page>
      <h1>Settings</h1>
      <div className="card">
        <div className="bh">Account</div>
        <div className="li">
          {user?.guest ? (
            <>
              <div className="grow">
                <div className="t">👤 Guest</div>
                <div className="s">Saved to a guest account that only this browser can open. Add Google to keep it on every device and to use Friends.</div>
              </div>
              <SaveWithGoogle />
            </>
          ) : user ? (
            <>
              <div className="grow">
                <div className="t">{user.name || user.email}</div>
                {user.name && user.email && <div className="s">{user.email}</div>}
              </div>
              <button onClick={signOut}>Sign out</button>
            </>
          ) : (
            <div className="grow s">No account: this site has no Supabase settings yet, so everything stays in this browser.</div>
          )}
        </div>
        <p className="small muted" style={{ margin: '.3rem 0 0' }}>
          Saved in {place}.
          {user && (
            <>
              {' '}<button className="link" onClick={downloadCopy}>Download the copy kept in this browser</button> {copyMsg}
            </>
          )}
        </p>
        {saveError && <p className="error small">Last save failed: {saveError}</p>}
        {user?.guest && <GuestLeave signOut={signOut} />}
      </div>

      <div className="card">
        <div className="bh">Study</div>
        <label className="li">
          <span className="grow"><span className="t">Time zone</span><br /><span className="s">Which day your study time counts for</span></span>
          <select className="fit" value={tz} onChange={(e) => update((s) => void ((s.py ??= {}).tz = e.target.value), { toast: 'Time zone saved' })}>
            {(ZONES.includes(tz) ? ZONES : [tz, ...ZONES]).map((z) => <option key={z}>{z}</option>)}
          </select>
        </label>
        <div className="li">
          <span className="grow">
            <span className="t">Daily goal</span><br />
            {store.settings?.coach?.on ? (
              <span className="s">The coach sets each day&apos;s goal: change it in <Link href="/coach?setup=1">Coach → Settings</Link></span>
            ) : (
              <span className="s">Home shows how far you are, and ✓ marks the days you made it</span>
            )}
          </span>
          {!store.settings?.coach?.on && <GoalBox />}
        </div>
        <label className="li">
          <span className="grow">
            <span className="t">Spaced review</span><br />
            <span className="s">Chapters you rate Hard or star come back after 1, 3, 7, 16 and 35 days; OK ones after 2, 7 and 21</span>
          </span>
          <input type="checkbox" className="switch" aria-label="Plan spaced reviews" checked={store.settings?.revise !== false}
            onChange={(e) => update((s) => void (s.settings.revise = e.target.checked), { toast: e.target.checked ? '🔁 Spaced review on' : 'Spaced review off' })} />
        </label>
        <label className="li">
          <span className="grow">
            <span className="t">Practice in coding courses</span><br />
            <span className="s">Each chapter of a programming starter course has a 🧩 task, and counts as done only once you solve it, not when the video ends</span>
          </span>
          <input type="checkbox" className="switch" aria-label="Practice tasks in coding courses" checked={store.settings?.practice !== false}
            onChange={(e) => update((s) => void (s.settings.practice = e.target.checked), { toast: e.target.checked ? '🧩 Practice on' : 'Practice off: ticking a coding chapter is enough' })} />
        </label>
      </div>

      <ReminderCard />

      <InstallCard />

      <div className="card">
        <div className="bh">Learning</div>
        <div className="li">
          <span className="grow">
            <span className="t">Your four models</span><br />
            <span className="s">They retrain by themselves when your data changes. What the plan uses: <Link href="/insights">Insights</Link></span>
          </span>
          <button onClick={() => {
            forgetBrain();
            brainOf(store);
            toast('🤖 Retrained');
          }}>Retrain now</button>
        </div>
      </div>

      {cloudOn() && <YouTubeCard />}

      <ClaudeCard />

      <div className="card">
        <div className="bh">Help</div>
        <div className="li">
          <span className="grow">
            <span className="t">Tour of ChapterBox</span><br />
            <span className="s">A one-minute walk through the main parts of the site</span>
          </span>
          <button onClick={() => {
            startTour();
            router.push('/');
          }}>Show the tour again</button>
        </div>
      </div>
    </Page>
  );
}

/** Minutes a day: saved as you type once it's a sensible number (10 minutes to 16 hours). */
function GoalBox() {
  const { store, update } = useStore();
  const saved = Math.trunc(+store.settings?.goal || 60);
  const [text, setText] = useState(String(saved));
  const typing = useRef(false);
  // changed somewhere else (another device, a backup brought in): shown here too, unless you're typing in it
  useEffect(() => {
    if (!typing.current) setText(String(saved));
  }, [saved]);
  return (
    <label className="row nowrap" style={{ color: 'var(--text)', margin: 0 }}>
      <input type="number" className="mins" min={10} max={960} step={5} value={text} aria-label="Daily goal in minutes"
        onChange={(e) => {
          setText(e.target.value);
          const n = Math.round(+e.target.value);
          if (e.target.value && n >= 10 && n <= 960) update((s) => void (s.settings.goal = n), { delay: 1500 });
        }}
        onFocus={() => void (typing.current = true)}
        onBlur={() => {
          typing.current = false;
          setText(String(saved));
        }} />
      <span className="muted small">min a day</span>
    </label>
  );
}

/** How the site reads YouTube: with its own API key (reliable), or from YouTube's public pages (no setup, but YouTube
 *  sometimes doesn't answer servers). Adding the key is the owner's job, in Cloudflare. */
function YouTubeCard() {
  const [key, setKey] = useState<boolean | null | undefined>(undefined);
  useEffect(() => {
    void youtubeKey().then(setKey);
  }, []);
  return (
    <div className="card">
      <div className="bh">Adding YouTube links</div>
      {key === undefined && <p className="muted small" style={{ margin: 0 }}>Checking…</p>}
      {key === true && (
        <p className="small" style={{ margin: 0 }}>✅ Fast and reliable: the site reads playlists with its own YouTube API key (titles, lengths and chapters, all at once).</p>
      )}
      {key === false && (
        <>
          <p className="small" style={{ marginTop: 0 }}>
            Works without setup, from YouTube&apos;s public pages, but YouTube sometimes doesn&apos;t answer and big playlists take a while. The
            popular JEE, NEET, programming and ECE courses in Courses always work.
          </p>
          <p className="small muted" style={{ marginBottom: 0 }}>
            To make every link reliable, the site&apos;s owner makes a free key: <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noopener noreferrer">Google Cloud → YouTube Data API v3</a> →
            Enable → Credentials → Create API key, then adds it in Cloudflare: Workers &amp; Pages → this site → Settings → Variables and Secrets,
            as <code>YOUTUBE_API_KEY</code> (type Secret), and redeploys.
          </p>
        </>
      )}
      {key === null && <p className="muted small" style={{ margin: 0 }}>Couldn&apos;t check right now (it&apos;s asked through the site&apos;s Cloudflare function).</p>}
    </div>
  );
}

/** Signing a guest out loses the way back to their data, so it asks first. */
function GuestLeave({ signOut }: { signOut: () => Promise<void> }) {
  const [sure, setSure] = useState(false);
  if (!sure) return <p className="small" style={{ margin: '.4rem 0 0' }}><button className="link" onClick={() => setSure(true)}>Sign out of guest mode</button></p>;
  return (
    <div className="card inner">
      <p style={{ marginTop: 0 }}><b>A guest can&apos;t sign back in.</b> After signing out, this guest progress can&apos;t be opened again, on this browser or any other.</p>
      <p className="muted small">To keep it, save it with Google above, or download a backup in <Link href="/courses">Courses</Link> first.</p>
      <div className="row">
        <button onClick={() => setSure(false)}>Keep it</button>
        <button className="danger" onClick={() => void signOut()}>Sign out and lose it</button>
      </div>
    </div>
  );
}
