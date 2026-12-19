// Unit converter.
//
// All arithmetic is done on exact fractions (BigInt numerator / denominator),
// not on floating-point numbers. Conversion factors are written exactly as the
// standards define them (1 in = 0.0254 m, 1 lb = 0.45359237 kg, …), the value
// the person typed is read as the decimal they typed, and rounding happens
// once, at the very end. So 0.1 m is exactly 10 cm, 1 TiB is exactly
// 8,796,093,022,208 bits, and there is no 0.30000000000000004 anywhere.

import { h, field, select, copyButton, numberInput, readNumber, parseLocaleNumber, debounce, icon, nextId } from '../../assets/js/ui.js';

// ------------------------------------------------------- exact fractions ----

function gcd(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}

function frac(n, d = 1n) {
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const g = gcd(n < 0n ? -n : n, d);
  return g > 1n ? { n: n / g, d: d / g } : { n, d };
}

const ZERO = frac(0n);
const mul = (a, b) => frac(a.n * b.n, a.d * b.d);
const div = (a, b) => frac(a.n * b.d, a.d * b.n);
const add = (a, b) => frac(a.n * b.d + b.n * a.d, a.d * b.d);
const sub = (a, b) => frac(a.n * b.d - b.n * a.d, a.d * b.d);
const pow10 = (k) => 10n ** BigInt(k);

// A decimal that terminates within this many significant digits is shown whole.
const EXACT_DIGITS = 13;

function parseDecimal(text) {
  const m = /^([+-]?)(\d*)\.?(\d*)(?:e([+-]?\d+))?$/i.exec(String(text).trim());
  if (!m || (!m[2] && !m[3])) return null;
  let n = BigInt(m[2] + m[3]);
  let d = pow10(m[3].length);
  const e = Number(m[4] || 0);
  if (e > 0) n *= pow10(e);
  else if (e < 0) d *= pow10(-e);
  return frac(m[1] === '-' ? -n : n, d);
}

/**
 * An exact fraction from a JS number (read as its shortest decimal form, which
 * is what the person typed), a decimal string ("0.0254") or a ratio ("5/9").
 * Returns null for anything that is not a finite number.
 */
export function toRational(x) {
  if (typeof x === 'number') return Number.isFinite(x) ? parseDecimal(String(x)) : null;
  const [a, b] = String(x).split('/');
  const p = parseDecimal(a);
  if (b === undefined) return p;
  const q = parseDecimal(b);
  return p && q && q.n !== 0n ? div(p, q) : null;
}

/**
 * Round an exact fraction for display.
 * Returns { mantissa, exponent, exact }: `mantissa` is a plain decimal string
 * ("-1609.344"); `exponent` is null for ordinary numbers, or a power of ten
 * when the number is too large or too small to read comfortably; `exact` says
 * whether the figure is the true value or a rounded one.
 *
 * - Whole numbers are never rounded while they fit in 21 digits.
 * - A decimal that ends within 13 significant digits is given in full, so
 *   defined values such as 1 acre = 4046.8564224 m² are not clipped.
 * - Everything else keeps `sig` significant digits (and never fewer digits
 *   than the whole-number part needs).
 * - From 10^15 up, and below 10^-6, the result is given as mantissa × 10^n.
 */
export function toDecimal(r, sig = 10) {
  let { n } = r;
  const { d } = r;
  if (n === 0n) return { mantissa: '0', exponent: null, exact: true };
  const sign = n < 0n ? '-' : '';
  if (n < 0n) n = -n;

  // e is the power of ten of the first digit: 10^e <= n/d < 10^(e+1).
  let e = n.toString().length - d.toString().length;
  if (e >= 0 ? n < d * pow10(e) : n * pow10(-e) < d) e -= 1;

  const scientific = (digits, exp, exact) => {
    const rest = digits.slice(1).replace(/0+$/, '');
    return { mantissa: sign + digits[0] + (rest ? `.${rest}` : ''), exponent: exp, exact };
  };

  if (n % d === 0n) {
    const whole = (n / d).toString();
    if (e < 15) return { mantissa: sign + whole, exponent: null, exact: true };
    if (whole.replace(/0+$/, '').length <= sig) return scientific(whole, e, true);
    if (e < 21) return { mantissa: sign + whole, exponent: null, exact: true };
  }

  // The first `count` significant digits, rounded half up.
  const round = (count) => {
    const shift = count - 1 - e;
    const num = shift >= 0 ? n * pow10(shift) : n;
    const den = shift >= 0 ? d : d * pow10(-shift);
    const q = (2n * num + den) / (2n * den);
    const carried = q >= pow10(count); // 9.99… rounded up to 10.0…
    return { digits: (carried ? q / 10n : q).toString(), exp: carried ? e + 1 : e, exact: num % den === 0n };
  };
  const count = e >= 15 || e < -6 ? sig : Math.max(sig, e + 1);
  let res = round(Math.max(count, EXACT_DIGITS));
  if (!res.exact) res = round(count);
  const { digits, exp, exact } = res;

  if (exp >= 15 || exp < -6) return scientific(digits, exp, exact);
  const whole = exp >= 0 ? digits.slice(0, exp + 1).padEnd(exp + 1, '0') : '0';
  const rest = (exp >= 0 ? digits.slice(exp + 1) : '0'.repeat(-exp - 1) + digits).replace(/0+$/, '');
  return { mantissa: sign + whole + (rest ? `.${rest}` : ''), exponent: null, exact };
}

/** "1609.344" or "3.15576e25": one plain ASCII form of a toDecimal() result. */
export function canonical(dec) {
  return dec.exponent == null ? dec.mantissa : `${dec.mantissa}e${dec.exponent}`;
}

// ------------------------------------------------------------- the units ----
//
// u(id, symbol, factor, group?, extra?)
//   factor  how many base units one of this unit is, exactly ("0.0254", "5/9")
//   group   which <optgroup> it is listed under in the dropdowns
//   extra   off:  offset added before scaling (temperature)
//           inv:  the unit is base = inv / value (litres per 100 km)
//           ls:   the symbol is a word, so it comes from strings.js ("s_" + ls)
//           pl:   …and has singular/plural forms ("s_" + ls + "_one"/"_other")
//           bp:   byte prefix: the symbol is bp + the local byte symbol (B, or o in French)
//           note: key of a short explanation shown when the unit is in use

function u(id, sym, f, g = null, extra = {}) {
  return { id, sym, g, f: f == null ? null : toRational(f), off: ZERO, inv: null, ls: null, pl: false, bp: null, note: null, ...extra };
}

export const CATEGORIES = [
  {
    id: 'length', // base: metre
    defaults: ['km', 'mi'],
    units: [
      u('nm', 'nm', '0.000000001', 'metric'),
      u('um', 'µm', '0.000001', 'metric'),
      u('mm', 'mm', '0.001', 'metric'),
      u('cm', 'cm', '0.01', 'metric'),
      u('m', 'm', '1', 'metric'),
      u('km', 'km', '1000', 'metric'),
      u('in', 'in', '0.0254', 'imperial'),
      u('ft', 'ft', '0.3048', 'imperial'),
      u('yd', 'yd', '0.9144', 'imperial'),
      u('mi', 'mi', '1609.344', 'imperial'),
      u('nmi', 'nmi', '1852', 'other'),
      u('chi', '市尺', '1/3', 'other', { note: 'china' }),
      u('li', '市里', '500', 'other', { note: 'china' }),
    ],
  },
  {
    id: 'mass', // base: kilogram
    defaults: ['kg', 'lb'],
    units: [
      u('ug', 'µg', '0.000000001', 'metric'),
      u('mg', 'mg', '0.000001', 'metric'),
      u('g', 'g', '0.001', 'metric'),
      u('kg', 'kg', '1', 'metric'),
      u('q', 'q', '100', 'metric'),
      u('t', 't', '1000', 'metric'),
      u('oz', 'oz', '0.028349523125', 'imperial'),
      u('lb', 'lb', '0.45359237', 'imperial'),
      u('st', 'st', '6.35029318', 'imperial'),
      u('ston', 'US tn', '907.18474', 'imperial'), // 2000 lb
      u('lton', 'UK tn', '1016.0469088', 'imperial'), // 2240 lb
      u('ct', 'ct', '0.0002', 'other'),
      u('ozt', 'oz t', '0.0311034768', 'other'), // 480 grains
      u('jin', '斤', '0.5', 'other', { note: 'china' }),
      u('liang', '两', '0.05', 'other', { note: 'china' }),
      u('momme', null, '0.00375', 'other', { ls: 'momme' }), // Japanese 匁, Korean 돈
      u('tola', null, '0.0116638038', 'other', { ls: 'tola', pl: true, note: 'tola' }), // 180 grains
    ],
  },
  {
    id: 'temperature', // base: kelvin = (value + off) × f
    defaults: ['c', 'f'],
    absolute: true,
    units: [
      u('c', '°C', '1', null, { off: toRational('273.15') }),
      u('f', '°F', '5/9', null, { off: toRational('459.67') }),
      u('k', 'K', '1'),
    ],
  },
  {
    id: 'area', // base: square metre
    defaults: ['m2', 'ft2'],
    units: [
      u('mm2', 'mm²', '0.000001', 'metric'),
      u('cm2', 'cm²', '0.0001', 'metric'),
      u('m2', 'm²', '1', 'metric'),
      u('ha', 'ha', '10000', 'metric'),
      u('km2', 'km²', '1000000', 'metric'),
      u('in2', 'in²', '0.00064516', 'imperial'),
      u('ft2', 'ft²', '0.09290304', 'imperial'),
      u('yd2', 'yd²', '0.83612736', 'imperial'),
      u('ac', 'ac', '4046.8564224', 'imperial'),
      u('mi2', 'mi²', '2589988.110336', 'imperial'),
      u('tsubo', '坪', '400/121', 'other'),
      u('jo', '畳', '1.62', 'other', { note: 'jo' }),
      u('pyeong', '평', '400/121', 'other'),
      u('mu', '亩', '2000/3', 'other', { note: 'china' }),
      u('dunam', null, '1000', 'other', { ls: 'dunam', pl: true, note: 'dunam' }),
    ],
  },
  {
    id: 'volume', // base: litre
    defaults: ['l', 'usgal'],
    units: [
      u('ml', 'mL', '0.001', 'metric'),
      u('cl', 'cL', '0.01', 'metric'),
      u('dl', 'dL', '0.1', 'metric'),
      u('l', 'L', '1', 'metric'),
      u('m3', 'm³', '1000', 'metric'),
      u('cm3', 'cm³', '0.001', 'metric'),
      u('tsp', null, '0.005', 'metric', { ls: 'tsp', note: 'spoon' }),
      u('tbsp', null, '0.015', 'metric', { ls: 'tbsp', note: 'spoon' }),
      u('cup', null, '0.25', 'metric', { ls: 'cup', pl: true, note: 'cup' }),
      u('uscup', null, '0.2365882365', 'us', { ls: 'uscup', pl: true, note: 'cup' }),
      u('usfloz', 'US fl oz', '0.0295735295625', 'us'),
      u('uspt', 'US pt', '0.473176473', 'us'),
      u('usqt', 'US qt', '0.946352946', 'us'),
      u('usgal', 'US gal', '3.785411784', 'us'), // 231 cubic inches
      u('ukfloz', 'UK fl oz', '0.0284130625', 'uk'),
      u('ukpt', 'UK pt', '0.56826125', 'uk'),
      u('ukqt', 'UK qt', '1.1365225', 'uk'),
      u('ukgal', 'UK gal', '4.54609', 'uk'),
      u('in3', 'in³', '0.016387064', 'other'),
      u('ft3', 'ft³', '28.316846592', 'other'),
      u('go', '合', '2401/13310', 'other'),
    ],
  },
  {
    id: 'speed', // base: metre per second
    defaults: ['kmh', 'mph'],
    units: [
      u('mps', 'm/s', '1'),
      u('kmh', 'km/h', '5/18'),
      u('mph', 'mph', '0.44704'),
      u('kn', 'kn', '1852/3600'),
      u('fps', 'ft/s', '0.3048'),
    ],
  },
  {
    id: 'time', // base: second
    defaults: ['h', 'min'],
    units: [
      u('ns', 'ns', '0.000000001'),
      u('usec', 'µs', '0.000001'),
      u('ms', 'ms', '0.001'),
      u('s', null, '1', null, { ls: 'sec' }),
      u('min', null, '60', null, { ls: 'min' }),
      u('h', null, '3600', null, { ls: 'h', pl: true }),
      u('d', null, '86400', null, { ls: 'd', pl: true }),
      u('wk', null, '604800', null, { ls: 'wk', pl: true }),
      u('mo', null, '2628000', null, { ls: 'mo', pl: true, note: 'calendar' }), // 365 days / 12
      u('yr', null, '31536000', null, { ls: 'yr', pl: true, note: 'calendar' }), // 365 days
    ],
  },
  {
    id: 'digital', // base: bit
    defaults: ['gb', 'mb'],
    units: [
      u('bit', 'bit', '1'),
      u('byte', null, '8', null, { bp: '' }),
      u('kbit', 'kbit', '1000', 'decimal'),
      u('mbit', 'Mbit', '1000000', 'decimal'),
      u('gbit', 'Gbit', '1000000000', 'decimal'),
      u('kb', null, '8000', 'decimal', { bp: 'k' }),
      u('mb', null, '8000000', 'decimal', { bp: 'M' }),
      u('gb', null, '8000000000', 'decimal', { bp: 'G' }),
      u('tb', null, '8000000000000', 'decimal', { bp: 'T' }),
      u('pb', null, '8000000000000000', 'decimal', { bp: 'P' }),
      u('kib', null, '8192', 'binary', { bp: 'Ki' }),
      u('mib', null, '8388608', 'binary', { bp: 'Mi' }),
      u('gib', null, '8589934592', 'binary', { bp: 'Gi' }),
      u('tib', null, '8796093022208', 'binary', { bp: 'Ti' }),
      u('pib', null, '9007199254740992', 'binary', { bp: 'Pi' }),
    ],
  },
  {
    id: 'energy', // base: joule
    defaults: ['kcal', 'kj'],
    units: [
      u('j', 'J', '1'),
      u('kj', 'kJ', '1000'),
      u('mj', 'MJ', '1000000'),
      u('cal', 'cal', '4.184', null, { note: 'kcal' }),
      u('kcal', 'kcal', '4184', null, { note: 'kcal' }),
      u('wh', 'Wh', '3600'),
      u('kwh', 'kWh', '3600000'),
      u('btu', 'BTU', '1055.05585262'), // International Table BTU
    ],
  },
  {
    id: 'pressure', // base: pascal
    defaults: ['bar', 'psi'],
    units: [
      u('pa', 'Pa', '1'),
      u('hpa', 'hPa', '100'),
      u('kpa', 'kPa', '1000'),
      u('mpa', 'MPa', '1000000'),
      u('bar', 'bar', '100000'),
      u('mbar', 'mbar', '100'),
      u('atm', 'atm', '101325'),
      u('psi', 'psi', '4.4482216152605/0.00064516'), // one pound-force on one square inch
      u('mmhg', 'mmHg', '133.322387415'),
      u('inhg', 'inHg', '3386.388640341'), // 25.4 mmHg
      u('kgfcm2', 'kgf/cm²', '98066.5'),
    ],
  },
  {
    id: 'fuel', // base: kilometre per litre
    defaults: ['l100', 'mpgus'],
    positive: true,
    units: [
      u('kml', 'km/L', '1'),
      u('l100', 'L/100 km', null, null, { inv: toRational('100') }),
      u('mpgus', 'mpg US', '1.609344/3.785411784'),
      u('mpguk', 'mpg UK', '1.609344/4.54609'),
    ],
  },
];

const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, { ...c, byId: Object.fromEntries(c.units.map((x) => [x.id, x])) }]));

// Where a traditional unit is the one people there actually reach for.
const LOCAL_DEFAULTS = {
  ja: { area: ['m2', 'tsubo'] },
  ko: { area: ['m2', 'pyeong'] },
  zh: { mass: ['kg', 'jin'] },
};

/**
 * Convert exactly. `value` is a number or a fraction from toRational().
 * Returns { ok: true, value: fraction } or { ok: false, reason } where reason is
 *   'invalid'       not a number, or an unknown unit
 *   'absoluteZero'  a temperature below 0 K
 *   'negative'      a negative fuel economy
 *   'zero'          zero has no counterpart across the L/100 km relation
 */
export function convertRational(categoryId, fromId, toId, value) {
  const cat = CAT[categoryId];
  const from = cat?.byId[fromId];
  const to = cat?.byId[toId];
  const x = value !== null && typeof value === 'object' ? value : toRational(value);
  if (!from || !to || !x) return { ok: false, reason: 'invalid' };
  if (cat.positive && x.n < 0n) return { ok: false, reason: 'negative' };

  let base;
  if (from.inv) {
    if (x.n === 0n) return { ok: false, reason: 'zero' };
    base = div(from.inv, x);
  } else {
    base = mul(add(x, from.off), from.f);
  }
  if (cat.absolute && base.n < 0n) return { ok: false, reason: 'absoluteZero' };

  if (to.inv) {
    if (base.n === 0n) return { ok: false, reason: 'zero' };
    return { ok: true, value: div(to.inv, base) };
  }
  return { ok: true, value: sub(div(base, to.f), to.off) };
}

/** Convert and round: "1.609344", "3.1536e25", or null when there is no answer. */
export function convert(categoryId, fromId, toId, value, sig = 10) {
  const res = convertRational(categoryId, fromId, toId, value);
  return res.ok ? canonical(toDecimal(res.value, sig)) : null;
}

// ---------------------------------------------------------------- the UI ----

const SUPERSCRIPT = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
const superscript = (n) => Array.from(String(n), (ch) => SUPERSCRIPT[ch]).join('');

const SWAP_ICON = ['M7 20V4', 'm3 8 4-4 4 4', 'M17 4v16', 'm13 16 4 4 4-4'];
const BIDI_MARKS = /[\u200e\u200f\u061c]/g;
const RTL_SCRIPT = /[\u0590-\u08ff]/;
const DASH = '—';
const FULL = { maximumSignificantDigits: 21 }; // the digits are already chosen; Intl must not round again

export default {
  mount(root, ctx) {
    const { t, fmt, store } = ctx;

    // ------------------------------------------------------- formatting --
    const show = (dec) => {
      const m = fmt.number(dec.mantissa, FULL);
      return dec.exponent == null ? m : `${m} × 10${superscript(dec.exponent)}`;
    };
    // What lands on the clipboard: the number alone, no thousands separators,
    // so it pastes cleanly into a form or a spreadsheet.
    const plain = (dec) => {
      const m = fmt.number(dec.mantissa, { ...FULL, useGrouping: false }).replace(BIDI_MARKS, '');
      return dec.exponent == null ? m : `${m}e${dec.exponent}`;
    };
    const symbolOf = (unit, dec) => {
      if (unit.bp != null) return unit.bp + t('s_byte');
      if (!unit.ls) return unit.sym;
      if (!unit.pl) return t(`s_${unit.ls}`);
      const n = dec ? Number(canonical(dec)) : 1;
      return t(`s_${unit.ls}_${fmt.plural(n) === 'one' ? 'one' : 'other'}`);
    };
    const nameOf = (unit) => t(`u_${unit.id}`);
    const labelOf = (unit) => {
      const name = nameOf(unit);
      const symbol = symbolOf(unit);
      return name.toLocaleLowerCase(ctx.locale) === symbol.toLocaleLowerCase(ctx.locale) ? name : t('unitLabel', { name, symbol });
    };
    // A number with its unit, kept together and in reading order whatever the
    // direction of the page: "24 km" stays left-to-right inside Arabic text,
    // "24 ساعة" runs right-to-left, and the figure itself ("-5", "3 × 10¹⁶")
    // is always left-to-right.
    const figure = (dec, attrs) => h('span', { dir: 'ltr', ...attrs }, show(dec));
    const dirOf = (symbol) => (RTL_SCRIPT.test(symbol) ? 'rtl' : 'ltr');
    const quantity = (dec, unit) => {
      const symbol = symbolOf(unit, dec);
      return h('span', { dir: dirOf(symbol) }, figure(dec), ` ${symbol}`);
    };
    // For a value dropped into a sentence: kept left-to-right and on one line.
    const isolate = (text) => `\u2066${text.replace(/ /g, '\u00a0')}\u2069`;

    // ------------------------------------------------------------ state --
    const saved = store.get('state', null) || {};
    let catId = CAT[saved.cat] ? saved.cat : CATEGORIES[0].id;
    const chosen = saved.units && typeof saved.units === 'object' && !Array.isArray(saved.units) ? { ...saved.units } : {};

    function pairFor(id) {
      const cat = CAT[id];
      const fallback = LOCAL_DEFAULTS[ctx.lang]?.[id] || cat.defaults;
      const kept = Array.isArray(chosen[id]) ? chosen[id] : [];
      const from = cat.byId[kept[0]] ? kept[0] : fallback[0];
      let to = cat.byId[kept[1]] ? kept[1] : fallback[1];
      if (to === from) to = cat.units.find((x) => x.id !== from).id;
      return [from, to];
    }

    // The value is kept as typed. If the language changed since, a number like
    // "1.234" could now read differently (1.234 in English, 1234 in German), so
    // it is rewritten the way the new language writes it.
    function initialText() {
      const text = typeof saved.value === 'string' ? saved.value.slice(0, 60) : '1';
      if (!saved.locale || saved.locale === ctx.locale) return text;
      try {
        const before = parseLocaleNumber(text, saved.locale);
        if (!Number.isFinite(before) || parseLocaleNumber(text, ctx.locale) === before) return text;
        const dec = toDecimal(toRational(before), 17);
        const rewritten = dec.exponent == null ? plain(dec) : String(before);
        return parseLocaleNumber(rewritten, ctx.locale) === before ? rewritten : text;
      } catch {
        return text; // a saved locale this browser does not know
      }
    }

    function save() {
      store.set('state', { cat: catId, units: chosen, value: input.value.slice(0, 60), locale: ctx.locale });
    }

    // --------------------------------------------------------- controls --
    const changed = () => {
      update();
      save();
      announce();
    };

    const catSelect = select(
      CATEGORIES.map((c) => ({ value: c.id, label: t(`cat_${c.id}`) })),
      {
        value: catId,
        dataset: { role: 'category' },
        onchange: (value) => {
          catId = value;
          showCategory();
          changed();
        },
      },
    );

    const input = numberInput({ value: initialText(), locale: ctx.locale, enterkeyhint: 'done', dataset: { role: 'value' }, oninput: changed });
    const errorEl = h('p', { class: 'error', id: nextId('uc-error'), hidden: true });
    const valueField = field(t('value'), input);
    valueField.append(errorEl);

    function unitChanged(which) {
      const [oldFrom, oldTo] = pairFor(catId);
      let from = fromSelect.value;
      let to = toSelect.value;
      // Picking the unit that is already on the other side swaps the two.
      if (from === to) {
        if (which === 'from') to = oldFrom;
        else from = oldTo;
        fromSelect.value = from;
        toSelect.value = to;
      }
      chosen[catId] = [from, to];
      changed();
    }
    const fromSelect = select([], { dataset: { role: 'from' }, onchange: () => unitChanged('from') });
    const toSelect = select([], { dataset: { role: 'to' }, onchange: () => unitChanged('to') });

    const swapButton = h(
      'button',
      {
        type: 'button',
        class: 'btn btn--icon',
        'aria-label': t('swapUnits'),
        title: t('swapUnits'),
        dataset: { role: 'swap' },
        onclick: () => {
          const [from, to] = pairFor(catId);
          chosen[catId] = [to, from];
          fromSelect.value = to;
          toSelect.value = from;
          changed();
        },
      },
      icon(SWAP_ICON, { size: 20 }),
    );

    // ----------------------------------------------------------- result --
    const resultLabel = h('p', { class: 'result__label' });
    const resultValue = h('p', { class: 'result__value', dataset: { role: 'result' } });
    const rateEl = h('p', { class: 'note', dataset: { role: 'rate' }, hidden: true });
    const notesEl = h('div', { class: 'stack stack--tight', dataset: { role: 'notes' }, hidden: true });
    let resultCopy = '';
    const copyResult = copyButton(() => resultCopy, { label: t('copyResult') });
    copyResult.dataset.role = 'copy-result';

    // Screen readers hear one sentence after typing pauses.
    const status = h('p', { class: 'visually-hidden', role: 'status' });
    let statusText = '';
    const announce = debounce(() => {
      status.textContent = statusText;
    }, 800);

    // -------------------------------------------- the value in every unit --
    const listTitleId = nextId('uc-all');
    const list = h('ul', { class: 'panel', style: { padding: '0', overflow: 'hidden' }, dataset: { role: 'all' } });
    let rows = [];

    function buildRows(cat) {
      rows = cat.units.map((unit, i) => {
        const name = h('span', null, nameOf(unit));
        const value = h('span', { style: { fontWeight: '600', fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }, dataset: { role: 'row-value' } });
        const row = { unit, name, value, copy: '' };
        row.button = copyButton(() => row.copy, { label: t('copyUnit', { unit: nameOf(unit) }), compact: true });
        row.el = h(
          'li',
          {
            class: 'row row--center',
            dataset: { unit: unit.id },
            style: {
              flexWrap: 'nowrap',
              gap: '0.5rem',
              paddingBlock: '0.125rem',
              paddingInline: '0.875rem 0.25rem',
              borderBlockEnd: i === cat.units.length - 1 ? '0' : '1px solid var(--line)',
            },
          },
          h('div', { class: 'row row--between', style: { flex: '1 1 0', minInlineSize: '0', alignItems: 'baseline', gap: '0 1rem' } }, name, value),
          row.button,
        );
        return row;
      });
      list.replaceChildren(...rows.map((row) => row.el));
    }

    function fillUnits(el, cat, value) {
      const top = [];
      const groups = new Map();
      for (const unit of cat.units) {
        const option = h('option', { value: unit.id }, labelOf(unit));
        if (!unit.g) top.push(option);
        else {
          if (!groups.has(unit.g)) {
            const group = h('optgroup', { label: t(`g_${unit.g}`) });
            groups.set(unit.g, group);
            top.push(group);
          }
          groups.get(unit.g).append(option);
        }
      }
      el.replaceChildren(...top);
      el.value = value;
    }

    function showCategory() {
      const cat = CAT[catId];
      const [from, to] = pairFor(catId);
      fillUnits(fromSelect, cat, from);
      fillUnits(toSelect, cat, to);
      buildRows(cat);
      // Phones show a number pad, except where a minus sign is an everyday need.
      input.setAttribute('inputmode', cat.absolute ? 'text' : 'decimal');
    }

    function update() {
      const cat = CAT[catId];
      const from = cat.byId[fromSelect.value];
      const to = cat.byId[toSelect.value];
      const typed = input.value.trim();
      const number = typed === '' ? NaN : readNumber(input);
      const x = Number.isFinite(number) ? toRational(number) : null;

      let error = '';
      let hint = '';
      let answer = null;
      if (typed !== '' && !x) {
        error = t('errNotNumber', { example: isolate(fmt.number(12.5)) });
      } else if (x) {
        const res = convertRational(cat.id, from.id, to.id, x);
        if (res.ok) answer = toDecimal(res.value);
        else if (res.reason === 'absoluteZero') error = t('errAbsoluteZero', { limit: isolate(`${show(toDecimal(sub(ZERO, from.off)))} ${symbolOf(from)}`) });
        else if (res.reason === 'negative') error = t('errNegativeFuel');
        else if (res.reason === 'zero') hint = t('zeroFuel');
      }

      errorEl.textContent = error;
      errorEl.hidden = !error;
      if (error) {
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', errorEl.id);
      } else {
        input.removeAttribute('aria-invalid');
        input.removeAttribute('aria-describedby');
      }

      const entered = x ? toDecimal(x, 17) : null;
      if (entered) resultLabel.replaceChildren(quantity(entered, from), answer && !answer.exact ? ' ≈' : ' =');
      else resultLabel.replaceChildren(t('enterValue'));

      if (answer) {
        const symbol = symbolOf(to, answer);
        resultValue.dir = dirOf(symbol);
        resultValue.replaceChildren(figure(answer, { dataset: { role: 'result-number' } }), ' ', h('span', { class: 'result__unit' }, symbol));
        resultCopy = plain(answer);
      } else {
        resultValue.dir = 'ltr';
        resultValue.replaceChildren(DASH);
        resultCopy = '';
      }
      // No answer, no highlighter: the dash is a placeholder, not a result.
      resultValue.style.backgroundImage = answer ? '' : 'none';
      resultValue.style.color = answer ? '' : 'var(--ink-soft)';
      copyResult.disabled = !answer;

      // "1 km = 0.6213711922 mi", when that is not already what is on screen.
      const one = toRational(1);
      const proportional = !cat.absolute && !from.inv && !to.inv;
      if (answer && proportional && (x.n !== 1n || x.d !== 1n)) {
        const rate = toDecimal(convertRational(cat.id, from.id, to.id, one).value);
        rateEl.replaceChildren(quantity(toDecimal(one), from), rate.exact ? ' = ' : ' ≈ ', quantity(rate, to));
        rateEl.hidden = false;
      } else {
        rateEl.hidden = true;
      }

      const notes = [...new Set([hint, from.note && t(`n_${from.note}`), to.note && t(`n_${to.note}`)].filter(Boolean))];
      notesEl.replaceChildren(...notes.map((text) => h('p', { class: 'note' }, text)));
      notesEl.hidden = notes.length === 0;

      for (const row of rows) {
        // The unit being converted from shows the value exactly as entered.
        let dec = null;
        if (x && !error) {
          if (row.unit.id === from.id) dec = entered;
          else {
            const res = convertRational(cat.id, from.id, row.unit.id, x);
            if (res.ok) dec = toDecimal(res.value);
          }
        }
        if (dec) {
          row.value.replaceChildren(quantity(dec, row.unit));
          row.copy = plain(dec);
        } else {
          row.value.replaceChildren(DASH);
          row.copy = '';
        }
        row.button.disabled = !dec;
        const target = row.unit.id === to.id;
        row.el.style.background = target ? 'var(--sunken)' : '';
        row.name.style.fontWeight = target ? '700' : '';
        if (target) row.el.setAttribute('aria-current', 'true');
        else row.el.removeAttribute('aria-current');
      }

      if (error || hint) statusText = error || hint;
      else if (answer) statusText = `${show(entered)} ${nameOf(from)} ${answer.exact ? '=' : '≈'} ${show(answer)} ${nameOf(to)}`;
      else statusText = '';
    }

    // ----------------------------------------------------------- layout --
    root.append(
      h(
        'div',
        { class: 'tool-grid' },
        h(
          'div',
          { class: 'stack' },
          h(
            'div',
            { class: 'panel stack' },
            field(t('category'), catSelect),
            valueField,
            h(
              'div',
              { class: 'row row--center', style: { flexWrap: 'nowrap' } },
              h('div', { class: 'stack', style: { flex: '1 1 0', minInlineSize: '0' } }, field(t('from'), fromSelect), field(t('to'), toSelect)),
              swapButton,
            ),
          ),
          h('div', { class: 'panel stack' }, h('div', { class: 'result' }, resultLabel, resultValue), rateEl, notesEl, h('div', { class: 'btn-row' }, copyResult)),
        ),
        h('section', { class: 'stack stack--tight', 'aria-labelledby': listTitleId }, h('h2', { class: 'panel__title', id: listTitleId }, t('allUnits')), list),
      ),
      status,
    );

    showCategory();
    update();
  },
};
