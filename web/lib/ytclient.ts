// Reading a YouTube link from the browser, through the site's /api/youtube (functions/api/youtube.ts): all at once with
// the site's YouTube API key, or without one in small steps (the playlist page by page, then each lecture's chapters a
// few at a time). A link to one of the 🚀 starter playlists is read from its kept copy instead, which needs no YouTube.
import { readStarter, starterFor } from './starters';
import { supabase } from './supabase';
import type { Share } from './youtube';

/** Something went wrong, in words fit to show. `retry`: YouTube itself didn't answer (worth another try later). */
export class LinkError extends Error {
  constructor(message: string, public retry = false) {
    super(message);
  }
}

/** On a phone the Grab chapters bookmark is hard to use, so the advice differs. */
export const onPhone = () => typeof matchMedia === 'function' && matchMedia('(hover: none)').matches;
export const youtubeDown = () =>
  onPhone()
    ? 'YouTube didn’t answer this time. Try again in a minute, add the lectures one at a time by their own links, or pick one of the popular courses below.'
    : 'YouTube didn’t answer this time. Try again in a minute, or add it with the Grab chapters bookmark below: drag it to your bookmarks bar, open the playlist on YouTube, and click it.';

async function token(): Promise<string | undefined> {
  return (await supabase()?.auth.getSession())?.data.session?.access_token;
}

type Page = Share & { free?: boolean; cont?: string; few?: boolean };

async function ask(q: string, auth: string | undefined, f: typeof fetch): Promise<Page> {
  for (let attempt = 0; ; attempt++) {
    const r = await f('/api/youtube?' + q, { headers: auth ? { authorization: `Bearer ${auth}` } : {} }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (r?.ok) return j;
    if (r?.status === 404 && !j.error) throw new LinkError('Adding by link only works on the real site. Use the Grab chapters bookmark below.');
    if (r?.status === 401) throw new LinkError('Sign in first, then add it again.');
    if (r?.status === 400 || r?.status === 404) throw new LinkError(j.error || 'YouTube couldn’t find that.');
    if (attempt >= 1) throw new LinkError(youtubeDown(), true); // YouTube (or the connection) failed twice in a row
    await new Promise((res) => setTimeout(res, 1500));
  }
}

/** A playlist or lecture link → its lectures (and chapters), plus a warning when only part of it could be read. */
export async function readLink(link: string, say: (msg: string) => void = () => {}, f: typeof fetch = fetch, kept = true): Promise<{ data: Share; warn: string }> {
  const st = kept ? starterFor(link) : null;
  if (st) {
    const kept = await readStarter(supabase(), st.id);
    if (kept) return { data: { ...kept, p: { id: st.id, t: st.name } }, warn: '' }; // the same short name as when added from the list
  }
  const auth = await token();
  const first = await ask('url=' + encodeURIComponent(link), auth, f);
  if (!(first.free && first.p?.id)) return { data: first, warn: '' };
  // Read without an API key: the rest of the playlist page by page, then each lecture's chapters a few at a time
  const all = [...first.v];
  let cont = first.cont;
  for (let i = 0; cont && i < 30; i++) {
    say(`Reading the playlist… ${all.length} lectures so far`);
    const page = await ask(`pl=${encodeURIComponent(first.p.id)}&cont=${encodeURIComponent(cont)}`, auth, f).catch(() => null);
    if (!page?.v?.length) break;
    all.push(...page.v.filter((x) => !all.some((y) => y.y === x.y)));
    cont = page.cont;
  }
  let done = 0, missed = 0;
  const queue = [...all];
  const worker = async () => {
    for (let it = queue.shift(); it; it = queue.shift()) {
      const got = await ask('v=' + it.y, auth, f).catch(() => null);
      if (got?.v?.[0]) {
        const g = got.v[0];
        it.c = g.c;
        it.d ||= g.d;
        it.t ||= g.t;
      } else missed++;
      say(`Getting chapters ${++done}/${all.length}…`);
    }
  };
  await Promise.all([1, 2, 3, 4].map(worker));
  const warn = first.few
    ? `YouTube only gave the newest ${all.length} lectures of this playlist. For all of them, ${onPhone() ? 'try again later' : 'use the Grab chapters bookmark below'}.`
    : missed > all.length / 2
      ? `YouTube didn’t give the chapters for ${missed} of them. ${youtubeDown()}`
      : '';
  return { data: { p: first.p, v: all }, warn };
}

/** Does the site read YouTube with its own API key? null: can't tell (signed out, offline, or no Cloudflare functions). */
export async function youtubeKey(f: typeof fetch = fetch): Promise<boolean | null> {
  try {
    const auth = await token();
    const r = await f('/api/youtube?status=1', { headers: auth ? { authorization: `Bearer ${auth}` } : {} });
    const j = await r.json().catch(() => ({}));
    return r.ok && typeof j.key === 'boolean' ? j.key : null;
  } catch {
    return null;
  }
}
