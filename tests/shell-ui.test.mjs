// The helpers in assets/js/ui.js that every tool relies on, run in a real page
// (ui.js imports i18n.js, which needs a browser).
import test from 'node:test';
import assert from 'node:assert/strict';
import { open } from './helpers.mjs';

const LOCALES = ['en', 'en-IN', 'de', 'de-CH', 'fr', 'fr-CH', 'es', 'pt', 'pt-PT', 'ja', 'zh', 'ko', 'hi', 'hi-u-nu-deva', 'ar', 'ar-EG', 'ar-u-nu-latn', 'fa'];

test('every number the site shows, in every locale, reads back as the same number', async () => {
  const site = await open();
  try {
    await site.goto();
    const failures = await site.page.evaluate(async (locales) => {
      const { parseLocaleNumber, parseLocaleDecimal } = await import('./assets/js/ui.js');
      const numbers = [0, 1, 7, 12, 999, 1000, 1234, 12345, 123456, 1234567, 98765432, 0.5, 0.25, 0.001, 1.5, 1.234, 12.5, 1234.5, 1234567.891, 100000.01];
      const all = numbers.flatMap((n) => [n, -n]).filter((n, i, a) => a.indexOf(n) === i);
      const bad = [];
      for (const locale of locales) {
        for (const grouping of [true, false]) {
          const fmt = new Intl.NumberFormat(locale, { useGrouping: grouping, maximumFractionDigits: 3 });
          for (const n of all) {
            const shown = fmt.format(n);
            const back = parseLocaleNumber(shown, locale);
            const exact = parseLocaleDecimal(shown, locale);
            if (back !== n || !exact || exact.value !== n) bad.push(`${locale} ${JSON.stringify(shown)} → ${back} / ${exact && exact.text}`);
          }
        }
      }
      return bad;
    }, LOCALES);
    assert.deepEqual(failures, []);
  } finally {
    await site.close();
  }
});

test('parseLocaleDecimal keeps every digit and agrees with parseLocaleNumber', async () => {
  const site = await open();
  try {
    await site.goto();
    const cases = [
      ['1.234,50', 'de', '1234.50', 1234.5],
      ['99999999999999.99', 'en', '99999999999999.99', 99999999999999.99],
      ['-.5e400', 'en', '-0.5e400', -Infinity],
      ['+007', 'en', '7', 7],
      ['5.', 'en', '5', 5],
      ['1e-07', 'en', '1e-7', 1e-7],
      ['\u200e-٥٫٢٥', 'ar', '-5.25', -5.25], // as Intl shows a negative number in Arabic
      ['\u061c-١٬٢٣٤', 'ar', '-1234', -1234],
      ['−3,5', 'fr', '-3.5', -3.5],
      ['１２３．５', 'ja', '123.5', 123.5],
      ['12,34,567.5', 'hi', '1234567.5', 1234567.5],
      ['', 'en', null],
      ['.', 'en', null],
      ['-', 'en', null],
      ['1.2.3', 'en', null],
      ['abc', 'en', null],
      ['1e', 'en', null],
    ];
    const got = await site.page.evaluate(async (list) => {
      const { parseLocaleNumber, parseLocaleDecimal } = await import('./assets/js/ui.js');
      return list.map(([text, locale]) => {
        const d = parseLocaleDecimal(text, locale);
        const n = parseLocaleNumber(text, locale);
        return { d: d && { text: d.text, value: String(d.value) }, n: String(n) };
      });
    }, cases);
    cases.forEach(([text, locale, exact, value], i) => {
      const { d, n } = got[i];
      if (exact === null) {
        assert.equal(d, null, `${JSON.stringify(text)} (${locale})`);
        assert.equal(n, 'NaN', `${JSON.stringify(text)} (${locale})`);
        return;
      }
      assert.deepEqual(d, { text: exact, value: String(value) }, `${JSON.stringify(text)} (${locale})`);
      assert.equal(n, Number.isFinite(value) ? String(value) : 'NaN', `parseLocaleNumber ${JSON.stringify(text)}`);
    });

    // readNumber reads in the page's language when the box has none of its own.
    await site.goto('', { lang: 'ar' });
    const ar = await site.page.evaluate(async () => {
      const { numberInput, readNumber } = await import('./assets/js/ui.js');
      const box = numberInput({ value: new Intl.NumberFormat('ar').format(-1234.5) });
      return readNumber(box);
    });
    assert.equal(ar, -1234.5);
  } finally {
    await site.close();
  }
});

test('h() never makes markup that runs script, and style strings pass the CSP', async () => {
  const site = await open();
  try {
    await site.goto();
    const out = await site.page.evaluate(async () => {
      const { h } = await import('./assets/js/ui.js');
      const violations = [];
      document.addEventListener('securitypolicyviolation', (e) => violations.push(`${e.violatedDirective} ${e.blockedURI}`));
      const threw = (fn) => {
        try {
          fn();
          return false;
        } catch (err) {
          return err instanceof TypeError;
        }
      };
      const hrefs = ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'java\tscript:alert(1)', '\u0000javascript:alert(1)'].map(
        (href) => h('a', { href }, 'x').hasAttribute('href'),
      );
      const styled = h('p', { style: 'color: rgb(1, 2, 3); margin-top: 7px' }, 'styled');
      const custom = h('p', { style: { '--size': '3px', color: 'rgb(4, 5, 6)' } });
      document.body.append(styled, custom);
      await new Promise((r) => setTimeout(r, 50));
      return {
        refused: ['script', 'SCRIPT', 'base', 'object', 'embed'].map((tag) => threw(() => h(tag))),
        stringHandler: threw(() => h('button', { onclick: 'alert(1)' })),
        fnHandler: !threw(() => h('button', { onclick: () => {} })),
        hrefs,
        normalHref: h('a', { href: '#/timer' }).getAttribute('href'),
        style: [getComputedStyle(styled).color, getComputedStyle(styled).marginTop],
        custom: [custom.style.getPropertyValue('--size'), getComputedStyle(custom).color],
        text: h('p', null, '<img src=x onerror=alert(1)>').innerHTML,
        svg: h('svg', null, h('path', { d: 'M0 0' })).namespaceURI,
        violations,
      };
    });
    assert.deepEqual(out.refused, [true, true, true, true, true]);
    assert.equal(out.stringHandler, true, 'an onclick string would be an inline handler');
    assert.equal(out.fnHandler, true);
    assert.deepEqual(out.hrefs, [false, false, false, false]);
    assert.equal(out.normalHref, '#/timer');
    assert.deepEqual(out.style, ['rgb(1, 2, 3)', '7px']);
    assert.deepEqual(out.custom, ['3px', 'rgb(4, 5, 6)']);
    assert.equal(out.text, '&lt;img src=x onerror=alert(1)&gt;');
    assert.equal(out.svg, 'http://www.w3.org/2000/svg');
    assert.deepEqual(out.violations, []);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('copyText falls back when the clipboard refuses, and focus stays on the button', async () => {
  const site = await open();
  try {
    await site.goto();
    const run = (mode) =>
      site.page.evaluate(async (mode) => {
        const { copyText } = await import('./assets/js/ui.js');
        const calls = [];
        if (mode === 'missing') Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
        else Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new DOMException('no', 'NotAllowedError')) } });
        document.execCommand = (cmd) => {
          const ta = document.activeElement;
          calls.push({ cmd, value: ta.value, start: ta.selectionStart, end: ta.selectionEnd, tag: ta.tagName });
          return mode !== 'fails';
        };
        const button = document.createElement('button');
        button.id = `copy-${mode}`;
        button.textContent = 'Copy';
        document.querySelector('main').append(button);
        button.focus();
        const ok = await copyText('héllo 123');
        await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 20)));
        return {
          ok,
          calls,
          focus: document.activeElement.id,
          leftovers: document.querySelectorAll('body > textarea').length,
          toast: document.getElementById('toast').textContent,
        };
      }, mode);

    const refused = await run('refused');
    assert.equal(refused.ok, true);
    assert.deepEqual(refused.calls, [{ cmd: 'copy', value: 'héllo 123', start: 0, end: 9, tag: 'TEXTAREA' }]);
    assert.equal(refused.focus, 'copy-refused');
    assert.equal(refused.leftovers, 0);
    assert.equal(refused.toast, 'Copied');

    const missing = await run('missing');
    assert.equal(missing.ok, true);
    assert.equal(missing.focus, 'copy-missing');

    const fails = await run('fails');
    assert.equal(fails.ok, false);
    assert.equal(fails.focus, 'copy-fails');
    assert.match(fails.toast, /Could not copy/);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('makeStore forgets quietly when storage is full, blocked or damaged', async () => {
  const site = await open();
  try {
    await site.goto();
    const out = await site.page.evaluate(async () => {
      const { makeStore } = await import('./assets/js/ui.js');
      const store = makeStore('probe');
      store.set('a', { n: 1 });
      const key = localStorage.getItem('benri:probe:a');
      localStorage.setItem('benri:probe:broken', '{not json');
      const damaged = store.get('broken', 'fallback');
      const realSet = Storage.prototype.setItem;
      const realGet = Storage.prototype.getItem;
      const realRemove = Storage.prototype.removeItem;
      Storage.prototype.setItem = () => {
        throw new DOMException('full', 'QuotaExceededError');
      };
      let threw = false;
      try {
        store.set('b', 2);
      } catch {
        threw = true;
      }
      Storage.prototype.getItem = () => {
        throw new DOMException('blocked', 'SecurityError');
      };
      Storage.prototype.removeItem = Storage.prototype.getItem;
      let blocked;
      try {
        blocked = [store.get('a', 'fb'), store.remove('a')];
      } catch {
        threw = true;
      }
      Storage.prototype.setItem = realSet;
      Storage.prototype.getItem = realGet;
      Storage.prototype.removeItem = realRemove;
      return { key, damaged, threw, blocked, a: store.get('a') };
    });
    assert.equal(out.key, '{"n":1}');
    assert.equal(out.damaged, 'fallback');
    assert.equal(out.threw, false);
    assert.deepEqual(out.blocked, ['fb', undefined]);
    assert.deepEqual(out.a, { n: 1 });
  } finally {
    await site.close();
  }
});

test('field() keeps an existing description, and toast() stays long enough to read', async () => {
  const site = await open();
  try {
    await site.goto();
    const out = await site.page.evaluate(async () => {
      const { field, h, toast } = await import('./assets/js/ui.js');
      const input = h('input', { 'aria-describedby': 'err-1' });
      field('Length', input, { hint: 'In metres' });
      const first = input.getAttribute('aria-describedby');
      field('Length', input, { hint: 'In metres' }); // built again: no duplicate
      const plain = h('input');
      field('Width', plain);

      const delays = [];
      const realSetTimeout = window.setTimeout;
      window.setTimeout = (fn, ms, ...rest) => {
        delays.push(ms);
        return realSetTimeout(fn, ms, ...rest);
      };
      const shown = async (text) => {
        delays.length = 0;
        toast(text);
        await new Promise((r) => requestAnimationFrame(() => realSetTimeout(r, 0)));
        return { delay: delays[0], text: document.getElementById('toast').textContent, visible: document.getElementById('toast').dataset.visible };
      };
      const short = await shown('Copied');
      const long = await shown('x'.repeat(120));
      const huge = await shown('x'.repeat(1000));
      window.setTimeout = realSetTimeout;
      return { first, second: input.getAttribute('aria-describedby'), plain: plain.getAttribute('aria-describedby'), id: input.id, short, long, huge };
    });
    assert.equal(out.first, `err-1 ${out.id}-hint`);
    assert.equal(out.second, out.first);
    assert.equal(out.plain, null);
    assert.deepEqual(out.short, { delay: 2500, text: 'Copied', visible: 'true' });
    assert.equal(out.long.delay, 1200 + 70 * 120);
    assert.equal(out.huge.delay, 10000);
    // Then it hides, and its text goes, so it is not read again later.
    await site.page.waitForFunction(() => document.getElementById('toast').dataset.visible === 'false', null, { timeout: 12000 });
    await site.page.waitForFunction(() => document.getElementById('toast').textContent === '', null, { timeout: 2000 });
  } finally {
    await site.close();
  }
});
