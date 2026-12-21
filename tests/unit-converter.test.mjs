import { test } from 'node:test';
import assert from 'node:assert/strict';
import { open, LANG_CODES } from './helpers.mjs';
import { CATEGORIES, MAX_INPUT, convert, convertRational, readTyped, toRational, toDecimal, canonical } from '../tools/unit-converter/tool.js';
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

// ------------------------------------------------- added in review: logic ----
// Everything from here on failed, or could not be asked, of the first version.

test('a typed number is read digit for digit, however it is written', () => {
  const is = (text, locale, n, d = 1n) => {
    const got = readTyped(text, locale);
    assert.ok(got, `${text} (${locale}) is a number`);
    assert.ok(got.value.n * d === n * got.value.d, `${text} (${locale}) read as ${got.value.n}/${got.value.d}`);
  };
  // More digits than a floating-point number holds.
  is('99999999999999.99', 'en', 9999999999999999n, 100n);
  is('9007199254740993', 'en', 9007199254740993n);
  is('-273.150000000000000001', 'en', -273150000000000000001n, 10n ** 18n);
  is('0.1234567890123456789012345', 'en', 1234567890123456789012345n, 10n ** 25n);
  is('1.234.567.890.123.456.789,25', 'de', 123456789012345678925n, 100n);
  is('1,234,567,890,123,456,789.25', 'en', 123456789012345678925n, 100n);
  is('12,34,56,78,90,12,34,56,789.25', 'hi-u-nu-latn', 123456789012345678925n, 100n);
  is('٩٠٠٧١٩٩٢٥٤٧٤٠٩٩٣', 'ar-u-nu-latn', 9007199254740993n);
  // The comma and the dot, in each language's own reading.
  is('1,5', 'en', 3n, 2n);
  is('1,5', 'de', 3n, 2n);
  is('1.234', 'en', 1234n, 1000n);
  is('1.234', 'de', 1234n);
  is('1,234', 'en', 1234n);
  is('1,234', 'de', 1234n, 1000n);
  is('1.234,56', 'de', 123456n, 100n);
  is('1.234,56', 'en', 123456n, 100n);
  is('1,234.56', 'en', 123456n, 100n);
  is('1 234,5', 'fr', 12345n, 10n);
  is('1\u202f234,5', 'fr', 12345n, 10n);
  is("1'000", 'de', 1000n);
  // Other digits.
  is('١٢٣٫٤٥', 'ar-u-nu-latn', 12345n, 100n);
  is('١٬٢٣٤٫٥', 'ar-u-nu-latn', 12345n, 10n);
  is('12،5', 'ar-u-nu-latn', 125n, 10n);
  is('۱۲۳٫۵', 'ar-u-nu-latn', 1235n, 10n);
  is('१२३.५', 'hi-u-nu-latn', 1235n, 10n);
  is('１２３．５', 'ja', 1235n, 10n);
  // Signs, bare decimal marks, powers of ten.
  is('−5', 'en', -5n);
  is('+5', 'en', 5n);
  is('.5', 'en', 1n, 2n);
  is('5.', 'en', 5n);
  is('1e3', 'en', 1000n);
  is('1,5e3', 'de', 1500n);
  is('1E-3', 'en', 1n, 1000n);
  is('1e400', 'en', 10n ** 400n);
  is('1e-400', 'en', 1n, 10n ** 400n);
  // The plain form is what gets rewritten for another language.
  assert.equal(readTyped('1.234,56', 'de').text, '1234.56');
  assert.equal(readTyped('１２３．５', 'ja').text, '123.5');
  // Not numbers. A power of ten that would be a million digits long is refused
  // instead of being worked out.
  for (const text of ['', '   ', 'abc', 'twelve', '1.2.3', '1,2,3', '--5', '1e', 'e5', '12abc', '<b>1</b>', '0x10', 'Infinity', 'NaN', '1/3', '-', '.', ',', '1e5e5', '1e401', '1e-401', '1e99999', '1e-99999', null, undefined]) {
    assert.equal(readTyped(text, 'en'), null, `${text} is not a number`);
  }
  assert.ok(MAX_INPUT >= 40, 'room for any number a person would type');
});

test('every factor follows from the definitions of the units', () => {
  // Worked out here a second time, from the definitions and nothing else:
  // the yard and pound of 1959, the grain as 1/7000 lb, standard gravity, the
  // US gallon of 231 cubic inches, the imperial gallon of 4.54609 L, the
  // Japanese shaku of 10/33 m and sho of 2401/1331 L, the Chinese chi of 1/3 m.
  const gcd = (a, b) => {
    a = a < 0n ? -a : a;
    while (b) [a, b] = [b, a % b];
    return a;
  };
  const R = (n, d = 1n) => {
    const k = gcd(n, d) || 1n;
    return [n / k, d / k];
  };
  const dec = (s) => {
    const [i, f = ''] = String(s).split('.');
    return R(BigInt(i + f), 10n ** BigInt(f.length));
  };
  const I = (n) => R(BigInt(n));
  const mul = (...xs) => xs.reduce((a, b) => R(a[0] * b[0], a[1] * b[1]));
  const div = (a, b) => R(a[0] * b[1], a[1] * b[0]);

  const yd = dec('0.9144');
  const lb = dec('0.45359237');
  const ft = div(yd, I(3));
  const inch = div(yd, I(36));
  const mi = mul(yd, I(1760));
  const grain = div(lb, I(7000));
  const gn = dec('9.80665'); // standard gravity, m/s²
  const shaku = R(10n, 33n);
  const chi = R(1n, 3n);
  const sho = R(2401n, 1331n); // litres
  const usgal = mul(inch, inch, inch, I(231), I(1000)); // litres
  const ukgal = dec('4.54609');
  const mercury = mul(dec('13595.1'), gn, dec('0.001')); // 1 mm of mercury, in pascals
  const expected = {
    length: { nm: dec('0.000000001'), um: dec('0.000001'), mm: dec('0.001'), cm: dec('0.01'), m: I(1), km: I(1000), in: inch, ft, yd, mi, nmi: I(1852), chi, li: mul(chi, I(1500)) },
    mass: { ug: dec('0.000000001'), mg: dec('0.000001'), g: dec('0.001'), kg: I(1), q: I(100), t: I(1000), oz: div(lb, I(16)), lb, st: mul(lb, I(14)), ston: mul(lb, I(2000)), lton: mul(lb, I(2240)), ct: dec('0.0002'), ozt: mul(grain, I(480)), jin: dec('0.5'), liang: dec('0.05'), momme: dec('0.00375'), tola: mul(grain, I(180)) },
    area: { mm2: dec('0.000001'), cm2: dec('0.0001'), m2: I(1), ha: I(10000), km2: I(1000000), in2: mul(inch, inch), ft2: mul(ft, ft), yd2: mul(yd, yd), ac: mul(ft, ft, I(43560)), mi2: mul(mi, mi), tsubo: mul(shaku, shaku, I(36)), jo: dec('1.62'), pyeong: mul(shaku, shaku, I(36)), mu: mul(chi, chi, I(6000)), dunam: I(1000) },
    volume: { ml: dec('0.001'), cl: dec('0.01'), dl: dec('0.1'), l: I(1), m3: I(1000), cm3: dec('0.001'), tsp: dec('0.005'), tbsp: dec('0.015'), cup: dec('0.25'), uscup: div(usgal, I(16)), usfloz: div(usgal, I(128)), uspt: div(usgal, I(8)), usqt: div(usgal, I(4)), usgal, ukfloz: div(ukgal, I(160)), ukpt: div(ukgal, I(8)), ukqt: div(ukgal, I(4)), ukgal, in3: mul(inch, inch, inch, I(1000)), ft3: mul(ft, ft, ft, I(1000)), go: div(sho, I(10)) },
    speed: { mps: I(1), kmh: R(1000n, 3600n), mph: div(mi, I(3600)), kn: R(1852n, 3600n), fps: ft },
    time: { ns: dec('0.000000001'), usec: dec('0.000001'), ms: dec('0.001'), s: I(1), min: I(60), h: I(3600), d: I(86400), wk: I(7 * 86400), mo: R(365n * 86400n, 12n), yr: I(365 * 86400) },
    digital: { bit: I(1), byte: I(8), kbit: I(1000), mbit: I(10 ** 6), gbit: I(10 ** 9), kb: I(8000), mb: I(8 * 10 ** 6), gb: I(8 * 10 ** 9), tb: R(8n * 10n ** 12n), pb: R(8n * 10n ** 15n), kib: R(8n * 2n ** 10n), mib: R(8n * 2n ** 20n), gib: R(8n * 2n ** 30n), tib: R(8n * 2n ** 40n), pib: R(8n * 2n ** 50n) },
    energy: { j: I(1), kj: I(1000), mj: I(10 ** 6), cal: dec('4.184'), kcal: I(4184), wh: I(3600), kwh: I(3600000), btu: mul(dec('4186.8'), lb, R(5n, 9n)) },
    pressure: { pa: I(1), hpa: I(100), kpa: I(1000), mpa: I(10 ** 6), bar: I(100000), mbar: I(100), atm: I(101325), psi: div(mul(lb, gn), mul(inch, inch)), mmhg: mercury, inhg: mul(mercury, dec('25.4')), kgfcm2: div(gn, dec('0.0001')) },
    fuel: { kml: I(1), mpgus: div(div(mi, I(1000)), usgal), mpguk: div(div(mi, I(1000)), ukgal) },
  };
  let checked = 0;
  for (const cat of CATEGORIES) {
    if (cat.id === 'temperature') continue;
    for (const unit of cat.units) {
      if (unit.inv) continue;
      const want = expected[cat.id]?.[unit.id];
      assert.ok(want, `${cat.id}/${unit.id} has a definition to check against`);
      assert.equal(`${unit.f.n}/${unit.f.d}`, `${want[0]}/${want[1]}`, `${cat.id}/${unit.id}`);
      checked += 1;
    }
  }
  assert.ok(checked >= 115, `${checked} factors checked`);
  // The two relations that are not a single factor.
  const litresPer100 = CATEGORIES.find((c) => c.id === 'fuel').units.find((x) => x.id === 'l100');
  assert.equal(`${litresPer100.inv.n}/${litresPer100.inv.d}`, '100/1');
  const near = (got, want) => assert.ok(Math.abs(Number(got) - want) < 1e-7, `${got} is not ${want}`);
  near(convert('temperature', 'f', 'c', 451), ((451 - 32) * 5) / 9);
  near(convert('temperature', 'k', 'f', 300), (300 * 9) / 5 - 459.67);
  near(convert('temperature', 'f', 'k', 98.6), ((98.6 + 459.67) * 5) / 9);
  near(convert('temperature', 'c', 'f', 37.5), 37.5 * 1.8 + 32);
  near(convert('fuel', 'l100', 'mpgus', 8), 100 / 8 / (1.609344 / 3.785411784));
  near(convert('fuel', 'mpguk', 'l100', 30), 100 / ((30 * 1.609344) / 4.54609));
});

test('names that every object has are not mistaken for categories or units', () => {
  for (const name of ['constructor', '__proto__', 'toString', 'valueOf', 'hasOwnProperty']) {
    assert.deepEqual(convertRational(name, 'km', 'mi', 1), { ok: false, reason: 'invalid' }, `category ${name}`);
    assert.deepEqual(convertRational('length', name, 'm', 1), { ok: false, reason: 'invalid' }, `from ${name}`);
    assert.deepEqual(convertRational('length', 'm', name, 1), { ok: false, reason: 'invalid' }, `to ${name}`);
  }
});

// ---------------------------------------------- added in review: the page ----

const label = `#tool-${ID} .result__label`;
const group = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');

test('long numbers are converted from the digits typed, not from a rounded copy', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.goto(ID);
    const result = page.locator(sel('result'));
    const error = page.locator(`#tool-${ID} .error`);
    await page.selectOption(sel('to'), 'm');

    // 99999999999999.99 is not a number floating point can hold: the first
    // version answered 99,999,999,999,999,980 m and called it exact.
    await page.fill(sel('value'), '99999999999999.99');
    assert.equal(await page.locator(row('km')).innerText(), '99,999,999,999,999.99 km');
    assert.equal(await result.innerText(), '99,999,999,999,999,990 m');
    assert.equal(await page.locator(label).innerText(), '99,999,999,999,999.99 km =');

    await page.fill(sel('value'), '9007199254740993');
    assert.equal(await result.innerText(), `${group(9007199254740993n * 1000n)} m`);
    assert.equal(await page.locator(row('km')).innerText(), '9,007,199,254,740,993 km');
    assert.equal(await page.locator(row('cm')).innerText(), `${group(9007199254740993n * 100000n)} cm`);

    // "=" is kept for answers that are exact; a rounded one says "≈".
    await page.fill(sel('value'), '1');
    await page.selectOption(sel('to'), 'mi');
    assert.equal(await page.locator(label).innerText(), '1 km ≈');
    await page.fill(sel('value'), '1.609344');
    assert.equal(await result.innerText(), '1 mi');
    assert.equal(await page.locator(label).innerText(), '1.609344 km =');
    await page.fill(sel('value'), '1234567890123456789012345');
    assert.equal(await page.locator(label).innerText(), '1.23456789 × 10²⁴ km ≈');

    // Too large or too long is said in so many words.
    await page.selectOption(sel('to'), 'm');
    await page.fill(sel('value'), '1e400');
    assert.equal(await result.innerText(), '1 × 10⁴⁰³ m');
    assert.equal(await error.isVisible(), false);
    await page.fill(sel('value'), '1e99999');
    assert.equal(await result.innerText(), '—');
    assert.equal(await error.isVisible(), true);

    await page.fill(sel('value'), '7'.repeat(MAX_INPUT));
    assert.equal(await error.isVisible(), false);
    assert.equal(await result.innerText(), '7.777777778 × 10⁶² m');
    await page.fill(sel('value'), '7'.repeat(MAX_INPUT + 1));
    assert.equal(await result.innerText(), '—');
    assert.match(await error.innerText(), /too long\D*60\D*characters/);
    assert.equal(await page.locator(sel('value')).getAttribute('aria-invalid'), 'true');
    assert.equal(await page.locator(row('m')).innerText(), '—');
    // …and it is not saved cut short, to come back as another number.
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('benri:unit-converter:state')).value), '7'.repeat(MAX_INPUT));

    // The last digit decides: a hair below absolute zero is below it.
    await page.selectOption(sel('category'), 'temperature');
    await page.fill(sel('value'), '-273.150000000000000001');
    assert.equal(await result.innerText(), '—');
    assert.match(await error.innerText(), /absolute zero/);
    await page.fill(sel('value'), '-273.15');
    assert.equal(await page.locator(row('k')).innerText(), '0 K');
    await page.fill(sel('value'), '-273.149999999999999999');
    assert.equal(await error.isVisible(), false);
    assert.equal(await page.locator(row('k')).innerText(), '1 × 10⁻¹⁸ K');

    assert.doesNotMatch(await page.locator(`#tool-${ID}`).innerText(), /NaN|Infinity|undefined/);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('a long value keeps every digit through a change of language', async () => {
  const site = await open();
  const { page } = site;
  const switchTo = async (lang) => {
    await page.selectOption('#lang-select', lang);
    await page.waitForFunction((l) => document.documentElement.lang === l, lang);
    await page.waitForSelector(sel('result'));
  };
  try {
    await site.goto(ID);
    await page.selectOption(sel('to'), 'm');
    // Whatever the field holds after a switch, it is the same number, to the
    // last digit, written the way the new language writes it.
    await page.fill(sel('value'), '1234567890123456.789');
    assert.equal(await page.locator(sel('result')).innerText(), '1,234,567,890,123,456,789 m');
    await switchTo('de');
    assert.equal(await page.locator(row('km')).innerText(), '1.234.567.890.123.456,789 km');
    assert.equal(await page.locator(sel('result')).innerText(), '1.234.567.890.123.456.789 m');
    await page.reload();
    await page.waitForSelector(sel('result'));
    assert.equal(await page.locator(row('km')).innerText(), '1.234.567.890.123.456,789 km');
    assert.equal(await page.locator(sel('result')).innerText(), '1.234.567.890.123.456.789 m');
    await switchTo('en');
    assert.equal(await page.locator(row('km')).innerText(), '1,234,567,890,123,456.789 km');
    assert.equal(await page.locator(sel('result')).innerText(), '1,234,567,890,123,456,789 m');

    await switchTo('de');
    await page.fill(sel('value'), '1.234.567,891234567891');
    assert.equal(await page.locator(row('km')).innerText(), '1.234.567,891234567891 km');
    await switchTo('hi');
    assert.equal(await page.locator(row('km')).innerText(), '12,34,567.891234567891 km');
    assert.equal(await page.locator(sel('result')).innerText(), '1,23,45,67,891 m'); // ten significant digits
    assert.equal(await page.locator(label).innerText(), '12,34,567.891234567891 km ≈');
    await switchTo('ar');
    assert.equal(await page.locator(row('km')).innerText(), '1,234,567.891234567891 km');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('damaged saved state never keeps the tool from opening', async () => {
  const site = await open();
  const { page } = site;
  const damaged = [
    '"garbage"',
    '42',
    'true',
    '[]',
    'null',
    '{',
    // Names every object answers to: each of these stopped the tool for good.
    '{"cat":"constructor"}',
    '{"cat":"__proto__"}',
    '{"cat":"toString"}',
    '{"cat":"length","units":{"length":["toString","valueOf"]}}',
    '{"cat":"length","units":{"length":["__proto__","km"]}}',
    '{"cat":"length","units":{"length":["km","constructor"]},"value":"1e999"}',
    '{"cat":"length","units":{"__proto__":["km","mi"],"length":["hasOwnProperty","km"]}}',
    '{"cat":"length","units":{"length":[{"a":1},null]}}',
    '{"cat":"length","units":"x","value":12}',
    '{"cat":"length","units":{"length":"kmmi"}}',
    '{"cat":["length"],"units":[],"value":null,"locale":null}',
    '{"cat":"mass","value":"<b>x</b>","locale":"zz-invalid-!!"}',
    '{"cat":"mass","value":"1.5","locale":{"a":1}}',
    '{"cat":"mass","value":"1.234","locale":"not a locale"}',
    '{"cat":"fuel","units":{"fuel":["l100","l100"]},"value":"0"}',
    '{"cat":"temperature","units":{"temperature":["k","k"]},"value":"-5"}',
    `{"cat":"length","value":"${'9'.repeat(5000)}"}`,
  ];
  try {
    await site.goto(ID);
    const valid = new Map(CATEGORIES.map((c) => [c.id, c.units.map((x) => x.id)]));
    for (const state of damaged) {
      const name = state.slice(0, 70);
      await page.evaluate((value) => localStorage.setItem('benri:unit-converter:state', value), state);
      await page.reload();
      await page.waitForSelector(`#tool-${ID} > *`);
      assert.equal(await page.locator(sel('result')).count(), 1, `${name}: the tool opens`);
      const cat = await page.inputValue(sel('category'));
      const from = await page.inputValue(sel('from'));
      const to = await page.inputValue(sel('to'));
      assert.ok(valid.has(cat), `${name}: a real category`);
      assert.ok(valid.get(cat).includes(from) && valid.get(cat).includes(to) && from !== to, `${name}: two real, different units (${from}, ${to})`);
      assert.doesNotMatch(await page.locator(`#tool-${ID}`).innerText(), /NaN|Infinity|undefined|\[object/, name);
      // It still works: a value typed now is converted.
      await page.fill(sel('value'), '3');
      assert.notEqual(await page.locator(row(from)).innerText(), '—', `${name}: converts`);
    }
    // What can be kept of a half-damaged entry is kept.
    await page.evaluate(() => localStorage.setItem('benri:unit-converter:state', '{"cat":"mass","units":{"mass":["lb","kg"],"length":["km","nope"]},"value":"2.5","locale":"en"}'));
    await page.reload();
    await page.waitForSelector(sel('result'));
    assert.equal(await page.inputValue(sel('from')), 'lb');
    assert.equal(await page.locator(sel('result')).innerText(), '1.133980925 kg');
    await page.selectOption(sel('category'), 'length');
    assert.equal(await page.inputValue(sel('from')), 'km');
    assert.equal(await page.inputValue(sel('to')), 'mi');
    // A value longer than the tool would ever save is not trusted in part.
    await page.evaluate(() => localStorage.setItem('benri:unit-converter:state', `{"cat":"length","value":"${'9'.repeat(61)}"}`));
    await page.reload();
    await page.waitForSelector(sel('result'));
    assert.equal(await page.inputValue(sel('value')), '1');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('works, and stays exact, in a browser from 2020', async () => {
  const site = await open();
  const { page } = site;
  try {
    await page.addInitScript(() => {
      // What Safari 14 and Chrome 88 do not have.
      const missing = [
        [Object, 'hasOwn'],
        [Object, 'groupBy'],
        [Map, 'groupBy'],
        [Array.prototype, 'at'],
        [Array.prototype, 'findLast'],
        [Array.prototype, 'findLastIndex'],
        [Array.prototype, 'toSorted'],
        [Array.prototype, 'toReversed'],
        [Array.prototype, 'toSpliced'],
        [Array.prototype, 'with'],
        [String.prototype, 'at'],
        [String.prototype, 'replaceAll'],
        [Promise, 'withResolvers'],
        [Intl, 'Segmenter'],
        [Intl, 'supportedValuesOf'],
        [globalThis, 'structuredClone'],
        [globalThis, 'ResizeObserver'],
      ];
      for (const [owner, key] of missing) delete owner[key];
      // …and what they do differently: a decimal string given to
      // Intl.NumberFormat becomes a floating-point number first.
      const getter = Object.getOwnPropertyDescriptor(Intl.NumberFormat.prototype, 'format').get;
      Object.defineProperty(Intl.NumberFormat.prototype, 'format', {
        configurable: true,
        get() {
          const format = getter.call(this);
          return (value) => format(typeof value === 'string' ? Number(value) : value);
        },
      });
      const formatToParts = Intl.NumberFormat.prototype.formatToParts;
      Intl.NumberFormat.prototype.formatToParts = function (value) {
        return formatToParts.call(this, typeof value === 'string' ? Number(value) : value);
      };
      window.__old = typeof Object.hasOwn + typeof [].at + typeof window.ResizeObserver + new Intl.NumberFormat('en').format('9007199254740993');
    });
    await site.goto(ID);
    // The stand-in really is in place: this is the rounding being guarded against.
    assert.equal(await page.evaluate(() => window.__old), 'undefinedundefinedundefined9,007,199,254,740,992');
    assert.equal(await page.locator(sel('result')).innerText(), '0.6213711922 mi');

    await page.selectOption(sel('category'), 'digital');
    await page.selectOption(sel('from'), 'tib');
    await page.selectOption(sel('to'), 'bit');
    await page.fill(sel('value'), '1234567');
    assert.equal(group(1234567n * 2n ** 43n), '10,859,366,174,148,263,936');
    assert.equal(await page.locator(sel('result')).innerText(), '10,859,366,174,148,263,936 bit');
    assert.equal(await page.locator(row('byte')).innerText(), `${group(1234567n * 2n ** 40n)} B`);

    await page.selectOption(sel('category'), 'length');
    await page.selectOption(sel('from'), 'km');
    await page.selectOption(sel('to'), 'mm');
    await page.fill(sel('value'), '123456789012345.678');
    assert.equal(await page.locator(sel('result')).innerText(), '123,456,789,012,345,678,000 mm');
    assert.equal(await page.locator(row('km')).innerText(), '123,456,789,012,345.678 km');
    await page.fill(sel('value'), '-0.000123456789');
    assert.equal(await page.locator(sel('result')).innerText(), '-123.456789 mm');

    // Without ResizeObserver the figures are still fitted when they change.
    await page.setViewportSize({ width: 320, height: 640 });
    await page.fill(sel('value'), '123456789012345.678');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('a browser that cannot format BigInt still opens the tool and gets everyday values right', async () => {
  const site = await open();
  const { page } = site;
  try {
    await page.addInitScript(() => {
      const getter = Object.getOwnPropertyDescriptor(Intl.NumberFormat.prototype, 'format').get;
      Object.defineProperty(Intl.NumberFormat.prototype, 'format', {
        configurable: true,
        get() {
          const format = getter.call(this);
          return (value) => {
            if (typeof value === 'bigint') throw new TypeError('Cannot convert a BigInt value to a number');
            return format(typeof value === 'string' ? Number(value) : value);
          };
        },
      });
    });
    await site.goto(ID);
    assert.equal(await page.locator(sel('result')).innerText(), '0.6213711922 mi');
    await page.selectOption(sel('to'), 'mm');
    await page.fill(sel('value'), '123456789.123456');
    assert.equal(await page.locator(sel('result')).innerText(), '123,456,789,123,456 mm');
    assert.equal(await page.locator(row('km')).innerText(), '123,456,789.123456 km');
    await page.fill(sel('value'), '-0.5');
    assert.equal(await page.locator(sel('result')).innerText(), '-500,000 mm');
    // Past fifteen digits such a browser rounds, but it does not fall over.
    await page.fill(sel('value'), '99999999999999.99');
    assert.match(await page.locator(sel('result')).innerText(), /^99,999,999,999,999,9\d\d,\d{3} mm$/);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

// What a narrow screen can do to a figure: wrap it in the middle, push it off
// the edge, or make the page scroll sideways.
const figures = (page) =>
  page.evaluate((id) => {
    const root = document.getElementById(`tool-${id}`);
    const all = [...root.querySelectorAll('[data-figure]')];
    const edge = document.documentElement.clientWidth;
    return {
      count: all.length,
      broken: all.filter((el) => el.getClientRects().length > 1).map((el) => el.textContent),
      cut: all.filter((el) => el.getBoundingClientRect().left < 0 || el.getBoundingClientRect().right > edge).map((el) => el.textContent),
      sideways: document.documentElement.scrollWidth - edge,
      smallest: Math.min(...all.map((el) => parseFloat(getComputedStyle(el).fontSize))),
      result: parseFloat(getComputedStyle(root.querySelector('[data-role="result"]')).fontSize),
    };
  }, ID);

for (const width of [320, 360]) {
  test(`no figure is broken across lines on a ${width} px screen`, async () => {
    const site = await open({ viewport: { width, height: 700 } });
    const { page } = site;
    try {
      for (const lang of ['de', 'hi', 'ar']) {
        await site.goto(ID, { lang });
        for (const cat of CATEGORIES) {
          await page.selectOption(sel('category'), cat.id);
          for (const value of ['987654321098.7654', '123456789012345678901', '0.000000000123456789012']) {
            await page.fill(sel('value'), value);
            const seen = await figures(page);
            const where = `${lang}/${cat.id}/${value}`;
            assert.ok(seen.count > cat.units.length, `${where}: figures are there to be measured`);
            assert.deepEqual(seen.broken, [], `${where}: a figure wraps in the middle`);
            assert.deepEqual(seen.cut, [], `${where}: a figure runs off the screen`);
            assert.ok(seen.sideways <= 0, `${where}: the page scrolls sideways by ${seen.sideways}px`);
            assert.ok(seen.smallest >= 12, `${where}: type as small as ${seen.smallest}px`);
          }
        }
      }
      assert.deepEqual(site.errors, []);
    } finally {
      await site.close();
    }
  });
}

test('figures are fitted again when the screen is turned or resized', async () => {
  const site = await open({ lang: 'hi' });
  const { page } = site;
  try {
    await site.goto(ID);
    await page.selectOption(sel('category'), 'digital');
    await page.selectOption(sel('from'), 'pib');
    await page.selectOption(sel('to'), 'bit');
    await page.fill(sel('value'), '1024');
    assert.equal(await page.locator(sel('result')).innerText(), '92,23,37,20,36,85,47,75,808 bit');
    const wide = await figures(page);
    assert.ok(wide.count > 15, 'figures are there to be measured');
    assert.deepEqual([wide.broken, wide.cut], [[], []]);
    const rowSize = () => page.locator(row('bit')).evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    const wideRow = await rowSize();
    // How wide the longest figure is at full size, and so whether a phone has
    // room for it: that depends on the font each engine finds on this
    // computer. Chromium's needs the smaller size at 320 px (231 px in a row of
    // 216); Firefox's is narrower (201 px) and fits as it is.
    const fullFigure = await page.locator(`${row('bit')} [data-figure]`).evaluate((el) => el.getBoundingClientRect().width);

    await page.setViewportSize({ width: 320, height: 700 });
    await page.waitForFunction((was) => parseFloat(getComputedStyle(document.querySelector('[data-role="result"]')).fontSize) < was, wide.result);
    const narrow = await figures(page);
    assert.deepEqual([narrow.broken, narrow.cut], [[], []]);
    assert.ok(narrow.sideways <= 0);
    const room = await page.locator(row('bit')).evaluate((el) => el.parentElement.clientWidth);
    if (fullFigure > room) assert.ok((await rowSize()) < wideRow, 'the longest row stepped down a size too');
    else assert.equal(await rowSize(), wideRow, 'the longest row still fits at full size, and keeps it');

    // …and get their size back when there is room again.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForFunction((was) => parseFloat(getComputedStyle(document.querySelector('[data-role="result"]')).fontSize) === was, wide.result);
    assert.deepEqual(await figures(page), wide);
    assert.equal(await rowSize(), wideRow);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('units written as words agree with the number, in Arabic and Hindi too', async () => {
  const site = await open({ lang: 'ar' });
  const { page } = site;
  try {
    await site.goto(ID);
    await page.selectOption(sel('category'), 'time');
    await page.selectOption(sel('from'), 'd');
    await page.selectOption(sel('to'), 'h');
    // Arabic: singular, the plural for 3 to 10, the accusative singular for 11
    // to 99, the singular again from 100. The first version wrote "3 يوم".
    for (const [typed, days, hours] of [
      ['1', '1 يوم', '24 ساعة'],
      ['3', '3 أيام', '72 ساعة'],
      ['10', '10 أيام', '240 ساعة'],
      ['11', '11 يومًا', '264 ساعة'],
      ['99', '99 يومًا', '2,376 ساعة'],
      ['100', '100 يوم', '2,400 ساعة'],
      ['103', '103 أيام', '2,472 ساعة'],
      ['0.25', '0.25 يوم', '6 ساعات'],
    ]) {
      await page.fill(sel('value'), typed);
      assert.equal(await page.locator(row('d')).innerText(), days, typed);
      assert.equal(await page.locator(sel('result')).innerText(), hours, typed);
    }
    // A number too long for floating point is still judged by its own last digits.
    await page.fill(sel('value'), '123456789012345678903');
    assert.equal(await page.locator(row('d')).innerText(), '123,456,789,012,345,678,903 أيام');
    await page.fill(sel('value'), '123456789012345678911');
    assert.equal(await page.locator(row('d')).innerText(), '123,456,789,012,345,678,911 يومًا');
    await page.selectOption(sel('category'), 'volume');
    await page.selectOption(sel('from'), 'tbsp');
    await page.selectOption(sel('to'), 'tsp');
    await page.fill(sel('value'), '1');
    assert.equal(await page.locator(sel('result')).innerText(), '3 ملاعق صغيرة');
    assert.equal(await page.locator(row('tbsp')).innerText(), '1 ملعقة كبيرة');

    await site.goto(ID, { lang: 'hi' });
    await page.selectOption(sel('category'), 'volume');
    await page.selectOption(sel('from'), 'tbsp');
    await page.selectOption(sel('to'), 'tsp');
    await page.fill(sel('value'), '1');
    assert.equal(await page.locator(sel('result')).innerText(), '3 छोटे चम्मच');
    assert.equal(await page.locator(row('tbsp')).innerText(), '1 बड़ा चम्मच');
    await page.fill(sel('value'), '2');
    assert.equal(await page.locator(row('tbsp')).innerText(), '2 बड़े चम्मच');

    await site.goto(ID, { lang: 'en' });
    await page.selectOption(sel('category'), 'time');
    await page.selectOption(sel('from'), 'min');
    await page.selectOption(sel('to'), 's');
    await page.fill(sel('value'), '1');
    assert.equal(await page.locator(label).innerText(), '1 min =');
    assert.equal(await page.locator(row('h')).innerText(), '0.01666666667 h');
    await page.selectOption(sel('to'), 'd');
    await page.fill(sel('value'), '1440');
    assert.equal(await page.locator(sel('result')).innerText(), '1 day');
    await page.fill(sel('value'), '2880');
    assert.equal(await page.locator(sel('result')).innerText(), '2 days');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('screen readers hear one sentence, once typing has paused', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.goto(ID);
    const status = page.locator(`#tool-${ID} [role="status"]`);
    assert.equal(await status.count(), 1);
    // Nothing is read out just for opening the page.
    await page.waitForTimeout(1000);
    assert.equal(await status.textContent(), '');

    // While digits are still arriving, nothing; then the answer once, in words
    // that can be read aloud: no "=" or "≈", and "about" when it was rounded.
    const whileTyping = await page.evaluate((id) => {
      const root = document.getElementById(`tool-${id}`);
      const input = root.querySelector('[data-role="value"]');
      const live = root.querySelector('[role="status"]');
      window.heard = [];
      new MutationObserver(() => window.heard.push(live.textContent)).observe(live, { childList: true, characterData: true, subtree: true });
      return ['2', '26', '26.', '26.2'].map((text) => {
        input.value = text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return live.textContent;
      });
    }, ID);
    assert.deepEqual(whileTyping, ['', '', '', '']);
    await page.waitForFunction(() => document.querySelector('#tool-unit-converter [role="status"]').textContent !== '');
    assert.equal(await status.textContent(), 'Kilometre: 26.2. Mile: about 16.27992524.');
    assert.deepEqual(await page.evaluate(() => window.heard), ['Kilometre: 26.2. Mile: about 16.27992524.'], 'the half-typed values were never read out');
    await page.selectOption(sel('to'), 'm');
    await page.waitForFunction(() => document.querySelector('#tool-unit-converter [role="status"]').textContent.includes('Metre'));
    assert.equal(await status.textContent(), 'Kilometre: 26.2. Metre: 26,200.');

    // What is in the way is announced too, and an emptied field falls silent.
    await page.fill(sel('value'), 'abc');
    await page.waitForFunction(() => document.querySelector('#tool-unit-converter [role="status"]').textContent.includes('not a number'));
    assert.equal(await status.textContent(), 'That is not a number. Use digits only, like 12.5.');
    assert.equal((await page.locator(`#tool-${ID} .error`).textContent()).replace(/[\u2066\u2069]/g, ''), await status.textContent());
    await page.fill(sel('value'), '');
    await page.waitForFunction(() => document.querySelector('#tool-unit-converter [role="status"]').textContent === '');

    // Leaving and coming back does not leave a second announcer behind.
    await page.fill(sel('value'), '5');
    await page.goto(`${site.url}?lang=en#/`);
    await page.waitForSelector('#tool-tray a');
    await page.waitForTimeout(1000);
    await page.goto(`${site.url}?lang=en#/${ID}`);
    await page.waitForSelector(sel('result'));
    assert.equal(await page.locator(`#tool-${ID} [role="status"]`).count(), 1);
    assert.equal(await page.locator(sel('all')).count(), 1);
    assert.equal(await page.inputValue(sel('value')), '5');

    // Arabic: the sentence is the translator's, with no stray direction marks.
    await site.goto(ID, { lang: 'ar' });
    await page.selectOption(sel('to'), 'mi');
    await page.fill(sel('value'), '3');
    await page.waitForFunction(() => document.querySelector('#tool-unit-converter [role="status"]').textContent !== '');
    const spoken = await page.locator(`#tool-${ID} [role="status"]`).textContent();
    assert.match(spoken, /^كيلومتر: 3\. ميل: 1\.864113577 تقريبًا\.$/);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('everything can be done from the keyboard, and each control has a name', async () => {
  const site = await open({ contextOptions: { permissions: ['clipboard-read', 'clipboard-write'] } });
  const { page } = site;
  try {
    await site.goto(ID);
    for (const [role, name] of [
      ['combobox', 'Category'],
      ['textbox', 'Value'],
      ['combobox', 'From'],
      ['combobox', 'To'],
      ['button', 'Swap units'],
      ['button', 'Copy result'],
      ['button', 'Copy value: Mile'],
      ['heading', 'All units'],
      ['region', 'All units'],
    ]) {
      assert.equal(await page.getByRole(role, { name, exact: true }).count(), 1, `${role} "${name}"`);
    }
    const focused = () => page.evaluate(() => document.activeElement.dataset.role || document.activeElement.getAttribute('aria-label'));
    await page.locator(sel('category')).focus();
    const order = [];
    for (let i = 0; i < 7; i += 1) {
      order.push(await focused());
      await page.keyboard.press('Tab');
    }
    assert.deepEqual(order, ['category', 'value', 'from', 'to', 'swap', 'copy-result', 'Copy value: Nanometre']);

    await page.locator(sel('value')).focus();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('10');
    assert.equal(await page.locator(sel('result')).innerText(), '6.213711922 mi');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    assert.equal(await focused(), 'swap');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator(sel('result')).innerText(), '16.09344 km');
    assert.equal(await focused(), 'swap', 'focus stays on the button that was used');
    await page.keyboard.press('Space');
    assert.equal(await page.locator(sel('result')).innerText(), '6.213711922 mi');
    const ring = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
    assert.notEqual(ring, 'none', 'the focused button shows it');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.waitForFunction(async () => (await navigator.clipboard.readText()) === '6.213711922');

    // The unit converted to is marked in the list, by more than a background.
    for (const scheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      const mark = await page.evaluate((id) => {
        const edge = (el) => getComputedStyle(el).borderInlineStartColor;
        const root = document.getElementById(`tool-${id}`);
        const current = root.querySelectorAll('li[aria-current="true"]');
        return { count: current.length, unit: current[0].dataset.unit, target: edge(current[0]), other: edge(root.querySelector('li:not([aria-current])')), width: parseFloat(getComputedStyle(current[0]).borderInlineStartWidth) };
      }, ID);
      assert.equal(mark.count, 1);
      assert.equal(mark.unit, 'mi');
      assert.equal(mark.other, 'rgba(0, 0, 0, 0)');
      assert.notEqual(mark.target, mark.other, `${scheme}: the row is marked`);
      assert.ok(mark.width >= 3);
    }
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});
