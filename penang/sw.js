const prefix = 'penang-guest:' + self.registration.scope + ':';
const cacheName = prefix + 'bf7f4db7e7c0f8af';
const assets = ["app.js", "assets/Penang-Pocket-Guide.pdf", "assets/barlow-condensed-bold.woff", "assets/data.js", "assets/field-notes.js", "assets/icon-192.png", "assets/icon-512.png", "assets/rides/gosford.webp", "assets/rides/koolewong.webp", "assets/rides/narara.webp", "assets/rides/niagara-park.webp", "assets/rides/tascott.webp", "assets/rides/woy-woy.webp", "assets/share.jpg", "assets/train.jpg", "departure.css", "departure.js", "index.html", "manifest.webmanifest", "show-fx.css", "show-fx.js", "soundtrack.html", "styles.css"];
const local = file => new URL(file, self.registration.scope).href;
const assetUrls = new Set(assets.map(local));
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll([...assetUrls].map(url => new Request(url, {cache: 'reload'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)));
    await self.clients.claim();
    // Refresh open copies of older guides that used a cached copy of the opening screen.
    if (keys.some(key => key.startsWith(prefix) && key !== cacheName)) {
      const windows = await self.clients.matchAll({type: 'window'});
      for (const client of windows) {
        const page = new URL(client.url);
        const entry = new URL(self.registration.scope);
        if (page.origin === entry.origin && [entry.pathname, entry.pathname + 'index.html'].includes(page.pathname)) {
          client.navigate(client.url).catch(() => {});
        }
      }
    }
  })());
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = '';
  const entry = event.request.mode === 'navigate' && (url.href === self.registration.scope || url.href === local('index.html'));
  const key = entry ? local('index.html') : url.href;
  if (!assetUrls.has(key)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return (await cache.match(key)) || fetch(event.request);
  })());
});

