// A quick check of the real app in a browser (the site with no Supabase settings, so data stays in the browser):
// import the test backup, open a lecture, tick a chapter, reload, and see it's still ticked.
// Run: npm run build, then serve out/ the way Cloudflare does: npx wrangler pages dev out --port 3100 (in another
// terminal), then npm run e2e. The signed-in site (Google, your account, 👥 Friends) is checked by e2e/cloud.mjs.
import { createRequire } from 'node:module';
import { deflateRawSync } from 'node:zlib';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

// playwright: from this folder's node_modules, or a global install (NODE_PATH=$(npm root -g))
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:3100';
const backup = path.resolve(import.meta.dirname, '../../tests/data/website_backup.json');
const shots = path.resolve(import.meta.dirname, 'shots');
mkdirSync(shots, { recursive: true });
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok -', m); };

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' }); // (e2e/app.mjs checks the service worker)
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

// A pretend YouTube player (no YouTube needed): plays at 60× speed, and like the real one it still reports the old
// chapter's time for a moment after being told to load another.
const fakeYouTube = () => {
  window.YT = { Player: class {
    constructor(el, o) {
      window.__ytVars = o.playerVars;
      this.o = o; this.vid = o.videoId; this.t = o.playerVars.start || 0; this.end = o.playerVars.end ?? null; this.muted = false;
      this.state = o.playerVars.autoplay && !window.__noPlay ? 1 : 5;
      const f = document.createElement('iframe'); el.replaceWith(f);
      this.iv = setInterval(() => {
        if (this.state !== 1) return;
        this.t += 6;
        if (this.end != null && this.t >= this.end) { this.t = this.end; this.state = 0; o.events?.onStateChange?.({ data: 0 }); }
      }, 100);
      setTimeout(() => o.events?.onReady?.({ target: this }), 50);
    }
    getPlayerState() { return this.state; }
    getCurrentTime() { return this.t; }
    getDuration() { return 36000; }
    getVideoUrl() { return 'https://www.youtube.com/watch?v=' + this.vid; }
    getVideoData() { return { video_id: this.vid }; }
    loadVideoById(x) { this.load(x, 1); }
    cueVideoById(x) { this.load(x, 5); }
    load(x, st) { setTimeout(() => { this.vid = x.videoId; this.t = x.startSeconds || 0; this.end = x.endSeconds ?? null; this.state = window.__noPlay ? 5 : st; }, 1200); }
    pauseVideo() { this.state = 2; }
    seekTo(t) { (window.__seeks ||= []).push(t); this.t = t; }
    playVideo() { if (!window.__noPlay) this.state = 1; }
    setPlaybackRate(r) { this.rate = r; }
    getPlaybackRate() { return 60; } // it plays 6 seconds every 0.1 s
    isMuted() { return this.muted; }
    mute() { this.muted = true; }
    unMute() { this.muted = false; }
    destroy() { clearInterval(this.iv); }
  } };
};
await page.addInitScript(fakeYouTube);
const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('chapterbox:data') || '{}'));

await page.goto(BASE + '/');
await page.getByText('No courses yet.').waitFor();
ok(true, 'empty home');

// the walkthrough: starts by itself the first time on Home, lights up one part at a time, ends on Courses
const tour = page.getByRole('dialog');
await tour.getByText('Welcome to ChapterBox').waitFor();
ok(await tour.locator('.tourspot').count() === 0, 'the tour opens with a welcome in the middle');
await tour.getByRole('button', { name: 'Show me' }).click();
await tour.getByText('Start with a YouTube link').waitFor();
await page.waitForTimeout(400); // the light slides over
const spot = await tour.locator('.tourspot').boundingBox();
const add = await page.locator('[data-tour="add-course"]').boundingBox();
ok(spot && add && Math.abs(spot.x + 6 - add.x) < 2 && Math.abs(spot.y + 6 - add.y) < 2, 'it lights up "Add a course"');
await page.screenshot({ path: `${shots}/tour.png` });
await page.keyboard.press('ArrowRight');
await tour.getByText('Watch one chapter at a time').waitFor();
await tour.getByRole('button', { name: 'Back' }).click();
await tour.getByText('Start with a YouTube link').waitFor();
for (let n = 0; n < 6; n++) await tour.getByRole('button', { name: 'Next' }).click();
await tour.getByText('You’re all set').waitFor();
await tour.getByRole('button', { name: 'Add a course' }).click();
await page.waitForURL('**/courses');
await page.waitForFunction(() => !!JSON.parse(localStorage.getItem('chapterbox:data') || '{}').settings?.tour);
ok(true, 'finishing the tour goes to Courses and is remembered');
await page.goto(BASE + '/');
await page.getByText('No courses yet.').waitFor();
await page.waitForTimeout(300);
ok(await page.getByRole('dialog').count() === 0, 'the tour does not come back by itself');

await page.goto(BASE + '/courses');
await page.locator('input[type=file]').setInputFiles(backup);
await page.getByText('website_backup.json has 76 lectures').waitFor();
await page.getByRole('button', { name: 'Import it' }).click();
await page.getByText('76 lectures added').waitFor();
ok(true, 'imported the backup');
ok(await page.getByText('CS50x 2026').count() > 0, 'courses listed');
await page.screenshot({ path: `${shots}/courses.png`, fullPage: true });
const href = await page.locator('a.bookmark').getAttribute('href');
ok(href?.startsWith('javascript:'), 'bookmark has its address');

// the backup has the 🧭 coach switched on: its page plans today. Turned off here, so what follows doesn't depend on the
// time of day (the coach gets its own check at the end, on a set clock)
await page.goto(BASE + '/coach');
await page.getByRole('tab', { name: 'Today' }).waitFor();
ok(await page.getByRole('tab', { name: 'Deadlines' }).count() === 1, "the coach's page plans today");
await page.getByRole('button', { name: 'Settings', exact: true }).click();
await page.getByRole('button', { name: 'Turn the coach off' }).click();
await page.getByText("Let's make your study plan.").waitFor();
ok(true, 'the coach turned off: its setup steps show instead');

await page.goto(BASE + '/');
await page.locator('.hboard .sub').first().waitFor();
await page.screenshot({ path: `${shots}/home.png`, fullPage: true });
ok(await page.locator('.hboard .sub .play').count() === 6, 'home lists the 5 subjects and Other study, each with ▶');
ok((await page.locator('.hboard .sub').first().innerText()).includes('Up next'), 'each says what ▶ starts');

// open Calculus (no chapters → one "Full video" part per lecture)
// ▶ on a subject: a timer on its next chapter, which opens in the player
await page.getByRole('button', { name: 'Start Calculus 1 (Prof. Leonard)' }).click();
await page.waitForURL(/\/watch\?v=/);
await page.locator('.runbar').waitFor();
ok((await page.locator('.runbar').innerText()).includes('Calculus 1'), '▶ on a subject starts a timer and opens its next chapter');
await page.locator('.cbl-item').first().waitFor();
const first = page.locator('.cbl-item').first();
const title = await first.locator('.cbl-title').innerText();
await first.locator('.cbl-tick').click();
await page.waitForTimeout(1500); // saved after 0.8 s
ok(await first.locator('.cbl-tick-on').count() === 1, `ticked “${title}”`);
await page.screenshot({ path: `${shots}/watch.png` });
await page.reload();
await page.locator('.cbl-item').first().waitFor();
ok(await page.locator('.cbl-item').first().locator('.cbl-tick-on').count() === 1, 'still ticked after reload');
await page.locator('.runbar').getByRole('button', { name: '✓ Done' }).click();
await page.locator('.runbar').getByRole('button', { name: 'Skip' }).click();
await page.locator('.runbar').waitFor({ state: 'detached' });
ok(true, '✓ Done asks how it went, and the timer is finished');

await page.goto(BASE + '/');
ok(/[1-9]/.test(await page.locator('.clock').innerText()), 'the timed session counted as study time today');

// playing: each chapter plays as its own clip (its own time and bar, YouTube's controls hidden, like the old website);
// a chapter that plays to its end is ticked and counted, and the next one starts by itself
await page.goto(BASE + '/watch?v=idv0000000097&p=0');
await page.locator('.cbp-time').filter({ hasText: '/ 5:00' }).waitFor();
ok(await page.evaluate(() => document.querySelector('.cbp-slot iframe') !== null && window.__ytVars.controls === 0), "the player is in, without YouTube's own controls");
ok(/i\.ytimg\.com\/vi\/[^/]+\/mqdefault\.jpg/.test(await page.locator('.cbl-thumb').first().getAttribute('style')), 'chapters show the lecture\'s thumbnail');
ok((await page.locator('.cbl-item').first().innerText()).includes('Part 1 of'), 'and their part numbers');
await page.waitForURL(/p=1$/, { timeout: 20000 });
await page.locator('.cbp-time').filter({ hasText: '/ 25:00' }).waitFor({ timeout: 5000 });
ok(true, 'the next chapter shows its own length (25 minutes, not the 2½-hour video)');
await page.waitForTimeout(1500);
let s = await saved();
const lec2 = () => s.videos.find((v) => v.id === 'idv0000000097');
ok(lec2().done['0'] === true && !lec2().done['300'], 'chapter played to its end: ticked, and the next one started');
const day = Object.keys(s.stats).sort().at(-1);
const real = s.stats[day].o?.['c:PLcs50'] || 0; // the pretend player plays 5 minutes of video in about 5 seconds
ok(real >= 1 && real <= 60, `the time it really played counted as studied, not the chapter's 5 minutes (${real} s)`);

// ⏮ while playing goes back and stays there (the player still reporting the later time must not end it at once)
await page.waitForTimeout(800);
await page.getByRole('button', { name: '⏮ Prev' }).click();
await page.waitForTimeout(2500);
ok(/p=0$/.test(page.url()), 'Previous plays the earlier chapter instead of skipping straight past it');
s = await saved();
ok(!lec2().done['300'], 'the chapter left early is not ticked');

// the 📥 bookmark opens Courses with the chapters in the address
const share = { p: { id: 'PLbookmarktest1', t: 'From the bookmark' }, v: [{ y: 'bmbmbmbmbm1', t: 'Lecture A', d: 1800, c: [[0, 'Start'], [900, 'Middle']] }], bv: 2 };
const code = deflateRawSync(Buffer.from(JSON.stringify(share))).toString('base64url');
await page.goto(BASE + '/courses?addz=' + code);
await page.getByText('Added “From the bookmark”: 1 lecture').waitFor();
ok(!page.url().includes('addz'), 'bookmark chapters added, and the address cleaned up');
await page.waitForTimeout(1500); // saved after 0.8 s
s = await saved();
ok(JSON.stringify(s.videos.find((v) => v.ytId === 'bmbmbmbmbm1').chapters) === JSON.stringify([{ start: 0, title: 'Start' }, { start: 900, title: 'Middle' }]), 'with its chapters');

// 📖 self study: add your own book, study its next topic with the timer, and see it in the log
await page.goto(BASE + '/study?tab=material');
await page.getByPlaceholder('e.g. NCERT Physics Part 1').fill('Physics book');
await page.locator('textarea').first().fill('Units — 45m\nMotion (1h 30m)\nVectors p. 1-10');
await page.getByText('3 topics · about').waitFor();
await page.getByRole('button', { name: 'Add it', exact: true }).click();
await page.getByText('0/3 topics').waitFor();
ok(true, 'material added with 3 topics');
await page.getByRole('button', { name: 'Study next: Units' }).click();
await page.locator('.runbar').waitFor();
ok(/Units/.test(await page.locator('.runbar').innerText()), 'the timer runs on the next topic');
await page.getByRole('button', { name: 'Topics' }).click();
await page.screenshot({ path: `${shots}/study-material.png`, fullPage: true });
await page.goto(BASE + '/');
ok(await page.locator('.runbar').count() === 1, 'the running timer shows on Home too');
await page.getByRole('button', { name: '⛶ Focus' }).click();
await page.locator('.focus').waitFor();
ok(/^\d\d:\d\d:\d\d$/.test(await page.locator('.focus .ftime').innerText()) && (await page.locator('.focus').innerText()).includes('Units'),
  '⛶ focus: the timer on the whole screen');
await page.screenshot({ path: `${shots}/focus.png` });
await page.keyboard.press('Escape');
await page.locator('.focus').waitFor({ state: 'detached' });
await page.getByRole('button', { name: '⛶ Focus' }).click();
await page.getByRole('button', { name: '■ Stop' }).click();
await page.getByText('✓ Nice work! What did you do?').waitFor();
ok(await page.locator('.focus').count() === 0, 'Esc leaves focus, and ■ Stop asks what you did');
await page.getByRole('spinbutton').first().fill('25');
await page.getByRole('button', { name: '💾 Save' }).click();
await page.waitForTimeout(1500);
ok(await page.locator('.runbar').count() === 0, 'timer finished');
s = await saved();
const t = Object.keys(s.stats).sort().at(-1);
ok(s.stats[t].ss === 1500 && s.stats[t].sk.read === 1500, 'its 25 minutes counted as self study (reading)');
ok(s.videos.find((v) => v.title === 'Units').done['0'] === true, 'and the topic is ticked');
await page.goto(BASE + '/study');
await page.getByRole('button', { name: 'Log', exact: true }).click();
await page.getByText('25m').first().waitFor();
ok(true, 'the log shows it');
await page.screenshot({ path: `${shots}/study-log.png`, fullPage: true });

// 📎 PDFs and pictures kept with your material (here, without Supabase, they stay in this browser: IndexedDB)
const PDF = Buffer.from('%PDF-1.4\n1 0 obj <</Type/Catalog>> endobj\ntrailer <</Root 1 0 R>>\n%%EOF\n');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const idbFiles = () => page.evaluate(() => new Promise((ok) => {
  const r = indexedDB.open('chapterbox-files', 1);
  r.onsuccess = () => {
    const q = r.result.transaction('files').objectStore('files').getAllKeys();
    q.onsuccess = () => ok(q.result.map(String));
  };
}));
await page.getByRole('button', { name: 'My material 1' }).click();
await page.getByRole('button', { name: 'Files', exact: true }).click();
await page.getByText('or drop them here · 0 KB of 100 MB used').waitFor();
// a photo from a phone camera: big, so it's made smaller before it's kept
const photo = await page.evaluate(async () => {
  const c = document.createElement('canvas');
  c.width = 3200;
  c.height = 2400;
  const g = c.getContext('2d');
  const img = g.createImageData(3200, 2400); // grain everywhere, like a photo: it doesn't squeeze small
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = (i >> 6) & 255;
    img.data[i + 1] = Math.random() * 255;
    img.data[i + 2] = Math.random() * 120;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95));
  const f = new File([b], 'board.jpg', { type: 'image/jpeg' });
  const dt = new DataTransfer();
  dt.items.add(new File([new Uint8Array([37, 80, 68, 70, 45])], 'formulas.pdf', { type: 'application/pdf' }));
  dt.items.add(f);
  const input = document.querySelector('.files input[type=file]');
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return f.size;
});
await page.getByText('📎 Added 2 files.').waitFor();
await page.locator('.files input[type=file]').setInputFiles([{ name: 'dot.png', mimeType: 'image/png', buffer: PNG }]);
await page.getByText('📎 Added 1 file.').waitFor();
await page.waitForTimeout(1000);
s = await saved();
const book = s.courses.find((c) => c.title === 'Physics book');
ok(book.files.map((f) => f.name).join() === 'formulas.pdf,board.jpg,dot.png' && book.files.every((f) => f.path.startsWith(`local/${book.id}/`)),
  '📎 a PDF and two pictures added to the material, in its own folder');
const board = book.files.find((f) => f.name === 'board.jpg');
ok(board.type === 'image/jpeg' && board.size < photo / 2, `the big photo was made smaller before it was kept (${Math.round(photo / 1024)} KB → ${Math.round(board.size / 1024)} KB)`);
ok(JSON.stringify(await idbFiles()) === JSON.stringify(book.files.map((f) => f.path).sort()), 'the files themselves are in this browser, not in your data');
ok(!JSON.stringify(s).includes('%PDF'), '…and never in your data or its backups');
const side = await page.evaluate(async (p) => new Promise((ok) => {
  const r = indexedDB.open('chapterbox-files', 1);
  r.onsuccess = () => {
    const q = r.result.transaction('files').objectStore('files').get(p);
    q.onsuccess = async () => { const b = await createImageBitmap(q.result); ok(Math.max(b.width, b.height)); };
  };
}), board.path);
ok(side === 2400, 'at most 2400 pixels on its long side');
await page.waitForFunction(() => [...document.querySelectorAll('.files .pics img')].length === 2 && [...document.querySelectorAll('.files .pics img')].every((i) => i.complete && i.naturalWidth > 0));
ok((await page.locator('.files .frow a.fname').getAttribute('href')).startsWith('blob:') && (await page.locator('.files .frow a.fname').innerText()) === 'formulas.pdf',
  'pictures show as small pictures, the PDF as a link that opens it');
ok((await page.locator('.mat', { hasText: 'Physics book' }).innerText()).includes('· 3 files'), 'the material says it has 3 files');
await page.locator('.files input[type=file]').setInputFiles([{ name: 'essay.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: PDF }]);
await page.getByText('essay.docx: only PDFs and pictures (PNG, JPEG, WebP, GIF) can be added.').waitFor();
ok(true, 'a Word file is turned away, saying why');
await page.screenshot({ path: `${shots}/study-files.png`, fullPage: true });
await page.getByRole('button', { name: 'Delete dot.png' }).click();
await page.locator('.files .sure').getByRole('button', { name: 'Delete', exact: true }).click();
await page.getByText('🗑 Deleted dot.png').waitFor();
await page.waitForTimeout(1000);
ok((await saved()).courses.find((c) => c.title === 'Physics book').files.length === 2 && (await idbFiles()).length === 2, 'deleting a file takes it off the list and out of the browser');

// material that is only a file: one topic to study, named after it; deleting it deletes its file too
await page.getByText('Add material: a book').click();
await page.getByPlaceholder('e.g. NCERT Physics Part 1').fill('Formula sheet');
await page.getByLabel('＋ PDFs or pictures (optional)').setInputFiles([{ name: 'sheet.pdf', mimeType: 'application/pdf', buffer: PDF }]);
await page.getByText('No topics: it will be one topic to study, “Formula sheet”.').waitFor();
await page.getByRole('button', { name: 'Add it', exact: true }).click();
const sheetBox = page.locator('.mat', { hasText: 'Formula sheet' });
await sheetBox.getByText('0/1 topics').waitFor();
await sheetBox.getByText('· 1 file').waitFor();
await page.waitForTimeout(1000);
s = await saved();
const sheet = s.courses.find((c) => c.title === 'Formula sheet');
ok(sheet.files.length === 1 && s.videos.filter((v) => v.course === sheet.id).map((v) => v.title).join() === 'Formula sheet' && (await idbFiles()).length === 3,
  'a material from just a file: one topic named after it, and the file with it');
await sheetBox.getByRole('button', { name: 'Edit', exact: true }).click();
await sheetBox.getByRole('button', { name: 'Delete this material…' }).click();
await sheetBox.getByText('Delete “Formula sheet”, its topics and its 1 file?').waitFor();
await sheetBox.getByRole('button', { name: 'Yes, delete it' }).click();
await page.getByText('🗑 Deleted', { exact: true }).waitFor();
await page.waitForTimeout(1000);
ok(!(await saved()).courses.some((c) => c.title === 'Formula sheet') && (await idbFiles()).length === 2, 'deleting the material deleted its file too');

// 🏠 Home: 🎯 a D-day, today's tasks, the daily goal and the 📆 study calendar
const plusDays = (k, n) => new Date(Date.parse(k + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
await page.goto(BASE + '/');
await page.getByTitle('Add a D-day: an exam or a goal date to count down to').click();
await page.getByLabel('D-day name').fill('Finals');
await page.getByLabel('D-day date').fill(plusDays(day, 30));
await page.getByRole('button', { name: 'Add D-day' }).click();
await page.getByText('🎯 D-30 · Finals').waitFor();
ok((await page.locator('.dd').first().innerText()).includes('D-30'), '🎯 a D-day counts down');
await page.getByLabel('New task').fill('Revise   pointers');
await page.getByLabel('Subject').selectOption({ label: 'CS50x 2026' });
await page.getByRole('button', { name: 'Add', exact: true }).click();
await page.locator('.task', { hasText: 'Revise pointers' }).waitFor();
ok(await page.getByText('0/1 done').count() === 1 && (await page.locator('.task').first().innerText()).includes('CS50x 2026'), "a task for today, for a subject");
await page.getByRole('button', { name: 'Done: Revise pointers' }).click();
await page.getByText('1/1 done').waitFor();
await page.waitForTimeout(1500);
s = await saved();
ok(s.py.todos[0].done === true && s.py.todos[0].doneOn === day && s.py.ddays[0].t === 'Finals', 'ticked, and both are saved');
ok(/% of today's|Goal reached/.test(await page.locator('.todaybox').innerText()), "today's time against the daily goal");
await page.locator('.cal .day.today').waitFor();
const cells = await page.locator('.cal .day').count();
ok(cells >= 28 && cells <= 31 && (await page.locator('.cal .day.today').innerText()).includes(String(+day.slice(8))), 'the 📆 calendar shows this month, today marked');
await page.screenshot({ path: `${shots}/home-board.png`, fullPage: true });
const month = await page.locator('.cal .calnav b').innerText();
await page.getByRole('button', { name: 'Month before' }).click();
await page.getByRole('button', { name: 'This month' }).click();
ok((await page.locator('.cal .calnav b').innerText()) === month, 'back a month and back again');
await page.getByRole('button', { name: 'Hide', exact: true }).click();
await page.getByRole('button', { name: 'Show', exact: true }).waitFor();
await page.waitForTimeout(1500);
s = await saved();
ok(s.settings.hmOpen === false && (await page.locator('.cal .day').count()) === 0, 'the calendar folds away, and stays folded');
await page.getByRole('button', { name: 'Show', exact: true }).click();

// 🃏 flashcards and 🔁 spaced reviews (from here on the pretend player stays paused)
await page.addInitScript(() => { window.__noPlay = true; });
await page.goto(BASE + '/watch?v=idv0000000097&p=0');
await page.locator('.cbl-cur').waitFor();
// ❓ confusing moments: mark one, say what it was, jump back to it, clear it
await page.waitForTimeout(1700); // the player has settled on the chapter
await page.getByRole('button', { name: '❓ Confused' }).click();
await page.getByText(/❓ Marked 0:00/).waitFor();
await page.getByText('❓ Confusing moments in this chapter (1)').waitFor();
await page.getByRole('button', { name: '❓ Confused' }).click();
await page.getByText('❓ Already marked here').waitFor();
ok((await page.locator('.cbl-cur .cbl-meta').innerText()).includes('❓'), 'marked: the chapter shows ❓ in the list');
await page.getByLabel('What was confusing?').fill('Why start with Scratch?');
await page.keyboard.press('Enter');
await page.getByText('📝 Saved').waitFor();
await page.screenshot({ path: `${shots}/watch-doubt.png`, fullPage: true });
await page.getByRole('button', { name: '⏱ 0:00' }).click();
ok((await page.evaluate(() => window.__seeks)).at(-1) === 0, 'and jumps back to it (5 s early, never before the chapter)');
await page.getByTitle('It makes sense now: clear it').click();
await page.getByText('✓ Cleared. Nice!').waitFor();
await page.waitForTimeout(1500);
s = await saved();
const dq = lec2().doubts;
ok(dq.length === 1 && dq[0].note === 'Why start with Scratch?' && dq[0].t === 0 && dq[0].ok > 0 && /^q[0-9a-z]+$/.test(dq[0].id), 'saved like the website saves them');
ok(!(await page.locator('.cbl-cur .cbl-meta').innerText()).includes('❓') && (await page.getByText('❓ Confusing moments in this chapter (1)').count()) === 0, 'cleared');
await page.getByText('❓ Confusing moments in this chapter').click(); // folded once nothing is open
await page.getByRole('button', { name: 'Delete this mark' }).click();
await page.getByText('Press ❓ under the video').waitFor();
await page.getByRole('button', { name: '😵 Hard' }).click(); // done already: it comes back for a review tomorrow
await page.getByRole('button', { name: '☆ Revise' }).click();
await page.getByRole('button', { name: '★ Revise' }).waitFor();
await page.locator('#notes').fill('Q: What does CS50 teach?\nA: Computer science\nscratch :: a block language');
await page.getByText(/🃏 Flashcards for this/).click();
await page.getByRole('button', { name: '📝 Make cards from my notes' }).click();
await page.locator('.cardsbox .fc').nth(1).waitFor();
await page.getByPlaceholder('Question (front)').fill('What is a bit?');
await page.getByPlaceholder('Answer (back)').fill('A 0 or a 1');
await page.getByRole('button', { name: '➕ Add card' }).click();
await page.locator('.cardsbox .fc').nth(2).waitFor();
ok(true, 'three flashcards made under the chapter, two of them from the notes');
await page.screenshot({ path: `${shots}/watch-cards.png`, fullPage: true });
await page.getByRole('button', { name: '▶ Practise these (3)' }).click();
await page.getByRole('button', { name: 'Show the answer' }).click();
await page.getByRole('button', { name: /🙂 Good · 1 day/ }).click();
await page.keyboard.press(' '); // keys: Space shows the answer…
await page.getByRole('button', { name: /😎 Easy · 3 days/ }).waitFor();
await page.screenshot({ path: `${shots}/review.png` });
await page.keyboard.press('1'); // …1 = again: it comes once more at the end
await page.keyboard.press(' ');
await page.keyboard.press('4');
await page.getByText('🃏 Flashcards · 4 / 4').waitFor();
await page.keyboard.press(' ');
await page.keyboard.press('3');
await page.getByRole('button', { name: '▶ Practise these (3)' }).waitFor(); // back to the cards when done
await page.waitForTimeout(1500);
s = await saved();
ok(s.cards.length === 3 && s.cards.every((c) => c.due > day && c.last === day), 'practised: each card moved to a later day');
ok(s.cards.map((c) => c.iv).sort().join() === '1,1,3', 'good and again-then-good: tomorrow; easy: in 3 days');
const rv = lec2().rev?.['0'];
ok(rv?.k === 'h' && rv.due === plusDays(day, 1) && lec2().stars?.['0'] === true, 'rated hard: a review tomorrow, and starred');

// a day later (pretend): the review and a card are due
await page.evaluate((d) => {
  const x = JSON.parse(localStorage.getItem('chapterbox:data'));
  x.videos.find((v) => v.id === 'idv0000000097').rev['0'].due = d;
  x.cards[0].due = d;
  localStorage.setItem('chapterbox:data', JSON.stringify(x));
}, day);
await page.goto(BASE + '/');
await page.getByText('1 review due · 1 card due').waitFor();
await page.screenshot({ path: `${shots}/home-due.png`, fullPage: true });
await page.locator('.hboard.tasks .task', { hasText: 'Reviews & flashcards' }).getByRole('link', { name: 'Open' }).click();
await page.locator('#due').getByText('1 review', { exact: true }).waitFor();
await page.screenshot({ path: `${shots}/study-due.png`, fullPage: true });
await page.getByRole('button', { name: '✓ Yes' }).click();
await page.getByText('✓ Next review in 3 days').waitFor();
await page.getByRole('button', { name: '▶ Review them' }).click();
await page.keyboard.press(' ');
await page.keyboard.press('3');
await page.getByText(/🃏 Done! 1 card reviewed/).waitFor();
await page.waitForTimeout(1500);
s = await saved();
ok(lec2().rev['0'].s === 1 && lec2().rev['0'].due === plusDays(day, 3), 'remembered: the next review in 3 days');
ok(s.cards[0].due > day, 'the due card was reviewed');
await page.getByRole('button', { name: 'Flashcards 0 due' }).click();
await page.getByRole('cell', { name: 'CS50x 2026' }).waitFor();
const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'For Anki (CSV)' }).click()]);
const csv = await (await import('node:fs/promises')).readFile(await dl.path(), 'utf8');
ok(dl.suggestedFilename() === 'chapterbox-flashcards.csv' && csv.startsWith('#separator:Comma') && csv.includes('"What is a bit?","A 0 or a 1","ChapterBox::CS50x_2026"'),
  'the cards download for Anki');
await page.screenshot({ path: `${shots}/study-cards.png`, fullPage: true });

// 🔎 search: a word from the notes and a flashcard, then open the chapter it's in
await page.goto(BASE + '/search');
await page.getByLabel('Search').fill('block language');
await page.getByText('2 found').waitFor(); // in the notes, and the card made from them
const hit = (kind, title) => page.locator('.result', { hasText: `${kind} ·` }).filter({ has: page.locator('.t', { hasText: title }) });
await hit('Flashcard', 'scratch').waitFor();
await page.getByLabel('Search').fill('CS50 teach');
await hit('Note', '1. Introduction').waitFor();
ok(await hit('Flashcard', 'What does CS50 teach?').count() === 1, 'search finds notes and flashcards');
await page.screenshot({ path: `${shots}/search.png`, fullPage: true });
await hit('Note', '1. Introduction').getByRole('link', { name: 'Open' }).click();
await page.waitForURL(/\/watch\?v=idv0000000097&p=0/);
await page.locator('.cbl-cur').waitFor();
ok((await page.locator('.cbl-cur .cbl-title').innerText()).startsWith('Introduction'), 'opening a result goes to its chapter');
await page.goBack();
await page.waitForURL(/\/search\?q=CS50/);
ok(await page.getByLabel('Search').inputValue() === 'CS50 teach', 'back from a result keeps the search');

// 👥 Friends needs the site's Supabase settings (e2e/cloud.mjs checks it with them): without, it says what to set up
await page.goto(BASE + '/friends');
await page.getByText('Study with friends, like YPT').waitFor();
ok(await page.getByText("It needs this site's Supabase settings").count() === 1, 'Friends says what it needs');

// a wide screen: your playlists and their lectures on the left, like the old website
await page.setViewportSize({ width: 1440, height: 900 });
await page.goto(BASE + '/watch?v=idv0000000097&p=0&play=0');
await page.locator('.cbv-lec.cbv-cur').waitFor();
ok((await page.locator('.cbv-lec.cbv-cur').innerText()).includes('chapters'), 'the lecture list shows the playing lecture');
await page.screenshot({ path: `${shots}/watch-wide.png` });
const lecs = page.locator('.cbv-gcur .cbv-lec');
ok(await lecs.nth(2).evaluate((e) => e.classList.contains('cbv-cur')), 'Lecture 2 is the third in its course');
await lecs.nth(0).click();
await page.waitForURL((u) => !u.href.includes('idv0000000097'));
ok(await lecs.nth(0).evaluate((e) => e.classList.contains('cbv-cur')), 'a lecture picked in the list opens');
await page.getByRole('button', { name: 'Next lecture ⏭' }).click();
await page.waitForTimeout(300);
ok(await lecs.nth(1).evaluate((e) => e.classList.contains('cbv-cur')), 'Next lecture ⏭ opens the next one');

// phone size
await page.setViewportSize({ width: 390, height: 800 });
await page.goto(BASE + '/watch');
await page.locator('.cbl-item').first().waitFor();
await page.screenshot({ path: `${shots}/phone-watch.png`, fullPage: true });
await page.goto(BASE + '/study?tab=cards');
await page.getByRole('button', { name: /Practise all/ }).click();
await page.getByRole('button', { name: 'Show the answer' }).click();
await page.screenshot({ path: `${shots}/phone-review.png`, fullPage: true });
await page.goto(BASE + '/search?q=week%202');
await page.locator('.result').first().waitFor();
await page.screenshot({ path: `${shots}/phone-search.png` });
await page.goto(BASE + '/');
await page.locator('.cal .day.today').waitFor();
await page.screenshot({ path: `${shots}/phone-home.png`, fullPage: true });
ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Home fits on a phone');
ok(await page.locator('.tabbar').isVisible() && !(await page.locator('.nav .links').isVisible()), 'on a phone the pages are in a tab bar at the bottom');
await page.locator('.tabbar').getByRole('button', { name: 'More' }).click();
await page.locator('.moresheet').getByRole('link', { name: 'Insights' }).click();
await page.waitForURL(/\/insights$/);
ok(await page.locator('.moresheet').count() === 0 && (await page.locator('.tabbar button.on').innerText()) === 'More', '… and the other pages under More');
ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the menu fits on a phone');

// 🧭 the coach, on a set clock (Monday 7 December 2026, 6:30 in the morning in India), with the backup's coach settings
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true, serviceWorkers: 'block' }); // (e2e/app.mjs checks the service worker)
const cp = await ctx.newPage();
cp.on('pageerror', (e) => errors.push(String(e)));
await cp.addInitScript(fakeYouTube);
await cp.clock.install({ time: new Date('2026-12-07T06:30:00+05:30') });
await cp.goto(BASE + '/courses');
await cp.locator('input[type=file]').setInputFiles(backup);
await cp.getByRole('button', { name: 'Import it' }).click();
await cp.getByText('76 lectures added').waitFor();
await cp.goto(BASE + '/');
const plan = cp.locator('.hboard.tasks .task.next, .hboard.tasks .task.now');
await plan.first().waitFor();
ok(/\d{1,2}:\d\d (AM|PM) – \d{1,2}:\d\d (AM|PM)/.test(await cp.locator('.hboard.tasks .task').first().innerText()), "today's tasks: the coach's sessions on the clock");
ok(await cp.locator('.hboard.tasks .task.hl').count() === 1 && (await cp.locator('.hboard.tasks .task.hl').innerText()).includes('▶ Start'), 'the one to do now stands out');
ok(/^(Now|\d{1,2}:\d\d (AM|PM)) · /.test(await cp.locator('.hboard .sub .ss').first().innerText()), 'subjects in the plan say when');
await cp.screenshot({ path: `${shots}/coach-home.png`, fullPage: true });
await cp.goto(BASE + '/coach');
await cp.locator('.timeline .tl-s').first().waitFor();
ok((await cp.locator('h2').first().innerText()).startsWith('Today · Mon'), 'the Coach page: today on the clock');
await cp.screenshot({ path: `${shots}/coach-today.png`, fullPage: true });
await cp.getByRole('tab', { name: 'Next days' }).click();
await cp.getByText('Total study').waitFor();
const ics = cp.waitForEvent('download');
await cp.getByRole('button', { name: /phone calendar/ }).click();
ok((await ics).suggestedFilename() === 'chapterbox-coach.ics', 'the next 4 weeks download as a calendar file');
await cp.screenshot({ path: `${shots}/coach-days.png`, fullPage: true });
await cp.getByRole('tab', { name: 'Deadlines' }).click();
await cp.getByText('Subjects & deadlines').waitFor();
ok(await cp.locator('table.grid tbody tr').count() >= 5, 'every subject with what is left and when it finishes');
ok(await cp.locator('table.grid .meter').count() >= 1, '🤖 a subject with a deadline shows its chance to finish on time');
await cp.getByRole('tab', { name: 'Week review' }).click();
await cp.getByText('What slipped').waitFor();
await cp.getByRole('tab', { name: 'Today' }).click();
await cp.locator('.energy').getByRole('radio').first().click();
await cp.getByText(/Today is planned as/).waitFor();
ok(true, 'how your energy is today plans the day again');
await cp.goto(BASE + '/');
const hl = cp.locator('.hboard.tasks .task.hl');
const next = await hl.innerText(), name = next.split('\n')[0].trim();
const lecture = !/Practice|Review|Self study/.test(next);
await hl.getByRole('button', { name: '▶ Start' }).click();
await cp.locator('.runbar').waitFor();
ok(true, '▶ Start on a planned session starts its timer');
if (lecture) {
  await cp.waitForURL(/\/watch\?v=/);
  await cp.locator('.cbp-time').waitFor();
  ok((await cp.locator('.runbar').innerText()).includes(name), 'a lecture session opens in the player');
}
// stopped right away: only what you did counts, and the session stays on today's plan
const bar = cp.locator('.runbar');
await bar.getByRole('button', { name: '✓ Done' }).click();
if (lecture) {
  ok(/You watched .+ of its .+ of video\. Only that counts/.test(await bar.innerText()), 'stopping early: only the video you watched counts');
  await bar.getByRole('button', { name: '😐 OK' }).click();
} else {
  ok((await bar.getByRole('button', { name: '◐ Not finished yet' }).getAttribute('class')) === 'primary', 'stopping early: not finished yet');
  await bar.getByRole('button', { name: '💾 Save' }).click();
}
await bar.waitFor({ state: 'detached' });
await cp.goto(BASE + '/');
await hl.getByRole('button', { name: '▶ Start' }).waitFor();
ok((await hl.innerText()).startsWith(name) && (await cp.locator('.hboard.tasks .task.done').count()) === 0, 'left early: the session is still to do');
// all of it: ticked off
await hl.getByRole('button', { name: '▶ Start' }).click();
await bar.waitFor();
if (lecture) await cp.getByText('That was all the video of this session').waitFor({ timeout: 240000 }); // a minute of video a second
await bar.getByRole('button', { name: '✓ Done' }).click();
if (lecture) {
  ok((await bar.innerText()).includes('You watched all of its video'), 'watched to the end: all of it counts');
  await bar.getByRole('button', { name: '😐 OK' }).click();
} else {
  await bar.getByRole('button', { name: '✓ Finished' }).click();
  await bar.getByRole('button', { name: '💾 Save' }).click();
}
await bar.waitFor({ state: 'detached' });
await cp.goto(BASE + '/');
await cp.locator('.hboard.tasks .task.done').first().waitFor();
ok(true, 'finished: the session is ticked off in today’s tasks');
await cp.goto(BASE + '/study');
await cp.getByText('Ideas for your self-study time').waitFor();
await cp.screenshot({ path: `${shots}/coach-study.png`, fullPage: true });
ok(true, 'Self study has ideas for your self-study time');

// 🤖 Insights, from the same data
await cp.goto(BASE + '/insights');
await cp.getByRole('tab', { name: 'Real pace' }).waitFor();
ok(await cp.locator('table.grid tbody tr').count() === 5, 'Insights: the real pace of every subject');
ok(await cp.locator('.hbars .hrow:not(.axis)').count() === 5, '… with bars for your setting and what was learned');
await cp.getByRole('tab', { name: 'Best times' }).click();
await cp.locator('.heat i').first().waitFor();
ok(await cp.locator('.heat i').count() === 168, 'when you really study: every hour of the week');
ok(/Weekdays:.*Weekends:/.test(await cp.getByText('Your best 2-hour windows').innerText()), 'your best 2-hour windows');
await cp.locator('.heat i').nth(7 * 24 - 5).hover();
ok(/^Sun · 7:00 PM – 8:00 PM\n\d+%$/.test(await cp.locator('.heat .tip').innerText()), 'a cell shows its chance on hover');
await cp.getByRole('button', { name: 'Show as a table' }).click();
ok(await cp.locator('.chart table tbody tr').count() === 7, '… and every number as a table');
await cp.getByLabel('Plan at my best times').uncheck();
await cp.getByText('🤖 Saved. Your plan follows it now').waitFor();
ok(true, 'switching off "Plan at my best times" is saved');
await cp.getByRole('tab', { name: 'Finish forecast' }).click();
await cp.locator('#fc-pick').waitFor();
await cp.selectOption('#fc-pick', { label: 'C Programming (Neso Academy)' });
await cp.locator('.cols .mark').waitFor();
ok((await cp.locator('.cols .mark').innerText()).startsWith('Deadline'), 'the finish forecast: when the futures finish, and the deadline');
await cp.screenshot({ path: `${shots}/insights-forecast.png`, fullPage: true });
await cp.getByRole('tab', { name: 'Hard chapters' }).click();
await cp.getByText('Coming up in the next 2 weeks').waitFor();
ok(await cp.locator('table.grid tbody tr').count() >= 5, 'the hard chapters coming up, hardest first');
await cp.getByRole('tab', { name: 'Self study' }).click();
await cp.locator('.tiles').waitFor();
ok(await cp.locator('.cols .slot').count() === 30, 'watching vs studying on your own, day by day');
await cp.goto(BASE + '/settings');
await cp.getByRole('button', { name: 'Retrain now' }).click();
await cp.getByText('🤖 Retrained').waitFor();
ok(true, 'Settings: retrain the models now');
// 🧠 Claude: this site has no Anthropic API key (the Cloudflare function says so), so it says how to turn it on
await cp.locator('.card.claude', { hasText: 'Off. To turn it on' }).waitFor();
ok((await cp.locator('.card.claude').innerText()).includes('ANTHROPIC_API_KEY'), 'Settings: Claude is off, and says what turns it on');
ok(await cp.getByRole('dialog').count() === 0, 'someone who already has courses is not shown the tour by itself');
await cp.getByRole('button', { name: 'Show the tour again' }).click();
await cp.waitForURL(BASE + '/');
await cp.getByRole('dialog').getByText('Welcome to ChapterBox').waitFor();
await cp.getByRole('dialog').getByRole('button', { name: 'Show me' }).click();
await cp.getByRole('dialog').getByText('Start with a YouTube link').waitFor();
await cp.keyboard.press('Escape');
ok(await cp.getByRole('dialog').count() === 0, 'Settings → Show the tour again plays it on Home; Esc closes it');
await cp.goto(BASE + '/settings');
await cp.goto(BASE + '/watch?v=idv0000000097&p=0&play=0');
await cp.locator('details.flash').waitFor();
await cp.waitForTimeout(500);
ok(await cp.locator('details.quiz').count() === 0, 'no 🧠 quiz on Watch while Claude is off');
await ctx.close();

ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
