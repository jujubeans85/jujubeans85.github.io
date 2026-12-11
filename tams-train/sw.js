const prefix = 'tams-train:' + self.registration.scope + ':';
const cacheName = prefix + '997365c0665f90be';
const assets = ["app.js", "assets/Tams-Train.pdf", "assets/barlow-condensed-bold.woff", "assets/data.js", "assets/field-notes.js", "assets/icon-192.png", "assets/icon-512.png", "assets/rides/brooklyn.webp", "assets/rides/cronulla.webp", "assets/rides/mann-street.webp", "assets/rides/newcastle.webp", "assets/rides/newtown.webp", "assets/rides/woy-woy.webp", "assets/share.jpg", "assets/train.jpg", "departure.css", "departure.js", "index.html", "manifest.webmanifest", "styles.css"];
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

