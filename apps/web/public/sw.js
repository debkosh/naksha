// Offline: the app shell from cache, refreshed in the background. Sync (/relay) and shared homes (/shared) always come from the network.
// the placeholder below becomes the release id (git commit and time) at build: every release gets a fresh cache
const CACHE = 'naksha-__BUILD__';
// a new release takes over at once; the page reloads itself when that is safe (src/lib/update.ts)
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.webmanifest', '/icon.svg']))); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/relay/') || u.pathname.startsWith('/api/') || u.pathname.startsWith('/shared/')) return;
  const nav = e.request.mode === 'navigate';
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const key = nav ? '/' : e.request;
    const hit = await c.match(key);
    const net = fetch(e.request).then((r) => { if (r.ok) c.put(key, r.clone()); return r; }).catch(() => hit);
    return nav ? net.then((r) => r || hit) : hit || net;
  }));
});
