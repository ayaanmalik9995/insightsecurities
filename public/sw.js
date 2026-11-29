/*
 * Insight Securities Insights: service worker.
 * Makes the site installable ("Add to home screen") and keeps the last loaded
 * pages, data and assets available when the connection drops.
 *
 *   Pages and data   network first, cached copy if offline (numbers are never stale while online)
 *   Build assets     cache first (file names change on every build, so they never go stale)
 *   Images/fonts     cached, refreshed in the background
 */
const VERSION = 'v3';
const STATIC = `insights-static-${VERSION}`;
const PAGES = `insights-pages-${VERSION}`;
const DATA = `insights-data-${VERSION}`;
const MEDIA = `insights-media-${VERSION}`;
const KEEP = [STATIC, PAGES, DATA, MEDIA];
// Servers add `Vary: Accept-Encoding` (and preloads send an Origin header); match on the URL alone.
const MATCH = { ignoreVary: true };

const scope = new URL(self.registration.scope);
const appShell = new URL('index.html', scope).href;

// On install, store everything the app needs to open offline (the build writes the list to precache.json).
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const list = await (await fetch(new URL('precache.json', scope), { cache: 'no-store' })).json();
      const urls = list.map((p) => new URL(p, scope).href);
      const pages = await caches.open(PAGES);
      await pages.add(appShell);
      const byCache = { [STATIC]: [], [DATA]: [], [MEDIA]: [] };
      for (const u of urls) {
        if (u === appShell) continue;
        if (u.includes('/assets/')) byCache[STATIC].push(u);
        else if (u.includes('/data/')) byCache[DATA].push(u);
        else byCache[MEDIA].push(u);
      }
      await Promise.all(Object.entries(byCache).map(async ([name, list]) => (await caches.open(name)).addAll(list)));
    } catch {
      /* offline copy is a bonus: never block installing the app */
    }
  })());
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('insights-') && !KEEP.includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

async function networkFirst(request, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (res.ok) cache.put(fallbackUrl ?? request, res.clone());
    return res;
  } catch (err) {
    const hit = (await cache.match(request, MATCH)) || (fallbackUrl && (await cache.match(fallbackUrl, MATCH)));
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request, MATCH);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request, MATCH);
  const fresh = fetch(request).then((res) => { if (res.ok) cache.put(request, res.clone()); return res; }).catch(() => hit);
  return hit || fresh;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    if (req.mode === 'navigate') return event.respondWith(networkFirst(req, PAGES, appShell));
    if (url.pathname.includes('/data/')) return event.respondWith(networkFirst(req, DATA));
    if (url.pathname.includes('/assets/')) return event.respondWith(cacheFirst(req, STATIC));
    if (/\.(png|webp|jpg|svg|webmanifest)$/.test(url.pathname)) return event.respondWith(staleWhileRevalidate(req, MEDIA));
    return;
  }
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(staleWhileRevalidate(req, MEDIA));
  }
});
