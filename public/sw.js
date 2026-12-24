// '/index.html' must stay out of this list: the host redirects it to '/', and a redirect aborts the whole install.
const CACHE='romi-offline-v10';const ASSETS=["/", "/scales.js", "/feed-reminder.js", "/offline.js", "/app.js", "/model.js", "/motion.js", "/icons.js", "/weight-trend.js", "/refresh-ui.js", "/timer.js", "/local-timer.js", "/dates.js", "/timezone.js", "/medications.js", "/weighted-feed.js", "/style.css", "/fonts/fraunces.ttf", "/fonts/atkinson-regular.ttf", "/fonts/atkinson-bold.ttf", "/icon.svg", "/manifest.webmanifest"];
// A weak connection counts as no connection after this long.
const PATIENCE=4000;
// Pages opened from the saved copy keep using it, so one load never mixes two app versions.
const savedClients=new Set();
self.addEventListener('install',e=>e.waitUntil((async()=>{const cache=await caches.open(CACHE);for(const url of ASSETS){const r=await fetch(url,{credentials:'same-origin',redirect:'error',cache:'reload'});if(!r.ok)throw Error('Shell unavailable');await cache.put(url,r);}await self.skipWaiting();})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith('romi-offline-')&&key!==CACHE)await caches.delete(key);await self.clients.claim();})()));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url),path=u.pathname==='/index.html'?'/':u.pathname;
 if(e.request.method!=='GET'||u.origin!==self.location.origin||path.startsWith('/api/')||!ASSETS.includes(path))return;
 e.respondWith((async()=>{
  const saved=async()=>(await caches.open(CACHE)).match(path);
  if(savedClients.has(e.clientId)){const copy=await saved();if(copy)return copy;}
  const network=fetch(e.request);network.catch(()=>{});
  let timer;const slow=new Promise(resolve=>{timer=setTimeout(resolve,PATIENCE);});
  try{const r=await Promise.race([network,slow]);if(r&&r.status<500)return r;}catch{}finally{clearTimeout(timer);}
  const copy=await saved();if(!copy)return network.catch(()=>Response.error());
  if(e.request.mode==='navigate'&&e.resultingClientId)savedClients.add(e.resultingClientId);
  return copy;
 })());
});
