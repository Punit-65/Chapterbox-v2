// ChapterBox's service worker (registered by lib/push.ts on every page):
// - opens the site without a connection: each page you've opened (newest copy when online), and the app's own files;
// - shows 🔔 daily reminders when they arrive (supabase/functions/reminders), and opens the site when you tap one.
// It never stores your data: that stays with your account (and its copy in this browser).
const VERSION = 'v1';
const PAGES = `cb-pages-${VERSION}`;
const FILES = `cb-files-${VERSION}`;

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(PAGES)
      .then((c) => c.add('/'))
      .catch(() => {}) // offline while installing: pages are kept as you open them
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('cb-') && k !== PAGES && k !== FILES).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** The page itself, keyed without its ?query (so /watch?v=… and /watch share one copy). */
const pageKey = (url) => new Request(url.origin + url.pathname);

async function page(req, url) {
  const cache = await caches.open(PAGES);
  try {
    const res = await fetch(req);
    if (res.ok && res.type === 'basic') cache.put(pageKey(url), res.clone());
    return res;
  } catch {
    return (await cache.match(pageKey(url))) || (await cache.match('/')) ||
      new Response('<!doctype html><meta name=viewport content="width=device-width"><title>ChapterBox</title><body style="font:16px system-ui;background:#0f1115;color:#eee;padding:2rem">You’re offline. Connect to the internet and try again.</body>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
}

async function file(req, url) {
  const cache = await caches.open(FILES);
  const hit = await cache.match(req);
  if (hit && url.pathname.startsWith('/_next/static/')) return hit; // these never change (their names do)
  const fresh = fetch(req).then((res) => {
    if (res.ok && res.type === 'basic') cache.put(req, res.clone());
    return res;
  });
  if (!hit) return fresh;
  fresh.catch(() => {}); // anything else: the copy now, a newer one for next time
  return hit;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // YouTube, Supabase, …: straight to the network
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/') || url.pathname === '/sw.js') return;
  if (req.mode === 'navigate') return e.respondWith(page(req, url));
  // the app's files and pictures (not the pages' data files, which must match the page you have)
  if (/\.(js|css|woff2?|png|svg|jpg|jpeg|webp|ico|webmanifest)$/.test(url.pathname)) e.respondWith(file(req, url));
});

// ---------- 🔔 reminders ----------
self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { body: e.data ? e.data.text() : '' };
  }
  e.waitUntil(
    self.registration.showNotification(d.title || 'Time to study 📚', {
      body: d.body || 'Open ChapterBox and start your next chapter.',
      icon: '/icon-192.png',
      badge: '/badge-72.png',
      tag: d.tag || 'chapterbox',
      data: { url: d.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = wins.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) {
        await open.focus();
        if ('navigate' in open) await open.navigate(url).catch(() => {});
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});
