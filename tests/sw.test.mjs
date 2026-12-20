// The service worker's precache list must name every file the site loads, so
// that each tool opens offline even if it was never opened online.
//
// With SITE_DIR set (the deploy workflow sets it to _site), the same checks
// run against the folder that is about to be published instead of the
// repository, and its sw.js must carry a version.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = process.env.SITE_DIR ? path.resolve(process.env.SITE_DIR) : REPO;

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
      location: new URL('https://example.test/wassa22/sw.js'),
      registration: {},
    },
    caches: {
      has: async () => false,
      delete: async () => true,
      open: async () => ({
        put: async (url) => {
          saved.push(url);
        },
      }),
    },
    // What a same-origin answer looks like to a service worker.
    fetch: async (req) => ({ ok: true, type: 'basic', status: 200, statusText: 'OK', url: req.url, headers: new Headers(), blob: async () => new Blob(['x']) }),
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

test('a published copy carries a version, so returning visitors get it', { skip: !process.env.SITE_DIR }, () => {
  const source = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const version = /^const VERSION = '([^']*)';$/m.exec(source)?.[1];
  assert.ok(version && version !== 'dev', `sw.js in ${ROOT} has no version: the stamping step did not run`);
});

test('a published copy holds only what the site uses', { skip: !process.env.SITE_DIR }, async () => {
  const used = new Set(await precachedUrls());
  const extra = walk(ROOT)
    .map((file) => path.relative(ROOT, file).split(path.sep).join('/'))
    .filter((file) => !used.has(file) && file !== 'sw.js' && file !== 'robots.txt' && !file.startsWith('assets/icons/') && !/(^|\/)LICENSE$/.test(file));
  assert.deepEqual(extra, [], 'these would be published but the site does not use them');
});

test('the tool list in sw.js matches the site config', async () => {
  const { TOOL_IDS } = await import('../assets/js/config.js');
  const urls = await precachedUrls();
  const ids = urls.filter((u) => /^tools\/[^/]+\/tool\.js$/.test(u)).map((u) => u.split('/')[1]);
  assert.deepEqual([...ids].sort(), [...TOOL_IDS].sort());
});
