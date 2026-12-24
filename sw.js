const CACHE_NAME = 'doha-food-shell-v5';
const RUNTIME_CACHE = 'doha-food-runtime-v5';

const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './firebase-applet-config.json',
  './public/firebase-sync.js',
  './public/assets/images/icon-192.png',
  './public/assets/images/icon-512.png',
  './public/assets/images/apple-touch-icon.png',
];

const OPTIONAL_CDN_PRECACHE = [
  'https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600;700&display=swap',
  'https://cdn.jsdelivr.net/npm/lucide@0.383.0/dist/umd/lucide.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.2/jspdf.umd.min.js',
];

// Never intercept Firebase Auth, OAuth popups, Firestore API, or Firebase SDK modules
const BYPASS_HOSTS = [
  'firestore.googleapis.com',
  'firebase.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'accounts.google.com',
  'apis.google.com',
  'oauth2.googleapis.com',
  'firebaseapp.com',
  'web.app',
  'googleapis.com',
  'www.gstatic.com',
];

const CDN_CACHE_HOSTS = [
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'cdn.jsdelivr.net',
  'cdnjs.cloudflare.com',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.all([
      caches.open(CACHE_NAME).then((cache) =>
        Promise.allSettled(
          APP_SHELL.map((asset) =>
            cache.add(new Request(asset, { cache: 'reload' })).catch(() => null)
          )
        )
      ),
      caches.open(RUNTIME_CACHE).then((cache) =>
        Promise.allSettled(
          OPTIONAL_CDN_PRECACHE.map((url) =>
            fetch(url, { mode: 'cors' })
              .then((res) => (res && res.status === 200 ? cache.put(url, res) : null))
              .catch(() => null)
          )
        )
      ),
    ]).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME && k !== RUNTIME_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function offlineImageFallback() {
  return (
    (await caches.match('./public/assets/images/icon-192.png', { ignoreSearch: true })) ||
    (await caches.match('./public/assets/images/apple-touch-icon.png', { ignoreSearch: true })) ||
    Response.error()
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  if (!url.protocol.startsWith('http')) return;
  if (BYPASS_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith('.' + h))) {
    return;
  }

  // Never intercept Firebase Auth helper routes on same origin
  if (url.pathname.startsWith('/__/auth/')) return;

  // Navigation requests (HTML): Network-first with offline fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          }
          return res;
        })
        .catch(async () => {
          const cached =
            (await caches.match(req, { ignoreSearch: true })) ||
            (await caches.match('./index.html', { ignoreSearch: true })) ||
            (await caches.match('./', { ignoreSearch: true }));
          return cached || Response.error();
        })
    );
    return;
  }

  // Same-origin files
  if (url.origin === self.location.origin) {
    const isCodeOrConfig = /\.(js|json|html)$/i.test(url.pathname);
    const isImage = req.destination === 'image' || /\.(png|jpe?g|webp|svg|ico)$/i.test(url.pathname);

    // Network-first for JS/JSON/HTML so auth/sync updates apply immediately, with offline cache fallback
    if (isCodeOrConfig) {
      event.respondWith(
        fetch(req)
          .then((res) => {
            if (res && res.status === 200) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
            }
            return res;
          })
          .catch(async () => (await caches.match(req, { ignoreSearch: true })) || Response.error())
      );
      return;
    }

    // Stale-while-revalidate for images and other static assets
    event.respondWith(
      caches.match(req, { ignoreSearch: true }).then((cached) => {
        const networkFetch = fetch(req)
          .then((res) => {
            if (res && res.status === 200) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
            }
            return res;
          })
          .catch(() => {
            if (cached) return cached;
            if (isImage) return offlineImageFallback();
            return Response.error();
          });
        if (cached) {
          event.waitUntil(networkFetch.catch(() => null));
          return cached;
        }
        return networkFetch;
      })
    );
    return;
  }

  // Trusted CDN assets (fonts, Lucide, html2canvas, jsPDF): Cache-first
  if (CDN_CACHE_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith('.' + h))) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req)
          .then((res) => {
            if (res && (res.status === 200 || res.type === 'opaque')) {
              const copy = res.clone();
              caches.open(RUNTIME_CACHE).then((cache) => cache.put(req, copy));
            }
            return res;
          })
          .catch(() => cached || Response.error());
      })
    );
  }
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
