const CACHE_PREFIX = 'pvd-picker-';
const CACHE_NAME = 'pvd-picker-v3-23';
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
  if (typeof AbortController === 'undefined') {
    return fetch(request);
  }
  const controller = new AbortController();
  const timer = setTimeout(function() {
    controller.abort();
  }, timeoutMs);

  return fetch(request, { cache: 'no-cache', signal: controller.signal }).then(function(res) {
    clearTimeout(timer);
    return res;
  }, function(err) {
    clearTimeout(timer);
    throw err;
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
    event.respondWith(
      fetchWithNavTimeout(req, NAV_TIMEOUT_MS).then(function(networkRes) {
        if (networkRes && networkRes.ok && networkRes.type === 'basic') {
          const cloneIndex = networkRes.clone();
          const cloneRoot = networkRes.clone();
          caches.open(CACHE_NAME).then(function(cache) {
            cache.put('./index.html', cloneIndex);
            cache.put('./', cloneRoot);
          }).catch(function() {});
        }
        return networkRes;
      }).catch(function() {
        return caches.match('./index.html').then(function(cachedIndex) {
          return cachedIndex || caches.match('./') || caches.match(req);
        });
      })
    );
    return;
  }

  // Aset statik sama-asal (manifest, ikon): Stale-While-Revalidate
  event.respondWith(
    caches.match(req).then(function(cachedRes) {
      const networkFetch = fetch(req).then(function(networkRes) {
        if (networkRes && networkRes.ok && networkRes.type === 'basic') {
          const clone = networkRes.clone();
          caches.open(CACHE_NAME).then(function(cache) {
            cache.put(req, clone);
          }).catch(function() {});
        }
        return networkRes;
      }).catch(function() {
        return cachedRes;
      });
      return cachedRes || networkFetch;
    })
  );
});
