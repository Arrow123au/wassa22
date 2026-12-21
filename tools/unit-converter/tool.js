// Unit converter.
//
// All arithmetic is done on exact fractions (BigInt numerator / denominator),
// not on floating-point numbers. Conversion factors are written exactly as the
// standards define them (1 in = 0.0254 m, 1 lb = 0.45359237 kg, …), the value
// the person typed is read as the decimal they typed, and rounding happens
// once, at the very end. So 0.1 m is exactly 10 cm, 1 TiB is exactly
// 8,796,093,022,208 bits, and there is no 0.30000000000000004 anywhere.

import { h, field, select, copyButton, numberInput, parseLocaleNumber, icon, nextId, clear } from '../../assets/js/ui.js';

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
// …and the number that was typed is echoed whole up to this many.
const ECHO_DIGITS = 21;

// Powers of ten beyond this are refused: "1e999999" would otherwise be a
// number with a million digits, and the page would stop answering.
const MAX_EXPONENT = 400;

function parseDecimal(text) {
  const m = /^([+-]?)(\d*)\.?(\d*)(?:e([+-]?\d+))?$/i.exec(String(text).trim());
  if (!m || (!m[2] && !m[3])) return null;
  const e = Number(m[4] || 0);
  if (Math.abs(e) > MAX_EXPONENT) return null;
  let n = BigInt(m[2] + m[3]);
  let d = pow10(m[3].length);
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

/** The longest text read as a number. Anything longer is refused, not cut short. */
export const MAX_INPUT = 60;

const DIGIT_ZEROS = [0x0660, 0x06f0, 0x0966, 0xff10]; // Arabic-Indic, Persian, Devanagari, full-width
const PLAIN_DECIMAL = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

/**
 * The number a person typed, digit for digit.
 *
 * The shared reader decides what the text means in this language (is "1.234"
 * one and a bit, or one thousand and something?). The digits themselves are
 * then kept whole instead of going through a floating-point number, which
 * drops whatever comes after the 15th to 17th digit: "99999999999999.99" would
 * come back as "…98" and 9007199254740993 as "…992".
 *
 * Returns { value, text }: the exact fraction, and the same number as plain
 * ASCII ("-1234.56", "1.5e3"). Returns null when the text is not a number.
 */
export function readTyped(text, locale = 'en') {
  let s = '';
  for (const ch of String(text ?? '').trim()) {
    const cp = ch.codePointAt(0);
    const zero = DIGIT_ZEROS.find((start) => cp >= start && cp <= start + 9);
    s += zero ? String(cp - zero) : ch;
  }
  // The same tidying the shared reader does, so both see the same text.
  s = s
    .replace(/[\s\u00a0\u202f\u2009'’_]/g, '')
    .replace(/[\u2212\u2012\u2013\uff0d]/g, '-')
    .replace(/[\u066b\uff0e\u3002]/g, '.')
    .replace(/[\u066c\u060c\uff0c\u3001]/g, ',');
  const m = /^([^e]*)(e[+-]?\d+)?$/i.exec(s);
  if (!m) return null;
  const [, body, power = ''] = m;
  // Read without the power of ten, so a big one cannot overflow the reader.
  const value = parseLocaleNumber(body, locale);
  if (!Number.isFinite(value)) return null;
  // Either the commas group and the dot is the decimal mark, or the other way
  // round: the right reading is the one the shared reader arrived at.
  for (const reading of [body.replace(/,/g, ''), body.replace(/\./g, '').replace(',', '.')]) {
    if (!PLAIN_DECIMAL.test(reading) || Number(reading) !== value) continue;
    const exact = parseDecimal(reading + power);
    return exact && { value: exact, text: reading + power };
  }
  // Not reached while the two readers tidy text the same way; if they ever
  // differ, the shared reader's (rounded) answer is still the right number.
  const whole = parseLocaleNumber(s, locale);
  const rounded = Number.isFinite(whole) ? toRational(whole) : null;
  return rounded && { value: rounded, text: String(whole) };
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
 *
 * `full` moves the second rule's limit: a number someone typed is echoed with
 * up to 21 of its digits, and written out plainly while it has that few.
 */
export function toDecimal(r, sig = 10, full = EXACT_DIGITS) {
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
  let res = round(Math.max(count, full));
  if (!res.exact) res = round(count);
  const { digits, exp, exact } = res;

  // (An exact figure can only get here with 10^15 or more when it was typed:
  // nothing else is given more than 13 digits.)
  if (exp < -6 || exp >= 21 || (exp >= 15 && !exact)) return scientific(digits, exp, exact);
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
//           pl:   …and has plural forms ("s_" + ls + "_one" / "_other" / "_few" / "_many")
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
      u('tsp', null, '0.005', 'metric', { ls: 'tsp', pl: true, note: 'spoon' }),
      u('tbsp', null, '0.015', 'metric', { ls: 'tbsp', pl: true, note: 'spoon' }),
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
      u('s', null, '1', null, { ls: 'sec', pl: true }),
      u('min', null, '60', null, { ls: 'min', pl: true }),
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

// Looked up through Maps, so that a name like "constructor" or "__proto__"
// (from damaged saved state, say) is simply not found.
const CAT = new Map(CATEGORIES.map((c) => [c.id, { ...c, byId: new Map(c.units.map((x) => [x.id, x])) }]));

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
  const cat = CAT.get(categoryId);
  const from = cat?.byId.get(fromId);
  const to = cat?.byId.get(toId);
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
const BIDI_MARKS = /[\u200e\u200f\u061c\u2066-\u2069]/g;
const RTL_SCRIPT = /[\u0590-\u08ff]/;
const DASH = '—';
// The plural forms a word unit can take besides the general one ("other").
const PLURAL_FORMS = ['one', 'few', 'many'];
// The sizes a figure steps down through until it fits on one line.
const RESULT_SIZES = ['', 'var(--step-2)', 'var(--step-1)', 'var(--step-0)'];
const SMALL_SIZES = ['', 'var(--step--1)', '0.75rem'];
const same = (a, b) => a.n === b.n && a.d === b.d;

export default {
  mount(root, ctx) {
    const { t, fmt, store } = ctx;
    let alive = true;

    // ------------------------------------------------------- formatting --
    // toDecimal() has already chosen the digits, exactly; here they are only
    // dressed for the language. The whole part goes through Intl (as a BigInt
    // once it is too long for a plain number) and the decimals are added by
    // hand: browsers from before 2022 turn a decimal string into a
    // floating-point number first, and would change every digit after the 17th.
    const parts = new Intl.NumberFormat(ctx.locale).formatToParts(-1.5);
    const decimalMark = parts.find((p) => p.type === 'decimal')?.value || '.';
    const minusSign = parts.find((p) => p.type === 'minusSign')?.value || '-';
    const localDigits = Array.from({ length: 10 }, (_, i) => fmt.number(i));
    const wholePart = (whole, options) => {
      // Up to 15 digits a plain number is exact, in every browser there is.
      if (whole.length <= 15) return fmt.number(Number(whole), options);
      try {
        return fmt.number(BigInt(whole), options);
      } catch {
        return fmt.number(Number(whole), options); // rounded beats not opening
      }
    };
    const write = (mantissa, grouped) => {
      const [, minus, whole, decimals] = /^(-?)(\d+)(?:\.(\d+))?$/.exec(mantissa);
      let text = wholePart(whole, grouped ? undefined : { useGrouping: false });
      if (decimals) text += decimalMark + Array.from(decimals, (d) => localDigits[d]).join('');
      return minus ? minusSign + text : text;
    };
    const show = (dec) => {
      const m = write(dec.mantissa, true);
      return dec.exponent == null ? m : `${m} × 10${superscript(dec.exponent)}`;
    };
    // What lands on the clipboard: the number alone, no thousands separators,
    // so it pastes cleanly into a form or a spreadsheet.
    const plain = (dec) => {
      const m = write(dec.mantissa, false).replace(BIDI_MARKS, '');
      return dec.exponent == null ? m : `${m}e${dec.exponent}`;
    };
    // Which plural form a word unit takes after this figure: "1 day", "3 days";
    // in Arabic "3 أيام", "11 يومًا", "100 يوم". A long whole number is judged
    // by its last two digits (a floating-point number would get them wrong),
    // which is all that tells these forms apart in the ten languages.
    const pluralOf = (dec) => {
      const digits = dec.mantissa.replace('-', '');
      const short = dec.exponent != null || digits.includes('.') || digits.length <= 15;
      const form = fmt.plural(short ? Math.abs(Number(canonical(dec))) : 100 + Number(digits.slice(-2)));
      return PLURAL_FORMS.includes(form) ? form : 'other';
    };
    const symbolOf = (unit, dec) => {
      if (unit.bp != null) return unit.bp + t('s_byte');
      if (!unit.ls) return unit.sym;
      if (!unit.pl) return t(`s_${unit.ls}`);
      return t(`s_${unit.ls}_${dec ? pluralOf(dec) : 'one'}`);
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
    // is always left-to-right and never wraps in the middle (see fit()).
    const figure = (dec, attrs) => h('span', { dir: 'ltr', 'data-figure': '', style: { whiteSpace: 'nowrap' }, ...attrs }, show(dec));
    const dirOf = (symbol) => (RTL_SCRIPT.test(symbol) ? 'rtl' : 'ltr');
    const quantity = (dec, unit) => {
      const symbol = symbolOf(unit, dec);
      return h('span', { dir: dirOf(symbol) }, figure(dec), ` ${symbol}`);
    };
    // For a value dropped into a sentence: kept left-to-right and on one line.
    const isolate = (text) => `\u2066${text.replace(/ /g, '\u00a0')}\u2069`;

    // ------------------------------------------------------------ state --
    // Whatever was saved is checked piece by piece: a damaged entry must not
    // keep the tool from opening.
    const saved = store.get('state', null) || {};
    let catId = typeof saved.cat === 'string' && CAT.has(saved.cat) ? saved.cat : CATEGORIES[0].id;
    const chosen = {};
    for (const [id, cat] of CAT) {
      const kept = saved.units?.[id];
      if (Array.isArray(kept) && cat.byId.has(kept[0]) && cat.byId.has(kept[1]) && kept[0] !== kept[1]) chosen[id] = [kept[0], kept[1]];
    }

    const pairFor = (id) => chosen[id] || LOCAL_DEFAULTS[ctx.lang]?.[id] || CAT.get(id).defaults;

    // The value is kept as typed. If the language changed since, a number like
    // "1.234" could now read differently (1.234 in English, 1234 in German), so
    // it is rewritten the way the new language writes it — digit for digit.
    function initialText() {
      const text = typeof saved.value === 'string' && saved.value.length <= MAX_INPUT ? saved.value : '1';
      if (typeof saved.locale !== 'string' || saved.locale === ctx.locale) return text;
      try {
        const before = readTyped(text, saved.locale);
        if (!before) return text;
        const now = readTyped(text, ctx.locale);
        if (now && same(now.value, before.value)) return text;
        const rewritten = before.text.replace('.', decimalMark);
        const check = readTyped(rewritten, ctx.locale);
        return check && same(check.value, before.value) ? rewritten : text;
      } catch {
        return text; // a saved locale this browser does not know
      }
    }

    let keptValue = initialText();
    function save() {
      // A number too long to read is not kept: cut short it would come back
      // as a different number.
      const typed = input.value.trim();
      if (typed.length <= MAX_INPUT) keptValue = typed;
      store.set('state', { cat: catId, units: chosen, value: keptValue, locale: ctx.locale });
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

    const input = numberInput({ value: keptValue, locale: ctx.locale, enterkeyhint: 'done', dataset: { role: 'value' }, oninput: changed });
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
    // Safari lets the chosen unit's name run on past a select too narrow for
    // it (Chrome and Firefox clip it), and that pushes the page sideways on a
    // phone ("リットル毎100キロメートル" in Japanese does).
    for (const box of [catSelect, fromSelect, toSelect]) box.style.overflow = 'hidden';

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

    // Screen readers hear one sentence once typing pauses: the answer, or
    // what is in its way.
    const status = h('p', { class: 'visually-hidden', role: 'status' });
    let statusText = '';
    let statusTimer = 0;
    const announce = () => {
      clearTimeout(statusTimer);
      statusTimer = setTimeout(() => {
        status.textContent = statusText;
      }, 800);
    };

    // -------------------------------------------- the value in every unit --
    const listTitleId = nextId('uc-all');
    const list = h('ul', { class: 'panel', style: { padding: '0', overflow: 'hidden' }, dataset: { role: 'all' } });
    let rows = [];

    function buildRows(cat) {
      rows = cat.units.map((unit, i) => {
        const name = h('span', null, nameOf(unit));
        const value = h('span', { style: { fontWeight: '600', fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }, dataset: { role: 'row-value' } });
        const text = h('div', { class: 'row row--between', style: { flex: '1 1 0', minInlineSize: '0', alignItems: 'baseline', gap: '0 1rem' } }, name, value);
        const row = { unit, name, value, text, copy: '' };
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
              paddingInline: '0.6875rem 0.25rem',
              // Coloured for the unit converted to: a mark that shows in both themes.
              borderInlineStart: '0.1875rem solid transparent',
              borderBlockEnd: i === cat.units.length - 1 ? '0' : '1px solid var(--line)',
            },
          },
          text,
          row.button,
        );
        return row;
      });
      clear(list).append(...rows.map((row) => row.el));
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
      clear(el).append(...top);
      el.value = value;
    }

    function showCategory() {
      const cat = CAT.get(catId);
      const [from, to] = pairFor(catId);
      fillUnits(fromSelect, cat, from);
      fillUnits(toSelect, cat, to);
      buildRows(cat);
      // Phones show a number pad, except where a minus sign is an everyday need.
      input.setAttribute('inputmode', cat.absolute ? 'text' : 'decimal');
    }

    function update() {
      const cat = CAT.get(catId);
      const from = cat.byId.get(fromSelect.value);
      const to = cat.byId.get(toSelect.value);
      const typed = input.value.trim();
      const tooLong = typed.length > MAX_INPUT;
      const x = typed === '' || tooLong ? null : readTyped(typed, ctx.locale)?.value || null;

      let error = '';
      let hint = '';
      let answer = null;
      if (tooLong) {
        error = t('errTooLong', { max: isolate(fmt.number(MAX_INPUT)) });
      } else if (typed !== '' && !x) {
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

      // The value as it was understood, in full up to 21 digits. "=" is only
      // written when neither side of it has been rounded.
      const entered = x ? toDecimal(x, 10, ECHO_DIGITS) : null;
      const exactly = Boolean(answer && answer.exact && entered.exact);
      if (entered) clear(resultLabel).append(quantity(entered, from), answer && !exactly ? ' ≈' : ' =');
      else clear(resultLabel).append(t('enterValue'));

      if (answer) {
        const symbol = symbolOf(to, answer);
        resultValue.dir = dirOf(symbol);
        // The unit stays readable when a long figure has stepped the type down.
        clear(resultValue).append(figure(answer, { dataset: { role: 'result-number' } }), ' ', h('span', { class: 'result__unit', style: { fontSize: 'max(0.55em, 0.75rem)' } }, symbol));
        resultCopy = plain(answer);
      } else {
        resultValue.dir = 'ltr';
        clear(resultValue).append(DASH);
        resultCopy = '';
      }
      // No answer, no highlighter: the dash is a placeholder, not a result.
      resultValue.style.backgroundImage = answer ? '' : 'none';
      resultValue.style.color = answer ? '' : 'var(--ink-soft)';
      copyResult.disabled = !answer;

      // "1 km = 0.6213711922 mi", when that is not already what is on screen.
      const one = toRational(1);
      const proportional = !cat.absolute && !from.inv && !to.inv;
      if (answer && proportional && !same(x, one)) {
        const rate = toDecimal(convertRational(cat.id, from.id, to.id, one).value);
        clear(rateEl).append(quantity(toDecimal(one), from), rate.exact ? ' = ' : ' ≈ ', quantity(rate, to));
        rateEl.hidden = false;
      } else {
        clear(rateEl);
        rateEl.hidden = true;
      }

      const notes = [...new Set([hint, from.note && t(`n_${from.note}`), to.note && t(`n_${to.note}`)].filter(Boolean))];
      clear(notesEl).append(...notes.map((text) => h('p', { class: 'note' }, text)));
      notesEl.hidden = notes.length === 0;

      for (const row of rows) {
        // The unit being converted from shows the value as entered.
        let dec = null;
        if (x && !error) {
          if (row.unit.id === from.id) dec = entered;
          else {
            const res = convertRational(cat.id, from.id, row.unit.id, x);
            if (res.ok) dec = toDecimal(res.value);
          }
        }
        if (dec) {
          clear(row.value).append(quantity(dec, row.unit));
          row.copy = plain(dec);
        } else {
          clear(row.value).append(DASH);
          row.copy = '';
        }
        row.button.disabled = !dec;
        const target = row.unit.id === to.id;
        row.el.style.background = target ? 'var(--sunken)' : '';
        row.el.style.borderInlineStartColor = target ? 'var(--blue)' : 'transparent';
        row.name.style.fontWeight = target ? '700' : '';
        if (target) row.el.setAttribute('aria-current', 'true');
        else row.el.removeAttribute('aria-current');
      }

      if (error || hint) statusText = error || hint;
      else if (answer) statusText = t(exactly ? 'spokenExact' : 'spokenRounded', { from: nameOf(from), value: show(entered), to: nameOf(to), result: show(answer) });
      else statusText = '';
      statusText = statusText.replace(BIDI_MARKS, '');

      fit();
    }

    // ------------------------------------------- figures stay in one piece --
    // A long figure must not wrap in the middle: "9,223,372,036,854,77" over
    // "5,808" reads as two numbers. So figures do not wrap, and where one is
    // too wide for its line the type steps down a size. Only when the smallest
    // size is still too wide may the figure break, rather than run off the
    // screen.
    const overflows = (el) => el.scrollWidth > el.clientWidth;

    function fitResult() {
      const number = resultValue.querySelector('[data-figure]');
      resultValue.style.fontSize = '';
      if (!number) return;
      number.style.whiteSpace = 'nowrap';
      const unit = resultValue.querySelector('.result__unit');
      const oneLine = () => !overflows(resultValue) && unit.getBoundingClientRect().top < number.getBoundingClientRect().bottom;
      // First choice: the number and its unit side by side, with the stroke
      // of highlighter under both.
      for (const size of RESULT_SIZES) {
        resultValue.style.fontSize = size;
        if (oneLine()) return;
      }
      // Otherwise the number on a line of its own, as large as it fits.
      for (const size of RESULT_SIZES) {
        resultValue.style.fontSize = size;
        if (!overflows(resultValue)) return;
      }
      number.style.whiteSpace = '';
    }

    function fit() {
      fitResult();
      // [the box that must not overflow, the element whose type steps down]
      const jobs = [[resultLabel, resultLabel], [rateEl, rateEl], ...rows.map((row) => [row.text, row.value])]
        .map(([frame, box]) => ({ frame, box, figures: [...box.querySelectorAll('[data-figure]')] }))
        .filter((job) => job.figures.length);
      for (const job of jobs) {
        job.box.style.fontSize = '';
        for (const el of job.figures) el.style.whiteSpace = 'nowrap';
      }
      // Every figure is measured before anything is changed, so each step
      // costs one layout however many rows there are.
      let waiting = jobs;
      for (let step = 1; step <= SMALL_SIZES.length && waiting.length; step += 1) {
        waiting = waiting.filter((job) => overflows(job.frame));
        for (const job of waiting) {
          if (step < SMALL_SIZES.length) job.box.style.fontSize = SMALL_SIZES[step];
          else for (const el of job.figures) el.style.whiteSpace = '';
        }
      }
    }

    // Turning the phone changes how much room there is. Figures are fitted
    // again on the next frame, so the observer is not answering its own change.
    // One case must not be answered at all: on a desktop, a scrollbar that
    // appears with the larger type and goes with the smaller would have two
    // widths take turns for ever. When they start to, the fit made for the
    // narrower one stays.
    const widths = [];
    let fittedAt = 0;
    const watcher =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => {
            const width = root.clientWidth;
            const n = widths.length;
            if (width === widths[n - 1]) return;
            const takingTurns = n >= 3 && width === widths[n - 2] && widths[n - 1] === widths[n - 3];
            if (takingTurns && width > widths[n - 1] && performance.now() - fittedAt < 500) return;
            widths.push(width);
            if (n >= 3) widths.shift();
            fittedAt = performance.now();
            requestAnimationFrame(() => {
              if (alive) fit();
            });
          })
        : null;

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
    watcher?.observe(root);

    return () => {
      alive = false;
      clearTimeout(statusTimer);
      watcher?.disconnect();
    };
  },
};
