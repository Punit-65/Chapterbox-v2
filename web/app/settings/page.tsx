'use client';
import { useState } from 'react';
import Page from '@/components/Page';
import { useStore } from '@/components/StoreProvider';
import { tzOf } from '@/lib/model';
import { lastCopy } from '@/lib/sync';

const ZONES: string[] = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['Asia/Kolkata', 'UTC'];

export default function Settings() {
  const { store, update, user, place, signOut, saveError } = useStore();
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
      <h1>⚙️ Settings</h1>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Your account</h3>
        {user ? (
          <>
            <p>Signed in as <b>{user.name || user.email}</b>{user.name && user.email ? ` (${user.email})` : ''}.</p>
            <button onClick={signOut}>Sign out</button>
          </>
        ) : (
          <p className="muted">No account: this site has no Supabase settings yet, so everything stays in this browser.</p>
        )}
        <p className="small muted">Your data is saved in {place}.</p>
        {saveError && <p className="error small">Last save failed: {saveError}</p>}
        {user && (
          <p className="small">
            <button className="link" onClick={downloadCopy}>Download the copy kept in this browser</button>{' '}
            <span className="muted">(a safety net from your last save here)</span> {copyMsg}
          </p>
        )}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Time zone</h3>
        <p className="small muted">Which day your study time counts for.</p>
        <select value={tz} onChange={(e) => update((s) => void ((s.py ??= {}).tz = e.target.value), { toast: 'Time zone saved' })}>
          {(ZONES.includes(tz) ? ZONES : [tz, ...ZONES]).map((z) => <option key={z}>{z}</option>)}
        </select>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>🔁 Spaced review</h3>
        <p className="small muted">
          Chapters you rate 😵 Hard (or star ☆ Revise) come back for a quick review after 1, 3, 7, 16 and 35 days; ones you rate
          😐 OK after 2, 7 and 21. They show up on 📖 Self study and Home when they are due.
        </p>
        <label className="row" style={{ color: 'var(--text)' }}>
          <input type="checkbox" checked={store.settings?.revise !== false}
            onChange={(e) => update((s) => void (s.settings.revise = e.target.checked), { toast: e.target.checked ? '🔁 Spaced review on' : 'Spaced review off' })} />
          Plan spaced reviews
        </label>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Coming to this site next</h3>
        <p className="small muted">
          These are still in the ChapterBox Streamlit app for now: 🔎 Search, 👥 Friends, 🧭 Coach (the study planner) and
          🤖 Insights. Your data from here opens there too (📚 Courses → Download backup).
        </p>
      </div>
    </Page>
  );
}
