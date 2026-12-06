import { describe, expect, it } from 'vitest';
import { mergeInto } from '@/lib/backup';
import {
  addRef, CloudShelf, dropRefs, fileError, filesOf, MAX_ACCOUNT, MAX_FILE, MB, newRef, pathFor, problemWith, size, typeOf, usedBytes,
  type FileRef,
} from '@/lib/files';
import { emptyStore, type Store } from '@/lib/model';
import { newMaterial } from '@/lib/selfstudy';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const T0 = Date.UTC(2026, 11, 6, 10);
function withMaterial(): { s: Store; cid: string } {
  const s = emptyStore();
  const c = newMaterial(s, 'Physics notes', 'notes', [{ title: 'Units', min: 45, pages: '' }], T0);
  return { s, cid: c.id };
}

describe('what can be added', () => {
  it('knows PDFs and pictures, by type or by the end of the name', () => {
    expect(typeOf({ name: 'a.pdf', type: 'application/pdf' })).toBe('application/pdf');
    expect(typeOf({ name: 'photo.JPG', type: '' })).toBe('image/jpeg');
    expect(typeOf({ name: 'scan.pdf', type: 'application/octet-stream' })).toBe('application/pdf');
    expect(typeOf({ name: 'x.jpeg', type: 'image/pjpeg' })).toBe('image/jpeg');
    expect(typeOf({ name: 'x.webp', type: 'image/webp' })).toBe('image/webp');
    expect(typeOf({ name: 'a.gif', type: 'image/gif' })).toBe('image/gif');
    expect(typeOf({ name: 'notes.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })).toBe('');
    expect(typeOf({ name: 'photo.heic', type: 'image/heic' })).toBe('');
    expect(typeOf({ name: 'tricky.pdf', type: 'text/html' })).toBe(''); // the browser's word wins over the name
    expect(typeOf({ name: 'no-end', type: '' })).toBe('');
  });
  it('says why a file can not be added', () => {
    expect(problemWith({ name: 'a.pdf', type: 'application/pdf', size: 3 * MB }, 0)).toBe('');
    expect(problemWith({ name: 'a.docx', type: 'application/msword', size: 10 }, 0)).toMatch(/only PDFs and pictures/);
    expect(problemWith({ name: 'a.pdf', type: 'application/pdf', size: 0 }, 0)).toBe('a.pdf is empty');
    expect(problemWith({ name: 'big.pdf', type: 'application/pdf', size: MAX_FILE + 1 }, 0)).toBe('big.pdf is 25 MB: a file can be 25 MB at most');
    expect(problemWith({ name: 'b.pdf', type: 'application/pdf', size: 2 * MB }, MAX_ACCOUNT - MB)).toBe(
      'No room for b.pdf: your files can take 100 MB in all, and 99 MB is used',
    );
  });
  it('writes sizes people can read', () => {
    expect(size(0)).toBe('0 KB');
    expect(size(100)).toBe('1 KB');
    expect(size(840 * 1024)).toBe('840 KB');
    expect(size(3.44 * MB)).toBe('3.4 MB');
    expect(size(25 * MB)).toBe('25 MB');
  });
});

describe('the list of files on a material', () => {
  it('a file goes in your folder, under the material, by a made-up name', () => {
    expect(pathFor('u1', 'sm1', 'f1', 'application/pdf')).toBe('u1/sm1/f1.pdf');
    expect(pathFor('local', 'sm1', 'f2', 'image/jpeg')).toBe('local/sm1/f2.jpg');
    const r = newRef('u1', 'sm1', 'Chapter 3 — notes (final).pdf', 'application/pdf', 1234, T0);
    expect(r.path).toBe(`u1/sm1/${r.id}.pdf`);
    expect(r).toMatchObject({ name: 'Chapter 3 — notes (final).pdf', type: 'application/pdf', size: 1234, added: T0 });
  });
  it('adds and takes off files, and counts the room they take', () => {
    const { s, cid } = withMaterial();
    const a = newRef('u1', cid, 'a.pdf', 'application/pdf', 2 * MB, T0);
    const b = newRef('u1', cid, 'b.png', 'image/png', MB, T0 + 1);
    expect(addRef(s, cid, a)).toBe(true);
    expect(addRef(s, cid, b)).toBe(true);
    expect(addRef(s, 'gone', b)).toBe(false);
    expect(filesOf(s.courses[0]).map((f) => f.name)).toEqual(['a.pdf', 'b.png']);
    expect(usedBytes(s)).toBe(3 * MB);
    dropRefs(s, cid, [a.id]);
    expect(filesOf(s.courses[0]).map((f) => f.name)).toEqual(['b.png']);
    dropRefs(s, cid, [b.id]);
    expect(s.courses[0].files).toEqual([]);
    expect(usedBytes(s)).toBe(0);
  });
  it('ignores anything on the list that is not a file', () => {
    const { s } = withMaterial();
    s.courses[0].files = [null, 'x', { id: 'f1' }, { id: 'f2', path: 'u/sm/f2.pdf', name: 'ok.pdf', type: 'application/pdf', size: 5, added: 1 }];
    expect(filesOf(s.courses[0]).map((f) => f.id)).toEqual(['f2']);
    expect(filesOf(undefined)).toEqual([]);
  });
  it('files added on two devices at once are both kept, and a delete on one comes through', () => {
    const { s: base, cid } = withMaterial();
    const old = newRef('u1', cid, 'old.pdf', 'application/pdf', 10, T0);
    addRef(base, cid, old);
    const mine = clone(base), theirs = clone(base);
    addRef(mine, cid, newRef('u1', cid, 'phone.jpg', 'image/jpeg', 20, T0 + 5));
    addRef(theirs, cid, newRef('u1', cid, 'laptop.pdf', 'application/pdf', 30, T0 + 6));
    dropRefs(theirs, cid, [old.id]);
    mergeInto(mine, base, theirs);
    expect(filesOf(mine.courses[0]).map((f) => f.name)).toEqual(['phone.jpg', 'laptop.pdf']);
  });
  it('deleting your last file on one device keeps a file the other added meanwhile', () => {
    const { s: base, cid } = withMaterial();
    const old = newRef('u1', cid, 'old.pdf', 'application/pdf', 10, T0);
    addRef(base, cid, old);
    const mine = clone(base), theirs = clone(base);
    dropRefs(mine, cid, [old.id]);
    addRef(theirs, cid, newRef('u1', cid, 'new.pdf', 'application/pdf', 30, T0 + 6));
    mergeInto(mine, base, theirs);
    expect(filesOf(mine.courses[0]).map((f) => f.name)).toEqual(['new.pdf']);
  });
});

describe('what went wrong, in words', () => {
  it('turns Supabase Storage errors into plain words', () => {
    expect(fileError({ message: 'Bucket not found', statusCode: '404' }).problem).toBe('off');
    expect(fileError({ message: 'Bucket not found', code: 'NoSuchBucket', status: 400 }).message).toBe("Adding files isn't switched on for this site yet");
    expect(fileError({ message: 'new row violates row-level security policy', statusCode: '403' }).problem).toBe('full');
    expect(fileError({ message: 'Access denied', code: 'AccessDenied' }).problem).toBe('full');
    expect(fileError({ message: 'The object exceeded the maximum allowed size', statusCode: '413' }).problem).toBe('big');
    expect(fileError({ message: 'mime type application/zip is not supported', statusCode: '415' }).problem).toBe('type');
    expect(fileError({ message: 'jwt expired', statusCode: '401' }).problem).toBe('auth');
    expect(fileError(new TypeError('Failed to fetch')).problem).toBe('net');
    expect(fileError(new Error('boom')).message).toBe('Something went wrong (boom). Try again');
  });
});

// a pretend supabase.storage that remembers what it was asked
function fakeSupabase(answers: Partial<Record<'upload' | 'createSignedUrls' | 'remove', unknown>> = {}) {
  const calls: unknown[][] = [];
  const bucket = {
    upload: async (...a: unknown[]) => (calls.push(['upload', ...a]), answers.upload ?? { data: { path: a[0] }, error: null }),
    createSignedUrls: async (...a: unknown[]) => (calls.push(['createSignedUrls', ...a]), answers.createSignedUrls),
    remove: async (...a: unknown[]) => (calls.push(['remove', ...a]), answers.remove ?? { data: [], error: null }),
  };
  const sb = { storage: { from: (b: string) => (calls.push(['from', b]), bucket) } };
  return { sb: sb as never, calls };
}

describe('your folder in Supabase', () => {
  it('sends a file with its own type, never over one that is there', async () => {
    const { sb, calls } = fakeSupabase();
    const shelf = new CloudShelf(sb, 'u1');
    await shelf.put('u1/sm1/f1.pdf', new Blob(['%PDF-1.4'], { type: '' }), 'application/pdf');
    expect(calls[0]).toEqual(['from', 'materials']);
    const [, path, blob, opts] = calls[1] as [string, string, Blob, Record<string, unknown>];
    expect(path).toBe('u1/sm1/f1.pdf');
    expect(blob.type).toBe('application/pdf');
    expect(opts).toMatchObject({ contentType: 'application/pdf', upsert: false });
  });
  it('a refused upload says why', async () => {
    const { sb } = fakeSupabase({ upload: { data: null, error: { message: 'Bucket not found', statusCode: '404' } } });
    await expect(new CloudShelf(sb, 'u1').put('u1/a/b.pdf', new Blob(['x']), 'application/pdf')).rejects.toMatchObject({ problem: 'off' });
  });
  it('links to files that are there, null for the rest', async () => {
    const { sb, calls } = fakeSupabase({
      createSignedUrls: {
        data: [
          { path: 'u1/sm1/a.pdf', signedUrl: 'https://x.supabase.co/storage/v1/object/sign/materials/u1/sm1/a.pdf?token=t', error: null },
          { path: 'u2/sm1/b.pdf', signedUrl: null, error: 'Either the object does not exist or you do not have access to it' },
        ],
        error: null,
      },
    });
    const l = await new CloudShelf(sb, 'u1').links(['u1/sm1/a.pdf', 'u2/sm1/b.pdf']);
    expect(l).toEqual({ 'u1/sm1/a.pdf': 'https://x.supabase.co/storage/v1/object/sign/materials/u1/sm1/a.pdf?token=t', 'u2/sm1/b.pdf': null });
    expect(calls[1]).toEqual(['createSignedUrls', ['u1/sm1/a.pdf', 'u2/sm1/b.pdf'], 3600]);
    expect(await new CloudShelf(sb, 'u1').links([])).toEqual({});
  });
  it('deletes files', async () => {
    const { sb, calls } = fakeSupabase();
    await new CloudShelf(sb, 'u1').remove(['u1/sm1/a.pdf']);
    expect(calls.at(-1)).toEqual(['remove', ['u1/sm1/a.pdf']]);
    const before = calls.length;
    await new CloudShelf(sb, 'u1').remove([]);
    expect(calls.length).toBe(before); // nothing to delete: nothing asked
  });
});

it('a file list only holds what a file needs', () => {
  const r: FileRef = newRef('u1', 'sm1', 'x'.repeat(500), 'image/png', 10.7, T0);
  expect(r.name).toHaveLength(160);
  expect(r.size).toBe(10);
  expect(Object.keys(r).sort()).toEqual(['added', 'id', 'name', 'path', 'size', 'type']);
});
