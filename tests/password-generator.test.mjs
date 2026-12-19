import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { open, LANG_CODES } from './helpers.mjs';
import {
  LOWER,
  UPPER,
  DIGITS,
  DEFAULT_SYMBOLS,
  LOOKALIKES,
  LIMITS,
  DEFAULT_OPTIONS,
  GUESSES_PER_SECOND,
  WORDLIST_SIZE,
  randomInt,
  shuffle,
  cleanSymbols,
  characterSets,
  customSymbolsUnusable,
  generatePassword,
  passwordEntropy,
  generatePassphrase,
  passphraseEntropy,
  generatePin,
  pinEntropy,
  rateStrength,
  crackSeconds,
  crackTime,
  sanitizeOptions,
  loadWordlist,
} from '../tools/password-generator/tool.js';
import WORDS from '../tools/password-generator/wordlist.js';
import strings from '../tools/password-generator/strings.js';

const ROOT = '#tool-password-generator';
const TWO_32 = 2 ** 32;

// A stand-in for crypto.getRandomValues that hands out the given 32-bit values
// in order, so a generator's output can be worked out by hand.
function fake(values) {
  let i = 0;
  const source = (array) => {
    if (i >= values.length) throw new Error('the fake source ran dry');
    array[0] = values[i];
    i += 1;
    return array;
  };
  source.used = () => i;
  return source;
}

const chiSquare = (counts, expected) => counts.reduce((sum, c) => sum + (c - expected) ** 2 / expected, 0);
// Upper critical value of chi-square (Wilson–Hilferty). z = 4.75 is a
// one-in-a-million tail, so a fair generator practically never fails here.
const chiLimit = (df, z = 4.75) => df * (1 - 2 / (9 * df) + z * Math.sqrt(2 / (9 * df))) ** 3;

const near = (actual, expected, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);

// ------------------------------------------------------------ randomness ----

test('the chi-square limit used below matches the published table', () => {
  // Standard table values: df 10, p 0.001 -> 29.59; df 25, p 0.001 -> 52.62.
  near(chiLimit(10, 3.0902), 29.59, 0.3);
  near(chiLimit(25, 3.0902), 52.62, 0.3);
});

test('randomInt rejects draws from the uneven tail instead of folding them in', () => {
  // 2^32 = 429496729 * 10 + 6, so the six values from 4294967290 up are refused.
  const source = fake([4294967295, 4294967290, 4294967289, 7]);
  assert.equal(randomInt(10, source), 9);
  assert.equal(source.used(), 3);
  assert.equal(randomInt(10, source), 7);

  // With 3 * 2^30 outcomes a plain `% max` would map the top quarter of the
  // 32-bit range back onto the bottom third. It has to be drawn again.
  const wide = 3 * 2 ** 30;
  assert.equal(randomInt(wide, fake([TWO_32 - 1, wide, wide - 1])), wide - 1);
  assert.equal(randomInt(TWO_32, fake([TWO_32 - 1])), TWO_32 - 1);
  assert.equal(randomInt(1, fake([])), 0);
});

test('randomInt refuses nonsense ranges', () => {
  for (const bad of [0, -1, 1.5, NaN, Infinity, TWO_32 + 1, '6']) assert.throws(() => randomInt(bad), RangeError);
});

test('randomInt is unbiased where modulo would not be', () => {
  // Real crypto. A biased `x % max` puts half of all draws in the bottom third
  // here (30 000 of 60 000); an unbiased generator puts a third (20 000 ± 115).
  const max = 3 * 2 ** 30;
  const third = 2 ** 30;
  const counts = [0, 0, 0];
  const draws = 60000;
  for (let i = 0; i < draws; i += 1) {
    const n = randomInt(max);
    assert.ok(Number.isInteger(n) && n >= 0 && n < max);
    counts[Math.floor(n / third)] += 1;
  }
  assert.ok(chiSquare(counts, draws / 3) < chiLimit(2), `thirds: ${counts}`);
});

test('randomInt is uniform over small ranges (chi-square)', () => {
  for (const max of [2, 6, 10, 26, 85, 7776]) {
    const counts = new Array(max).fill(0);
    const draws = Math.max(60000, max * 60);
    for (let i = 0; i < draws; i += 1) counts[randomInt(max)] += 1;
    const chi = chiSquare(counts, draws / max);
    assert.ok(chi < chiLimit(max - 1), `max ${max}: chi-square ${chi.toFixed(1)} over ${chiLimit(max - 1).toFixed(1)}`);
  }
});

test('shuffle is a Fisher–Yates shuffle: known result, and every order equally likely', () => {
  // i=3 picks 0: [d,b,c,a]; i=2 picks 1: [d,c,b,a]; i=1 picks 0: [c,d,b,a].
  assert.deepEqual(shuffle(['a', 'b', 'c', 'd'], fake([0, 1, 0])), ['c', 'd', 'b', 'a']);
  assert.deepEqual(shuffle([], fake([])), []);

  const seen = new Map();
  const rounds = 48000;
  for (let i = 0; i < rounds; i += 1) {
    const key = shuffle(['a', 'b', 'c', 'd']).join('');
    seen.set(key, (seen.get(key) || 0) + 1);
  }
  assert.equal(seen.size, 24);
  assert.ok(chiSquare([...seen.values()], rounds / 24) < chiLimit(23));
});

// -------------------------------------------------------- random password ----

test('character sets: sizes, look-alikes and custom symbols', () => {
  assert.deepEqual([LOWER.length, UPPER.length, DIGITS.length], [26, 26, 10]);
  assert.equal(new Set(DEFAULT_SYMBOLS).size, DEFAULT_SYMBOLS.length);
  assert.match(DEFAULT_SYMBOLS, /^[!-/:-@[-`{-~]+$/, 'ASCII punctuation only');
  for (const awkward of ['"', "'", '\\', ' ', '<', '>', '`']) assert.ok(!DEFAULT_SYMBOLS.includes(awkward));

  assert.deepEqual(
    characterSets().map((s) => s.length),
    [26, 26, 10, DEFAULT_SYMBOLS.length],
  );
  // Without l o / I O / 0 1.
  assert.deepEqual(
    characterSets({ noLookalike: true }).map((s) => s.length),
    [24, 24, 8, DEFAULT_SYMBOLS.length],
  );
  for (const ch of '0Oo1lI|') assert.ok(LOOKALIKES.includes(ch));
  assert.ok(!characterSets({ noLookalike: true }).flat().some((c) => LOOKALIKES.includes(c)));
  assert.deepEqual(characterSets({ lower: false, upper: false, symbols: false }), [[...DIGITS]]);

  assert.equal(cleanSymbols('a1 !!@＃ é€\n-'), '!@#-');
  assert.equal(cleanSymbols(''), '');
  assert.equal(cleanSymbols(null), '');
  assert.deepEqual(characterSets({ lower: false, upper: false, digits: false, customSymbols: ' #$# ' }), [['#', '$']]);
  // Nothing usable in the box: the usual set is used, and the UI is told.
  assert.deepEqual(characterSets({ lower: false, upper: false, digits: false, customSymbols: 'abc 123' }), [[...DEFAULT_SYMBOLS]]);
  assert.equal(customSymbolsUnusable({ customSymbols: 'abc 123' }), true);
  assert.equal(customSymbolsUnusable({ customSymbols: '|', noLookalike: true }), true);
  assert.equal(customSymbolsUnusable({ customSymbols: '|' }), false);
  assert.equal(customSymbolsUnusable({ customSymbols: '   ' }), false);
  assert.equal(customSymbolsUnusable({ customSymbols: '' }), false);
});

test('generatePassword is deterministic with a known source', () => {
  const only = { upper: false, digits: false, symbols: false };
  assert.equal(generatePassword({ ...only, length: 4 }, fake([0, 25, 26, 51])), 'azaz');
  // Pool order is lower, upper, digits: index 0 = a, 26 = A, 52 = 0.
  // "aaa" has no capital or digit, so it is thrown away and drawn again.
  assert.equal(generatePassword({ symbols: false, length: 3 }, fake([0, 0, 0, 52, 26, 1])), '0Ab');
});

test('generatePassword always includes every selected set when the length allows', () => {
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/];
  for (const noLookalike of [false, true]) {
    for (let i = 0; i < 400; i += 1) {
      const pw = generatePassword({ length: 4, noLookalike });
      assert.equal(pw.length, 4);
      for (const re of classes) assert.match(pw, re);
      if (noLookalike) assert.doesNotMatch(pw, /[0Oo1lI|]/);
    }
  }
  for (const length of [5, 20, 128]) assert.equal(generatePassword({ length }).length, length);
  // Too short to hold one of each: still the right length, still from the pool.
  for (let i = 0; i < 50; i += 1) assert.match(generatePassword({ length: 2 }), /^[!-~]{2}$/);
  const digitsOnly = generatePassword({ length: 64, lower: false, upper: false, symbols: false });
  assert.match(digitsOnly, /^[0-9]{64}$/);
  const custom = generatePassword({ length: 64, customSymbols: '#' });
  assert.match(custom, /^[a-zA-Z0-9#]{64}$/);
  assert.throws(() => generatePassword({ lower: false, upper: false, digits: false, symbols: false }), RangeError);
  assert.throws(() => generatePassword({ length: 0 }), RangeError);
});

test('the "one of each" guarantee does not skew which passwords come out', () => {
  // Digits plus the single symbol "!", three characters: 11^3 - 10^3 - 1 = 330
  // passwords contain both a digit and "!". Each must be equally likely.
  const options = { lower: false, upper: false, customSymbols: '!', length: 3 };
  const pool = [...DIGITS, '!'];
  const valid = [];
  for (const a of pool) for (const b of pool) for (const c of pool) if (/[0-9]/.test(a + b + c) && (a + b + c).includes('!')) valid.push(a + b + c);
  assert.equal(valid.length, 330);

  const counts = new Map(valid.map((v) => [v, 0]));
  const rounds = 330 * 200;
  for (let i = 0; i < rounds; i += 1) {
    const pw = generatePassword(options);
    assert.ok(counts.has(pw), `unexpected password ${pw}`);
    counts.set(pw, counts.get(pw) + 1);
  }
  const chi = chiSquare([...counts.values()], rounds / 330);
  assert.ok(chi < chiLimit(329), `chi-square ${chi.toFixed(1)} over ${chiLimit(329).toFixed(1)}`);
  // And the entropy read-out is exactly log2 of that count.
  near(passwordEntropy(options), Math.log2(330));
});

test('every character of the pool turns up equally often', () => {
  const counts = new Map();
  for (let i = 0; i < 2500; i += 1) for (const ch of generatePassword({ length: 64 })) counts.set(ch, (counts.get(ch) || 0) + 1);
  const pool = characterSets().flat();
  assert.equal(counts.size, pool.length);
  assert.ok(chiSquare([...counts.values()], (2500 * 64) / pool.length) < chiLimit(pool.length - 1));
});

test('passwordEntropy counts the passwords that can really come out', () => {
  // One set: plain length * log2(pool). 26^8 = 208 827 064 576.
  near(passwordEntropy({ upper: false, digits: false, symbols: false, length: 8 }), Math.log2(208827064576));
  near(passwordEntropy({ lower: false, upper: false, symbols: false, length: 6 }), Math.log2(1e6));

  // Brute force over small cases: count the strings that hold one of each set.
  const count = (options) => {
    const sets = characterSets(options);
    const pool = sets.flat();
    let n = 0;
    const walk = (prefix) => {
      if (prefix.length === options.length) {
        if (sets.every((set) => set.some((c) => prefix.includes(c)))) n += 1;
        return;
      }
      for (const c of pool) walk(prefix + c);
    };
    walk('');
    return n;
  };
  for (const options of [
    { lower: false, upper: false, customSymbols: '!?', length: 2 },
    { lower: false, upper: false, customSymbols: '!?', length: 4 },
    { lower: false, customSymbols: '#', length: 3 },
    { upper: false, symbols: false, length: 2 },
  ]) {
    near(passwordEntropy(options), Math.log2(count(options)));
  }

  // The default: 85 characters, 20 long. A hair under 20 * log2(85) = 128.19.
  const bits = passwordEntropy({ length: 20 });
  assert.ok(bits < 20 * Math.log2(85) && bits > 128, String(bits));
  // Too short to hold one of each: nothing is excluded.
  near(passwordEntropy({ length: 2 }), 2 * Math.log2(85));
  assert.equal(passwordEntropy({ lower: false, upper: false, digits: false, symbols: false }), 0);
});

// ------------------------------------------------------- passphrase, PIN ----

test('the word list is the EFF large list: 7776 unique lowercase words', () => {
  assert.equal(WORDS.length, 7776);
  assert.equal(WORDS.length, 6 ** 5, 'one word per roll of five dice');
  assert.equal(WORDLIST_SIZE, 7776);
  assert.equal(new Set(WORDS).size, 7776);
  for (const word of WORDS) assert.match(word, /^[a-z]+(-[a-z]+)*$/);
  // Published facts about the list: dice roll 11111 is "abacus", 66666 is
  // "zoom", it is alphabetical, words are 3 to 9 letters and average 7.0.
  assert.equal(WORDS[0], 'abacus');
  assert.equal(WORDS[7775], 'zoom');
  assert.deepEqual([...WORDS].sort(), WORDS);
  const lengths = WORDS.map((w) => w.length);
  assert.equal(Math.min(...lengths), 3);
  assert.equal(Math.max(...lengths), 9);
  near(lengths.reduce((a, b) => a + b, 0) / 7776, 7.0, 0.05);
  assert.deepEqual(
    WORDS.filter((w) => w.includes('-')),
    ['drop-down', 'felt-tip', 't-shirt', 'yo-yo'],
  );
  // Fingerprint of the words as downloaded from eff.org (one per line), so an
  // accidental edit to the list cannot go unnoticed.
  assert.equal(createHash('sha256').update(WORDS.join('\n')).digest('hex'), 'abae49761b88f3f1ba31ef944bea1f61b795a3cd7e1cfb7d276ed45bf77967ba');
});

test('passphrases can be told apart whatever the separator', () => {
  // No word is the start of another, so words run together with no separator
  // ("Nothing") can only be read one way, and the entropy figure stays exact.
  const sorted = [...WORDS].sort();
  for (let i = 1; i < sorted.length; i += 1) assert.ok(!sorted[i].startsWith(sorted[i - 1]), `${sorted[i - 1]} / ${sorted[i]}`);
  // The four hyphenated words cannot be mistaken for two words joined by "-".
  for (const word of WORDS.filter((w) => w.includes('-'))) assert.ok(!word.split('-').every((part) => WORDS.includes(part)), word);
  // No digits in any word, so the optional digit is always recognisable.
  assert.ok(WORDS.every((w) => !/[0-9]/.test(w)));
});

test('loadWordlist gives the same list', async () => {
  assert.deepEqual(await loadWordlist(), WORDS);
});

test('generatePassphrase: known source, separators, capitals, digit', () => {
  const list = ['alpha', 'bravo', 'charlie', 'delta'];
  assert.equal(generatePassphrase({ words: 3 }, list, fake([0, 3, 1])), 'alpha-delta-bravo');
  assert.equal(generatePassphrase({ words: 3, separator: ' ', capitalize: true }, list, fake([2, 2, 0])), 'Charlie Charlie Alpha');
  // Third draw places the digit (word index 1), fourth is the digit itself.
  assert.equal(generatePassphrase({ words: 2, separator: '', number: true }, list, fake([1, 0, 1, 7])), 'bravoalpha7');
  assert.equal(generatePassphrase({ words: 2, separator: '_', number: true }, list, fake([1, 0, 0, 0])), 'bravo0_alpha');
  assert.throws(() => generatePassphrase({ words: 3 }, null), RangeError);
  assert.throws(() => generatePassphrase({ words: 0 }, list), RangeError);

  for (let i = 0; i < 200; i += 1) {
    const parts = generatePassphrase({ words: 6, separator: ' ' }, WORDS).split(' ');
    assert.equal(parts.length, 6);
    for (const part of parts) assert.ok(WORDS.includes(part), part);
  }
});

test('passphrase words are drawn evenly from the whole list', () => {
  const index = new Map(WORDS.map((w, i) => [w, i]));
  const counts = new Array(7776).fill(0);
  const rounds = 40000;
  for (let i = 0; i < rounds; i += 1) for (const w of generatePassphrase({ words: 12, separator: ' ' }, WORDS).split(' ')) counts[index.get(w)] += 1;
  assert.ok(chiSquare(counts, (rounds * 12) / 7776) < chiLimit(7775));
});

test('passphrase and PIN entropy match the published figures', () => {
  // EFF: 12.9 bits per word; six words give about 77.5 bits.
  near(passphraseEntropy({ words: 1 }), 12.925, 0.001);
  near(passphraseEntropy({ words: 6 }), 77.55, 0.01);
  near(passphraseEntropy({ words: 5 }), Math.log2(7776 ** 5), 1e-9);
  // One digit (10 values) on one of five words (5 places): 50 times as many.
  near(passphraseEntropy({ words: 5, number: true }), Math.log2(7776 ** 5 * 50), 1e-9);
  near(passphraseEntropy({ words: 4 }, 2048), 44, 1e-9);
  // A PIN of n digits is one of 10^n.
  near(pinEntropy(4), Math.log2(10000));
  near(pinEntropy(6), 19.93, 0.01);
});

test('generatePin: digits only, right length, every digit as likely', () => {
  assert.equal(generatePin(4, fake([13, 21, 34, 41])), '3141');
  const counts = new Array(10).fill(0);
  for (let i = 0; i < 6000; i += 1) {
    const pin = generatePin(12);
    assert.match(pin, /^[0-9]{12}$/);
    for (const d of pin) counts[Number(d)] += 1;
  }
  assert.ok(chiSquare(counts, 7200) < chiLimit(9));
  assert.equal(generatePin(4).length, 4);
  assert.throws(() => generatePin(0), RangeError);
});

// -------------------------------------------------------------- strength ----

test('strength rating and crack time follow from the entropy', () => {
  assert.equal(GUESSES_PER_SECOND, 1e10);
  assert.deepEqual(
    [0, 13.3, 47.9, 48, 63.9, 64, 99.9, 100, 800].map(rateStrength),
    ['weak', 'weak', 'weak', 'fair', 'fair', 'strong', 'strong', 'veryStrong', 'veryStrong'],
  );

  // Half of 2^64 = 9 223 372 036 854 775 808 guesses at 10^10 a second is
  // 922 337 204 seconds: 29.2 years.
  near(crackSeconds(64), 922337203.6854776, 1e-3);
  assert.deepEqual(crackTime(crackSeconds(64)), { kind: 'unit', unit: 'year', value: 29 });
  // 2^39 / 10^10 = 54.98 s.
  assert.deepEqual(crackTime(crackSeconds(40)), { kind: 'unit', unit: 'second', value: 54 });
  // A four-digit PIN: 5000 guesses on average.
  near(crackSeconds(pinEntropy(4)), 5e-7, 1e-12);
  assert.deepEqual(crackTime(crackSeconds(pinEntropy(4))), { kind: 'instant' });
  // Five EFF words: 7776^5 / 2 / 10^10 seconds = 45.0 years.
  assert.deepEqual(crackTime(crackSeconds(passphraseEntropy({ words: 5 }))), { kind: 'unit', unit: 'year', value: 45 });

  assert.deepEqual(crackTime(0), { kind: 'instant' });
  assert.deepEqual(crackTime(0.99), { kind: 'instant' });
  assert.deepEqual(crackTime(NaN), { kind: 'instant' });
  assert.deepEqual(crackTime(1), { kind: 'unit', unit: 'second', value: 1 });
  assert.deepEqual(crackTime(59.9), { kind: 'unit', unit: 'second', value: 59 });
  assert.deepEqual(crackTime(60), { kind: 'unit', unit: 'minute', value: 1 });
  assert.deepEqual(crackTime(3600 * 23.5), { kind: 'unit', unit: 'hour', value: 23 });
  assert.deepEqual(crackTime(86400 * 3), { kind: 'unit', unit: 'day', value: 3 });
  assert.deepEqual(crackTime(86400 * 100), { kind: 'unit', unit: 'month', value: 3 });
  const year = 365.25 * 86400;
  assert.deepEqual(crackTime(year * 999.5), { kind: 'unit', unit: 'year', value: 999 });
  assert.deepEqual(crackTime(year * 1000), { kind: 'thousand' });
  assert.deepEqual(crackTime(year * 999999), { kind: 'thousand' });
  assert.deepEqual(crackTime(year * 1e6), { kind: 'million' });
  assert.deepEqual(crackTime(year * 1e9), { kind: 'billion' });
  assert.deepEqual(crackTime(year * 1e12), { kind: 'trillion' });
  assert.deepEqual(crackTime(Infinity), { kind: 'trillion' });
  // The longest thing the tool can make still gives a finite answer.
  assert.ok(Number.isFinite(crackSeconds(passwordEntropy({ length: 128 }))));
});

// --------------------------------------------------------------- options ----

test('sanitizeOptions makes anything from storage safe', () => {
  assert.deepEqual(sanitizeOptions(null), { ...DEFAULT_OPTIONS });
  assert.deepEqual(sanitizeOptions('nonsense'), { ...DEFAULT_OPTIONS });
  assert.deepEqual(DEFAULT_OPTIONS.length, 20);
  assert.deepEqual(DEFAULT_OPTIONS.words, 5);
  assert.deepEqual(LIMITS, { length: [4, 128, 20], words: [3, 12, 5], pinLength: [4, 12, 6] });

  const o = sanitizeOptions({ mode: 'evil', length: 9999, words: 1, pinLength: 'x', lower: 'yes', separator: 'tab', customSymbols: '#'.repeat(500), more: true, extra: 1 });
  assert.equal(o.mode, 'random');
  assert.equal(o.length, 128);
  assert.equal(o.words, 3);
  assert.equal(o.pinLength, 6);
  assert.equal(o.lower, true);
  assert.equal(o.separator, 'hyphen');
  assert.equal(o.customSymbols.length, 64);
  assert.equal(o.more, true);
  assert.ok(!('extra' in o));
  assert.deepEqual(Object.keys(o), Object.keys(DEFAULT_OPTIONS));

  // Every set switched off cannot be right: all come back on.
  const none = sanitizeOptions({ lower: false, upper: false, digits: false, symbols: false });
  assert.deepEqual([none.lower, none.upper, none.digits, none.symbols], [true, true, true, true]);
  const some = sanitizeOptions({ lower: false, upper: false, digits: true, symbols: false, mode: 'pin', length: 4.5 });
  assert.deepEqual([some.lower, some.upper, some.digits, some.symbols, some.mode, some.length], [false, false, true, false, 'pin', 20]);
});

test('the code never reaches for Math.random, storage or the console itself', async () => {
  const source = await readFile(new URL('../tools/password-generator/tool.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /Math\s*\.\s*random/);
  assert.doesNotMatch(source, /console\s*\./);
  assert.doesNotMatch(source, /localStorage|sessionStorage|document\.title|location\b|history\b|innerHTML|fetch\(/);
  // The only thing ever handed to the store is the options object.
  assert.deepEqual(source.match(/ctx\.store\.\w+\([^)]*\)/g), ["ctx.store.set('options', opts)", "ctx.store.get('options', null)"]);
});

test('strings: no placeholder left over, and the tool is named in every language', () => {
  for (const lang of LANG_CODES) {
    assert.ok(!('comingSoon' in strings[lang]));
    for (const key of ['name', 'description', 'keywords']) assert.ok(strings[lang][key].trim(), `${lang}.${key}`);
    assert.match(strings[lang].attribution, /\{list\}/);
    assert.match(strings[lang].attribution, /\{license\}/);
  }
});

// ---------------------------------------------------------------- browser ----

const secret = (page) => page.locator(`${ROOT} [data-secret="main"]`).textContent();
const mode = (page, index) => page.locator(`${ROOT} .segmented__label`).nth(index).click();
const freshButton = (page) => page.locator(`${ROOT} .btn-row .btn`).nth(1);
const stat = (page, name) => page.locator(`${ROOT} [data-stat="${name}"]`).textContent();
const noSidewaysScroll = async (page, label) => {
  const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  assert.ok(scroll <= client, `${label}: page is ${scroll}px wide in a ${client}px window`);
};

test('opens with a strong password, makes new ones, and copies', async () => {
  const site = await open({ contextOptions: { permissions: ['clipboard-read', 'clipboard-write'] } });
  try {
    await site.goto('password-generator');
    const { page } = site;
    const first = await secret(page);
    assert.equal(first.length, 20);
    for (const re of [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/]) assert.match(first, re);

    // Shown large, monospace, left-to-right, as the one marked answer.
    const output = page.locator(`${ROOT} .output.ltr`).first();
    assert.equal(await output.locator('.result__value').count(), 1);
    assert.match(await output.evaluate((el) => getComputedStyle(el).fontFamily), /mono/i);
    assert.ok((await output.locator('.result__value').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))) >= 24);
    // Digits and symbols are tinted, letters are not; the text itself is intact.
    const kinds = await output.locator('[data-kind]').evaluateAll((els) => els.map((el) => [el.dataset.kind, el.textContent, getComputedStyle(el).color]));
    assert.equal(kinds.map((k) => k[1]).join(''), first);
    const colourOf = (kind) => new Set(kinds.filter((k) => k[0] === kind).map((k) => k[2]));
    assert.equal(colourOf('digit').size, 1);
    assert.notDeepEqual(colourOf('digit'), colourOf('letter'));
    assert.notDeepEqual(colourOf('symbol'), colourOf('letter'));

    assert.equal(await stat(page, 'strength'), strings.en.veryStrong);
    assert.equal(await stat(page, 'entropy'), '128 bits');
    assert.equal(await stat(page, 'crack'), strings.en.overTrillion);

    const fresh = freshButton(page);
    assert.equal(await fresh.innerText(), strings.en.newRandom);
    assert.equal(await fresh.getAttribute('aria-label'), strings.en.newRandomAria);
    const seen = new Set([first]);
    for (let i = 0; i < 5; i += 1) {
      await fresh.click();
      seen.add(await secret(page));
    }
    assert.equal(seen.size, 6, 'every click gives a different password');

    // Keyboard: Enter on the button works too.
    await fresh.focus();
    await page.keyboard.press('Enter');
    const current = await secret(page);
    assert.ok(!seen.has(current));

    const copy = page.locator(`${ROOT} .btn--primary`);
    assert.equal(await copy.getAttribute('aria-label'), strings.en.copyRandom);
    await copy.click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), current);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('length: slider and number box stay together, bad numbers are explained and forgiven', async () => {
  const site = await open();
  try {
    await site.goto('password-generator');
    const { page } = site;
    const number = page.locator(`${ROOT} [data-option="length"]`);
    const range = page.locator(`${ROOT} [data-range="length"]`);
    const error = page.locator(`${ROOT} .field .error`).first();

    await number.fill('32');
    assert.equal((await secret(page)).length, 32);
    assert.equal(await range.inputValue(), '32');
    assert.equal(await error.isVisible(), false);

    // Too small: flagged, explained, nothing changes under the person's fingers.
    await number.fill('2');
    assert.equal(await number.getAttribute('aria-invalid'), 'true');
    assert.equal(await error.isVisible(), true);
    assert.equal(await error.innerText(), strings.en.rangeError.replace('{min}', '4').replace('{max}', '128'));
    assert.equal(await number.getAttribute('aria-describedby'), await error.getAttribute('id'));
    assert.equal((await secret(page)).length, 32);
    // Leaving the box pulls it into range.
    await number.blur();
    assert.equal(await number.inputValue(), '4');
    assert.equal(await number.getAttribute('aria-invalid'), null);
    assert.equal(await error.isVisible(), false);
    assert.equal((await secret(page)).length, 4);
    // Four characters, four sets: one of each, every time.
    for (let i = 0; i < 15; i += 1) {
      await freshButton(page).click();
      const pw = await secret(page);
      for (const re of [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/]) assert.match(pw, re);
    }

    await number.fill('5000');
    assert.equal(await error.isVisible(), true);
    await number.blur();
    assert.equal(await number.inputValue(), '128');
    assert.equal((await secret(page)).length, 128);
    await noSidewaysScroll(page, '128 characters');

    // Not a number at all: the last good value comes back.
    await number.fill('abc');
    assert.equal(await number.getAttribute('aria-invalid'), 'true');
    await number.blur();
    assert.equal(await number.inputValue(), '128');
    await number.fill('');
    assert.equal(await error.isVisible(), true);
    await number.blur();
    assert.equal(await number.inputValue(), '128');

    // Full-width digits, as typed with a Japanese keyboard.
    await number.fill('１６');
    assert.equal((await secret(page)).length, 16);
    assert.equal(await range.inputValue(), '16');

    // The slider works from the keyboard and moves the number box.
    await range.focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await number.inputValue(), '17');
    assert.equal((await secret(page)).length, 17);
    await page.keyboard.press('Home');
    assert.equal(await number.inputValue(), '4');
    await page.keyboard.press('End');
    assert.equal(await number.inputValue(), '128');
    assert.equal(await range.getAttribute('aria-label'), strings.en.length);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('character sets: the last one cannot be switched off; look-alikes and custom symbols', async () => {
  const site = await open();
  try {
    await site.goto('password-generator');
    const { page } = site;
    const box = (key) => page.locator(`${ROOT} [data-option="${key}"]`);
    const status = page.locator(`${ROOT} fieldset [role="status"]`);

    await box('upper').uncheck();
    await box('digits').uncheck();
    await box('symbols').uncheck();
    assert.match(await secret(page), /^[a-z]{20}$/);
    assert.equal(await stat(page, 'entropy'), '94 bits'); // 20 * log2(26) = 94.0
    assert.equal(await stat(page, 'strength'), strings.en.strong);
    assert.equal(await status.innerText(), '');
    assert.equal(await page.locator(`${ROOT} [data-option="customSymbols"]`).isVisible(), false);

    await box('lower').click();
    assert.equal(await box('lower').isChecked(), true, 'the last set stays on');
    assert.equal(await status.innerText(), strings.en.lastSet);
    assert.match(await secret(page), /^[a-z]{20}$/);

    await box('digits').check();
    assert.equal(await status.innerText(), '');
    await box('lower').uncheck();
    assert.match(await secret(page), /^[0-9]{20}$/);

    // Look-alikes: none in a long password, however often it is made.
    for (const key of ['lower', 'upper', 'symbols']) await box(key).check();
    await page.locator(`${ROOT} [data-option="length"]`).fill('128');
    await box('noLookalike').check();
    assert.equal(await stat(page, 'entropy'), '806 bits'); // 128 * log2(24 + 24 + 8 + 23) = 806.9
    for (let i = 0; i < 10; i += 1) {
      await freshButton(page).click();
      assert.doesNotMatch(await secret(page), /[0Oo1lI|]/);
    }
    await box('noLookalike').uncheck();

    // Only the symbols asked for.
    const custom = page.locator(`${ROOT} [data-option="customSymbols"]`);
    assert.equal(await custom.getAttribute('placeholder'), DEFAULT_SYMBOLS);
    await custom.fill('#+ a1');
    const pw = await secret(page);
    assert.match(pw, /^[a-zA-Z0-9#+]{128}$/);
    assert.match(pw, /[#+]/);
    assert.equal(await custom.getAttribute('aria-invalid'), null);

    // Nothing usable: said plainly, and the usual set carries on.
    const symbolsError = page.locator(`${ROOT} .field:has([data-option="customSymbols"]) .error`);
    await custom.fill('abc');
    assert.equal(await custom.getAttribute('aria-invalid'), 'true');
    assert.equal(await symbolsError.innerText(), strings.en.symbolsError);
    assert.match(await secret(page), /[^a-zA-Z0-9]/);
    await custom.fill('');
    assert.equal(await custom.getAttribute('aria-invalid'), null);
    assert.equal(await symbolsError.isVisible(), false);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('passphrase: word list loads only when asked for, words come from it, options apply', async () => {
  const site = await open();
  try {
    const requests = [];
    site.page.on('request', (req) => requests.push(new URL(req.url()).pathname));
    await site.goto('password-generator');
    const { page } = site;
    await freshButton(page).click();
    assert.ok(requests.some((p) => p.endsWith('/password-generator/tool.js')));
    assert.ok(!requests.some((p) => p.includes('wordlist')), 'the word list is not fetched for random passwords');

    await mode(page, 1);
    await page.waitForFunction((sel) => document.querySelector(sel)?.textContent, `${ROOT} [data-secret="main"]`);
    assert.ok(requests.some((p) => p.endsWith('/password-generator/wordlist.js')));
    let words = (await secret(page)).split('-');
    assert.equal(words.length, 5);
    for (const w of words) assert.ok(WORDS.includes(w), w);

    assert.equal(await stat(page, 'strength'), strings.en.strong);
    assert.equal(await stat(page, 'entropy'), '64 bits'); // 5 * 12.92 = 64.6
    assert.equal(await stat(page, 'crack'), '45 years');
    assert.equal(await freshButton(page).innerText(), strings.en.newPassphrase);
    assert.equal(await page.locator(`${ROOT} .btn--primary`).getAttribute('aria-label'), strings.en.copyPassphrase);

    // Says the words are English, and credits the list with working links.
    const text = await page.locator(ROOT).innerText();
    assert.ok(text.includes(strings.en.wordsNote.replace('{count}', '7,776')));
    const credit = page.locator(`${ROOT} [data-attribution]`);
    assert.equal(await credit.innerText(), 'Word list: EFF Large Wordlist by the Electronic Frontier Foundation, used under CC BY 3.0 US.');
    assert.deepEqual(await credit.locator('a').evaluateAll((links) => links.map((a) => [a.textContent, a.href, a.rel])), [
      ['EFF Large Wordlist', 'https://www.eff.org/dice', 'noopener noreferrer'],
      ['CC BY 3.0 US', 'https://creativecommons.org/licenses/by/3.0/us/', 'noopener noreferrer'],
    ]);

    await page.locator(`${ROOT} [data-option="words"]`).fill('8');
    await page.locator(`${ROOT} [data-option="separator"]`).selectOption('space');
    await page.locator(`${ROOT} [data-option="capitalize"]`).check();
    words = (await secret(page)).split(' ');
    assert.equal(words.length, 8);
    for (const w of words) {
      assert.match(w, /^[A-Z]/);
      assert.ok(WORDS.includes(w.charAt(0).toLowerCase() + w.slice(1)), w);
    }
    assert.equal(await stat(page, 'entropy'), '103 bits'); // 8 * 12.92 = 103.4
    assert.equal(await stat(page, 'strength'), strings.en.veryStrong);

    await page.locator(`${ROOT} [data-option="number"]`).check();
    await page.locator(`${ROOT} [data-option="separator"]`).selectOption('none');
    await page.locator(`${ROOT} [data-option="words"]`).fill('3');
    const joined = await secret(page);
    assert.match(joined, /^([A-Z][a-z-]+[0-9]?){3}$/);
    assert.equal((joined.match(/[0-9]/g) || []).length, 1);
    assert.equal(await stat(page, 'entropy'), '43 bits'); // 3 * 12.92 + log2(30) = 43.7
    assert.equal(await stat(page, 'strength'), strings.en.weak);
    await noSidewaysScroll(page, 'passphrase');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('passphrase: a word list that will not load is explained, and Try again works', async () => {
  const site = await open();
  try {
    await site.goto('password-generator');
    const { page } = site;
    await page.route('**/wordlist.js*', (route) => route.abort());
    await mode(page, 1);
    const alert = page.locator(`${ROOT} [role="alert"]`);
    await alert.waitFor();
    assert.equal(await alert.innerText(), strings.en.wordsError);
    assert.equal(await secret(page), '');
    assert.equal(await page.locator(`${ROOT} .btn--primary`).isDisabled(), true);
    assert.equal(await stat(page, 'entropy'), '—');

    // The other modes are untouched by it.
    await mode(page, 2);
    assert.match(await secret(page), /^[0-9]{6}$/);
    await mode(page, 1);
    await alert.waitFor();

    await page.unroute('**/wordlist.js*');
    await page.getByRole('button', { name: strings.en.retry }).click();
    await page.waitForFunction((sel) => document.querySelector(sel)?.textContent, `${ROOT} [data-secret="main"]`);
    assert.equal((await secret(page)).split('-').length, 5);
    assert.equal(await alert.count(), 0);
    assert.ok(site.errors.length > 0 && site.errors.every((e) => /Failed to load resource|ERR_FAILED/.test(e)), site.errors.join('\n'));
  } finally {
    await site.close();
  }
});

test('PIN: digits only, honest about its strength', async () => {
  const site = await open();
  try {
    await site.goto('password-generator');
    const { page } = site;
    await mode(page, 2);
    assert.match(await secret(page), /^[0-9]{6}$/);
    assert.equal(await stat(page, 'strength'), strings.en.weak);
    assert.equal(await stat(page, 'entropy'), '19 bits');
    assert.equal(await stat(page, 'crack'), strings.en.instant);
    assert.equal(await page.getByText(strings.en.pinNote).isVisible(), true);
    assert.equal(await freshButton(page).getAttribute('aria-label'), strings.en.newPinAria);

    await page.locator(`${ROOT} [data-option="pinLength"]`).fill('12');
    assert.match(await secret(page), /^[0-9]{12}$/);
    assert.equal(await stat(page, 'entropy'), '39 bits');
    assert.equal(await stat(page, 'crack'), '50 seconds'); // 10^12 / 2 / 10^10
    await page.locator(`${ROOT} [data-option="pinLength"]`).fill('4');
    assert.match(await secret(page), /^[0-9]{4}$/);
    await page.locator(`${ROOT} [data-option="pinLength"]`).fill('13');
    assert.match(await secret(page), /^[0-9]{4}$/);
    await page.locator(`${ROOT} [data-option="pinLength"]`).blur();
    assert.match(await secret(page), /^[0-9]{12}$/);

    await mode(page, 0);
    assert.equal(await page.getByText(strings.en.pinNote).isVisible(), false);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('several at once: five more, each with its own copy button', async () => {
  const site = await open({ contextOptions: { permissions: ['clipboard-read', 'clipboard-write'] } });
  try {
    await site.goto('password-generator');
    const { page } = site;
    const extras = page.locator(`${ROOT} [data-secret="extra"]`);
    assert.equal(await extras.count(), 0);
    const main = await secret(page);
    await page.locator(`${ROOT} [data-option="more"]`).check();
    assert.equal(await secret(page), main, 'asking for more leaves the first one alone');
    const list = await extras.allTextContents();
    assert.equal(list.length, 5);
    assert.equal(new Set([main, ...list]).size, 6);
    for (const pw of list) assert.equal(pw.length, 20);

    const third = page.getByRole('button', { name: strings.en.copyNth.replace('{n}', '3') });
    await third.click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), list[2]);
    const size = await third.boundingBox();
    assert.ok(size.width >= 44 && size.height >= 44, 'touch target');

    await freshButton(page).click();
    const next = await extras.allTextContents();
    assert.equal(next.length, 5);
    assert.ok(next.every((pw) => !list.includes(pw)));

    await mode(page, 2);
    for (const pin of await extras.allTextContents()) assert.match(pin, /^[0-9]{6}$/);
    await page.locator(`${ROOT} [data-option="more"]`).uncheck();
    assert.equal(await extras.count(), 0);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('privacy: only options are stored; secrets never reach storage, the URL, the title or the console', async () => {
  const site = await open();
  try {
    const consoleText = [];
    site.page.on('console', (msg) => consoleText.push(msg.text()));
    let mathRandomCalls = 0;
    await site.page.exposeFunction('__countMathRandom', () => {
      mathRandomCalls += 1;
    });
    await site.page.addInitScript(() => {
      const original = Math.random;
      Math.random = () => {
        window.__countMathRandom();
        return original();
      };
    });
    await site.goto('password-generator');
    const { page } = site;
    const before = mathRandomCalls;

    const secrets = new Set();
    const collect = async () => {
      secrets.add(await secret(page));
      for (const s of await page.locator(`${ROOT} [data-secret="extra"]`).allTextContents()) secrets.add(s);
    };
    await page.locator(`${ROOT} [data-option="more"]`).check();
    await collect();
    await freshButton(page).click();
    await collect();
    await page.locator(`${ROOT} [data-option="length"]`).fill('24');
    await collect();
    await mode(page, 1);
    await page.waitForFunction((sel) => document.querySelector(sel)?.textContent, `${ROOT} [data-secret="main"]`);
    await collect();
    await mode(page, 2);
    await page.locator(`${ROOT} [data-option="pinLength"]`).fill('12');
    await collect();
    await page.waitForTimeout(900); // let the spoken status settle
    assert.ok(secrets.size >= 25);
    assert.equal(mathRandomCalls, before, 'Math.random is never used to generate');

    const places = await page.evaluate(() => ({
      local: JSON.stringify(Object.entries(localStorage)),
      session: JSON.stringify(Object.entries(sessionStorage)),
      url: location.href,
      title: document.title,
      cookie: document.cookie,
      status: [...document.querySelectorAll('[role="status"], #toast')].map((el) => el.textContent).join('\n'),
      stored: JSON.parse(localStorage.getItem('benri:password-generator:options')),
      keys: Object.keys(localStorage).filter((k) => k.startsWith('benri:password-generator:')),
    }));
    for (const s of secrets) {
      assert.ok(s.length >= 12);
      for (const [where, text] of Object.entries({ ...places, stored: '', keys: '', console: consoleText.join('\n') })) {
        assert.ok(!String(text).includes(s), `a generated secret turned up in ${where}`);
      }
    }
    assert.deepEqual(places.keys, ['benri:password-generator:options']);
    assert.deepEqual(places.stored, { ...DEFAULT_OPTIONS, mode: 'pin', length: 24, pinLength: 12, more: true });
    assert.match(places.status, new RegExp(strings.en.updated.replace('{strength}', strings.en.weak)));
    assert.ok((await page.locator(ROOT).innerText()).includes(strings.en.privacy));

    // The options come back after a reload; the secret does not.
    const old = await secret(page);
    await page.reload();
    await page.waitForSelector(`${ROOT} [data-secret="main"]`);
    assert.match(await secret(page), /^[0-9]{12}$/);
    assert.notEqual(await secret(page), old);
    assert.equal(await page.locator(`${ROOT} [data-secret="extra"]`).count(), 5);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('junk in storage is ignored', async () => {
  const site = await open();
  try {
    await site.page.addInitScript(() => localStorage.setItem('benri:password-generator:options', '{"mode":"nope","length":-3,"lower":false,"upper":false,"digits":false,"symbols":false,"separator":7}'));
    await site.goto('password-generator');
    // An unknown mode falls back to a random password, a length of -3 to the
    // shortest allowed, and "no sets at all" to all four.
    const pw = await secret(site.page);
    assert.equal(pw.length, 4);
    for (const re of [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/]) assert.match(pw, re);
    assert.equal(await site.page.locator(`${ROOT} [data-option="length"]`).inputValue(), '4');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('no secure random numbers: says so and makes nothing (no Math.random fallback)', async () => {
  const site = await open();
  try {
    await site.page.addInitScript(() => {
      Object.defineProperty(Crypto.prototype, 'getRandomValues', { value: undefined, configurable: true });
      Math.random = () => {
        throw new Error('Math.random was called');
      };
    });
    await site.goto('password-generator');
    const { page } = site;
    assert.equal(await page.locator(`${ROOT} [role="alert"]`).innerText(), strings.en.noCrypto);
    assert.equal(await secret(page), '');
    assert.equal(await page.locator(`${ROOT} .btn--primary`).isDisabled(), true);
    await mode(page, 2);
    assert.equal(await secret(page), '');
    assert.equal(await page.locator(`${ROOT} [role="alert"]`).innerText(), strings.en.noCrypto);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('options survive a language switch, and the page is translated', async () => {
  const site = await open();
  try {
    await site.goto('password-generator');
    const { page } = site;
    await page.locator(`${ROOT} [data-option="length"]`).fill('32');
    await page.locator(`${ROOT} [data-option="symbols"]`).uncheck();
    await page.selectOption('#lang-select', 'de');
    await page.waitForFunction((name) => document.querySelector('h1')?.textContent === name, strings.de.name);
    assert.equal(await page.locator(`${ROOT} [data-option="length"]`).inputValue(), '32');
    assert.equal(await page.locator(`${ROOT} [data-option="symbols"]`).isChecked(), false);
    assert.match(await secret(page), /^[a-zA-Z0-9]{32}$/);
    assert.equal(await freshButton(page).innerText(), strings.de.newRandom);
    assert.equal(await stat(page, 'entropy'), '190 Bit'); // 32 * log2(62) = 190.5

    await mode(page, 1);
    await page.waitForFunction((sel) => document.querySelector(sel)?.textContent, `${ROOT} [data-secret="main"]`);
    await page.locator(`${ROOT} [data-option="words"]`).fill('7');
    await page.selectOption('#lang-select', 'ar');
    await page.waitForFunction((name) => document.querySelector('h1')?.textContent === name, strings.ar.name);
    assert.equal((await secret(page)).split('-').length, 7);
    assert.equal(await page.locator(`${ROOT} .result__label`).innerText(), strings.ar.modePassphrase);
    // Passwords read left to right even on a right-to-left page.
    assert.equal(await page.locator(`${ROOT} .output`).first().evaluate((el) => getComputedStyle(el).direction), 'ltr');
    assert.equal(await page.evaluate(() => document.documentElement.dir), 'rtl');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('all ten languages: every mode mounts cleanly and nothing scrolls sideways at 320 px', async () => {
  const site = await open({ viewport: { width: 320, height: 640 } });
  try {
    const { page } = site;
    for (const lang of LANG_CODES) {
      const s = strings[lang];
      await site.goto('password-generator', { lang });
      // First visit only: longest settings, so wrapping is put to the test.
      if (lang === LANG_CODES[0]) await page.locator(`${ROOT} [data-option="more"]`).check();
      assert.equal(await page.locator('h1').innerText(), s.name);
      assert.equal(await page.locator(`${ROOT} h2`).innerText(), s.options);
      for (const [index, label, fresh] of [
        [0, s.labelRandom, s.newRandom],
        [1, s.modePassphrase, s.newPassphrase],
        [2, s.modePin, s.newPin],
      ]) {
        await mode(page, index);
        await page.waitForFunction((sel) => document.querySelector(sel)?.textContent, `${ROOT} [data-secret="main"]`);
        assert.equal(await page.locator(`${ROOT} .result__label`).innerText(), label, lang);
        assert.equal(await freshButton(page).innerText(), fresh, lang);
        assert.equal(await page.locator(`${ROOT} [data-secret="extra"]`).count(), 5);
        // Everything on the page except the random secrets themselves, which
        // may contain anything.
        const text = await page.locator(ROOT).evaluate((el) => {
          const copy = el.cloneNode(true);
          copy.querySelectorAll('[data-secret]').forEach((node) => node.remove());
          return copy.textContent;
        });
        assert.doesNotMatch(text, /\{\w+\}|undefined|NaN|\[object/, `${lang}: unfilled text`);
        assert.ok(text.includes(s.crackHint), `${lang}: translated hint`);
        assert.ok(text.includes(s.privacy), `${lang}: privacy note`);
        await noSidewaysScroll(page, `${lang} mode ${index}`);
        // Controls are big enough to hit with a thumb.
        for (const button of await page.locator(`${ROOT} button:visible`).all()) {
          const box = await button.boundingBox();
          assert.ok(box.height >= 44 && box.width >= 44, `${lang}: button ${Math.round(box.width)}x${Math.round(box.height)}`);
        }
      }
      // An error message in this language fits too.
      await mode(page, 0);
      await page.locator(`${ROOT} [data-option="customSymbols"]`).fill('abc');
      await page.locator(`${ROOT} [data-option="length"]`).fill('1');
      assert.deepEqual(await page.locator(`${ROOT} .error:visible`).allInnerTexts(), [s.rangeError.replace('{min}', '4').replace('{max}', '128'), s.symbolsError]);
      await noSidewaysScroll(page, `${lang} with errors`);
      await page.locator(`${ROOT} [data-option="customSymbols"]`).fill('');
      await page.locator(`${ROOT} [data-option="length"]`).fill('128');
      await noSidewaysScroll(page, `${lang} at 128 characters`);
      await page.locator(`${ROOT} [data-option="length"]`).fill('20');
    }
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});
