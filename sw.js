// Wish Bubbles offline support.
// The app page opens from the saved copy at once and is refreshed in the background (a new
// version shows the next time the app opens). Other pages try the network first.
// Icons and fonts: serve from cache, refresh in the background. The /api sync calls are never cached.
const C = 'wish-bubbles-v5';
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

  if (req.mode === 'navigate' && u.pathname === '/') {
    e.respondWith(caches.match('/').then(hit => {
      const net = fetch(req).then(r => {
        if (r.ok && (r.headers.get('content-type') || '').includes('text/html')) { const cp = r.clone(); caches.open(C).then(c => c.put('/', cp)); }
        return r;
      });
      if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
      return net.catch(() => caches.match('/'));
    }));
    return;
  }
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(r => {
        if (r.ok && u.pathname === '/' && (r.headers.get('content-type') || '').includes('text/html')) { const cp = r.clone(); caches.open(C).then(c => c.put('/', cp)); }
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
