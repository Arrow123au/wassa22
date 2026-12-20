// Shared test setup: a local server plus a Chromium page.
//
//   import { open } from './helpers.mjs';
//   const site = await open({ lang: 'ja' });
//   await site.goto('text-counter');        // opens #/text-counter
//   await site.page.fill('textarea', 'abc');
//   await site.close();
//
// `site.errors` collects console errors, page errors and CSP violations; most
// tests should end with `assert.deepEqual(site.errors, [])`.
//
// The published site (real addresses such as /ja/timer/) is tested on a build:
//   const built = await serveBuilt();          // builds and serves it
//   const site = await open({ server: built });
//   await site.page.goto(`${built.url}ja/timer/`);

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { startServer } from './serve.mjs';
import { build } from '../scripts/build-site.mjs';

const require = createRequire(import.meta.url);

function loadPlaywright() {
  try {
    return require('playwright');
  } catch {
    // Globally installed Playwright (NODE_PATH is not honoured by ESM import).
    const extra = (process.env.NODE_PATH || '').split(':').filter(Boolean);
    return createRequire(import.meta.url)(require.resolve('playwright', { paths: [...extra, '/opt/node-tools/node_modules'] }));
  }
}

export const LANG_CODES = ['en', 'ja', 'zh', 'es', 'fr', 'de', 'pt', 'ko', 'ar', 'hi'];

/**
 * Builds the published site into a new temporary folder (removed by close())
 * and serves it at the address it was built for, as GitHub Pages would.
 */
export async function serveBuilt() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'benri-built-'));
  const root = path.join(dir, 'site');
  const server = await startServer(0, { root });
  const { version } = await build({ baseUrl: server.url, out: root });
  let closed = false;
  return {
    url: server.url,
    root,
    version,
    async close() {
      if (!closed) await server.close();
      closed = true;
      fs.rmSync(dir, { recursive: true, force: true });
    },
    async stop() {
      if (!closed) await server.close();
      closed = true;
    },
  };
}

// Clipboard permissions differ by engine: Chromium knows both, WebKit only
// clipboard-read (writing needs none), Firefox neither; there these
// preferences let a test page read the clipboard without a paste prompt.
const FIREFOX_CLIPBOARD = { 'dom.events.testing.asyncClipboard': true, 'dom.events.asyncClipboard.readText': true, 'dom.events.asyncClipboard.clipboardItem': true };
const UNKNOWN_PERMISSIONS = { firefox: ['clipboard-read', 'clipboard-write'], webkit: ['clipboard-write'] };
const knownPermissions = (engine, list) => list.filter((name) => !(UNKNOWN_PERMISSIONS[engine] || []).includes(name));

/** `server`: a server from serveBuilt() to use instead of serving the repository; close() leaves it running. */
export async function open({ lang = 'en', viewport = { width: 1280, height: 800 }, colorScheme = 'light', contextOptions = {}, server: given = null } = {}) {
  // BENRI_BROWSER=firefox (or webkit) runs the same tests in another engine;
  // Playwright must have that browser installed (PLAYWRIGHT_BROWSERS_PATH).
  const engine = process.env.BENRI_BROWSER || 'chromium';
  const chromium = loadPlaywright()[engine];
  const server = given ? { url: given.url, close: () => given.stop() } : await startServer();
  const browser = await chromium.launch(engine === 'firefox' ? { firefoxUserPrefs: FIREFOX_CLIPBOARD } : {});
  const options = { viewport, colorScheme, locale: 'en-US', ...contextOptions };
  if (options.permissions) options.permissions = knownPermissions(engine, options.permissions);
  const context = await browser.newContext(options);
  const grant = context.grantPermissions.bind(context);
  context.grantPermissions = (list, opts) => grant(knownPermissions(engine, list), opts);
  const page = await context.newPage();
  const errors = [];
  let stopped = false;
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

  async function goto(toolId = '', { lang: l = lang } = {}) {
    await page.goto(`${server.url}?lang=${l}#/${toolId}`);
    await page.waitForSelector(toolId ? `#tool-${toolId} > *` : '#tool-tray a');
  }

  return {
    page,
    context,
    browser,
    errors,
    url: server.url,
    goto,
    /** Stops the local server while the browser stays open (to test offline use). */
    async stopServer() {
      if (!stopped) await server.close();
      stopped = true;
    },
    async close() {
      await browser.close();
      if (!stopped && !given) await server.close();
    },
  };
}
