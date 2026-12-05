/* Only the application shell and static assets are cached. API responses and credentials never are. */
const CACHE = 'syncteam-shell-v3-__BUILD__';
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const response = await fetch('/', { cache: 'reload' });
      const html = await response.text();
      await cache.put('/', new Response(html, { headers: { 'Content-Type': 'text/html' } }));
      const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^" ]+)"/g)].map(
        (match) => match[1],
      );
      await cache.addAll(['/favicon.svg', ...assets]);
      await self.skipWaiting();
    })(),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('syncteam-shell-') && key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  const request = event.request,
    url = new URL(request.url);
  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname === '/ws'
  )
    return;
  if (
    request.mode !== 'navigate' &&
    !url.pathname.startsWith('/assets/') &&
    url.pathname !== '/favicon.svg'
  )
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      // Hashed same-origin assets are identical across requests. Vite emits Vary: Origin,
      // while module preloads and cache.addAll use different Origin header values.
      if (url.pathname.startsWith('/assets/')) {
        const cachedAsset = await cache.match(request, { ignoreVary: true });
        if (cachedAsset) return cachedAsset;
      }
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      } catch {
        const cached =
          (await cache.match(request, { ignoreVary: true })) ??
          (request.mode === 'navigate' ? await cache.match('/') : undefined);
        return cached ?? Response.error();
      }
    })(),
  );
});
