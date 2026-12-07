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

const TRY_BOOKMARK =
  'YouTube didn’t answer this time. You can still add it with the Grab chapters bookmark below: drag it to your bookmarks bar, open the playlist on YouTube, and click it.';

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
      const ask = async (q: string) => {
        const r = await fetch('/api/youtube?' + q, { headers: token ? { authorization: `Bearer ${token}` } : {} });
        const j = await r.json().catch(() => ({}));
        if (r.ok) return j;
        if (r.status === 404 && !j.error) throw new Error('Adding by link only works on the real site. Use the Grab chapters bookmark below.');
        if (r.status === 401) throw new Error('Sign in first, then add it again.');
        if (r.status === 400 || r.status === 404) throw new Error(j.error || 'YouTube couldn’t find that.');
        throw new Error(TRY_BOOKMARK);
      };
      const first: Share & { free?: boolean; cont?: string; few?: boolean } = await ask('url=' + encodeURIComponent(link));
      if (first.free && first.p?.id) {
        // Read without an API key: the rest of the playlist page by page, then each lecture's chapters a few at a time
        const all = [...first.v];
        let cont = first.cont;
        for (let i = 0; cont && i < 30; i++) {
          setMsg(`Reading the playlist… ${all.length} lectures so far`);
          const page = await ask(`pl=${encodeURIComponent(first.p.id)}&cont=${encodeURIComponent(cont)}`).catch(() => null);
          if (!page?.v?.length) break;
          all.push(...page.v.filter((x: Share['v'][number]) => !all.some((y) => y.y === x.y)));
          cont = page.cont;
        }
        let done = 0, missed = 0;
        const queue = [...all];
        const worker = async () => {
          for (let it = queue.shift(); it; it = queue.shift()) {
            const got = await ask('v=' + it.y).catch(() => null);
            if (got?.v?.[0]) {
              const g = got.v[0];
              it.c = g.c;
              it.d ||= g.d;
              it.t ||= g.t;
            } else missed++;
            setMsg(`Getting chapters ${++done}/${all.length}…`);
          }
        };
        await Promise.all([1, 2, 3, 4].map(worker));
        add({ p: first.p, v: all });
        if (first.few) setErr(`YouTube only gave the newest ${all.length} lectures of this playlist. For all of them, use the Grab chapters bookmark below.`);
        else if (missed > all.length / 2) setErr(`YouTube didn’t give the chapters for ${missed} of them. ${TRY_BOOKMARK}`);
      } else add(first);
      setLink('');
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
      <h1>Courses</h1>
      {msg && <div className="info ok">{msg}</div>}
      {err && <div className="info bad">{err}</div>}

      <div className="card">
        <div className="bh">Add a YouTube playlist or lecture</div>
        <div className="row">
          <input type="url" placeholder="https://www.youtube.com/playlist?list=…" value={link} onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && link && fromLink()} />
          <button className="primary" onClick={fromLink} disabled={!link || busy}>{busy ? 'Reading YouTube…' : 'Add'}</button>
        </div>
        <label className="row small" style={{ marginTop: '.6rem' }}>
          <input type="checkbox" checked={autoSplit} onChange={(e) => setAutoSplit(e.target.checked)} />
          Split lectures with no chapters into parts of
          <input type="number" min={5} max={120} value={splitMin} onChange={(e) => setSplitMin(Math.max(5, +e.target.value || 20))} style={{ width: 70 }} /> minutes
        </label>
        <div className="li" style={{ marginTop: '.7rem' }}>
          <div className="grow">
            <div className="t">Grab chapters bookmark</div>
            <div className="s">Every chapter, even YouTube&apos;s automatic ones. Drag it to your bookmarks bar, then click it on a YouTube playlist or lecture.</div>
          </div>
          <a ref={bm} className="bookmark" onClick={(e) => { e.preventDefault(); toast('Drag it to your bookmarks bar, then click it on YouTube'); }}>
            Grab chapters
          </a>
        </div>
        <details>
          <summary className="small">Big playlist? Paste what the bookmark copied</summary>
          <textarea value={paste} placeholder="chapterbox:…" onChange={(e) => setPaste(e.target.value)} />
          <button onClick={fromPaste} disabled={!paste.trim()}>Add</button>
        </details>
      </div>

      <div className="card">
        <div className="bh"><span>Your courses</span>{subjects.length > 0 && <span className="hint">{subjects.length}</span>}</div>
        {subjects.length === 0 && <p className="muted small" style={{ margin: 0 }}>None yet. Add one above, or import a backup below.</p>}
        {subjects.map((o) => <OwnerRow key={ownerKey(o)} o={o} />)}
        {noChapters.length > 0 && (
          <div className="li small">
            <span className="grow muted">
              {noChapters.length} {noChapters.length === 1 ? 'lecture has' : 'lectures have'} no chapters, so {noChapters.length === 1 ? 'it plays' : 'they play'} whole.
            </span>
            <button onClick={() => {
              const vs = noChapters;
              update((s) => { void s; splitLectures(vs, splitMin); }, { toast: `✂️ Split into ${splitMin}-minute parts` });
              void nameSplit(vs, (note) => toast(note.trim()));
            }}>
              ✂️ Split them into {splitMin}-minute parts
            </button>
          </div>
        )}
      </div>

      <div className="card">
        <div className="bh">Backups</div>
        <p className="small muted" style={{ marginTop: 0 }}>
          From the ChapterBox app: <b>Courses → Download backup</b> (old website: <b>⋯ → Export</b>), then import the file here. Importing
          only adds: lectures you already have keep every tick and note. Your material&apos;s PDFs and pictures stay in your account:
          a backup lists them but doesn&apos;t hold them.
        </p>
        <div className="row">
          <label className="btn" style={{ margin: 0, color: 'var(--text)' }}>
            Import a backup…
            <input type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])} />
          </label>
          <button onClick={download}>Download backup</button>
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
    <div className="card inner">
      <p style={{ marginTop: 0 }}><b>{name}</b> has {a.lectures} lectures, {a.done} chapters done, {a.notes} notes and {a.days} study days{a.last ? ` (last: ${a.last})` : ''}.</p>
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
    <div className="li course">
      {vids[0] && <img src={`https://i.ytimg.com/vi/${vids[0].ytId}/mqdefault.jpg`} alt="" loading="lazy" />}
      <div className="grow">
        <div className="t">{o.title}</div>
        <div className="s">
          {isCourse(o) ? `${vids.length} lectures · ` : ''}{pr.done}/{pr.total} done · {fmtDur(pr.secsTotal - pr.secsDone)} left
        </div>
        <div className="bar thin"><i style={{ width: `${pr.total ? (pr.done / pr.total) * 100 : 0}%` }} /></div>
        {sure && (
          <div className="row small" style={{ marginTop: '.4rem' }}>
            <span>Remove “{o.title}” and its progress?</span>
            <button className="danger" onClick={() => update((s) => deleteOwner(s, o, new Date(), brainOf(s)), { toast: 'Removed' })}>Yes, remove</button>
            <button onClick={() => setSure(false)}>Keep it</button>
          </div>
        )}
      </div>
      <div className="acts">
        {r && <Link className="btn primary" href={`/watch?v=${encodeURIComponent(r.v.id)}&p=${r.p.idx}`}>▶ Watch</Link>}
        {!sure && <button className="link small" onClick={() => setSure(true)}>Remove…</button>}
      </div>
    </div>
  );
}
