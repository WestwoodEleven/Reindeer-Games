// Reindeer Games service worker.
// 1. Opens fast: keeps a copy of the site and its libraries on the phone.
//    The page itself always tries the network first, so updates show up right away.
// 2. Shows steal alerts sent by the Cloud Functions (web push through Firebase).
const CACHE = 'rg-v2';
const SHELL = ['./', 'index.html', 'config.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// Network first, but don't keep people waiting on weak signal: after 4 seconds use the saved copy.
function networkFirst(req, key) {
  return caches.open(CACHE).then(cache => new Promise(resolve => {
    let done = false;
    const fallback = () => cache.match(key || req).then(r => r || cache.match('./'));
    const timer = setTimeout(() => fallback().then(r => { if (r && !done) { done = true; resolve(r); } }), 4000);
    // Skip the browser's own short-term cache so new versions of the site show up right away.
    fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then(res => {
      if (res && res.ok) cache.put(key || req, res.clone());
      clearTimeout(timer); if (!done) { done = true; resolve(res); }
    }).catch(() => {
      clearTimeout(timer);
      fallback().then(r => { if (!done) { done = true; resolve(r || Response.error()); } });
    });
  }));
}
// Saved copy right away, refreshed in the background.
function staleWhileRevalidate(req) {
  return caches.open(CACHE).then(cache => cache.match(req).then(hit => {
    const net = fetch(req).then(res => { if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()); return res; }).catch(() => hit);
    return hit || net;
  }));
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const scope = new URL(self.registration.scope);
  if (url.origin === scope.origin && url.pathname.startsWith(scope.pathname)) {
    if (req.mode === 'navigate') { e.respondWith(networkFirst(req, 'index.html')); return; }
    if (url.pathname.endsWith('/config.js') || url.pathname.endsWith('/sw.js')) { e.respondWith(networkFirst(req)); return; }
    e.respondWith(staleWhileRevalidate(req));
    return;
  }
  // Libraries and fonts. Everything else (Firebase data, photos, sign-in) goes straight to the network.
  if ((url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/'))
    || url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(staleWhileRevalidate(req));
  }
});

// ---- Alerts ----
self.addEventListener('push', e => {
  let msg = {};
  try { msg = e.data ? e.data.json() : {}; } catch { msg = { notification: { body: e.data && e.data.text() } }; }
  const n = msg.notification || {}, d = msg.data || {};
  const title = n.title || d.title || 'Reindeer Games';
  e.waitUntil(self.registration.showNotification(title, {
    body: n.body || d.body || '',
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    silent: d.silent === '1',
    data: { link: d.link || '#feed' },
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const target = new URL((e.notification.data && e.notification.data.link) || '#feed', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) {
      if (c.url.startsWith(self.registration.scope)) { return c.focus().then(w => (w || c).navigate ? (w || c).navigate(target) : null).catch(() => null); }
    }
    return self.clients.openWindow(target);
  }));
});
