// Percentage calculator: eight everyday percentage questions.
//
// All arithmetic is done on exact fractions (BigInt numerator / denominator),
// read digit for digit from the decimal the person typed (never through a
// floating-point number), and rounded once, for display. So
// 10% of 0.3 is 0.03 and not 0.030000000000000002, 7 out of 100 is 7% and not
// 7.000000000000001%, and a 15% tip on 6.70 is 1.005, which rounds to 1.01 the
// way a person rounds it, not to 1.00 the way a float does.

import { h, clear, field, select, segmented, copyButton, numberInput, parseLocaleNumber, debounce } from '../../assets/js/ui.js';

// ------------------------------------------------------- exact fractions ----

const abs = (x) => (x < 0n ? -x : x);
const pow10 = (k) => 10n ** BigInt(k);

function gcd(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}

function make(n, d = 1n) {
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const g = gcd(abs(n), d);
  return g > 1n ? { n: n / g, d: d / g } : { n, d };
}

const ZERO = make(0n);
const ONE = make(1n);
const HUNDRED = make(100n);
const add = (a, b) => make(a.n * b.d + b.n * a.d, a.d * b.d);
const sub = (a, b) => make(a.n * b.d - b.n * a.d, a.d * b.d);
const mul = (a, b) => make(a.n * b.n, a.d * b.d);
const div = (a, b) => make(a.n * b.d, a.d * b.n);
const isZero = (a) => a.n === 0n;
const sign = (a) => (a.n > 0n ? 1 : a.n < 0n ? -1 : 0);
const absolute = (a) => make(abs(a.n), a.d);

/**
 * An exact fraction from a JS number (read as its shortest decimal form, which
 * is what the person typed) or a decimal string. Fractions pass through.
 * Returns null for anything that is not a finite number.
 */
export function rat(x) {
  if (x != null && typeof x === 'object' && typeof x.n === 'bigint' && typeof x.d === 'bigint') return x;
  if (typeof x === 'number' ? !Number.isFinite(x) : typeof x !== 'string') return null;
  const m = /^([+-]?)(\d*)\.?(\d*)(?:e([+-]?\d+))?$/i.exec(String(x).trim());
  if (!m || (!m[2] && !m[3])) return null;
  const e = Number(m[4] || 0);
  if (Math.abs(e) > 400) return null;
  let n = BigInt(m[2] + m[3]);
  let d = pow10(m[3].length);
  if (e > 0) n *= pow10(e);
  else if (e < 0) d *= pow10(-e);
  return make(m[1] === '-' ? -n : n, d);
}

const DIGIT_ZEROS = [0x0660, 0x06f0, 0x0966, 0xff10]; // Arabic-Indic, Persian, Devanagari, full-width

/**
 * The number a person typed, as a plain decimal string ("-1234.56"). The
 * shared reader decides what the text means in this language (is "1.234" one
 * and a bit, or one thousand and something?); the same digits are then kept
 * whole, because a double drops whatever comes after the 15th to 17th digit
 * and "99999999999999.99" would come back as "…98". Returns null when the text
 * is not a number.
 */
export function exactDecimal(text, locale = 'en') {
  const value = parseLocaleNumber(text, locale);
  if (!Number.isFinite(value)) return null;
  let s = '';
  for (const ch of String(text)) {
    const cp = ch.codePointAt(0);
    const zero = DIGIT_ZEROS.find((start) => cp >= start && cp <= start + 9);
    s += zero ? String(cp - zero) : ch;
  }
  s = s
    .replace(/[\s\u00a0\u202f\u2009'’_]/g, '')
    .replace(/[\u2212\u2012\u2013\uff0d]/g, '-')
    .replace(/[\u066b\uff0e\u3002]/g, '.')
    .replace(/[\u066c\uff0c\u3001]/g, ',');
  // Either the commas group and the dot is the decimal mark or the other way
  // round: the right reading is the one that gives the value the shared
  // reader arrived at.
  for (const reading of [s.replace(/,/g, ''), s.replace(/\./g, '').replace(',', '.')]) {
    const r = rat(reading);
    if (r && Number(reading) === value && isZero(r) === (value === 0)) return reading;
  }
  return String(value);
}

/** floor(log10(|r|)) for a non-zero fraction. */
function magnitude(r) {
  const n = abs(r.n);
  let e = n.toString().length - r.d.toString().length;
  if (e >= 0 ? n < r.d * pow10(e) : n * pow10(-e) < r.d) e -= 1;
  return e;
}

/**
 * r × 10^places rounded to a whole number, halves away from zero (the rounding
 * people do by hand, and the one shops use). `exact` says nothing was lost.
 */
export function roundAt(r, places) {
  const num = places >= 0 ? r.n * pow10(places) : r.n;
  const den = places >= 0 ? r.d : r.d * pow10(-places);
  let int = num / den;
  const rem = num % den;
  if (abs(rem) * 2n >= den) int += num < 0n ? -1n : 1n;
  return { int, exact: rem === 0n };
}

/** The decimal `int / 10^scale` written out: decimalString(-1250n, 2) → "-12.50". */
export function decimalString(int, scale = 0) {
  let s = abs(int).toString();
  if (scale > 0) {
    s = s.padStart(scale + 1, '0');
    s = `${s.slice(0, -scale)}.${s.slice(-scale)}`;
  }
  return int < 0n ? `-${s}` : s;
}

/** A fraction rounded to a fixed number of decimal places, as a plain string. */
export function fixed(r, places = 2) {
  return decimalString(roundAt(rat(r), places).int, places);
}

/** The nearest JS number to an exact fraction. */
export function toNumber(r) {
  if (isZero(r)) return 0;
  const shift = 24 - magnitude(r); // 25 significant digits: more than a double holds
  return Number(`${roundAt(r, shift).int}e${-shift}`);
}

const SCI_FROM = 15; // 10^15 and up is written as m × 10^n
const SCI_BELOW = -6; // and so is anything under 0.000001

/**
 * Round an exact fraction for display.
 * Returns { int, scale, exponent, exact }: the figure is int / 10^scale, times
 * 10^exponent when `exponent` is not null (numbers too large or too small to
 * read comfortably). `exact` says whether the figure is the true value.
 *
 * - `decimals` set: exactly that many decimal places (money).
 * - otherwise: up to `maxDecimals` places, and for numbers under 1 at least
 *   `sig` significant digits, with trailing zeros dropped.
 */
export function toDisplay(r, { decimals = null, sig = 6, maxDecimals = 6 } = {}) {
  if (isZero(r)) return { int: 0n, scale: decimals ?? 0, exponent: null, exact: true };
  let e = magnitude(r);
  if (e >= SCI_FROM || (decimals == null && e <= SCI_BELOW - 1)) {
    let { int, exact } = roundAt(r, sig - 1 - e);
    let scale = sig - 1;
    if (abs(int) >= pow10(sig)) {
      // 9.999996 rounded up to 10.00000: shift to 1.00000 × 10^(e+1)
      int /= 10n;
      e += 1;
    }
    while (scale > 0 && int % 10n === 0n) {
      int /= 10n;
      scale -= 1;
    }
    return { int, scale, exponent: e, exact };
  }
  if (decimals != null) {
    const { int, exact } = roundAt(r, decimals);
    return { int, scale: decimals, exponent: null, exact };
  }
  let scale = Math.min(20, Math.max(maxDecimals, sig - 1 - e));
  let { int, exact } = roundAt(r, scale);
  while (scale > 0 && int % 10n === 0n) {
    int /= 10n;
    scale -= 1;
  }
  return { int, scale, exponent: null, exact };
}

// ----------------------------------------------------------- the maths ----
// Every function takes plain numbers (or decimal strings) and returns exact
// fractions; use toNumber() or fixed() to read them. null means an argument
// was not a number.

/** What is `percent`% of `number`? */
export function percentOf(percent, number) {
  const p = rat(percent);
  const x = rat(number);
  if (!p || !x) return null;
  return { value: div(mul(x, p), HUNDRED) };
}

/** `part` is what percent of `whole`? */
export function whatPercent(part, whole) {
  const a = rat(part);
  const b = rat(whole);
  if (!a || !b) return null;
  if (isZero(b)) return { error: 'zero' };
  return { percent: mul(div(a, b), HUNDRED) };
}

/**
 * Percentage change from one value to another, measured against the size of
 * the starting value so that a rise is always positive (−50 → −25 is +50%).
 */
export function percentChange(from, to) {
  const a = rat(from);
  const b = rat(to);
  if (!a || !b) return null;
  const difference = sub(b, a);
  const direction = sign(difference) > 0 ? 'increase' : sign(difference) < 0 ? 'decrease' : 'none';
  if (isZero(difference)) return { percent: ZERO, difference, direction };
  if (isZero(a)) return { error: 'zero', difference, direction };
  return { percent: mul(div(difference, absolute(a)), HUNDRED), difference, direction };
}

/** `number` increased and decreased by `percent`%. */
export function adjustBy(number, percent) {
  const x = rat(number);
  const p = rat(percent);
  if (!x || !p) return null;
  const amount = div(mul(x, p), HUNDRED);
  return { increased: add(x, amount), decreased: sub(x, amount), amount };
}

/**
 * A price after one or two discounts (the second is taken off the already
 * reduced price) and an optional tax added at the end.
 */
export function discountPrice(price, off, off2 = 0, tax = 0) {
  const x = rat(price);
  const d1 = rat(off);
  const d2 = rat(off2);
  const tx = rat(tax);
  if (!x || !d1 || !d2 || !tx) return null;
  const keep = mul(div(sub(HUNDRED, d1), HUNDRED), div(sub(HUNDRED, d2), HUNDRED));
  const discounted = mul(x, keep);
  const taxAmount = div(mul(discounted, tx), HUNDRED);
  return {
    discounted,
    saved: sub(x, discounted),
    totalOff: mul(sub(ONE, keep), HUNDRED),
    taxAmount,
    final: add(discounted, taxAmount),
  };
}

/**
 * A bill with a tip, split between people. `step` rounds each share up to the
 * next multiple of that amount (0 = leave it alone); `extra` is what the
 * rounding collects on top of the bill and tip.
 */
export function tipSplit(bill, tip = 0, people = 1, step = 0) {
  const b = rat(bill);
  const tp = rat(tip);
  const k = rat(people);
  const st = rat(step);
  if (!b || !tp || !k || k.d !== 1n || k.n < 1n) return null;
  const tipAmount = div(mul(b, tp), HUNDRED);
  const total = add(b, tipAmount);
  const share = div(total, k);
  let perPerson = share;
  if (st && sign(st) > 0) {
    const q = div(share, st);
    let whole = q.n / q.d;
    if (q.n % q.d !== 0n && q.n > 0n) whole += 1n; // ceiling
    perPerson = mul(make(whole), st);
  }
  const collected = mul(perPerson, k);
  return { tipAmount, total, share, perPerson, collected, extra: sub(collected, total), rounded: sign(sub(perPerson, share)) !== 0 };
}

/** `part` is `percent`% of what number? */
export function wholeFrom(part, percent) {
  const a = rat(part);
  const p = rat(percent);
  if (!a || !p) return null;
  if (isZero(p)) return { error: 'zero' };
  return { value: div(mul(a, HUNDRED), p) };
}

/** The price before tax, given the price including tax and the tax rate. */
export function removeTax(gross, rate) {
  const g = rat(gross);
  const r = rat(rate);
  if (!g || !r) return null;
  const factor = add(HUNDRED, r);
  if (isZero(factor)) return { error: 'zero' };
  const net = div(mul(g, HUNDRED), factor);
  return { net, tax: sub(g, net) };
}

// ------------------------------------------------------------- the tool ----

const MODES = ['of', 'what', 'change', 'adjust', 'discount', 'tip', 'whole', 'untax'];
const MONEY_MODES = new Set(['discount', 'tip', 'untax']);
const DECIMAL_CHOICES = [0, 2, 3];
const STEP_CHOICES = [0, 1, 5, 10, 100, 1000];
const TIP_PRESETS = [0, 5, 10, 15, 20];
const MAX_LEN = 40;

// Each number box: which label it carries, the letter that ties it to the
// question, and what counts as a sensible value.
const FIELDS = {
  of: [
    { key: 'percent', label: 'f_percent', letter: 'X' },
    { key: 'number', label: 'f_number', letter: 'Y' },
  ],
  what: [
    { key: 'part', label: 'f_number', letter: 'X' },
    { key: 'whole', label: 'f_total', letter: 'Y' },
  ],
  change: [
    { key: 'from', label: 'f_from', letter: 'X', signed: true },
    { key: 'to', label: 'f_to', letter: 'Y', signed: true },
  ],
  adjust: [
    { key: 'number', label: 'f_number', letter: 'X' },
    { key: 'percent', label: 'f_percent', letter: 'Y' },
  ],
  discount: [
    { key: 'price', label: 'f_price' },
    { key: 'off', label: 'f_off', check: 'pct100' },
    { key: 'off2', label: 'f_off2', hint: 'h_off2', check: 'pct100', optional: true },
    { key: 'tax', label: 'f_tax', hint: 'h_tax', check: 'nonneg', optional: true },
  ],
  tip: [
    { key: 'bill', label: 'f_bill' },
    { key: 'tip', label: 'f_tip', check: 'nonneg', optional: true },
    { key: 'people', label: 'f_people', check: 'people', optional: true, whole: true, initial: '1' },
  ],
  whole: [
    { key: 'part', label: 'f_number', letter: 'X' },
    { key: 'percent', label: 'f_percent', letter: 'Y' },
  ],
  untax: [
    { key: 'gross', label: 'f_gross' },
    { key: 'rate', label: 'f_tax', check: 'nonneg' },
  ],
};

function blankValues() {
  const values = {};
  for (const mode of MODES) {
    values[mode] = {};
    for (const f of FIELDS[mode]) values[mode][f.key] = f.initial || '';
  }
  return values;
}

const LRI = '\u2066';
const PDI = '\u2069';
const BIDI_MARKS = /[\u200e\u200f\u061c\u2066-\u2069]/g;
const SUPERSCRIPT = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
const superscript = (n) => Array.from(String(n), (ch) => SUPERSCRIPT[ch]).join('');

// People type "15%" into a percentage box and "$80" into a price box, and an
// Arabic keyboard writes its own comma (،) where others write ",".
const tidy = (text) =>
  String(text)
    .replace(/[%\u066a\uff05\ufe6a\p{Sc}]/gu, '')
    .replace(/\u060c/g, ',')
    .trim();

function decimalMark(locale) {
  try {
    return new Intl.NumberFormat(locale).formatToParts(1.5).find((p) => p.type === 'decimal')?.value || '.';
  } catch {
    return '.';
  }
}

// "1.234" is one and a bit in English and one thousand and something in
// German. When the language changes, numbers already typed are rewritten the
// way the new language writes them, so they keep their value.
function relocalise(text, from, to) {
  const s = exactDecimal(tidy(text), from);
  if (s == null) return text;
  return /e/i.test(s) ? s : s.replace('.', decimalMark(to));
}

// A locale tag read back from storage is only trusted if Intl knows it.
function knownLocale(tag) {
  try {
    return typeof tag === 'string' && Intl.NumberFormat.supportedLocalesOf(tag).length > 0;
  } catch {
    return false;
  }
}

// The box that holds the price in each money question.
const MONEY_BOX = { discount: 'price', tip: 'bill', untax: 'gross' };
// Figures in the grid step down in size rather than break in the middle. The
// last step, the size of the label above, is for fonts with wide digits (in
// Arabic, Firefox on Linux draws "1,419,753.07" a pixel too wide for a
// 360 px phone at the step before).
const FIGURE_SIZES = ['', 'var(--step-1)', 'var(--step-0)', 'var(--step--1)'];

export default {
  mount(root, ctx) {
    const { t, tc, fmt, store } = ctx;
    let alive = true;

    // ------------------------------------------------------------ state --
    const saved = store.get('state', null);
    const old = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    const state = {
      mode: MODES.includes(old.mode) ? old.mode : 'of',
      dir: old.dir === 'down' ? 'down' : 'up',
      decimals: DECIMAL_CHOICES.includes(old.decimals) ? old.decimals : null,
      step: STEP_CHOICES.includes(old.step) ? old.step : 0,
      values: blankValues(),
    };
    for (const mode of MODES) {
      for (const f of FIELDS[mode]) {
        const v = old.values?.[mode]?.[f.key];
        if (typeof v === 'string') state.values[mode][f.key] = v.slice(0, MAX_LEN);
      }
    }
    const savedLocale = knownLocale(old.locale) ? old.locale : null;
    if (savedLocale && savedLocale !== ctx.locale && decimalMark(savedLocale) !== decimalMark(ctx.locale)) {
      for (const mode of MODES) {
        for (const key of Object.keys(state.values[mode])) {
          state.values[mode][key] = relocalise(state.values[mode][key], savedLocale, ctx.locale);
        }
      }
    }
    const save = () => store.set('state', { ...state, locale: ctx.locale });
    if (savedLocale && savedLocale !== ctx.locale) save();

    // Yen and won have no smaller unit, so prices start without decimals there
    // — until the price typed has some (a bill of 84.50 is not in yen).
    function places() {
      if (state.decimals != null) return state.decimals;
      if (ctx.lang !== 'ja' && ctx.lang !== 'ko') return 2;
      const key = MONEY_BOX[state.mode];
      const r = key && inputs[key] ? readField(key) : {};
      return r.ok && (r.x.d !== 1n || /\.\d/.test(r.text)) ? 2 : 0;
    }

    // ------------------------------------------------------- formatting --
    // A rounded figure in the current language. `percent` adds the percent
    // sign where the language puts it ("20%", "20 %"); `sign` shows a plus.
    function numText(dec, { percent = false, sign: showSign = false, fixed: keepZeros = false } = {}) {
      const frac = Math.min(dec.scale, 20);
      const options = {
        style: percent ? 'percent' : 'decimal',
        minimumFractionDigits: keepZeros && dec.exponent == null ? frac : 0,
        maximumFractionDigits: frac,
      };
      if (showSign) options.signDisplay = 'exceptZero';
      const text = fmt.number(decimalString(dec.int, dec.scale + (percent ? 2 : 0)), options);
      if (dec.exponent == null) return text;
      return text.replace(/(\d)(?=\D*$)/, `$1 × 10${superscript(dec.exponent)}`);
    }
    // What lands on the clipboard: the number alone, no thousands separators
    // and no percent sign, so it pastes cleanly into a form or a spreadsheet.
    function plainText(dec, { fixed: keepZeros = false } = {}) {
      const frac = Math.min(dec.scale, 20);
      const text = fmt
        .number(decimalString(dec.int, dec.scale), { useGrouping: false, minimumFractionDigits: keepZeros && dec.exponent == null ? frac : 0, maximumFractionDigits: frac })
        .replace(BIDI_MARKS, '');
      return dec.exponent == null ? text : `${text}e${dec.exponent}`;
    }
    const WIDE = { sig: 15, maxDecimals: 15 };
    // A number as the person entered it, for sentences and formulas.
    const typed = (value, options) => numText(toDisplay(rat(value), WIDE), options);
    // In a formula, a negative number and one written as m × 10^n go in
    // brackets, so "1 ÷ (2 × 10⁻⁷)" cannot be read as "(1 ÷ 2) × 10⁻⁷".
    const operand = (value) => {
      const dec = toDisplay(rat(value), WIDE);
      const text = numText(dec);
      return sign(rat(value)) < 0 || dec.exponent != null ? `(${text})` : text;
    };
    // Kept left-to-right and in one piece inside a right-to-left sentence.
    // Left-to-right languages need no marks, and get none: the text stays
    // clean for screen readers, for searching the page and for copying.
    const iso = ctx.dir === 'rtl' ? (text) => `${LRI}${text}${PDI}` : (text) => text;
    const percentLetter = (letter) => fmt.number(0.01, { style: 'percent' }).replace('1', letter);
    const inSentence = (value, letter, percent = false) => iso(value == null ? (percent ? percentLetter(letter) : letter) : typed(value, { percent }));
    const money = (r) => ({ dec: toDisplay(r, { decimals: places() }), fixed: true });
    const moneyText = (r) => numText(money(r).dec, { fixed: true });
    const example = fmt.number(12.5);

    // ---------------------------------------------------------- elements --
    const heading = h('h2', { class: 'panel__title', id: 'pc-question', dataset: { role: 'question' } });
    const fieldsBox = h('div', { class: 'stack', role: 'group', 'aria-labelledby': 'pc-question' });
    let inputs = {};
    let errorEls = {};
    let presetButtons = [];
    let decimalsSelect = null;

    const modeSelect = select(
      MODES.map((mode) => ({ value: mode, label: t(`m_${mode}`) })),
      {
        value: state.mode,
        dataset: { role: 'mode' },
        onchange: (mode) => {
          state.mode = MODES.includes(mode) ? mode : 'of';
          save();
          drawFields();
          update();
        },
      },
    );

    const clearBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn',
        dataset: { role: 'clear' },
        onclick: () => {
          state.values[state.mode] = blankValues()[state.mode];
          save();
          drawFields();
          update();
          inputs[FIELDS[state.mode][0].key]?.focus();
        },
      },
      tc('clear'),
    );

    const labelEl = h('p', { class: 'result__label', dataset: { role: 'label' } });
    const valueEl = h('p', { class: 'result__value', dir: 'ltr', dataset: { role: 'value' } });
    let copyValue = '';
    const copyBtn = copyButton(() => copyValue, { label: t('copyAnswer') });
    copyBtn.dataset.role = 'copy';
    const valueRow = h('div', { class: 'row row--center row--between' }, valueEl, copyBtn);
    const detail = h('div', { class: 'stack stack--tight' });
    // One short announcement after typing pauses, not one per keystroke.
    const status = h('p', { class: 'visually-hidden', role: 'status' });
    const announce = debounce((text) => {
      if (alive) status.textContent = text;
    }, 800);

    // ------------------------------------------------------------ fields --
    function question() {
      const X = iso('X');
      const Y = iso('Y');
      switch (state.mode) {
        case 'of':
          return t('q_of', { percent: iso(percentLetter('X')), number: Y });
        case 'what':
          return t('q_what', { part: X, whole: Y });
        case 'change':
          return t('q_change', { from: X, to: Y });
        case 'adjust':
          return t(state.dir === 'down' ? 'q_decrease' : 'q_increase', { number: X, percent: iso(percentLetter('Y')) });
        case 'whole':
          return t('q_whole', { part: X, percent: iso(percentLetter('Y')) });
        default:
          return t(`q_${state.mode}`);
      }
    }

    function makeField(def) {
      const mode = state.mode;
      const input = numberInput({
        value: state.values[mode][def.key],
        allowNegative: Boolean(def.signed),
        inputmode: def.signed ? 'text' : def.whole ? 'numeric' : 'decimal',
        maxlength: String(MAX_LEN),
        enterkeyhint: 'done',
        dataset: { field: def.key },
      });
      input.addEventListener('input', () => {
        state.values[mode][def.key] = input.value.slice(0, MAX_LEN);
        save();
        update();
      });
      // Tapping a filled box selects it, so typing replaces the old number.
      input.addEventListener('focus', () => {
        if (input.value) input.select();
      });
      const wrap = field(t(def.label, { letter: def.letter || '' }), input, { hint: def.hint ? t(def.hint) : undefined });
      const errorEl = h('p', { class: 'field__hint error', id: `${input.id}-error`, hidden: true, dataset: { error: def.key } });
      wrap.append(errorEl);
      input.setAttribute('aria-describedby', [input.getAttribute('aria-describedby'), errorEl.id].filter(Boolean).join(' '));
      inputs[def.key] = input;
      errorEls[def.key] = errorEl;
      return wrap;
    }

    // Labels sit on one line and hints differ in length, so boxes in a row are
    // lined up from the top.
    const line = (...children) => h('div', { class: 'row', style: { alignItems: 'flex-start' } }, children);
    const narrow = (el) => {
      el.style.maxInlineSize = '14rem';
      return el;
    };

    function decimalsField() {
      const control = select(
        DECIMAL_CHOICES.map((n) => ({ value: String(n), label: fmt.number(n) })),
        {
          value: String(places()),
          dataset: { role: 'decimals' },
          onchange: (value) => {
            state.decimals = Number(value);
            save();
            update();
          },
        },
      );
      decimalsSelect = control;
      return field(t('f_decimals'), control);
    }

    function drawFields() {
      clear(fieldsBox);
      inputs = {};
      errorEls = {};
      presetButtons = [];
      decimalsSelect = null;
      heading.textContent = question();
      const f = Object.fromEntries(FIELDS[state.mode].map((def) => [def.key, makeField(def)]));

      switch (state.mode) {
        case 'adjust': {
          const choice = segmented(
            t('actLabel'),
            [
              { value: 'up', label: t('act_increase') },
              { value: 'down', label: t('act_decrease') },
            ],
            {
              value: state.dir,
              onchange: (dir) => {
                state.dir = dir === 'down' ? 'down' : 'up';
                save();
                heading.textContent = question();
                update();
              },
            },
          );
          // As tall as every other control, so it is as easy to hit on a phone.
          for (const label of choice.querySelectorAll('label')) label.style.minBlockSize = 'var(--control-h)';
          fieldsBox.append(choice, line(f.number, f.percent));
          break;
        }
        case 'discount':
          fieldsBox.append(line(f.price, f.off), line(f.off2, f.tax), line(narrow(decimalsField())));
          break;
        case 'tip': {
          presetButtons = TIP_PRESETS.map((preset) => {
            const label = fmt.number(preset / 100, { style: 'percent' });
            const button = h(
              'button',
              {
                type: 'button',
                class: 'btn',
                'aria-label': t('tipPick', { percent: label }),
                'aria-pressed': 'false',
                dataset: { tip: String(preset) },
                onclick: () => {
                  inputs.tip.value = String(preset);
                  state.values.tip.tip = inputs.tip.value;
                  save();
                  update();
                },
              },
              label,
            );
            return { preset, button };
          });
          const roundSelect = select(
            STEP_CHOICES.map((step) => ({
              value: String(step),
              label: step === 0 ? t('roundOff') : step === 1 ? t('roundWhole') : t('roundTo', { step: fmt.number(step) }),
            })),
            {
              value: String(state.step),
              dataset: { role: 'round' },
              onchange: (value) => {
                state.step = STEP_CHOICES.includes(Number(value)) ? Number(value) : 0;
                save();
                update();
              },
            },
          );
          fieldsBox.append(
            line(f.bill, f.tip),
            h('div', { class: 'btn-row', role: 'group', 'aria-label': t('tipQuick') }, presetButtons.map((p) => p.button)),
            line(f.people, field(t('f_round'), roundSelect)),
            line(narrow(decimalsField())),
          );
          break;
        }
        case 'untax':
          fieldsBox.append(line(f.gross, f.rate), line(narrow(decimalsField())));
          break;
        default:
          fieldsBox.append(line(Object.values(f)));
      }
    }

    // ----------------------------------------------------------- reading --
    function readField(key) {
      const raw = tidy(inputs[key].value);
      // Nothing yet, or the first keystroke of "-5" or ",5".
      if (raw === '' || /^[-+\u2212.,]$/.test(raw)) return { empty: true };
      const text = exactDecimal(raw, ctx.locale);
      return text == null ? { invalid: true } : { ok: true, text, x: rat(text) };
    }

    function setError(key, message) {
      const input = inputs[key];
      const el = errorEls[key];
      if (message) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
      el.textContent = message;
      el.hidden = !message;
    }

    // Values that are present and sensible (as exact fractions), and whether
    // that is all of the ones the question needs.
    function gather() {
      const vals = {};
      const errors = {};
      let ready = true;
      let touched = false;
      for (const def of FIELDS[state.mode]) {
        const r = readField(def.key);
        let message = '';
        if (r.invalid) message = t('errNumber', { example });
        else if (r.ok) {
          if (def.check === 'pct100' && (sign(r.x) < 0 || sign(sub(r.x, HUNDRED)) > 0)) message = t('errPercentRange');
          else if (def.check === 'nonneg' && sign(r.x) < 0) message = t('errNotNegative');
          else if (def.check === 'people' && (r.x.d !== 1n || r.x.n < 1n)) message = t('errPeople');
        }
        setError(def.key, message);
        if (inputs[def.key].value.trim() !== (def.initial || '')) touched = true;
        if (message) {
          ready = false;
          errors[def.key] = message;
        } else if (r.ok) vals[def.key] = r.x;
        else if (!def.optional) ready = false;
      }
      return { vals, errors, ready, touched };
    }

    // ----------------------------------------------------------- answers --
    function compute() {
      const { vals, errors, ready, touched } = gather();
      const out = { label: '', value: null, strong: '', formula: null, notes: [], stats: [], message: '', errors, touched };
      const general = (r) => ({ dec: toDisplay(r) });
      const stat = (key, label, text) => out.stats.push({ key, label, text });

      switch (state.mode) {
        case 'of': {
          out.label = t('q_of', { percent: inSentence(vals.percent, 'X', true), number: inSentence(vals.number, 'Y') });
          if (!ready) break;
          out.value = general(percentOf(vals.percent, vals.number).value);
          out.formula = { left: `${operand(vals.number)} × ${operand(vals.percent)} ÷ 100` };
          break;
        }
        case 'what': {
          out.label = t('q_what', { part: inSentence(vals.part, 'X'), whole: inSentence(vals.whole, 'Y') });
          if (!ready) break;
          const r = whatPercent(vals.part, vals.whole);
          if (r.error) {
            out.message = t('zero_what');
            break;
          }
          out.value = { dec: toDisplay(r.percent), percent: true };
          out.formula = { left: `${operand(vals.part)} ÷ ${operand(vals.whole)} × 100` };
          break;
        }
        case 'change': {
          out.label = t('q_change', { from: inSentence(vals.from, 'X'), to: inSentence(vals.to, 'Y') });
          if (!ready) break;
          const r = percentChange(vals.from, vals.to);
          const difference = numText(toDisplay(r.difference), { sign: true });
          if (r.error) {
            out.message = t('zero_change', { difference: iso(difference) });
            break;
          }
          out.value = { dec: toDisplay(r.percent), percent: true, sign: true };
          out.strong = t(`dir_${r.direction}`);
          stat('difference', t('s_difference'), difference);
          if (!isZero(vals.from)) out.formula = { left: `(${operand(vals.to)} − ${operand(vals.from)}) ÷ ${operand(absolute(vals.from))} × 100` };
          break;
        }
        case 'adjust': {
          const up = state.dir !== 'down';
          out.label = t(up ? 'q_increase' : 'q_decrease', { number: inSentence(vals.number, 'X'), percent: inSentence(vals.percent, 'Y', true) });
          if (!ready) break;
          const r = adjustBy(vals.number, vals.percent);
          out.value = general(up ? r.increased : r.decreased);
          out.formula = { left: `${operand(vals.number)} ${up ? '+' : '−'} ${operand(vals.number)} × ${operand(vals.percent)} ÷ 100` };
          stat('amount', t(up ? 's_added' : 's_removed'), numText(toDisplay(r.amount)));
          stat('other', t(up ? 's_ifDecreased' : 's_ifIncreased'), numText(toDisplay(up ? r.decreased : r.increased)));
          break;
        }
        case 'discount': {
          out.label = t('r_final');
          if (!ready) break;
          const off2 = vals.off2 ?? ZERO;
          const tax = vals.tax ?? ZERO;
          const stacked = sign(off2) > 0;
          const taxed = sign(tax) > 0;
          const r = discountPrice(vals.price, vals.off, off2, tax);
          out.value = money(r.final);
          let left = `${operand(vals.price)} × (1 − ${operand(vals.off)} ÷ 100)`;
          if (stacked) left += ` × (1 − ${operand(off2)} ÷ 100)`;
          if (taxed) left += ` × (1 + ${operand(tax)} ÷ 100)`;
          out.formula = { left };
          stat('saved', t(taxed ? 's_savedBeforeTax' : 's_saved'), moneyText(r.saved));
          if (stacked) stat('totalOff', t('s_totalOff'), numText(toDisplay(r.totalOff), { percent: true }));
          if (taxed) {
            stat('beforeTax', t('r_net'), moneyText(r.discounted));
            stat('taxAmount', t('s_taxAmount'), moneyText(r.taxAmount));
          }
          break;
        }
        case 'tip': {
          const people = vals.people ?? ONE;
          const tip = vals.tip ?? ZERO;
          const several = people.n > 1n;
          out.label = several ? t('r_perPerson') : t('r_total');
          if (!ready) break;
          const r = tipSplit(vals.bill, tip, people, state.step);
          out.value = money(r.perPerson);
          let left = sign(tip) > 0 ? `${operand(vals.bill)} + ${operand(vals.bill)} × ${operand(tip)} ÷ 100` : '';
          if (several) left = left ? `(${left}) ÷ ${operand(people)}` : `${operand(vals.bill)} ÷ ${operand(people)}`;
          if (left) out.formula = r.rounded ? { left, right: money(r.share) } : { left };
          if (r.rounded) out.notes.push(t('roundedNote', { amount: iso(moneyText(r.share)) }));
          stat('tip', t('s_tip'), moneyText(r.tipAmount));
          if (several || r.rounded) stat('total', t('s_totalBill'), moneyText(r.total));
          if (several && r.rounded) stat('collected', t('s_collected'), moneyText(r.collected));
          if (r.rounded) stat('extra', t('s_extra'), moneyText(r.extra));
          break;
        }
        case 'whole': {
          out.label = t('q_whole', { part: inSentence(vals.part, 'X'), percent: inSentence(vals.percent, 'Y', true) });
          if (!ready) break;
          const r = wholeFrom(vals.part, vals.percent);
          if (r.error) {
            out.message = t('zero_whole');
            break;
          }
          out.value = general(r.value);
          out.formula = { left: `${operand(vals.part)} ÷ ${operand(vals.percent)} × 100` };
          break;
        }
        case 'untax': {
          out.label = t('r_net');
          if (!ready) break;
          const r = removeTax(vals.gross, vals.rate);
          out.value = money(r.net);
          out.formula = { left: `${operand(vals.gross)} ÷ (1 + ${operand(vals.rate)} ÷ 100)` };
          stat('taxAmount', t('s_taxAmount'), moneyText(r.tax));
          break;
        }
        default:
      }
      return out;
    }

    function update({ silent = false } = {}) {
      const out = compute();
      labelEl.textContent = out.label;

      let valueText = '';
      if (out.value) {
        valueText = numText(out.value.dec, out.value);
        copyValue = plainText(out.value.dec, out.value);
      } else {
        copyValue = '';
      }
      valueEl.textContent = valueText;
      valueRow.hidden = !out.value;
      copyBtn.disabled = !out.value;

      clear(detail);
      if (out.strong) detail.append(h('p', { dataset: { role: 'direction' } }, h('strong', null, out.strong)));
      if (out.value && out.formula) {
        const right = out.formula.right || out.value;
        const text = `${out.formula.left} ${right.dec.exact ? '=' : '≈'} ${numText(right.dec, right)}`;
        // The formula is one left-to-right unit: it stays on the label's line
        // when it fits and moves below it whole when it does not, so a
        // right-to-left page never shows its two halves in the wrong order.
        const formula = h('span', { class: 'ltr', dir: 'ltr', style: { display: 'inline-block', maxInlineSize: '100%' }, dataset: { role: 'formula' } }, text);
        detail.append(h('p', { class: 'note' }, t('how'), ' ', formula));
      }
      for (const note of out.notes) detail.append(h('p', { class: 'note', dataset: { role: 'note' } }, note));
      if (out.stats.length) {
        detail.append(
          h(
            'dl',
            { class: 'stats' },
            out.stats.map((s) => h('div', { class: 'stat' }, h('dt', null, s.label), h('dd', { dataset: { stat: s.key } }, h('span', { dir: 'ltr' }, s.text)))),
          ),
        );
      }
      if (out.message) detail.append(h('p', { dataset: { role: 'message' } }, out.message));
      if (!out.value && !out.message) detail.append(h('p', { class: 'note', dataset: { role: 'empty' } }, t('empty')));

      fitFigures();

      const tip = presetButtons.length ? readField('tip') : {};
      for (const { preset, button } of presetButtons) {
        const on = Boolean(tip.ok) && tip.x.d === 1n && tip.x.n === BigInt(preset);
        button.setAttribute('aria-pressed', String(on));
        button.classList.toggle('btn--primary', on);
      }
      // Until the person picks a number of decimals, the box shows the one in use.
      if (decimalsSelect && state.decimals == null) decimalsSelect.value = String(places());
      clearBtn.disabled = !out.touched;

      // Heard once typing pauses: the answer, or else what is in its way — the
      // problem with the box being typed in first.
      const problem = out.errors[document.activeElement?.dataset?.field] || Object.values(out.errors)[0] || '';
      const heard = out.value ? [out.label, valueText, out.strong].filter(Boolean).join(' ') : out.message || problem;
      if (!silent) announce(heard.replace(BIDI_MARKS, ''));
    }

    // A long figure in the grid of extra results would otherwise wrap in the
    // middle ("14,197.5" over "2"), which reads as two numbers.
    function fitFigures() {
      const figures = [...detail.querySelectorAll('[data-stat]')];
      for (const size of FIGURE_SIZES) {
        for (const figure of figures) figure.style.fontSize = size;
        if (figures.every((figure) => figure.firstElementChild.getClientRects().length < 2)) break;
      }
    }
    // Turning the phone changes how much room there is. The figures are fitted
    // again on the next frame, so the observer is not answering its own change.
    let fittedWidth = -1;
    const resizeWatch =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => {
            const width = detail.clientWidth;
            if (width === fittedWidth) return;
            fittedWidth = width;
            requestAnimationFrame(() => {
              if (alive) fitFigures();
            });
          })
        : null;

    // -------------------------------------------------------------- page --
    root.append(
      h(
        'div',
        { class: 'tool-grid' },
        h('div', { class: 'panel stack' }, field(t('modeLabel'), modeSelect), heading, fieldsBox, h('div', { class: 'btn-row' }, clearBtn)),
        h('section', { class: 'panel stack', 'aria-label': t('answer'), dataset: { role: 'result' } }, h('div', { class: 'result' }, labelEl, valueRow), detail),
      ),
      status,
    );
    drawFields();
    // Numbers remembered from last time are shown, not read out unasked.
    update({ silent: true });
    resizeWatch?.observe(detail);

    return () => {
      alive = false;
      resizeWatch?.disconnect();
    };
  },
};
