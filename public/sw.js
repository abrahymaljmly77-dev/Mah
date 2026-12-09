const CACHE_NAME = 'almunir-pwa-v42';
const CORE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/xlsx.full.min.js',
  '/pdf_templates.js',
  '/thermal_printer.js',
  '/solar_systems.js',
  '/smart_tools.js',
  '/owner_reports.js',
  '/auto_backup.js',
  '/import_excel.js',
  '/import_accounts.js',
  '/cloud_sync.js',
  '/drive_backup.js',
  '/vendor/firebase/firebase-app.js',
  '/vendor/firebase/firebase-auth.js',
  '/vendor/firebase/firebase-firestore.js',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
  '/assets/aistudio/______________________________________71027b7b.csv',
];

function isOfflineNow() {
  return typeof self.navigator !== 'undefined' && self.navigator.onLine === false;
}

function fetchWithTimeout(req, ms) {
  if (isOfflineNow()) return Promise.reject(new Error('offline'));
  if (typeof AbortController !== 'function') return fetch(req);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return fetch(req, { signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

function isCacheable(res, allowCors) {
  if (!res || res.status !== 200) return false;
  if (res.type === 'basic') return true;
  return Boolean(allowCors && (res.type === 'cors' || res.type === 'default'));
}

async function putInCache(key, res) {
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(key, res);
  } catch {}
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        await Promise.allSettled(
          CORE_ASSETS.map((url) =>
            fetchWithTimeout(new Request(url, { cache: 'reload' }), 8000)
              .then((res) => (isCacheable(res, false) ? cache.put(url, res) : null))
              .catch(() => cache.add(url).catch(() => {}))
          )
        );
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Let direct file downloads and version.json pass straight through to the network
  if (
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/downloads/') || url.pathname === '/version.json')
  ) {
    return;
  }

  // Dynamic API routes: instant offline response when disconnected, short timeout otherwise
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetchWithTimeout(req, 2500).catch(
        () =>
          new Response(
            JSON.stringify({
              offline: true,
              error: 'الوضع المحلي',
            }),
            {
              status: 503,
              headers: { 'Content-Type': 'application/json; charset=utf-8' },
            }
          )
      )
    );
    return;
  }

  // Same-origin navigations: Instant Cache-First + silent background refresh when online
  if (
    url.origin === self.location.origin &&
    (req.mode === 'navigate' || req.destination === 'document')
  ) {
    event.respondWith(
      (async () => {
        const cached =
          (await caches.match(req, { ignoreSearch: true, ignoreVary: true })) ||
          (await caches.match('/index.html', { ignoreVary: true })) ||
          (await caches.match('/', { ignoreVary: true }));

        if (cached) {
          if (!isOfflineNow()) {
            event.waitUntil(
              fetchWithTimeout(new Request('/index.html', { cache: 'no-cache' }), 4500)
                .then((res) => {
                  if (isCacheable(res, false)) {
                    putInCache('/index.html', res.clone());
                    putInCache('/', res.clone());
                  }
                })
                .catch(() => {})
            );
          }
          return cached;
        }

        try {
          const res = await fetchWithTimeout(req, 6000);
          if (isCacheable(res, false)) {
            putInCache('/index.html', res.clone());
            putInCache('/', res.clone());
          }
          return res;
        } catch {
          return new Response(
            '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>المنير</title><body style="font-family:sans-serif;text-align:center;padding:40px;background:#0f2c44;color:#fff"><h2>المنير</h2><p>افتح التطبيق مرة واحدة مع توفر الإنترنت لحفظه على الجهاز والعمل به دائماً بدون نت.</p><button onclick="location.reload()" style="padding:10px 20px;border-radius:8px;border:0;background:#0f7653;color:#fff;font-weight:700">إعادة المحاولة</button></body></html>',
            { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        }
      })()
    );
    return;
  }

  // Same-origin static assets (including vendored Firebase SDK): Instant Cache-First
  if (url.origin === self.location.origin) {
    event.respondWith(
      (async () => {
        const cached =
          (await caches.match(req, { ignoreVary: true })) ||
          (await caches.match(req, { ignoreSearch: true, ignoreVary: true })) ||
          (await caches.match(url.pathname, { ignoreVary: true }));

        if (cached) {
          if (!isOfflineNow()) {
            event.waitUntil(
              fetchWithTimeout(req, 4500)
                .then((res) => {
                  if (isCacheable(res, false)) {
                    putInCache(url.pathname, res.clone());
                  }
                })
                .catch(() => {})
            );
          }
          return cached;
        }

        try {
          const res = await fetchWithTimeout(req, 5000);
          if (isCacheable(res, false)) {
            putInCache(url.pathname, res.clone());
          }
          return res;
        } catch {
          return new Response('', { status: 504 });
        }
      })()
    );
    return;
  }

  // Google Fonts: Cache-First with immediate silent fallback when offline
  if (url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com') {
    event.respondWith(
      (async () => {
        const cached = await caches.match(req, { ignoreVary: true });
        if (cached) return cached;
        if (isOfflineNow()) {
          return url.origin === 'https://fonts.googleapis.com'
            ? new Response('', { status: 200, headers: { 'Content-Type': 'text/css' } })
            : new Response('', { status: 204 });
        }
        try {
          const res = await fetchWithTimeout(req, 1800);
          if (isCacheable(res, true)) {
            putInCache(req, res.clone());
          }
          return res;
        } catch {
          return url.origin === 'https://fonts.googleapis.com'
            ? new Response('', { status: 200, headers: { 'Content-Type': 'text/css' } })
            : new Response('', { status: 204 });
        }
      })()
    );
  }
});
