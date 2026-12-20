// Mellomlagrer appen slik at den åpner og virker uten nett (f.eks. i butikken).
const CACHE = 'husapp-v26';
const FILES = [
  './', './index.html', './css/style.css', './manifest.webmanifest', './icon.svg',
  './js/app.js', './js/data.js', './js/logic.js', './js/store.js', './js/cloud.js', './js/config.js', './js/import-kostholdsplan.js',
  './js/calendar.js', './js/calendar-view.js', './js/receipts.js', './js/receipts-view.js', './js/crop.js',
  './js/house.js', './js/house-data.js', './js/house-status.js', './js/house-view.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== 'husapp-bilder').map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Nett først når vi er på nett (får nyeste versjon), ellers fra cache.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(
    // no-cache: spør alltid GitHub om fila er endret, i stedet for å bruke nettleserens 10-minutters cache.
    fetch(e.request, { cache: 'no-cache' })
      .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res; })
      .catch(() => caches.match(e.request, { ignoreSearch: true })),
  );
});
