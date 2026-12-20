import { test } from 'node:test';
import assert from 'node:assert/strict';
import { open } from './helpers.mjs';

// ui.js touches the DOM at import time only through functions, but it imports
// i18n.js, which needs a browser — so run the parser inside the page.
test('parseLocaleNumber reads numbers as people type them', async () => {
  const site = await open();
  try {
    await site.goto();
    const cases = [
      ['1.5', 'en', 1.5],
      ['1,5', 'en', 1.5],
      ['1,5', 'de', 1.5],
      ['1.5', 'de', 1.5],
      ['1,234', 'en', 1234],
      ['1.234', 'de', 1234],
      ['1.234', 'en', 1.234],
      ['1,234', 'de', 1.234],
      ['1,234.56', 'de', 1234.56],
      ['1.234,56', 'en', 1234.56],
      ['1 234,56', 'fr', 1234.56],
      ["1'234.5", 'de', 1234.5],
      ['1,234,567', 'en', 1234567],
      ['1.234.567', 'en', 1234567],
      ['12,34,567', 'hi', 1234567],
      ['1,23,4', 'en', NaN],
      ['-0,25', 'fr', -0.25],
      ['−3', 'en', -3],
      ['１２３', 'ja', 123],
      ['١٢٣٫٥', 'ar', 123.5],
      ['٨٤،٥', 'ar', 84.5], // the comma key on an Arabic keyboard
      ['84،5', 'ar-u-nu-latn', 84.5],
      ['१२३', 'hi', 123],
      ['.5', 'en', 0.5],
      ['5.', 'en', 5],
      ['1e3', 'en', 1000],
      ['', 'en', NaN],
      ['abc', 'en', NaN],
      ['1.2.3', 'en', NaN],
      ['-', 'en', NaN],
      ['.', 'en', NaN],
      ['1,2,3', 'en', NaN],
    ];
    const results = await site.page.evaluate(async (list) => {
      const { parseLocaleNumber } = await import('./assets/js/ui.js');
      return list.map(([text, locale]) => parseLocaleNumber(text, locale));
    }, cases);
    cases.forEach(([text, locale, expected], i) => {
      const got = results[i] === null ? NaN : results[i]; // NaN serialises as null
      if (Number.isNaN(expected)) assert.ok(Number.isNaN(got), `"${text}" (${locale}) should be NaN, got ${got}`);
      else assert.equal(got, expected, `"${text}" (${locale})`);
    });
  } finally {
    await site.close();
  }
});
