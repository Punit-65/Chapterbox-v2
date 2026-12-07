// The site WITH Supabase settings (Google sign-in, your data in your account, 👥 Friends), checked in a browser against a
// pretend Supabase that lives in this script: nothing real is needed or touched. It signs in as a test person, imports the
// test backup into "the account", starts 👥 Friends, makes a group, sees a friend on the board, joins and leaves groups,
// sees a timer go up at once, and signs out.
// Run: build with the pretend project's settings, serve out/ the way Cloudflare does, then run this:
//   NEXT_PUBLIC_SUPABASE_URL=https://fakeproj.supabase.co NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test npx next build
//   npx wrangler pages dev out --port 3100     (in another terminal)
//   node e2e/cloud.mjs
// (then build again without those two settings before npm run e2e or deploying)
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import path from 'node:path';

// playwright: from this folder's node_modules, or a global install (NODE_PATH=$(npm root -g))
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:3100';
const SB = 'https://fakeproj.supabase.co';
const backup = path.resolve(import.meta.dirname, '../../tests/data/website_backup.json');
const shots = path.resolve(import.meta.dirname, 'shots');
mkdirSync(shots, { recursive: true });
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok -', m); };
const until = async (fn, what, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (await fn()) return ok(true, what);
  throw new Error('FAILED (waited ' + ms / 1000 + ' s): ' + what);
};

// ---------------- the pretend Supabase ----------------
const ME = '11111111-1111-4111-8111-111111111111', ASHA = '22222222-2222-4222-8222-222222222222';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const EXP = 4102444800; // 2100: the test sign-in never runs out
const user = { id: ME, aud: 'authenticated', role: 'authenticated', email: 'punit@example.com', user_metadata: { full_name: 'Punit Test' }, app_metadata: { provider: 'google' } };
const session = {
  access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: ME, exp: EXP, aud: 'authenticated', role: 'authenticated', email: user.email })}.dGVzdA`,
  token_type: 'bearer', expires_in: 3600, expires_at: EXP, refresh_token: 'refresh-test', user,
};
const db = { stores: [], profiles: [], daily: [], groups: [], members: [] };
const writes = []; // every change: [method, table]
const KEY = { profiles: ['id'], daily: ['user_id', 'day'], stores: ['user_id'] };
const myGroups = () => db.members.filter((m) => m.user_id === ME).map((m) => m.group_id);
const mates = () => new Set([ME, ...db.members.filter((m) => myGroups().includes(m.group_id)).map((m) => m.user_id)]);
// who sees what: the rules in supabase/web.sql and supabase/setup.sql
const canSee = {
  stores: (r) => r.user_id === ME,
  profiles: (r) => mates().has(r.id),
  daily: (r) => mates().has(r.user_id),
  groups: (r) => myGroups().includes(r.id),
  members: (r) => myGroups().includes(r.group_id),
};
const err = (status, code, message) => ({ status, body: { code, message, details: null, hint: null } });
const NOT_FILTERS = new Set(['select', 'order', 'on_conflict', 'columns', 'limit', 'offset']);
function filters(params) {
  const tests = [];
  for (const [k, v] of params) {
    if (NOT_FILTERS.has(k)) continue;
    const m = /^(eq|gte|in)\.(.*)$/s.exec(v);
    if (!m) throw new Error(`pretend Supabase can't filter ${k}=${v}`);
    const [, op, x] = m;
    if (op === 'eq') tests.push((r) => String(r[k]) === x);
    if (op === 'gte') tests.push((r) => String(r[k]) >= x);
    if (op === 'in') {
      const set = new Set(x.slice(1, -1).split(',').map((y) => y.replace(/^"|"$/g, '')));
      tests.push((r) => set.has(String(r[k])));
    }
  }
  return (r) => tests.every((t) => t(r));
}
const pick = (r, sel) => (!sel || sel === '*' ? { ...r } : Object.fromEntries(sel.split(',').map((c) => [c.trim(), r[c.trim()]])));

const rpc = {
  save_store({ p_data, p_version }) {
    let row = db.stores.find((r) => r.user_id === ME);
    if (!row) db.stores.push((row = { user_id: ME, data: {}, version: 0 }));
    if (row.version !== p_version) return { status: 200, body: -1 };
    row.data = p_data;
    row.version += 1;
    return { status: 200, body: row.version };
  },
  create_group({ p_name, p_about, p_goal }) {
    const g = { id: randomUUID(), name: p_name.trim(), about: (p_about || '').trim(), code: randomUUID().slice(0, 8).toUpperCase(), owner: ME, goal: p_goal || 0, created_at: new Date().toISOString() };
    db.groups.push(g);
    db.members.push({ group_id: g.id, user_id: ME, joined_at: g.created_at });
    return { status: 200, body: g };
  },
  join_group({ p_code }) {
    const g = db.groups.find((x) => x.code === String(p_code).trim().toUpperCase());
    if (!g) return err(400, 'P0001', 'No group with that code');
    if (!db.members.some((m) => m.group_id === g.id && m.user_id === ME)) db.members.push({ group_id: g.id, user_id: ME, joined_at: new Date().toISOString() });
    return { status: 200, body: g };
  },
};

function table(method, name, params, body, prefer) {
  const rows = db[name];
  if (!rows) return err(404, 'PGRST205', `Could not find the table 'public.${name}' in the schema cache`);
  const where = filters(params);
  if (method === 'GET') {
    const out = rows.filter((r) => canSee[name](r) && where(r));
    const [col, dir] = (params.get('order') || '').split('.');
    if (col) out.sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * (dir === 'desc' ? -1 : 1));
    return { status: 200, body: out.map((r) => pick(r, params.get('select'))) };
  }
  writes.push([method, name]);
  if (method === 'POST') {
    if (!KEY[name] || !/resolution=merge-duplicates/.test(prefer || '')) return err(403, '42501', `permission denied for table ${name}`);
    for (const r of [].concat(body)) {
      // like Postgres: a row's required fields are checked before it looks for the row you already have
      if (name === 'profiles' && !r.name) return err(400, '23502', 'null value in column "name" of relation "profiles" violates not-null constraint');
      if ((name === 'profiles' ? r.id : r.user_id) !== ME) return err(403, '42501', `new row violates row-level security policy for table "${name}"`);
      const have = rows.find((x) => KEY[name].every((k) => String(x[k]) === String(r[k])));
      if (have) Object.assign(have, r);
      else rows.push({ ...(name === 'profiles' ? { status: '', tz: 'Asia/Kolkata', day: null, today: 0, goal: 0, streak: 0, since: null } : {}), ...r });
    }
    return { status: 201 };
  }
  const mine = {
    PATCH: { profiles: (r) => r.id === ME, daily: (r) => r.user_id === ME, groups: (r) => r.owner === ME },
    DELETE: { members: (r) => r.user_id === ME || db.groups.some((g) => g.id === r.group_id && g.owner === ME), groups: (r) => r.owner === ME },
  }[method]?.[name];
  if (!mine) return err(403, '42501', `permission denied for table ${name}`);
  const hit = rows.filter((r) => mine(r) && where(r));
  if (method === 'PATCH') for (const r of hit) Object.assign(r, body);
  else {
    db[name] = rows.filter((r) => !hit.includes(r));
    if (name === 'groups') db.members = db.members.filter((m) => !hit.some((g) => g.id === m.group_id)); // on delete cascade
  }
  return { status: 204 };
}

// the pretend Supabase Storage: the private bucket "materials" of supabase/storage.sql (off until "the SQL is run")
const storage = { on: false, full: false, objects: new Map() }; // path → { type, bytes }
const ALLOWED = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'];
function filePart(buf, ctype) {
  const boundary = /boundary=(.+)$/.exec(ctype || '')?.[1];
  for (const part of buf.toString('latin1').split('--' + boundary)) {
    const i = part.indexOf('\r\n\r\n');
    const type = i > 0 && /content-type:\s*([^\r\n]+)/i.exec(part.slice(0, i))?.[1].trim();
    if (type) return { type, bytes: Buffer.from(part.slice(i + 4, part.length - 2), 'latin1') };
  }
  return null;
}
function pretendStorage(route, req, url, method, send) {
  const p = url.pathname.slice('/storage/v1/'.length);
  const fail = (statusCode, error, message) => send({ status: 400, body: { statusCode, error, message } });
  if (method === 'GET' && p.startsWith('object/sign/materials/')) { // a signed link: no sign-in needed, the token is the key
    const o = storage.objects.get(decodeURIComponent(p.slice('object/sign/materials/'.length)));
    if (!o || url.searchParams.get('token') !== 'ok') return fail('404', 'not_found', 'Object not found');
    return route.fulfill({ status: 200, headers: { 'content-type': o.type }, body: o.bytes });
  }
  if (req.headers().authorization !== `Bearer ${session.access_token}`) return fail('403', 'Unauthorized', 'invalid signature');
  storageCalls.push([method, p]);
  if (!storage.on) return fail('404', 'Bucket not found', 'Bucket not found');
  if (method === 'POST' && p === 'object/sign/materials') {
    const { paths, expiresIn } = JSON.parse(req.postData());
    return send({ status: 200, body: paths.map((x) => (storage.objects.has(x) && x.startsWith(ME + '/') && expiresIn <= 3600
      ? { path: x, signedURL: `/object/sign/materials/${x}?token=ok`, error: null }
      : { path: x, signedURL: null, error: 'Either the object does not exist or you do not have access to it' })) });
  }
  if (method === 'POST' && p.startsWith('object/materials/')) {
    const key = p.slice('object/materials/'.length);
    if (!key.startsWith(ME + '/') || storage.full) return fail('403', 'Unauthorized', 'new row violates row-level security policy');
    if (req.headers()['x-upsert'] !== 'false' || storage.objects.has(key)) return fail('409', 'Duplicate', 'The resource already exists');
    const f = filePart(req.postDataBuffer(), req.headers()['content-type']);
    if (!f || !ALLOWED.includes(f.type)) return fail('415', 'invalid_mime_type', `mime type ${f?.type} is not supported`);
    storage.objects.set(key, f);
    return send({ status: 200, body: { Id: randomUUID(), Key: 'materials/' + key } });
  }
  if (method === 'DELETE' && p === 'object/materials') {
    const gone = JSON.parse(req.postData()).prefixes.filter((x) => x.startsWith(ME + '/') && storage.objects.delete(x));
    return send({ status: 200, body: gone.map((name) => ({ name })) });
  }
  return fail('404', 'not_found', 'not here');
}
const storageCalls = [];

async function pretendSupabase(route) {
  const req = route.request(), url = new URL(req.url()), method = req.method(), h = req.headers();
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS', 'access-control-expose-headers': '*' };
  if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  const send = ({ status, body }) =>
    route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: body === undefined ? '' : JSON.stringify(body) });
  const p = url.pathname;
  if (p === '/auth/v1/user') return send({ status: 200, body: user });
  if (p === '/auth/v1/token') return send({ status: 200, body: session });
  if (p === '/auth/v1/logout') return route.fulfill({ status: 204, headers: cors });
  if (p.startsWith('/storage/v1/')) return pretendStorage(route, req, url, method, send);
  if (!p.startsWith('/rest/v1/')) return send(err(404, 'PGRST000', 'not here'));
  if (h.authorization !== `Bearer ${session.access_token}`) return send(err(401, 'PGRST301', 'JWT expired'));
  const body = req.postData() ? JSON.parse(req.postData()) : undefined;
  const name = p.slice('/rest/v1/'.length);
  if (name.startsWith('rpc/')) {
    const fn = rpc[name.slice(4)];
    return send(fn ? fn(body) : err(404, 'PGRST202', `Could not find the function public.${name.slice(4)}`));
  }
  return send(table(method, name, url.searchParams, body, h.prefer));
}

// ---------------- the check ----------------
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
await context.route(SB + '/**', pretendSupabase);
// signed in already (as after "Continue with Google"): the session supabase-js keeps, put there once per tab
await context.addInitScript(([k, v]) => {
  try {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem(k, v);
      sessionStorage.setItem('seeded', '1');
    }
  } catch {
    /* a frame without storage */
  }
}, ['sb-fakeproj-auth-token', JSON.stringify(session)]);
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const me = () => db.profiles.find((p) => p.id === ME);
const dayIn = (tz, ms = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(ms));
const addDays = (k, n) => new Date(Date.parse(k + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

await page.goto(BASE + '/');
await page.getByText('No courses yet.').waitFor();
ok(db.stores.length === 0, 'signed in: a new, empty account');
await page.getByRole('dialog').getByRole('button', { name: 'Skip tour' }).click();
await until(() => db.stores[0]?.data.settings?.tour, 'a new account gets the tour once; skipping it is saved in the account');

await page.goto(BASE + '/courses');
await page.locator('input[type=file]').setInputFiles(backup);
await page.getByText('website_backup.json has 76 lectures').waitFor();
await page.getByRole('button', { name: 'Import it' }).click();
await page.getByText('76 lectures added').waitFor();
await until(() => db.stores[0]?.version >= 1 && db.stores[0].data.videos?.length === 76, 'the import is saved in the account');

// ---- 👥 Friends: nothing is shared until you press Start ----
await page.goto(BASE + '/friends');
await page.getByRole('button', { name: 'Start', exact: true }).waitFor();
await page.waitForTimeout(1000);
ok(!writes.some(([, t]) => t === 'profiles' || t === 'daily'), 'nothing is shared before you press Start');
ok((await page.locator('#fname').inputValue()) === 'Punit Test', 'your Google name is offered');
await page.locator('#fname').fill('Punit');
await page.getByRole('button', { name: 'Start', exact: true }).click();
await page.getByText("You aren't in a group yet.").waitFor();
await until(() => me()?.name === 'Punit' && me().day && writes.some(([m, t]) => m === 'PATCH' && t === 'profiles'), 'your profile is made, then your numbers go up into it');
ok(db.daily.some((d) => d.user_id === ME && d.day === me().day), 'your days go up too');
ok(!errors.length, 'no errors so far');

// ---- make a group ----
await page.getByLabel('Group name').fill('Night owls');
await page.getByRole('button', { name: 'Make it' }).click();
await page.getByText('1 member · 0 studying now').waitFor();
const g = db.groups[0];
ok(g?.name === 'Night owls' && g.owner === ME, 'group made');
ok((await page.locator('.tile.me').innerText()).includes('Punit (you)'), 'you are on its board');

// ---- a friend joins: she studied more today and is studying right now ----
const k = dayIn('Asia/Kolkata');
db.profiles.push({ id: ASHA, name: 'Asha', status: 'Boards in 40 days 💪', tz: 'Asia/Kolkata', day: k, today: 5400, goal: 7200, streak: 6,
  since: new Date(Date.now() - 602_000).toISOString(), updated_at: new Date().toISOString() });
db.members.push({ group_id: g.id, user_id: ASHA, joined_at: new Date().toISOString() });
for (let i = 1; i <= 10; i++) db.daily.push({ user_id: ASHA, day: addDays(k, -i), secs: 3600 });
db.daily.push({ user_id: ASHA, day: k, secs: 5400 });
await page.getByTitle('Refresh now').click();
await page.getByText('2 members · 1 studying now').waitFor();
const top = page.locator('.tile').first();
const t1 = await top.innerText();
ok(t1.includes('🥇') && t1.includes('Asha') && t1.includes('studying now') && t1.includes('Boards in 40 days'), 'Asha is first, studying now, with her status');
ok(/1:40:\d\d/.test(t1) && t1.includes('of 2h 0m'), 'her time today counts the timer she is running (1:30 + 10 min), against her 2 h goal');
await page.waitForTimeout(1500);
ok((await top.locator('.big-clock').innerText()) !== /\d+:\d\d:\d\d/.exec(t1)[0], 'her clock keeps ticking');
const before = (Date.parse(k + 'T00:00:00Z') / 864e5 + 3) % 7; // days of this week before today (weeks start on Monday)
await page.getByRole('button', { name: 'This week' }).click();
await until(async () => (await top.locator('.big-clock').innerText()).startsWith(`${before + 1}:40:`), `this week: ${before} earlier day(s) of hers added`);
const dom = +k.slice(8) - 1;
await page.getByRole('button', { name: 'This month' }).click();
await until(async () => (await top.locator('.big-clock').innerText()).startsWith(`${Math.min(dom, 10) + 1}:40:`), 'this month too');
await page.getByRole('button', { name: 'Today', exact: true }).click();
await page.screenshot({ path: `${shots}/friends.png`, fullPage: true });

// ---- the group's settings (you own it) ----
const box = page.locator('details', { has: page.locator('code.code') });
await box.locator('summary').click();
ok((await box.locator('code.code').innerText()) === g.code, 'its invite code is shown');
await box.getByLabel('Name', { exact: true }).fill('Night owls 2');
await box.getByRole('button', { name: 'Save', exact: true }).click();
await page.getByText('Night owls 2: invite code, settings').waitFor();
ok(db.groups[0].name === 'Night owls 2', 'renamed');

// ---- join a friend's group with its code, then leave it ----
db.groups.push({ id: randomUUID(), name: "Asha's group", about: 'Mornings only', code: 'ASHA2026', owner: ASHA, goal: 0, created_at: new Date().toISOString() });
const g2 = db.groups[1];
db.members.push({ group_id: g2.id, user_id: ASHA, joined_at: new Date().toISOString() });
await page.getByText('Make a group or join one', { exact: true }).click();
await page.getByLabel('Invite code').fill('NOPE1234');
await page.getByRole('button', { name: 'Join', exact: true }).click();
await page.getByText('No group with that code').waitFor();
ok(true, 'a wrong code says so');
await page.getByLabel('Invite code').fill(' asha2026 ');
await page.getByRole('button', { name: 'Join', exact: true }).click();
await page.getByText("Asha's group: invite code, leave").waitFor();
ok(await page.getByRole('button', { name: "Asha's group" }).count() === 1, 'joined: a tab for each group, the new one open');
await page.getByText("Asha's group: invite code, leave").click();
await page.getByRole('button', { name: 'Leave this group…' }).click();
await page.getByRole('button', { name: 'Leave', exact: true }).click();
await page.getByText('Night owls 2: invite code, settings').waitFor();
ok(!db.members.some((m) => m.group_id === g2.id && m.user_id === ME) && !(await page.getByRole('button', { name: "Asha's group" }).count()), 'left it');

// ---- phone ----
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(300);
ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the board fits on a phone');
await page.screenshot({ path: `${shots}/friends-phone.png`, fullPage: true });
await page.setViewportSize({ width: 1280, height: 860 });

// ---- take someone out (you own the group) ----
await page.getByText('Night owls 2: invite code, settings').click();
await box.locator('select').selectOption({ label: 'Asha' });
await box.getByRole('button', { name: 'Take out' }).click();
await page.getByText('1 member · 0 studying now').waitFor();
ok(!db.members.some((m) => m.group_id === g.id && m.user_id === ASHA), 'Asha taken out, and off the board at once');

// ---- a timer you start goes up at once, and so does stopping it ----
await page.goto(BASE + '/study');
await page.getByRole('button', { name: '▶ Start' }).click();
await until(() => me()?.since, 'starting a timer goes up at once');
await page.goto(BASE + '/friends');
await page.locator('.tile.me', { hasText: 'studying now' }).waitFor();
ok(await page.locator('.card.you i.live.on').count() === 1, 'you show as studying now');
await page.getByRole('button', { name: '✕ Cancel' }).click();
await page.getByRole('button', { name: 'Yes', exact: true }).click();
await until(() => me()?.since === null, 'stopping it goes up at once too');

// ---- delete the group ----
await page.getByText('Night owls 2: invite code, settings').click();
await page.getByRole('button', { name: 'Delete this group…' }).click();
await page.getByRole('button', { name: 'Yes, delete it' }).click();
await page.getByText("You aren't in a group yet.").waitFor();
ok(!db.groups.some((x) => x.id === g.id) && !db.members.some((m) => m.group_id === g.id), 'group deleted');

// ---- 🧠 Claude: topic names for split parts, and a quiz (the site's /api/ai is pretend too: Claude isn't asked) ----
const TX = Array.from({ length: 160 }, (_, i) => [i * 30, `words about topic ${Math.floor((i * 30) / 1200)} at ${i * 30}`]);
const asked = [];
let failNext = '';
await context.route(BASE + '/api/ai', async (route) => {
  const r = route.request();
  const send = (status, body) => route.fulfill({ status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (r.headers().authorization !== `Bearer ${session.access_token}`) return send(401, { error: 'Sign in first' });
  if (r.method() === 'GET') return send(200, { ok: true });
  const b = JSON.parse(r.postData());
  asked.push(b);
  if (failNext) return send(429, { error: failNext });
  if (b.do === 'names') return send(200, { names: b.parts.map((_, i) => `Topic ${i}`) });
  return send(200, { questions: Array.from({ length: 5 }, (_, i) => ({ q: `Question ${i}?`, choices: ['A', 'B', 'C', 'D'], answer: i % 4, why: `Because ${i}.` })) });
});
await page.goto(BASE + '/settings');
await page.getByText('✅ On. Topic names need').waitFor();
ok(true, '🧠 Settings: Claude is on for this account');

// a lecture with no chapters comes with what is said in it (the 📥 bookmark's copy), and is split into 20-minute parts
const grab = { v: [{ y: 'cbLecture02', t: 'Continuity', d: 4800, c: [], tx: TX }], bv: 2 };
await page.goto(BASE + '/courses');
await page.locator('label', { hasText: 'Split lectures with no chapters' }).locator('input[type=checkbox]').check();
const pasteBox = page.locator('details', { hasText: 'Big playlist?' });
await pasteBox.locator('summary').click();
await pasteBox.locator('textarea').fill('chapterbox:' + deflateRawSync(Buffer.from(JSON.stringify(grab))).toString('base64url'));
await pasteBox.getByRole('button', { name: 'Add' }).click();
await page.getByText('✓ Added 1 lecture, 1 split into parts. 🏷 Named the parts of 1 lecture by topic.').waitFor();
const lec = () => db.stores[0].data.videos.find((x) => x.ytId === 'cbLecture02');
await until(() => lec()?.chapters.map((c) => c.title).join() === 'Topic 0,Topic 1,Topic 2,Topic 3', '🏷 the parts got topic names, and they are saved');
ok(asked.length === 1 && asked[0].do === 'names' && asked[0].title === 'Continuity' && asked[0].parts.map((p) => p.start).join() === '0,1200,2400,3600'
  && asked[0].parts[1].text.startsWith('words about topic 1 at 1200') && !asked[0].parts[1].text.includes('topic 2'), 'Claude was sent what is said in each part');
ok(!JSON.stringify(db.stores[0].data).includes('words about'), 'what is said in a lecture is never saved with your data');

// 🧠 a quiz on its second part
await page.goto(BASE + `/watch?v=${lec().id}&p=1&play=0`);
const quiz = page.locator('details.quiz');
await quiz.locator('summary', { hasText: '🧠 Quiz me on this chapter' }).click();
ok((await quiz.innerText()).includes('Claude writes 5 questions on this chapter from what is said in it (from its subtitles).'), 'the quiz uses what is said in this part');
await quiz.getByRole('button', { name: '🧠 Make 5 questions' }).click();
await quiz.locator('fieldset').nth(4).waitFor();
const qa = asked.at(-1);
ok(qa.do === 'quiz' && qa.course === 'Continuity' && qa.lecture === 'Continuity' && qa.chapter === 'Topic 1' && qa.others.join() === 'Topic 0,Topic 2,Topic 3'
  && qa.transcript.startsWith('words about topic 1 at 1200') && !qa.transcript.includes('topic 2'), 'Claude was asked about this part, with what is said in it');
await quiz.locator('fieldset').nth(0).getByLabel('A', { exact: true }).check(); // right: the answer is A
await quiz.locator('fieldset').nth(1).getByLabel('A', { exact: true }).check(); // wrong: the answer is B
ok((await quiz.locator('fieldset').nth(0).innerText()).includes('✅ Right. Because 0.') && (await quiz.locator('fieldset').nth(1).innerText()).includes("❌ It's B. Because 1."), 'answers say right or wrong, and why');
ok((await quiz.locator('.score').innerText()) === '1 of 2 right · 3 to go', 'the score so far');
await page.screenshot({ path: `${shots}/quiz.png`, fullPage: true });
await quiz.getByRole('button', { name: '🃏 Keep the ones I missed as flashcards' }).click();
await page.getByText('🃏 Made 1 card', { exact: true }).waitFor();
await until(() => (db.stores[0].data.cards || []).some((c) => c.q === 'Question 1?' && c.a === 'B\n\nBecause 1.' && c.src === 'ai' && c.v === lec().id && c.k === '1200'), 'the missed one became a flashcard of this part, saved');
await quiz.getByRole('button', { name: '🃏 Keep all as flashcards' }).click();
await page.getByText('🃏 Made 4 cards').waitFor();
ok(true, 'keeping all adds only the new ones');
failNext = 'Claude is busy right now (rate limit). Try again in a minute';
await quiz.getByRole('button', { name: '↻ New questions' }).click();
await quiz.getByText('🧠 Claude is busy right now (rate limit). Try again in a minute').waitFor();
ok((await quiz.locator('fieldset').count()) === 5, 'a problem is said, and the questions stay');
failNext = '';
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(300);
ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the quiz fits on a phone');
await quiz.screenshot({ path: `${shots}/quiz-phone.png` });
await page.setViewportSize({ width: 1280, height: 860 });
await page.reload();
await page.locator('details.quiz summary').click();
ok((await page.locator('details.quiz').innerText()).includes('from what is said in it'), 'reloading the tab keeps what is said (for this visit only)');

// ---- 📎 PDFs and pictures with your material: your own private folder in Supabase Storage ----
const PDF = Buffer.from('%PDF-1.4\n1 0 obj <</Type/Catalog>> endobj\ntrailer <</Root 1 0 R>>\n%%EOF\n');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
await page.goto(BASE + '/study?tab=material');
await page.getByPlaceholder('e.g. NCERT Physics Part 1').fill('Biology');
await page.locator('textarea').first().fill('Cells — 45m\nGenetics 1h');
await page.getByLabel('＋ PDFs or pictures (optional)').setInputFiles([{ name: 'cells.pdf', mimeType: 'application/pdf', buffer: PDF }]);
await page.getByRole('button', { name: 'Add it', exact: true }).click();
await page.getByText("“Biology” was added. Adding files isn't switched on for this site yet.").waitFor();
ok(storage.objects.size === 0, "📎 before the site's storage is set up (supabase/storage.sql), adding a file says so, and the material is still added");
storage.on = true; // the SQL is run
const bio = page.locator('.mat', { hasText: 'Biology' });
await bio.getByRole('button', { name: 'Files', exact: true }).click();
await bio.locator('.files input[type=file]').setInputFiles([
  { name: 'cells.pdf', mimeType: 'application/pdf', buffer: PDF },
  { name: 'diagram.png', mimeType: 'image/png', buffer: PNG },
]);
await page.getByText('📎 Added 2 files.').waitFor();
const bioId = () => db.stores[0].data.courses.find((c) => c.title === 'Biology')?.id;
await until(() => db.stores[0].data.courses.find((c) => c.title === 'Biology')?.files?.length === 2, 'the 2 files are on the material, saved in the account');
const keys = [...storage.objects.keys()];
ok(keys.length === 2 && keys.every((k) => k.startsWith(`${ME}/${bioId()}/`)), 'the files went to your own folder, under the material');
ok(storage.objects.get(keys[0]).type === 'application/pdf' && storage.objects.get(keys[0]).bytes.equals(PDF) && storage.objects.get(keys[1]).type === 'image/png',
  'each with its own type, byte for byte');
await page.waitForFunction(() => { const i = document.querySelector('.files .pics img'); return i && i.complete && i.naturalWidth > 0; });
ok((await bio.locator('.files .frow a.fname').getAttribute('href')).startsWith(SB + `/storage/v1/object/sign/materials/${ME}/`),
  'the picture shows, and the PDF opens, by a link that works for an hour');
await bio.screenshot({ path: `${shots}/files.png` });
storage.full = true; // 100 MB used, or the site's 800 MB
await bio.locator('.files input[type=file]').setInputFiles([{ name: 'more.pdf', mimeType: 'application/pdf', buffer: PDF }]);
await page.getByText('No room for more files: each account can keep 100 MB, and the site has a limit for everyone together.').waitFor();
ok(storage.objects.size === 2, 'when there is no room left, it says so');
storage.full = false;
await bio.getByRole('button', { name: 'Delete diagram.png' }).click();
await bio.locator('.files .sure').getByRole('button', { name: 'Delete', exact: true }).click();
await page.getByText('🗑 Deleted diagram.png').waitFor();
ok(storage.objects.size === 1 && storageCalls.some(([m, x]) => m === 'DELETE' && x === 'object/materials'), 'deleting a file deletes it from your folder');
await bio.getByRole('button', { name: 'Edit', exact: true }).click();
await bio.getByRole('button', { name: 'Delete this material…' }).click();
await bio.getByRole('button', { name: 'Yes, delete it' }).click();
await page.getByText('🗑 Deleted', { exact: true }).waitFor();
ok(storage.objects.size === 0, 'deleting the material deletes its files too');
await until(() => !db.stores[0].data.courses.some((c) => c.title === 'Biology'), 'and the material is gone from the account');

// ---- your data comes back from the account; signing out leaves nothing behind ----
await page.goto(BASE + '/');
await page.locator('.hboard .sub').first().waitFor();
ok(true, 'after a reload your courses come back from the account');
await page.goto(BASE + '/settings');
await page.getByRole('button', { name: 'Sign out' }).click();
await page.getByText('Start free with Google').first().waitFor();
const left = await page.evaluate(() => Object.keys(localStorage));
ok(!left.some((x) => x.startsWith('chapterbox:') || x.startsWith('sb-')), 'signed out: none of your data is left in this browser');
ok(!(await page.evaluate(() => Object.keys(sessionStorage))).some((x) => x.startsWith('chapterbox:')), '…nor what was said in lectures');
ok(!errors.length, 'no errors on the page' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log('cloud check passed');
