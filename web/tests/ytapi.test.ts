// The Cloudflare function that reads YouTube, against a pretend YouTube API and a pretend Supabase.
import { describe, expect, it } from 'vitest';
import { onRequestGet } from '../functions/api/youtube';
import { handleYouTube, readYouTube } from '@/lib/ytapi';
import { readFree } from '@/lib/ytfree';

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
  it('without a key it reads YouTube anyway, from its public web JSON', async () => {
    const r = await handleYouTube(req('https://youtu.be/bbbbbbbbbbb', 'good'), { ...env, YOUTUBE_API_KEY: '' }, freeFetch());
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ free: true, v: [{ y: 'bbbbbbbbbbb', t: 'Free bbbbbbbbbbb', d: 600 }] });
  });
  it('without a key strangers are still refused', async () => {
    const r = await handleYouTube(req('https://youtu.be/bbbbbbbbbbb'), { ...env, YOUTUBE_API_KEY: '' }, freeFetch());
    expect(r.status).toBe(401);
  });
  it('when the key fails (quota used up) it falls back to the key-less way', async () => {
    const r = await handleYouTube(req('https://youtu.be/bbbbbbbbbbb', 'good'), { ...env, YOUTUBE_API_KEY: 'wrong' }, freeFetch());
    expect(r.status).toBe(200);
    expect((await r.json()).free).toBe(true);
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
  it('tells signed-in people whether the site has its own key (yes or no, never the key)', async () => {
    const ask = (token?: string) => new Request('https://chapterbox.pages.dev/api/youtube?status=1', { headers: token ? { authorization: `Bearer ${token}` } : {} });
    const calls: string[] = [];
    const yes = await handleYouTube(ask('good'), env, fakeFetch(calls));
    expect(await yes.json()).toEqual({ key: true });
    const no = await handleYouTube(ask('good'), { ...env, YOUTUBE_API_KEY: '' }, fakeFetch(calls));
    expect(await no.json()).toEqual({ key: false });
    expect(calls.filter((c) => c.includes('youtube'))).toEqual([]); // no quota spent on it
    expect((await handleYouTube(ask(), env, fakeFetch())).status).toBe(401);
  });
  it('is what Cloudflare calls for GET requests', () => {
    expect(typeof onRequestGet).toBe('function');
  });
});

// ---------------- without a key: YouTube's own web JSON (youtubei/v1), RSS and oEmbed ----------------
const pvr = (id: string, t: string, len: number) => ({ playlistVideoRenderer: { videoId: id, title: { runs: [{ text: t }] }, lengthSeconds: String(len), isPlayable: true } });
const contItem = (token: string) => ({ continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token } } } });
function freeFetch(opts: { browseDown?: boolean; playerBlocked?: boolean } = {}) {
  const inner = fakeFetch();
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(String(input));
    const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (u.hostname !== 'www.youtube.com') return inner(input, init);
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (u.pathname === '/youtubei/v1/browse') {
      if (opts.browseDown) return new Response('blocked', { status: 403 });
      if (body.continuation === 'c2')
        return ok({ onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [pvr('ccccccccccc', 'Lecture 3', 300)] } }] });
      if (body.browseId !== 'VL' + PL) return ok({ alerts: [{ alertRenderer: { text: { simpleText: 'The playlist does not exist.' } } }] });
      return ok({
        metadata: { playlistMetadataRenderer: { title: 'Calculus' } },
        contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [{ itemSectionRenderer: { contents: [{
          playlistVideoListRenderer: { contents: [pvr('aaaaaaaaaaa', 'Lecture 1', 3723), { playlistVideoRenderer: { videoId: 'ppppppppppp', isPlayable: false } }, pvr('bbbbbbbbbbb', 'Lecture 2', 600), contItem('c2')] },
        }] } }] } } } }] } },
      });
    }
    if (u.pathname === '/youtubei/v1/player') {
      if (opts.playerBlocked) return ok({ playabilityStatus: { status: 'LOGIN_REQUIRED' } });
      return ok({ videoDetails: { videoId: body.videoId, title: 'Free ' + body.videoId, lengthSeconds: '600',
        shortDescription: body.videoId === 'aaaaaaaaaaa' ? '0:00 Intro\n10:00 Limits\n20:00 Laws' : 'none' } });
    }
    if (u.pathname === '/youtubei/v1/next') {
      const mk = (at: number, t: string) => ({ macroMarkersListItemRenderer: { title: { simpleText: t }, onTap: { watchEndpoint: { startTimeSeconds: at } } } });
      return ok({
        contents: { twoColumnWatchNextResults: { results: { results: { contents: [{ videoPrimaryInfoRenderer: { title: { runs: [{ text: 'Next ' + body.videoId }] } } }] } } } },
        engagementPanels: [{ engagementPanelSectionListRenderer: { panelIdentifier: 'engagement-panel-macro-markers-auto-chapters', content: { macroMarkersListRenderer: { contents: [mk(0, 'Start'), mk(90, 'Middle')] } } } }],
      });
    }
    if (u.pathname === '/feeds/videos.xml')
      return u.searchParams.get('playlist_id') === PL
        ? new Response(`<feed><title>Calculus &amp; more</title><entry><yt:videoId>aaaaaaaaaaa</yt:videoId><title>Lecture 1</title></entry></feed>`)
        : new Response('', { status: 404 });
    if (u.pathname === '/oembed') return u.searchParams.get('url')?.includes('zzzzzzzzzzz') ? new Response('Not Found', { status: 404 }) : ok({ title: 'OE' });
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
}
const q = (s: string) => new URLSearchParams(s);

describe('reading YouTube without a key', () => {
  it('reads a playlist page and hands back the next page’s token', async () => {
    const d = await readFree(q('url=' + encodeURIComponent(`https://www.youtube.com/playlist?list=${PL}&si=x`)), freeFetch());
    expect(d.p).toEqual({ id: PL, t: 'Calculus' });
    expect(d.v).toEqual([{ y: 'aaaaaaaaaaa', t: 'Lecture 1', d: 3723, c: [] }, { y: 'bbbbbbbbbbb', t: 'Lecture 2', d: 600, c: [] }]);
    expect(d.cont).toBe('c2');
    const next = await readFree(q(`pl=${PL}&cont=c2`), freeFetch());
    expect(next.v.map((x) => x.y)).toEqual(['ccccccccccc']);
    expect(next.cont).toBeUndefined();
  });
  it('also reads YouTube’s newer playlist layout (lockup cards with a length badge)', async () => {
    const lockup = (id: string, t: string, badge: string) => ({ lockupViewModel: { contentId: id, contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
      contentImage: { thumbnailViewModel: { overlays: [{ thumbnailBottomOverlayViewModel: { badges: [{ thumbnailBadgeViewModel: { text: badge } }] } }] } },
      metadata: { lockupMetadataViewModel: { title: { content: t } } } } });
    const f = (async () => new Response(JSON.stringify({ header: { pageHeaderRenderer: {} }, metadata: { playlistMetadataRenderer: { title: 'New' } },
      contents: [lockup('aaaaaaaaaaa', 'One', '1:02:03'), lockup('bbbbbbbbbbb', 'Two', '9:05'), contItem('c9')] }))) as unknown as typeof fetch;
    const d = await readFree(q('url=' + encodeURIComponent(`https://www.youtube.com/playlist?list=${PL}`)), f);
    expect(d).toMatchObject({ p: { t: 'New' }, v: [{ y: 'aaaaaaaaaaa', t: 'One', d: 3723 }, { y: 'bbbbbbbbbbb', t: 'Two', d: 545 }], cont: 'c9' });
  });
  it('in the newer layout, pages on past the first 100 lectures (not to the comments)', async () => {
    const lockup = (id: string) => ({ lockupViewModel: { contentId: id, contentType: 'LOCKUP_CONTENT_TYPE_VIDEO', metadata: { lockupMetadataViewModel: { title: { content: id } } } } });
    const more = (token: string) => ({ continuationItemViewModel: { continuationCommand: { innertubeCommand: { continuationCommand: { token } } } } });
    const comments = { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'comments' } } } };
    const f = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      const page = body.continuation === 'p2'
        ? { contents: [lockup('aaaaaaaaaaa')], onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [lockup('ccccccccccc')] } }], panels: [comments] }
        : { metadata: { playlistMetadataRenderer: { title: 'Long' } }, panels: [comments], contents: [lockup('aaaaaaaaaaa'), lockup('bbbbbbbbbbb'), more('p2')] };
      return new Response(JSON.stringify(page));
    }) as unknown as typeof fetch;
    const d = await readFree(q('url=' + encodeURIComponent(`https://www.youtube.com/playlist?list=${PL}`)), f);
    expect([d.v.map((x) => x.y), d.cont]).toEqual([['aaaaaaaaaaa', 'bbbbbbbbbbb'], 'p2']);
    const next = await readFree(q(`pl=${PL}&cont=p2`), f);
    expect([next.v.map((x) => x.y), next.cont]).toEqual([['ccccccccccc'], undefined]);
  });
  it('gets chapters from the description, else from YouTube’s chapter panel', async () => {
    expect((await readFree(q('v=aaaaaaaaaaa'), freeFetch())).v[0]).toEqual({ y: 'aaaaaaaaaaa', t: 'Free aaaaaaaaaaa', d: 600, c: [[0, 'Intro'], [600, 'Limits'], [1200, 'Laws']] });
    expect((await readFree(q('v=bbbbbbbbbbb'), freeFetch())).v[0].c).toEqual([[0, 'Start'], [90, 'Middle']]);
  });
  it('when the player JSON is blocked, still gets the title and chapters', async () => {
    expect((await readFree(q('v=bbbbbbbbbbb'), freeFetch({ playerBlocked: true }))).v[0]).toEqual({ y: 'bbbbbbbbbbb', t: 'Next bbbbbbbbbbb', d: 0, c: [[0, 'Start'], [90, 'Middle']] });
  });
  it('falls back to the RSS feed (newest 15 only) when the playlist JSON is blocked', async () => {
    const d = await readFree(q('url=' + encodeURIComponent(`https://www.youtube.com/playlist?list=${PL}`)), freeFetch({ browseDown: true }));
    expect(d).toMatchObject({ p: { id: PL, t: 'Calculus & more' }, v: [{ y: 'aaaaaaaaaaa', t: 'Lecture 1' }], few: true });
  });
  it('says what is wrong', async () => {
    await expect(readFree(q('url=hello'), freeFetch())).rejects.toThrow("doesn't look like");
    await expect(readFree(q('url=' + encodeURIComponent('https://www.youtube.com/playlist?list=PLzzzzzzzzzzz')), freeFetch())).rejects.toThrow('No playlist');
    await expect(readFree(q('v=zzzzzzzzzzz'), freeFetch({ playerBlocked: true, browseDown: true }))).resolves.toBeTruthy(); // next still answers
    await expect(readFree(q('v=bad'), freeFetch())).rejects.toThrow('Bad video id');
  });
});
