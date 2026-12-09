// 👤 "Continue as guest", checked in a browser against the pretend Supabase (e2e/fakesb.mjs) plus a pretend anonymous
// sign-in in this script:
//  A. A guest starts with one tap, has their own saved data, and finds 👥 Friends locked (Home, the tab bar, /friends,
//     an invite link) with no Friends request ever sent; "Save my progress with Google" keeps the same account and
//     unlocks Friends.
//  B. The Google account already has ChapterBox: the guest signs in to it and the guest's lectures are added to it,
//     without the account losing anything or its settings changing.
// Run like e2e/cloud.mjs (a build with the pretend project's settings, served on :3100), then: node e2e/guest.mjs
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { b64, db, EXP, ME, pretendSupabase, SB, session as google } from './fakesb.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:3100';
const shots = path.resolve(import.meta.dirname, 'shots');
mkdirSync(shots, { recursive: true });
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok -', m); };
const until = async (fn, what, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (await fn()) return ok(true, what);
  throw new Error('FAILED (waited ' + ms / 1000 + ' s): ' + what);
};

const GUEST = '99999999-9999-4999-8999-999999999999';
const tok = (sub, anon, n) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, exp: EXP, aud: 'authenticated', role: 'authenticated', is_anonymous: anon, n })}.dGVzdA`;
const guestUser = { id: GUEST, aud: 'authenticated', role: 'authenticated', is_anonymous: true, user_metadata: {}, app_metadata: { provider: 'anonymous' } };
const guestSession = { access_token: tok(GUEST, true, 1), token_type: 'bearer', expires_in: 3600, expires_at: EXP, refresh_token: 'refresh-guest', user: guestUser };
const linkedUser = { ...guestUser, is_anonymous: false, email: 'guest.now@example.com', user_metadata: { full_name: 'Guest Now' }, app_metadata: { provider: 'anonymous', providers: ['anonymous', 'google'] } };
const linkedSession = { ...guestSession, access_token: tok(GUEST, false, 2), refresh_token: 'refresh-linked', user: linkedUser };

const guestStores = new Map(); // user id → { data, version }: the guest's own row of `stores`
const friendsAsks = []; // any 👥 Friends request a guest sends (there should be none)
let linkAnswer = 'ok'; // what "add Google" does: 'ok' (linked) or 'taken' (the Google account has ChapterBox already)
let afterGoogle = null; // the session the next Google sign-in gives

async function route(r) {
  const req = r.request(), url = new URL(req.url()), p = url.pathname, auth = req.headers().authorization || '';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS', 'access-control-expose-headers': '*' };
  if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
  const send = (status, body) => r.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: body === undefined ? '' : JSON.stringify(body) });
  if (p === '/auth/v1/signup') return send(200, guestSession); // signInAnonymously
  if (p === '/auth/v1/user/identities/authorize') { // linkIdentity: where to send the browser
    ok(auth === `Bearer ${guestSession.access_token}`, 'adding Google is asked for with the guest’s own sign-in');
    if (linkAnswer === 'taken')
      return send(200, { url: `${BASE}/auth/callback?error=server_error&error_code=identity_already_exists&error_description=Identity+is+already+linked+to+another+user` });
    afterGoogle = linkedSession;
    return send(200, { url: `${BASE}/auth/callback?link=1&code=linked` });
  }
  if (p === '/auth/v1/authorize') { // signInWithOAuth: "Google" sends you straight back
    afterGoogle = google;
    return r.fulfill({ status: 302, headers: { location: `${BASE}/auth/callback?code=google` } });
  }
  if (p === '/auth/v1/token' && url.searchParams.get('grant_type') === 'pkce') return send(200, afterGoogle);
  const sub = auth.startsWith('Bearer ') ? JSON.parse(Buffer.from(auth.slice(7).split('.')[1] || 'e30', 'base64url').toString()).sub : null;
  if (sub !== GUEST || p === '/rest/v1/rpc/group_preview') return pretendSupabase(r); // the Google account (fakesb's), signed out, or an invite's preview
  const anon = auth === `Bearer ${guestSession.access_token}`;
  if (p === '/auth/v1/user') return send(200, anon ? guestUser : linkedUser);
  if (p === '/auth/v1/token') return send(200, anon ? guestSession : linkedSession);
  if (p === '/auth/v1/logout') return r.fulfill({ status: 204, headers: cors });
  const name = p.replace('/rest/v1/', '');
  if (['profiles', 'daily', 'groups', 'members', 'rpc/create_group', 'rpc/join_group', 'rpc/my_groups'].includes(name)) {
    if (anon) friendsAsks.push(name);
    return name.startsWith('rpc/') ? send(400, { code: 'P0001', message: 'Sign in with Google to use Friends' }) : send(200, []); // like supabase/guests.sql
  }
  if (name === 'stores') {
    const row = guestStores.get(GUEST);
    return send(200, row ? [url.searchParams.get('select') === 'version' ? { version: row.version } : row] : []);
  }
  if (name === 'rpc/save_store') {
    const { p_data, p_version } = JSON.parse(req.postData());
    const row = guestStores.get(GUEST) || { data: {}, version: 0 };
    if (row.version !== p_version) return send(200, -1);
    guestStores.set(GUEST, { data: p_data, version: row.version + 1 });
    return send(200, row.version + 1);
  }
  if (name === 'starters' || name.startsWith('rpc/')) return send(200, name === 'starters' ? [] : null);
  return send(404, { code: 'PGRST000', message: 'not here' });
}

const browser = await chromium.launch();
const errors = [];
async function fresh(viewport = { width: 1280, height: 860 }) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  await context.route(SB + '/**', route);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  return { context, page };
}
// a guest who has added one lecture: put straight into their saved data (adding lectures is checked in e2e/cloud.mjs)
const guestLecture = { id: 'vguestLect01', ytId: 'guestLect01', title: 'Guest lecture', chapters: [{ t: 0, title: 'Only part' }], done: { 0: true }, notes: {} };
const seedGuest = (extra = {}) => guestStores.set(GUEST, { version: 1, data: { videos: [guestLecture], courses: [], stats: {}, settings: { tour: '2026-12-01', start: { at: '2026-12-01', exam: 'other' }, goal: 999, ...extra } } });

db.groups.push({ id: 'g-riya', name: 'Night owls', about: '', code: 'RIYA2027', owner: ME, goal: 0, created_at: new Date().toISOString() });

// ================= A. a guest =================
let { context, page } = await fresh({ width: 390, height: 844 });
await page.goto(BASE + '/');
await page.getByRole('button', { name: 'Continue as guest' }).first().waitFor();
seedGuest();
await page.getByRole('button', { name: 'Continue as guest' }).first().click();
await until(async () => (await page.locator('.tabbar').innerText().catch(() => '')).includes('🔒'), 'a guest is in, and the Friends tab shows a lock');
await page.screenshot({ path: `${shots}/guest-home.png` });

await page.goto(BASE + '/friends');
await page.getByText('Study groups need a Google account.').waitFor();
ok(await page.getByRole('button', { name: 'Sign in with Google to unlock Friends' }).isVisible(), '/friends is locked, with a way to unlock it');
await page.screenshot({ path: `${shots}/guest-friends-locked.png` });

await page.goto(BASE + '/join?code=RIYA2027');
await page.getByText('Joining a study group needs a Google account.').waitFor();
ok(true, 'an invite link is locked for a guest too');

await page.goto(BASE + '/settings');
await page.getByText('👤 Guest').waitFor();
await page.getByRole('button', { name: 'Sign out of guest mode' }).click();
await page.getByText("A guest can't sign back in.").waitFor();
await page.getByRole('button', { name: 'Keep it' }).click();
ok(friendsAsks.length === 0, 'a guest never sent a Friends request: ' + friendsAsks.join(', '));

// "Save my progress with Google": same account, now with Google
await page.getByRole('button', { name: 'Save my progress with Google' }).click();
await page.waitForURL(BASE + '/settings');
await page.getByText('Guest Now').waitFor();
ok(!(await page.getByText('👤 Guest').count()), 'after adding Google the same account is a normal account');
await page.goto(BASE + '/friends');
await page.getByRole('button', { name: 'Start' }).waitFor();
ok((await page.locator('.tabbar').innerText()).includes('Friends') && !(await page.locator('.tabbar').innerText()).includes('🔒'), 'Friends is unlocked, with the progress kept (same account id)');
ok(guestStores.get(GUEST).data.videos[0].ytId === 'guestLect01', 'the guest’s lecture is still in the account');
await context.close();

// ================= B. the Google account already has ChapterBox =================
linkAnswer = 'taken';
db.stores.push({ user_id: ME, version: 3, data: { videos: [{ id: 'vmineLectur1', ytId: 'mineLectur1', title: 'My lecture', chapters: [{ t: 0, title: 'A' }], done: {}, notes: {} }], courses: [], stats: {}, settings: { tour: '2026-11-01', start: { at: '2026-11-01', exam: 'jee' }, goal: 7200 } } });
seedGuest({ exam: 'neet' });
({ context, page } = await fresh());
await page.goto(BASE + '/');
await page.getByRole('button', { name: 'Continue as guest' }).first().click();
await page.getByRole('link', { name: /Settings/ }).first().waitFor();
await page.goto(BASE + '/settings');
await page.getByRole('button', { name: 'Save my progress with Google' }).click();
await page.getByText('That Google account already has ChapterBox.').waitFor();
await page.screenshot({ path: `${shots}/guest-google-taken.png` });
await page.getByRole('button', { name: 'Sign in and bring my progress' }).click();
await until(() => db.stores[0].data.videos?.length === 2 && db.stores[0].version > 3, 'signed in to the Google account, the guest’s lecture is added to it and saved', 20000);
const mine = db.stores[0].data;
ok(mine.videos.some((v) => v.ytId === 'mineLectur1') && mine.videos.find((v) => v.ytId === 'guestLect01')?.done?.[0], 'the account keeps its own lecture, and the guest’s tick came along');
ok(mine.settings.goal === 7200 && mine.settings.start.exam === 'jee' && mine.settings.exam === 'neet', 'the account’s own settings stay; only ones it didn’t have are added');
ok(await page.evaluate(() => !localStorage.getItem('chapterbox:carry')), 'nothing of the guest is left waiting in the browser');
await context.close();

await browser.close();
ok(!errors.length, 'no page errors: ' + errors.join(' | '));
console.log('guest: all ok');
