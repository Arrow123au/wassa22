// Password generator: random passwords, word passphrases and PINs.
//
// Every random choice comes from crypto.getRandomValues through randomInt(),
// which uses rejection sampling, so no value is more likely than another.
// Nothing generated here is ever stored, logged or put in the URL; only the
// options are remembered.
//
// Written for browsers a few years old as well (Safari 14, Chrome 88): no
// Object.hasOwn, Array.prototype.at and the like, and Intl unit formatting has
// a fallback.

import { h, field, select, segmented, copyButton, numberInput, readNumber, debounce, icon, nextId, clear } from '../../assets/js/ui.js';

// ------------------------------------------------------------ constants ----

export const LOWER = 'abcdefghijklmnopqrstuvwxyz';
export const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const DIGITS = '0123456789';
// Symbols most sign-up forms accept: no quotes, backslash, slash, angle
// brackets or space, which are the ones that tend to be rejected.
export const DEFAULT_SYMBOLS = '!@#$%^&*()-_=+[]{};:,.?';
export const LOOKALIKES = '0Oo1lI|';

export const MODES = ['random', 'passphrase', 'pin'];
export const SEPARATORS = { hyphen: '-', space: ' ', dot: '.', underscore: '_', none: '' };
export const SET_KEYS = ['lower', 'upper', 'digits', 'symbols'];
// [minimum, maximum, default]
export const LIMITS = { length: [4, 128, 20], words: [3, 12, 5], pinLength: [4, 12, 6] };
export const MORE_COUNT = 5;
export const WORDLIST_SIZE = 7776;
// The offline, fast-hash attacker used by the zxcvbn strength estimator.
export const GUESSES_PER_SECOND = 1e10;

export const DEFAULT_OPTIONS = Object.freeze({
  mode: 'random',
  length: LIMITS.length[2],
  lower: true,
  upper: true,
  digits: true,
  symbols: true,
  noLookalike: false,
  customSymbols: '',
  words: LIMITS.words[2],
  separator: 'hyphen',
  capitalize: false,
  number: false,
  pinLength: LIMITS.pinLength[2],
  more: false,
});

// ------------------------------------------------------------ randomness ----

function secureRandomValues(array) {
  const c = globalThis.crypto;
  if (!c || typeof c.getRandomValues !== 'function') throw new Error('Secure random numbers are not available');
  return c.getRandomValues(array);
}

export function hasSecureRandom() {
  const c = globalThis.crypto;
  return Boolean(c && typeof c.getRandomValues === 'function');
}

const TWO_32 = 0x100000000;

/**
 * A uniformly random integer in [0, maxExclusive).
 * Draws 32 random bits and throws the draw away when it falls in the uneven
 * tail above the largest multiple of `maxExclusive`, so `% maxExclusive` never
 * favours the small values (no modulo bias). `getRandomValues` fills a typed
 * array the way crypto.getRandomValues does; tests pass their own.
 */
export function randomInt(maxExclusive, getRandomValues = secureRandomValues) {
  if (!Number.isInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > TWO_32) {
    throw new RangeError('maxExclusive must be an integer from 1 to 2^32');
  }
  if (maxExclusive === 1) return 0;
  const limit = TWO_32 - (TWO_32 % maxExclusive);
  const draw = new Uint32Array(1);
  for (;;) {
    getRandomValues(draw);
    if (draw[0] < limit) return draw[0] % maxExclusive;
  }
}

/** Uniform Fisher–Yates shuffle, in place. Every ordering is equally likely. */
export function shuffle(items, getRandomValues = secureRandomValues) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1, getRandomValues);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

// -------------------------------------------------------- random password ----

/**
 * The symbols a person typed that can actually be used: ASCII punctuation,
 * once each. Full-width forms (！＠) are folded to ASCII; letters, digits,
 * spaces and anything else are dropped so the sets never overlap.
 */
export function cleanSymbols(text) {
  const seen = new Set();
  for (const ch of String(text ?? '').normalize('NFKC')) {
    const cp = ch.codePointAt(0);
    if (cp > 0x20 && cp < 0x7f && !/[0-9A-Za-z]/.test(ch)) seen.add(ch);
  }
  return [...seen].join('');
}

function withoutLookalikes(chars, noLookalike) {
  return [...chars].filter((c) => !(noLookalike && LOOKALIKES.includes(c)));
}

/** True when the custom symbols box has text but nothing in it can be used. */
export function customSymbolsUnusable({ customSymbols = '', noLookalike = false } = {}) {
  return String(customSymbols).trim() !== '' && withoutLookalikes(cleanSymbols(customSymbols), noLookalike).length === 0;
}

/** The selected character sets, each an array of characters. Sets never overlap. */
export function characterSets({ lower = true, upper = true, digits = true, symbols = true, noLookalike = false, customSymbols = '' } = {}) {
  const sets = [];
  if (lower) sets.push(withoutLookalikes(LOWER, noLookalike));
  if (upper) sets.push(withoutLookalikes(UPPER, noLookalike));
  if (digits) sets.push(withoutLookalikes(DIGITS, noLookalike));
  if (symbols) {
    const custom = withoutLookalikes(cleanSymbols(customSymbols), noLookalike);
    sets.push(custom.length ? custom : withoutLookalikes(DEFAULT_SYMBOLS, noLookalike));
  }
  return sets;
}

const MAX_ATTEMPTS = 10000;

/**
 * A random password of `options.length` characters from the selected sets.
 *
 * Every character is drawn uniformly from the whole pool. When the length
 * allows, the result must contain at least one character from each selected
 * set: a draw that misses a set is thrown away and drawn again in full, which
 * leaves every acceptable password exactly as likely as any other (placing a
 * "required" character by hand would not).
 */
export function generatePassword(options = {}, getRandomValues = secureRandomValues) {
  const length = options.length ?? LIMITS.length[2];
  if (!Number.isInteger(length) || length < 1) throw new RangeError('length must be a positive integer');
  const sets = characterSets(options);
  if (!sets.length) throw new RangeError('Select at least one character set');
  const pool = sets.flat();
  const lookup = sets.map((set) => new Set(set));
  const pick = () => pool[randomInt(pool.length, getRandomValues)];

  if (length < sets.length) return Array.from({ length }, pick).join('');

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const chars = Array.from({ length }, pick);
    if (lookup.every((set) => chars.some((c) => set.has(c)))) return chars.join('');
  }
  // Not reachable in practice (the odds of ten thousand misses in a row are
  // below 1 in 10^40 for any option the tool offers), but a generator must
  // always answer: one character from each set, the rest from the pool, then
  // a uniform shuffle so the forced characters are not in known positions.
  const chars = sets.map((set) => set[randomInt(set.length, getRandomValues)]);
  while (chars.length < length) chars.push(pick());
  return shuffle(chars, getRandomValues).join('');
}

/**
 * Entropy of generatePassword in bits: log2 of the number of passwords it can
 * produce. That is pool^length, less the passwords that miss one of the
 * selected sets (counted by inclusion–exclusion), since those are never issued.
 */
export function passwordEntropy(options = {}) {
  const length = options.length ?? LIMITS.length[2];
  const sizes = characterSets(options).map((set) => set.length);
  const pool = sizes.reduce((a, b) => a + b, 0);
  if (!pool || !(length >= 1)) return 0;
  const naive = length * Math.log2(pool);
  if (length < sizes.length) return naive;
  let fraction = 0;
  for (let mask = 0; mask < 1 << sizes.length; mask += 1) {
    let missing = 0;
    let bits = 0;
    for (let i = 0; i < sizes.length; i += 1) {
      if (mask & (1 << i)) {
        missing += sizes[i];
        bits += 1;
      }
    }
    fraction += (bits % 2 ? -1 : 1) * ((pool - missing) / pool) ** length;
  }
  return naive + Math.log2(fraction);
}

// ------------------------------------------------------- passphrase, PIN ----

/**
 * `words` random words from `list`, as an array. With `number`, one random
 * digit is attached to the end of one randomly chosen word.
 */
export function passphraseWords({ words = LIMITS.words[2], capitalize = false, number = false } = {}, list, getRandomValues = secureRandomValues) {
  if (!Array.isArray(list) || list.length < 2) throw new RangeError('A word list is required');
  if (!Number.isInteger(words) || words < 1) throw new RangeError('words must be a positive integer');
  const parts = Array.from({ length: words }, () => {
    const word = list[randomInt(list.length, getRandomValues)];
    return capitalize ? word.charAt(0).toUpperCase() + word.slice(1) : word;
  });
  if (number) {
    const at = randomInt(parts.length, getRandomValues);
    parts[at] += String(randomInt(10, getRandomValues));
  }
  return parts;
}

/** The words of passphraseWords joined by `separator`. */
export function generatePassphrase(options = {}, list, getRandomValues = secureRandomValues) {
  const { separator = '-' } = options;
  return passphraseWords(options, list, getRandomValues).join(separator);
}

/** log2(listSize) bits per word; the digit adds its value and its position. */
export function passphraseEntropy({ words = LIMITS.words[2], number = false } = {}, listSize = WORDLIST_SIZE) {
  return words * Math.log2(listSize) + (number ? Math.log2(10 * words) : 0);
}

export function generatePin(length = LIMITS.pinLength[2], getRandomValues = secureRandomValues) {
  if (!Number.isInteger(length) || length < 1) throw new RangeError('length must be a positive integer');
  return Array.from({ length }, () => String(randomInt(10, getRandomValues))).join('');
}

export function pinEntropy(length = LIMITS.pinLength[2]) {
  return length * Math.log2(10);
}

// -------------------------------------------------------------- strength ----

/** weak | fair | strong | veryStrong, by entropy. */
export function rateStrength(bits) {
  if (bits < 48) return 'weak';
  if (bits < 64) return 'fair';
  if (bits < 100) return 'strong';
  return 'veryStrong';
}

/** Average seconds to find a secret of `bits` entropy: half the possibilities. */
export function crackSeconds(bits, guessesPerSecond = GUESSES_PER_SECOND) {
  return 2 ** (bits - 1) / guessesPerSecond;
}

const YEAR = 31557600; // 365.25 days
const TIME_UNITS = [
  ['year', YEAR],
  ['month', YEAR / 12],
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
  ['second', 1],
];

/**
 * A duration as something a person can read. Rounded down, because an
 * estimate of how long a secret holds out should err on the short side.
 *   { kind: 'instant' } | { kind: 'unit', unit, value } |
 *   { kind: 'thousand' | 'million' | 'billion' | 'trillion' }  (years, "over a …")
 */
export function crackTime(rawSeconds) {
  // The figure arrives through log2 and a power of two, so 50 can turn up as
  // 49.99999999999; a nudge far below anything shown keeps it at 50.
  const seconds = rawSeconds * (1 + 1e-9);
  if (!(seconds >= 1)) return { kind: 'instant' };
  const years = seconds / YEAR;
  if (years >= 1e12) return { kind: 'trillion' };
  if (years >= 1e9) return { kind: 'billion' };
  if (years >= 1e6) return { kind: 'million' };
  if (years >= 1e3) return { kind: 'thousand' };
  for (const [unit, size] of TIME_UNITS) {
    if (seconds >= size) return { kind: 'unit', unit, value: Math.floor(seconds / size) };
  }
  return { kind: 'instant' };
}

// --------------------------------------------------------------- options ----

function clampInt(value, [min, max, fallback]) {
  return Number.isInteger(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

/** Whatever was in storage, made safe to use. */
export function sanitizeOptions(raw) {
  const o = { ...DEFAULT_OPTIONS };
  // A list is not a set of options (and its own `length` is not a password length).
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return o;
  if (MODES.includes(raw.mode)) o.mode = raw.mode;
  for (const key of ['length', 'words', 'pinLength']) o[key] = clampInt(raw[key], LIMITS[key]);
  for (const key of [...SET_KEYS, 'noLookalike', 'capitalize', 'number', 'more']) {
    if (typeof raw[key] === 'boolean') o[key] = raw[key];
  }
  if (!SET_KEYS.some((key) => o[key])) for (const key of SET_KEYS) o[key] = true;
  if (typeof raw.customSymbols === 'string') o.customSymbols = raw.customSymbols.slice(0, 64);
  // Own names only ("constructor" is not a separator), and without
  // Object.hasOwn, which phones from before 2022 do not have.
  if (typeof raw.separator === 'string' && Object.prototype.hasOwnProperty.call(SEPARATORS, raw.separator)) o.separator = raw.separator;
  return o;
}

// ---------------------------------------------------------------- layout ----

/**
 * Row lengths for `length` characters when a row holds `fits`: as few rows as
 * will do, all the same length give or take one, so that a long password
 * never ends in a line of one or two stray characters.
 */
export function evenRows(length, fits) {
  if (!(fits >= 1) || length <= fits) return [length];
  const rows = Math.ceil(length / fits);
  const short = Math.floor(length / rows);
  const longer = length - short * rows;
  return Array.from({ length: rows }, (_, i) => short + (i < longer ? 1 : 0));
}

/**
 * How to set a secret of `length` characters in a box `width` px wide, in a
 * monospace face whose characters are `advance` em wide.
 *
 * Returns `{ size, rows }`: the font size in px, and the lengths of the
 * pieces that must each stay on one line (every piece is sure to fit).
 * `rows` is null when nothing can be promised (unknown or very narrow box),
 * and the text is then left to wrap wherever it has to.
 *
 * - If it fits on one line at 1rem or more it gets one line, as large as the
 *   box allows up to 2rem (2.25rem for 12 characters or fewer).
 * - Otherwise a random password or PIN is cut into even rows and enlarged to
 *   fill them (up to 1.5rem); a passphrase (`pieces` = the length of each
 *   word with its separator) breaks only between words.
 * - `fixed` sets the size (for the smaller list of extra secrets); only the
 *   rows are worked out.
 */
export function layoutSecret(length, width, advance, { rem = 16, pieces = null, fixed = 0 } = {}) {
  if (!(length > 0) || !(width > 0) || !(advance > 0)) return { size: 0, rows: null };
  const room = width * 0.985; // a hair of slack for rounding
  const rowsAt = (size) => {
    const fits = Math.floor(room / (size * advance));
    if (pieces) return Math.max(...pieces) <= fits ? pieces : null;
    return fits >= 8 ? evenRows(length, fits) : null;
  };
  if (fixed) return { size: fixed, rows: rowsAt(fixed) };
  const oneLine = room / (length * advance);
  if (oneLine >= rem) return { size: Math.min((length <= 12 ? 2.25 : 2) * rem, oneLine), rows: [length] };
  const base = (length > 64 ? 1 : 1.125) * rem;
  const rows = rowsAt(base);
  if (!rows || pieces) return { size: base, rows };
  return { size: Math.min(1.5 * rem, Math.max(base, room / (rows[0] * advance))), rows };
}

// -------------------------------------------------------------- word list ----

let wordsPromise = null;
let wordsAttempts = 0;
let loadedWords = null; // kept so a language switch does not have to wait again

/** The passphrase word list, fetched the first time it is needed. */
export function loadWordlist() {
  if (!wordsPromise) {
    // A failed import can be remembered by the browser for the life of the
    // page, so a retry asks under a fresh address.
    const suffix = wordsAttempts ? `?retry=${wordsAttempts}` : '';
    wordsAttempts += 1;
    wordsPromise = import(`./wordlist.js${suffix}`)
      .then((mod) => {
        loadedWords = mod.default;
        return loadedWords;
      })
      .catch((err) => {
        wordsPromise = null;
        throw err;
      });
  }
  return wordsPromise;
}

// What is on screen lives here, in this tab's memory, only so that a change
// of language does not swap the password someone is in the middle of using
// for another one. It is never written to storage, and it is dropped on
// leaving the tool (and a second later in any case).
let memory = null;

// --------------------------------------------------------------------- UI ----

const REFRESH_ICON = ['M4.500 9.500A8 8 0 0 1 19 8', 'M19.500 3.500V8H15', 'M19.500 14.500A8 8 0 0 1 5 16', 'M4.500 20.500V16H9'];
const LIST_URL = 'https://www.eff.org/dice';
const LICENSE_URL = 'https://creativecommons.org/licenses/by/3.0/us/';
const RATINGS = ['weak', 'fair', 'strong', 'veryStrong'];
// A checkbox label may be narrower than its longest word, which then breaks
// instead of pushing the page sideways ("großschreiben" with the text size
// doubled on a phone).
const SHRINKS = { minInlineSize: '0' };
const RATING_COLOR = { weak: 'var(--danger)', fair: 'var(--blue)', strong: 'var(--ok)', veryStrong: 'var(--ok)' };
const OVER_KEYS = { thousand: 'overThousand', million: 'overMillion', billion: 'overBillion', trillion: 'overTrillion' };
const UNIT_KEYS = { second: 'unitSecond', minute: 'unitMinute', hour: 'unitHour', day: 'unitDay', month: 'unitMonth', year: 'unitYear' };
const HERE = /^#\/?password-generator(?:[/?]|$)/;

// The size used until the box has been measured (and in a browser where it
// cannot be): big enough to read across a desk, small enough that the default
// length stays on one line of a 320 px phone.
function sizeFor(length) {
  if (length <= 12) return 'clamp(1.5rem, 7vw, 2.25rem)';
  if (length <= 20) return 'clamp(1.125rem, 5.2vw, 2rem)';
  if (length <= 32) return 'clamp(1.0625rem, 4.2vw, 1.5rem)';
  if (length <= 64) return '1.125rem';
  return '1rem';
}

function kindOf(ch) {
  if (ch >= '0' && ch <= '9') return 'digit';
  return /[A-Za-z ]/.test(ch) ? 'letter' : 'symbol';
}

// Writes text, tinting digits and symbols. The tint only helps; the monospace
// face (with a slashed zero where the font has one) is what tells 0 from O
// and 1 from l.
function paintRun(el, text, tinted) {
  if (!tinted) {
    el.append(text);
    return;
  }
  let run = '';
  let kind = null;
  const flush = () => {
    if (!run) return;
    const span = h('span', { dataset: { kind } }, run);
    if (kind === 'digit') span.style.color = 'var(--blue)';
    else if (kind === 'symbol') span.style.color = 'var(--danger)';
    el.append(span);
    run = '';
  };
  for (const ch of text) {
    const next = kindOf(ch);
    if (next !== kind) flush();
    kind = next;
    run += ch;
  }
  flush();
}

// Writes the secret. With `rows` (the lengths of the pieces that belong on a
// line each: even rows of a long password, the words of a passphrase) every
// piece is kept whole and lines break only between pieces. The break points
// are <wbr> elements, which add nothing to the text: selecting and copying by
// hand still gives exactly the secret.
function paint(el, text, tinted, rows) {
  clear(el);
  if (!rows) {
    paintRun(el, text, tinted);
    return;
  }
  let at = 0;
  rows.forEach((length, i) => {
    const piece = h('span', { style: { whiteSpace: 'pre' } });
    paintRun(piece, text.slice(at, at + length), tinted);
    at += length;
    el.append(piece);
    if (i < rows.length - 1) el.append(h('wbr'));
  });
}

// Paints a secret into `el` inside the box the person selects it in (a click
// on an .output selects all of it). Painting replaces the nodes under a
// selection, and browsers differ in what they then make of it: Chromium lets
// go of it; Firefox and Safari keep one that spanned the whole box, so a new
// secret came up already selected (and in Safari the click meant to select it
// cleared it); and Safari could shrink a selected passphrase to part of it,
// so that copying it by hand after the phone was turned gave only part of the
// secret. So a selection in the box is let go first, and when it held all of
// the same secret (a refit), all of it is selected again.
function repaint(box, el, text, tinted, rows) {
  const selection = typeof getSelection === 'function' ? getSelection() : null;
  const range = selection && selection.rangeCount ? selection.getRangeAt(0) : null;
  let whole = false;
  if (range && !range.collapsed && box.contains(range.commonAncestorContainer)) {
    whole = box.textContent === text && selection.toString() === text;
    selection.removeAllRanges();
  }
  paint(el, text, tinted, rows);
  if (whole) selection.selectAllChildren(el);
}

// For a box that could not be measured. A long random password fills each
// line to the edge instead of breaking raggedly after whichever hyphen or
// bracket happens to allow it; passphrases break between words where they can.
function wrapFor(el, mode) {
  el.style.lineBreak = mode === 'random' ? 'anywhere' : '';
  el.style.wordBreak = mode === 'random' ? 'break-all' : '';
}

// Width of the text area of a box, in px.
function innerWidth(el) {
  const style = getComputedStyle(el);
  return el.clientWidth - (parseFloat(style.paddingInlineStart) || 0) - (parseFloat(style.paddingInlineEnd) || 0);
}

// Width of one character of the box's monospace face, per px of font size.
function measureAdvance(host, weight) {
  const probe = h('span', { style: { display: 'inline-block', whiteSpace: 'pre', fontSize: '100px', fontWeight: weight, letterSpacing: '0' } }, '0'.repeat(10));
  const clip = h('span', { 'aria-hidden': 'true', style: { position: 'absolute', overflow: 'hidden', inlineSize: '0', blockSize: '0', visibility: 'hidden' } }, probe);
  host.append(clip);
  const advance = probe.getBoundingClientRect().width / 1000;
  clip.remove();
  return advance > 0 ? advance : 0;
}

// One translated sentence with real elements (links, a run of symbols) where
// its {placeholders} are.
function withLinks(text, links) {
  return text.split(/(\{\w+\})/).map((part) => {
    const name = /^\{(\w+)\}$/.exec(part)?.[1];
    return name && links[name] ? links[name] : part;
  });
}

export default {
  mount(root, ctx) {
    const { t, fmt } = ctx;
    const save = () => ctx.store.set('options', opts);

    let opts = sanitizeOptions(ctx.store.get('options', null));
    let alive = true;
    // A secret is { text, pieces }: what to show and copy, and for a
    // passphrase the lengths of its words (each with its separator), so that
    // lines can break between words.
    const kept = memory && memory.key === JSON.stringify(opts) ? memory : null;
    memory = null;
    let current = kept ? kept.current : null;
    let extras = kept ? kept.extras : [];
    let words = loadedWords;
    let wordsState = words ? 'ready' : 'idle'; // idle | loading | ready | error
    let failed = !hasSecureRandom();

    const modeText = {
      random: { label: 'labelRandom', copy: 'copyRandom', fresh: 'newRandom', freshAria: 'newRandomAria' },
      passphrase: { label: 'modePassphrase', copy: 'copyPassphrase', fresh: 'newPassphrase', freshAria: 'newPassphraseAria' },
      pin: { label: 'modePin', copy: 'copyPin', fresh: 'newPin', freshAria: 'newPinAria' },
    };

    // ------------------------------------------------------ the answer ----

    const labelEl = h('span', { class: 'result__label', id: nextId('pw-label') });
    // The yellow marker of a result is drawn under the box, not behind the
    // text: tinted digits and symbols (an underscore above all) would not
    // stand out against it, least of all in the dark theme.
    const valueEl = h('span', {
      class: 'result__value',
      dataset: { secret: 'main' },
      style: {
        display: 'inline',
        backgroundImage: 'none',
        padding: '0',
        margin: '0',
        fontWeight: '700',
        letterSpacing: '0',
        lineHeight: '1.5',
        fontVariantNumeric: 'slashed-zero',
      },
    });
    const outputEl = h(
      'div',
      { class: 'output ltr', role: 'group', 'aria-labelledby': labelEl.id, translate: 'no', style: { borderBlockEnd: '0.1875rem solid var(--mark)', overflowX: 'auto' } },
      valueEl,
    );
    const messageEl = h('p', { class: 'note', hidden: true });
    const retryBtn = h('button', { type: 'button', class: 'btn', hidden: true, onclick: () => regenerate() }, t('retry'));

    const copyBtn = copyButton(() => (current ? current.text : ''));
    copyBtn.className = 'btn btn--primary';
    const freshLabel = h('span');
    const freshBtn = h('button', { type: 'button', class: 'btn', onclick: () => regenerate({ say: true }) }, icon(REFRESH_ICON, { size: 18 }), freshLabel);

    const meterEl = h(
      'span',
      { 'aria-hidden': 'true', style: { display: 'flex', gap: '3px', marginBlockStart: '0.375rem', maxInlineSize: '7rem' } },
      RATINGS.map(() => h('span', { style: { flex: '1', blockSize: '0.375rem', border: '1px solid var(--line-strong)', borderRadius: '2px' } })),
    );
    const ratingText = h('span', { dataset: { stat: 'strength' } });
    const smallFigure = { fontSize: 'var(--step-1)', lineHeight: '1.3' };
    const ratingEl = h('dd', { style: smallFigure }, ratingText, meterEl);
    const entropyEl = h('dd', { style: smallFigure, dataset: { stat: 'entropy' } });
    const timeEl = h('dd', { style: smallFigure, dataset: { stat: 'crack' } });
    // Two figures side by side and the time, which can be a long phrase, on
    // a line of its own.
    const stats = h(
      'dl',
      { class: 'stats', style: { gridTemplateColumns: '1fr 1fr' } },
      h('div', { class: 'stat' }, h('dt', null, t('strength')), ratingEl),
      h('div', { class: 'stat' }, h('dt', null, t('entropy')), entropyEl),
      h('div', { class: 'stat', style: { gridColumn: '1 / -1' } }, h('dt', null, t('crackTime')), timeEl),
    );
    const pinNoteEl = h('p', { class: 'note', hidden: true }, t('pinNote'));

    const moreInput = h('input', { type: 'checkbox', checked: opts.more, dataset: { option: 'more' } });
    moreInput.addEventListener('change', () => {
      opts.more = moreInput.checked;
      save();
      regenerate({ keep: true });
    });
    const moreList = h('ol', { class: 'stack stack--tight', 'aria-label': t('moreList'), hidden: true });

    // One short spoken confirmation after changes settle. The secret itself is
    // never read out unasked: someone may be standing nearby.
    const statusEl = h('p', { class: 'visually-hidden', role: 'status' });
    const announce = debounce(() => {
      if (alive && current) statusEl.textContent = t('updated', { strength: t(rateStrength(entropyBits())) });
    }, 700);
    // The same message twice in a row is still news to someone who cannot see
    // the page, so the line is emptied first and filled a moment later.
    let lastSetTimer;
    const tell = (el, message) => {
      el.textContent = '';
      clearTimeout(lastSetTimer);
      if (message) {
        lastSetTimer = setTimeout(() => {
          if (alive) el.textContent = message;
        }, 50);
      }
    };

    function entropyBits() {
      if (opts.mode === 'random') return passwordEntropy(opts);
      if (opts.mode === 'pin') return pinEntropy(opts.pinLength);
      return passphraseEntropy(opts, words ? words.length : WORDLIST_SIZE);
    }

    function make() {
      if (opts.mode === 'random') return { text: generatePassword(opts), pieces: null };
      if (opts.mode === 'pin') return { text: generatePin(opts.pinLength), pieces: null };
      const separator = SEPARATORS[opts.separator];
      const parts = passphraseWords(opts, words).map((word, i, all) => (i < all.length - 1 ? word + separator : word));
      return { text: parts.join(''), pieces: parts.map((part) => part.length) };
    }

    let sayWhenLoaded = false;
    function fetchWords() {
      if (wordsState === 'loading') return;
      wordsState = 'loading';
      loadWordlist().then(
        (list) => {
          words = list;
          wordsState = 'ready';
          if (alive && opts.mode === 'passphrase') regenerate({ say: sayWhenLoaded });
          sayWhenLoaded = false;
        },
        () => {
          wordsState = 'error';
          if (alive) render();
        },
      );
    }

    // `keep` leaves the main secret alone and only refreshes the extra ones.
    function regenerate({ say = false, keep = false } = {}) {
      statusEl.textContent = '';
      if (failed) {
        render();
        return;
      }
      if (opts.mode === 'passphrase' && !words) {
        current = null;
        extras = [];
        // The first passphrase arrives with the word list; it is announced then.
        if (say) sayWhenLoaded = true;
        fetchWords();
        render();
        return;
      }
      try {
        if (!keep || !current) current = make();
        extras = opts.more ? Array.from({ length: MORE_COUNT }, make) : [];
      } catch {
        failed = true;
        current = null;
        extras = [];
      }
      render();
      if (say) announce();
    }

    function formatCrack(bits) {
      const time = crackTime(crackSeconds(bits));
      if (time.kind === 'instant') return t('instant');
      if (time.kind !== 'unit') return t(OVER_KEYS[time.kind]);
      try {
        // Intl directly, not ctx.fmt: the shared formatter never throws for
        // options a browser lacks, and here the tool has better wording.
        return new Intl.NumberFormat(ctx.locale, { style: 'unit', unit: time.unit, unitDisplay: 'long' }).format(time.value);
      } catch {
        // A browser too old to format units (Safari before 14.1) gets the
        // figure all the same, worded so that no plural is needed.
        return t(UNIT_KEYS[time.unit], { n: fmt.number(time.value) });
      }
    }

    // ---------------------------------------------------- fitting the box ----

    const rootPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const advances = {};
    const advanceOf = (host, weight) => {
      if (!advances[weight]) advances[weight] = measureAdvance(host, weight);
      return advances[weight];
    };
    let laidOutAt = -1;

    // Sets the secrets to the width there really is: on one line when that is
    // possible, otherwise in even rows (or word by word), never spilling over.
    function layout() {
      const tinted = opts.mode !== 'pin'; // PINs are all digits, so tinting them would say nothing
      laidOutAt = outputEl.clientWidth;
      if (current) {
        const width = innerWidth(outputEl);
        const plan = layoutSecret(current.text.length, width, width > 0 ? advanceOf(outputEl, '700') : 0, { rem: rootPx(), pieces: current.pieces });
        valueEl.style.fontSize = plan.rows ? `${Math.floor(plan.size * 100) / 100}px` : sizeFor(current.text.length);
        repaint(outputEl, valueEl, current.text, tinted, plan.rows);
        wrapFor(valueEl, plan.rows ? '' : opts.mode);
      } else {
        clear(valueEl);
      }
      [...moreList.querySelectorAll('[data-secret="extra"]')].forEach((out, i) => {
        const secret = extras[i];
        if (!secret) return;
        const width = innerWidth(out);
        const plan = layoutSecret(secret.text.length, width, width > 0 ? advanceOf(out, '400') : 0, { pieces: secret.pieces, fixed: parseFloat(getComputedStyle(out).fontSize) || 0 });
        repaint(out, out, secret.text, tinted, plan.rows);
        wrapFor(out, plan.rows ? '' : opts.mode);
      });
    }

    function render() {
      const text = modeText[opts.mode];
      labelEl.textContent = t(text.label);
      copyBtn.setAttribute('aria-label', t(text.copy));
      freshLabel.textContent = t(text.fresh);
      freshBtn.setAttribute('aria-label', t(text.freshAria));

      const ready = Boolean(current);
      const loadError = !failed && opts.mode === 'passphrase' && wordsState === 'error';
      outputEl.hidden = !ready;
      copyBtn.disabled = !ready;
      freshBtn.disabled = !ready;
      messageEl.hidden = ready;
      retryBtn.hidden = !loadError;
      if (!ready) {
        messageEl.className = failed || loadError ? 'error' : 'note';
        if (failed || loadError) messageEl.setAttribute('role', 'alert');
        else messageEl.removeAttribute('role');
        messageEl.textContent = failed ? t('noCrypto') : loadError ? t('wordsError') : t('loadingWords');
      }

      if (ready) {
        const bits = entropyBits();
        const rating = rateStrength(bits);
        const level = RATINGS.indexOf(rating);
        ratingText.textContent = t(rating);
        [...meterEl.children].forEach((bar, i) => {
          bar.style.background = i <= level ? RATING_COLOR[rating] : 'transparent';
          bar.style.borderColor = i <= level ? RATING_COLOR[rating] : 'var(--line-strong)';
        });
        entropyEl.textContent = t('bits', { n: fmt.number(Math.floor(bits)) });
        timeEl.textContent = formatCrack(bits);
      } else {
        ratingText.textContent = '—';
        [...meterEl.children].forEach((bar) => {
          bar.style.background = 'transparent';
          bar.style.borderColor = 'var(--line-strong)';
        });
        entropyEl.textContent = '—';
        timeEl.textContent = '—';
      }
      pinNoteEl.hidden = opts.mode !== 'pin';

      moreList.hidden = extras.length === 0;
      clear(moreList).append(
        ...extras.map((secret, i) => {
          const out = h('span', {
            class: 'output ltr',
            translate: 'no',
            dataset: { secret: 'extra' },
            style: { flex: '1 1 0', inlineSize: 'auto', minInlineSize: '0', paddingInline: '0.5rem', fontVariantNumeric: 'slashed-zero', overflowX: 'auto' },
          });
          return h('li', { class: 'row row--center', style: { flexWrap: 'nowrap', gap: '0.25rem' } }, out, copyButton(() => secret.text, { label: t('copyNth', { n: fmt.number(i + 1) }), compact: true }));
        }),
      );
      layout();
    }

    // --------------------------------------------------------- options ----

    function lengthControl(label, key) {
      const [min, max] = LIMITS[key];
      const error = h('p', { class: 'field__hint error', id: nextId('pw-error'), hidden: true }, t('rangeError', { min: fmt.number(min), max: fmt.number(max) }));
      const number = numberInput({
        value: String(opts[key]),
        allowNegative: false,
        inputmode: 'numeric',
        maxlength: '6',
        enterkeyhint: 'done',
        id: nextId('pw-number'),
        dataset: { option: key },
        style: { inlineSize: '5rem', flex: 'none', textAlign: 'center' },
      });
      const range = h('input', {
        type: 'range',
        min: String(min),
        max: String(max),
        step: '1',
        value: String(opts[key]),
        'aria-label': label,
        dataset: { range: key },
        style: { flex: '1 1 8rem', inlineSize: 'auto', minInlineSize: '0', minBlockSize: '2.75rem' },
      });
      const setError = (on) => {
        error.hidden = !on;
        if (on) {
          number.setAttribute('aria-invalid', 'true');
          number.setAttribute('aria-describedby', error.id);
        } else {
          number.removeAttribute('aria-invalid');
          number.removeAttribute('aria-describedby');
        }
      };
      const apply = (value) => {
        if (value === opts[key]) return;
        opts[key] = value;
        save();
        regenerate({ say: true });
      };
      range.addEventListener('input', () => {
        const value = Number(range.value);
        number.value = String(value);
        setError(false);
        apply(value);
      });
      // While typing, a number that will not do is flagged but nothing is
      // changed under the person's fingers; on leaving the box it is pulled
      // into range (or put back, if it was not a number at all).
      number.addEventListener('input', () => {
        const n = readNumber(number);
        const ok = Number.isInteger(n) && n >= min && n <= max;
        setError(!ok);
        if (ok) {
          range.value = String(n);
          apply(n);
        }
      });
      number.addEventListener('change', () => {
        const n = readNumber(number);
        const value = Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : opts[key];
        number.value = String(value);
        range.value = String(value);
        setError(false);
        apply(value);
      });
      return h('div', { class: 'field' }, h('label', { class: 'field__label', for: number.id }, label), h('div', { class: 'row row--center' }, range, number), error);
    }

    function check(label, key, onchange, extra) {
      const input = h('input', { type: 'checkbox', checked: opts[key], dataset: { option: key } });
      input.addEventListener('change', () => onchange(input));
      return h('label', { class: 'check', style: SHRINKS }, input, h('span', { style: SHRINKS }, label, extra ? [' ', extra] : null));
    }

    // Checkboxes side by side where there is room, one per line where not.
    const checkGrid = (checks, columns = 'repeat(auto-fit, minmax(min(100%, 12rem), 1fr))') => h('div', { style: { display: 'grid', gridTemplateColumns: columns, columnGap: '0.75rem' } }, checks);

    const toggle = (input) => {
      opts[input.dataset.option] = input.checked;
      save();
      regenerate({ say: true });
    };

    function randomOptions() {
      const lastSet = h('p', { class: 'field__hint error', role: 'status' });
      const symbolsError = h('p', { class: 'field__hint error', id: nextId('pw-error'), hidden: true }, t('symbolsError'));
      const symbolsInput = h('input', {
        type: 'text',
        class: 'input input--code ltr',
        value: opts.customSymbols,
        placeholder: DEFAULT_SYMBOLS,
        maxlength: '64',
        autocomplete: 'off',
        autocapitalize: 'off',
        autocorrect: 'off',
        spellcheck: 'false',
        dataset: { option: 'customSymbols' },
      });
      const symbolsField = field(t('symbolsLabel'), symbolsInput, { hint: t('symbolsHint') });
      // What will really be used, spelled out: anything typed that is not a
      // plain keyboard symbol (€, §, an emoji) is left out, full-width forms
      // count as their ordinary selves, and look-alikes go when asked.
      const symbolsUsed = h('span', { class: 'mono ltr', dataset: { used: 'symbols' }, style: { overflowWrap: 'anywhere' } });
      const usedLine = h('p', { class: 'field__hint', id: nextId('pw-used') }, withLinks(t('symbolsUsed'), { symbols: symbolsUsed }));
      symbolsField.append(symbolsError, usedLine);
      const hintId = symbolsInput.getAttribute('aria-describedby');

      const syncSymbols = () => {
        symbolsField.hidden = !opts.symbols;
        const bad = opts.symbols && customSymbolsUnusable(opts);
        symbolsError.hidden = !bad;
        if (bad) symbolsInput.setAttribute('aria-invalid', 'true');
        else symbolsInput.removeAttribute('aria-invalid');
        symbolsInput.setAttribute('aria-describedby', bad ? `${hintId} ${symbolsError.id} ${usedLine.id}` : `${hintId} ${usedLine.id}`);
        symbolsUsed.textContent = characterSets({ lower: false, upper: false, digits: false, symbols: true, noLookalike: opts.noLookalike, customSymbols: opts.customSymbols })[0].join('');
      };
      symbolsInput.addEventListener('input', () => {
        opts.customSymbols = symbolsInput.value;
        save();
        syncSymbols();
        regenerate({ say: true });
      });

      const toggleSet = (input) => {
        const key = input.dataset.option;
        if (!input.checked && !SET_KEYS.some((k) => k !== key && opts[k])) {
          // The last one stays on, and the person is told why.
          input.checked = true;
          tell(lastSet, t('lastSet'));
          return;
        }
        tell(lastSet, '');
        toggle(input);
        syncSymbols();
      };

      const sets = h('fieldset', null, h('legend', { class: 'field__label' }, t('charTypes')), checkGrid(SET_KEYS.map((key) => check(t(key), key, toggleSet))), lastSet);

      syncSymbols();
      return [
        lengthControl(t('length'), 'length'),
        sets,
        symbolsField,
        check(
          t('noLookalike'),
          'noLookalike',
          (input) => {
            toggle(input);
            syncSymbols();
          },
          h('span', { class: 'mono ltr', style: { color: 'var(--ink-soft)', display: 'inline-block', maxInlineSize: '100%' } }, [...LOOKALIKES].join(' ')),
        ),
      ];
    }

    function passphraseOptions() {
      const separator = select(
        [
          { value: 'hyphen', label: t('sepHyphen') },
          { value: 'space', label: t('sepSpace') },
          { value: 'dot', label: t('sepDot') },
          { value: 'underscore', label: t('sepUnderscore') },
          { value: 'none', label: t('sepNone') },
        ],
        {
          value: opts.separator,
          dataset: { option: 'separator' },
          onchange: (value) => {
            opts.separator = value;
            save();
            regenerate({ say: true });
          },
        },
      );
      // Safari lets the chosen name run on past a select too narrow for it
      // (Chrome and Firefox clip it), which with the text size doubled on a
      // phone pushes the page sideways (French, German).
      separator.style.overflow = 'hidden';
      // Ordinary links, like every other link on the site: no new tab that
      // nobody was told about. The address of this page is not passed on.
      const link = (href, text) => h('a', { href, rel: 'noopener noreferrer', lang: 'en' }, text);
      return [
        lengthControl(t('wordCount'), 'words'),
        field(t('separator'), separator),
        checkGrid([check(t('capitalize'), 'capitalize', toggle), check(t('addNumber'), 'number', toggle)], '1fr'),
        h(
          'div',
          { class: 'stack stack--tight' },
          h('p', { class: 'note' }, t('wordsNote', { count: fmt.number(WORDLIST_SIZE) })),
          h('p', { class: 'note', dataset: { attribution: 'eff' } }, withLinks(t('attribution'), { list: link(LIST_URL, 'EFF Large Wordlist'), license: link(LICENSE_URL, 'CC BY 3.0 US') })),
        ),
      ];
    }

    function pinOptions() {
      return [lengthControl(t('pinLength'), 'pinLength')];
    }

    const optionsBody = h('div', { class: 'stack' });
    function renderOptions() {
      const build = { random: randomOptions, passphrase: passphraseOptions, pin: pinOptions }[opts.mode];
      clear(optionsBody).append(...build());
    }

    const modeControl = segmented(
      t('modeLabel'),
      [
        { value: 'random', label: t('modeRandom') },
        { value: 'passphrase', label: t('modePassphrase') },
        { value: 'pin', label: t('modePin') },
      ],
      {
        value: opts.mode,
        onchange: (mode) => {
          opts.mode = mode;
          save();
          renderOptions();
          regenerate({ say: true });
        },
      },
    );
    // On a phone the three names do not always fit side by side. When the
    // switch has to wrap, let the choices share each row in full instead of
    // leaving one small button alone on the second row. Where they do fit,
    // the switch is only as wide as its words and this changes nothing.
    for (const label of modeControl.querySelectorAll('.segmented__label')) label.style.flex = '1 1 auto';

    root.append(
      h(
        'div',
        { class: 'stack' },
        modeControl,
        h(
          'div',
          { class: 'tool-grid' },
          h(
            'section',
            { class: 'panel stack', 'aria-labelledby': labelEl.id },
            h('div', { class: 'result' }, labelEl, outputEl, messageEl),
            h('div', { class: 'btn-row' }, copyBtn, freshBtn, retryBtn),
            h('p', { class: 'note' }, t('privacy')),
            stats,
            h('div', { class: 'stack stack--tight' }, h('p', { class: 'note' }, t('crackHint')), pinNoteEl),
            h('hr', { class: 'divider' }),
            h('label', { class: 'check', style: SHRINKS }, moreInput, h('span', { style: SHRINKS }, t('more', { count: fmt.number(MORE_COUNT) }))),
            moreList,
          ),
          h('section', { class: 'panel stack' }, h('h2', { class: 'panel__title' }, t('options')), optionsBody),
        ),
        statusEl,
      ),
    );

    // Korean breaks lines between words, not inside them.
    if (ctx.lang === 'ko') root.firstElementChild.style.wordBreak = 'keep-all';

    renderOptions();
    if (current && !failed) render();
    else regenerate();

    // The column the secret sits in changes width with the window (and
    // between one and two columns), so the fit is redone when it does. It is
    // redone in the next frame, not inside the observer's callback: resizing
    // the observed box from there is a "ResizeObserver loop" error in every
    // browser, and one that Safari also shows in its console as an error.
    let refitFrame = 0;
    const refit = () => {
      if (refitFrame) return;
      refitFrame = requestAnimationFrame(() => {
        refitFrame = 0;
        if (alive && outputEl.clientWidth !== laidOutAt) layout();
      });
    };
    const watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(refit) : null;
    if (watcher) watcher.observe(outputEl);
    else window.addEventListener('resize', refit);

    return () => {
      if (watcher) watcher.disconnect();
      else window.removeEventListener('resize', refit);
      cancelAnimationFrame(refitFrame);
      clearTimeout(lastSetTimer);
      // A change of language mounts the tool again at the same address, and
      // the secrets on screen are handed over to it. Anything else means the
      // person has left: nothing is kept, in memory or on the page.
      let here = '';
      try {
        here = decodeURIComponent(location.hash);
      } catch {
        /* a malformed address is not this tool */
      }
      const handover = alive && current && HERE.test(here) ? { key: JSON.stringify(opts), current, extras } : null;
      memory = handover;
      if (handover) {
        setTimeout(() => {
          if (memory === handover) memory = null;
        }, 1000);
      }
      alive = false;
      current = null;
      extras = [];
      clear(valueEl);
      clear(moreList);
    };
  },
};
