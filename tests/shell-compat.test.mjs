// Browsers from 2020–21, and browsers that cannot run the site at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { open } from './helpers.mjs';

test('the shell works without Element.replaceChildren (Chrome before 86, Safari before 14)', async () => {
  const site = await open();
  try {
    await site.context.addInitScript(() => {
      delete Element.prototype.replaceChildren;
      delete DocumentFragment.prototype.replaceChildren;
      delete Document.prototype.replaceChildren;
    });
    await site.goto();
    assert.equal(await site.page.locator('#tool-tray a').count(), 10);
    await site.page.fill('#tool-search', 'timer');
    await site.page.waitForFunction(() => document.querySelectorAll('#tool-tray a').length < 10);
    await site.page.evaluate(() => (location.hash = '#/text-counter'));
    await site.page.waitForSelector('#tool-text-counter textarea');
    await site.page.evaluate(() => (location.hash = '#/nope'));
    await site.page.waitForFunction(() => /does not exist/.test(document.querySelector('#app h1').textContent));
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('a browser that cannot read the site’s JavaScript is told so in its language', async () => {
  const site = await open();
  try {
    // As a browser without optional chaining (before 2020) sees app.js.
    await site.page.route('**/assets/js/app.js', (route) => route.fulfill({ contentType: 'text/javascript', body: 'const x = {}; x?.y;\nexport default ;' }));
    await site.page.goto(`${site.url}?lang=ko`);
    const alert = site.page.locator('#app [role="alert"]');
    await alert.waitFor();
    assert.match(await alert.innerText(), /브라우저/);
    assert.equal(await site.page.locator('.site-header').count(), 0);
  } finally {
    await site.close();
  }
});

test('with JavaScript turned off the page explains why, in every language', async () => {
  const site = await open({ contextOptions: { javaScriptEnabled: false } });
  try {
    await site.page.goto(site.url);
    const title = await site.page.locator('#app noscript ~ *, #app h1').first().innerText();
    assert.match(title, /JavaScript/);
    const langs = await site.page.$$eval('#app li[lang]', (items) => items.map((li) => li.lang));
    assert.deepEqual(langs.sort(), ['ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'zh-Hans']);
    assert.equal(await site.page.getAttribute('#app li[lang="ar"]', 'dir'), 'rtl');
    // Nothing is hidden: the noscript text sits in an ordinary, visible section.
    assert.ok(await site.page.locator('#app .home-intro').isVisible());
  } finally {
    await site.close();
  }
});
