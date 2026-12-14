// Cache only the editor's static files. Never cache user images, sign-in pages or outgoing requests.
const version='juice-icon-swap-2.0.0';
const assets=['./','app.css','app.js','effects.js','touch.png','icon512.png','dj.webp','sunny.webp','bolt.webp','orbit.webp','boss.svg','dm400.woff','dm700.woff','app.webmanifest'];
const urls=assets.map(file=>new URL(file,self.registration.scope).href);
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(version);
    await Promise.all(urls.map(async url=>{
      const res=await fetch(url,{cache:'reload'});
      if(!res.ok||res.redirected||res.type!=='basic')throw new Error('Offline copy unavailable');
      if(url===urls[0]&&!(await res.clone().text()).includes('id="swapBtn"'))throw new Error('Editor unavailable');
      await cache.put(url,res);
    }));
    await self.skipWaiting()
  })())
});
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('juice-icon-swap-')&&key!==version)await caches.delete(key);
  await self.clients.claim()
})()));
self.addEventListener('fetch',e=>{
  const r=e.request;
  if(r.method!=='GET'||!urls.includes(r.url))return;
  e.respondWith((async()=>{
    try{return await fetch(r)}
    catch(err){
      const item=await (await caches.open(version)).match(r.url);
      if(item)return item;
      throw err
    }
  })())
});
