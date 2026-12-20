// Nothing leaves the device: no request to another site, no script the page's
// Content-Security-Policy has to block, and nothing typed becomes markup.
import test from 'node:test';
import assert from 'node:assert/strict';
import { open } from './helpers.mjs';
import { TOOL_IDS } from '../assets/js/config.js';

async function watch(site) {
  const requests = [];
  site.page.on('request', (req) => requests.push(req.url()));
  await site.context.addInitScript(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  return requests;
}

test('every page loads only from the site itself, with no CSP violation', async () => {
  const site = await open();
  try {
    const requests = await watch(site);
    const origin = new URL(site.url).origin;
    const violations = [];
    for (const lang of ['en', 'ar']) {
      for (const id of ['', ...TOOL_IDS]) {
        await site.goto(id, { lang });
        await site.page.waitForTimeout(150);
        const csp = await site.page.evaluate(() => window.__csp.splice(0));
        for (const v of csp) violations.push(`${lang} ${id || 'home'}: ${v}`);
      }
    }
    const elsewhere = requests.filter((url) => !url.startsWith(`${origin}/`) && !/^(data|blob):/.test(url));
    assert.deepEqual(elsewhere, []);
    assert.deepEqual(violations, []);
    assert.deepEqual(site.errors, []);

    const policy = await site.page.evaluate(() => ({
      csp: document.querySelector('meta[http-equiv="Content-Security-Policy"]').content,
      referrer: document.querySelector('meta[name="referrer"]').content,
    }));
    assert.equal(policy.referrer, 'no-referrer');
    for (const rule of ["default-src 'self'", "script-src 'self'", "style-src 'self'", "connect-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'none'"]) {
      assert.ok(policy.csp.includes(rule), rule);
    }
    assert.ok(!/unsafe-inline|unsafe-eval|\*/.test(policy.csp), 'no loosened rule');
  } finally {
    await site.close();
  }
});

test('markup in the address or the search box stays text', async () => {
  const site = await open();
  try {
    const requests = await watch(site);
    const evil = '<img src=x onerror=alert(1)>';
    await site.page.goto(`${site.url}?lang=${encodeURIComponent(evil)}#/${encodeURIComponent(evil)}`);
    await site.page.waitForSelector('#app h1');
    assert.match(await site.page.locator('#app h1').innerText(), /does not exist/);
    await site.page.goto(`${site.url}#/`);
    await site.page.waitForSelector('#tool-tray a');
    await site.page.fill('#tool-search', evil);
    await site.page.waitForSelector('.tray-empty');
    assert.match(await site.page.locator('.tray-empty').innerText(), /<img src=x onerror=alert\(1\)>/);
    assert.equal(await site.page.locator('main img').count(), 0);
    assert.ok(!requests.some((url) => /\/x$/.test(url)), 'no image was fetched');
    assert.deepEqual(await site.page.evaluate(() => window.__csp), []);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});
