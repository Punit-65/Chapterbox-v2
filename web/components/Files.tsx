'use client';
// 📎 The PDFs and pictures kept with a material (📖 Self study → My material): add them (the button, or drop them on
// the box), open them, delete them. Where they live: lib/files.ts.
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { useStore } from './StoreProvider';
import {
  ACCEPT, addRef, dropRefs, fileError, filesOf, isImage, MAX_ACCOUNT, newRef, problemWith, shelfFor, shrink, size, typeOf, usedBytes,
  type FileRef,
} from '@/lib/files';
import type { Course } from '@/lib/model';

/** Where your files go (null when signed out). */
export function useShelf() {
  const { user } = useStore();
  return useMemo(() => shelfFor(user?.id), [user?.id]);
}

export type Added = { added: number; problems: string[] };
/** Add files to a material, one after another. step says what is happening ("Adding 2 of 3: notes.pdf…"). */
export function useAddFiles() {
  const { store, update } = useStore();
  const shelf = useShelf();
  return async (cid: string, list: File[], step: (text: string) => void = () => {}): Promise<Added> => {
    const problems: string[] = [];
    let added = 0;
    if (!shelf) return { added, problems: ['Sign in to add files'] };
    let used = usedBytes(store);
    for (const [i, f] of list.entries()) {
      const type = typeOf(f);
      if (!type) {
        problems.push(problemWith(f, used));
        continue;
      }
      step(`Adding ${list.length > 1 ? `${i + 1} of ${list.length}: ` : ''}${f.name}…`);
      const sh = await shrink(f, type, f.name);
      const bad = problemWith({ name: f.name, type: sh.type, size: sh.body.size }, used);
      if (bad) {
        problems.push(bad);
        continue;
      }
      const ref = newRef(shelf.owner, cid, sh.name, sh.type, sh.body.size, Date.now());
      try {
        await shelf.put(ref.path, sh.body, sh.type);
      } catch (e) {
        const err = fileError(e);
        problems.push(list.length > 1 ? `${f.name}: ${err.message}` : err.message);
        if (err.problem !== 'big' && err.problem !== 'type' && err.problem !== 'other') break; // the rest would fail the same way
        continue;
      }
      let kept = false;
      update((s) => void (kept = addRef(s, cid, ref)), { delay: 300 });
      if (!kept) {
        await shelf.remove([ref.path]).catch(() => {});
        break; // the material was deleted meanwhile
      }
      used += ref.size;
      added++;
    }
    step('');
    return { added, problems };
  };
}

/** Delete a material's files where they live (before the material itself goes). Throws when they couldn't be. */
export async function removeAll(shelf: ReturnType<typeof shelfFor>, c: Course) {
  const paths = filesOf(c).map((f) => f.path);
  if (!shelf || !paths.length) return;
  try {
    await shelf.remove(paths);
  } catch (e) {
    const err = fileError(e);
    if (err.problem !== 'off') throw err; // no files place on this site: there's nothing to delete
  }
}

const said = (r: Added) =>
  [r.added ? `📎 Added ${r.added} file${r.added > 1 ? 's' : ''}.` : '', ...r.problems.map((p) => p.replace(/\.?$/, '.'))].filter(Boolean).join(' ');

/** A button that opens the file picker. */
export function PickFiles({ onPick, label = '＋ Add PDFs or pictures', disabled }: { onPick: (files: File[]) => void; label?: string; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" disabled={disabled} onClick={() => input.current?.click()}>{label}</button>
      <input ref={input} type="file" multiple accept={ACCEPT} hidden aria-label={label}
        onChange={(e) => {
          const got = [...(e.target.files || [])];
          e.target.value = '';
          if (got.length) onPick(got);
        }} />
    </>
  );
}

/** A material's files: pictures as small pictures, PDFs as a list; each opens in a new tab. */
export default function Files({ c }: { c: Course }) {
  const { store, update } = useStore();
  const shelf = useShelf();
  const add = useAddFiles();
  const files = filesOf(store.courses.find((x) => x.id === c.id));
  const [links, setLinks] = useState<Record<string, string | null>>({});
  const [linkProblem, setLinkProblem] = useState('');
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);
  const [sure, setSure] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const paths = files.map((f) => f.path).join('\n');

  useEffect(() => {
    if (!shelf || !paths) return;
    let live = true;
    shelf.links(paths.split('\n')).then(
      (l) => {
        if (!live) return;
        setLinks(l);
        setLinkProblem('');
      },
      (e) => live && setLinkProblem(fileError(e).message),
    );
    return () => {
      live = false;
    };
  }, [shelf, paths, tick]);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 45 * 60_000); // links from Supabase last an hour
    return () => clearInterval(t);
  }, []);

  const take = async (list: File[]) => {
    if (busy || !list.length) return;
    setNote(null);
    const r = await add(c.id, list, setBusy);
    setNote({ bad: r.problems.length > 0, text: said(r) });
  };
  const remove = async (f: FileRef) => {
    setSure(null);
    setBusy(`Deleting ${f.name}…`);
    try {
      if (shelf) await shelf.remove([f.path]);
      update((s) => dropRefs(s, c.id, [f.id]), { toast: `🗑 Deleted ${f.name}` });
      setNote(null);
    } catch (e) {
      const err = fileError(e);
      if (err.problem === 'off') update((s) => dropRefs(s, c.id, [f.id])); // there's no files place, so no file to delete
      else setNote({ bad: true, text: err.message });
    } finally {
      setBusy('');
    }
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    void take([...(e.dataTransfer?.files || [])]);
  };

  const pics = files.filter(isImage), docs = files.filter((f) => !isImage(f));
  const used = usedBytes(store);
  const gone = (f: FileRef) => f.path in links && links[f.path] === null;
  const del = (f: FileRef) =>
    sure === f.id ? (
      <span className="sure">
        <button className="danger" onClick={() => remove(f)}>Delete</button>
        <button onClick={() => setSure(null)}>Keep</button>
      </span>
    ) : (
      <button className="x" title={`Delete ${f.name}`} aria-label={`Delete ${f.name}`} disabled={!!busy} onClick={() => setSure(f.id)}>✕</button>
    );
  return (
    <div className={`files${drag ? ' drag' : ''}`} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDrag(false)} onDrop={drop}>
      {pics.length > 0 && (
        <div className="pics">
          {pics.map((f) => (
            <figure key={f.id} className={gone(f) ? 'gone' : ''}>
              {links[f.path] ? (
                <a href={links[f.path]!} target="_blank" rel="noopener noreferrer" title={`${f.name} · ${size(f.size)}`}>
                  <img src={links[f.path]!} alt={f.name} loading="lazy" />
                </a>
              ) : (
                <span className="ph" title={f.name}>{gone(f) ? 'Missing' : ''}</span>
              )}
              <figcaption><span className="fname">{f.name}</span>{del(f)}</figcaption>
            </figure>
          ))}
        </div>
      )}
      {docs.map((f) => (
        <div key={f.id} className={`frow${gone(f) ? ' gone' : ''}`}>
          <span className="ficon" aria-hidden>PDF</span>
          {links[f.path] ? (
            <a className="fname" href={links[f.path]!} target="_blank" rel="noopener noreferrer">{f.name}</a>
          ) : (
            <span className="fname">{f.name}{gone(f) ? ' (missing)' : ''}</span>
          )}
          <span className="muted small">{size(f.size)}</span>
          {del(f)}
        </div>
      ))}
      <div className="row fadd">
        <PickFiles onPick={take} disabled={!!busy || !shelf} />
        <span className="muted small">{busy || `or drop them here · ${size(used)} of ${size(MAX_ACCOUNT)} used`}</span>
      </div>
      {linkProblem && <div className="info bad small">{linkProblem}</div>}
      {note?.text && <div className={`info small ${note.bad ? 'bad' : 'ok'}`}>{note.text}</div>}
    </div>
  );
}
