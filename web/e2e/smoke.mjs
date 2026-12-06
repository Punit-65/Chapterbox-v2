// A quick check of the real app in a browser (the site with no Supabase settings, so data stays in the browser):
// import the test backup, open a lecture, tick a chapter, reload, and see it's still ticked.
// Run: npm run build, then serve out/ the way Cloudflare does: npx wrangler pages dev out --port 3100 (in another
// terminal), then npm run e2e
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
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

// A pretend YouTube player (no YouTube needed): plays at 60× speed, and like the real one it still reports the old
// chapter's time for a moment after being told to load another.
await page.addInitScript(() => {
  window.YT = { Player: class {
    constructor(el, o) {
      this.o = o; this.vid = o.videoId; this.t = o.playerVars.start || 0; this.end = o.playerVars.end ?? null;
      this.state = o.playerVars.autoplay ? 1 : 5;
      const f = document.createElement('iframe'); el.replaceWith(f);
      this.iv = setInterval(() => {
        if (this.state !== 1) return;
        this.t += 6;
        if (this.end != null && this.t >= this.end) { this.t = this.end; this.state = 0; o.events?.onStateChange?.({ data: 0 }); }
      }, 100);
    }
    getPlayerState() { return this.state; }
    getCurrentTime() { return this.t; }
    getVideoUrl() { return 'https://www.youtube.com/watch?v=' + this.vid; }
    loadVideoById(x) { this.load(x, 1); }
    cueVideoById(x) { this.load(x, 5); }
    load(x, st) { setTimeout(() => { this.vid = x.videoId; this.t = x.startSeconds || 0; this.end = x.endSeconds ?? null; this.state = st; }, 1200); }
    pauseVideo() { this.state = 2; }
    destroy() { clearInterval(this.iv); }
  } };
});
const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('chapterbox:data') || '{}'));

await page.goto(BASE + '/');
await page.getByText('No courses yet.').waitFor();
ok(true, 'empty home');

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

await page.goto(BASE + '/');
await page.getByText('Your subjects').waitFor();
await page.screenshot({ path: `${shots}/home.png`, fullPage: true });
ok(await page.locator('.card .btn.primary').count() >= 5, 'home shows 5 subjects with ▶');

// open Calculus (no chapters → one "Full video" part per lecture)
await page.locator('.card', { hasText: 'Calculus 1' }).getByRole('link').first().click();
await page.waitForURL(/\/watch\?v=/);
await page.locator('.part').first().waitFor();
const first = page.locator('.part').first();
const title = await first.locator('.t').innerText();
await first.locator('.tick').click();
await page.waitForTimeout(1500); // saved after 0.8 s
ok(await first.locator('.tick.on').count() === 1, `ticked “${title}”`);
await page.screenshot({ path: `${shots}/watch.png` });
await page.reload();
await page.locator('.part').first().waitFor();
ok(await page.locator('.part').first().locator('.tick.on').count() === 1, 'still ticked after reload');

await page.goto(BASE + '/');
ok(/[1-9]/.test(await page.locator('.clock').innerText()), 'ticking counted as study time today');

// playing: a chapter that plays to its end is ticked and counted, and the next one starts by itself
await page.goto(BASE + '/watch?v=idv0000000097&p=0');
await page.waitForURL(/p=1$/, { timeout: 20000 });
await page.waitForTimeout(1500);
let s = await saved();
const lec2 = () => s.videos.find((v) => v.id === 'idv0000000097');
ok(lec2().done['0'] === true && !lec2().done['300'], 'chapter played to its end: ticked, and the next one started');
const day = Object.keys(s.stats).sort().at(-1);
ok((s.stats[day].o['c:PLcs50'] || 0) >= 300, `its 5 minutes counted as studied (${s.stats[day].o['c:PLcs50']} s)`);

// ⏮ while playing goes back and stays there (the player still reporting the later time must not end it at once)
await page.waitForTimeout(800);
await page.getByRole('button', { name: '⏮ Previous' }).click();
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
await page.getByRole('button', { name: '➕ Add it' }).click();
await page.getByText('0/3 topics').waitFor();
ok(true, 'material added with 3 topics');
await page.getByRole('button', { name: '⏱ Study next' }).click();
await page.locator('.runbar').waitFor();
ok(/Units/.test(await page.locator('.runbar').innerText()), 'the timer runs on the next topic');
await page.getByRole('button', { name: 'Topics' }).click();
await page.screenshot({ path: `${shots}/study-material.png`, fullPage: true });
await page.goto(BASE + '/');
ok(await page.locator('.runbar').count() === 1, 'the running timer shows on Home too');
await page.getByRole('button', { name: '✓ Done' }).click();
await page.getByRole('spinbutton').first().fill('25');
await page.getByRole('button', { name: '💾 Save' }).click();
await page.waitForTimeout(1500);
ok(await page.locator('.runbar').count() === 0, 'timer finished');
s = await saved();
const t = Object.keys(s.stats).sort().at(-1);
ok(s.stats[t].ss === 1500 && s.stats[t].sk.read === 1500, 'its 25 minutes counted as self study (reading)');
ok(s.videos.find((v) => v.title === 'Units').done['0'] === true, 'and the topic is ticked');
await page.goto(BASE + '/study');
await page.getByRole('button', { name: '🗒 Log' }).click();
await page.getByText('25m').first().waitFor();
ok(true, 'the log shows it');
await page.screenshot({ path: `${shots}/study-log.png`, fullPage: true });

// phone size
await page.setViewportSize({ width: 390, height: 800 });
await page.goto(BASE + '/watch');
await page.locator('.part').first().waitFor();
await page.screenshot({ path: `${shots}/phone-watch.png`, fullPage: true });

ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
