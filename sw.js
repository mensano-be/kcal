// Service worker : l'app fonctionne hors ligne.
// Stratégie "stale-while-revalidate" : réponse immédiate depuis le cache,
// mise à jour en arrière-plan (la nouvelle version s'affiche au lancement suivant).
const CACHE = 'kcal-v1';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './foods-seed.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  const network = fetch(req)
    .then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    });
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(cached => cached || network.catch(() => caches.match('./index.html')))
  );
  e.waitUntil(network.then(() => {}, () => {}));
});
