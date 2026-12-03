// The app's service worker. scripts/build-sw.mjs writes dist/sw.js from this
// file on every build, replacing the two placeholders below: BUILD_ID, a hash
// of every precached file, and PRECACHE, the app shell's paths. A build that
// changes any of those files changes BUILD_ID, so the browser installs the new
// worker and the old cache goes away.
//
// Only the app shell is cached. Requests to the server and the identity
// provider, and any other path, go to the network untouched: the worker never
// stores data or tokens.

const BUILD_ID = __BUILD_ID__;
const PRECACHE = __PRECACHE__;
const CACHE = `wealth-${BUILD_ID}`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // 'reload' skips the HTTP cache, so the shell is this build's files.
      .then((cache) =>
        cache.addAll(
          PRECACHE.map((path) => new Request(path, { cache: 'reload' })),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('wealth-') && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  // Pages: the network first, so a new build shows up on the next load; the
  // cached shell only when the network is unreachable.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() =>
        caches
          .match('/index.html', { cacheName: CACHE })
          .then((cached) => cached ?? Response.error()),
      ),
    );
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !PRECACHE.includes(url.pathname))
    return;
  // The shell's files: hashed or replaced together with BUILD_ID, so the
  // cached copy is the right one.
  event.respondWith(
    caches
      .match(url.pathname, { cacheName: CACHE })
      .then((cached) => cached ?? fetch(request)),
  );
});
