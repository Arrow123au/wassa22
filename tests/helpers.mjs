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

import { createRequire } from 'node:module';
import { startServer } from './serve.mjs';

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

export async function open({ lang = 'en', viewport = { width: 1280, height: 800 }, colorScheme = 'light', contextOptions = {} } = {}) {
  const { chromium } = loadPlaywright();
  const server = await startServer();
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport, colorScheme, locale: 'en-US', ...contextOptions });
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
      if (!stopped) await server.close();
    },
  };
}
