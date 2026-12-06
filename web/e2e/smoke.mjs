// A quick check of the real app in a browser (the site with no Supabase settings, so data stays in the browser):
// import the test backup, open a lecture, tick a chapter, reload, and see it's still ticked.
// Run: npm run build && (npx next start -p 3100 &) && npm run e2e
import { createRequire } from 'node:module';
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

// phone size
await page.setViewportSize({ width: 390, height: 800 });
await page.goto(BASE + '/watch');
await page.locator('.part').first().waitFor();
await page.screenshot({ path: `${shots}/phone-watch.png`, fullPage: true });

ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
