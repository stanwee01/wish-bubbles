// Keeps Wish Bubbles working offline: serve the cached app, refresh it in the background.
const C='wish-bubbles-v1',FILES=['/','/index.html','/manifest.webmanifest','/icon.svg','/icon-192.png','/icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(FILES)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!==C).map(n=>caches.delete(n)))));self.clients.claim()});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const u=new URL(e.request.url);
  e.respondWith(caches.match(e.request,{ignoreSearch:u.origin===location.origin&&u.pathname==='/'}).then(hit=>{
    const net=fetch(e.request).then(r=>{if(r.ok&&(u.origin===location.origin||u.host.endsWith('gstatic.com')||u.host.endsWith('googleapis.com'))){const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp))}return r}).catch(()=>hit);
    return hit||net;
  }));
});
