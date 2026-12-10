// The first day of someone new, checked in a browser against the pretend Supabase (e2e/fakesb.mjs):
//  A. Riya's WhatsApp invite: the landing page says whose group it is; after sign-in one tap joins it; then JEE, the
//     suggested lectures added with one tap (from the kept copies, no YouTube), and straight into Watch with the first
//     chapter playing and "your first 5 minutes" filling up under it; leaving the page saves the seconds played up to
//     then. Home, while you're new, is short (▶ Continue, your first 5 minutes) and shows what friends did today, with
//     a 👋 nudge; "Show everything" opens the rest. Friends has the WhatsApp invite; Courses adds more starters.
//  B. No invite: NEET, straight into Watch; Home then invites you to make a group, which gives a WhatsApp link.
//  C. Programming: tap two languages, pick a course for each (one long video with chapters): C's first chapter plays.
//  D. ECE: tap two subjects, pick GATE Wallah's Hinglish one-shots for one (2-hour lectures without chapters, cut into
//     30-minute parts) and keep the suggested course for the other (two playlists): the first part plays, no 🧩 task.
// Run like e2e/cloud.mjs (a build with the pretend project's settings, served on :3100), then: node e2e/dayone.mjs
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { ASHA, db, ME, pretendSupabase, rpc, SB, session, writes } from './fakesb.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:3100';
const shots = path.resolve(import.meta.dirname, 'shots');
mkdirSync(shots, { recursive: true });
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok -', m); };
const until = async (fn, what, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (await fn()) return ok(true, what);
  throw new Error('FAILED (waited ' + ms / 1000 + ' s): ' + what);
};
const dayIn = (tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());

// ---- the kept copies of the starter playlists (made up: 3 lectures each, the second without chapters) ----
const JEE = ['PLxyGaR3hEy3gYPGsrnKx-XAi3yV6rocEx', 'PLxyGaR3hEy3hVmPjmool3j3U78cTYxYq-', 'PLxyGaR3hEy3jWivnsFTb5uvzpHZK3qvDj', 'PLxyGaR3hEy3hUTwPWVhqBOR0l_1o3vyCs', 'PLxyGaR3hEy3hJnlzYRfM6-sFuIEj0WRoC'];
const NEET = ['PLru9htpOg_gdu2KTm-9x3I0POx4gcR8GF', 'PLru9htpOg_gfntexp5UewLaoKphx6H8ix', 'PLru9htpOg_gdafDcr6je8zPI62LosWk_Y', 'PLsgHooHkqhhOpw_jgw7uGzmrWiGT2axH3'];
[...JEE, ...NEET].forEach((id, n) => {
  const y = (i) => (`v${n}x${i}`.padEnd(11, 'q')).slice(0, 11);
  db.starters.push({ id, data: { p: { id, t: `YouTube's long title ${n}` }, at: '2026-12-08T16:00:00Z', v: [
    { y: y(0), t: `Topic ${n}.1 in One Shot`, d: 9000, c: [[0, 'Introduction'], [600, 'Basics'], [4000, 'PYQs']] },
    { y: y(1), t: `Topic ${n}.2 in One Shot`, d: 7200, c: [] },
    { y: y(2), t: `Topic ${n}.3 in One Shot`, d: 5400, c: [[0, 'Start'], [2700, 'Questions']] },
  ] } });
});
// programming courses are one long video each (its id is the starter's id): C's suggested one, Python's first in English
const CODE = { c: 'irqbmMNs2Bo', python: 'rfscVS0vtbw' };
for (const [lang, id] of Object.entries(CODE))
  db.starters.push({ id, data: { p: { id, t: `${lang} full course` }, at: '2026-12-08T16:00:00Z', v: [
    { y: id, t: `${lang} Tutorial for Beginners (full course)`, d: 36000, c: [[0, 'Introduction'], [900, 'Install and first program'], [4000, 'Variables'], [9000, 'Loops']] },
  ] } });
// ECE courses are playlists: GATE Wallah's network theory one-shots (no chapters), Engineering Funda's communication (two)
const ECE = { gwNetwork: 'PL3eEXnCBViH9LW7TOfUqrMn3BYT-muw_z', analogComm: 'PLgwJf8NK-2e7uyUYrpgUUQowmRuKxRdwp', digitalComm: 'PLgwJf8NK-2e5PngHbdEadEun5XPvnn00N' };
db.starters.push(
  { id: ECE.gwNetwork, data: { p: { id: ECE.gwNetwork, t: 'Network Theory | EE, ECE, IN | GATE & ESE Crash Course 2026' }, at: '2026-12-10T08:00:00Z', v: [
    { y: 'gwNetwork01', t: 'Network Theory 01: Basis of Network Theory Part -01 | GATE & ESE Crash Course 2026', d: 5460 },
    { y: 'gwNetwork02', t: 'Network Theory 02 : Basis of Network Theory Part 02 | GATE Crash Course 2026', d: 4620 },
  ] } },
  { id: ECE.analogComm, data: { p: { id: ECE.analogComm, t: 'Analog Communication' }, at: '2026-12-10T08:00:00Z', v: [
    { y: 'analogCom01', t: 'Introduction to Communication Systems', d: 1500, c: [[0, 'What a communication system is'], [600, 'Why we modulate']] },
  ] } },
  { id: ECE.digitalComm, data: { p: { id: ECE.digitalComm, t: 'Digital Communication' }, at: '2026-12-10T08:00:00Z', v: [
    { y: 'digitalCo01', t: 'Sampling Theorem', d: 1200, c: [[0, 'Sampling'], [700, 'Aliasing']] },
  ] } },
);

// ---- Riya's group, and her friend Kabir who hasn't studied today ----
const RIYA = ASHA, KABIR = '33333333-3333-4333-8333-333333333333';
const k = dayIn('Asia/Kolkata');
db.profiles.push(
  { id: RIYA, name: 'Riya Sharma', status: '', tz: 'Asia/Kolkata', day: k, today: 7800, goal: 7200, streak: 9, since: null, updated_at: new Date().toISOString() },
  { id: KABIR, name: 'Kabir', status: '', tz: 'Asia/Kolkata', day: k, today: 0, goal: 3600, streak: 4, since: null, updated_at: new Date().toISOString() },
);
db.groups.push({ id: 'g-riya', name: 'Night owls', about: 'JEE 2027, every night', code: 'RIYA2027', owner: RIYA, goal: 0, created_at: new Date().toISOString() });
db.members.push({ group_id: 'g-riya', user_id: RIYA, joined_at: new Date().toISOString() }, { group_id: 'g-riya', user_id: KABIR, joined_at: new Date().toISOString() });

const browser = await chromium.launch();
const errors = [];
const fakeYouTube = () => {
  window.YT = { Player: class {
    constructor(el, o) {
      this.o = o; this.vid = o.videoId; this.t = o.playerVars.start || 0; this.state = o.playerVars.autoplay ? 1 : 5;
      const f = document.createElement('iframe'); el.replaceWith(f);
      this.iv = setInterval(() => { if (this.state === 1) this.t += 1; }, 100);
      setTimeout(() => o.events?.onReady?.({ target: this }), 50);
    }
    getPlayerState() { return this.state; } getCurrentTime() { return this.t; } getDuration() { return 9000; }
    getVideoUrl() { return 'https://www.youtube.com/watch?v=' + this.vid; } getVideoData() { return { video_id: this.vid }; }
    loadVideoById(x) { this.vid = x.videoId; this.t = x.startSeconds || 0; this.state = 1; } cueVideoById(x) { this.vid = x.videoId; this.state = 5; }
    pauseVideo() { this.state = 2; } seekTo(t) { this.t = t; } playVideo() { this.state = 1; } setPlaybackRate() {} getPlaybackRate() { return 10; }
    isMuted() { return false; } mute() {} unMute() {} destroy() { clearInterval(this.iv); }
  } };
};
// Leaving the page, the way a browser tells it: when the tab is hidden, each 'visibilitychange' listener runs and the
// promise jobs it started run before the next listener (a script's own dispatchEvent runs them all first, which would
// hide the order mattering). window.__visibility('hidden' | 'visible') plays that out.
const realVisibility = () => {
  const add = Document.prototype.addEventListener, remove = Document.prototype.removeEventListener, them = new Set();
  Document.prototype.addEventListener = function (type, fn, o) {
    if (type === 'visibilitychange' && this === document) them.add(fn);
    return add.call(this, type, fn, o);
  };
  Document.prototype.removeEventListener = function (type, fn, o) {
    if (type === 'visibilitychange' && this === document) them.delete(fn);
    return remove.call(this, type, fn, o);
  };
  window.__visibility = async (state) => {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
    const e = new Event('visibilitychange', { bubbles: true });
    for (const fn of [...them]) {
      if (typeof fn === 'function') fn.call(document, e);
      else fn.handleEvent(e);
      await new Promise((r) => setTimeout(r, 0));
    }
  };
};
async function newContext(signedIn, viewport = { width: 1280, height: 860 }) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' }); // (e2e/app.mjs checks the service worker)
  await context.route(SB + '/**', pretendSupabase);
  await context.addInitScript(fakeYouTube);
  await context.addInitScript(realVisibility);
  if (signedIn) await signIn(context);
  return context;
}
async function signIn(context) {
  await context.addInitScript(([key, v]) => {
    try {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem(key, v);
        sessionStorage.setItem('seeded', '1');
      }
    } catch {}
  }, ['sb-fakeproj-auth-token', JSON.stringify(session)]);
}
const youtubeCalls = [];
async function watchApi(context) {
  await context.route(BASE + '/api/youtube**', (route) => {
    const u = new URL(route.request().url());
    youtubeCalls.push(u.search);
    if (u.searchParams.get('status')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ key: false }) });
    return route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'YouTube answered 429' }) });
  });
}

// ================= A. opened from Riya's WhatsApp invite =================
let context = await newContext(false, { width: 390, height: 844 });
await watchApi(context);
let page = await context.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(BASE + '/join?code=riya2027&ref=wa-invite');
await page.getByText('Riya invited you to study together').waitFor();
ok((await page.locator('.invitebar').innerText()).includes('in “Night owls” (2 people so far).'), 'signed out: the invite says whose group it is and how many are in it');
ok(await page.evaluate(() => JSON.parse(localStorage.getItem('chapterbox:ref') || '{}').ref) === 'wa-invite', 'the sign-up is tagged as coming from an invite');
ok(await page.evaluate(() => JSON.parse(localStorage.getItem('chapterbox:invite') || '{}').code) === 'RIYA2027', 'the invite is remembered through the sign-in');
await page.screenshot({ path: `${shots}/join-signed-out.png` });

// "Continue with Google" … and back on the invite link, signed in
await signIn(context);
await page.goto(BASE + '/join?code=RIYA2027&ref=wa-invite');
await page.getByRole('button', { name: 'Join “Night owls”' }).waitFor();
ok((await page.locator('main').innerText()).includes('Riya invited you to “Night owls” · 2 people'), 'signed in: the invite, with your Google name to edit');
ok((await page.locator('input[type=text]').first().inputValue()) === 'Punit Test', 'your Google name is offered');
await page.screenshot({ path: `${shots}/join-signed-in.png` });
await page.getByRole('button', { name: 'Join “Night owls”' }).click();
await page.getByRole('heading', { name: 'What do you want to study?' }).waitFor();
ok(db.members.some((m) => m.group_id === 'g-riya' && m.user_id === ME) && db.profiles.some((p) => p.id === ME && p.name === 'Punit Test'),
  'one tap: your profile is made and you are in the group; someone new goes on to pick their courses');
ok(await page.evaluate(() => !localStorage.getItem('chapterbox:invite')), 'the invite is used up');

// ---- the first day: JEE, the suggested lectures, one tap ----
ok((await page.locator('.exams').innerText()).includes('Learn to code: C, Python, C++, Java, HTML, CSS, JavaScript'), 'Programming is one of the choices');
ok((await page.locator('.exams').innerText()).includes('B.Tech and GATE: Networks, Electronics, Signals, Control, Communication, EMFT, Microprocessors, DSP'), 'and ECE');
await page.screenshot({ path: `${shots}/start-exam.png` });
await page.getByRole('button', { name: /^JEE/ }).click();
await page.getByRole('heading', { name: 'Your JEE lectures' }).waitFor();
ok(await page.locator('button.sopt.on').count() === 3, 'each subject has the suggested series picked');
ok((await page.locator('button.sopt.on').first().innerText()).includes('Manzil 2026'), "Physics: PW's Manzil 2026");
await page.screenshot({ path: `${shots}/start-pick.png`, fullPage: true });
ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the picker fits on a phone');
await page.getByRole('button', { name: 'Add 3 subjects' }).click();
await page.waitForURL(/\/watch\?v=/); // nothing in between: straight to the first lecture
await until(() => (db.stores[0]?.data.courses || []).length === 5, 'Physics, the three chemistry playlists and Maths are added and saved');
const s1 = db.stores[0].data;
ok(s1.courses.map((c) => c.title).join() === 'Physics · PW Manzil 2026,Physical Chemistry · PW Manzil 2026,Organic Chemistry · PW Manzil 2026,Inorganic Chemistry · PW Manzil 2026,Maths · PW Manzil 2026',
  'under their short names');
ok(s1.courses.every((c) => c.starter === 'jee') && s1.settings.exam === 'jee', 'remembered as JEE');
const lec = s1.videos.find((v) => v.ytId === 'v0x0qqqqqqq'), split = s1.videos.find((v) => v.ytId === 'v0x1qqqqqqq');
ok(lec.chapters.map((c) => c.title).join() === 'Introduction,Basics,PYQs', 'with their chapters, from the kept copy');
ok(split.chapters.map((c) => c.start).join() === '0,1800,3600,5400', 'a lecture without chapters is cut into 30-minute parts');
ok(!youtubeCalls.some((q) => !q.includes('status')), 'YouTube was never asked');
await page.locator('.cbl-item').first().waitFor();
ok((await page.locator('.cbl-item').first().innerText()).includes('Introduction') && (await page.locator('.wtop').innerText()).includes('Topic 0.1 in One Shot'),
  'adding them opens the first lecture of the first subject, at its first chapter');
await until(() => db.stores[0].data.settings.start?.exam === 'jee', 'the first day is marked done (Home won’t send you back)');

// ---- Watch, while you're new: your first 5 minutes fill up as the video plays ----
const line = page.locator('.firstmin');
ok((await line.innerText()).includes('Your first 5 minutes'), 'under the player: your first 5 minutes');
const shown = async () => {
  const m = /(\d+):(\d\d) \/ 5:00/.exec(await line.innerText());
  return m ? +m[1] * 60 + +m[2] : -1;
};
await until(async () => (await shown()) >= 5, 'they fill up while the video plays (counted every 5 seconds)', 12000);
await page.screenshot({ path: `${shots}/watch-first.png` });
// leaving the page (the phone's home button, another app, closing the tab): the save has the seconds played up to then,
// not only up to the player's last count (it counts every 5 s here, every 15 s for everyone else)
const studiedIn = (data) => Object.values(data?.stats || {}).reduce((a, d) => a + (d.s || 0) + (d.x || 0), 0);
const saves = [], saveStore = rpc.save_store;
rpc.save_store = (args) => (saves.push(studiedIn(args.p_data)), saveStore(args)); // what each save had
await page.waitForTimeout(3500); // ~3.5 s more played, not counted yet
const was = saves.length;
await page.evaluate(() => window.__visibility('hidden'));
await until(() => saves.length > was, 'leaving the page saves at once');
ok(saves[was] >= 8, `and that save has the time played until then (${saves[was]} s; the player last counted 5 s)`);
await page.evaluate(() => window.__visibility('visible'));
rpc.save_store = saveStore;

// ---- Home, while you're new: short, with what friends did today and a nudge for Kabir ----
await page.goto(BASE + '/');
await page.locator('.feed').waitFor();
const first = page.locator('.first');
ok((await first.textContent()).includes('Your first 5 minutes') && (await first.locator('.ft').innerText()) === 'Introduction'
  && (await first.getByRole('link', { name: '▶ Continue' }).getAttribute('href')).includes('&p=0'),
  'Home while you’re new: ▶ Continue the chapter you were on, and your first 5 minutes');
ok(await page.locator('.tasks').count() === 0 && await page.locator('.streakrow').count() === 0, 'not the whole dashboard yet');
await page.screenshot({ path: `${shots}/home-new.png`, fullPage: true });
const feedText = await page.locator('.feed').innerText();
ok(feedText.includes('Riya Sharma studied 2h 10m today · goal reached ✓') && feedText.includes('Kabir hasn’t studied yet today · 🔥 4-day streak on the line'),
  'Home: what your friends did today');
const nudge = await page.locator('.feed a.nudge').getAttribute('href');
ok(nudge.startsWith('https://wa.me/?text=') && decodeURIComponent(nudge).includes('Hey Kabir, study with me on ChapterBox today?'), '👋 a WhatsApp nudge for Kabir');
ok(await page.locator('.feed a.nudge').count() === 1, 'only for friends who haven’t studied');
await page.locator('.feed').screenshot({ path: `${shots}/home-feed.png` });
await page.getByRole('button', { name: 'Show everything: tasks, calendar, coach' }).click();
await page.locator('.todaybox .streakrow').waitFor();
ok(await page.locator('.tasks').count() === 1 && await page.locator('.first').count() === 0, '“Show everything” opens the whole Home');

// ---- Friends: the WhatsApp invite with the group's link ----
await page.goto(BASE + '/friends');
await page.getByText('3 members').waitFor();
await page.getByText('Night owls: invite friends, leave').click();
const wa = decodeURIComponent(await page.locator('details a.btn.wa').getAttribute('href'));
ok(wa.includes(`${BASE}/join?code=RIYA2027&ref=wa-invite`) && wa.includes('Punit here!'), 'Friends: Invite on WhatsApp sends the join link');

// ---- Courses: more starters, and a starter's link is read from its copy ----
await page.goto(BASE + '/courses');
await page.getByText('Popular free courses for JEE, NEET, programming and ECE').click();
ok(await page.locator('.starters button.sopt.on', { hasText: '✓ Added' }).count() === 3, 'Courses: the ones you have say ✓ Added');
await page.locator('details .tabs').getByRole('button', { name: 'Programming', exact: true }).click();
ok(await page.locator('.langs button').count() === 7 && await page.getByRole('button', { name: 'Pick a language' }).isDisabled(), 'Courses: Programming has its seven languages, none picked');
await page.locator('details .tabs').getByRole('button', { name: 'NEET', exact: true }).click();
await page.locator('button.sopt', { hasText: 'Aagaz 2026' }).nth(0).click(); // Physics: none
await page.locator('button.sopt', { hasText: 'Aagaz 2026' }).nth(1).click(); // Chemistry: none
await page.getByRole('button', { name: 'Add Biology' }).click();
await page.getByText('✓ Added Biology').waitFor();
await until(() => db.stores[0].data.courses.some((c) => c.title === 'Biology · ALLEN Aagaz 2026'), 'Courses: one more subject, with one tap');
await page.getByPlaceholder('https://www.youtube.com/playlist?list=…').fill('https://www.youtube.com/playlist?list=PLsgHooHkqhhOpw_jgw7uGzmrWiGT2axH3');
await page.getByRole('button', { name: 'Add', exact: true }).click();
await page.getByText('Added “Biology · Unacademy NCERT 360°”: 3 lectures').waitFor();
ok(!youtubeCalls.some((q) => !q.includes('status')), "pasting a starter playlist's link uses its copy, not YouTube");

// ---- Settings: how the site reads YouTube ----
await page.goto(BASE + '/settings');
await page.getByText('Works without setup, from YouTube').waitFor();
ok((await page.locator('.card', { hasText: 'Adding YouTube links' }).innerText()).includes('YOUTUBE_API_KEY'), 'Settings: what adding the YouTube key would change, and where');
await context.close();

// ================= B. no invite: NEET, then make your own group =================
const fresh = () => {
  for (const t of ['stores', 'profiles', 'members']) db[t] = db[t].filter((r) => (r.user_id || r.id) !== ME);
  db.groups = db.groups.filter((g) => g.owner !== ME);
};
fresh();
context = await newContext(true, { width: 390, height: 844 });
await watchApi(context);
page = await context.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(BASE + '/');
await page.getByRole('heading', { name: 'What do you want to study?' }).waitFor();
await page.getByRole('button', { name: /^NEET/ }).click();
await page.getByRole('button', { name: 'Add 3 subjects' }).click();
await page.waitForURL(/\/watch\?v=/);
await until(() => (db.stores[0]?.data.courses || []).length === 3, 'NEET: Physics, Chemistry and Biology added');
await page.locator('.cbl-item').first().waitFor();
ok((await page.locator('.wtop').innerText()).includes('Topic 5.1 in One Shot'), 'and Physics’ first lecture plays: no friends step on the way');
// friends come later: Home invites you to make a group
await page.goto(BASE + '/');
const invite = page.locator('.feed', { hasText: 'Study with friends' });
await invite.waitFor();
await invite.getByRole('link', { name: 'Invite friends' }).click();
await page.getByRole('button', { name: 'Start', exact: true }).click();
await page.getByLabel('Group name').fill('Punit’s study group');
await page.getByRole('button', { name: 'Make it' }).click();
await page.getByText('Just you so far').waitFor();
const mine = db.groups.find((g) => g.owner === ME);
ok(mine && db.members.some((m) => m.group_id === mine.id && m.user_id === ME), 'Home → Invite friends: your group is made, with you in it');
const wa2 = decodeURIComponent(await page.locator('a.btn.wa').first().getAttribute('href'));
ok(wa2.includes(`/join?code=${mine.code}&ref=wa-invite`), 'and Invite on WhatsApp sends its link');
await page.goto(BASE + '/');
await page.locator('.feed').waitFor();
ok((await page.locator('.feed').innerText()).includes('Nobody else is in “Punit’s study group” yet'), 'Home: until a friend joins, the invite stays on Home');
await page.locator('.feed button.x').click();
await until(() => db.stores[0].data.settings.hideInvite, 'and can be hidden');
await context.close();

// ================= C. Programming: two languages, a course each, start from a chapter =================
fresh();
context = await newContext(true, { width: 390, height: 844 });
await watchApi(context);
page = await context.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(BASE + '/');
await page.getByRole('heading', { name: 'What do you want to study?' }).waitFor();
await page.getByRole('button', { name: /^Programming/ }).click();
await page.getByRole('heading', { name: 'Learn to code' }).waitFor();
ok(await page.locator('button.sopt').count() === 0 && await page.getByRole('button', { name: 'Pick a language' }).isDisabled(),
  'nothing is picked until you tap a language');
const langs = page.locator('.langs');
await langs.getByRole('button', { name: 'Python', exact: true }).click();
ok(await page.locator('.ssub').count() === 1 && await page.locator('button.sopt.on').count() === 1, 'Python: its courses show, one picked');
ok((await page.locator('button.sopt.on').innerText()).includes('Hindi'), 'the most-watched Hindi course first');
await page.locator('button.sopt', { hasText: 'English' }).first().click(); // English instead
await langs.getByRole('button', { name: 'C', exact: true }).click();
ok((await page.locator('.ssub .bh').allTextContents()).map((t) => t.trim()).join() === 'C,Python', 'C too, in the languages’ order');
ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the language picker fits on a phone');
await page.screenshot({ path: `${shots}/start-code.png`, fullPage: true });
await page.getByRole('button', { name: 'Add 2 languages' }).click();
await page.waitForURL(/\/watch\?v=/);
await until(() => (db.stores[0]?.data.courses || []).length === 2, 'two courses added and saved');
const s3 = db.stores[0].data;
ok(s3.courses.map((c) => c.id).join() === `${CODE.c},${CODE.python}` && /^C · /.test(s3.courses[0].title) && /^Python · /.test(s3.courses[1].title),
  'C’s suggested course and the English Python course, under short names');
ok(s3.courses.every((c) => c.starter === 'code') && s3.settings.exam === 'code', 'remembered as programming');
ok(s3.videos.find((v) => v.ytId === CODE.c).chapters.map((c) => c.title).join() === 'Introduction,Install and first program,Variables,Loops',
  'one long video, with its chapters from the kept copy');
await page.locator('.cbl-item.cbl-cur').waitFor();
const cVideo = s3.videos.find((v) => v.ytId === CODE.c).id;
ok(new URL(page.url()).searchParams.get('v') === cVideo && (await page.locator('.cbl-item.cbl-cur').innerText()).includes('Introduction')
  && await page.locator('.cbl-item').count() === 4, 'C plays first (the languages’ order): its one long video, at its first chapter');
await page.screenshot({ path: `${shots}/start-code-go.png`, fullPage: true });
await page.locator('.cbl-item', { hasText: 'Variables' }).click();
await page.waitForURL(/\/watch\?v=.*&p=2/);
await page.locator('.cbl-item.cbl-cur', { hasText: 'Variables' }).waitFor();
ok(true, 'and another chapter is one tap away in the list beside it');
await context.close();

// ================= D. ECE: two subjects, a course each, straight into the first part =================
fresh();
context = await newContext(true, { width: 390, height: 844 });
await watchApi(context);
page = await context.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(BASE + '/');
await page.getByRole('heading', { name: 'What do you want to study?' }).waitFor();
await page.getByRole('button', { name: /^ECE/ }).click();
await page.getByRole('heading', { name: 'Your ECE subjects' }).waitFor();
ok(await page.locator('.langs button').count() === 10 && await page.locator('button.sopt').count() === 0
  && await page.getByRole('button', { name: 'Pick a subject' }).isDisabled(), 'ECE: its ten subjects, nothing picked until you tap one');
const subjects = page.locator('.langs');
await subjects.getByRole('button', { name: 'Network Theory', exact: true }).click();
ok(await page.locator('button.sopt.on').count() === 1 && (await page.locator('button.sopt.on').innerText()).includes('Neso Academy'),
  'Network Theory: the most-watched course is picked (Neso Academy, in English)');
await page.locator('button.sopt', { hasText: 'GATE Wallah' }).first().click(); // GATE Wallah's one-shots instead
ok((await page.locator('button.sopt.on').innerText()).includes('Hinglish · 9 lectures · 12 h'), 'GATE Wallah’s one-shots, in Hinglish');
await subjects.getByRole('button', { name: 'Communication', exact: true }).click();
ok((await page.locator('.ssub .bh').allTextContents()).map((t) => t.trim()).join() === 'Network Theory,Communication', 'Communication too, in the subjects’ order');
ok((await page.locator('button.sopt.on').nth(1).innerText()).includes('2 playlists'), 'its suggested course is two playlists (analog and digital)');
ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the subject picker fits on a phone');
await page.screenshot({ path: `${shots}/start-ece.png`, fullPage: true });
await page.getByRole('button', { name: 'Add 2 subjects' }).click();
await page.waitForURL(/\/watch\?v=/);
await until(() => (db.stores[0]?.data.courses || []).length === 3, 'the three playlists are added and saved');
const s4 = db.stores[0].data;
ok(s4.courses.map((c) => c.title).join() === 'Network Theory · GATE Wallah,Analog Communication · Engineering Funda,Digital Communication · Engineering Funda',
  'under their short names');
ok(s4.courses.every((c) => c.starter === 'ece') && s4.settings.exam === 'ece', 'remembered as ECE');
const oneShot = s4.videos.find((v) => v.ytId === 'gwNetwork01');
ok(oneShot.chapters.map((c) => c.start).join() === '0,1800,3600,5400', 'a 1 h 31 min one-shot without chapters is cut into 30-minute parts');
ok(s4.videos.find((v) => v.ytId === 'analogCom01').chapters.map((c) => c.title).join() === 'What a communication system is,Why we modulate',
  'a lecture with chapters keeps them');
await page.locator('.cbl-item.cbl-cur').waitFor();
ok(new URL(page.url()).searchParams.get('v') === oneShot.id && (await page.locator('.wtop').innerText()).includes('Network Theory 01'),
  'adding them opens the first lecture of the first subject, at its first part');
ok(await page.locator('#practice').count() === 0, 'no 🧩 practice task: those are for programming');
await page.screenshot({ path: `${shots}/start-ece-go.png`, fullPage: true });
await until(() => db.stores[0].data.settings.start?.exam === 'ece', 'the first day is marked done');
ok(!youtubeCalls.some((q) => !q.includes('status')), 'YouTube was never asked: every starter came from its kept copy');
ok(!writes.some(([m, t]) => t === 'starters' && m !== 'GET'), 'nothing ever writes the starter copies');
ok(!errors.length, 'no errors on the page' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log('day-one check passed');
