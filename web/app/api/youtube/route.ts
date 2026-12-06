// Reads a YouTube playlist or video (titles, lengths, chapters in descriptions) with the YouTube Data API, so it works
// from Vercel's servers, which YouTube's pages often block. Needs YOUTUBE_API_KEY in the site's environment variables.
// Only signed-in people can use it (so strangers can't spend your daily API quota).
import { createClient } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { isoSeconds, officialChapters, playlistId, ytId, type Share } from '@/lib/youtube';
import { SUPABASE_KEY, SUPABASE_URL } from '@/lib/supabase';

const API = 'https://www.googleapis.com/youtube/v3/';

async function api(path: string, key: string, params: Record<string, string>) {
  const r = await fetch(API + path + '?' + new URLSearchParams({ ...params, key }), { cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`YouTube API: ${j?.error?.errors?.[0]?.reason || r.status}`);
  return j;
}

export async function GET(req: NextRequest) {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return NextResponse.json({ error: 'no-key' }, { status: 501 });
  if (SUPABASE_URL && SUPABASE_KEY) {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
    const { data, error } = await createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } }).auth.getUser(token);
    if (error || !data.user) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
  }
  const url = req.nextUrl.searchParams.get('url') || '';
  let pl = playlistId(url);
  const vid = ytId(url);
  if (pl?.startsWith('RD')) pl = null;
  if (!pl && !vid) return NextResponse.json({ error: "That doesn't look like a YouTube video or playlist link" }, { status: 400 });
  try {
    let title = '';
    let items: Share['v'] = [];
    if (pl) {
      const meta = (await api('playlists', key, { part: 'snippet', id: pl })).items || [];
      if (!meta.length) return NextResponse.json({ error: 'No playlist with that link (or it is private)' }, { status: 404 });
      title = meta[0].snippet?.title || 'Playlist';
      const seen = new Set<string>();
      let token = '';
      for (let i = 0; i < 40; i++) {
        const page = await api('playlistItems', key, { part: 'snippet', playlistId: pl, maxResults: '50', ...(token ? { pageToken: token } : {}) });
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
      if (!items.length) return NextResponse.json({ error: 'No videos found in that playlist' }, { status: 404 });
    } else items = [{ y: vid!, t: '', d: 0, c: [] }];
    for (let i = 0; i < items.length; i += 50) {
      const got = await api('videos', key, { part: 'snippet,contentDetails', id: items.slice(i, i + 50).map((x) => x.y).join(','), maxResults: '50' });
      for (const g of got.items || []) {
        const it = items.find((x) => x.y === g.id);
        if (!it) continue;
        it.t ||= g.snippet?.title || '';
        it.d = isoSeconds(g.contentDetails?.duration);
        it.c = officialChapters(g.snippet?.description || '');
      }
    }
    if (!pl && !items[0].d) return NextResponse.json({ error: 'That video is private, deleted or not on YouTube' }, { status: 404 });
    return NextResponse.json({ p: pl ? { id: pl, t: title } : null, v: items } satisfies Share);
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 502 });
  }
}
