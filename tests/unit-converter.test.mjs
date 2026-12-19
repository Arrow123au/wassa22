import { test } from 'node:test';
import assert from 'node:assert/strict';
import { open, LANG_CODES } from './helpers.mjs';
import { CATEGORIES, convert, convertRational, toRational, toDecimal, canonical } from '../tools/unit-converter/tool.js';
import strings from '../tools/unit-converter/strings.js';

const ID = 'unit-converter';
const sel = (role) => `#tool-${ID} [data-role="${role}"]`;
const row = (unit) => `#tool-${ID} li[data-unit="${unit}"] [data-role="row-value"]`;

// ------------------------------------------------------------ pure logic ----

test('conversions match published values', () => {
  // [category, from, to, value, expected] — expected values come from the
  // defining standards (NIST SP 811, the international yard and pound
  // agreement, the UK Weights and Measures Act, IEC 80000-13) and from
  // hand-worked arithmetic. Values that end within 13 significant digits are
  // expected in full; the rest are rounded to ten significant digits.
  const cases = [
    ['length', 'in', 'cm', 1, '2.54'],
    ['length', 'ft', 'm', 1, '0.3048'],
    ['length', 'mi', 'km', 1, '1.609344'],
    ['length', 'km', 'mi', 1, '0.6213711922'],
    ['length', 'nmi', 'km', 1, '1.852'],
    ['length', 'm', 'ft', 1, '3.280839895'],
    ['length', 'cm', 'in', 170, '66.92913386'],
    ['length', 'li', 'km', 2, '1'],
    ['length', 'chi', 'cm', 3, '100'],
    ['mass', 'lb', 'kg', 1, '0.45359237'],
    ['mass', 'kg', 'lb', 1, '2.204622622'],
    ['mass', 'oz', 'g', 1, '28.349523125'],
    ['mass', 'st', 'kg', 1, '6.35029318'],
    ['mass', 'ston', 'kg', 1, '907.18474'],
    ['mass', 'lton', 'kg', 1, '1016.0469088'],
    ['mass', 't', 'ston', 1, '1.102311311'],
    ['mass', 'ozt', 'g', 1, '31.1034768'],
    ['mass', 'ct', 'mg', 1, '200'],
    ['mass', 'jin', 'g', 1, '500'],
    ['mass', 'liang', 'g', 1, '50'],
    ['mass', 'tola', 'g', 1, '11.6638038'],
    ['mass', 'momme', 'g', 1, '3.75'],
    ['mass', 'q', 'kg', 1, '100'],
    ['temperature', 'c', 'f', 100, '212'],
    ['temperature', 'c', 'f', 0, '32'],
    ['temperature', 'c', 'f', -40, '-40'],
    ['temperature', 'f', 'c', 98.6, '37'],
    ['temperature', 'f', 'c', 0, '-17.77777778'],
    ['temperature', 'c', 'k', 0, '273.15'],
    ['temperature', 'k', 'c', 0, '-273.15'],
    ['temperature', 'k', 'f', 0, '-459.67'],
    ['temperature', 'f', 'k', 32, '273.15'],
    ['area', 'ac', 'm2', 1, '4046.8564224'],
    ['area', 'ha', 'ac', 1, '2.471053815'],
    ['area', 'ft2', 'm2', 1, '0.09290304'],
    ['area', 'm2', 'ft2', 1, '10.76391042'],
    ['area', 'tsubo', 'm2', 1, '3.305785124'],
    ['area', 'pyeong', 'm2', 30, '99.17355372'],
    ['area', 'jo', 'm2', 6, '9.72'],
    ['area', 'mu', 'm2', 3, '2000'],
    ['area', 'dunam', 'ha', 10, '1'],
    ['volume', 'usgal', 'l', 1, '3.785411784'],
    ['volume', 'ukgal', 'l', 1, '4.54609'],
    ['volume', 'ukgal', 'usgal', 1, '1.200949926'],
    ['volume', 'usfloz', 'ml', 1, '29.5735295625'],
    ['volume', 'ukfloz', 'ml', 1, '28.4130625'],
    ['volume', 'ukpt', 'ml', 1, '568.26125'],
    ['volume', 'uspt', 'ml', 1, '473.176473'],
    ['volume', 'uscup', 'ml', 1, '236.5882365'],
    ['volume', 'cup', 'ml', 1, '250'],
    ['volume', 'tbsp', 'tsp', 1, '3'],
    ['volume', 'ft3', 'l', 1, '28.316846592'],
    ['volume', 'go', 'ml', 1, '180.3906837'],
    ['volume', 'm3', 'l', 1, '1000'],
    ['speed', 'kmh', 'mph', 100, '62.13711922'],
    ['speed', 'mph', 'kmh', 60, '96.56064'],
    ['speed', 'kn', 'kmh', 1, '1.852'],
    ['speed', 'mps', 'kmh', 1, '3.6'],
    ['speed', 'fps', 'mps', 1, '0.3048'],
    ['time', 'd', 's', 1, '86400'],
    ['time', 'wk', 'h', 1, '168'],
    ['time', 'yr', 'h', 1, '8760'],
    ['time', 'yr', 'mo', 1, '12'],
    ['time', 'h', 'min', 1.5, '90'],
    ['time', 'ms', 'usec', 1, '1000'],
    ['digital', 'byte', 'bit', 1, '8'],
    ['digital', 'kb', 'byte', 1, '1000'],
    ['digital', 'kib', 'byte', 1, '1024'],
    ['digital', 'gib', 'byte', 1, '1073741824'],
    ['digital', 'gb', 'gib', 1, '0.9313225746'],
    ['digital', 'tib', 'bit', 1, '8796093022208'],
    ['digital', 'pib', 'bit', 1, '9007199254740992'],
    ['digital', 'mbit', 'mb', 100, '12.5'],
    ['digital', 'tb', 'tib', 1, '0.9094947018'],
    ['energy', 'kcal', 'kj', 1, '4.184'],
    ['energy', 'kwh', 'mj', 1, '3.6'],
    ['energy', 'btu', 'j', 1, '1055.05585262'],
    ['energy', 'kwh', 'kcal', 1, '860.4206501'],
    ['pressure', 'atm', 'pa', 1, '101325'],
    ['pressure', 'bar', 'psi', 1, '14.50377377'],
    ['pressure', 'psi', 'kpa', 1, '6.894757293'],
    ['pressure', 'atm', 'psi', 1, '14.69594878'],
    ['pressure', 'mmhg', 'pa', 1, '133.322387415'],
    ['pressure', 'kgfcm2', 'kpa', 1, '98.0665'],
    ['pressure', 'hpa', 'mbar', 1013.25, '1013.25'],
    ['pressure', 'inhg', 'hpa', 29.92, '1013.207481'],
    ['fuel', 'l100', 'kml', 5, '20'],
    ['fuel', 'kml', 'l100', 12.5, '8'],
    ['fuel', 'mpgus', 'l100', 30, '7.840486111'],
    ['fuel', 'l100', 'mpgus', 5, '47.04291667'],
    ['fuel', 'l100', 'mpguk', 5, '56.49618727'],
    ['fuel', 'mpgus', 'kml', 1, '0.4251437074'],
    ['fuel', 'mpguk', 'mpgus', 1, '0.8326741846'],
  ];
  for (const [cat, from, to, value, expected] of cases) {
    assert.equal(convert(cat, from, to, value), expected, `${value} ${from} -> ${to}`);
  }
});

test('whole-number relations between customary units hold exactly', () => {
  const cases = [
    ['length', 'ft', 'in', 1, '12'],
    ['length', 'yd', 'ft', 1, '3'],
    ['length', 'mi', 'ft', 1, '5280'],
    ['length', 'mi', 'yd', 1, '1760'],
    ['mass', 'lb', 'oz', 1, '16'],
    ['mass', 'st', 'lb', 1, '14'],
    ['mass', 'ston', 'lb', 1, '2000'],
    ['mass', 'lton', 'lb', 1, '2240'],
    ['area', 'ac', 'ft2', 1, '43560'],
    ['area', 'mi2', 'ac', 1, '640'],
    ['area', 'ha', 'm2', 1, '10000'],
    ['volume', 'usgal', 'in3', 1, '231'],
    ['volume', 'usgal', 'usfloz', 1, '128'],
    ['volume', 'usgal', 'usqt', 1, '4'],
    ['volume', 'usqt', 'uspt', 1, '2'],
    ['volume', 'uspt', 'uscup', 1, '2'],
    ['volume', 'ukgal', 'ukfloz', 1, '160'],
    ['volume', 'ukgal', 'ukpt', 1, '8'],
    ['volume', 'ft3', 'in3', 1, '1728'],
    ['speed', 'kn', 'mps', 3600, '1852'],
    ['energy', 'kwh', 'j', 1, '3600000'],
    ['pressure', 'bar', 'hpa', 1, '1000'],
  ];
  for (const [cat, from, to, value, expected] of cases) {
    assert.equal(convert(cat, from, to, value), expected, `${value} ${from} -> ${to}`);
  }
});

test('there is no floating-point noise and no precision is lost', () => {
  assert.equal(convert('length', 'm', 'cm', 0.1), '10');
  assert.equal(convert('mass', 'kg', 'g', 0.3), '300');
  assert.equal(convert('length', 'm', 'mm', 1.1), '1100');
  assert.equal(convert('length', 'cm', 'm', 0.1 * 3 * 10), '0.03'); // 3.0000000000000004 is read as typed, then rounded
  assert.equal(convert('volume', 'l', 'ml', 0.7), '700');
  assert.equal(convert('time', 'h', 'min', 0.1), '6');
  assert.equal(convert('speed', 'kmh', 'mps', 36), '10');
  // Large whole numbers keep every digit.
  assert.equal(convert('digital', 'pib', 'bit', 3), '27021597764222976');
  assert.equal(convert('digital', 'tib', 'byte', 1024), '1125899906842624');
  assert.equal(convert('length', 'km', 'mm', 123456789.123), '123456789123000');
  // The whole-number part is never rounded away below 10^15.
  assert.equal(convert('length', 'mi', 'm', 123456789.5), '198684443441'); // 198 684 443 441.088
  assert.equal(convert('length', 'mi', 'mm', 123456789.5), '198684443441088');
});

test('very large and very small results switch to powers of ten', () => {
  assert.equal(convert('time', 'yr', 'ns', 1), '3.1536e16');
  assert.equal(convert('time', 'yr', 'ns', 1e9), '3.1536e25');
  assert.equal(convert('length', 'nm', 'km', 1), '1e-12');
  assert.equal(convert('length', 'mm', 'mi', 1), '6.213711922e-7');
  assert.equal(convert('length', 'km', 'mi', 1e300), '6.213711922e299');
  assert.equal(convert('length', 'km', 'mi', 1e-300), '6.213711922e-301');
  assert.equal(convert('length', 'um', 'm', 1), '0.000001');
  assert.equal(convert('length', 'm', 'mi', 1), '0.0006213711922');
  assert.equal(convert('digital', 'byte', 'gb', 1), '1e-9');
  // Rounding that carries into a new digit still gives a clean figure.
  assert.deepEqual(toDecimal(toRational('9.99999999999996')), { mantissa: '10', exponent: null, exact: false });
  assert.deepEqual(toDecimal(toRational('999999999999999.7')), { mantissa: '1', exponent: 15, exact: false });
  assert.deepEqual(toDecimal(toRational('-0.00000099999999999999')), { mantissa: '-0.000001', exponent: null, exact: false });
  // A figure is marked exact only when nothing was rounded away.
  assert.equal(toDecimal(toRational('4046.8564224')).exact, true);
  assert.equal(toDecimal(toRational('1/3')).exact, false);
  assert.equal(toDecimal(toRational('12345678901234.5')).exact, false);
  assert.equal(canonical(toDecimal(toRational('1/3'))), '0.3333333333');
  assert.equal(canonical(toDecimal(toRational('2/3'))), '0.6666666667');
  assert.equal(canonical(toDecimal(toRational('-2/3'), 4)), '-0.6667');
  assert.equal(canonical(toDecimal(toRational(0))), '0');
});

test('impossible inputs are refused, not turned into NaN or Infinity', () => {
  assert.equal(convertRational('temperature', 'c', 'f', -273.16).reason, 'absoluteZero');
  assert.equal(convertRational('temperature', 'f', 'c', -459.68).reason, 'absoluteZero');
  assert.equal(convertRational('temperature', 'k', 'c', -0.001).reason, 'absoluteZero');
  assert.equal(convert('temperature', 'c', 'k', -273.15), '0');
  assert.equal(convert('temperature', 'f', 'k', -459.67), '0');
  assert.equal(convertRational('fuel', 'l100', 'mpgus', 0).reason, 'zero');
  assert.equal(convertRational('fuel', 'kml', 'l100', 0).reason, 'zero');
  assert.equal(convertRational('fuel', 'mpgus', 'l100', 0).reason, 'zero');
  assert.equal(convert('fuel', 'kml', 'mpguk', 0), '0');
  assert.equal(convert('fuel', 'l100', 'l100', 0), null);
  assert.equal(convertRational('fuel', 'mpgus', 'kml', -1).reason, 'negative');
  assert.equal(convertRational('length', 'm', 'ft', NaN).reason, 'invalid');
  assert.equal(convertRational('length', 'm', 'ft', Infinity).reason, 'invalid');
  assert.equal(convertRational('length', 'm', 'nope', 1).reason, 'invalid');
  assert.equal(convert('length', 'm', 'ft', -5), '-16.40419948');
  assert.equal(convert('length', 'm', 'ft', 0), '0');
});

test('every unit converts there and back exactly, and has a name in English', () => {
  const seen = new Set();
  let count = 0;
  for (const cat of CATEGORIES) {
    assert.ok(strings.en[`cat_${cat.id}`], `cat_${cat.id}`);
    assert.ok(cat.units.some((u) => u.id === cat.defaults[0]) && cat.units.some((u) => u.id === cat.defaults[1]), `${cat.id} defaults`);
    for (const unit of cat.units) {
      count += 1;
      assert.ok(!seen.has(unit.id), `duplicate unit id ${unit.id}`);
      seen.add(unit.id);
      assert.ok(strings.en[`u_${unit.id}`], `u_${unit.id}`);
      if (unit.g) assert.ok(strings.en[`g_${unit.g}`], `g_${unit.g}`);
      if (unit.note) assert.ok(strings.en[`n_${unit.note}`], `n_${unit.note}`);
      if (unit.ls && unit.pl) assert.ok(strings.en[`s_${unit.ls}_one`] && strings.en[`s_${unit.ls}_other`], `s_${unit.ls}_one/_other`);
      else if (unit.ls) assert.ok(strings.en[`s_${unit.ls}`], `s_${unit.ls}`);
      else if (unit.bp == null) assert.ok(unit.sym, `${unit.id} needs a symbol`);
      for (const other of cat.units) {
        const start = toRational('7.25');
        const there = convertRational(cat.id, unit.id, other.id, start);
        assert.ok(there.ok, `${unit.id} -> ${other.id}`);
        const back = convertRational(cat.id, other.id, unit.id, there.value);
        assert.ok(back.ok && back.value.n === start.n && back.value.d === start.d, `${unit.id} -> ${other.id} -> ${unit.id}`);
      }
    }
  }
  assert.ok(CATEGORIES.length >= 11);
  assert.ok(count >= 120);
});

// ------------------------------------------------------------ in the page ----

test('converts as you type, swaps, and lists every unit', async () => {
  const site = await open({ contextOptions: { permissions: ['clipboard-read', 'clipboard-write'] } });
  const { page } = site;
  try {
    await site.goto(ID);
    // First visit: 1 km in miles.
    assert.equal(await page.inputValue(sel('category')), 'length');
    assert.equal(await page.inputValue(sel('value')), '1');
    assert.equal(await page.locator(sel('result')).innerText(), '0.6213711922 mi');
    assert.equal(await page.locator(`${sel('from')} option:checked`).innerText(), 'Kilometre (km)');

    await page.fill(sel('value'), '26.2');
    await page.selectOption(sel('from'), 'mi');
    // Choosing the unit already on the other side swaps the two.
    assert.equal(await page.inputValue(sel('to')), 'km');
    assert.equal(await page.locator(sel('result')).innerText(), '42.1648128 km');
    assert.equal(await page.locator(sel('rate')).innerText(), '1 mi = 1.609344 km');

    // The same value in every unit of the category.
    assert.equal(await page.locator(`${sel('all')} li`).count(), CATEGORIES.find((c) => c.id === 'length').units.length);
    assert.equal(await page.locator(row('m')).innerText(), '42,164.8128 m');
    assert.equal(await page.locator(row('ft')).innerText(), '138,336 ft');
    assert.equal(await page.locator(row('mi')).innerText(), '26.2 mi');
    assert.equal(await page.locator(`${sel('all')} li[aria-current="true"]`).getAttribute('data-unit'), 'km');

    await page.click(sel('swap'));
    assert.equal(await page.inputValue(sel('from')), 'km');
    assert.equal(await page.inputValue(sel('to')), 'mi');
    assert.equal(await page.locator(sel('result')).innerText(), '16.27992524 mi');

    // Copy gives the bare number, ready to paste.
    await page.fill(sel('value'), '5000');
    await page.selectOption(sel('to'), 'm');
    assert.equal(await page.locator(sel('result')).innerText(), '5,000,000 m');
    await page.click(sel('copy-result'));
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '5000000');
    await page.click(`#tool-${ID} li[data-unit="mi"] button`);
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '3106.855961');

    // Other categories.
    await page.selectOption(sel('category'), 'temperature');
    await page.fill(sel('value'), '-40');
    assert.equal(await page.locator(sel('result')).innerText(), '-40 °F');
    await page.fill(sel('value'), '37');
    assert.equal(await page.locator(sel('result')).innerText(), '98.6 °F');
    assert.equal(await page.locator(row('k')).innerText(), '310.15 K');
    assert.equal(await page.locator(sel('rate')).isVisible(), false);

    await page.selectOption(sel('category'), 'digital');
    await page.fill(sel('value'), '1');
    await page.selectOption(sel('from'), 'tib');
    await page.selectOption(sel('to'), 'bit');
    assert.equal(await page.locator(sel('result')).innerText(), '8,796,093,022,208 bit');

    await page.selectOption(sel('category'), 'time');
    await page.selectOption(sel('from'), 'yr');
    await page.selectOption(sel('to'), 'ns');
    assert.equal(await page.locator(sel('result')).innerText(), '3.1536 × 10¹⁶ ns');
    await page.selectOption(sel('to'), 'd');
    assert.equal(await page.locator(sel('result')).innerText(), '365 days');
    await page.selectOption(sel('to'), 'wk');
    await page.fill(sel('value'), '0.5');
    await page.selectOption(sel('from'), 'd');
    await page.selectOption(sel('to'), 'h');
    assert.equal(await page.locator(sel('result')).innerText(), '12 h');
    assert.equal(await page.locator(row('d')).innerText(), '0.5 days');
    await page.fill(sel('value'), '1');
    assert.equal(await page.locator(row('d')).innerText(), '1 day');

    // Going back to a category brings back the units chosen there.
    await page.selectOption(sel('category'), 'length');
    assert.equal(await page.inputValue(sel('from')), 'km');
    assert.equal(await page.inputValue(sel('to')), 'm');

    const text = await page.locator(`#tool-${ID}`).innerText();
    assert.doesNotMatch(text, /NaN|Infinity|undefined|e\+\d/);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('empty, invalid and impossible input is handled on purpose', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.goto(ID);
    const result = page.locator(sel('result'));
    const error = page.locator(`#tool-${ID} .error`);
    const input = page.locator(sel('value'));

    await page.fill(sel('value'), '');
    assert.equal(await result.innerText(), '—');
    assert.equal(await error.isVisible(), false);
    assert.equal(await input.getAttribute('aria-invalid'), null);
    assert.equal(await page.locator(row('m')).innerText(), '—');
    assert.equal(await page.locator(sel('copy-result')).isDisabled(), true);

    await page.fill(sel('value'), 'twelve');
    assert.equal(await result.innerText(), '—');
    assert.equal(await error.isVisible(), true);
    assert.match(await error.innerText(), /not a number.*12\.5/);
    assert.equal(await input.getAttribute('aria-invalid'), 'true');
    assert.equal(await input.getAttribute('aria-describedby'), await error.getAttribute('id'));

    // However people write numbers.
    for (const [typed, shown] of [
      ['1,5', '0.9320567884 mi'],
      ['1.5', '0.9320567884 mi'],
      ['1 000', '621.3711922 mi'],
      ['１０', '6.213711922 mi'],
      ['-2', '-1.242742384 mi'],
      ['1e3', '621.3711922 mi'],
    ]) {
      await page.fill(sel('value'), typed);
      assert.equal(await result.innerText(), shown, typed);
      assert.equal(await error.isVisible(), false, typed);
    }

    // The unit being converted from always shows the value as entered.
    await page.fill(sel('value'), '123456789012.3456');
    assert.equal(await page.locator(row('km')).innerText(), '123,456,789,012.3456 km');

    // Huge numbers stay readable.
    await page.fill(sel('value'), '9'.repeat(40));
    assert.equal(await result.innerText(), '6.213711922 × 10³⁹ mi');

    // Below absolute zero.
    await page.selectOption(sel('category'), 'temperature');
    await page.fill(sel('value'), '-300');
    assert.equal(await result.innerText(), '—');
    assert.match(await error.innerText(), /absolute zero.*-273\.15\s°C/);
    assert.equal(await input.getAttribute('aria-invalid'), 'true');
    assert.equal(await page.locator(row('k')).innerText(), '—');
    await page.fill(sel('value'), '-273.15');
    assert.equal(await error.isVisible(), false);
    assert.equal(await page.locator(row('k')).innerText(), '0 K');

    // Fuel economy: L/100 km is an inverse relation, so zero has no answer.
    await page.selectOption(sel('category'), 'fuel');
    await page.fill(sel('value'), '0');
    assert.equal(await result.innerText(), '—');
    assert.equal(await error.isVisible(), false);
    assert.match(await page.locator(sel('notes')).innerText(), /above zero/);
    assert.equal(await page.locator(row('l100')).innerText(), '0 L/100 km');
    assert.equal(await page.locator(row('mpguk')).innerText(), '—');
    await page.selectOption(sel('from'), 'kml');
    await page.selectOption(sel('to'), 'mpguk');
    assert.equal(await result.innerText(), '0 mpg UK');
    assert.equal(await page.locator(row('l100')).innerText(), '—');
    await page.fill(sel('value'), '-3');
    assert.match(await error.innerText(), /cannot be negative/);
    await page.fill(sel('value'), '15');
    await page.selectOption(sel('to'), 'l100');
    assert.equal(await result.innerText(), '6.666666667 L/100 km');

    const text = await page.locator(`#tool-${ID}`).innerText();
    assert.doesNotMatch(text, /NaN|Infinity|undefined/);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('remembers category, units and value across a language switch and a reload', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.goto(ID);
    await page.selectOption(sel('category'), 'mass');
    await page.selectOption(sel('from'), 'lb');
    await page.selectOption(sel('to'), 'kg');
    await page.fill(sel('value'), '2.5');
    assert.equal(await page.locator(sel('result')).innerText(), '1.133980925 kg');

    await page.selectOption('#lang-select', 'de');
    await page.waitForFunction(() => document.documentElement.lang === 'de');
    await page.waitForSelector(sel('result'));
    assert.equal(await page.inputValue(sel('category')), 'mass');
    assert.equal(await page.inputValue(sel('from')), 'lb');
    assert.equal(await page.inputValue(sel('to')), 'kg');
    assert.equal(await page.inputValue(sel('value')), '2.5');
    assert.equal(await page.locator(sel('result')).innerText(), '1,133980925 kg');
    assert.equal(await page.locator(`${sel('from')} option:checked`).innerText(), 'Pfund (lb)');

    // "1.234" means 1234 to a German reader, so the value is rewritten rather
    // than silently changing meaning.
    await page.selectOption('#lang-select', 'en');
    await page.waitForFunction(() => document.documentElement.lang === 'en');
    await page.waitForSelector(sel('result'));
    await page.fill(sel('value'), '1.234');
    assert.equal(await page.locator(sel('result')).innerText(), '0.55973298458 kg'); // 1.234 × 0.45359237
    await page.selectOption('#lang-select', 'de');
    await page.waitForFunction(() => document.documentElement.lang === 'de');
    await page.waitForSelector(sel('result'));
    assert.equal(await page.inputValue(sel('value')), '1,234');
    assert.equal(await page.locator(sel('result')).innerText(), '0,55973298458 kg');

    await page.reload();
    await page.waitForSelector(sel('result'));
    assert.equal(await page.inputValue(sel('category')), 'mass');
    assert.equal(await page.inputValue(sel('from')), 'lb');
    assert.equal(await page.inputValue(sel('value')), '1,234');
    assert.equal(await page.locator(sel('result')).innerText(), '0,55973298458 kg');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('mounts in all ten languages with every category, translated, and fits a 320 px screen', async () => {
  const site = await open({ viewport: { width: 320, height: 640 } });
  const { page } = site;
  try {
    for (const lang of LANG_CODES) {
      await site.goto(ID, { lang });
      assert.equal(await page.locator(sel('result')).innerText() !== '—', true, `${lang}: shows a result on first visit`);
      // A long number, so every category is checked with its widest figures.
      await page.fill(sel('value'), '987654321098.7654');
      for (const cat of CATEGORIES) {
        await page.selectOption(sel('category'), cat.id);
        const state = await page.evaluate((id) => {
          const root = document.getElementById(`tool-${id}`);
          const options = [...root.querySelectorAll('option, optgroup')].map((o) => o.label || o.textContent);
          return {
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            text: `${root.innerText}\n${options.join('\n')}`,
            unlabelled: [...root.querySelectorAll('button')].filter((b) => !b.getAttribute('aria-label') && !b.textContent.trim()).length,
          };
        }, ID);
        assert.ok(state.overflow <= 0, `${lang}/${cat.id}: page scrolls sideways by ${state.overflow}px`);
        assert.doesNotMatch(state.text, /\b(?:u|s|g|n|cat)_[a-z0-9_]+|NaN|Infinity|undefined/, `${lang}/${cat.id}: untranslated or broken text`);
        assert.equal(state.unlabelled, 0, `${lang}/${cat.id}: every button has a name`);
        assert.equal(await page.locator(`${sel('all')} li`).count(), cat.units.length);
      }
      if (lang !== 'en') {
        // Nothing English left behind in the controls.
        const labels = await page.locator(`#tool-${ID} .field__label`).allInnerTexts();
        assert.ok(!labels.some((l) => ['Category', 'Value', 'From', 'To'].includes(l)), `${lang}: labels are translated`);
      }
    }
    // The swap button is a comfortable touch target.
    const box = await page.locator(sel('swap')).boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44, 'swap button is at least 44 px');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('local units, local symbols and right-to-left', async () => {
  const site = await open({ lang: 'ja' });
  const { page } = site;
  try {
    // Japanese: area opens on square metres to tsubo.
    await site.goto(ID);
    await page.selectOption(sel('category'), 'area');
    assert.equal(await page.inputValue(sel('to')), 'tsubo');
    await page.fill(sel('value'), '100');
    assert.equal(await page.locator(sel('result')).innerText(), '30.25 坪');
    assert.equal(await page.locator(row('jo')).innerText(), '61.72839506 畳');
    assert.match(await page.locator(`${sel('from')} option:checked`).innerText(), /平方メートル（m²）/);

    // French counts bytes in octets.
    await site.goto(ID, { lang: 'fr' });
    await page.selectOption(sel('category'), 'digital');
    await page.fill(sel('value'), '1,5');
    assert.equal(await page.locator(sel('result')).innerText(), '1\u202f500 Mo');
    assert.equal(await page.locator(`${sel('from')} option:checked`).innerText(), 'Gigaoctet (Go)');

    // Arabic: the page is right-to-left, quantities keep their own direction.
    await site.goto(ID, { lang: 'ar' });
    assert.equal(await page.evaluate(() => document.documentElement.dir), 'rtl');
    await page.selectOption(sel('category'), 'length');
    await page.fill(sel('value'), '5');
    assert.equal(await page.locator(sel('result')).getAttribute('dir'), 'ltr');
    assert.match(await page.locator(sel('result')).innerText(), /^3\.106855961 mi$/);
    await page.selectOption(sel('category'), 'time');
    await page.selectOption(sel('from'), 'd');
    await page.selectOption(sel('to'), 'h');
    assert.equal(await page.locator(sel('result')).getAttribute('dir'), 'rtl');
    assert.match(await page.locator(sel('result')).innerText(), /^120 ساعة$/);

    // Hindi groups digits the Indian way.
    await site.goto(ID, { lang: 'hi' });
    await page.selectOption(sel('category'), 'mass');
    await page.selectOption(sel('from'), 'kg');
    await page.selectOption(sel('to'), 'tola');
    await page.fill(sel('value'), '1');
    assert.equal(await page.locator(sel('result')).innerText(), '85.73532418 तोले');
    await page.selectOption(sel('to'), 'mg');
    await page.fill(sel('value'), '1234.5');
    assert.equal(await page.locator(sel('result')).innerText(), '1,23,45,00,000 mg');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});
