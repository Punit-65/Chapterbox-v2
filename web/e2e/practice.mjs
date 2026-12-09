// 🧩 Practice in coding courses, checked in a browser (the site with no Supabase settings, data in the browser):
//  A. A C chapter: "Mark done" doesn't tick it, watching it to its end doesn't either (and doesn't roll on to the next
//     video); a wrong answer shows the hint; the right one finishes the chapter and counts it today.
//  B. Every HTML/CSS task: the page you write is built beside the box and checked in a real browser. The code you start
//     with fails; a right page passes.
// Run like e2e/smoke.mjs: npm run build, serve out/ on :3100 (npx wrangler pages dev out --port 3100), then
// node e2e/practice.mjs
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:3100';
const shots = path.resolve(import.meta.dirname, 'shots');
mkdirSync(shots, { recursive: true });
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok -', m); };
const until = async (fn, what, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (await fn()) return ok(true, what);
  throw new Error('FAILED (waited ' + ms / 1000 + ' s): ' + what);
};

// A right page for every HTML/CSS task (by task id).
const RIGHT = {
  'h-first': '<!DOCTYPE html><html><head><title>Me</title></head><body><h1>Hi</h1><p>Text</p></body></html>',
  'h-first2': '<body><h1>Hi</h1><hr><p>a</p><p>b</p><p>c</p></body>',
  'h-heads': '<h1>A</h1><h2>B</h2><h2>C</h2><p>This is <strong>big</strong> and <em>soft</em>.</p>',
  'h-pre': '<blockquote>Quote</blockquote><pre><code>let x = 1;</code></pre><p>A <mark>marked</mark> word</p>',
  'h-link': '<a href="https://www.youtube.com" target="_blank">YouTube</a><img src="x.png" alt="A cat">',
  'h-anchor': '<a href="#about">About</a><section id="about"><h2>About</h2></section>',
  'h-list': '<ul><li>a<ul><li>a1</li></ul></li><li>b</li><li>c</li></ul><ol><li>1</li><li>2</li></ol>',
  'h-table': '<table><thead><tr><th>Day</th><th>Subject</th><th>Time</th></tr></thead><tbody><tr><td>Mon</td><td>C</td><td>1h</td></tr><tr><td>Tue</td><td>JS</td><td>2h</td></tr></tbody></table>',
  'h-form': '<form><label for="n">Name</label><input id="n" type="text"><input type="email" required><select><option>a</option><option>b</option><option>c</option></select><button>Sign up</button></form>',
  'h-semantic': '<header><nav><a href="#">1</a><a href="#">2</a><a href="#">3</a></nav></header><main><section>A</section><section>B</section></main><footer>F</footer>',
  'h-video': '<video controls src="a.mp4"></video><iframe src="https://www.youtube.com/embed/abc"></iframe>',
  'h-meta': '<!DOCTYPE html><html><head><title>t</title><meta name="description" content="My page"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="f.png"></head><body></body></html>',
  'c-first': '<style>h1 { color: blue } p { font-size: 18px }</style><h1>Hello</h1><p>Some text</p>',
  'c-sel': '<style>.note { color: green } #main { border: 2px solid #999 } .menu a { font-weight: bold }</style><div id="main"><p class="note">A note</p><p>Plain text <a href="#">a link</a></p><ul class="menu"><li><a href="#">Home</a></li><li><a href="#">About</a></li></ul></div>',
  'c-card': '<style>.card { background: #222; color: #fff; box-shadow: 0 4px 12px rgba(0,0,0,.3) }</style><div class="card">Dark card</div>',
  'c-box': '<style>.box { width: 200px; padding: 20px; border: 5px solid; box-sizing: border-box }</style><div class="box">Box</div>',
  'c-type': '<style>h1 { font-size: 40px; text-align: center } .tag { text-transform: uppercase } a { text-decoration: none }</style><h1>Title</h1><p class="tag">new arrival</p><a href="#">a link</a>',
  'c-badge': '<style>.card { position: relative } .badge { position: absolute; top: 10px; right: 10px } .card span { display: block }</style><div class="card">Card <span>block me</span><div class="badge">NEW</div></div>',
  'c-flex': '<style>.row { height: 120px; display: flex; justify-content: space-between; align-items: center }</style><div class="row"><div>A</div><div>B</div><div>C</div></div>',
  'c-grid': '<style>.grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px }</style><div class="grid"><div>1</div><div>2</div><div>3</div><div>4</div><div>5</div><div>6</div></div>',
  'c-media': '<style>@media (max-width: 600px) { .menu { display: none } }</style><nav class="menu">Home</nav><p>Content</p>',
  'c-anim': '<style>.btn { transition: transform 0.3s } .btn:hover { transform: scale(1.1) } .spin { animation: spin 2s linear infinite } @keyframes spin { to { transform: rotate(360deg) } }</style><button class="btn">Hover me</button><div class="spin">x</div>',
  'c-pseudo': '<style>li:nth-child(odd) { background: #eee } p::first-letter { font-size: 2em } a:hover { color: red }</style><ul><li>One</li><li>Two</li><li>Three</li></ul><p>Once</p><a href="#">Hover me</a>',
  'c-vars': '<style>:root { --brand: #e63946 } h1 { color: var(--brand) } button { background: var(--brand) }</style><h1>Brand</h1><button>Buy</button>',
};
// chapters whose titles name each HTML/CSS topic (twice where a topic has two tasks)
const HTML_CHAPTERS = [
  'html basics', 'Structure', 'text formatting', 'Headings', 'hyperlinks', 'Links', 'lists', 'tables', 'forms', 'span & div', 'video', 'favicons',
  'CSS Basics', 'combinators', 'colors', 'box model', 'typography', 'display property', 'flexbox', 'CSS Grid', 'media queries', 'animations',
  'pseudo-classes', 'More CSS Features',
];

const store = {
  videos: [
    {
      id: 'vc', ytId: 'irqbmMNs2Bo', course: 'irqbmMNs2Bo', title: 'C Language Tutorial', titleSet: true, duration: 1800,
      chapters: [{ start: 0, title: 'Introduction' }, { start: 600, title: 'Chapter 4 - Loop Control Statements' }, { start: 1200, title: 'Chapter 7 - Arrays' }],
      done: {}, notes: {},
    },
    {
      id: 'vh', ytId: 'HGTJBPNC-Gw', course: 'HGTJBPNC-Gw', title: 'HTML and CSS Full Course', titleSet: true, duration: HTML_CHAPTERS.length * 60,
      chapters: HTML_CHAPTERS.map((title, i) => ({ start: i * 60, title })), done: {}, notes: {},
    },
  ],
  courses: [
    { id: 'irqbmMNs2Bo', title: 'C · Apna College', order: ['irqbmMNs2Bo'], starter: 'code' },
    { id: 'HGTJBPNC-Gw', title: 'HTML · Bro Code', order: ['HGTJBPNC-Gw'], starter: 'code' },
  ],
  stats: {}, settings: { autoNext: true, tour: 'done' }, currentId: 'vc',
};

const fakeYouTube = () => {
  window.YT = { Player: class {
    constructor(el, o) {
      this.o = o; this.vid = o.videoId; this.t = o.playerVars.start || 0; this.end = o.playerVars.end ?? null;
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
    getDuration() { return 1800; }
    getVideoUrl() { return 'https://www.youtube.com/watch?v=' + this.vid; }
    getVideoData() { return { video_id: this.vid }; }
    loadVideoById(x) { this.load(x, 1); }
    cueVideoById(x) { this.load(x, 5); }
    load(x, st) { setTimeout(() => { this.vid = x.videoId; this.t = x.startSeconds || 0; this.end = x.endSeconds ?? null; this.state = window.__noPlay ? 5 : st; }, 300); }
    pauseVideo() { this.state = 2; }
    seekTo(t) { this.t = t; }
    playVideo() { if (!window.__noPlay) this.state = 1; }
    setPlaybackRate() {}
    getPlaybackRate() { return 60; }
    isMuted() { return false; }
    mute() {}
    unMute() {}
    destroy() { clearInterval(this.iv); }
  } };
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.addInitScript(fakeYouTube);
await page.addInitScript((s) => { if (window.top === window && !localStorage.getItem('chapterbox:data')) localStorage.setItem('chapterbox:data', s); }, JSON.stringify(store)); // (not in the page boxes)
const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('chapterbox:data') || '{}'));
const vc = async () => (await saved()).videos.find((v) => v.id === 'vc');

// ---------------- A. a C chapter ----------------
await page.addInitScript(() => { window.__noPlay = true; });
await page.goto(BASE + '/watch?v=vc&p=1&play=0');
const panel = page.locator('details.practice');
await panel.waitFor();
ok((await panel.locator('summary').innerText()).includes('Practice: Loops'), 'the loops chapter has a loops task');
ok((await panel.innerText()).includes('multiple of 3 or 5'), 'it is the first loops task');
ok((await panel.innerText()).includes('in C in your editor'), 'it says which language to write it in');
await page.getByRole('button', { name: '🧩 Solve to finish' }).click();
await page.waitForTimeout(500);
ok(!(await vc()).done['600'], '"Solve to finish" does not tick the chapter');
await page.locator('.cbl-item', { hasText: 'Loop Control' }).locator('.cbl-tick').click();
await page.waitForTimeout(500);
ok(!(await vc()).done['600'], 'neither does the tick in the chapter list');

// watch it to its end: watched, not done, and no rolling on
await page.evaluate(() => { window.__noPlay = false; });
await page.getByRole('button', { name: '↺ Restart' }).click();
await until(async () => (await vc()).reach?.['600'] >= 595, 'the chapter plays to its end (watched)');
await page.waitForTimeout(800);
ok(!(await vc()).done['600'], 'watching it to the end does not finish it');
ok(page.url().includes('p=1') || (await page.locator('.winfo h2').innerText()).includes('Loop Control'), 'it stays on the chapter instead of playing the next');
await until(async () => (await page.locator('.cbl-item', { hasText: 'Loop Control' }).innerText()).includes('🧩 to solve'), 'the chapter list says 🧩 to solve');

const box = panel.getByLabel('What your program prints');
await box.fill('233000');
await panel.getByRole('button', { name: 'Check' }).click();
await panel.getByText('Not yet').waitFor();
ok((await panel.innerText()).includes('💡 Loop i from 1 to 999'), 'a wrong answer shows the hint');
await panel.screenshot({ path: path.join(shots, 'practice-c.png') });
ok(!(await vc()).done['600'], 'a wrong answer does not finish it');
await box.fill(' 233168 ');
await panel.getByRole('button', { name: 'Check' }).click();
await until(async () => (await vc()).done['600'] === true, 'the right answer finishes the chapter');
const after = await saved();
ok(after.videos[0].prac['600'] === 'l-35', 'which task you solved is kept');
ok(Object.values(after.stats).reduce((a, d) => a + (d.c || 0), 0) === 1, 'and the chapter counts today');
await until(async () => (await page.locator('details.practice summary').innerText()).includes('✓ solved'), 'the panel says solved');
ok(await page.getByRole('button', { name: '✓ Done' }).isVisible(), 'the chapter shows ✓ Done');
await page.getByRole('button', { name: 'Next chapter ⏭' }).click();
await until(async () => (await page.locator('details.practice summary').innerText()).includes('Arrays'), '"Next chapter" opens the arrays chapter and its task');

// Settings can turn it off
await page.goto(BASE + '/settings');
await page.getByLabel('Practice tasks in coding courses').uncheck();
await until(async () => (await saved()).settings.practice === false, 'practice can be turned off in Settings');
await page.goto(BASE + '/watch?v=vc&p=2&play=0');
await page.getByRole('button', { name: 'Mark done', exact: true }).waitFor();
ok(await page.locator('details.practice').count() === 0, 'with it off there is no task, and Mark done is back');
await page.goto(BASE + '/settings');
await page.getByLabel('Practice tasks in coding courses').check();
await until(async () => (await saved()).settings.practice === true, 'and back on');

// ---------------- B. every HTML/CSS task, in a real browser ----------------
const seen = new Set();
for (let i = 0; i < HTML_CHAPTERS.length; i++) {
  await page.goto(BASE + `/watch?v=vh&p=${i}&play=0`);
  const pr = page.locator('details.practice');
  await pr.waitFor();
  const tid = await pr.getAttribute('data-task');
  ok(!!RIGHT[tid] && !seen.has(tid), `${HTML_CHAPTERS[i]}: a new task (${tid})`);
  seen.add(tid);
  const code = pr.getByLabel('Your HTML and CSS');
  await pr.getByRole('button', { name: 'Check my page' }).click();
  await pr.locator('.pchecks').waitFor();
  ok(await pr.locator('.pchecks li.no').count() > 0, `${HTML_CHAPTERS[i]}: the code you start with doesn't pass`);
  await code.fill(RIGHT[tid]);
  await page.waitForTimeout(400); // the page is built in the box
  if (tid === 'c-flex') await pr.screenshot({ path: path.join(shots, 'practice-css.png') });
  await pr.getByRole('button', { name: 'Check my page' }).click();
  await until(async () => (await saved()).videos[1].prac?.[String(i * 60)] === tid, `${HTML_CHAPTERS[i]}: a right page passes (${tid})`, 5000);
}
ok(seen.size === Object.keys(RIGHT).length, `all ${seen.size} HTML/CSS tasks were checked`);
ok(!errors.length, 'no errors on the page: ' + errors.join(' | '));
await browser.close();
