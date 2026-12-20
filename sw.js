// ZetuRoots PWA Service Worker v1.16.0
const CACHE_NAME = 'zeturoots-v1.21.0';
const STATIC_ASSETS = [
  './',
  './index.html',
  './app.css',
  './tw.css',
  './zr-ui.js',
  './app.js',
  './zr-cloud.js',
  './zr-social.js',
  './zr-wallet.js',
  './zr-admin.js',
  './zr-apply.js',
  './zr-browse.js',
  './zr-library.js',
  './manifest.webmanifest',
  './assets/logo.png',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

// Install Event: Cache Core Static Shell
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('[ZetuRoots SW] Pre-caching static assets');
      return cache.addAll(STATIC_ASSETS);
    }).then(() => self.skipWaiting())
  );
});

// Activate Event: Clear Old Caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key.startsWith('zeturoots-') && key !== CACHE_NAME) {
            console.log('[ZetuRoots SW] Purging old cache:', key);
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Cache only explicitly listed public static assets; never API, auth, or provider responses.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin ||
      request.headers.has('Authorization') || request.headers.has('Range') || url.search) return;
  const allowed = STATIC_ASSETS.some(path => new URL(path, self.registration.scope).href === url.href);
  if (!allowed) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(request);
      if (response.ok && !/private|no-store/i.test(response.headers.get('Cache-Control') || '')) {
        await cache.put(request, response.clone());
      }
      return response;
    } catch {
      return (await cache.match(request)) || Response.error();
    }
  })());
});
