const CACHE = 'lanmind-optical-receiver-dev';
const PRECACHE = [];
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)));
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith('lanmind-optical-receiver-') && key !== CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/receiver/')) return;
  // These are static same-origin resources. A module request can add an Origin
  // header that was absent when the same URL was precached.
  event.respondWith(caches.open(CACHE).then(async (cache) =>
    await cache.match(event.request, { ignoreVary: true }) || fetch(event.request),
  ));
});
