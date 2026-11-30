/* Each deployed version keeps its own immutable shell. New workers wait for
   existing tabs to close before touching the old cache or serving new code. */
importScripts('./offline-cache.js');
const manifest = self.TIKZ_CACHE;
const scope = new URL(self.registration.scope);
const prefix = `tikz-studio:${scope.pathname}:`;
const cacheName = prefix + manifest.version;
const entries = new Map();
for (const [name, integrity] of Object.entries({ ...manifest.core, ...manifest.compiler })) {
  entries.set(new URL(name, scope).href, integrity);
}
const compilerUrls = Object.keys(manifest.compiler).map(name => new URL(name, scope).href);

function releaseRequest(url) {
  // Static hosts can serve the TeX archive with Content-Encoding: gzip. In
  // that case fetch exposes decompressed bytes, and the file's SRI differs.
  const integrity = url.endsWith('.gz') ? '' : entries.get(url);
  return new Request(url, { cache: 'reload', credentials: 'same-origin', integrity });
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    const requests = Object.keys(manifest.core).map(name => releaseRequest(new URL(name, scope).href));
    // Keep the first visit responsive on narrow connections. The worker activates
    // only after every file for this release passes its integrity check.
    async function cacheFile(request) {
      try {
        await cache.add(request);
      } catch {
        await new Promise(resolve => setTimeout(resolve, 350));
        await cache.add(request);
      }
    }
    for (let i = 0; i < requests.length; i += 6) {
      await Promise.all(requests.slice(i, i + 6).map(cacheFile));
    }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || event.request.headers.has('Range')) return;
  const url = new URL(event.request.url);
  if (url.origin !== scope.origin) return;
  url.hash = ''; url.search = '';
  const key = url.pathname === scope.pathname ? new URL('index.html', scope).href : url.href;
  if (!entries.has(key)) return;
  // A full cache or cleared site data must not prevent an online edit.
  event.respondWith((async () => {
    try {
      const cache = await caches.open(cacheName);
      const response = await cache.match(key);
      if (response) return response;
    } catch (_) { /* Cache storage can be disabled or full. */ }
    // Stream a cold compiler package directly. Waiting to write and read the
    // whole archive here stalls the worker that needs the response body.
    return fetch(event.request);
  })());
});

let warmup;
self.addEventListener('message', event => {
  if (event.data !== 'cache-compiler') return;
  // Compilation is optional. Cache the worker and its packages only after the
  // user first requests a TeX operation. This also covers a first visit where
  // early compiler requests began before clients.claim() completed.
  if (!warmup) {
    warmup = (async () => {
      const cache = await caches.open(cacheName);
      for (const url of compilerUrls) {
        if (await cache.match(url)) continue;
        const request = new Request(releaseRequest(url), { cache: 'default' });
        await cache.add(request);
      }
    })().catch(() => { warmup = undefined; });
  }
  event.waitUntil(warmup);
});
