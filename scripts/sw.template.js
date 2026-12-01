const prefix = 'voice-studio:' + self.registration.scope + ':';
const cacheName = prefix + '__VERSION__';
const files = __FILES__.map(file => new URL(file, self.registration.scope).href);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(
    files.map(file => new Request(file, { cache: 'reload' })),
  )));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('message', event => {
  if (event.data === 'ACTIVATE_UPDATE') event.waitUntil(self.skipWaiting());
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const scope = self.registration.scope;
  const navigation = event.request.mode === 'navigate' &&
    (url.href === scope || url.href === new URL('index.html', scope).href);
  const key = navigation ? new URL('index.html', scope).href : url.href;
  if (!files.includes(key)) return;
  event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(key)) || fetch(event.request)));
});

