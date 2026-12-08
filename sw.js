/* Worldbuilder service worker: makes the site installable as an app and lets it open offline.
   - Pages (Scrapbook, map editors, world map) and the site's own scripts and styles: network first,
     so every deploy shows up right away; the last copy is used when offline or when the network
     takes more than 4 seconds.
   - /api/*: never touched. The pages keep their own copy on the device and sync when back online.
   - Images (/_blob/*, /images/*), fonts and script libraries: served from the cache, refreshed in the background.
   - World map tiles: cached as you look at them (the newest 1500 are kept). */
const V = 'wb-2';
const SHELL = ['/', '/charts.js', '/vennsa-map/', '/zaraya-map/', '/world-map/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/maskable-512.png'];
const LIBS = /(^|\.)(fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net|unpkg\.com)$/;
const TILES = /(^|\.)(tiles\.openfreemap\.org|server\.arcgisonline\.com)$/;
const CODE = /\.(js|mjs|css|html|json|webmanifest)$/;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V + '-pages').then(c => Promise.all(SHELL.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => !k.startsWith(V + '-')).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

const ok = r => r && (r.ok || r.type === 'opaque');
async function put(cacheName, req, res, max) {
  const c = await caches.open(cacheName);
  await c.put(req, res);
  if (max) { const keys = await c.keys(); for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]); }
}
async function networkFirst(req) {
  const cached = caches.match(req).then(r => r || caches.match(req, { ignoreSearch: true }));
  const net = fetch(req).then(res => { if (res.ok) put(V + '-pages', req, res.clone()); return res; });
  net.catch(() => {});
  const slow = new Promise(r => setTimeout(r, 4000)).then(() => cached);
  try {
    const first = await Promise.race([net, slow]);
    if (first) return first;
    return await net;
  } catch (err) {
    const c = await cached;
    if (c) return c;
    throw err;
  }
}
async function staleWhileRevalidate(req, cacheName, max, wait) {
  const cached = await caches.match(req);
  const net = fetch(req).then(res => { if (ok(res)) put(cacheName, req, res.clone(), max); return res; });
  if (cached) { wait(net.catch(() => {})); return cached; }
  return net;
}
async function cacheFirst(req, cacheName) {
  const cached = await caches.match(req);
  if (cached) return cached;
  const res = await fetch(req);
  if (ok(res)) put(cacheName, req, res.clone(), 4000);
  return res;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  const wait = p => e.waitUntil(p);
  if (u.origin === location.origin) {
    if (u.pathname.startsWith('/api/')) return;
    if (u.pathname.startsWith('/_blob/')) { e.respondWith(cacheFirst(req, V + '-img')); return; }
    if (req.mode === 'navigate' || req.destination === 'document' || CODE.test(u.pathname)) { e.respondWith(networkFirst(req)); return; }
    e.respondWith(staleWhileRevalidate(req, V + '-static', 0, wait));
    return;
  }
  if (LIBS.test(u.hostname)) { e.respondWith(staleWhileRevalidate(req, V + '-libs', 0, wait)); return; }
  if (TILES.test(u.hostname)) { e.respondWith(staleWhileRevalidate(req, V + '-tiles', 1500, wait)); return; }
});
