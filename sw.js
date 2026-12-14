const CACHE = 'amar-hisheb-cache-v22';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './firebase-auth.js',
  './manifest.webmanifest',
  './assets/logo.png',
  './assets/logo-mark.png',
  './assets/icons/dashboard.png',
  './assets/icons/products.png',
  './assets/icons/sales.png',
  './assets/icons/order.png',
  './assets/icons/delivery.png',
  './assets/icons/customer.png',
  './assets/icons/supplier.png',
  './assets/icons/purchase-return.png',
  './assets/icons/cashbook.png',
  './assets/icons/expense.png',
  './assets/icons/report.png',
  './assets/icons/hisab.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.allSettled(ASSETS.map((u) => c.add(u).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;

  // Page navigation: online হলে fresh, offline হলে cached app
  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put('./index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('./index.html').then((m) => m || caches.match('./')))
    );
    return;
  }

  // Static assets (CSS/JS/logo/icons): cache-first, offline-এও কাজ করবে
  e.respondWith(
    caches.match(e.request).then((cached) => {
      if (cached) return cached;
      return fetch(e.request)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(e.request, copy));
          }
          return res;
        })
        .catch(() => caches.match('./index.html'));
    })
  );
});
