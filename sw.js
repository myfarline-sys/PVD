const CACHE_PREFIX = 'pvd-picker-';
const CACHE_NAME = 'pvd-picker-v3-24';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];
const NAV_TIMEOUT_MS = 4000;

self.addEventListener('install', function(event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function(cache) {
      return cache.addAll(CORE_ASSETS);
    }).then(function() {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function(event) {
  event.waitUntil(
    caches.keys().then(function(keys) {
      return Promise.all(
        keys
          .filter(function(key) {
            return key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE_NAME;
          })
          .map(function(oldKey) {
            return caches.delete(oldKey);
          })
      );
    }).then(function() {
      return self.clients.claim();
    })
  );
});

function fetchWithNavTimeout(request, timeoutMs) {
  const targetUrl = (typeof request === 'string') ? request : request.url;
  const baseOpts = { cache: 'no-cache', redirect: 'follow', credentials: 'same-origin' };
  if (typeof AbortController === 'undefined') {
    return fetch(targetUrl, baseOpts);
  }
  const controller = new AbortController();
  const timer = setTimeout(function() {
    controller.abort();
  }, timeoutMs);

  return fetch(targetUrl, Object.assign({}, baseOpts, { signal: controller.signal })).then(function(res) {
    clearTimeout(timer);
    return res;
  }, function(err) {
    clearTimeout(timer);
    throw err;
  });
}

function createOfflineFallbackResponse() {
  const html = '<!DOCTYPE html><html lang="ms"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>PVD Stock Picker — Offline</title>' +
    '<style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#f1f5f9;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:16px;text-align:center}.box{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:20px;max-width:360px;box-shadow:0 2px 8px rgba(0,0,0,.08)}h3{margin:0 0 8px}p{margin:0 0 14px;font-size:13px;color:#475569;line-height:1.45}button{background:#059669;color:#fff;border:none;border-radius:10px;padding:10px 16px;font-weight:700;cursor:pointer}</style>' +
    '</head><body><div class="box"><h3>Tiada Sambungan Internet</h3><p>Halaman aplikasi belum tersedia dalam cache offline. Sila sambung semula internet dan cuba muat semula.</p><button type="button" onclick="location.reload()">Cuba Semula</button></div></body></html>';
  return new Response(html, {
    status: 503,
    statusText: 'Service Unavailable',
    headers: { 'Content-Type': 'text/html; charset=utf-8' }
  });
}

self.addEventListener('fetch', function(event) {
  const req = event.request;
  if (!req || req.method !== 'GET') return;

  let reqUrl;
  try {
    reqUrl = new URL(req.url);
  } catch (e) {
    return;
  }

  // Jangan pintas panggilan API luaran (cth: Google Apps Script)
  if (reqUrl.origin !== self.location.origin) return;

  const isNavigation = req.mode === 'navigate' ||
    reqUrl.pathname.endsWith('/') ||
    reqUrl.pathname.endsWith('/index.html');

  if (isNavigation) {
    let resolveCacheDone;
    const cacheDonePromise = new Promise(function(resolve) {
      resolveCacheDone = resolve;
    });
    event.waitUntil(cacheDonePromise);

    event.respondWith(
      fetchWithNavTimeout(req, NAV_TIMEOUT_MS).then(function(networkRes) {
        if (networkRes && networkRes.ok && networkRes.type === 'basic') {
          const cloneIndex = networkRes.clone();
          const cloneRoot = networkRes.clone();
          caches.open(CACHE_NAME).then(function(cache) {
            return Promise.all([
              cache.put('./index.html', cloneIndex),
              cache.put('./', cloneRoot)
            ]);
          }).catch(function() {}).then(resolveCacheDone);
        } else {
          resolveCacheDone();
        }
        return networkRes;
      }).catch(function() {
        resolveCacheDone();
        return caches.match('./index.html').then(function(cachedIndex) {
          return cachedIndex || caches.match('./') || caches.match(req);
        }).then(function(cachedRes) {
          return cachedRes || createOfflineFallbackResponse();
        });
      })
    );
    return;
  }

  // Aset statik sama-asal (manifest, ikon): Stale-While-Revalidate + waitUntil segerak
  const networkUpdatePromise = fetch(req).then(function(networkRes) {
    if (networkRes && networkRes.ok && networkRes.type === 'basic') {
      const clone = networkRes.clone();
      return caches.open(CACHE_NAME).then(function(cache) {
        return cache.put(req, clone);
      }).then(function() {
        return networkRes;
      }).catch(function() {
        return networkRes;
      });
    }
    return networkRes;
  }).catch(function() {
    return null;
  });

  event.waitUntil(networkUpdatePromise);

  event.respondWith(
    caches.match(req).then(function(cachedRes) {
      if (cachedRes) return cachedRes;
      return networkUpdatePromise.then(function(netRes) {
        return netRes || Response.error();
      });
    })
  );
});