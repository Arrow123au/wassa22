// The published site, built and served as GitHub Pages serves it: every page
// has a real address (B/ja/timer/), opens directly in its language, and the
// app moves between them without reloading; old #/ addresses still work, and
// so does everything offline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { open, serveBuilt, LANG_CODES } from './helpers.mjs';
import { TOOL_IDS, SITE_NAME } from '../assets/js/config.js';
import core from '../locales/core.js';

const strings = Object.fromEntries(await Promise.all(TOOL_IDS.map(async (id) => [id, (await import(`../tools/${id}/strings.js`)).default])));
const name = (id, lang) => strings[id][lang].name;

let built;
test.before(async () => {
  built = await serveBuilt();
});
test.after(async () => {
  await built?.close();
});

const B = () => built.url;
const h1 = (page) => page.locator('#app h1').first().innerText();
/** Waits until the page shows a tool, or home (''), in a language. */
async function showing(page, id, lang) {
  if (id) await page.waitForSelector(`#tool-${id} > *`);
  else await page.waitForSelector('#tool-tray a');
  await page.waitForFunction((tag) => document.documentElement.lang === tag, lang === 'zh' ? 'zh-Hans' : lang);
}
/** Set on the window: still there after a move means there was no reload. */
const mark = (page) => page.evaluate(() => (window.__sameDocument = true));
const sameDocument = (page) => page.evaluate(() => window.__sameDocument === true);

async function watchPolicy(site) {
  await site.context.addInitScript(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  const requests = [];
  site.page.on('request', (req) => requests.push(req.url()));
  return requests;
}

/** A 404 status shows up as a console error; on the "not found" pages that is the point. */
const besides404 = (errors) => errors.filter((e) => !/status of 404/.test(e));

test('a page opened directly is that tool in that language, with its own address in the head', async () => {
  const site = await open({ server: built });
  const { page } = site;
  try {
    const requests = await watchPolicy(site);
    await page.goto(`${B()}ja/unit-converter/`);
    await showing(page, 'unit-converter', 'ja');
    const seen = await page.evaluate(() => ({
      href: location.href,
      dir: document.documentElement.dir,
      title: document.title,
      description: document.querySelector('meta[name="description"]').content,
      canonical: [...document.querySelectorAll('link[rel="canonical"]')].map((l) => l.href),
      alternates: [...document.querySelectorAll('link[rel="alternate"][hreflang]')].map((l) => `${l.hreflang} ${l.href}`),
      brand: document.querySelector('.brand').href,
      back: document.querySelector('.back-link').href,
      skip: document.querySelector('.skip-link').textContent,
      select: document.getElementById('lang-select').value,
      csp: window.__csp,
    }));
    assert.equal(seen.href, `${B()}ja/unit-converter/`);
    assert.equal(seen.dir, 'ltr');
    assert.equal(seen.title, `${name('unit-converter', 'ja')} — ${SITE_NAME}`);
    assert.equal(await h1(page), name('unit-converter', 'ja'));
    assert.equal(seen.description, strings['unit-converter'].ja.description);
    assert.deepEqual(seen.canonical, [`${B()}ja/unit-converter/`]);
    assert.equal(seen.alternates.length, 11);
    assert.ok(seen.alternates.includes(`x-default ${B()}en/unit-converter/`));
    assert.ok(seen.alternates.includes(`zh-Hans ${B()}zh/unit-converter/`));
    assert.equal(seen.brand, `${B()}ja/`);
    assert.equal(seen.back, `${B()}ja/`);
    assert.equal(seen.skip, core.ja.skipToContent);
    assert.equal(seen.select, 'ja');
    assert.deepEqual(seen.csp, []);
    // The path's language wins over the browser's (en-US) and a saved choice.
    await page.evaluate(() => localStorage.setItem('benri:lang', 'de'));
    await page.goto(`${B()}ar/timer/?lang=fr`);
    await showing(page, 'timer', 'ar');
    assert.equal(await page.evaluate(() => document.documentElement.dir), 'rtl');
    assert.equal(await page.evaluate(() => location.href), `${B()}ar/timer/`, '?lang= is dropped');
    assert.equal(await h1(page), name('timer', 'ar'));

    // Every tool works at this depth: its scripts, its stylesheet, its files.
    for (const id of TOOL_IDS) {
      await page.goto(`${B()}de/${id}/`);
      await showing(page, id, 'de');
      assert.equal(await page.locator(`#tool-${id} [role="alert"] .error`).count(), 0, `${id} could not be loaded`);
      const sheets = await page.evaluate(async () => {
        const links = [...document.querySelectorAll('link[rel="stylesheet"]')];
        await Promise.all(links.map((l) => l.sheet || new Promise((done) => ['load', 'error'].forEach((e) => l.addEventListener(e, done, { once: true })))));
        return links.map((l) => ({ href: l.href, rules: l.sheet ? l.sheet.cssRules.length : 0 }));
      });
      for (const sheet of sheets) assert.ok(sheet.rules > 0, `${id}: ${sheet.href} did not load`);
      assert.deepEqual(await page.evaluate(() => window.__csp), [], id);
    }
    const origin = new URL(B()).origin;
    assert.deepEqual(requests.filter((u) => !u.startsWith(`${origin}/`) && !/^(data|blob):/.test(u)), []);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('links are real addresses; a click changes the address without a reload; back and forward', async () => {
  const site = await open({ server: built });
  const { page } = site;
  try {
    await page.goto(`${B()}ja/`);
    await showing(page, '', 'ja');
    assert.equal(await page.title(), `${SITE_NAME} — ${core.ja.tagline}`);
    const hrefs = await page.$$eval('#tool-tray a', (links) => links.map((a) => a.getAttribute('href')));
    assert.deepEqual(hrefs, TOOL_IDS.map((id) => `${B()}ja/${id}/`));
    await mark(page);
    const length = await page.evaluate(() => history.length);

    await page.click(`#tool-tray a[href="${B()}ja/world-clock/"]`);
    await showing(page, 'world-clock', 'ja');
    assert.equal(await page.evaluate(() => location.href), `${B()}ja/world-clock/`);
    assert.equal(await sameDocument(page), true, 'the page was reloaded');
    assert.equal(await page.evaluate(() => history.length), length + 1);
    assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H1');
    assert.equal(await page.title(), `${name('world-clock', 'ja')} — ${SITE_NAME}`);
    assert.deepEqual(await page.$$eval('link[rel="canonical"]', (l) => l.map((x) => x.href)), [`${B()}ja/world-clock/`]);
    assert.ok((await page.$$eval('link[rel="alternate"]', (l) => l.map((x) => x.href))).includes(`${B()}ko/world-clock/`));
    assert.equal(await page.locator('.skip-link').getAttribute('href'), `${B()}ja/world-clock/#app`);

    await page.goBack();
    await showing(page, '', 'ja');
    assert.equal(await page.evaluate(() => location.href), `${B()}ja/`);
    assert.equal(await page.title(), `${SITE_NAME} — ${core.ja.tagline}`);
    assert.deepEqual(await page.$$eval('link[rel="canonical"]', (l) => l.map((x) => x.href)), [`${B()}ja/`]);
    await page.goForward();
    await showing(page, 'world-clock', 'ja');
    await page.click('.back-link');
    await showing(page, '', 'ja');
    // Enter in the search box opens the first match, the same way.
    await page.fill('#tool-search', 'タイマー');
    await page.press('#tool-search', 'Enter');
    await showing(page, 'timer', 'ja');
    assert.equal(await page.evaluate(() => location.href), `${B()}ja/timer/`);
    await page.click('.brand');
    await showing(page, '', 'ja');
    assert.equal(await sameDocument(page), true);

    // The skip link still only moves the focus.
    await page.focus('.skip-link');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'app');
    assert.equal(await page.evaluate(() => location.href), `${B()}ja/`);
    assert.equal(await sameDocument(page), true);

    // With Ctrl (or the middle button, or "open in new tab") the browser
    // follows the real address into a new tab, and this one stays.
    const [popup] = await Promise.all([site.context.waitForEvent('page'), page.click(`#tool-tray a[href="${B()}ja/encoder/"]`, { modifiers: ['Control'] })]);
    await popup.waitForSelector('#tool-encoder > *');
    assert.equal(popup.url(), `${B()}ja/encoder/`);
    assert.equal(await popup.evaluate(() => document.documentElement.lang), 'ja');
    assert.equal(await page.evaluate(() => location.href), `${B()}ja/`);
    await popup.close();
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('the language menu moves to the same page in that language, in place, and keeps what was typed', async () => {
  const site = await open({ server: built });
  const { page } = site;
  try {
    await page.goto(`${B()}ja/timer/`);
    await showing(page, 'timer', 'ja');
    await mark(page);
    const length = await page.evaluate(() => history.length);
    await page.selectOption('#lang-select', 'fr');
    await showing(page, 'timer', 'fr');
    assert.equal(await page.evaluate(() => location.href), `${B()}fr/timer/`);
    assert.equal(await page.evaluate(() => history.length), length, 'it takes the place of the Japanese page in the history');
    assert.equal(await sameDocument(page), true);
    assert.equal(await page.title(), `${name('timer', 'fr')} — ${SITE_NAME}`);
    assert.equal(await h1(page), name('timer', 'fr'));
    assert.deepEqual(await page.$$eval('link[rel="canonical"]', (l) => l.map((x) => x.href)), [`${B()}fr/timer/`]);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'lang-select');
    assert.equal(await page.evaluate(() => localStorage.getItem('benri:lang')), 'fr');
    await page.reload();
    await showing(page, 'timer', 'fr');

    // Back and forward across a change of language.
    await page.goto(`${B()}ja/`);
    await showing(page, '', 'ja');
    await mark(page);
    await page.click(`#tool-tray a[href="${B()}ja/timer/"]`);
    await showing(page, 'timer', 'ja');
    await page.selectOption('#lang-select', 'ko');
    await showing(page, 'timer', 'ko');
    await page.goBack();
    await showing(page, '', 'ja');
    assert.equal(await page.evaluate(() => document.getElementById('lang-select').value), 'ja');
    assert.equal(await page.locator(`#tool-tray a[href="${B()}ja/timer/"]`).count(), 1);
    await page.goForward();
    await showing(page, 'timer', 'ko');
    assert.equal(await page.evaluate(() => location.href), `${B()}ko/timer/`);
    assert.equal(await sameDocument(page), true);

    // Tools that keep what was typed through a change of language still do,
    // and still forget it once the person leaves.
    const secret = 'secret-marker 日本語';
    await page.goto(`${B()}ja/text-counter/`);
    await showing(page, 'text-counter', 'ja');
    await page.fill('#tool-text-counter textarea', secret);
    await page.selectOption('#lang-select', 'de');
    await showing(page, 'text-counter', 'de');
    assert.equal(await page.inputValue('#tool-text-counter textarea'), secret);
    assert.equal(await page.evaluate(() => location.href), `${B()}de/text-counter/`);
    await page.click('.back-link');
    await showing(page, '', 'de');
    await page.click(`#tool-tray a[href="${B()}de/text-counter/"]`);
    await showing(page, 'text-counter', 'de');
    assert.equal(await page.inputValue('#tool-text-counter textarea'), '');

    await page.goto(`${B()}en/encoder/`);
    await showing(page, 'encoder', 'en');
    await page.fill('#tool-encoder [data-role="input"]', secret);
    await page.selectOption('#lang-select', 'ar');
    await showing(page, 'encoder', 'ar');
    assert.equal(await page.inputValue('#tool-encoder [data-role="input"]'), secret);

    await page.goto(`${B()}en/password-generator/`);
    await showing(page, 'password-generator', 'en');
    const password = await page.locator('#tool-password-generator [data-secret="main"]').textContent();
    await page.selectOption('#lang-select', 'hi');
    await showing(page, 'password-generator', 'hi');
    assert.equal(await page.locator('#tool-password-generator [data-secret="main"]').textContent(), password);

    // On the front door, which picks the language itself, a choice moves to that language's home.
    await page.goto(B());
    await showing(page, '', 'hi');
    assert.equal(await page.evaluate(() => location.href), B(), 'the front door keeps its address');
    assert.equal(await page.locator(`#tool-tray a[href="${B()}hi/timer/"]`).count(), 1, 'its links lead to the language it picked');
    await page.selectOption('#lang-select', 'es');
    await showing(page, '', 'es');
    assert.equal(await page.evaluate(() => location.href), `${B()}es/`);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('old addresses become the page’s own, without a reload', async () => {
  const site = await open({ server: built });
  const { page } = site;
  try {
    await site.context.addInitScript(() => {
      sessionStorage.setItem('loads', String(Number(sessionStorage.getItem('loads') || 0) + 1));
    });
    // Each one a fresh load: no two in a row differ only after the "#".
    const cases = [
      ['#/timer', 'en/timer/', 'timer', 'en'],
      ['?lang=ko#/timer', 'ko/timer/', 'timer', 'ko'],
      ['?lang=ko', 'ko/', '', 'ko'],
      ['#/TIMER', 'en/timer/', 'timer', 'en'],
      ['?lang=pt-BR&ref=x', 'pt/?ref=x', '', 'pt'],
      ['?lang=xx', '', '', 'en'],
      ['ja/#/timer', 'ja/timer/', 'timer', 'ja'],
      ['index.html', '', '', 'en'],
      ['ja/timer', 'ja/timer/', 'timer', 'ja'], // the server adds the slash, as GitHub Pages does
      ['#/', '', '', 'en'],
      ['index.html?lang=ja#/encoder', 'ja/encoder/', 'encoder', 'ja'],
      ['ja/timer/index.html', 'ja/timer/', 'timer', 'ja'],
      ['ja/index.html?lang=de', 'ja/', '', 'ja'],
    ];
    await page.goto(`${B()}en/`);
    await showing(page, '', 'en');
    for (const [from, to, id, lang] of cases) {
      await page.evaluate(() => sessionStorage.setItem('loads', '0'));
      await page.goto(B() + from);
      await showing(page, id, lang);
      assert.equal(await page.evaluate(() => location.href), B() + to, from);
      assert.equal(await page.evaluate(() => sessionStorage.getItem('loads')), '1', `${from} was loaded twice`);
      assert.deepEqual(await page.$$eval('link[rel="canonical"]', (l) => l.map((x) => x.href)), [B() + to.split('?')[0]], from);
    }

    // A #/ address set while the page is open, as an old script or a tool would.
    await page.goto(`${B()}ja/`);
    await showing(page, '', 'ja');
    await mark(page);
    await page.evaluate(() => (location.hash = '#/encoder'));
    await showing(page, 'encoder', 'ja');
    assert.equal(await page.evaluate(() => location.href), `${B()}ja/encoder/`);
    await page.evaluate(() => (location.hash = '#/nope'));
    await page.waitForFunction((text) => document.querySelector('#app h1')?.textContent === text, core.ja.notFound);
    await page.goBack();
    await showing(page, 'encoder', 'ja');
    await page.goBack();
    await showing(page, '', 'ja');
    assert.equal(await sameDocument(page), true);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('unknown addresses show the app’s own “not found” page, answered with 404', async () => {
  const site = await open({ server: built });
  const { page } = site;
  try {
    for (const [path, lang] of [
      ['ja/nope/', 'ja'],
      ['xx/', 'en'],
      ['ja/timer/extra/', 'ja'],
      ['JA/', 'en'],
      ['ar/%E0%A4%A/', 'ar'],
      ['ko/timer/x', 'ko'],
    ]) {
      const response = await page.goto(B() + path);
      assert.equal(response.status(), 404, path);
      await page.waitForFunction((text) => document.querySelector('#app h1')?.textContent === text, core[lang].notFound);
      assert.equal(await page.evaluate(() => document.documentElement.lang), lang === 'zh' ? 'zh-Hans' : lang, path);
      assert.equal(await page.evaluate(() => location.href), B() + path, `${path}: the address stays`);
      assert.equal(await page.locator('link[rel="canonical"], link[rel="alternate"]').count(), 0, path);
      assert.equal(await page.getAttribute('#app .back-link', 'href'), `${B()}${lang}/`, path);
      assert.equal(await page.title(), SITE_NAME);
      assert.equal(await page.locator('meta[name="robots"][content="noindex"]').count(), 1, path);
    }
    await mark(page);
    await page.click('#app .back-link');
    await showing(page, '', 'ko');
    assert.equal(await page.evaluate(() => location.href), `${B()}ko/`);
    assert.equal(await sameDocument(page), true);
    // The "noindex" of 404.html is not about the page reached from it.
    assert.equal(await page.locator('meta[name="robots"]').count(), 0);
    assert.equal(await page.getAttribute('link[rel="canonical"]', 'href'), `${B()}ko/`);
    assert.deepEqual(besides404(site.errors), []);
  } finally {
    await site.close();
  }
});

test('the timer’s “Open timer” link (#/timer) works with real addresses', async () => {
  const site = await open({ server: built, contextOptions: { timezoneId: 'UTC' } });
  const { page } = site;
  try {
    await page.clock.install({ time: Date.UTC(2026, 2, 1, 9, 0, 0) });
    await page.goto(`${B()}en/timer/`);
    await showing(page, 'timer', 'en');
    await mark(page);
    for (const [box, value] of [['box-h', '0'], ['box-m', '0'], ['box-s', '2']]) await page.locator(`[data-tm="${box}"]`).fill(value);
    await page.locator('[data-tm="go"]').click();
    await page.click('.brand');
    await showing(page, '', 'en');
    await page.click(`#tool-tray a[href="${B()}en/text-counter/"]`);
    await showing(page, 'text-counter', 'en');
    await page.clock.runFor(3000);
    const banner = page.locator('.tm-banner');
    await banner.waitFor();
    assert.equal(await banner.locator('a').getAttribute('href'), '#/timer');
    await page.waitForFunction(() => document.title === 'Time is up · Text counter — Benri');
    await banner.locator('a').click();
    await page.waitForSelector('[data-tm="stop-alarm"]:visible');
    assert.equal(await page.evaluate(() => location.href), `${B()}en/timer/`);
    assert.equal(await sameDocument(page), true, 'the page was reloaded');
    assert.equal(await banner.count(), 0);
    await page.locator('[data-tm="stop-alarm"]').click();
    await page.goBack();
    await showing(page, 'text-counter', 'en');

    // Also from the "not found" page, whose address names no page: the #/
    // address the timer wrote does, in the language of the page.
    await page.goto(`${B()}en/timer/`);
    await showing(page, 'timer', 'en');
    await page.locator('[data-tm="restart"]').click(); // the same two seconds again
    await page.goto(`${B()}ja/nope/`);
    await page.waitForFunction((text) => document.querySelector('#app h1')?.textContent === text, core.ja.notFound);
    await mark(page);
    await page.clock.runFor(3000);
    await banner.waitFor();
    await banner.locator('a').click();
    await page.waitForSelector('[data-tm="stop-alarm"]:visible');
    assert.equal(await page.evaluate(() => location.href), `${B()}ja/timer/`);
    assert.equal(await h1(page), name('timer', 'ja'));
    assert.equal(await sameDocument(page), true, 'the page was reloaded');
    await page.locator('[data-tm="stop-alarm"]').click();
    assert.deepEqual(besides404(site.errors), []);
  } finally {
    await site.close();
  }
});

test('with JavaScript off, a page says what it is and why it needs JavaScript, in its language', async () => {
  const site = await open({ server: built, contextOptions: { javaScriptEnabled: false } });
  const { page } = site;
  try {
    await page.goto(`${B()}ja/timer/`);
    assert.equal(await page.locator('#app h1').innerText(), name('timer', 'ja'));
    assert.match(await page.locator('#app').innerText(), /JavaScript を有効にしてください/);
    // The skip link stays on the page.
    await page.focus('.skip-link');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    assert.equal(page.url(), `${B()}ja/timer/#app`);
    assert.equal(await page.locator('#app h1').innerText(), name('timer', 'ja'));
    await page.goto(`${B()}ar/`);
    assert.equal(await page.locator('#app h1').innerText(), core.ar.tagline);
    assert.equal(await page.evaluate(() => document.documentElement.dir), 'rtl');
    // Its links lead on: home to every tool, a tool back home, the front door to each language.
    await page.click(`#app a[href="${B()}ar/qr-code/"]`);
    assert.equal(page.url(), `${B()}ar/qr-code/`);
    assert.equal(await page.locator('#app h1').innerText(), name('qr-code', 'ar'));
    await page.click(`#app a[href="${B()}ar/"]`);
    assert.equal(page.url(), `${B()}ar/`);
    await page.goto(B());
    await page.click(`#app a[href="${B()}ko/"]`);
    assert.equal(await page.locator('#app h1').innerText(), core.ko.tagline);
  } finally {
    await site.close();
  }
});

test('the sitemap is XML a browser can read', async () => {
  const site = await open({ server: built });
  const { page } = site;
  try {
    await page.goto(`${B()}en/`);
    const out = await page.evaluate(async () => {
      const text = await (await fetch('sitemap.xml')).text();
      const doc = new DOMParser().parseFromString(text, 'application/xml');
      return { error: doc.querySelector('parsererror')?.textContent || null, urls: doc.getElementsByTagNameNS('http://www.sitemaps.org/schemas/sitemap/0.9', 'url').length, links: doc.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'link').length };
    });
    assert.equal(out.error, null);
    assert.equal(out.urls, 1 + LANG_CODES.length * (1 + TOOL_IDS.length));
    assert.equal(out.links, out.urls * (LANG_CODES.length + 1));
  } finally {
    await site.close();
  }
});

test('after one visit, every address opens offline from the one saved page', async () => {
  const own = await serveBuilt(); // this test stops its server
  const site = await open({ server: own });
  const { page } = site;
  try {
    await page.goto(`${own.url}ja/`);
    await showing(page, '', 'ja');
    // The site registers its worker on https only; this server is plain http
    // on 127.0.0.1 (still a secure context), so register it here.
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('./sw.js');
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    const saved = await page.evaluate(async () => (await (await caches.open((await caches.keys())[0])).keys()).map((r) => r.url));
    assert.deepEqual(saved.filter((u) => /^[a-z]{2}\//.test(u.slice(own.url.length))), [], 'the pages of each language are not saved');

    await own.stop();
    site.errors.length = 0;
    for (const [address, id, lang] of [
      ['de/encoder/', 'encoder', 'de'],
      ['de/encoder', 'encoder', 'de'],
      ['fr/timer/?ref=x', 'timer', 'fr'],
      ['ko/', '', 'ko'],
      ['zh/qr-code/index.html', 'qr-code', 'zh'],
      ['?lang=ar#/world-clock', 'world-clock', 'ar'],
      ['', '', 'en'],
    ]) {
      await page.goto(own.url + address);
      await showing(page, id, lang);
      if (id) assert.equal(await page.locator(`#tool-${id} [role="alert"] .error`).count(), 0, `${address} offline`);
    }
    assert.equal(await page.evaluate(() => location.href), own.url);
    // Moving around offline works the same.
    await page.click(`#tool-tray a[href="${own.url}en/color-converter/"]`);
    await showing(page, 'color-converter', 'en');
    assert.equal(await page.evaluate(() => location.href), `${own.url}en/color-converter/`);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
    await own.close();
  }
});
