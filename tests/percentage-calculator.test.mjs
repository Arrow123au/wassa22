import { test } from 'node:test';
import assert from 'node:assert/strict';
import { open, LANG_CODES } from './helpers.mjs';
import {
  rat,
  exactDecimal,
  toNumber,
  fixed,
  toDisplay,
  decimalString,
  percentOf,
  whatPercent,
  percentChange,
  adjustBy,
  discountPrice,
  tipSplit,
  wholeFrom,
  removeTax,
} from '../tools/percentage-calculator/tool.js';
import strings from '../tools/percentage-calculator/strings.js';

const ID = 'percentage-calculator';
const ROOT = `#tool-${ID}`;
const sel = (role) => `${ROOT} [data-role="${role}"]`;
const box = (key) => `${ROOT} [data-field="${key}"]`;
const stat = (key) => `${ROOT} [data-stat="${key}"]`;
const n = toNumber;

// ------------------------------------------------------------ pure logic ----
// Expected values are worked by hand (or are the textbook answers), never
// taken from the implementation.

test('percentage of a number', () => {
  const cases = [
    [20, 150, 30],
    [15, 80, 12],
    [7.5, 200, 15],
    [12.5, 64, 8],
    [100, 42.5, 42.5],
    [0, 99, 0],
    [250, 40, 100],
    [-20, 150, -30],
    [20, -150, -30],
    [8.25, 19.99, 1.649175],
    [0.5, 1000, 5],
    [17.5, 3200, 560],
  ];
  for (const [percent, number, expected] of cases) assert.equal(n(percentOf(percent, number).value), expected, `${percent}% of ${number}`);
});

test('what percent one number is of another', () => {
  const cases = [
    [30, 150, 20],
    [45, 60, 75],
    [150, 100, 150],
    [0, 5, 0],
    [-5, 20, -25],
    [1, 8, 12.5],
    [3, 4, 75],
    [17, 20, 85],
  ];
  for (const [part, whole, expected] of cases) assert.equal(n(whatPercent(part, whole).percent), expected, `${part} of ${whole}`);
  // Thirds do not end: shown to six places, rounded half up.
  assert.equal(fixed(whatPercent(1, 3).percent, 6), '33.333333');
  assert.equal(fixed(whatPercent(2, 3).percent, 6), '66.666667');
  assert.equal(toDisplay(whatPercent(1, 3).percent).exact, false);
  assert.equal(toDisplay(whatPercent(1, 8).percent).exact, true);
});

test('percentage change, with direction and difference', () => {
  const cases = [
    [150, 180, 20, 30, 'increase'],
    [200, 150, -25, -50, 'decrease'],
    [50, 100, 100, 50, 'increase'],
    [100, 50, -50, -50, 'decrease'],
    [80, 80, 0, 0, 'none'],
    [40, 50, 25, 10, 'increase'],
    [50, 40, -20, -10, 'decrease'],
    // Measured against the size of the start, so a rise is always positive.
    [-50, -25, 50, 25, 'increase'],
    [-10, -20, -100, -10, 'decrease'],
    [-20, 20, 200, 40, 'increase'],
    [0, 0, 0, 0, 'none'],
  ];
  for (const [from, to, percent, difference, direction] of cases) {
    const r = percentChange(from, to);
    assert.equal(n(r.percent), percent, `${from} → ${to}`);
    assert.equal(n(r.difference), difference, `${from} → ${to} difference`);
    assert.equal(r.direction, direction, `${from} → ${to} direction`);
  }
});

test('increase and decrease by a percentage', () => {
  let r = adjustBy(150, 20);
  assert.deepEqual([n(r.increased), n(r.decreased), n(r.amount)], [180, 120, 30]);
  r = adjustBy(19.99, 15);
  assert.deepEqual([n(r.increased), n(r.decreased), n(r.amount)], [22.9885, 16.9915, 2.9985]);
  r = adjustBy(80, 100);
  assert.deepEqual([n(r.increased), n(r.decreased)], [160, 0]);
  r = adjustBy(100, -10);
  assert.deepEqual([n(r.increased), n(r.decreased)], [90, 110]);
  r = adjustBy(-40, 25);
  assert.deepEqual([n(r.increased), n(r.decreased)], [-50, -30]);
});

test('discounts: single, stacked, with tax', () => {
  let r = discountPrice(80, 25);
  assert.deepEqual([n(r.final), n(r.saved), n(r.totalOff), n(r.taxAmount)], [60, 20, 25, 0]);

  // 20% then 10% is 28% off, not 30%.
  r = discountPrice(100, 20, 10);
  assert.deepEqual([n(r.final), n(r.saved), n(r.totalOff)], [72, 28, 28]);
  r = discountPrice(80, 25, 10);
  assert.deepEqual([n(r.final), n(r.saved), n(r.totalOff)], [54, 26, 32.5]);
  r = discountPrice(100, 50, 50);
  assert.deepEqual([n(r.final), n(r.totalOff)], [25, 75]);

  // Tax is added to the reduced price.
  r = discountPrice(100, 20, 10, 8);
  assert.deepEqual([n(r.discounted), n(r.taxAmount), n(r.final)], [72, 5.76, 77.76]);
  r = discountPrice(80, 25, 10, 8);
  assert.deepEqual([n(r.discounted), n(r.taxAmount), n(r.final)], [54, 4.32, 58.32]);
  // 49.95 × 0.85 = 42.4575; × 0.19 = 8.066925; together 50.524425
  r = discountPrice(49.95, 15, 0, 19);
  assert.deepEqual([n(r.discounted), n(r.taxAmount), n(r.final)], [42.4575, 8.066925, 50.524425]);
  assert.equal(fixed(r.final, 2), '50.52');

  r = discountPrice(59.99, 30);
  assert.equal(fixed(r.final, 2), '41.99'); // 41.993
  assert.equal(fixed(r.saved, 2), '18.00'); // 17.997
  r = discountPrice(200, 100);
  assert.equal(n(r.final), 0);
  r = discountPrice(1980, 30);
  assert.deepEqual([n(r.final), n(r.saved)], [1386, 594]);
  r = discountPrice(0, 20, 10);
  assert.deepEqual([n(r.final), n(r.totalOff)], [0, 28]);
});

test('tip and split', () => {
  let r = tipSplit(50, 20);
  assert.deepEqual([n(r.tipAmount), n(r.total), n(r.perPerson), r.rounded], [10, 60, 60, false]);

  r = tipSplit(84.5, 15, 4);
  assert.deepEqual([n(r.tipAmount), n(r.total), n(r.share)], [12.675, 97.175, 24.29375]);
  assert.equal(fixed(r.tipAmount, 2), '12.68');
  assert.equal(fixed(r.perPerson, 2), '24.29');

  // Rounded up to whole units: everyone pays 25, 100 in all, 2.825 over.
  r = tipSplit(84.5, 15, 4, 1);
  assert.deepEqual([n(r.perPerson), n(r.collected), n(r.extra), r.rounded], [25, 100, 2.825, true]);

  r = tipSplit(100, 0, 3);
  assert.equal(fixed(r.perPerson, 2), '33.33');
  r = tipSplit(100, 0, 3, 1);
  assert.deepEqual([n(r.perPerson), n(r.collected), n(r.extra)], [34, 102, 2]);
  r = tipSplit(1234, 10, 4, 100); // 1357.4 ÷ 4 = 339.35
  assert.deepEqual([n(r.total), n(r.share), n(r.perPerson), n(r.collected)], [1357.4, 339.35, 400, 1600]);
  r = tipSplit(45.6, 18, 2, 0.5); // 53.808 ÷ 2 = 26.904
  assert.deepEqual([n(r.total), n(r.perPerson)], [53.808, 27]);

  // A share that is already a round figure is left alone.
  r = tipSplit(90, 0, 3, 1);
  assert.deepEqual([n(r.perPerson), n(r.extra), r.rounded], [30, 0, false]);
  r = tipSplit(120, 25, 5, 10);
  assert.deepEqual([n(r.perPerson), r.rounded], [30, false]);

  for (const people of [0, -1, 2.5, NaN]) assert.equal(tipSplit(50, 10, people), null, `people = ${people}`);
});

test('reverse questions: find the whole, remove tax', () => {
  assert.equal(n(wholeFrom(30, 20).value), 150);
  assert.equal(n(wholeFrom(45, 75).value), 60);
  assert.equal(n(wholeFrom(7, 3.5).value), 200);
  assert.equal(n(wholeFrom(12, 150).value), 8);
  assert.equal(n(wholeFrom(-9, 30).value), -30);
  assert.equal(fixed(wholeFrom(1, 3).value, 6), '33.333333');

  const taxed = [
    [119, 19, 100, 19], // Germany
    [110, 10, 100, 10], // Japan
    [1100, 10, 1000, 100],
    [121, 21, 100, 21], // Spain, Netherlands
    [120, 20, 100, 20], // UK, France
    [107, 7, 100, 7],
    [1.08, 8, 1, 0.08],
    [59, 18, 50, 9], // India GST 18%
    [250, 0, 250, 0],
  ];
  for (const [gross, rate, net, tax] of taxed) {
    const r = removeTax(gross, rate);
    assert.deepEqual([n(r.net), n(r.tax)], [net, tax], `${gross} incl. ${rate}%`);
  }
  // 100 ÷ 1.2 = 83.333…: the two rounded parts still add up to the price.
  const r = removeTax(100, 20);
  assert.deepEqual([fixed(r.net, 2), fixed(r.tax, 2)], ['83.33', '16.67']);
});

test('no floating-point noise', () => {
  // Each of these goes wrong in plain doubles; the comment shows how.
  assert.equal(n(whatPercent(0.07, 1).percent), 7); // 0.07 * 100 = 7.000000000000001
  assert.equal(n(whatPercent(0.57, 1).percent), 57); // 56.99999999999999
  assert.equal(n(whatPercent(1.15, 1).percent), 115); // 114.99999999999999
  assert.equal(n(whatPercent(4.35, 1).percent), 435); // 434.99999999999994
  assert.equal(n(percentOf(110, 1.1).value), 1.21); // 1.1 * 1.1 = 1.2100000000000002
  assert.equal(n(percentOf(10, 0.7).value), 0.07); // 0.7 * 0.1 = 0.06999999999999999
  assert.equal(n(percentOf(33, 3.3).value), 1.089);
  assert.equal(n(adjustBy(0.1, 200).increased), 0.3); // 0.1 + 0.2 = 0.30000000000000004
  assert.equal(n(adjustBy(0.3, 100).decreased), 0);
  assert.equal(n(percentChange(0.1, 0.3).percent), 200); // (0.3 - 0.1) / 0.1 * 100 = 199.99999999999997
  assert.equal(n(percentChange(1.1, 1.21).percent), 10);
  assert.equal(n(wholeFrom(0.3, 10).value), 3);
  assert.equal(n(removeTax(1.21, 21).net), 1);
  assert.equal(n(discountPrice(0.3, 10).final), 0.27);
  assert.equal(n(tipSplit(10, 10).total), 11); // 10 * 1.1 = 11.000000000000002
  // …so rounding a share "up" must not invent a unit that is not there.
  assert.deepEqual([n(tipSplit(10, 10, 1, 1).perPerson), tipSplit(10, 10, 1, 1).rounded], [11, false]);
  assert.deepEqual([n(tipSplit(0.3, 0, 3, 0.1).perPerson), tipSplit(0.3, 0, 3, 0.1).rounded], [0.1, false]);

  // Money rounds the way people round: a half goes up.
  assert.equal(fixed(tipSplit(6.7, 15).tipAmount, 2), '1.01'); // 1.005; (6.7 * 0.15).toFixed(2) is "1.00"
  assert.equal(fixed(percentOf(10, 26.75).value, 2), '2.68'); // 2.675; (2.675).toFixed(2) is "2.67"
  assert.equal(fixed(percentOf(50, 2.01).value, 2), '1.01'); // 1.005
  assert.equal(fixed(percentOf(15, 84.5).value, 2), '12.68'); // 12.675
  assert.equal(fixed(rat('-1.005'), 2), '-1.01');
  assert.equal(fixed(rat('2.5'), 0), '3');
  assert.equal(fixed(rat('-2.5'), 0), '-3');
  assert.equal(fixed(rat('0.004'), 2), '0.00');
  assert.equal(fixed(rat('-0.004'), 2), '0.00'); // no "-0.00"
});

test('division by zero is reported, not computed', () => {
  assert.deepEqual(whatPercent(5, 0), { error: 'zero' });
  assert.deepEqual(wholeFrom(5, 0), { error: 'zero' });
  assert.deepEqual(removeTax(5, -100), { error: 'zero' });
  const r = percentChange(0, 5);
  assert.equal(r.error, 'zero');
  assert.equal(n(r.difference), 5);
  assert.equal(r.direction, 'increase');
  assert.equal(percentChange(0, -5).direction, 'decrease');
  // Anything that is not a number gives null rather than NaN.
  assert.equal(percentOf(NaN, 5), null);
  assert.equal(percentOf(5, Infinity), null);
  assert.equal(whatPercent('abc', 5), null);
  assert.equal(discountPrice(80, undefined), null);
});

test('exact numbers: reading, writing, rounding for display', () => {
  for (const bad of [NaN, Infinity, -Infinity, '', 'abc', '1,5', null, undefined, {}, '1e999']) assert.equal(rat(bad), null, String(bad));
  for (const x of [0, 1, -1, 0.1, 0.3, 123.456, -0.000001, 1e21, 1.5e-7, 5e-324, 1.7976931348623157e308, 9007199254740993]) {
    assert.equal(n(rat(x)), x, String(x));
  }
  assert.equal(n(rat('1e3')), 1000);
  assert.equal(n(rat('.5')), 0.5);
  assert.equal(decimalString(-1250n, 2), '-12.50');
  assert.equal(decimalString(5n, 3), '0.005');
  assert.equal(decimalString(42n, 0), '42');

  const shown = (x, options) => {
    const d = toDisplay(rat(x), options);
    return decimalString(d.int, d.scale) + (d.exponent == null ? '' : `e${d.exponent}`);
  };
  assert.equal(shown(30), '30');
  assert.equal(shown('1234.5678912'), '1234.567891'); // six decimals at most
  assert.equal(shown('0.000012345678'), '0.0000123457'); // six significant digits when small
  assert.equal(shown('0.1'), '0.1');
  assert.equal(shown(0), '0');
  assert.equal(shown(0, { decimals: 2 }), '0.00');
  assert.equal(shown('60', { decimals: 2 }), '60.00');
  assert.equal(shown('1386', { decimals: 0 }), '1386');
  assert.equal(shown('12.675', { decimals: 2 }), '12.68');
  assert.equal(shown('12.675', { decimals: 3 }), '12.675');
  assert.equal(shown('999999999999999'), '999999999999999');
  // Too large or too small to read: mantissa × 10^n.
  assert.equal(shown(1e15), '1e15');
  assert.equal(shown(1e21), '1e21');
  assert.equal(shown('123456789012345678'), '1.23457e17');
  assert.equal(shown('9999996e20'), '1e27');
  assert.equal(shown('0.0000001234'), '1.234e-7');
  assert.equal(shown('-0.00000056'), '-5.6e-7');
  assert.equal(shown('0.000001'), '0.000001');
  // Huge inputs stay finite and exact.
  const huge = percentOf(1e300, 1e300).value;
  assert.equal(shown(huge), '1e598');
  assert.equal(shown(whatPercent(1, 1e300).percent), '1e-298');
});

test('typed text is read digit for digit, in the way the language writes numbers', () => {
  const cases = [
    // [typed, locale, the decimal it means]
    ['150', 'en', '150'],
    ['1.5', 'en', '1.5'],
    ['1,5', 'en', '1.5'], // a lone comma not followed by three digits is a decimal comma
    ['1,234', 'en', '1234'],
    ['1,234.56', 'en', '1234.56'],
    ['1.234,56', 'en', '1234.56'],
    ['12,34,567.89', 'hi', '1234567.89'], // lakh grouping
    ['1.234', 'de', '1234'],
    ['1,234', 'de', '1.234'],
    ['1.234.567', 'de', '1234567'],
    ['84,50', 'de', '84.50'], // trailing zeros are kept as typed
    ['1 234,56', 'fr', '1234.56'],
    ['1\u202f234,56', 'fr', '1234.56'],
    ["1'234.56", 'de', '1234.56'],
    ['١٢٫٥', 'ar-u-nu-latn', '12.5'],
    ['١٬٢٣٤٫٥', 'ar-u-nu-latn', '1234.5'],
    ['۱۲۳', 'en', '123'],
    ['१२३', 'hi-u-nu-latn', '123'],
    ['１，９８０', 'ja', '1980'],
    ['１２．５', 'ja', '12.5'],
    ['\u22125', 'en', '-5'], // a real minus sign
    ['.5', 'en', '.5'],
    ['5e3', 'en', '5e3'],
    // More digits than a double holds: Number() turns these into …98 and …336.
    ['99999999999999.99', 'en', '99999999999999.99'],
    ['33.333333333333333', 'en', '33.333333333333333'],
    ['0,1234567890123456789', 'de', '0.1234567890123456789'],
    ['9'.repeat(40), 'en', '9'.repeat(40)],
  ];
  for (const [typed, locale, expected] of cases) {
    assert.equal(exactDecimal(typed, locale), expected, `${typed} (${locale})`);
    assert.notEqual(rat(exactDecimal(typed, locale)), null, typed);
  }
  for (const bad of ['', ' ', 'abc', '1.2.3', '--4', '5 apples', '0x10', '1e999', '💯', '1,2,3', null, undefined]) {
    assert.equal(exactDecimal(bad, 'en'), null, String(bad));
  }
  // Too small for a double is read as plain zero, not as a number that is "not zero" yet prints as 0.
  assert.equal(n(rat(exactDecimal('1e-400', 'en'))), 0);
  assert.equal(rat(exactDecimal('1e-400', 'en')).n, 0n);

  // …and the arithmetic then keeps every digit.
  assert.equal(fixed(percentOf(exactDecimal('50', 'en'), exactDecimal('99999999999999.99', 'en')).value, 3), '49999999999999.995');
  assert.equal(fixed(percentOf('100', '12345678901234567890.123456').value, 6), '12345678901234567890.123456');
  assert.equal(fixed(whatPercent('1', '99999999999999999999').percent, 25), '0.0000000000000000010000000');
});

test('strings: every language has its own text for every label', () => {
  const keys = Object.keys(strings.en);
  assert.ok(!keys.includes('comingSoon'));
  for (const lang of LANG_CODES) {
    assert.deepEqual(Object.keys(strings[lang]).sort(), [...keys].sort(), lang);
    for (const key of ['name', 'description', 'keywords']) assert.ok(strings[lang][key].trim(), `${lang}.${key}`);
  }
  // Sentences must differ from English everywhere else (a copy-paste check).
  for (const lang of LANG_CODES.filter((l) => l !== 'en')) {
    for (const key of keys.filter((k) => /^(q_|zero_|err|empty|h_|modeLabel|description)/.test(k))) {
      assert.notEqual(strings[lang][key], strings.en[key], `${lang}.${key} is still English`);
    }
  }
});

// --------------------------------------------------------------- browser ----

const BIDI = /[\u200e\u200f\u061c\u2066-\u2069]/g;
const text = async (page, selector) => (await page.locator(selector).innerText()).replace(BIDI, '').replace(/[\u00a0\u202f]/g, ' ').trim();
const mode = (page, value) => page.selectOption(sel('mode'), value);
async function fill(page, values) {
  for (const [key, value] of Object.entries(values)) await page.fill(box(key), value);
}
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
// Nothing the page shows may ever be one of these.
const GARBAGE = /NaN|Infinity|undefined|\bnull\b|\[object|Invalid/;
const toolText = (page) => page.locator(ROOT).innerText();

test('what is X% of Y: answers as you type, with the working shown', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto(ID);
    assert.equal(await page.locator(sel('mode')).inputValue(), 'of');
    assert.equal(await text(page, sel('question')), 'What is X% of Y?');

    // Empty: a neutral prompt, no figure, nothing to copy.
    assert.equal(await page.locator(sel('value')).isVisible(), false);
    assert.equal(await page.locator(sel('empty')).isVisible(), true);
    assert.equal(await page.locator(sel('copy')).isDisabled(), true);
    assert.equal(await page.locator(sel('clear')).isDisabled(), true);
    assert.doesNotMatch(await toolText(page), GARBAGE);

    // Half filled: the question fills in, still no figure.
    await page.fill(box('percent'), '20');
    assert.equal(await text(page, sel('label')), 'What is 20% of Y?');
    assert.equal(await page.locator(sel('value')).isVisible(), false);

    await page.fill(box('number'), '150');
    assert.equal(await text(page, sel('label')), 'What is 20% of 150?');
    assert.equal(await text(page, sel('value')), '30');
    assert.equal(await text(page, sel('formula')), '150 × 20 ÷ 100 = 30');
    assert.equal(await page.locator(sel('empty')).count(), 0);
    assert.ok(await page.locator(`${ROOT} .result .result__value`).isVisible());

    // The float-noise classic, through the whole page.
    await fill(page, { percent: '10', number: '0.3' });
    assert.equal(await text(page, sel('value')), '0.03');
    await fill(page, { percent: '8.25', number: '1,234.50' });
    assert.equal(await text(page, sel('value')), '101.84625');
    assert.equal(await text(page, sel('formula')), '1,234.5 × 8.25 ÷ 100 = 101.84625');

    // Screen readers hear one summary once typing pauses.
    await page.waitForFunction((s) => document.querySelector(s).textContent.includes('101.84625'), `${ROOT} [role="status"]`);

    await page.click(sel('clear'));
    assert.equal(await page.locator(box('percent')).inputValue(), '');
    assert.equal(await page.locator(box('number')).inputValue(), '');
    assert.equal(await page.locator(sel('value')).isVisible(), false);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('every question gives the textbook answer', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto(ID);

    await mode(page, 'what');
    assert.equal(await text(page, sel('question')), 'X is what percent of Y?');
    await fill(page, { part: '30', whole: '150' });
    assert.equal(await text(page, sel('value')), '20%');
    assert.equal(await text(page, sel('formula')), '30 ÷ 150 × 100 = 20%');
    await fill(page, { part: '1', whole: '3' });
    assert.equal(await text(page, sel('value')), '33.333333%');
    assert.equal(await text(page, sel('formula')), '1 ÷ 3 × 100 ≈ 33.333333%');
    await fill(page, { part: '0.07', whole: '1' });
    assert.equal(await text(page, sel('value')), '7%');

    await mode(page, 'change');
    await fill(page, { from: '150', to: '180' });
    assert.equal(await text(page, sel('label')), 'What is the percentage change from 150 to 180?');
    assert.equal(await text(page, sel('value')), '+20%');
    assert.equal(await text(page, sel('direction')), 'Increase');
    assert.equal(await text(page, stat('difference')), '+30');
    assert.equal(await text(page, sel('formula')), '(180 − 150) ÷ 150 × 100 = +20%');
    await fill(page, { from: '200', to: '150' });
    assert.equal(await text(page, sel('value')), '-25%');
    assert.equal(await text(page, sel('direction')), 'Decrease');
    assert.equal(await text(page, stat('difference')), '-50');
    await fill(page, { from: '80', to: '80' });
    assert.equal(await text(page, sel('value')), '0%');
    assert.equal(await text(page, sel('direction')), 'No change');
    await fill(page, { from: '-50', to: '-25' });
    assert.equal(await text(page, sel('value')), '+50%');
    assert.equal(await text(page, sel('formula')), '((-25) − (-50)) ÷ 50 × 100 = +50%');

    await mode(page, 'adjust');
    await fill(page, { number: '150', percent: '20' });
    assert.equal(await text(page, sel('question')), 'What is X increased by Y%?');
    assert.equal(await text(page, sel('label')), 'What is 150 increased by 20%?');
    assert.equal(await text(page, sel('value')), '180');
    assert.equal(await text(page, stat('amount')), '30');
    assert.equal(await text(page, stat('other')), '120');
    await page.locator(`${ROOT} .segmented__label`).nth(1).click();
    assert.equal(await text(page, sel('question')), 'What is X decreased by Y%?');
    assert.equal(await text(page, sel('value')), '120');
    assert.equal(await text(page, stat('other')), '180');
    assert.equal(await text(page, sel('formula')), '150 − 150 × 20 ÷ 100 = 120');

    await mode(page, 'whole');
    await fill(page, { part: '30', percent: '20' });
    assert.equal(await text(page, sel('label')), '30 is 20% of what number?');
    assert.equal(await text(page, sel('value')), '150');
    assert.equal(await text(page, sel('formula')), '30 ÷ 20 × 100 = 150');

    await mode(page, 'untax');
    await fill(page, { gross: '119', rate: '19' });
    assert.equal(await text(page, sel('label')), 'Price before tax');
    assert.equal(await text(page, sel('value')), '100.00');
    assert.equal(await text(page, stat('taxAmount')), '19.00');
    assert.equal(await text(page, sel('formula')), '119 ÷ (1 + 19 ÷ 100) = 100.00');
    await fill(page, { gross: '100', rate: '20' });
    assert.equal(await text(page, sel('value')), '83.33');
    assert.equal(await text(page, stat('taxAmount')), '16.67');

    assert.doesNotMatch(await toolText(page), GARBAGE);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('discount: stacked discount and tax are optional', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto(ID);
    await mode(page, 'discount');
    await fill(page, { price: '80', off: '25' });
    assert.equal(await text(page, sel('label')), 'Final price');
    assert.equal(await text(page, sel('value')), '60.00');
    assert.equal(await text(page, stat('saved')), '20.00');
    assert.equal(await page.locator(stat('totalOff')).count(), 0);
    assert.equal(await page.locator(stat('taxAmount')).count(), 0);
    assert.equal(await text(page, sel('formula')), '80 × (1 − 25 ÷ 100) = 60.00');

    await page.fill(box('off2'), '10');
    assert.equal(await text(page, sel('value')), '54.00');
    assert.equal(await text(page, stat('saved')), '26.00');
    assert.equal(await text(page, stat('totalOff')), '32.5%');

    await page.fill(box('tax'), '8');
    assert.equal(await text(page, sel('value')), '58.32');
    assert.equal(await text(page, stat('beforeTax')), '54.00');
    assert.equal(await text(page, stat('taxAmount')), '4.32');
    assert.equal(await text(page, sel('formula')), '80 × (1 − 25 ÷ 100) × (1 − 10 ÷ 100) × (1 + 8 ÷ 100) = 58.32');

    // Decimal places: 0, 2 or 3.
    await fill(page, { price: '59.99', off: '30', off2: '', tax: '' });
    assert.equal(await text(page, sel('value')), '41.99');
    assert.equal(await text(page, sel('formula')), '59.99 × (1 − 30 ÷ 100) ≈ 41.99');
    await page.selectOption(sel('decimals'), '3');
    assert.equal(await text(page, sel('value')), '41.993');
    await page.selectOption(sel('decimals'), '0');
    assert.equal(await text(page, sel('value')), '42');
    assert.equal(await text(page, stat('saved')), '18');

    // A discount over 100% is caught at the box, with a way out.
    await page.fill(box('off'), '120');
    assert.equal(await page.locator(box('off')).getAttribute('aria-invalid'), 'true');
    assert.equal(await text(page, `${ROOT} [data-error="off"]`), 'Enter a percentage from 0 to 100.');
    assert.equal(await page.locator(sel('value')).isVisible(), false);
    const describedBy = await page.locator(box('off')).getAttribute('aria-describedby');
    assert.ok(describedBy.split(' ').includes(await page.locator(`${ROOT} [data-error="off"]`).getAttribute('id')));
    await page.fill(box('off'), '100');
    assert.equal(await page.locator(box('off')).getAttribute('aria-invalid'), null);
    assert.equal(await text(page, sel('value')), '0');
    await page.fill(box('tax'), '-5');
    assert.equal(await text(page, `${ROOT} [data-error="tax"]`), 'Enter 0 or more.');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('tip and split: quick picks, people, rounding up', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto(ID);
    await mode(page, 'tip');
    assert.equal(await page.locator(box('people')).inputValue(), '1');

    // The bill alone is enough: no tip, one person.
    await page.fill(box('bill'), '84.5');
    assert.equal(await text(page, sel('label')), 'Total with tip');
    assert.equal(await text(page, sel('value')), '84.50');

    const picks = page.locator(`${ROOT} [data-tip]`);
    assert.deepEqual(await picks.allInnerTexts(), ['0%', '5%', '10%', '15%', '20%']);
    await page.click(`${ROOT} [data-tip="15"]`);
    assert.equal(await page.locator(box('tip')).inputValue(), '15');
    assert.equal(await page.locator(`${ROOT} [data-tip="15"]`).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator(`${ROOT} [data-tip="20"]`).getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator(`${ROOT} [data-tip="15"]`).getAttribute('aria-label'), 'Set the tip to 15%');
    assert.equal(await text(page, sel('value')), '97.18'); // 97.175
    assert.equal(await text(page, stat('tip')), '12.68'); // 12.675

    await page.fill(box('people'), '4');
    assert.equal(await text(page, sel('label')), 'Each person pays');
    assert.equal(await text(page, sel('value')), '24.29'); // 24.29375
    assert.equal(await text(page, stat('total')), '97.18');
    assert.equal(await text(page, sel('formula')), '(84.5 + 84.5 × 15 ÷ 100) ÷ 4 ≈ 24.29');
    assert.equal(await page.locator(stat('extra')).count(), 0);

    await page.selectOption(sel('round'), '1');
    assert.equal(await text(page, sel('value')), '25.00');
    assert.equal(await text(page, stat('collected')), '100.00');
    assert.equal(await text(page, stat('extra')), '2.83'); // 2.825
    assert.equal(await text(page, sel('note')), 'Rounded up from 24.29.');
    await page.selectOption(sel('round'), '10');
    assert.equal(await text(page, sel('value')), '30.00');

    // A typed tip that is not a quick pick leaves all of them unpressed.
    await page.selectOption(sel('round'), '0');
    await page.fill(box('tip'), '18');
    assert.equal(await page.locator(`${ROOT} [aria-pressed="true"]`).count(), 0);
    assert.equal(await text(page, sel('value')), '24.93'); // 99.71 ÷ 4 = 24.9275

    // People must be a whole number, one or more.
    for (const bad of ['0', '2.5', '-3']) {
      await page.fill(box('people'), bad);
      assert.equal(await page.locator(box('people')).getAttribute('aria-invalid'), 'true', bad);
      assert.equal(await text(page, `${ROOT} [data-error="people"]`), 'Enter a whole number of people, 1 or more.');
      assert.equal(await page.locator(sel('value')).isVisible(), false);
    }
    await page.fill(box('people'), '');
    assert.equal(await text(page, sel('value')), '99.71');

    assert.doesNotMatch(await toolText(page), GARBAGE);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('division by zero, invalid, negative and huge input are handled on purpose', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto(ID);

    await mode(page, 'what');
    await fill(page, { part: '5', whole: '0' });
    assert.equal(await text(page, sel('message')), 'Nothing can be a percentage of 0. Enter a total other than 0.');
    assert.equal(await page.locator(sel('value')).isVisible(), false);
    assert.equal(await page.locator(sel('copy')).isDisabled(), true);
    assert.doesNotMatch(await toolText(page), GARBAGE);

    await mode(page, 'change');
    await fill(page, { from: '0', to: '5' });
    assert.match(await text(page, sel('message')), /cannot be worked out from 0.*The difference is \+5\./);
    assert.equal(await page.locator(sel('value')).isVisible(), false);
    assert.doesNotMatch(await toolText(page), GARBAGE);
    await fill(page, { from: '0', to: '0' });
    assert.equal(await text(page, sel('value')), '0%');

    await mode(page, 'whole');
    await fill(page, { part: '5', percent: '0' });
    assert.match(await text(page, sel('message')), /^0% of any number is 0/);
    assert.doesNotMatch(await toolText(page), GARBAGE);

    // Not a number: said at the box, with an example; no result.
    await mode(page, 'of');
    await fill(page, { percent: 'abc', number: '150' });
    assert.equal(await page.locator(box('percent')).getAttribute('aria-invalid'), 'true');
    assert.equal(await text(page, `${ROOT} [data-error="percent"]`), 'Enter a number, for example 12.5.');
    assert.equal(await page.locator(box('number')).getAttribute('aria-invalid'), null);
    assert.equal(await page.locator(sel('value')).isVisible(), false);
    assert.equal(await text(page, sel('label')), 'What is X% of 150?');
    for (const junk of ['1.2.3', '5 apples', '--4', '1e999', '💯']) {
      await page.fill(box('percent'), junk);
      assert.equal(await page.locator(box('percent')).getAttribute('aria-invalid'), 'true', junk);
      assert.doesNotMatch(await toolText(page), GARBAGE, junk);
    }
    // The first keystroke of a negative number is not an error yet.
    await page.fill(box('percent'), '-');
    assert.equal(await page.locator(box('percent')).getAttribute('aria-invalid'), null);

    // Negative numbers.
    await fill(page, { percent: '-20', number: '150' });
    assert.equal(await text(page, sel('value')), '-30');
    assert.equal(await text(page, sel('formula')), '150 × (-20) ÷ 100 = -30');
    await fill(page, { percent: '-20', number: '-150' });
    assert.equal(await text(page, sel('value')), '30');

    // Signs and symbols people type along with the number.
    await fill(page, { percent: '15%', number: '$80' });
    assert.equal(await text(page, sel('value')), '12');
    await fill(page, { percent: ' 15 % ', number: '80 €' });
    assert.equal(await text(page, sel('value')), '12');

    // Huge and tiny numbers stay readable.
    await fill(page, { percent: '50', number: '123456789012' });
    assert.equal(await text(page, sel('value')), '61,728,394,506');
    await fill(page, { percent: '1e300', number: '1e300' });
    assert.equal(await text(page, sel('value')), '1 × 10⁵⁹⁸');
    await fill(page, { percent: '0.0001', number: '0.0001' });
    assert.equal(await text(page, sel('value')), '1 × 10⁻¹⁰');
    await fill(page, { percent: '10', number: '0.00005' });
    assert.equal(await text(page, sel('value')), '0.000005');
    // A very long entry is capped at the box and still gives a readable answer.
    await page.locator(box('number')).fill('');
    await page.locator(box('number')).pressSequentially('9'.repeat(60));
    assert.equal((await page.locator(box('number')).inputValue()).length, 40);
    assert.equal(await text(page, sel('value')), '1 × 10³⁹');
    assert.doesNotMatch(await toolText(page), GARBAGE);
    assert.equal(await sideways(page), 0);

    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('numbers are read and written the way each language writes them', async () => {
  // German: decimal comma, grouping dot, "20 %".
  let site = await open({ lang: 'de' });
  try {
    const { page } = site;
    await site.goto(ID);
    await fill(page, { percent: '12,5', number: '1.234,5' });
    assert.equal(await text(page, sel('label')), 'Wie viel sind 12,5 % von 1.234,5?');
    assert.equal(await text(page, sel('value')), '154,3125');
    await fill(page, { percent: '1.5', number: '200' }); // a dot still works
    assert.equal(await text(page, sel('value')), '3');
    await mode(page, 'what');
    await fill(page, { part: '1', whole: '3' });
    assert.equal(await text(page, sel('value')), '33,333333 %');
    await mode(page, 'discount');
    await fill(page, { price: '1999,99', off: '15' });
    assert.equal(await text(page, sel('value')), '1.699,99'); // 1699.9915
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }

  // French: "20 %", narrow spaces between thousands.
  site = await open({ lang: 'fr' });
  try {
    const { page } = site;
    await site.goto(ID);
    await fill(page, { percent: '2,5', number: '1 000 000' });
    assert.equal(await text(page, sel('label')), 'Combien font 2,5 % de 1 000 000 ?');
    assert.equal(await text(page, sel('value')), '25 000');
    await mode(page, 'change');
    await fill(page, { from: '80', to: '100' });
    assert.equal(await text(page, sel('value')), '+25 %');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }

  // Japanese: full-width digits from an IME; prices default to no decimals.
  site = await open({ lang: 'ja' });
  try {
    const { page } = site;
    await site.goto(ID);
    await fill(page, { percent: '２０', number: '１５０' });
    assert.equal(await text(page, sel('label')), '150の20%はいくつ？');
    assert.equal(await text(page, sel('value')), '30');
    await mode(page, 'discount');
    await fill(page, { price: '１，９８０', off: '３０' });
    assert.equal(await text(page, sel('value')), '1,386');
    assert.equal(await text(page, stat('saved')), '594');
    await mode(page, 'untax');
    await fill(page, { gross: '1100', rate: '10' });
    assert.equal(await text(page, sel('value')), '1,000');
    assert.equal(await page.locator(sel('decimals')).inputValue(), '0');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }

  // Arabic: right-to-left page, Arabic-Indic digits accepted, figures stay
  // left-to-right.
  site = await open({ lang: 'ar' });
  try {
    const { page } = site;
    await site.goto(ID);
    assert.equal(await page.evaluate(() => document.documentElement.dir), 'rtl');
    await fill(page, { percent: '٢٠', number: '١٥٠' });
    assert.equal(await text(page, sel('value')), '30');
    assert.equal(await text(page, sel('formula')), '150 × 20 ÷ 100 = 30');
    await mode(page, 'change');
    await fill(page, { from: '٢٠٠', to: '١٥٠' });
    assert.equal(await text(page, sel('value')), '-25%');
    assert.equal(await text(page, sel('direction')), strings.ar.dir_decrease);
    assert.equal(await text(page, stat('difference')), '-50');
    for (const role of ['value', 'formula']) {
      assert.equal(await page.locator(sel(role)).evaluate((el) => getComputedStyle(el).direction), 'ltr', role);
    }
    // The figure sits at the start of the line, which is the right-hand side.
    const [valueBox, panelBox] = await Promise.all([page.locator(sel('value')).boundingBox(), page.locator(sel('result')).boundingBox()]);
    assert.ok(valueBox.x + valueBox.width / 2 > panelBox.x + panelBox.width / 2);
    await mode(page, 'tip');
    await fill(page, { bill: '٨٤٫٥', tip: '١٥', people: '٤' });
    assert.equal(await text(page, sel('value')), '24.29');
    // The comma an Arabic keyboard types (،) and the Arabic percent sign.
    await fill(page, { bill: '٨٤،٥', tip: '١٥٪' });
    assert.equal(await page.locator(`${ROOT} [aria-invalid="true"]`).count(), 0);
    assert.equal(await text(page, sel('value')), '24.29');
    assert.equal(await page.locator(`${ROOT} [data-tip="15"]`).getAttribute('aria-pressed'), 'true');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }

  // Hindi: Devanagari digits accepted, lakh grouping on output.
  site = await open({ lang: 'hi' });
  try {
    const { page } = site;
    await site.goto(ID);
    await fill(page, { percent: '१८', number: '२५००००' });
    assert.equal(await text(page, sel('value')), '45,000');
    await fill(page, { percent: '50', number: '2500000' });
    assert.equal(await text(page, sel('value')), '12,50,000');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('copy puts the plain number on the clipboard', async () => {
  const site = await open({ contextOptions: { permissions: ['clipboard-read', 'clipboard-write'] } });
  try {
    const { page } = site;
    const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
    await site.goto(ID);
    await fill(page, { percent: '50', number: '2,469,000.5' });
    assert.equal(await text(page, sel('value')), '1,234,500.25');
    await page.click(sel('copy'));
    assert.equal(await clipboard(), '1234500.25'); // no thousands separators

    await mode(page, 'change');
    await fill(page, { from: '200', to: '150' });
    await page.click(sel('copy'));
    assert.equal(await clipboard(), '-25'); // no percent sign

    await mode(page, 'discount');
    await fill(page, { price: '80', off: '25' });
    await page.click(sel('copy'));
    assert.equal(await clipboard(), '60.00');
    assert.equal(await page.locator(sel('copy')).getAttribute('aria-label'), 'Copy the answer');

    await page.selectOption('#lang-select', 'de');
    await page.waitForSelector(sel('value'));
    await mode(page, 'what');
    await fill(page, { part: '1', whole: '3' });
    await page.click(sel('copy'));
    assert.equal(await clipboard(), '33,333333'); // the decimal mark the language uses
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('what you entered survives a language switch and a reload', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto(ID);
    await fill(page, { percent: '1.5', number: '1,200' });
    assert.equal(await text(page, sel('value')), '18');
    await mode(page, 'tip');
    await fill(page, { bill: '84.50', tip: '15', people: '4' });
    await page.selectOption(sel('round'), '1');
    await page.selectOption(sel('decimals'), '3');
    await mode(page, 'adjust');
    await fill(page, { number: '150', percent: '20' });
    await page.locator(`${ROOT} .segmented__label`).nth(1).click();
    assert.equal(await text(page, sel('value')), '120');

    // English → German: "1.5" would read as 1.5 but "1,200" as 1.2, so both
    // are rewritten the German way and keep their value.
    await page.selectOption('#lang-select', 'de');
    await page.waitForFunction((s) => document.querySelector(s)?.textContent.includes('minus'), sel('question'));
    assert.equal(await page.locator(sel('mode')).inputValue(), 'adjust');
    assert.equal(await text(page, sel('question')), 'Wie viel ist X minus Y %?');
    assert.equal(await text(page, sel('value')), '120');
    await mode(page, 'of');
    assert.equal(await page.locator(box('percent')).inputValue(), '1,5');
    assert.equal(await page.locator(box('number')).inputValue(), '1200');
    assert.equal(await text(page, sel('value')), '18');
    await mode(page, 'tip');
    assert.equal(await page.locator(box('bill')).inputValue(), '84,50'); // the digits typed, cents and all
    assert.equal(await page.locator(sel('round')).inputValue(), '1');
    assert.equal(await page.locator(sel('decimals')).inputValue(), '3');
    assert.equal(await text(page, sel('value')), '25,000');

    // German → Japanese → reload: still there.
    await page.selectOption('#lang-select', 'ja');
    await page.waitForFunction((s) => document.querySelector(s)?.textContent.includes('1人'), sel('question'));
    assert.equal(await page.locator(box('bill')).inputValue(), '84.50');
    assert.equal(await text(page, sel('value')), '25.000');
    await page.reload();
    await page.waitForSelector(sel('value'));
    assert.equal(await page.locator(sel('mode')).inputValue(), 'tip');
    assert.equal(await page.locator(box('people')).inputValue(), '4');
    assert.equal(await text(page, sel('value')), '25.000');

    // Clearing one question leaves the others alone.
    await page.click(sel('clear'));
    assert.equal(await page.locator(box('bill')).inputValue(), '');
    assert.equal(await page.locator(box('people')).inputValue(), '1');
    await mode(page, 'of');
    assert.equal(await text(page, sel('value')), '18');

    // Damaged saved state is ignored rather than breaking the page.
    await page.evaluate(() => localStorage.setItem('benri:percentage-calculator:state', '{"mode":"nope","values":{"of":{"percent":42,"number":null}},"decimals":"x","locale":"??"}'));
    await page.reload();
    await page.waitForSelector(sel('question'));
    assert.equal(await page.locator(sel('mode')).inputValue(), 'of');
    assert.equal(await page.locator(box('percent')).inputValue(), '');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

const SAMPLE = {
  of: { percent: '12.5', number: '1234567.89' },
  what: { part: '1', whole: '3' },
  change: { from: '200', to: '150' },
  adjust: { number: '1234567.89', percent: '17.5' },
  discount: { price: '1234567.89', off: '25', off2: '10', tax: '19' },
  tip: { bill: '1234567.89', tip: '15', people: '7' },
  whole: { part: '1234567.89', percent: '17.5' },
  untax: { gross: '1234567.89', rate: '19' },
};

test('all ten languages: every question mounts clean and fits a 320 px phone', async () => {
  for (const lang of LANG_CODES) {
    const site = await open({ lang, viewport: { width: 320, height: 640 } });
    try {
      const { page } = site;
      await site.goto(ID);
      const s = strings[lang];
      assert.equal(await page.locator(`label[for="${await page.locator(sel('mode')).getAttribute('id')}"]`).innerText(), s.modeLabel, lang);
      assert.equal((await page.locator(sel('empty')).innerText()).trim(), s.empty, lang);

      for (const [m, values] of Object.entries(SAMPLE)) {
        await mode(page, m);
        assert.equal(await sideways(page), 0, `${lang} ${m}: sideways scroll when empty`);
        await fill(page, values);
        if (m === 'tip') await page.selectOption(sel('round'), '1000');
        assert.ok(await page.locator(sel('value')).isVisible(), `${lang} ${m}: no answer`);
        assert.equal(await page.locator(`${ROOT} [aria-invalid="true"]`).count(), 0, `${lang} ${m}`);
        assert.equal(await sideways(page), 0, `${lang} ${m}: sideways scroll`);
        const shown = await toolText(page);
        assert.doesNotMatch(shown, GARBAGE, `${lang} ${m}`);
        // A string key that leaked through instead of its translation.
        assert.doesNotMatch(shown, /\b(?:[mqfhrs]|dir|act|zero)_[a-zA-Z0-9]+\b|\{\w+\}/, `${lang} ${m}`);
        // Error text, too, comes out in the language.
        const first = Object.keys(values)[0];
        await page.fill(box(first), 'x');
        assert.equal((await page.locator(`${ROOT} [data-error="${first}"]`).innerText()).replace(BIDI, ''), s.errNumber.replace('{example}', await page.evaluate((l) => new Intl.NumberFormat(l).format(12.5), lang === 'zh' ? 'zh-Hans' : lang === 'ar' ? 'ar-u-nu-latn' : lang)), `${lang} ${m}`);
        assert.equal(await sideways(page), 0, `${lang} ${m}: sideways scroll with an error`);
      }

      // Nothing in a drop-down is cut off, and everything tappable is big enough.
      await mode(page, 'tip');
      await fill(page, SAMPLE.tip);
      const { clipped, small } = await page.evaluate((root) => {
        const clipped = [];
        const ctx = document.createElement('canvas').getContext('2d');
        for (const el of document.querySelectorAll(`${root} select`)) {
          const cs = getComputedStyle(el);
          const room = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
          ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
          for (const o of el.options) if (ctx.measureText(o.textContent).width > room) clipped.push(o.textContent);
        }
        const small = [];
        for (const el of document.querySelectorAll(`${root} input, ${root} select, ${root} button`)) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && (r.height < 44 || r.width < 44)) small.push(`${el.tagName} ${Math.round(r.width)}×${Math.round(r.height)}`);
        }
        return { clipped, small };
      }, ROOT);
      assert.deepEqual(clipped, [], `${lang}: drop-down text cut off`);
      assert.deepEqual(small, [], `${lang}: touch targets under 44 px`);

      assert.deepEqual(site.errors, [], lang);
    } finally {
      await site.close();
    }
  }
});

test('keyboard only: pick a question, fill it in, reach the answer', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto(ID);
    await page.locator(sel('mode')).focus();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.field), 'percent');
    await page.keyboard.type('20');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.field), 'number');
    await page.keyboard.type('150');
    assert.equal(await text(page, sel('value')), '30');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.role), 'clear');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.role), 'copy');
    // Every box has a visible label wired to it.
    const unlabelled = await page.evaluate((root) => [...document.querySelectorAll(`${root} input, ${root} select`)].filter((el) => !(el.labels && el.labels.length && el.labels[0].textContent.trim())).length, ROOT);
    assert.equal(unlabelled, 0);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

// ------------------------------------------------- found in review ----------

test('long numbers keep every digit typed, in the question, the answer and across languages', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto(ID);
    // Sixteen significant digits: a double reads this as …999.98.
    await fill(page, { percent: '50', number: '99999999999999.99' });
    assert.equal(await text(page, sel('label')), 'What is 50% of 99,999,999,999,999.99?');
    assert.equal(await text(page, sel('value')), '49,999,999,999,999.995');
    assert.equal(await text(page, sel('formula')), '99,999,999,999,999.99 × 50 ÷ 100 = 49,999,999,999,999.995');
    await fill(page, { percent: '33.333333333333333', number: '300' });
    assert.equal(await text(page, sel('label')), 'What is 33.333333333333333% of 300?');
    // 99.999999999999999: to six decimals that is 100, and it is marked as rounded.
    assert.equal(await text(page, sel('value')), '100');
    assert.equal(await text(page, sel('formula')), '300 × 33.333333333333333 ÷ 100 ≈ 100');

    // A language with a decimal comma rewrites the boxes without losing digits.
    await fill(page, { percent: '50', number: '99999999999999.99' });
    await page.selectOption('#lang-select', 'de');
    await page.waitForFunction((s) => document.querySelector(s)?.textContent.includes('von'), sel('question'));
    assert.equal(await page.locator(box('number')).inputValue(), '99999999999999,99');
    assert.equal(await text(page, sel('value')), '49.999.999.999.999,995');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('in the working, numbers written as m × 10ⁿ are bracketed', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto(ID);
    // Without brackets this would read as (1 ÷ 2) × 10⁻⁷ × 100, a different sum.
    await mode(page, 'what');
    await fill(page, { part: '1', whole: '0.0000002' });
    assert.equal(await text(page, sel('value')), '500,000,000%');
    assert.equal(await text(page, sel('formula')), '1 ÷ (2 × 10⁻⁷) × 100 = 500,000,000%');
    await mode(page, 'change');
    await fill(page, { from: '-2e20', to: '2e20' });
    assert.equal(await text(page, sel('value')), '+200%');
    assert.equal(await text(page, sel('formula')), '((2 × 10²⁰) − (-2 × 10²⁰)) ÷ (2 × 10²⁰) × 100 = +200%');
    await mode(page, 'tip');
    await fill(page, { bill: '5e16', tip: '', people: '2e15' });
    assert.equal(await text(page, sel('value')), '25.00');
    assert.equal(await text(page, sel('formula')), '(5 × 10¹⁶) ÷ (2 × 10¹⁵) = 25.00');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('a damaged saved language tag cannot stop the tool from opening', async () => {
  // German has a decimal comma, so saved numbers are re-read in the saved language.
  const site = await open({ lang: 'de' });
  try {
    const { page } = site;
    await site.goto(ID);
    for (const locale of ['"??"', '"x"', '5', 'null', '"en-"', '{"a":1}']) {
      await page.evaluate((l) => localStorage.setItem('benri:percentage-calculator:state', `{"mode":"of","values":{"of":{"percent":"1,5","number":"200"}},"locale":${l}}`), locale);
      await page.reload();
      await page.waitForSelector(sel('question'));
      assert.equal(await page.locator(box('percent')).inputValue(), '1,5', locale);
      assert.equal(await text(page, sel('value')), '3', locale);
    }
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('figures beside the answer never break in the middle of a number', async () => {
  const oneLine = (page) => page.evaluate((root) => [...document.querySelectorAll(`${root} [data-stat] > span`)].filter((s) => s.getClientRects().length !== 1).map((s) => s.textContent), ROOT);
  for (const [lang, width] of [['en', 360], ['en', 390], ['ar', 360], ['ko', 360], ['en', 1280]]) {
    const site = await open({ lang, viewport: { width, height: 740 } });
    try {
      const { page } = site;
      await site.goto(ID);
      await mode(page, 'tip');
      await fill(page, { bill: '12345.67', tip: '15', people: '3' });
      await page.selectOption(sel('round'), '1');
      assert.equal(await page.locator(`${ROOT} [data-stat]`).count(), 4);
      assert.deepEqual(await oneLine(page), [], `${lang} ${width}: five-figure bill`);
      await fill(page, { bill: '1234567.89' });
      assert.deepEqual(await oneLine(page), [], `${lang} ${width}: seven-figure bill`);
      await mode(page, 'adjust');
      await fill(page, { number: '-1234.5', percent: '17.5' });
      assert.deepEqual(await oneLine(page), [], `${lang} ${width}: negative with decimals`);
      // Short figures keep the full size.
      await fill(page, { number: '150', percent: '20' });
      assert.equal(await page.locator(stat('amount')).evaluate((el) => el.style.fontSize), '');
      assert.equal(await sideways(page), 0);
      assert.deepEqual(site.errors, []);
    } finally {
      await site.close();
    }
  }
  // Turning the phone: the figures are fitted again for the new width.
  const site = await open({ viewport: { width: 740, height: 360 } });
  try {
    const { page } = site;
    await site.goto(ID);
    await mode(page, 'tip');
    await fill(page, { bill: '12345.67', tip: '15', people: '3' });
    await page.selectOption(sel('round'), '1');
    await page.setViewportSize({ width: 360, height: 740 });
    await page.waitForFunction((root) => [...document.querySelectorAll(`${root} [data-stat] > span`)].every((s) => s.getClientRects().length === 1), ROOT);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('Japanese and Korean: prices have no decimals until one is typed with them', async () => {
  for (const lang of ['ja', 'ko']) {
    const site = await open({ lang });
    try {
      const { page } = site;
      await site.goto(ID);
      await mode(page, 'tip');
      await fill(page, { bill: '8450', tip: '15', people: '4' });
      assert.equal(await page.locator(sel('decimals')).inputValue(), '0');
      assert.equal(await text(page, sel('value')), '2,429'); // 9717.5 ÷ 4 = 2429.375
      // A bill with cents is not in yen or won: show the cents.
      await fill(page, { bill: '84.50' });
      assert.equal(await page.locator(sel('decimals')).inputValue(), '2');
      assert.equal(await text(page, sel('value')), '24.29');
      assert.equal(await text(page, stat('tip')), '12.68');
      await fill(page, { bill: '84' });
      assert.equal(await page.locator(sel('decimals')).inputValue(), '0');
      assert.equal(await text(page, stat('tip')), '13'); // 12.6
      // Once the person chooses, the choice stays, whatever is typed.
      await page.selectOption(sel('decimals'), '0');
      await fill(page, { bill: '84.50' });
      assert.equal(await page.locator(sel('decimals')).inputValue(), '0');
      assert.equal(await text(page, stat('tip')), '13'); // 12.675
      await page.reload();
      await page.waitForSelector(sel('value'));
      assert.equal(await page.locator(sel('decimals')).inputValue(), '0');
      assert.deepEqual(site.errors, []);
    } finally {
      await site.close();
    }
  }
  // Everywhere else money starts at two decimals.
  const site = await open({ lang: 'hi' });
  try {
    await site.goto(ID);
    await mode(site.page, 'untax');
    await fill(site.page, { gross: '590', rate: '18' });
    assert.equal(await site.page.locator(sel('decimals')).inputValue(), '2');
    assert.equal(await text(site.page, sel('value')), '500.00');
  } finally {
    await site.close();
  }
});

test('screen readers hear the answer with its direction, or what is wrong', async () => {
  const site = await open();
  try {
    const { page } = site;
    const heard = (wanted) => page.waitForFunction(([s, w]) => document.querySelector(s).textContent === w, [`${ROOT} [role="status"]`, wanted]);
    await site.goto(ID);
    await mode(page, 'change');
    await fill(page, { from: '200', to: '150' });
    await heard('What is the percentage change from 200 to 150? -25% Decrease');
    await mode(page, 'discount');
    await fill(page, { price: '80', off: '25', tax: 'x' });
    await page.locator(box('off')).fill('120');
    // Two boxes are wrong; the one being typed in is the one read out.
    await heard('Enter a percentage from 0 to 100.');
    await page.locator(box('off')).fill('25');
    await heard('Enter a number, for example 12.5.');
    await page.locator(box('tax')).fill('');
    await heard('Final price 60.00');
    await mode(page, 'whole');
    await fill(page, { part: '0', percent: '0' });
    await heard('0% of any number is 0, so the number cannot be worked out. Enter a percentage other than 0.');
    // Exactly one polite live region, and it is not the visible result (which changes on every key).
    assert.equal(await page.locator(`${ROOT} [role="status"], ${ROOT} [aria-live]`).count(), 1);

    // Coming back to remembered numbers shows the answer without reading it out unasked…
    await fill(page, { part: '30', percent: '20' });
    await heard('30 is 20% of what number? 150');
    await page.reload();
    await page.waitForSelector(sel('value'));
    assert.equal(await text(page, sel('value')), '150');
    await page.waitForTimeout(1100);
    assert.equal(await page.locator(`${ROOT} [role="status"]`).textContent(), '');
    // …until something is changed.
    await page.locator(box('percent')).fill('10');
    await heard('30 is 10% of what number? 300');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('every control has a name and is big enough to tap, in every question', async () => {
  for (const [lang, width] of [['en', 360], ['de', 320], ['ar', 360]]) {
    const site = await open({ lang, viewport: { width, height: 740 } });
    try {
      const { page } = site;
      await site.goto(ID);
      for (const m of Object.keys(SAMPLE)) {
        await mode(page, m);
        await fill(page, SAMPLE[m]);
        const problems = await page.evaluate((root) => {
          const out = [];
          // What the finger lands on: for the increase/decrease choice that is the label, not the hidden radio.
          for (const el of document.querySelectorAll(`${root} input:not([type="radio"]), ${root} select, ${root} button, ${root} input[type="radio"] + label`)) {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && (r.height < 44 || r.width < 44)) out.push(`small: ${el.tagName} ${el.textContent.trim()} ${Math.round(r.width)}×${Math.round(r.height)}`);
          }
          for (const el of document.querySelectorAll(`${root} input, ${root} select, ${root} button`)) {
            const name = el.getAttribute('aria-label') || (el.labels && [...el.labels].map((l) => l.textContent.trim()).join(' ')) || el.textContent.trim();
            if (!name) out.push(`unnamed: ${el.outerHTML.slice(0, 80)}`);
          }
          const fieldset = document.querySelector(`${root} fieldset`);
          if (fieldset && !fieldset.querySelector('legend')?.textContent.trim()) out.push('choice without a legend');
          return out;
        }, ROOT);
        assert.deepEqual(problems, [], `${lang} ${width} ${m}`);
      }
      assert.deepEqual(site.errors, []);
    } finally {
      await site.close();
    }
  }
});

test('leaving and coming back leaves one clean copy and what was typed', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto(ID);
    await mode(page, 'discount');
    await fill(page, { price: '80', off: '25' });
    for (let i = 0; i < 4; i += 1) {
      await page.evaluate(() => {
        location.hash = '#/';
      });
      await page.waitForSelector('#tool-tray a');
      await page.evaluate((id) => {
        location.hash = `#/${id}`;
      }, ID);
      await page.waitForSelector(sel('value'));
    }
    assert.equal(await page.locator(ROOT).count(), 1);
    assert.equal(await page.locator(`${ROOT} .panel`).count(), 2);
    assert.equal(await page.locator(`${ROOT} [role="status"]`).count(), 1);
    assert.equal(await text(page, sel('value')), '60.00');
    // Only this tool's own state and the language are kept.
    const keys = await page.evaluate(() => Object.keys(localStorage).sort());
    assert.deepEqual(keys.filter((k) => k !== 'benri:lang' && k !== 'benri:theme'), ['benri:percentage-calculator:state']);
    await page.waitForTimeout(900); // a pending announcement from a closed copy must not throw
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('assistive technology finds every control by role and name', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto(ID);
    const tool = page.locator(ROOT);
    const one = async (locator, what) => assert.equal(await locator.count(), 1, what);

    await one(tool.getByRole('combobox', { name: 'What do you want to work out?' }), 'question picker');
    await one(tool.getByRole('heading', { level: 2, name: 'What is X% of Y?' }), 'question heading');
    assert.equal(await page.getByRole('heading', { level: 1 }).count(), 1);
    await one(tool.getByRole('group', { name: 'What is X% of Y?' }), 'boxes grouped under the question');
    await one(tool.getByRole('textbox', { name: 'Percentage (X)' }), 'percentage box');
    await one(tool.getByRole('textbox', { name: 'Number (Y)' }), 'number box');
    await one(tool.getByRole('region', { name: 'Answer' }), 'answer region');
    await one(tool.getByRole('status'), 'status');
    assert.equal(await tool.locator('input[type="number"]').count(), 0);

    await mode(page, 'adjust');
    await one(tool.getByRole('group', { name: 'Increase or decrease' }), 'choice group');
    await one(tool.getByRole('radio', { name: 'Increase', exact: true, checked: true }), 'increase');
    await one(tool.getByRole('radio', { name: 'Decrease', exact: true, checked: false }), 'decrease');
    await fill(page, { number: '150', percent: '20' });
    await one(tool.getByRole('button', { name: 'Copy the answer' }), 'copy');
    await one(tool.getByRole('button', { name: 'Clear' }), 'clear');
    // Arrow keys move the choice, as for any radio group.
    await tool.getByRole('radio', { name: 'Increase', exact: true }).focus();
    await page.keyboard.press('ArrowRight');
    await one(tool.getByRole('radio', { name: 'Decrease', exact: true, checked: true }), 'decrease chosen by keyboard');
    assert.equal(await text(page, sel('value')), '120');

    await mode(page, 'tip');
    await fill(page, { bill: '50' });
    await one(tool.getByRole('group', { name: 'Common tips' }), 'quick picks group');
    await tool.getByRole('button', { name: 'Set the tip to 20%' }).focus();
    await page.keyboard.press('Space');
    await one(tool.getByRole('button', { name: 'Set the tip to 20%', pressed: true }), 'pressed quick pick');
    assert.equal(await tool.getByRole('button', { pressed: true }).count(), 1);
    assert.equal(await text(page, sel('value')), '60.00');
    await one(tool.getByRole('textbox', { name: 'People' }), 'people');
    await one(tool.getByRole('combobox', { name: 'Round each share up' }), 'rounding');
    await one(tool.getByRole('combobox', { name: 'Decimal places' }), 'decimals');

    // A wrong entry is marked on the box and described by the message beside it; the hint stays.
    await mode(page, 'discount');
    await fill(page, { price: '80', off: '25', off2: '150' });
    const extra = tool.getByRole('textbox', { name: 'Extra discount (%)' });
    assert.equal(await extra.getAttribute('aria-invalid'), 'true');
    const described = await extra.evaluate((el) => el.getAttribute('aria-describedby').split(' ').map((id) => document.getElementById(id).textContent).join(' | '));
    assert.equal(described, 'Optional. Taken off the already reduced price. | Enter a percentage from 0 to 100.');
    assert.equal(await tool.getByRole('textbox', { name: 'Discount (%)', exact: true }).getAttribute('aria-invalid'), null);

    // In a left-to-right language the sentences carry no invisible direction marks,
    // so names match what is seen; in Arabic the marks stay, to keep numbers in order.
    const marks = /[\u2066-\u2069\u200e\u200f\u061c]/;
    const raw = () => page.locator(ROOT).evaluate((el) => el.textContent);
    assert.doesNotMatch(await raw(), marks);
    assert.deepEqual(site.errors, []);

    const arabic = await open({ lang: 'ar' });
    try {
      await arabic.goto(ID);
      await arabic.page.selectOption(sel('mode'), 'of');
      assert.match(await arabic.page.locator(sel('question')).evaluate((el) => el.textContent), /\u2066.*\u2069/);
      assert.deepEqual(arabic.errors, []);
    } finally {
      await arabic.close();
    }
  } finally {
    await site.close();
  }
});
