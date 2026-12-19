import { test } from 'node:test';
import assert from 'node:assert/strict';
import { open, LANG_CODES } from './helpers.mjs';

test('home lists every tool and search narrows the list', async () => {
  const site = await open();
  try {
    await site.goto();
    assert.equal(await site.page.locator('#tool-tray a').count(), 10);
    await site.page.fill('#tool-search', 'text-counter');
    assert.equal(await site.page.locator('#tool-tray a').count(), 1);
    // Several tools mention passwords (generator, Wi-Fi QR codes); the generator must be among them.
    await site.page.fill('#tool-search', 'password');
    assert.ok((await site.page.locator('#tool-tray a[href="#/password-generator"]').count()) === 1);
    await site.page.fill('#tool-search', 'zzzzzz');
    assert.equal(await site.page.locator('#tool-tray a').count(), 0);
    assert.match(await site.page.locator('.tray-empty').innerText(), /zzzzzz/);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('every language sets lang/dir and translates the shell', async () => {
  const site = await open();
  try {
    const seen = new Set();
    for (const lang of LANG_CODES) {
      await site.goto('', { lang });
      const { htmlLang, dir, title } = await site.page.evaluate(() => ({
        htmlLang: document.documentElement.lang,
        dir: document.documentElement.dir,
        title: document.querySelector('h1').textContent,
      }));
      assert.equal(htmlLang, lang === 'zh' ? 'zh-Hans' : lang);
      assert.equal(dir, lang === 'ar' ? 'rtl' : 'ltr');
      assert.ok(title.trim().length > 0);
      seen.add(title);
      // No horizontal scrolling at phone width in any language.
      await site.page.setViewportSize({ width: 360, height: 740 });
      const overflow = await site.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, `${lang}: page scrolls sideways by ${overflow}px`);
      await site.page.setViewportSize({ width: 1280, height: 800 });
    }
    assert.equal(seen.size, LANG_CODES.length, 'each language should have its own tagline');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('language switcher changes language and remembers it', async () => {
  const site = await open();
  try {
    await site.page.goto(site.url);
    await site.page.waitForSelector('#tool-tray a');
    await site.page.selectOption('#lang-select', 'ja');
    await site.page.waitForFunction(() => document.documentElement.lang === 'ja');
    assert.match(await site.page.locator('#tool-tray').innerText(), /文字数カウント/);
    await site.page.reload();
    await site.page.waitForSelector('#tool-tray a');
    assert.equal(await site.page.evaluate(() => document.documentElement.lang), 'ja');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('opening a tool, going back, and an unknown address', async () => {
  const site = await open();
  try {
    await site.goto();
    await site.page.click('#tool-tray a[href="#/text-counter"]');
    await site.page.waitForSelector('#tool-text-counter textarea');
    assert.match(await site.page.title(), /Text counter/);
    await site.page.click('.back-link');
    await site.page.waitForSelector('#tool-tray a');
    await site.page.goto(`${site.url}#/no-such-tool`);
    await site.page.waitForSelector('.back-link');
    assert.match(await site.page.locator('h1').innerText(), /does not exist/);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('theme toggle cycles and persists', async () => {
  const site = await open();
  try {
    await site.goto();
    await site.page.click('#theme-toggle');
    assert.equal(await site.page.evaluate(() => document.documentElement.dataset.theme), 'light');
    await site.page.click('#theme-toggle');
    assert.equal(await site.page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    await site.page.reload();
    await site.page.waitForSelector('#tool-tray a');
    assert.equal(await site.page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});
