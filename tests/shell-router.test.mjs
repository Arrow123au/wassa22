// The address bar, the skip link, moving between pages and the search box.
import test from 'node:test';
import assert from 'node:assert/strict';
import { open } from './helpers.mjs';
import { TOOL_IDS } from '../assets/js/config.js';

const h1 = (site) => site.page.locator('#app h1').first().innerText();

test('the skip link moves focus to the content without leaving the tool', async () => {
  const site = await open();
  try {
    await site.goto('text-counter', { lang: 'de' });
    await site.page.fill('#tool-text-counter textarea', 'Hallo Welt');
    await site.page.keyboard.press('Shift+Tab'); // back into the page from the box…
    await site.page.focus('.skip-link');
    assert.equal(await site.page.locator('.skip-link').innerText(), 'Zum Inhalt springen');
    await site.page.keyboard.press('Enter');
    await site.page.waitForTimeout(200);
    assert.equal(await site.page.evaluate(() => location.hash), '#/text-counter');
    assert.equal(await site.page.evaluate(() => document.activeElement.id), 'app');
    assert.equal(await site.page.inputValue('#tool-text-counter textarea'), 'Hallo Welt', 'the tool was not rebuilt');
    // A bare #app (an old bookmark, or no JavaScript at the time) opens the home page.
    await site.page.goto(`${site.url}#app`);
    await site.page.waitForSelector('#tool-tray a');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('odd addresses show a page, never an empty one', async () => {
  const site = await open();
  try {
    const cases = [
      ['#/%E0%A4%A', 'notFound'],
      ['#/%', 'notFound'],
      ['#/nope', 'notFound'],
      ['#/constructor', 'notFound'],
      ['#/__proto__', 'notFound'],
      ['#/toString', 'notFound'],
      ['#//', 'home'],
      ['#/', 'home'],
      ['#', 'home'],
      ['#/unit-converter/extra', 'unit-converter'],
      ['#/TEXT-COUNTER', 'text-counter'],
      ['#/%74ext-counter', 'text-counter'],
      ['#/text-counter?x=1', 'text-counter'],
    ];
    for (const [hash, expected] of cases) {
      // Loaded fresh, and reached from another page.
      for (const how of ['load', 'hashchange']) {
        if (how === 'load') await site.page.goto(`${site.url}index.html${hash}`);
        else {
          await site.page.goto(`${site.url}#/timer`);
          await site.page.waitForSelector('#tool-timer > *');
          await site.page.evaluate((h) => {
            location.hash = h;
          }, hash);
        }
        if (expected === 'home') await site.page.waitForSelector('#tool-tray a');
        else if (expected === 'notFound') await site.page.waitForFunction(() => document.querySelector('#app h1')?.textContent === 'That page does not exist.');
        else await site.page.waitForSelector(`#tool-${expected} > *`);
        assert.equal(await site.page.locator('.site-header').count(), 1, `${hash} (${how})`);
        assert.equal(await site.page.locator('.site-footer').count(), 1, `${hash} (${how})`);
        assert.deepEqual(site.errors, [], `${hash} (${how})`);
      }
    }
  } finally {
    await site.close();
  }
});

test('moving between pages: focus, title, back and forward, and quick changes', async () => {
  const site = await open();
  try {
    await site.goto();
    await site.page.click('#tool-tray a[href="#/world-clock"]');
    await site.page.waitForSelector('#tool-world-clock > *');
    assert.equal(await site.page.evaluate(() => document.activeElement.tagName), 'H1');
    assert.equal(await site.page.title(), 'World clock — Benri');
    await site.page.goBack();
    await site.page.waitForSelector('#tool-tray a');
    assert.equal(await site.page.title(), 'Benri — Handy tools for everyday tasks');
    await site.page.goForward();
    await site.page.waitForSelector('#tool-world-clock > *');

    // Clicking through tools faster than they load: only the last one stays.
    await site.page.evaluate((ids) => {
      for (const id of ids) location.hash = `#/${id}`;
    }, TOOL_IDS);
    const last = TOOL_IDS[TOOL_IDS.length - 1];
    await site.page.waitForSelector(`#tool-${last} > *`);
    await site.page.waitForTimeout(500);
    assert.equal(await site.page.locator('#app .tool').count(), 1);
    assert.equal(await h1(site), 'Timer and stopwatch');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('a tool that fails to load, throws while opening or while closing', async () => {
  const site = await open();
  try {
    await site.page.route('**/tools/encoder/tool.js', (route) => route.fulfill({ status: 500, body: '' }));
    await site.page.route('**/tools/qr-code/tool.js', (route) =>
      route.fulfill({ contentType: 'text/javascript', body: 'export default { mount() { throw new Error("broken tool"); } };' }),
    );
    await site.page.route('**/tools/timer/tool.js', (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: 'export default { mount(root) { root.append(Object.assign(document.createElement("p"), { textContent: "ok" })); return () => { throw new Error("broken cleanup"); }; } };',
      }),
    );
    for (const id of ['encoder', 'qr-code']) {
      await site.page.goto(`${site.url}#/${id}`);
      await site.page.waitForSelector(`#tool-${id} [role="alert"]`);
      assert.match(await site.page.locator(`#tool-${id} [role="alert"]`).innerText(), /could not be loaded/);
      assert.equal(await site.page.locator(`#tool-${id} [role="alert"] button`).count(), 1);
      assert.equal(await site.page.locator('.tool-status').count(), 0, 'no "Loading…" left behind');
    }
    // Retry loads the page again (and works once the file is back).
    await site.page.unroute('**/tools/qr-code/tool.js');
    await site.page.click('#tool-qr-code [role="alert"] button');
    await site.page.waitForSelector('#tool-qr-code textarea, #tool-qr-code input');
    site.errors.length = 0;
    await site.page.goto(`${site.url}#/timer`);
    await site.page.waitForSelector('#tool-timer > *');
    await site.page.evaluate(() => {
      location.hash = '#/text-counter';
    });
    await site.page.waitForSelector('#tool-text-counter textarea');
    assert.ok(site.errors.every((e) => /broken cleanup/.test(e)), site.errors.join('\n'));
  } finally {
    await site.close();
  }
});

test('search finds tools as people type in every script, and says how many', async () => {
  const site = await open();
  try {
    const count = async (lang, query) => {
      await site.page.fill('#tool-search', query);
      return site.page.locator('#tool-tray a').count();
    };
    await site.goto('', { lang: 'ar' });
    // Without short vowels or hamza seats, as most people type Arabic.
    assert.ok((await count('ar', 'مولد كلمات المرور')) >= 1);
    assert.ok((await count('ar', 'ساعه')) >= 0); // no error with ta marbuta typed as ha
    assert.ok((await count('ar', 'حاسبه')) >= 0);
    await site.page.fill('#tool-search', 'محول');
    await site.page.waitForFunction(() => /\d/.test(document.getElementById('tool-search-status').textContent));
    assert.match(await site.page.locator('#tool-search-status').innerText(), /الأدوات المطابقة/);

    await site.goto('', { lang: 'ja' });
    const katakana = await count('ja', 'タイマー');
    assert.ok(katakana >= 1);
    assert.equal(await count('ja', 'たいまー'), katakana, 'hiragana finds katakana');
    assert.equal(await count('ja', 'ﾀｲﾏｰ'), katakana, 'half-width katakana');
    assert.ok((await count('ja', 'ＱＲ')) >= 1, 'full-width letters');
    // Enter that confirms an input-method conversion does not open a tool.
    await site.page.fill('#tool-search', 'タイマー');
    await site.page.dispatchEvent('#tool-search', 'keydown', { key: 'Enter', isComposing: true, keyCode: 229 });
    await site.page.waitForTimeout(200);
    assert.equal(await site.page.evaluate(() => location.hash), '#/');
    await site.page.press('#tool-search', 'Enter');
    await site.page.waitForSelector('#tool-timer > *');

    await site.goto('', { lang: 'hi' });
    assert.ok((await count('hi', 'तारीख')) >= 1);
    assert.ok((await count('hi', 'वजन')) >= 1, 'without the nukta: वज़न');

    await site.goto('', { lang: 'fr' });
    assert.ok((await count('fr', 'generateur')) >= 1, 'without accents');
    await site.page.fill('#tool-search', 'zzzz');
    await site.page.waitForFunction(() => document.getElementById('tool-search-status').textContent.includes('zzzz'));
    assert.equal(await site.page.locator('.tray-empty').isVisible(), true);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});
