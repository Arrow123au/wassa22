// After one visit the whole site must work with no network at all: the service
// worker saves every tool, so a tool that was never opened still opens offline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { open } from './helpers.mjs';
import { TOOL_IDS } from '../assets/js/config.js';

test('after one online visit, every tool opens with the server gone', async () => {
  const site = await open({ lang: 'en' });
  try {
    await site.goto('');
    // The site only registers the worker on https; the test server is plain
    // http on 127.0.0.1 (still a secure context), so register it here.
    await site.page.evaluate(async () => {
      await navigator.serviceWorker.register('./sw.js');
      await navigator.serviceWorker.ready;
    });
    await site.page.reload();
    await site.page.waitForSelector('#tool-tray a');
    await site.page.waitForFunction(() => navigator.serviceWorker.controller !== null);

    await site.stopServer();
    site.errors.length = 0;

    // A fresh load of the page itself, with a language in the address.
    await site.page.goto(`${site.url}?lang=ja#/`);
    await site.page.waitForSelector('#tool-tray a');
    assert.equal(await site.page.locator('#tool-tray a').count(), TOOL_IDS.length);
    assert.equal(await site.page.evaluate(() => document.documentElement.lang), 'ja');

    for (const id of TOOL_IDS) {
      await site.page.goto(`${site.url}?lang=ja#/${id}`);
      await site.page.waitForSelector(`#tool-${id} > *`);
      assert.equal(await site.page.locator('.error:visible').count(), 0, `${id} shows an error offline`);
      // A tool's own stylesheet, if it has one, must have arrived too.
      const sheets = await site.page.evaluate(async () => {
        const links = [...document.querySelectorAll('link[rel="stylesheet"]')];
        await Promise.all(
          links.map((l) => l.sheet || new Promise((done) => ['load', 'error'].forEach((e) => l.addEventListener(e, done, { once: true })))),
        );
        return links.map((l) => ({ href: l.getAttribute('href'), rules: l.sheet ? l.sheet.cssRules.length : 0 }));
      });
      for (const sheet of sheets) assert.ok(sheet.rules > 0, `${id}: ${sheet.href} did not load offline`);
    }

    // Files a tool fetches later (word list, QR library) are saved as well.
    const lateFiles = ['tools/password-generator/wordlist.js', 'tools/qr-code/vendor/qrcodegen.js', 'manifest.webmanifest'];
    const statuses = await site.page.evaluate(
      (files) => Promise.all(files.map((f) => fetch(f).then((r) => r.status, () => 0))),
      lateFiles,
    );
    assert.deepEqual(statuses, lateFiles.map(() => 200));

    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});
