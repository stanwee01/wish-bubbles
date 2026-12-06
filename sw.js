// Wish Bubbles offline support.
// Pages: try the network first (so the password screen and new versions show), fall back to the cached app offline.
// Icons and fonts: serve from cache, refresh in the background. The /api sync calls are never cached.
const C = 'wish-bubbles-v2';
const SHELL = ['/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== C).map(n => caches.delete(n)))));
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin === location.origin && u.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(r => {
        // only keep the real app page, never the password screen
        if (r.ok && r.headers.get('x-wb-app') === '1') { const cp = r.clone(); caches.open(C).then(c => c.put('/', cp)); }
        return r;
      }).catch(() => caches.match('/'))
    );
    return;
  }

  const cacheable = u.origin === location.origin || u.host.endsWith('gstatic.com') || u.host.endsWith('googleapis.com');
  if (!cacheable) return;
  e.respondWith(caches.match(req).then(hit => {
    const net = fetch(req).then(r => { if (r.ok) { const cp = r.clone(); caches.open(C).then(c => c.put(req, cp)); } return r; }).catch(() => hit);
    return hit || net;
  }));
});
