// 🔔 ChapterBox daily reminders (Supabase Edge Function "reminders", deployed with Verify JWT off).
// POST, from pg_cron (supabase/reminders.sql) with its token: sends the reminders that are due as Web Push
// notifications and marks them sent. GET: the public push key (made, with its private half, on the first call).
// It talks to the database only through the functions in reminders.sql, with the project's own secret key, which
// Supabase gives every Edge Function; nothing needs to be set up by hand.
import { reminderFor, type Due } from './message.ts';
import { newVapidKeys, publicOf, send, type Sub } from './webpush.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const KEY: string = (() => {
  try {
    const k = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default;
    if (k) return k;
  } catch {
    /* not set: the older key below */
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
})();
const SITE = Deno.env.get('SITE_URL') || 'https://chapterbox-v2.pages.dev'; // who sends (the push services ask)

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const headers: Record<string, string> = { apikey: KEY, 'content-type': 'application/json' };
  if (!KEY.startsWith('sb_')) headers.authorization = `Bearer ${KEY}`; // an older (JWT) key goes here too
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(args) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${fn}: ${r.status} ${text.slice(0, 200)}`);
  return (text ? JSON.parse(text) : null) as T;
}

let jwk: JsonWebKey | null = null;
async function keys(): Promise<JsonWebKey> {
  jwk ??= await rpc<JsonWebKey | null>('push_vapid');
  if (!jwk) {
    const made = await newVapidKeys();
    await rpc('push_vapid_set', { p_jwk: made.jwk, p_pub: made.pub }); // if two calls race, the first pair stays
    jwk = await rpc<JsonWebKey | null>('push_vapid');
  }
  if (!jwk?.d) throw new Error('no push key');
  return jwk;
}

const json = (x: unknown, status = 200) =>
  new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });

/** Runs fn over the items, n at a time. */
async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(n, queue.length) }, async () => {
    for (let x = queue.shift(); x !== undefined; x = queue.shift()) await fn(x);
  }));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
  try {
    const key = await keys();
    if (req.method !== 'POST') return json({ key: publicOf(key) });
    const token = req.headers.get('x-cron-token') || '';
    if (!token) return json({ error: 'Not allowed' }, 401);
    const due = await rpc<(Due & { subs: Sub[] | null })[]>('reminders_due', { p_token: token }); // checks the token
    const users: string[] = [], gone: string[] = [];
    let pushed = 0, failed = 0, quiet = 0;
    const jobs: { sub: Sub; note: object }[] = [];
    for (const d of due) {
      users.push(d.user_id); // one try a day, whatever happens
      const note = reminderFor(d);
      if (!note) quiet++;
      else for (const sub of d.subs || []) jobs.push({ sub, note });
    }
    await pool(jobs, 8, async ({ sub, note }) => {
      const r = await send(sub, note, key, SITE, { topic: 'daily', ttl: 3 * 3600 });
      if (r.ok) pushed++;
      else {
        failed++;
        if (r.gone) gone.push(sub.endpoint);
        else console.log('push failed', new URL(sub.endpoint).host, r.status, r.error || '');
      }
    });
    if (users.length || gone.length) await rpc('reminders_done', { p_token: token, p_users: users, p_gone: gone });
    return json({ due: due.length, pushed, failed, quiet, gone: gone.length });
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    console.error(msg);
    return json({ error: msg.includes('Not allowed') ? 'Not allowed' : 'Failed' }, msg.includes('Not allowed') ? 401 : 500);
  }
});
