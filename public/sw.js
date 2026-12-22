const CACHE_NAME = 'almunir-pwa-v81';
const CORE_ASSETS = [
  '/',
  '/index.html',
  '/firebase-config.json',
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
  '/accounting_pro.js',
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

const FIRST_PARTY_SCRIPTS = new Set([
  '/firebase-config.json',
  '/manifest.webmanifest',
  '/pdf_templates.js',
  '/thermal_printer.js',
  '/solar_systems.js',
  '/smart_tools.js',
  '/owner_reports.js',
  '/auto_backup.js',
  '/import_excel.js',
  '/import_accounts.js',
  '/accounting_pro.js',
  '/cloud_sync.js',
  '/drive_backup.js',
]);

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

async function matchAnyCache(req, pathFallback) {
  return (
    (await caches.match(req, { ignoreVary: true })) ||
    (await caches.match(req, { ignoreSearch: true, ignoreVary: true })) ||
    (pathFallback ? await caches.match(pathFallback, { ignoreVary: true }) : undefined)
  );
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

self.addEventListener('message', (event) => {
  const type = event?.data?.type;
  if (type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (type === 'CLEAR_CACHES') {
    event.waitUntil(
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .then(async () => {
          const cache = await caches.open(CACHE_NAME);
          await Promise.allSettled(
            CORE_ASSETS.map((url) =>
              fetchWithTimeout(new Request(url, { cache: 'reload' }), 6000)
                .then((res) => (isCacheable(res, false) ? cache.put(url, res) : null))
                .catch(() => {})
            )
          );
        })
        .catch(() => {})
        .finally(() => {
          try {
            event.ports?.[0]?.postMessage({ ok: true });
          } catch {}
        })
    );
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const forceFresh = url.searchParams.has('_upd') || req.cache === 'reload' || req.cache === 'no-store';

  // Direct downloads & version manifest always go straight to network
  if (
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/downloads/') || url.pathname === '/version.json' || url.pathname === '/sw.js')
  ) {
    return;
  }

  // Dynamic API routes: short timeout with offline JSON fallback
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

  // Same-origin navigations: Network-First (fast 2.2s timeout) -> Cache fallback when offline/slow
  if (
    url.origin === self.location.origin &&
    (req.mode === 'navigate' || req.destination === 'document' || url.pathname === '/' || url.pathname === '/index.html')
  ) {
    event.respondWith(
      (async () => {
        if (!isOfflineNow()) {
          try {
            const netReq = new Request('/index.html', { cache: 'no-store' });
            const res = await fetchWithTimeout(netReq, forceFresh ? 5500 : 2200);
            if (isCacheable(res, false)) {
              await putInCache('/index.html', res.clone());
              await putInCache('/', res.clone());
              return res;
            }
          } catch {}
        }

        const cached =
          (await caches.match(req, { ignoreSearch: true, ignoreVary: true })) ||
          (await caches.match('/index.html', { ignoreVary: true })) ||
          (await caches.match('/', { ignoreVary: true }));

        if (cached) return cached;

        return new Response(
          '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>المنير</title><body style="font-family:sans-serif;text-align:center;padding:40px;background:#0c263b;color:#fff"><h2>المنير</h2><p>افتح التطبيق مرة واحدة مع توفر الإنترنت لحفظه على الجهاز والعمل به دائماً بدون نت.</p><button onclick="location.reload()" style="padding:10px 20px;border-radius:8px;border:0;background:#0c7552;color:#fff;font-weight:700">إعادة المحاولة</button></body></html>',
          { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        );
      })()
    );
    return;
  }

  // First-party app scripts & configs: Network-First so app updates apply immediately without stale JS
  if (url.origin === self.location.origin && (FIRST_PARTY_SCRIPTS.has(url.pathname) || forceFresh)) {
    event.respondWith(
      (async () => {
        if (!isOfflineNow()) {
          try {
            const freshReq = new Request(url.pathname, { cache: 'no-store' });
            const res = await fetchWithTimeout(freshReq, forceFresh ? 5500 : 2200);
            if (isCacheable(res, false)) {
              await putInCache(url.pathname, res.clone());
              return res;
            }
          } catch {}
        }
        const cached = await matchAnyCache(req, url.pathname);
        return cached || new Response('', { status: 504 });
      })()
    );
    return;
  }

  // Heavy static vendor/binary assets (Firebase vendor, XLSX, icons): Instant Cache-First + silent revalidate
  if (url.origin === self.location.origin) {
    event.respondWith(
      (async () => {
        const cached = await matchAnyCache(req, url.pathname);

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
