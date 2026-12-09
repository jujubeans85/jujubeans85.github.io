'use strict';
const prefix='easy-phone:'+self.registration.scope+':';
const cacheName=prefix+'ab5e7765c58d';
const assets=['./','./index.html','./styles.css','./builder.css','./layout.js','./builder.js','./design-guide.html','./phone.js','./companion.js','./manifest.webmanifest','./icon-180.png','./icon-192.png','./icon-512.png'];
const url=file=>new URL(file,self.registration.scope).href;
const urls=assets.map(url);
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(cacheName);
    await cache.addAll(urls.map(key=>new Request(key,{cache:'reload'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==cacheName)await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const current=new URL(event.request.url);
  current.search='';current.hash='';
  if(!urls.includes(current.href))return;
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName);
    return (await cache.match(current.href))||fetch(event.request);
  })());
});
