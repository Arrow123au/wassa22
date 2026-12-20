// Which language the site opens in, and that it is in place before anything
// is drawn: boot.js decides first (a classic script in <head>), i18n.js
// decides again when the modules run. The two must always agree.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { open, LANG_CODES } from './helpers.mjs';
import { pickLanguage, matchLanguage } from '../assets/js/i18n.js';
import { readAddress } from '../assets/js/address.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BOOT = fs.readFileSync(path.join(ROOT, 'assets/js/boot.js'), 'utf8');

/**
 * What boot.js sets on <html> for a visitor with these settings. `pathname`
 * with `routing` is a page of the published site, B/ being /wassa22/.
 */
function boot({ languages = [], search = '', saved = {}, storageThrows = false, routing = false, pathname = '/wassa22/' }) {
  const attrs = {};
  const root = {
    getAttribute: (k) => (k === 'data-routing' && routing ? 'path' : null),
    setAttribute: (k, v) => {
      attrs[k] = v;
    },
    set lang(v) {
      attrs.lang = v;
    },
    set dir(v) {
      attrs.dir = v;
    },
  };
  const localStorage = {
    getItem: (k) => {
      if (storageThrows) throw new Error('SecurityError');
      return k in saved ? saved[k] : null;
    },
  };
  const window = { navigator: { languages, language: languages[0] }, addEventListener() {} };
  Object.defineProperty(window, 'localStorage', { get: () => (storageThrows ? (() => { throw new Error('SecurityError'); })() : localStorage) });
  const document = { documentElement: root, currentScript: { src: 'https://example.test/wassa22/assets/js/boot.js' } };
  vm.runInNewContext(BOOT, { window, document, location: { search, pathname }, navigator: window.navigator });
  return attrs;
}

const CASES = [
  [['en-US'], 'en'],
  [['en-GB'], 'en'],
  [['ja-JP', 'en'], 'ja'],
  [['zh-CN'], 'zh'],
  [['zh'], 'zh'],
  [['zh-SG'], 'zh'],
  [['zh-Hans-HK', 'en'], 'zh'],
  // Traditional Chinese readers get Simplified only when nothing else fits.
  [['zh-TW'], 'zh'],
  [['zh-TW', 'en-US'], 'en'],
  [['zh-HK', 'ja'], 'ja'],
  [['zh-Hant-TW', 'zh-TW'], 'zh'],
  [['zh-MO', 'zh-CN'], 'zh'],
  [['es-419'], 'es'],
  [['es-MX', 'en'], 'es'],
  [['pt-PT'], 'pt'],
  [['pt-BR'], 'pt'],
  [['fr_CA'], 'fr'],
  [['de-AT'], 'de'],
  [['KO-kr'], 'ko'],
  [['ar-EG'], 'ar'],
  [['ar-SA', 'en'], 'ar'],
  [['hi-IN'], 'hi'],
  [['hi-Latn', 'en-IN'], 'en'],
  [['hi-Latn'], 'hi'],
  [['nb', 'de'], 'de'],
  [['nb'], 'en'],
  [['he-IL'], 'en'], // no Hebrew: English, never Arabic because both are right-to-left
  [['fa', 'ar'], 'ar'],
  [[], 'en'],
  [[''], 'en'],
];

test('boot.js and i18n.js pick the same language for every browser setting', () => {
  for (const [languages, expected] of CASES) {
    assert.equal(pickLanguage(languages) || 'en', expected, `i18n.js for ${JSON.stringify(languages)}`);
    const attrs = boot({ languages });
    assert.equal(attrs.lang, expected === 'zh' ? 'zh-Hans' : expected, `boot.js for ${JSON.stringify(languages)}`);
    assert.equal(attrs.dir, expected === 'ar' ? 'rtl' : 'ltr');
  }
});

test('?lang= wins, takes regional tags, and ignores nonsense', () => {
  const cases = [
    ['?lang=ja', ['en'], 'ja'],
    ['?lang=AR', ['en'], 'ar'],
    ['?lang=pt-BR', ['en'], 'pt'],
    ['?lang=zh-TW', ['en'], 'zh'],
    ['?x=1&lang=hi&y=2', ['en'], 'hi'],
    ['?lang=%20de%20', ['en'], 'de'],
    ['?lang=xx', ['fr'], 'fr'],
    ['?lang=__proto__', ['ko'], 'ko'],
    ['?lang=constructor', [], 'en'],
    ['?lang=%E0%A4%A', ['es'], 'es'],
    ['?lang=', ['de'], 'de'],
  ];
  for (const [search, languages, expected] of cases) {
    const attrs = boot({ languages, search });
    assert.equal(attrs.lang, expected === 'zh' ? 'zh-Hans' : expected, `boot.js ${search}`);
    let q = null;
    try {
      q = new URLSearchParams(search).get('lang');
    } catch {
      /* same as the page */
    }
    assert.equal((q && matchLanguage(q.trim())?.code) || pickLanguage(languages) || 'en', expected, `i18n.js ${search}`);
  }
  // A saved choice beats the browser, ?lang= beats both; blocked storage is not fatal.
  assert.equal(boot({ languages: ['en'], saved: { 'benri:lang': 'ko' } }).lang, 'ko');
  assert.equal(boot({ languages: ['en'], saved: { 'benri:lang': 'ko' }, search: '?lang=fr' }).lang, 'fr');
  assert.equal(boot({ languages: ['en'], saved: { 'benri:lang': 'zh-TW' } }).lang, 'en');
  const blocked = boot({ languages: ['en'], search: '?lang=ar', storageThrows: true });
  assert.deepEqual([blocked.lang, blocked.dir], ['ar', 'rtl']);
  assert.equal(boot({ languages: ['en'], saved: { 'benri:theme': 'dark' } })['data-theme'], 'dark');
  assert.equal(boot({ languages: ['en'], saved: { 'benri:theme': 'blue' } })['data-theme'], undefined);
});

test('on the published site the address names the language, and boot.js reads it as address.js does', () => {
  const B = 'https://example.test/wassa22/';
  const paths = ['', 'index.html', 'ja/', 'ja', 'ja/index.html', 'ja/timer/', 'ja/nope/', 'ar/timer/index.html', 'hi/timer/extra/', 'zh/qr-code/', 'xx/', 'JA/', '%6Aa/', '%E0%A4%A/', '__proto__/', 'constructor/timer/', 'index.html/ja/'];
  for (const p of paths) {
    const named = readAddress(B + p, B).lang;
    const expected = named || 'fr'; // none in the address: the browser's, as before
    const attrs = boot({ languages: ['fr'], routing: true, pathname: `/wassa22/${p}` });
    assert.equal(attrs.lang, expected === 'zh' ? 'zh-Hans' : expected, p);
    assert.equal(attrs.dir, expected === 'ar' ? 'rtl' : 'ltr', p);
  }
  assert.equal(readAddress(`${B}ja/nope/`, B).lang, 'ja', 'a page that does not exist is still in its language');
  // The address wins over ?lang=, a saved choice and the browser…
  assert.equal(boot({ languages: ['fr'], search: '?lang=de', saved: { 'benri:lang': 'ko' }, routing: true, pathname: '/wassa22/ja/timer/' }).lang, 'ja');
  // …and without the mark (the repository, served as it is) a path names nothing.
  assert.equal(boot({ languages: ['fr'], routing: false, pathname: '/wassa22/ja/timer/' }).lang, 'fr');
  // A page outside the site's folder names nothing either.
  assert.equal(boot({ languages: ['fr'], routing: true, pathname: '/elsewhere/ja/' }).lang, 'fr');
});

test('the right direction is set before the body exists, even with storage blocked', async () => {
  const site = await open();
  try {
    await site.context.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('The operation is insecure.', 'SecurityError');
        },
      });
      window.__seen = [];
      new MutationObserver(() => window.__seen.push(`${document.body ? 'body' : 'head'}:${document.documentElement.lang}/${document.documentElement.dir}`)).observe(document, {
        attributes: true,
        subtree: true,
        attributeFilter: ['lang', 'dir'],
      });
    });
    await site.page.goto(`${site.url}?lang=ar#/`);
    await site.page.waitForSelector('#tool-tray a');
    const seen = await site.page.evaluate(() => window.__seen);
    assert.equal(seen[0], 'head:ar/rtl', seen.join(' '));
    assert.ok(!seen.some((s) => s.startsWith('body:') && !s.endsWith('ar/rtl')), seen.join(' '));
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('a page that cannot start says so in the visitor\'s language', async () => {
  const site = await open();
  try {
    // As a browser without module support, or a lost file, would leave it.
    await site.page.route('**/assets/js/app.js', (route) => route.fulfill({ status: 404, body: '' }));
    for (const lang of ['de', 'ar', 'ja']) {
      await site.page.goto(`${site.url}?lang=${lang}#/`);
      await site.page.waitForSelector('#app [role="alert"]');
      const text = await site.page.locator('#app [role="alert"] p').innerText();
      assert.ok(text.length > 20);
      if (lang === 'de') assert.match(text, /Browser/);
      if (lang === 'ar') assert.match(text, /متصفح/);
      if (lang === 'ja') assert.match(text, /ブラウザ/);
    }
  } finally {
    await site.close();
  }
  // Every language has the message.
  for (const lang of LANG_CODES) assert.match(BOOT, new RegExp(`\\n    ${lang}: '`), `boot.js has no message in ${lang}`);
});

test('title, description and skip link follow the language, and a manual choice drops ?lang=', async () => {
  const site = await open();
  try {
    const { default: core } = await import('../locales/core.js');
    await site.goto('text-counter', { lang: 'fr' });
    const read = () =>
      site.page.evaluate(() => ({
        title: document.title,
        description: document.querySelector('meta[name="description"]').content,
        skip: document.querySelector('.skip-link').textContent,
        url: location.href,
      }));
    let now = await read();
    assert.equal(now.skip, core.fr.skipToContent);
    assert.match(now.title, /Benri$/);
    assert.doesNotMatch(now.description, /^Count characters/);
    await site.page.focus('#lang-select');
    await site.page.selectOption('#lang-select', 'hi');
    await site.page.waitForFunction(() => document.documentElement.lang === 'hi');
    now = await read();
    assert.equal(now.skip, core.hi.skipToContent);
    assert.ok(!now.url.includes('lang='), now.url);
    assert.ok(now.url.endsWith('#/text-counter'), now.url);
    assert.equal(await site.page.evaluate(() => document.activeElement.id), 'lang-select');
    await site.page.reload();
    await site.page.waitForSelector('#tool-text-counter > *');
    assert.equal(await site.page.evaluate(() => document.documentElement.lang), 'hi');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});
