// A pretend Supabase for the browser checks (e2e/cloud.mjs, e2e/dayone.mjs): sign-in, the tables and functions of
// supabase/*.sql with their rules (who sees and changes what), and Storage. Nothing real is needed or touched.
import { randomUUID } from 'node:crypto';

export const SB = 'https://fakeproj.supabase.co';
export const ME = '11111111-1111-4111-8111-111111111111', ASHA = '22222222-2222-4222-8222-222222222222';
export const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
export const EXP = 4102444800; // 2100: the test sign-in never runs out
export const user = { id: ME, aud: 'authenticated', role: 'authenticated', email: 'punit@example.com', user_metadata: { full_name: 'Punit Test' }, app_metadata: { provider: 'google' } };
export const session = {
  access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: ME, exp: EXP, aud: 'authenticated', role: 'authenticated', email: user.email })}.dGVzdA`,
  token_type: 'bearer', expires_in: 3600, expires_at: EXP, refresh_token: 'refresh-test', user,
};
export const db = { stores: [], profiles: [], daily: [], groups: [], members: [], starters: [], reminders: [], push_subs: [] };
// 🔔 the site's public push key (supabase/reminders.sql): null until the reminders function first runs
export const push = { key: null, calls: [] };
const PUSH_KEY = 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM';
export const writes = []; // every change: [method, table]
const KEY = { profiles: ['id'], daily: ['user_id', 'day'], stores: ['user_id'] };
const myGroups = () => db.members.filter((m) => m.user_id === ME).map((m) => m.group_id);
const mates = () => new Set([ME, ...db.members.filter((m) => myGroups().includes(m.group_id)).map((m) => m.user_id)]);
// who sees what: the rules in supabase/web.sql and supabase/setup.sql
export const canSee = {
  starters: () => true, // supabase/starters.sql: everyone reads them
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

export const rpc = {
  // 🔔 supabase/reminders.sql
  push_key() {
    return { status: 200, body: push.key };
  },
  save_push_sub({ p_endpoint, p_p256dh, p_auth }) {
    push.calls.push(['save_push_sub', p_endpoint]);
    if (!/^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)\//.test(p_endpoint || ''))
      return err(400, 'P0001', 'This browser\'s push service isn\'t supported');
    if (!/^[A-Za-z0-9_-]{86,88}=*$/.test(p_p256dh || '') || !/^[A-Za-z0-9_-]{21,24}=*$/.test(p_auth || '')) return err(400, 'P0001', 'Bad push keys');
    const have = db.push_subs.find((x) => x.endpoint === p_endpoint);
    if (have) Object.assign(have, { user_id: ME, p256dh: p_p256dh, auth: p_auth, active: true });
    else db.push_subs.push({ endpoint: p_endpoint, user_id: ME, p256dh: p_p256dh, auth: p_auth, active: true });
    return { status: 200, body: null };
  },
  drop_push_sub({ p_endpoint }) {
    push.calls.push(['drop_push_sub', p_endpoint]);
    for (const x of db.push_subs) if (x.endpoint === p_endpoint && x.user_id === ME) x.active = false;
    return { status: 200, body: null };
  },
  set_reminder(a) {
    push.calls.push(['set_reminder', a]);
    if (!(a.p_at >= 0 && a.p_at <= 1439)) return err(400, 'P0001', 'Pick a time');
    if (!a.p_tz) return err(400, 'P0001', 'Unknown time zone');
    const row = { user_id: ME, enabled: a.p_enabled ?? true, at_min: a.p_at, tz: a.p_tz, day: a.p_day, today: a.p_today, goal: a.p_goal, streak: a.p_streak, since: a.p_since };
    const have = db.reminders.find((x) => x.user_id === ME);
    if (have) Object.assign(have, row);
    else db.reminders.push(row);
    return { status: 200, body: null };
  },
  group_preview({ p_code }) { // supabase/setup.sql: what an invite link shows (signed out too)
    const g = db.groups.find((x) => x.code === String(p_code).trim().toUpperCase());
    if (!g) return { status: 200, body: null };
    const owner = db.profiles.find((p) => p.id === g.owner);
    return { status: 200, body: { name: g.name, about: g.about, owner: owner?.name || '', members: db.members.filter((m) => m.group_id === g.id).length } };
  },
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
export const storage = { on: false, full: false, objects: new Map() }; // path → { type, bytes }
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
export const storageCalls = [];

export async function pretendSupabase(route) {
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
  if (p === '/functions/v1/reminders' && method === 'GET') { // its first run makes the key pair
    push.key ??= PUSH_KEY;
    return send({ status: 200, body: { key: push.key } });
  }
  if (!p.startsWith('/rest/v1/')) return send(err(404, 'PGRST000', 'not here'));
  const body = req.postData() ? JSON.parse(req.postData()) : undefined;
  const name = p.slice('/rest/v1/'.length);
  const open = name === 'rpc/group_preview' || name === 'rpc/push_key' || (name === 'starters' && method === 'GET'); // granted to anon too
  if (h.authorization !== `Bearer ${session.access_token}` && !open) return send(err(401, 'PGRST301', 'JWT expired'));
  if (name.startsWith('rpc/')) {
    const fn = rpc[name.slice(4)];
    return send(fn ? fn(body) : err(404, 'PGRST202', `Could not find the function public.${name.slice(4)}`));
  }
  return send(table(method, name, url.searchParams, body, h.prefer));
}

