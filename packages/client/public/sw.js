// Spellwake service worker: makes the game installable and keeps the app shell for a flaky
// connection. It never caches card data or the game server; those always come from the network.
const SHELL = 'spellwake-shell-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(['./', 'manifest.webmanifest', 'icon-192.png', 'logo.svg']).catch(() => undefined)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

// Pages: network first, the saved shell only when offline. Everything else goes straight to the network.
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() => caches.match('./')));
});
