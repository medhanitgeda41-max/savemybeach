// Offline support: the app, TensorFlow.js and the AI model are cached on the phone.
// Bump VERSION when you deploy changes to app files.
const VERSION = 'smb-v7';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'store.js', 'classifier.js', 'i18n.js', 'config.js', 'manifest.webmanifest',
  'vendor/tf.min.js', 'vendor/leaflet.js', 'vendor/leaflet.css', 'vendor/images/marker-icon.png', 'vendor/images/marker-icon-2x.png',
  'vendor/images/marker-shadow.png', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'];
const MODEL = ['model/metadata.json', 'model/model.json', 'model/weights.bin'];
// Firebase (live sync) is loaded from Google's servers; keep a copy so the app can also start offline.
const FIREBASE = ['firebase-app.js', 'firebase-firestore.js'].map(f => `https://www.gstatic.com/firebasejs/10.12.2/${f}`);

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(async c => {
    // cache: 'reload' = always download fresh files, never reuse the browser's old copies
    await c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })));
    await Promise.all(MODEL.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    await Promise.all(FIREBASE.map(u => c.add(u).catch(() => {})));
  }).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method === 'GET' && url.origin === 'https://www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) {
    e.respondWith(caches.open(VERSION).then(async c => (await c.match(e.request)) ||
      fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; })));
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const fresh = url.pathname.includes('/model/') || url.pathname.endsWith('config.js');
  e.respondWith(caches.open(VERSION).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
    if (fresh) return net.catch(() => hit || Response.error());   // model + config: network first
    net.catch(() => {});
    return hit || net;                                            // app files: cache first, update in background
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const target = new URL((e.notification.data && e.notification.data.url) || './#/guard', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const w = list.find(c => c.url.startsWith(self.registration.scope));
    if (w) { w.navigate(target).catch(() => {}); return w.focus(); }
    return self.clients.openWindow(target);
  }));
});
