// Stale-while-revalidate: serve from cache instantly, refresh the cache in the background.
const CACHE = 'rep-v10';
const SHELL = ['./', 'index.html', 'style.css', 'plan.js', 'coach.js', 'sync.js', 'cloud.js', 'firebase-config.js', 'app.js', 'exercises.json', 'wger.json', 'manifest.json', 'icon.png'];

self.addEventListener('install', e => {
  // cache: 'reload' skips the browser's HTTP cache, so a new version never installs old files.
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))));
  self.skipWaiting();
});
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => clients.claim())));

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  // Sign-in and your account's data always go straight to Google, never through the cache.
  if (/(^|\.)googleapis\.com$/.test(new URL(e.request.url).hostname)) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(e.request);
    const net = fetch(e.request).then(r => {
      if (r.ok) c.put(e.request, r.clone());
      return r;
    }).catch(() => hit || Response.error());
    e.waitUntil(net.catch(() => {}));
    return hit || net;
  }));
});
