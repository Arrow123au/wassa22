// The address bar, the skip link, moving between pages and the search box.
import test from 'node:test';
import assert from 'node:assert/strict';
import { open } from './helpers.mjs';
import { TOOL_IDS } from '../assets/js/config.js';
import { readAddress, readHash, pageUrl, alternates } from '../assets/js/address.js';

const h1 = (site) => site.page.locator('#app h1').first().innerText();

test('the published site\'s addresses: what each names, and how they are written', () => {
  const B = 'https://example.test/wassa22/';
  const cases = [
    ['', '', ''],
    ['index.html', '', ''],
    ['?lang=ja#/timer', '', ''], // the query and hash are the app's business, not the path's
    ['ja/', 'ja', ''],
    ['ja', 'ja', ''],
    ['ja/index.html', 'ja', ''],
    ['ja/timer/', 'ja', 'timer'],
    ['ja/timer', 'ja', 'timer'],
    ['ja/timer/index.html', 'ja', 'timer'],
    ['ja/%74imer/', 'ja', 'timer'],
    ['zh/qr-code/?x=1', 'zh', 'qr-code'],
    ['ja/nope/', 'ja', null],
    ['ja/timer/extra/', 'ja', null],
    ['ja//', 'ja', null],
    ['ja/TIMER/', 'ja', null],
    ['ja/constructor/', 'ja', null],
    ['ja/%E0%A4%A/', 'ja', null],
    ['xx/', '', null],
    ['JA/', '', null],
    ['__proto__/', '', null],
    ['%E0%A4%A/', '', null],
    ['sitemap.xml', '', null],
    ['assets/js/app.js', '', null],
  ];
  for (const [rest, lang, id] of cases) assert.deepEqual(readAddress(B + rest, B), { lang, id }, rest);
  assert.deepEqual(readAddress('https://example.test/ja/timer/', B), { lang: '', id: null }, 'outside the folder');
  assert.deepEqual(readAddress('https://other.test/wassa22/ja/', B), { lang: '', id: null }, 'another site');
  assert.equal(readHash('#/Timer/x?y'), 'timer');
  assert.equal(readHash('#/'), '');
  assert.equal(readHash('#/%E0%A4%A'), null);
  assert.equal(readHash('#app'), undefined);
  assert.equal(readHash(''), undefined);
  assert.equal(pageUrl('ko', 'timer', B), `${B}ko/timer/`);
  assert.equal(pageUrl('ko', '', B), `${B}ko/`);
  assert.deepEqual(alternates('', B)[0], ['x-default', B]);
  assert.deepEqual(alternates('timer', B)[0], ['x-default', `${B}en/timer/`]);
  assert.equal(alternates('timer', B).length, 11);
});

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
  // What each console error says, read from the values logged: for an Error
  // handed to console.error(), Playwright's Firefox gives as the message text
  // only its class ("Error"), where Chromium and WebKit give "Error: <message>".
  const said = [];
  site.page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const parts = msg.args().map((arg) => arg.evaluate((v) => (v instanceof Error ? `${v.name}: ${v.message}` : String(v))).catch(() => ''));
    said.push(Promise.all(parts).then((values) => [msg.text(), ...values].join(' ')));
  });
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
    said.length = 0;
    await site.page.goto(`${site.url}#/timer`);
    await site.page.waitForSelector('#tool-timer > *');
    // Closing the timer reports its broken cleanup, and the next page opens all the same.
    const reported = site.page.waitForEvent('console', { predicate: (msg) => msg.type() === 'error', timeout: 5000 });
    await site.page.evaluate(() => {
      location.hash = '#/text-counter';
    });
    await site.page.waitForSelector('#tool-text-counter textarea');
    await reported;
    // (Firefox's text is just "Error"; below, the logged value is read in every engine.)
    if (process.env.BENRI_BROWSER !== 'firefox') assert.ok(site.errors.every((e) => /broken cleanup/.test(e)), site.errors.join('\n'));
    // The one thing reported is the broken cleanup.
    const logged = await Promise.all(said);
    assert.equal(logged.length, site.errors.filter((e) => e.startsWith('console: ')).length, site.errors.join('\n'));
    assert.ok(logged.every((e) => /broken cleanup/.test(e)), logged.join('\n'));
    assert.ok(site.errors.filter((e) => !e.startsWith('console: ')).every((e) => /broken cleanup/.test(e)), site.errors.join('\n'));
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
