const CACHE_VERSION = 'v7';
const STATIC_CACHE = `xainy-static-${CACHE_VERSION}`;
const API_CACHE = `xainy-api-${CACHE_VERSION}`;
const IMAGE_CACHE = `xainy-images-${CACHE_VERSION}`;
const META_CACHE = `xainy-meta-${CACHE_VERSION}`;

const ACTIVE_CACHES = [STATIC_CACHE, API_CACHE, IMAGE_CACHE, META_CACHE];

const CACHE_LIMITS = {
  [IMAGE_CACHE]: 180,
  [API_CACHE]: 80,
  [STATIC_CACHE]: 80,
};

const API_TTL_MS = 15 * 60 * 1000; // 15 minutes
const IMAGE_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days

const PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/favicon.svg'
];

// Simple in-flight pruning throttle so burst image loads don't thrash cache.keys()
const pendingPrunes = new Set();

function makeMetaKey(cacheName, requestUrl) {
  return `https://xainy-sw-meta.local/${encodeURIComponent(cacheName)}/${encodeURIComponent(requestUrl)}`;
}

async function touchEntry(cacheName, requestUrl) {
  try {
    const meta = await caches.open(META_CACHE);
    const key = makeMetaKey(cacheName, requestUrl);
    await meta.put(
      key,
      new Response(JSON.stringify({ url: requestUrl, ts: Date.now() }), {
        headers: { 'Content-Type': 'application/json' },
      })
    );
  } catch {
    // Ignore storage quota errors during metadata write
  }
}

async function getEntryAgeMs(cacheName, requestUrl) {
  try {
    const meta = await caches.open(META_CACHE);
    const hit = await meta.match(makeMetaKey(cacheName, requestUrl));
    if (!hit) return Infinity;
    const data = await hit.json();
    if (!data || typeof data.ts !== 'number') return Infinity;
    return Date.now() - data.ts;
  } catch {
    return Infinity;
  }
}

function schedulePrune(cacheName) {
  if (pendingPrunes.has(cacheName)) return;
  pendingPrunes.add(cacheName);
  setTimeout(async () => {
    try {
      const limit = CACHE_LIMITS[cacheName];
      if (!limit) return;
      const cache = await caches.open(cacheName);
      const keys = await cache.keys();
      if (keys.length <= limit) return;

      const meta = await caches.open(META_CACHE);
      const entries = await Promise.all(
        keys.map(async (req) => {
          let ts = 0;
          try {
            const hit = await meta.match(makeMetaKey(cacheName, req.url));
            if (hit) {
              const data = await hit.json();
              ts = typeof data?.ts === 'number' ? data.ts : 0;
            }
          } catch {}
          return { req, ts };
        })
      );

      entries.sort((a, b) => a.ts - b.ts);
      const toDelete = entries.slice(0, entries.length - limit);
      await Promise.all(
        toDelete.flatMap((entry) => [
          cache.delete(entry.req),
          meta.delete(makeMetaKey(cacheName, entry.req.url)),
        ])
      );
    } catch {
      // Never throw inside background cache maintenance
    } finally {
      pendingPrunes.delete(cacheName);
    }
  }, 1500);
}

async function putWithCap(cacheName, request, response) {
  try {
    const cache = await caches.open(cacheName);
    await cache.put(request, response);
    await touchEntry(cacheName, request.url);
    schedulePrune(cacheName);
  } catch {
    // Gracefully skip caching if browser storage quota is full
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => {
      return cache.addAll(PRECACHE_ASSETS).catch((err) => {
        console.warn('Precache partial fallback:', err);
      });
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => !ACTIVE_CACHES.includes(name))
          .map((name) => caches.delete(name))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Only handle GET requests
  if (request.method !== 'GET') return;

  // SPA navigations: network-first, fall back to cached app shell offline
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const shell = await caches.match('/index.html');
        return shell || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
      })
    );
    return;
  }

  // 1. TMDB Images: Cache-First with 14-day TTL & 180-entry LRU cap
  if (url.hostname.includes('image.tmdb.org')) {
    event.respondWith(
      caches.open(IMAGE_CACHE).then(async (cache) => {
        const cachedResponse = await cache.match(request);
        if (cachedResponse) {
          const age = await getEntryAgeMs(IMAGE_CACHE, request.url);
          if (age < IMAGE_TTL_MS) {
            void touchEntry(IMAGE_CACHE, request.url);
            return cachedResponse;
          }
        }
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.status === 200) {
            void putWithCap(IMAGE_CACHE, request, networkResponse.clone());
          }
          return networkResponse;
        } catch {
          return cachedResponse || Response.error();
        }
      })
    );
    return;
  }

  // 2. TMDB & AniList APIs: Stale-While-Revalidate with 15-min TTL & 80-entry cap
  if (url.hostname.includes('api.themoviedb.org') || url.hostname.includes('graphql.anilist.co')) {
    event.respondWith(
      caches.open(API_CACHE).then(async (cache) => {
        const cachedResponse = await cache.match(request);
        const age = cachedResponse ? await getEntryAgeMs(API_CACHE, request.url) : Infinity;

        const fetchPromise = fetch(request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
              void putWithCap(API_CACHE, request, networkResponse.clone());
            }
            return networkResponse;
          })
          .catch(() => cachedResponse || Response.error());

        if (cachedResponse && age < API_TTL_MS) {
          void touchEntry(API_CACHE, request.url);
          return cachedResponse;
        }
        return fetchPromise;
      })
    );
    return;
  }

  // 3. Same-origin API calls: never cache dynamic stream/API responses
  if (url.pathname.startsWith('/api/')) return;

  // 4. Same-origin Static JS/CSS Chunks: Network-First with LRU cap
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            void putWithCap(STATIC_CACHE, request, networkResponse.clone());
          }
          return networkResponse;
        })
        .catch(async () => (await caches.match(request)) || Response.error())
    );
  }
});