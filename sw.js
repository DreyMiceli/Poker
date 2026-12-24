/* Poker Night service worker (shared by Poker Host and Poker Player).
   - HTML pages: network-first, so a new deploy shows up on the next load; cached copy only when offline.
   - Card images, icons, manifests: cache-first.
   - Firebase and every other cross-origin request: never intercepted. */
const VERSION = 'v1';
const STATIC_CACHE = 'poker-static-' + VERSION;
const PAGE_CACHE = 'poker-pages-' + VERSION;
const PRECACHE = [
  './images/back.png',
  './icons/host-192.png', './icons/host-512.png', './icons/host-maskable-512.png', './icons/host-apple-180.png',
  './icons/player-192.png', './icons/player-512.png', './icons/player-maskable-512.png', './icons/player-apple-180.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(STATIC_CACHE);
    await Promise.all(PRECACHE.map(u => cache.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = [STATIC_CACHE, PAGE_CACHE];
    const names = await caches.keys();
    await Promise.all(names.filter(n => n.startsWith('poker-') && !keep.includes(n)).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

function isHtml(req, url) {
  if (req.mode === 'navigate') return true;
  if (/\.html?$/i.test(url.pathname)) return true;
  // extensionless pages such as /host and /player on the live site
  return !/\.[a-z0-9]+$/i.test(url.pathname);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Firebase, gstatic SDKs, etc. go straight to the network

  if (isHtml(req, url)) {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req.url, { cache: 'no-store', credentials: 'same-origin', redirect: 'follow' });
        if (fresh && fresh.ok && !fresh.redirected) {
          const cache = await caches.open(PAGE_CACHE);
          cache.put(req, fresh.clone()).catch(() => {});
        }
        return fresh;
      } catch (e) {
        const cached = await caches.match(req, { ignoreSearch: true });
        if (cached) return cached;
        throw e;
      }
    })());
    return;
  }

  if (/\/(images|icons)\//.test(url.pathname) || /\.(webmanifest|png|jpg|jpeg|svg|webp|mp3)$/i.test(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(STATIC_CACHE);
      const cached = await cache.match(req);
      if (cached) return cached;
      const res = await fetch(req);
      if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    })());
  }
});
