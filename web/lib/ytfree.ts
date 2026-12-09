// Reading YouTube WITHOUT an API key, for when the site has no YOUTUBE_API_KEY (or the key's daily quota is used up).
// Uses the same JSON YouTube's own web page asks for (youtubei/v1), and the public RSS feed / oEmbed as a last resort.
// Cloudflare's free plan allows few sub-requests and little CPU per call, so the page asks in small steps:
//   ?url=…        → the playlist's first page (about 100 lectures, no chapters yet) and a `cont` token for the next page
//   ?cont=…&pl=…  → the next page
//   ?v=<id>       → one lecture's length and chapters (the page asks a few at a time)
// Relative imports only: Cloudflare bundles this file without the app's "@/" paths.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { officialChapters, playlistId, ytId, type Share } from './youtube';

type Fetch = typeof fetch;
const YT = 'https://www.youtube.com/';
const CLIENT = { clientName: 'WEB', clientVersion: '2.20250101.00.00', hl: 'en', gl: 'US' };

export class FreeError extends Error {
  constructor(message: string, public status = 502) {
    super(message);
  }
}

async function inner(f: Fetch, endpoint: string, body: Record<string, unknown>): Promise<any> {
  const r = await f(`${YT}youtubei/v1/${endpoint}?prettyPrint=false`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'accept-language': 'en' },
    body: JSON.stringify({ context: { client: CLIENT }, ...body }),
  });
  if (!r.ok) throw new FreeError(`YouTube answered ${r.status}`);
  return r.json();
}

/** Every object under `key` anywhere in YouTube's (deep, often-changing) JSON. */
function find(o: any, key: string, out: any[] = []): any[] {
  if (!o || typeof o !== 'object') return out;
  if (Array.isArray(o)) {
    for (const x of o) find(x, key, out);
    return out;
  }
  for (const k in o) {
    if (k === key) out.push(o[k]);
    find(o[k], key, out);
  }
  return out;
}

const text = (t: any): string =>
  String(t?.simpleText ?? (t?.runs ? t.runs.map((r: any) => r?.text || '').join('') : t?.content ?? '')).trim();
const ID = /^[\w-]{11}$/;
const decode = (s: string) =>
  s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

/** cont: the next page's token; few: only the newest 15 came (from the RSS feed). */
export type FreePage = Share & { cont?: string; few?: boolean };

function pageOf(j: any): { v: Share['v']; cont?: string } {
  const v: Share['v'] = [];
  // only the list itself: elsewhere on the page (its side panels) is the token for the comments, not for more lectures
  const list = find(j, 'playlistVideoListRenderer')[0] ?? find(j, 'appendContinuationItemsAction')[0] ?? j?.contents ?? j;
  for (const r of find(list, 'playlistVideoRenderer')) {
    if (!ID.test(r?.videoId || '') || r.isPlayable === false) continue;
    v.push({ y: r.videoId, t: text(r.title), d: +(r.lengthSeconds || 0), c: [] });
  }
  // YouTube's newer layout: "lockup" cards, with the length only as the badge on the picture ("1:02:03")
  for (const l of find(list, 'lockupViewModel')) {
    const y = l?.contentId;
    if (l?.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO' || !ID.test(y || '') || v.some((x) => x.y === y)) continue;
    const badge = find(l, 'thumbnailBadgeViewModel').map((b) => b?.text || '').find((t) => /^\d+(:\d\d)+$/.test(t)) || '';
    v.push({ y, t: text(l.metadata?.lockupMetadataViewModel?.title), d: badge.split(':').reduce((a: number, n: string) => a * 60 + +n, 0), c: [] });
  }
  // the next page: a "continuation item" at the end of the list (continuationItemViewModel in the newer layout)
  const more = [...find(list, 'continuationItemRenderer'), ...find(list, 'continuationItemViewModel')];
  const cont = find(more, 'continuationCommand').map((c) => c?.token).find(Boolean);
  return { v, cont };
}

/** The public RSS feed: only the newest 15 lectures and no lengths, but it almost never fails. */
async function rss(f: Fetch, pl: string): Promise<FreePage> {
  const r = await f(`${YT}feeds/videos.xml?playlist_id=${encodeURIComponent(pl)}`);
  if (r.status === 404) throw new FreeError('No playlist with that link (or it is private)', 404);
  if (!r.ok) throw new FreeError(`YouTube answered ${r.status}`);
  const xml = await r.text();
  const title = decode(xml.match(/<title>([^<]*)<\/title>/)?.[1] || 'Playlist');
  const v: Share['v'] = [];
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const y = m[1].match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1];
    if (y) v.push({ y, t: decode(m[1].match(/<title>([^<]*)<\/title>/)?.[1] || ''), d: 0, c: [] });
  }
  if (!v.length) throw new FreeError('No videos found in that playlist', 404);
  return { p: { id: pl, t: title }, v, few: true };
}

/** A playlist's lectures, one page (~100) at a time. */
export async function freePlaylist(pl: string, f: Fetch = fetch, cont?: string): Promise<FreePage> {
  if (cont) {
    const page = pageOf(await inner(f, 'browse', { continuation: cont }));
    return { p: { id: pl }, ...page };
  }
  let j: any = null;
  try {
    j = await inner(f, 'browse', { browseId: 'VL' + pl });
  } catch {
    /* fall through to the RSS feed */
  }
  const page = j ? pageOf(j) : { v: [] };
  if (!page.v.length) {
    if (j && find(j, 'alertRenderer').length && !find(j, 'playlistVideoListRenderer').length)
      throw new FreeError('No playlist with that link (or it is private)', 404);
    return rss(f, pl);
  }
  const title =
    j.metadata?.playlistMetadataRenderer?.title || text(j.header?.playlistHeaderRenderer?.title) ||
    j.microformat?.microformatDataRenderer?.title || 'Playlist';
  return { p: { id: pl, t: title }, ...page };
}

/** Chapters from the watch page's chapter panels (the creator's, else YouTube's automatic ones). */
function panelChapters(j: any): [number, string][] {
  const bar = find(j, 'chapterRenderer')
    .filter((c) => typeof c?.timeRangeStartMillis === 'number')
    .map((c): [number, string] => [Math.round(c.timeRangeStartMillis / 1000), text(c.title)]);
  if (bar.length >= 2) return bar;
  const panels = find(j, 'engagementPanelSectionListRenderer').filter((p) => /chapters/.test(p?.panelIdentifier || ''));
  panels.sort((a, b) => Number(/auto/.test(a.panelIdentifier)) - Number(/auto/.test(b.panelIdentifier)));
  for (const p of panels) {
    const out: [number, string][] = [];
    for (const m of find(p, 'macroMarkersListItemRenderer')) {
      const at = m?.onTap?.watchEndpoint?.startTimeSeconds;
      if (typeof at === 'number') out.push([at, text(m.title) || `Part ${out.length + 1}`]);
    }
    if (out.length >= 2) return out;
  }
  return [];
}

/** One lecture: title, length and chapters. */
export async function freeVideo(y: string, f: Fetch = fetch): Promise<Share['v'][number]> {
  const it = { y, t: '', d: 0, c: [] as [number, string][] };
  try {
    const p = await inner(f, 'player', { videoId: y });
    const vd = p?.videoDetails;
    if (vd?.videoId === y) {
      it.t = vd.title || '';
      it.d = +(vd.lengthSeconds || 0);
      it.c = officialChapters(vd.shortDescription || '');
    }
  } catch {
    /* the watch-page JSON below may still answer */
  }
  if (!it.c.length) {
    try {
      const n = await inner(f, 'next', { videoId: y });
      it.c = panelChapters(n);
      if (!it.c.length) it.c = officialChapters(find(n, 'attributedDescription').map((d) => d?.content || '').find(Boolean) || '');
      it.t ||= find(n, 'videoPrimaryInfoRenderer').map((r) => text(r?.title)).find(Boolean) || '';
    } catch {
      /* keep what we have */
    }
  }
  if (!it.t) {
    const o = await f(`${YT}oembed?format=json&url=${encodeURIComponent(`${YT}watch?v=${y}`)}`).catch(() => null);
    if (o?.ok) it.t = (await o.json().catch(() => ({})))?.title || '';
    else if (o && [400, 401, 403, 404].includes(o.status)) throw new FreeError('That video is private, deleted or not on YouTube', 404);
  }
  if (!it.t && !it.d) throw new FreeError('YouTube didn’t answer', 502);
  return it;
}

/** What the page asked for (see the top of this file) → JSON for the page. */
export async function readFree(q: URLSearchParams, f: Fetch = fetch): Promise<FreePage & { free: true }> {
  const v = q.get('v');
  if (v) {
    if (!ID.test(v)) throw new FreeError('Bad video id', 400);
    return { free: true, p: null, v: [await freeVideo(v, f)] };
  }
  const pl0 = q.get('pl');
  const cont = q.get('cont');
  if (pl0 && cont) return { free: true, ...(await freePlaylist(pl0, f, cont)) };
  const url = q.get('url') || '';
  let pl = playlistId(url);
  const vid = ytId(url);
  if (pl?.startsWith('RD')) pl = null; // YouTube's endless "mix" lists aren't courses
  if (!pl && !vid) throw new FreeError("That doesn't look like a YouTube video or playlist link", 400);
  if (pl) return { free: true, ...(await freePlaylist(pl, f)) };
  return { free: true, p: null, v: [await freeVideo(vid!, f)] };
}
