// The Cloudflare function that reads YouTube, against a pretend YouTube API and a pretend Supabase.
import { describe, expect, it } from 'vitest';
import { onRequestGet } from '../functions/api/youtube';
import { handleYouTube, readYouTube } from '@/lib/ytapi';

const PL = 'PLabcdefghijk';
function fakeFetch(calls: string[] = []) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(String(input));
    calls.push(u.pathname);
    const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (u.pathname === '/auth/v1/user') {
      const auth = new Headers(init?.headers).get('authorization');
      return auth === 'Bearer good' ? ok({ id: 'u1' }) : new Response('{"msg":"bad jwt"}', { status: 401 });
    }
    if (u.searchParams.get('key') !== 'K') return new Response('{"error":{"errors":[{"reason":"keyInvalid"}]}}', { status: 400 });
    if (u.pathname.endsWith('/playlists')) return ok({ items: u.searchParams.get('id') === PL ? [{ snippet: { title: 'Calculus' } }] : [] });
    if (u.pathname.endsWith('/playlistItems')) {
      const second = u.searchParams.get('pageToken') === 'p2';
      return ok(second
        ? { items: [{ snippet: { title: 'Lecture 3', resourceId: { videoId: 'ccccccccccc' } } }] }
        : { nextPageToken: 'p2', items: [
          { snippet: { title: 'Lecture 1', resourceId: { videoId: 'aaaaaaaaaaa' } } },
          { snippet: { title: 'Private video', resourceId: { videoId: 'ppppppppppp' } } },
          { snippet: { title: 'Lecture 2', resourceId: { videoId: 'bbbbbbbbbbb' } } },
        ] });
    }
    if (u.pathname.endsWith('/videos')) {
      const ids = (u.searchParams.get('id') || '').split(',');
      return ok({ items: ids.filter((id) => id !== 'zzzzzzzzzzz').map((id) => ({
        id, snippet: { title: 'T ' + id, description: id === 'aaaaaaaaaaa' ? '0:00 Intro\n10:00 Limits\n20:00 Laws' : 'no chapters here' },
        contentDetails: { duration: 'PT1H2M3S' },
      })) });
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
}
const env = { YOUTUBE_API_KEY: 'K', NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' };
const req = (url: string, token?: string) =>
  new Request('https://chapterbox.pages.dev/api/youtube?url=' + encodeURIComponent(url), { headers: token ? { authorization: `Bearer ${token}` } : {} });

describe('reading YouTube with the API', () => {
  it('reads a whole playlist, page by page, skipping private videos', async () => {
    const d = await readYouTube(`https://www.youtube.com/playlist?list=${PL}`, 'K', fakeFetch());
    expect(d.p).toEqual({ id: PL, t: 'Calculus' });
    expect(d.v.map((x) => x.y)).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc']);
    expect(d.v[0]).toMatchObject({ t: 'Lecture 1', d: 3723, c: [[0, 'Intro'], [600, 'Limits'], [1200, 'Laws']] });
    expect(d.v[1].c).toEqual([]);
  });
  it('reads one video', async () => {
    const d = await readYouTube('https://youtu.be/bbbbbbbbbbb', 'K', fakeFetch());
    expect(d).toEqual({ p: null, v: [{ y: 'bbbbbbbbbbb', t: 'T bbbbbbbbbbb', d: 3723, c: [] }] });
  });
  it('says what is wrong', async () => {
    await expect(readYouTube('hello', 'K', fakeFetch())).rejects.toThrow("doesn't look like a YouTube");
    await expect(readYouTube('https://www.youtube.com/playlist?list=PLzzzzzzzzzzz', 'K', fakeFetch())).rejects.toThrow('No playlist');
    await expect(readYouTube('https://youtu.be/zzzzzzzzzzz', 'K', fakeFetch())).rejects.toThrow('private, deleted');
    await expect(readYouTube('https://youtu.be/bbbbbbbbbbb', 'wrong', fakeFetch())).rejects.toThrow('keyInvalid');
  });
});

describe('the /api/youtube function', () => {
  it('works for someone signed in', async () => {
    const r = await handleYouTube(req('https://youtu.be/bbbbbbbbbbb', 'good'), env, fakeFetch());
    expect(r.status).toBe(200);
    expect((await r.json()).v[0].d).toBe(3723);
  });
  it('refuses strangers, before spending any YouTube quota', async () => {
    const calls: string[] = [];
    expect((await handleYouTube(req('https://youtu.be/bbbbbbbbbbb'), env, fakeFetch(calls))).status).toBe(401);
    expect((await handleYouTube(req('https://youtu.be/bbbbbbbbbbb', 'bad'), env, fakeFetch(calls))).status).toBe(401);
    expect(calls.filter((c) => c.includes('youtube'))).toEqual([]);
  });
  it('without a key says so (the page then points to the 📥 bookmark)', async () => {
    const r = await handleYouTube(req('x', 'good'), { ...env, YOUTUBE_API_KEY: '' }, fakeFetch());
    expect(r.status).toBe(501);
  });
  it('without the Supabase settings it refuses instead of serving everyone', async () => {
    const r = await handleYouTube(req('https://youtu.be/bbbbbbbbbbb', 'good'), { YOUTUBE_API_KEY: 'K' }, fakeFetch());
    expect(r.status).toBe(503);
  });
  it('bad links get a 400 with the reason', async () => {
    const r = await handleYouTube(req('hello', 'good'), env, fakeFetch());
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch("doesn't look like");
  });
  it('is what Cloudflare calls for GET requests', () => {
    expect(typeof onRequestGet).toBe('function');
  });
});
