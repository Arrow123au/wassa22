// Offline support. Pages and scripts are answered from the cache at once and
// refreshed in the background, so the site opens instantly and still picks up
// new versions on the next visit.

const CACHE = 'benri-v1';

const TOOL_IDS = [
  'unit-converter',
  'world-clock',
  'qr-code',
  'password-generator',
  'text-counter',
  'date-calculator',
  'percentage-calculator',
  'color-converter',
  'encoder',
  'timer',
];

const CORE = [
  './',
  'index.html',
  'manifest.webmanifest',
  'assets/css/base.css',
  'assets/js/boot.js',
  'assets/js/app.js',
  'assets/js/config.js',
  'assets/js/i18n.js',
  'assets/js/registry.js',
  'assets/js/ui.js',
  'locales/core.js',
  'assets/icons/icon.svg',
  'assets/icons/icon-192.png', // shown on the timer's notification
  ...TOOL_IDS.flatMap((id) => [`tools/${id}/tool.js`, `tools/${id}/strings.js`]),
  // Everything else a tool loads, so each one works on a first offline open.
  // tests/sw.test.mjs fails if a file under tools/ is missing from this list.
  'tools/color-converter/tool.css',
  'tools/password-generator/wordlist.js',
  'tools/qr-code/tool.css',
  'tools/qr-code/vendor/qrcodegen.js',
  'tools/timer/tool.css',
  'tools/world-clock/tool.css',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // One missing file must not stop the rest from being saved.
      await Promise.allSettled(
        CORE.map(async (url) => {
          const res = await fetch(new Request(url, { cache: 'reload' }));
          if (res.ok) await cache.put(url, res);
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith('benri-') && n !== CACHE).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      // ?lang=xx and friends all resolve to the same document.
      const key = req.mode === 'navigate' ? './' : req;
      const cached = await cache.match(key, { ignoreSearch: req.mode === 'navigate' });

      const refresh = fetch(req)
        .then((res) => {
          if (res.ok && res.type === 'basic') cache.put(key, res.clone());
          return res;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(refresh);
        return cached;
      }
      const fresh = await refresh;
      if (fresh) return fresh;
      if (req.mode === 'navigate') {
        const shell = await cache.match('./');
        if (shell) return shell;
      }
      return new Response('', { status: 504, statusText: 'Offline' });
    })(),
  );
});
