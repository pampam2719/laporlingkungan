const CACHE = 'laporlingkungan-warga-v3';
const SHELL = ['/manifest.json', '/logo-mark.png', '/favicon-64.png', '/apple-touch-icon.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
      await self.clients.claim();
    })()
  );
});

// Navigasi dokumen sengaja TIDAK diintersepsi: browser selalu meminta HTML
// terbaru ke server, sehingga deploy baru langsung terlihat dan tidak ada
// kemungkinan halaman gagal dimuat karena logika cache di service worker.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (req.mode === 'navigate' || req.destination === 'document') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // Aset statis: sajikan dari cache bila ada, perbarui di belakang layar.
  event.respondWith(
    (async () => {
      try {
        const cache = await caches.open(CACHE);
        const cached = await cache.match(req);
        const network = fetch(req)
          .then((res) => {
            if (res && res.status === 200 && res.type === 'basic') {
              cache.put(req, res.clone()).catch(() => {});
            }
            return res;
          })
          .catch(() => cached);
        return cached || (await network);
      } catch {
        return fetch(req);
      }
    })()
  );
});
