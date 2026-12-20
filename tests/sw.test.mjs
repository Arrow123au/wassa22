// The service worker's precache list must name every file the site loads, so
// that each tool opens offline even if it was never opened online.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Runs sw.js with stand-in browser globals and returns what `install` saves. */
async function precachedUrls() {
  const handlers = {};
  const saved = [];
  const context = vm.createContext({
    URL,
    Response,
    Request: class {
      constructor(url) {
        this.url = url;
      }
    },
    self: {
      addEventListener: (type, fn) => {
        handlers[type] = fn;
      },
      skipWaiting: async () => {},
      location: { origin: 'https://example.test' },
    },
    caches: {
      open: async () => ({
        put: async (url) => {
          saved.push(url);
        },
      }),
    },
    fetch: async () => ({ ok: true }),
  });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), context);
  let done;
  handlers.install({
    waitUntil: (p) => {
      done = p;
    },
  });
  await done;
  return saved;
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

test('every precached file exists', async () => {
  const urls = await precachedUrls();
  assert.ok(urls.length > 20, `only ${urls.length} files are precached`);
  assert.equal(new Set(urls).size, urls.length, 'a file is listed twice');
  for (const url of urls) {
    if (url === './') continue;
    assert.ok(fs.existsSync(path.join(ROOT, url)), `sw.js precaches ${url}, which does not exist`);
  }
});

test('every script and stylesheet the site ships is precached', async () => {
  const urls = new Set(await precachedUrls());
  const shipped = ['assets/js', 'assets/css', 'locales', 'tools']
    .flatMap((dir) => walk(path.join(ROOT, dir)))
    .map((file) => path.relative(ROOT, file).split(path.sep).join('/'))
    .filter((file) => /\.(js|css)$/.test(file));
  const missing = shipped.filter((file) => !urls.has(file));
  assert.deepEqual(missing, [], 'add these to the CORE list in sw.js');
});

test('the tool list in sw.js matches the site config', async () => {
  const { TOOL_IDS } = await import('../assets/js/config.js');
  const urls = await precachedUrls();
  const ids = urls.filter((u) => /^tools\/[^/]+\/tool\.js$/.test(u)).map((u) => u.split('/')[1]);
  assert.deepEqual([...ids].sort(), [...TOOL_IDS].sort());
});
