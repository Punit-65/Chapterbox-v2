// 📎 The PDFs and pictures you keep with your own material (📖 Self study → My material).
// Signed in, they go to your own private folder in the site's Supabase Storage (supabase/storage.sql: only you can see,
// add or delete them). The site run without Supabase keeps them in this browser (IndexedDB) instead.
// Your data only lists them on the material (course.files: name, type, size, where); the files themselves are never in
// your data or in a backup.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Course, Store } from './model';
import { newId } from './selfstudy';
import { cloudOn, supabase } from './supabase';

export type FileRef = { id: string; name: string; type: string; size: number; path: string; added: number };

export const BUCKET = 'materials';
export const MB = 1024 * 1024;
/** The most a file can be (the bucket refuses bigger ones too). */
export const MAX_FILE = 25 * MB;
/** The most your files can take together (supabase/storage.sql checks it too, with a limit for everyone together). */
export const MAX_ACCOUNT = 100 * MB;
const EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const BY_EXT: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
/** For a file picker: PDFs and pictures. */
export const ACCEPT = [...Object.keys(EXT), '.pdf', '.png', '.jpg', '.jpeg', '.webp', '.gif'].join(',');

/** What the file is: the type the browser gives, or else the end of its name. '' when it isn't a PDF or a picture. */
export function typeOf(f: { name: string; type?: string }): string {
  const t = String(f.type || '').toLowerCase().trim();
  if (t in EXT) return t;
  if (t === 'image/jpg' || t === 'image/pjpeg') return 'image/jpeg';
  if (t && t !== 'application/octet-stream') return '';
  return BY_EXT[(/\.([a-z0-9]+)$/i.exec(f.name)?.[1] || '').toLowerCase()] || '';
}
export const isImage = (f: { type: string }) => f.type.startsWith('image/');

/** A size people can read: 840 KB, 3.4 MB, 25 MB. */
export function size(n: number): string {
  if (!(n > 0)) return '0 KB';
  if (n < MB) return `${Math.max(1, Math.round(n / 1024))} KB`;
  const m = n / MB;
  return `${m < 10 ? Math.round(m * 10) / 10 : Math.round(m)} MB`;
}

const isRef = (f: unknown): f is FileRef =>
  !!f && typeof f === 'object' && typeof (f as FileRef).id === 'string' && typeof (f as FileRef).path === 'string' && typeof (f as FileRef).name === 'string';
/** The files kept with a material, oldest first. */
export const filesOf = (c: Course | undefined | null): FileRef[] => (c && Array.isArray(c.files) ? c.files.filter(isRef) : []);
/** How much room your files take. */
export const usedBytes = (s: Store) => s.courses.reduce((a, c) => a + filesOf(c).reduce((b, f) => b + (+f.size || 0), 0), 0);

/** Why a file can't be added ('' when it can): not a PDF or a picture, empty, too big, or no room left. */
export function problemWith(f: { name: string; type?: string; size: number }, used: number): string {
  if (!typeOf(f)) return `${f.name}: only PDFs and pictures (PNG, JPEG, WebP, GIF) can be added`;
  if (!f.size) return `${f.name} is empty`;
  if (f.size > MAX_FILE) return `${f.name} is ${size(f.size)}: a file can be ${size(MAX_FILE)} at most`;
  if (used + f.size > MAX_ACCOUNT) return `No room for ${f.name}: your files can take ${size(MAX_ACCOUNT)} in all, and ${size(used)} is used`;
  return '';
}

/** Where a file goes: your folder (your user id, or "local"), the material, the file. Never its own name, which may
 *  have letters the storage doesn't take. */
export const pathFor = (owner: string, cid: string, id: string, type: string) => `${owner}/${cid}/${id}.${EXT[type] || 'bin'}`;

export function newRef(owner: string, cid: string, name: string, type: string, bytes: number, nowMs: number): FileRef {
  const id = newId('f', nowMs);
  return { id, name: String(name || 'file').slice(0, 160), type, size: Math.trunc(bytes), path: pathFor(owner, cid, id, type), added: Math.trunc(nowMs) };
}

/** Put a file on a material's list. False when the material is gone. */
export function addRef(s: Store, cid: string, ref: FileRef): boolean {
  const c = s.courses.find((x) => x.id === cid);
  if (!c) return false;
  c.files = [...filesOf(c), ref];
  return true;
}

/** Take files off a material's list. (An empty list stays: then a file another device adds at the same time is kept.) */
export function dropRefs(s: Store, cid: string, ids: string[]) {
  const c = s.courses.find((x) => x.id === cid);
  if (!c) return;
  const gone = new Set(ids);
  c.files = filesOf(c).filter((f) => !gone.has(f.id));
}

// ---------------- what went wrong, in words ----------------
export type Problem = 'off' | 'full' | 'big' | 'type' | 'auth' | 'net' | 'other';
export class FileError extends Error {
  constructor(public problem: Problem, message: string) {
    super(message);
  }
}
export const OFF = "Adding files isn't switched on for this site yet";
/** A Supabase Storage error (or any other) as something to tell you. */
export function fileError(e: unknown): FileError {
  if (e instanceof FileError) return e;
  const x = (e || {}) as { code?: string; statusCode?: string; status?: number; message?: string };
  const code = String(x.code || ''), sc = String(x.statusCode || x.status || ''), msg = String(x.message || e || '');
  if (code === 'NoSuchBucket' || /bucket not found/i.test(msg)) return new FileError('off', OFF);
  if (code === 'EntityTooLarge' || sc === '413' || /maximum allowed size|too large/i.test(msg))
    return new FileError('big', `That file is too big: a file can be ${size(MAX_FILE)} at most`);
  if (code === 'InvalidMimeType' || sc === '415' || /mime type/i.test(msg)) return new FileError('type', 'Only PDFs and pictures (PNG, JPEG, WebP, GIF) can be added');
  if (code === 'AccessDenied' || /row.level security/i.test(msg))
    return new FileError('full', `No room for more files: each account can keep ${size(MAX_ACCOUNT)}, and the site has a limit for everyone together`);
  if (code === 'InvalidJWT' || sc === '401' || /\bjwt\b/i.test(msg)) return new FileError('auth', 'Your sign-in ran out. Reload the page and try again');
  if (/failed to fetch|networkerror|load failed|network|fetch failed/i.test(msg)) return new FileError('net', "Couldn't reach the server. Check your connection and try again");
  return new FileError('other', `Something went wrong (${msg.slice(0, 120)}). Try again`);
}

// ---------------- where the files live ----------------
export interface Shelf {
  /** Your folder: your user id, or "local" for this browser. */
  owner: string;
  put(path: string, body: Blob, type: string): Promise<void>;
  /** A link to each file, to show or open it (null: it isn't there, or isn't yours). Links from Supabase last an hour. */
  links(paths: string[]): Promise<Record<string, string | null>>;
  remove(paths: string[]): Promise<void>;
}

/** Your private folder in the site's Supabase Storage. */
export class CloudShelf implements Shelf {
  constructor(private sb: SupabaseClient, public owner: string) {}
  async put(path: string, body: Blob, type: string) {
    // sent as a form with the file in it: the file part's own type is what the bucket checks
    const blob = body.type === type ? body : new Blob([body], { type });
    const { error } = await this.sb.storage.from(BUCKET).upload(path, blob, { contentType: type, upsert: false, cacheControl: '3600' });
    if (error) throw fileError(error);
  }
  async links(paths: string[]) {
    const out: Record<string, string | null> = Object.fromEntries(paths.map((p) => [p, null]));
    if (!paths.length) return out;
    const { data, error } = await this.sb.storage.from(BUCKET).createSignedUrls(paths, 3600);
    if (error) throw fileError(error);
    for (const d of data) if (d.path && d.path in out) out[d.path] = d.error ? null : d.signedUrl;
    return out;
  }
  async remove(paths: string[]) {
    if (!paths.length) return;
    const { error } = await this.sb.storage.from(BUCKET).remove(paths);
    if (error) throw fileError(error);
  }
}

/** This browser (IndexedDB), for the site run without Supabase. */
export class BrowserShelf implements Shelf {
  owner = 'local';
  private urls = new Map<string, string>();
  private db: Promise<IDBDatabase> | null = null;
  private open() {
    this.db ??= new Promise((ok, no) => {
      const r = indexedDB.open('chapterbox-files', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('files');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
    return this.db;
  }
  private async run<T>(mode: IDBTransactionMode, fn: (st: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
    const db = await this.open();
    return new Promise((ok, no) => {
      const t = db.transaction('files', mode);
      const req = fn(t.objectStore('files'));
      t.oncomplete = () => ok(req ? req.result : undefined);
      t.onerror = () => no(t.error?.name === 'QuotaExceededError' ? new FileError('full', 'This browser has no room left for files') : fileError(t.error));
      t.onabort = () => no(fileError(t.error || new Error('Not saved')));
    });
  }
  async put(path: string, body: Blob, type: string) {
    await this.run('readwrite', (st) => st.put(new Blob([body], { type }), path));
  }
  async links(paths: string[]) {
    const out: Record<string, string | null> = {};
    for (const p of paths) {
      if (!this.urls.has(p)) {
        const b = await this.run<unknown>('readonly', (st) => st.get(p));
        if (b instanceof Blob) this.urls.set(p, URL.createObjectURL(b));
      }
      out[p] = this.urls.get(p) ?? null;
    }
    return out;
  }
  async remove(paths: string[]) {
    await this.run('readwrite', (st) => void paths.forEach((p) => st.delete(p)));
    for (const p of paths) {
      const u = this.urls.get(p);
      if (u) URL.revokeObjectURL(u);
      this.urls.delete(p);
    }
  }
  forget() {
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.urls.clear();
  }
}

let cloud: CloudShelf | null = null, local: BrowserShelf | null = null;
/** Where your files go: your folder in Supabase when you're signed in, this browser when the site has no Supabase,
 *  nowhere (null) when you're signed out. */
export function shelfFor(uid: string | null | undefined): Shelf | null {
  const sb = supabase();
  if (sb && uid) return cloud?.owner === uid ? cloud : (cloud = new CloudShelf(sb, uid));
  if (!cloudOn() && typeof indexedDB !== 'undefined') return (local ??= new BrowserShelf());
  return null;
}
/** Forget the links made for whoever was signed in (signing out). */
export function forgetFiles() {
  cloud = null;
  local?.forget();
}

// ---------------- pictures from a phone camera ----------------
const LONG_SIDE = 2400;
/** A big photo (JPEG or WebP) made smaller before it goes up: at most 2400 pixels on its long side, as a JPEG. Text in a
 *  photo of your notes stays sharp, and it takes a fraction of the room. Anything else, or a photo that doesn't get
 *  smaller, stays as it is. */
export async function shrink(file: Blob, type: string, name: string): Promise<{ body: Blob; type: string; name: string }> {
  const same = { body: file, type, name };
  if ((type !== 'image/jpeg' && type !== 'image/webp') || file.size < 700 * 1024 || typeof createImageBitmap !== 'function') return same;
  try {
    const bmp = await createImageBitmap(file); // turned the right way up, as the camera said
    const k = Math.min(1, LONG_SIDE / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d');
    if (!g) return same;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    g.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    const out = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85));
    if (!out || out.size >= file.size) return same;
    return { body: out, type: 'image/jpeg', name: type === 'image/jpeg' ? name : name.replace(/\.[a-z0-9]+$/i, '') + '.jpg' };
  } catch {
    return same;
  }
}
