// Offline support.
//
// Every file the site needs is saved at install, all of them or none, in a
// cache named after one version of the site. Pages and scripts are then
// answered from that one cache, so a page never mixes files from two versions
// (a new app.js with an old tool.js could not even load).
//
// A new version arrives as a changed sw.js: the deploy workflow replaces 'dev'
// below with a hash of the site's files. The browser installs it in the
// background; it takes over once no tab still runs the old version, or when
// this tab moves to another page and is the only one (see app.js), and the
// tab then reloads. A deploy with a missing or broken file never installs, so
// visitors keep the last complete version instead of a half-new one.
//
// Unstamped ('dev', a host that serves the repository as it is) the network
// is asked first and the cache is only the offline copy, so such a host
// still delivers every change.
//
// The published site also gives every page in every language an address of
// its own (B/ja/, B/ja/timer/; see scripts/build-site.mjs). Those pages are
// for search engines and link previews and are not saved: offline, each of
// them opens from the one saved index.html, whose <base href> makes its
// relative addresses work at any depth, and the app reads the address.

const VERSION = 'dev';
const CACHE = `benri-${VERSION}`;
const STAMPED = VERSION !== 'dev';

const LANG_CODES = ['en', 'ja', 'zh', 'es', 'fr', 'de', 'pt', 'ko', 'ar', 'hi'];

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
  'assets/js/address.js',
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

// The page itself, whatever its query (?lang=ja): the site's folder.
const HOME = new URL('./', self.location).href;
const SAVED = new Set(CORE.map((path) => new URL(path, self.location).href));

/**
 * B/<lang>/ or B/<lang>/<tool>/ (also without the last slash, or with
 * index.html): a page of the published site. Any other address in the
 * folder (B/xx/, B/ja/nope/) is left to the network, which answers 404.html.
 */
function isPage(url) {
  const folder = new URL(HOME).pathname;
  if (!url.pathname.startsWith(folder)) return false;
  const parts = url.pathname.slice(folder.length).replace(/(^|\/)index\.html$/, '$1').replace(/\/$/, '').split('/');
  return LANG_CODES.includes(parts[0]) && (parts.length === 1 || (parts.length === 2 && TOOL_IDS.includes(parts[1])));
}

/**
 * A response read to the end, safe to keep and to answer a navigation with
 * (a redirected one cannot). Reading it frees the connection: a browser
 * opens only a few per server, and unread answers would hold them all.
 */
async function storable(res) {
  if (!res.ok || res.type !== 'basic') throw new Error(`${res.url}: ${res.status}`);
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const existed = await caches.has(CACHE);
      // Everything is fetched before anything is written: one missing file
      // (a 404, a 500, no network) fails the whole install, and the version
      // already in use stays in charge. The browser tries again later.
      const files = await Promise.all(CORE.map(async (path) => [path, await storable(await fetch(new Request(path, { cache: 'reload' })))]));
      const cache = await caches.open(CACHE);
      try {
        await Promise.all(files.map(([path, res]) => cache.put(path, res)));
      } catch (err) {
        if (!existed) await caches.delete(CACHE); // never leave half a version behind
        throw err;
      }
      // Unstamped, every page asks the network first, so nothing can mix.
      if (!STAMPED) await self.skipWaiting();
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

// A tab moving to another page asks a waiting new version to take over. It
// does only when that tab is the site's only one: another tab would be left
// running old code that then loads new files.
self.addEventListener('message', (event) => {
  if (event.data !== 'activate-if-alone') return;
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const alone = tabs.length <= 1;
      if (event.ports && event.ports[0]) event.ports[0].postMessage(alone);
      if (alone) await self.skipWaiting();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  let key = null;
  if (req.mode === 'navigate' && (url.href.split(/[?#]/)[0] === HOME || url.pathname === new URL('index.html', HOME).pathname)) key = HOME;
  // Only once published: served as it is, the repository has no such pages,
  // and its index.html (no <base href>) would not work at their depth.
  else if (req.mode === 'navigate' && STAMPED && isPage(url)) key = HOME;
  else if (!url.search && SAVED.has(url.href.split('#')[0])) key = url.href.split('#')[0];
  // Anything else (another query string, a file the site does not use) goes
  // to the network untouched and is never stored, so the cache cannot grow.
  if (!key) return;
  event.respondWith(STAMPED ? cacheFirst(req, key) : networkFirst(req, key));
});

const offline = () => new Response('', { status: 504, statusText: 'Offline' });

async function cacheFirst(req, key) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(key);
  if (cached) return cached;
  // The browser cleared the cache to free space: the network still has it.
  return fetch(req).catch(offline);
}

async function networkFirst(req, key) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.ok && res.type === 'basic' && !res.redirected) {
      await cache.put(key, res.clone()).catch(() => {});
      return res;
    }
    // An error page (404, 500) is never stored, and the saved copy is better.
    return (await cache.match(key)) || res;
  } catch {
    return (await cache.match(key)) || offline();
  }
}
