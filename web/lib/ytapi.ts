// Reading a YouTube playlist or video (titles, lengths, chapters written in descriptions) with the YouTube Data API.
// Runs on Cloudflare (functions/api/youtube.ts), because the API key must stay secret and YouTube's own pages block
// servers. Relative imports only: Cloudflare bundles this file without the app's "@/" paths.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { FreeError, readFree } from './ytfree';
import { isoSeconds, officialChapters, playlistId, ytId, type Share } from './youtube';

const API = 'https://www.googleapis.com/youtube/v3/';
type Fetch = typeof fetch;

export class YouTubeError extends Error {
  constructor(message: string, public status = 502) {
    super(message);
  }
}

async function api(f: Fetch, path: string, key: string, params: Record<string, string>) {
  const r = await f(API + path + '?' + new URLSearchParams({ ...params, key }));
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new YouTubeError(`YouTube API: ${j?.error?.errors?.[0]?.reason || r.status}`);
  return j;
}

/** A playlist or video link → the share format ({p, v}) that importLectures() takes. */
export async function readYouTube(url: string, key: string, f: Fetch = fetch): Promise<Share> {
  let pl = playlistId(url);
  const vid = ytId(url);
  if (pl?.startsWith('RD')) pl = null; // YouTube's endless "mix" lists aren't courses
  if (!pl && !vid) throw new YouTubeError("That doesn't look like a YouTube video or playlist link", 400);
  let title = '';
  let items: Share['v'] = [];
  if (pl) {
    const meta = (await api(f, 'playlists', key, { part: 'snippet', id: pl })).items || [];
    if (!meta.length) throw new YouTubeError('No playlist with that link (or it is private)', 404);
    title = meta[0].snippet?.title || 'Playlist';
    const seen = new Set<string>();
    let token = '';
    for (let i = 0; i < 40; i++) {
      // 40 pages × 50 = 2,000 lectures is plenty
      const page = await api(f, 'playlistItems', key, { part: 'snippet', playlistId: pl, maxResults: '50', ...(token ? { pageToken: token } : {}) });
      for (const it of page.items || []) {
        const sn = it.snippet || {}, y = sn.resourceId?.videoId || '';
        if (/^[\w-]{11}$/.test(y) && !seen.has(y) && !['Private video', 'Deleted video'].includes(sn.title)) {
          seen.add(y);
          items.push({ y, t: sn.title || '', d: 0, c: [] });
        }
      }
      token = page.nextPageToken;
      if (!token) break;
    }
    if (!items.length) throw new YouTubeError('No videos found in that playlist', 404);
  } else items = [{ y: vid!, t: '', d: 0, c: [] }];
  for (let i = 0; i < items.length; i += 50) {
    const got = await api(f, 'videos', key, { part: 'snippet,contentDetails', id: items.slice(i, i + 50).map((x) => x.y).join(','), maxResults: '50' });
    for (const g of got.items || []) {
      const it = items.find((x) => x.y === g.id);
      if (!it) continue;
      it.t ||= g.snippet?.title || '';
      it.d = isoSeconds(g.contentDetails?.duration);
      it.c = officialChapters(g.snippet?.description || '');
    }
  }
  if (!pl && !items[0].d) throw new YouTubeError('That video is private, deleted or not on YouTube', 404);
  return { p: pl ? { id: pl, t: title } : null, v: items };
}

export type Env = {
  YOUTUBE_API_KEY?: string;
  NEXT_PUBLIC_SUPABASE_URL?: string;
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string;
  NEXT_PUBLIC_SUPABASE_ANON_KEY?: string;
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** GET /api/youtube?url=… : only for people signed in to this site, so strangers can't spend your daily API quota. */
export async function handleYouTube(request: Request, env: Env, f: Fetch = fetch): Promise<Response> {
  const key = env.YOUTUBE_API_KEY;
  const sbUrl = env.NEXT_PUBLIC_SUPABASE_URL, sbKey = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!sbUrl || !sbKey) return json({ error: 'The site’s settings are missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY' }, 503);
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Sign in first' }, 401);
  const who = await f(`${sbUrl.replace(/\/+$/, '')}/auth/v1/user`, { headers: { apikey: sbKey, authorization: `Bearer ${token}` } });
  if (!who.ok) return json({ error: 'Sign in first' }, 401);
  const q = new URL(request.url).searchParams;
  // Settings asks whether the site has its own key (adding one makes playlists reliable): yes or no, never the key
  if (q.get('status')) return json({ key: !!key });
  // With a key: the official API, all at once. Without one (or when it fails, e.g. the day's quota is used up):
  // YouTube's public web JSON, in small steps the page drives (lib/ytfree.ts).
  if (key && !q.get('v') && !q.get('cont')) {
    try {
      return json(await readYouTube(q.get('url') || '', key, f));
    } catch (e) {
      if (e instanceof YouTubeError && e.status < 500) return json({ error: e.message }, e.status);
    }
  }
  try {
    return json(await readFree(q, f));
  } catch (e) {
    return json({ error: (e as Error).message }, e instanceof FreeError ? e.status : 502);
  }
}
