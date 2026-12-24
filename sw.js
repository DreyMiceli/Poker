/* Poker Night service worker (shared by Poker Host and Poker Player).
   - HTML pages: network-first, so a new deploy shows up on the next load; cached copy only when offline.
   - Card images, icons, manifests: cache-first.
   - Firebase and every other cross-origin request: never intercepted. */
const VERSION = 'v3'; // new black-spade-on-gold icons; navigations: manual redirects (Cloudflare /host.html -> /host), offline .html aliases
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
        if (req.mode === 'navigate') {
          // Let the browser follow server redirects itself (e.g. Cloudflare /host.html -> 307 /host):
          // a service worker may not answer a navigation with a response that followed a redirect.
          const nav = await fetch(req.url, { cache: 'no-store', credentials: 'same-origin', redirect: 'manual' });
          if (nav.type === 'opaqueredirect') return nav;
          if (nav && nav.ok) {
            const cache = await caches.open(PAGE_CACHE);
            cache.put(req, nav.clone()).catch(() => {});
          }
          return nav;
        }
        const fresh = await fetch(req.url, { cache: 'no-store', credentials: 'same-origin', redirect: 'follow' });
        if (fresh && fresh.ok && !fresh.redirected) {
          const cache = await caches.open(PAGE_CACHE);
          cache.put(req, fresh.clone()).catch(() => {});
        }
        return fresh;
      } catch (e) {
        const cached = await caches.match(req, { ignoreSearch: true });
        if (cached) return cached;
        // offline: /host.html and /host (and /index.html and /) are the same page
        const alt = url.pathname.replace(/\.html?$/i, '').replace(/^\/index$/i, '/');
        const cachedAlt = (await caches.match(url.origin + (alt || '/'), { ignoreSearch: true })) ||
                          (await caches.match(url.origin + alt + '.html', { ignoreSearch: true }));
        if (cachedAlt) return cachedAlt;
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
