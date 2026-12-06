'use client';
import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useNameParts } from '@/components/Claude';
import Page from '@/components/Page';
import { useStore } from '@/components/StoreProvider';
import { keepTranscripts } from '@/lib/aiclient';
import { exportBackup, mergeBackup, summary } from '@/lib/backup';
import { bookmarklet } from '@/lib/grabber';
import { deleteOwner } from '@/lib/coach/session';
import { brainOf } from '@/lib/ml';
import { fmtDur, isCourse, ownerKey, ownerVideos, progress, resume, ytOwners, type Owner } from '@/lib/model';
import { supabase } from '@/lib/supabase';
import { decodeGrab, importLectures, splitLectures, type ImportResult, type Share } from '@/lib/youtube';

export default function CoursesPage() {
  return (
    <Suspense>
      <Courses />
    </Suspense>
  );
}

function said(r: ImportResult): string {
  const n = r.videos.length;
  const bits = [`${r.course ? `“${r.course.title}”: ` : ''}${n} ${n === 1 ? 'lecture' : 'lectures'}`];
  if (r.real) bits.push(`${r.real} with chapters`);
  if (r.split) bits.push(`${r.split} split into parts`);
  if (r.none) bits.push(`${r.none} with no chapters (play whole, or ✂️ split them below)`);
  return '✓ Added ' + bits.join(', ');
}

function Courses() {
  const { store, update, toast } = useStore();
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState('');
  const [paste, setPaste] = useState('');
  const [splitMin, setSplitMin] = useState(20);
  const [autoSplit, setAutoSplit] = useState(false);
  const subjects = ytOwners(store);

  const nameSplit = useNameParts();
  const add = (data: Share) => {
    let r: ImportResult | null = null;
    update((s) => void (r = importLectures(s, data, autoSplit ? splitMin : null)));
    keepTranscripts(data.tx); // what is said in lectures without chapters: for 🏷 topic names and 🧠 quizzes, never saved
    const text = said(r!);
    setMsg(text);
    setErr('');
    void nameSplit(r!.videos, (note) => setMsg(`${text}.${note}`));
  };

  // the 📥 bookmark opens this page with ?addz=… in the address
  const took = useRef(false);
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (!q.get('addz') || took.current) return;
    took.current = true;
    decodeGrab(location.search).then(add, (e) => setErr(String(e.message)));
    history.replaceState(null, '', '/courses');
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const fromLink = async () => {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const token = (await supabase()?.auth.getSession())?.data.session?.access_token;
      const r = await fetch('/api/youtube?url=' + encodeURIComponent(link), { headers: token ? { authorization: `Bearer ${token}` } : {} });
      const j = await r.json().catch(() => ({}));
      if (r.status === 501)
        setErr('This site has no YouTube API key yet, so it can’t read YouTube by itself. Use the 📥 bookmark below, or add YOUTUBE_API_KEY in the Cloudflare Pages settings (see web/README.md).');
      else if (r.status === 404 && !j.error)
        setErr('Reading YouTube by link only works on the Cloudflare site (not with npm run dev). Use the 📥 bookmark below.');
      else if (!r.ok) setErr(j.error || `Something went wrong (${r.status})`);
      else {
        add(j);
        setLink('');
      }
    } catch (e) {
      setErr(String((e as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const fromPaste = async () => {
    try {
      add(await decodeGrab(paste));
      setPaste('');
    } catch (e) {
      setErr(String((e as Error).message));
    }
  };

  // ---- backups ----
  const [pending, setPending] = useState<{ name: string; data: unknown } | null>(null);
  const readFile = async (f: File) => {
    setErr('');
    try {
      const data = JSON.parse(await f.text());
      if (!data || !Array.isArray(data.videos)) throw new Error("That file isn't a ChapterBox backup");
      setPending({ name: f.name, data });
    } catch (e) {
      setErr(e instanceof SyntaxError ? "That file isn't a ChapterBox backup" : String((e as Error).message));
    }
  };
  const doImport = () => {
    if (!pending) return;
    let r = { added: 0, updated: 0 };
    update((s) => void (r = mergeBackup(s, pending.data)));
    setMsg(`✓ Imported ${pending.name}: ${r.added} lectures added, ${r.updated} updated. Nothing you already had was removed.`);
    setPending(null);
  };
  const download = () => {
    const blob = new Blob([exportBackup(store)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `chapterbox-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  // React won't put a javascript: address in a link, so the bookmark's is set by hand
  const bm = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    bm.current?.setAttribute('href', bookmarklet(`${location.origin}/courses`));
  }, []);

  const noChapters = store.videos.filter((v) => !v.chapters?.length && v.duration && v.kind !== 'self');

  return (
    <Page>
      <h1>📚 Courses</h1>
      {msg && <div className="card okc">{msg}</div>}
      {err && <div className="card error">{err}</div>}

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Add a YouTube playlist or lecture</h3>
        <div className="row">
          <input type="url" placeholder="https://www.youtube.com/playlist?list=…" value={link} onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && link && fromLink()} />
          <button className="primary" onClick={fromLink} disabled={!link || busy}>{busy ? 'Reading YouTube…' : 'Add'}</button>
        </div>
        <label className="row small">
          <input type="checkbox" checked={autoSplit} onChange={(e) => setAutoSplit(e.target.checked)} />
          Split lectures with no chapters into parts of
          <input type="number" min={5} max={120} value={splitMin} onChange={(e) => setSplitMin(Math.max(5, +e.target.value || 20))} style={{ width: 70 }} /> minutes
        </label>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>📥 Grab chapters bookmark</h3>
        <p className="small muted">
          Gets every chapter, even the ones YouTube makes by itself. On a computer: drag this button to your bookmarks bar once.
          Then open a YouTube playlist or lecture and click the bookmark: it opens this page with the chapters.
        </p>
        <a ref={bm} className="bookmark" onClick={(e) => { e.preventDefault(); toast('Drag it to your bookmarks bar, then click it on YouTube'); }}>
          📥 Grab chapters
        </a>
        <details style={{ marginTop: '.6rem' }}>
          <summary>Big playlist? Paste what the bookmark copied</summary>
          <textarea value={paste} placeholder="chapterbox:…" onChange={(e) => setPaste(e.target.value)} />
          <button onClick={fromPaste} disabled={!paste.trim()}>Add</button>
        </details>
      </div>

      <h2>Your courses</h2>
      {subjects.length === 0 && <p className="muted">None yet. Add one above, or import a backup below.</p>}
      {subjects.map((o) => <OwnerRow key={ownerKey(o)} o={o} />)}

      {noChapters.length > 0 && (
        <div className="card small">
          {noChapters.length} {noChapters.length === 1 ? 'lecture has' : 'lectures have'} no chapters, so {noChapters.length === 1 ? 'it plays' : 'they play'} whole.{' '}
          <button onClick={() => {
            const vs = noChapters;
            update((s) => { void s; splitLectures(vs, splitMin); }, { toast: `✂️ Split into ${splitMin}-minute parts` });
            void nameSplit(vs, (note) => toast(note.trim()));
          }}>
            ✂️ Split them into {splitMin}-minute parts
          </button>
        </div>
      )}

      <h2>Backups</h2>
      <div className="card">
        <p className="small">
          Bring your data from the ChapterBox app or website: there, <b>📚 Courses → Download backup</b> (website: <b>⋯ → Export</b>), then pick the file here.
          Importing only adds: lectures you already have here keep every tick and note. The PDFs and pictures kept with your
          own material stay in your account: a backup lists them but doesn&apos;t hold them.
        </p>
        <div className="row">
          <label className="btn" style={{ margin: 0, color: 'var(--text)' }}>
            Import a backup…
            <input type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])} />
          </label>
          <button onClick={download}>⬇ Download backup</button>
        </div>
        {pending && <ImportCheck name={pending.name} data={pending.data} onYes={doImport} onNo={() => setPending(null)} />}
      </div>
    </Page>
  );
}

function ImportCheck({ name, data, onYes, onNo }: { name: string; data: unknown; onYes: () => void; onNo: () => void }) {
  const { store } = useStore();
  const a = summary(data), b = summary(store);
  return (
    <div className="card" style={{ background: 'var(--panel2)' }}>
      <p><b>{name}</b> has {a.lectures} lectures, {a.done} chapters done, {a.notes} notes and {a.days} study days{a.last ? ` (last: ${a.last})` : ''}.</p>
      <p className="muted small">Here now: {b.lectures} lectures, {b.done} done, {b.notes} notes, {b.days} study days.</p>
      <div className="row">
        <button className="primary" onClick={onYes}>Import it</button>
        <button onClick={onNo}>Cancel</button>
      </div>
    </div>
  );
}

function OwnerRow({ o }: { o: Owner }) {
  const { store, update } = useStore();
  const [sure, setSure] = useState(false);
  const pr = progress(store, o);
  const vids = ownerVideos(store, o);
  const r = resume(store, o);
  return (
    <div className="card course">
      {vids[0] && <img src={`https://i.ytimg.com/vi/${vids[0].ytId}/mqdefault.jpg`} alt="" loading="lazy" />}
      <div className="grow">
        <div style={{ fontWeight: 600 }}>{o.title}</div>
        <div className="muted small">
          {isCourse(o) ? `${vids.length} lectures · ` : ''}{pr.done}/{pr.total} done · {fmtDur(pr.secsTotal - pr.secsDone)} left
        </div>
        <div className="bar" style={{ margin: '.4rem 0' }}><i style={{ width: `${pr.total ? (pr.done / pr.total) * 100 : 0}%` }} /></div>
        <div className="row small">
          {r && <Link className="btn primary" href={`/watch?v=${encodeURIComponent(r.v.id)}&p=${r.p.idx}`}>▶ Watch</Link>}
          {!sure ? (
            <button className="link" onClick={() => setSure(true)}>Remove…</button>
          ) : (
            <>
              <span>Remove “{o.title}” and its progress?</span>
              <button className="danger" onClick={() => update((s) => deleteOwner(s, o, new Date(), brainOf(s)), { toast: 'Removed' })}>Yes, remove</button>
              <button onClick={() => setSure(false)}>Keep it</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
