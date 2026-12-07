'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ClaudeCard } from '@/components/Claude';
import Page from '@/components/Page';
import { useStore } from '@/components/StoreProvider';
import { startTour } from '@/components/Tour';
import { brainOf, forgetBrain } from '@/lib/ml';
import { tzOf } from '@/lib/model';
import { lastCopy } from '@/lib/sync';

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
  };

  return (
    <Page>
      <h1>Settings</h1>
      <div className="card">
        <div className="bh">Account</div>
        <div className="li">
          {user ? (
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
      </div>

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
  return (
    <label className="row nowrap" style={{ color: 'var(--text)', margin: 0 }}>
      <input type="number" className="mins" min={10} max={960} step={5} value={text} aria-label="Daily goal in minutes"
        onChange={(e) => {
          setText(e.target.value);
          const n = Math.round(+e.target.value);
          if (e.target.value && n >= 10 && n <= 960) update((s) => void (s.settings.goal = n), { delay: 1500 });
        }}
        onBlur={() => setText(String(saved))} />
      <span className="muted small">min a day</span>
    </label>
  );
}
