// Service worker: ține aplicația (HTML, JS, CSS, fonturi) pe dispozitiv, ca pagina să se poată
// reîncărca fără rețea. Nu atinge /api: datele și coada sunt treaba motorului offline.
const VERSION = '__VERSION__';
const FILES = '__FILES__';
const PREFIX = 'inspectii-app-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter((name) => name.startsWith(PREFIX) && name !== CACHE);
    await Promise.all(old.map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api')) return;
  // Orice adresă a aplicației (de exemplu /inspectii/123) pornește din aceeași pagină.
  const key = request.mode === 'navigate' ? '/' : request;
  // ignoreVary: serverul trimite „Vary: Origin” (din CORS), iar <script type="module"> cere cu alt Origin
  // decât instalarea. Fără el, HTML-ul s-ar găsi în cache, dar JS-ul nu, și pagina ar rămâne albă offline.
  event.respondWith((async () => (await caches.match(key, { cacheName: CACHE, ignoreVary: true })) ?? fetch(request))());
});
