/* Install a complete release before offering it on navigation. Keep running
   editors on their own cached modules until their document is replaced. */
importScripts('./offline-cache.js');
const manifest = self.TIKZ_CACHE;
const scope = new URL(self.registration.scope);
const prefix = `tikz-studio:${scope.pathname}:`;
const cacheName = prefix + manifest.version;
const stateName = 'tikz-studio-clients:' + scope.pathname;
const stateKey = new URL('.release-state', scope).href;
let releaseState;
async function savedState() {
  const store = await caches.open(stateName);
  const response = await store.match(stateKey);
  return response ? response.json() : { pins: {} };
}
function currentState() {
  return releaseState ??= savedState();
}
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
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = (await caches.keys()).filter(name => name.startsWith(prefix));
    const old = await savedState();
    // Pre-visual workers maintained one active release. Any later caches were
    // created by candidates attempting to install over that active worker.
    const previous = old.active || names.find(name => name !== cacheName);
    const pins = {};
    if (previous) {
      const clients = await self.clients.matchAll({ type: 'all', includeUncontrolled: true });
      for (const client of clients) {
        if (client.url.startsWith(scope.href)) pins[client.id] = old.pins[client.id] || previous;
      }
    }
    const state = { active: cacheName, pins };
    await (await caches.open(stateName)).put(stateKey, new Response(JSON.stringify(state)));
    releaseState = Promise.resolve(state);
    const keep = new Set([cacheName, ...Object.values(pins)]);
    for (const name of names) if (!keep.has(name)) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || event.request.headers.has('Range')) return;
  const url = new URL(event.request.url);
  if (url.origin !== scope.origin) return;
  url.hash = ''; url.search = '';
  const key = url.pathname === scope.pathname ? new URL('index.html', scope).href :
    url.href === new URL('diagram/', scope).href ? new URL('diagram/index.html', scope).href : url.href;
  if (!entries.has(key) && !(event.clientId && key.startsWith(scope.href))) return;
  // A full cache or cleared site data must not prevent an online edit.
  event.respondWith((async () => {
    try {
      const pins = (await currentState()).pins;
      const release = event.request.mode === 'navigate' ? cacheName : pins[event.clientId] || cacheName;
      // A worker created by an already-open editor has its own client ID.
      if (release !== cacheName && event.resultingClientId) pins[event.resultingClientId] = release;
      const response = await caches.match(key, { cacheName: release });
      if (response) return response;
    } catch (_) { /* Cache storage can be disabled or full. */ }
    // Stream a cold compiler package directly. Waiting to write and read the
    // whole archive here stalls the worker that needs the response body.
    return fetch(event.request);
  })());
});

let warmup;
self.addEventListener('message', event => {
  if (event.data === 'visual-diagram-route') {
    event.ports[0]?.postMessage(true);
    return;
  }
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
