// Only the blank public planner is cached. Inventory and notes stay in browser storage.
'use strict';
const ROOT = self.registration.scope;
const PAGE = new URL('index.html', ROOT).href;
const CACHE = 'central-coast-offgrid-shell-v1';
async function update() {
  const response = await fetch(PAGE, {cache: 'no-cache'});
  if (!response.ok || response.redirected || !response.headers.get('Content-Type')?.includes('text/html')) throw Error('Planner unavailable');
  const c = await caches.open(CACHE);
  await c.put(PAGE, response.clone());
  return response;
}
self.addEventListener('install', event => event.waitUntil(update().then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || event.request.mode !== 'navigate') return;
  const url = new URL(event.request.url);
  url.search = ''; url.hash = '';
  if (url.href !== PAGE && url.href !== ROOT) return;
  const fresh = update().catch(() => null);
  event.waitUntil(fresh.then(() => {}));
  event.respondWith((async () => {
    const old = await caches.open(CACHE).then(c => c.match(PAGE)).catch(() => null);
    const result = old ? await Promise.race([fresh, new Promise(done => setTimeout(() => done(null), 1800))]) : await fresh;
    return result || old || fetch(event.request);
  })());
});
