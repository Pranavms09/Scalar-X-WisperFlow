// Service worker for the waiter app. Caches only the static /w/ shell so the
// app opens on a flaky connection. Never touches /api/* or anything outside /w/.

const CACHE = 'otter-w-v5';
const SHELL = [
  '/w/',
  '/w/app.css',
  '/w/app.js',
  '/w/main.js',
  '/w/mic.js',
  '/w/review.js',
  '/w/alerts.js',
  '/w/lib.js',
  '/w/net.js',
  '/w/auth.js',
  '/w/config.js',
  '/w/manifest.webmanifest',
  '/w/icons/icon-192.png',
  '/w/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

// Drop shell caches from older versions.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('otter-w-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // Anything not a GET for a shell file goes straight to the network, untouched.
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (!SHELL.includes(url.pathname)) return;

  // Network first, so a new deploy shows at once; the cache is only the offline fallback.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok && !response.redirected) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(url.pathname, copy));
        }
        return response;
      })
      .catch(() => caches.match(url.pathname).then((hit) => hit ?? Response.error())),
  );
});
