// 📲🔔 ChapterBox as an app, and daily reminders, checked in a browser against the pretend Supabase (e2e/fakesb.mjs):
// the manifest and icons, the service worker (opens offline, shows a pushed reminder), Settings → Daily reminder (asks
// permission, subscribes this browser, saves the reminder, or a calendar event instead), 🔥 the streak on Home, the
// offers on Home (a reminder, then installing), and the iPhone way (on the Home Screen first).
// Run like e2e/cloud.mjs (a build with the pretend project's settings, served on :3100), then: node e2e/app.mjs
// (The browser's push service is pretend too: PushManager.subscribe gives a made-up address, as headless Chrome
// can't reach Google's. supabase/functions/reminders, which sends them, is checked in tests/webpush.test.ts.)
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { db, ME, push, pretendSupabase, SB, session } from './fakesb.mjs';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:3100';
const shots = path.resolve(import.meta.dirname, 'shots');
mkdirSync(shots, { recursive: true });
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok -', m); };
const until = async (fn, what, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (await fn()) return ok(true, what);
  throw new Error('FAILED (waited ' + ms / 1000 + ' s): ' + what);
};
const dayIn = (tz, back = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(Date.now() - back * 86400_000));
const K = dayIn('Asia/Kolkata'), Y = dayIn('Asia/Kolkata', 1);
const calls = (fn) => push.calls.filter(([f]) => f === fn).map(([, a]) => a);

/** An account that has studied yesterday (66 min) and today (25 min): a 2-day streak, today counted. */
function account(settings = {}) {
  db.stores = [{ user_id: ME, version: 1, data: {
    videos: [], courses: [], currentId: null, py: { tz: 'Asia/Kolkata' },
    stats: { [Y]: { s: 3960 }, [K]: { s: 1500 } },
    settings: { autoNext: true, start: { at: K, exam: 'jee' }, tour: K, ...settings },
  } }];
}

// the browser's push service, pretend (kept in localStorage so it lasts across page loads)
function pretendPush() {
  const P = window.PushManager?.prototype;
  if (!P) return;
  const make = (ep, key) => ({
    endpoint: ep,
    options: { applicationServerKey: new Uint8Array(key).buffer, userVisibleOnly: true },
    toJSON: () => ({ endpoint: ep, expirationTime: null, keys: { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' } }),
    unsubscribe: async () => (localStorage.removeItem('e2e:sub'), true),
  });
  P.subscribe = async function (o) {
    if (Notification.permission !== 'granted') throw new DOMException('Registration failed - permission denied', 'NotAllowedError');
    const key = Array.from(new Uint8Array(o.applicationServerKey));
    const ep = 'https://fcm.googleapis.com/fcm/send/e2e-' + Math.random().toString(36).slice(2, 10);
    localStorage.setItem('e2e:sub', JSON.stringify({ ep, key }));
    return make(ep, key);
  };
  P.getSubscription = async function () {
    const s = JSON.parse(localStorage.getItem('e2e:sub') || 'null');
    return s ? make(s.ep, s.key) : null;
  };
}

const browser = await chromium.launch({ channel: 'chromium' }); // full Chromium: the headless shell says notifications are blocked
const errors = [];
async function newContext(opts = {}, init = []) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true, ...opts });
  await context.route(SB + '/**', pretendSupabase);
  await context.route('https://i.ytimg.com/**', (r) => r.fulfill({ status: 404, body: '' }));
  await context.addInitScript(([key, v]) => {
    try {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem(key, v);
        sessionStorage.setItem('seeded', '1');
      }
    } catch {}
  }, ['sb-fakeproj-auth-token', JSON.stringify(session)]);
  for (const f of init) await context.addInitScript(f);
  return context;
}

// ================= the app: manifest, icons, service worker, offline =================
account();
let context = await newContext({}, [pretendPush]);
await context.grantPermissions(['notifications'], { origin: BASE });
let page = await context.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(BASE + '/');
await page.locator('.todaybox').waitFor();
const man = await (await page.request.get(BASE + '/manifest.webmanifest')).json();
ok(man.display === 'standalone' && man.start_url && man.id === '/' && man.icons.some((i) => i.purpose === 'maskable' && i.sizes === '512x512'), 'manifest: opens full screen, with a maskable icon for Android');
for (const i of man.icons) {
  const r = await page.request.get(BASE + i.src);
  ok(r.ok() && (r.headers()['content-type'] || '').startsWith('image/'), `icon ${i.src} is there`);
}
ok((await page.request.get(BASE + '/badge-72.png')).ok(), 'the small badge icon for notifications is there');
ok(await page.locator('link[rel="apple-touch-icon"]').count() > 0 && (await page.locator('meta[name="apple-mobile-web-app-capable"], meta[name="mobile-web-app-capable"]').count()) > 0,
  'iPhone: a home screen icon, and it opens full screen');
await until(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.active), 'the service worker is installed');
await page.reload(); // now the page and its files go through it (and are kept)
await page.locator('.todaybox').waitFor();
ok(await page.evaluate(() => !!navigator.serviceWorker.controller), 'and looks after the site');
await context.setOffline(true);
await page.goto(BASE + '/');
ok((await page.title()).includes('ChapterBox') && (await page.locator('body').innerText()).includes('ChapterBox'), 'offline: the site still opens');
await context.setOffline(false);

// ================= 🔥 Home =================
await page.goto(BASE + '/');
await page.locator('.todaybox .streakrow').waitFor();
const row = await page.locator('.todaybox .streakrow').innerText();
ok(/🔥\s*2\s*days/.test(row) && row.includes('Today counts ✓ Come back tomorrow for 3.'), 'Home: the streak, big, and that today counts');
ok((await page.locator('.todaybox .stats').innerText()).includes('best streak'), 'and the best streak');
await page.locator('.remindbar', { hasText: 'Never miss a day' }).waitFor({ timeout: 5000 }).catch(() => {});
ok(await page.locator('.remindbar', { hasText: 'Never miss a day' }).count() === 1, 'Home offers a daily reminder');
await page.locator('.todaybox').screenshot({ path: `${shots}/home-streak.png` });

// ================= 🔔 Settings → Daily reminder =================
await page.goto(BASE + '/settings');
const card = page.locator('#reminder');
await card.waitFor();
await card.screenshot({ path: `${shots}/reminder-off.png` });
ok(!(await card.getByRole('checkbox', { name: 'Daily reminder' }).isChecked()), 'Settings: the reminder starts off');
push.calls.length = 0;
await card.getByRole('checkbox', { name: 'Daily reminder' }).click();
await page.getByText('🔔 Reminder on: every day at 7:00 PM').waitFor();
ok(push.key, "the site's push key was made on first use (by the reminders function)");
const sub = db.push_subs.find((x) => x.user_id === ME && x.active);
ok(sub && sub.endpoint.startsWith('https://fcm.googleapis.com/fcm/send/e2e-'), 'this browser is subscribed, and its address saved for your account');
const rem = db.reminders.find((x) => x.user_id === ME);
ok(rem && rem.enabled && rem.at_min === 1140 && rem.tz === 'Asia/Kolkata' && rem.day === K && rem.streak === 2 && rem.goal === 3600 && rem.today === 1500,
  'the reminder: 7 PM your time, with today’s numbers (25 min of a 1 h goal, 2-day streak)');
await until(async () => (db.stores[0].data.settings.remind || {}).on === true, 'and it is in your settings');
await page.waitForTimeout(1200);
ok(db.stores[0].data.settings.remind.on === true, 'and stays on (opening Settings changes nothing by itself)');
await card.getByText('✓ On, every day at 7:00 PM').waitFor();
await card.screenshot({ path: `${shots}/reminder-on.png` });
await until(() => calls('save_push_sub').length >= 2, 'this browser’s address is checked again in the background (browsers renew them)');
push.calls.length = 0;
await card.getByLabel('Reminder time').fill('20:30');
await page.getByText('🔔 Every day at 8:30 PM').waitFor();
ok(calls('set_reminder').at(-1)?.p_at === 1230 && calls('save_push_sub').length === 0, 'a new time is saved (nothing to ask again)');
// the calendar way
await card.getByText('Or a reminder in your calendar').click();
const g = new URL(await card.getByRole('link', { name: 'Google Calendar' }).getAttribute('href'));
ok(g.searchParams.get('dates')?.endsWith('T210000') && g.searchParams.get('dates')?.includes('T203000/') && g.searchParams.get('recur') === 'RRULE:FREQ=DAILY' && g.searchParams.get('ctz') === 'Asia/Kolkata',
  'Google Calendar: a daily event at 8:30 PM');
const [dl] = await Promise.all([page.waitForEvent('download'), card.getByRole('button', { name: 'Apple or Outlook (.ics)' }).click()]);
const ics = readFileSync(await dl.path(), 'utf8');
ok(dl.suggestedFilename() === 'chapterbox-daily-study.ics' && /DTSTART;TZID=Asia\/Kolkata:\d{8}T203000/.test(ics) && ics.includes('RRULE:FREQ=DAILY'), '.ics for Apple Calendar or Outlook');

// a pushed reminder shows as a notification (sent to the service worker the way a push service does)
const cdp = await context.newCDPSession(page);
const regs = [];
cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => regs.push(...e.registrations));
await cdp.send('ServiceWorker.enable');
await until(() => regs.some((r) => r.scopeURL.startsWith(BASE)), 'the service worker can be reached');
const regId = regs.find((r) => r.scopeURL.startsWith(BASE)).registrationId;
await cdp.send('ServiceWorker.deliverPushMessage', { origin: BASE, registrationId: regId, data: JSON.stringify({ title: '🔥 Keep your 2-day streak', body: 'Study for just 5 minutes today to keep it going.', url: '/?from=reminder', tag: 'daily-reminder' }) });
let shown = [];
for (let i = 0; i < 30 && !shown.some((n) => n.title === '🔥 Keep your 2-day streak'); i++) {
  await page.waitForTimeout(150);
  shown = await page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ title: n.title, body: n.body, tag: n.tag, url: n.data?.url })));
}
const n = shown.find((x) => x.title === '🔥 Keep your 2-day streak');
ok(n && n.body === 'Study for just 5 minutes today to keep it going.' && n.tag === 'daily-reminder' && n.url === '/?from=reminder', 'a pushed reminder shows as a notification that opens Home');

// Home: the time beside the streak; the numbers stay current
push.calls.length = 0;
await page.goto(BASE + '/');
ok((await page.locator('.todaybox .streakrow').innerText()).includes('🔔 8:30 PM'), 'Home: the reminder time beside the streak');
ok(await page.locator('.remindbar').count() === 0, 'and no more offer');
await until(() => calls('set_reminder').length > 0, 'the reminder’s numbers are sent again on a visit', 6000);
// off
push.calls.length = 0;
await page.goto(BASE + '/settings');
await until(() => calls('save_push_sub').length >= 1, 'each visit checks this browser’s address again');
push.calls.length = 0;
await page.locator('#reminder').getByRole('checkbox', { name: 'Daily reminder' }).click();
await page.getByText('Reminder off').waitFor();
ok(calls('set_reminder').at(-1)?.p_enabled === false && calls('drop_push_sub').length === 1 && !db.push_subs.some((x) => x.active), 'off: for your account, and this browser unsubscribed');
ok(await page.evaluate(() => !localStorage.getItem('e2e:sub')), 'the browser’s subscription is gone');
await context.close();

// ================= a phone: the offer on Home, then installing =================
account({ remind: undefined });
db.reminders = [];
db.push_subs = [];
context = await newContext({ ...devices['Pixel 7'] }, [pretendPush]);
await context.grantPermissions(['notifications'], { origin: BASE });
page = await context.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(BASE + '/');
const offer = page.locator('.remindbar', { hasText: 'Never miss a day' });
await offer.waitFor();
await page.screenshot({ path: `${shots}/home-remind-offer.png` });
await offer.getByLabel('Reminder time').fill('06:30');
await offer.getByRole('button', { name: 'Turn on' }).click();
await page.getByText('Done: a reminder every day at 6:30 AM').waitFor();
ok(db.reminders[0]?.at_min === 390 && db.push_subs.length === 1, 'Home: one tap turns on a reminder at the time you pick');
await page.goto(BASE + '/');
await page.locator('.todaybox').waitFor();
ok(await page.locator('.remindbar').count() === 0, 'no install offer until the browser offers installing');
await page.evaluate(() => {
  const e = new Event('beforeinstallprompt', { cancelable: true });
  e.prompt = async () => void (window.__prompted = true);
  e.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });
  window.dispatchEvent(e);
});
const inst = page.locator('.remindbar', { hasText: 'Put ChapterBox on your home screen' });
await inst.waitFor();
await page.screenshot({ path: `${shots}/home-install-offer.png` });
await inst.getByRole('button', { name: 'Install' }).click();
await page.getByText('📲 Installed').waitFor();
ok(await page.evaluate(() => window.__prompted) && (await inst.count()) === 0, 'Install shows the browser’s own install question, then the offer goes');
await page.goto(BASE + '/settings');
await page.locator('#install').waitFor();
ok(await page.locator('#install').getByRole('button').count() === 0 && (await page.locator('#install').innerText()).includes('Add to Home screen'),
  'Settings → Install the app: without the browser’s offer, where to find it in the menu');
await context.close();

// ================= iPhone: on the Home Screen first =================
account();
context = await newContext({ ...devices['iPhone 13'] }, [() => void delete window.PushManager]); // Safari outside the Home Screen has no push
page = await context.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(BASE + '/');
await page.locator('.todaybox').waitFor();
ok(await page.locator('.remindbar', { hasText: 'Never miss a day' }).count() === 0, 'iPhone: no reminder offer that can’t work here');
const ios = page.locator('.remindbar', { hasText: 'Put ChapterBox on your home screen' });
await ios.waitFor();
ok((await ios.innerText()).includes('Add to Home Screen') && (await ios.innerText()).includes('can remind you to study'), 'but how to put it on the Home Screen (which reminders need)');
await page.screenshot({ path: `${shots}/iphone-home.png` });
await page.goto(BASE + '/settings');
await page.locator('#reminder').waitFor();
ok((await page.locator('#reminder').innerText()).includes('reminders work once ChapterBox is on your Home Screen') && (await page.locator('#reminder').getByRole('checkbox').count()) === 0,
  'Settings says so too (and has no switch that can’t work there)');
ok((await page.locator('#install').innerText()).includes('Add to Home Screen'), 'with the steps under Install the app');
await page.locator('#reminder').screenshot({ path: `${shots}/iphone-reminder.png` });
await context.close();

ok(!errors.length, 'no errors on the page' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log('app check passed');
