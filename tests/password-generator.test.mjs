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
  passphraseWords,
  passphraseEntropy,
  generatePin,
  pinEntropy,
  rateStrength,
  crackSeconds,
  crackTime,
  sanitizeOptions,
  evenRows,
  layoutSecret,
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

test('passphraseWords gives the words one by one, and generatePassphrase is those words joined', () => {
  const list = ['alpha', 'bravo', 'charlie', 'delta'];
  assert.deepEqual(passphraseWords({ words: 3 }, list, fake([0, 3, 1])), ['alpha', 'delta', 'bravo']);
  assert.deepEqual(passphraseWords({ words: 2, capitalize: true, number: true }, list, fake([2, 1, 0, 9])), ['Charlie9', 'Bravo']);
  // The separator has no say in which words are drawn.
  assert.deepEqual(passphraseWords({ words: 2, separator: '.' }, list, fake([3, 3])), ['delta', 'delta']);
  assert.equal(generatePassphrase({ words: 2, separator: '.' }, list, fake([3, 3])), 'delta.delta');
  assert.throws(() => passphraseWords({ words: 2 }, ['only']), RangeError);
  assert.throws(() => passphraseWords({ words: 1.5 }, list), RangeError);
});

test('no position in a password is favoured: each one matches the exact odds, set by set and character by character', () => {
  // Six characters from the default sets. Requiring one of each set changes
  // the odds from the plain "set size / pool" (a digit turns up in a given
  // place 20.4 % of the time, not 11.8 %), and it must change them equally
  // at every position. The exact figure, by inclusion–exclusion: with a
  // character of set S in one place, the other five places must hold the
  // other three sets.
  const options = { length: 6 };
  const sets = characterSets(options);
  const sizes = sets.map((set) => set.length);
  const pool = sizes.reduce((a, b) => a + b, 0);
  const covering = (places, required) => {
    let total = 0;
    for (let mask = 0; mask < 1 << required.length; mask += 1) {
      let missing = 0;
      let bits = 0;
      required.forEach((size, i) => {
        if (mask & (1 << i)) {
          missing += size;
          bits += 1;
        }
      });
      total += (bits % 2 ? -1 : 1) * (pool - missing) ** places;
    }
    return total;
  };
  const every = covering(6, sizes);
  const odds = sizes.map((size, i) => (size * covering(5, sizes.filter((_, j) => j !== i))) / every);
  near(odds.reduce((a, b) => a + b, 0), 1, 1e-12);
  near(odds[2], 0.20401, 1e-5);
  near(passwordEntropy(options), Math.log2(every), 1e-9);

  const setOf = new Map();
  sets.forEach((set, i) => set.forEach((ch) => setOf.set(ch, i)));
  const rounds = 90000;
  const counts = Array.from({ length: 6 }, () => new Map());
  for (let r = 0; r < rounds; r += 1) {
    const pw = generatePassword(options);
    for (let at = 0; at < 6; at += 1) counts[at].set(pw[at], (counts[at].get(pw[at]) || 0) + 1);
  }
  counts.forEach((seen, at) => {
    const perSet = sizes.map(() => 0);
    for (const [ch, n] of seen) perSet[setOf.get(ch)] += n;
    const chi = perSet.reduce((sum, n, i) => sum + (n - rounds * odds[i]) ** 2 / (rounds * odds[i]), 0);
    assert.ok(chi < chiLimit(3), `position ${at + 1}: sets ${perSet} against ${odds.map((p) => Math.round(p * rounds))}`);
    sets.forEach((set, i) => {
      const within = set.map((ch) => seen.get(ch) || 0);
      assert.ok(chiSquare(within, perSet[i] / set.length) < chiLimit(set.length - 1), `position ${at + 1}, set ${i + 1}: ${within}`);
    });
  });
});

test('no position in a PIN is favoured, and the extra digit of a passphrase lands on any word with any value', () => {
  const rounds = 30000;
  const pin = Array.from({ length: 12 }, () => new Array(10).fill(0));
  for (let r = 0; r < rounds; r += 1) [...generatePin(12)].forEach((d, at) => (pin[at][Number(d)] += 1));
  pin.forEach((digits, at) => assert.ok(chiSquare(digits, rounds / 10) < chiLimit(9), `PIN position ${at + 1}: ${digits}`));

  const place = new Array(4).fill(0);
  const value = new Array(10).fill(0);
  const capital = new Array(26).fill(0);
  for (let r = 0; r < rounds; r += 1) {
    const words = passphraseWords({ words: 4, number: true, capitalize: true }, WORDS);
    const at = words.findIndex((w) => /[0-9]$/.test(w));
    assert.equal(words.filter((w) => /[0-9]/.test(w)).length, 1);
    place[at] += 1;
    value[Number(words[at].slice(-1))] += 1;
    for (const w of words) {
      assert.match(w, /^[A-Z][a-z-]+[0-9]?$/);
      assert.ok(WORDS.includes(w.replace(/[0-9]$/, '').toLowerCase()));
    }
    capital[words[0].charCodeAt(0) - 65] += 1;
  }
  assert.ok(chiSquare(place, rounds / 4) < chiLimit(3), `word given the digit: ${place}`);
  assert.ok(chiSquare(value, rounds / 10) < chiLimit(9), `digit: ${value}`);
  // First letters follow the list itself (many more words start with s than with y).
  const starts = new Array(26).fill(0);
  for (const w of WORDS) starts[w.charCodeAt(0) - 97] += 1;
  const chi = capital.reduce((sum, n, i) => (starts[i] ? sum + (n - (rounds * starts[i]) / 7776) ** 2 / ((rounds * starts[i]) / 7776) : sum), 0);
  assert.ok(chi < chiLimit(starts.filter(Boolean).length - 1));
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

test('sanitizeOptions: lists, inherited names and wrong types are not options', () => {
  // A list has a `length` of its own; it must not become the password length.
  assert.deepEqual(sanitizeOptions([]), { ...DEFAULT_OPTIONS });
  assert.deepEqual(sanitizeOptions([1, 2, 3]), { ...DEFAULT_OPTIONS });
  // Names every object inherits are not separators ("-" must not become
  // "function Object() { [native code] }").
  for (const separator of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf', ['hyphen'], { toString: () => 'dot' }, 7, null, true]) {
    assert.equal(sanitizeOptions({ separator }).separator, 'hyphen', String(separator));
  }
  for (const separator of ['hyphen', 'space', 'dot', 'underscore', 'none']) assert.equal(sanitizeOptions({ separator }).separator, separator);
  assert.deepEqual(sanitizeOptions({ mode: ['pin'], length: '32', words: null, pinLength: [8], customSymbols: ['#'], more: 1, capitalize: 'true', number: {} }), { ...DEFAULT_OPTIONS });
  assert.equal(sanitizeOptions({ length: 1e308 }).length, 128);
  assert.equal(sanitizeOptions({ length: -1e308 }).length, 4);
  // Half a surrogate pair left by cutting a long string does no harm.
  const cut = sanitizeOptions({ customSymbols: '#'.repeat(63) + '😀' }).customSymbols;
  assert.equal(cut.length, 64);
  assert.equal(cleanSymbols(cut), '#');
});

test('saved options are read without Object.hasOwn (phones from before 2022 lack it)', async () => {
  const original = Object.hasOwn;
  delete Object.hasOwn;
  try {
    assert.equal(typeof Object.hasOwn, 'undefined');
    assert.equal(sanitizeOptions({ mode: 'passphrase', separator: 'dot', words: 7 }).separator, 'dot');
    assert.equal(sanitizeOptions({ separator: 'constructor' }).separator, 'hyphen');
  } finally {
    Object.hasOwn = original;
  }
  // Nor anything else newer than Safari 14 / Chrome 88 in the code itself.
  const source = (await readFile(new URL('../tools/password-generator/tool.js', import.meta.url), 'utf8')).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.doesNotMatch(source, /Object\.hasOwn\b|\.at\(|\.findLast|\.toSorted|\.toReversed|\.toSpliced|\.with\(|structuredClone|\.replaceAll\(|\?\?=|\|\|=|&&=|Object\.groupBy|Array\.fromAsync|\.flatMap\(/);
});

// ---------------------------------------------------------------- layout ----

test('evenRows: as few rows as will do, none of them a stray character', () => {
  assert.deepEqual(evenRows(20, 20), [20]);
  assert.deepEqual(evenRows(21, 20), [11, 10]); // not 20 + 1
  assert.deepEqual(evenRows(32, 31), [16, 16]); // not 31 + 1
  assert.deepEqual(evenRows(64, 21), [16, 16, 16, 16]); // not 21 + 21 + 21 + 1
  assert.deepEqual(evenRows(128, 23), [22, 22, 21, 21, 21, 21]);
  assert.deepEqual(evenRows(5, 0), [5]);
  for (let length = 1; length <= 128; length += 1) {
    for (let fits = 1; fits <= 60; fits += 1) {
      const rows = evenRows(length, fits);
      assert.equal(rows.reduce((a, b) => a + b, 0), length);
      assert.equal(rows.length, Math.ceil(length / fits), 'no more rows than needed');
      assert.ok(Math.max(...rows) <= fits && Math.max(...rows) - Math.min(...rows) <= 1, `${length} in rows of ${fits}: ${rows}`);
    }
  }
});

test('layoutSecret: one line when it fits, otherwise even rows or whole words, always within the box', () => {
  // Characters 0.6 em wide (a typical monospace face), 16 px to the rem.
  // 20 characters in 300 px: 300 * 0.985 / (20 * 0.6) = 24.6 px, on one line.
  let plan = layoutSecret(20, 300, 0.6);
  assert.deepEqual(plan.rows, [20]);
  near(plan.size, 24.625, 1e-9);
  // Plenty of room: capped at 2rem, or 2.25rem for something as short as a PIN.
  assert.deepEqual(layoutSecret(20, 1000, 0.6), { size: 32, rows: [20] });
  assert.deepEqual(layoutSecret(12, 1000, 0.6), { size: 36, rows: [12] });
  assert.deepEqual(layoutSecret(13, 1000, 0.6), { size: 32, rows: [13] });
  // 23 characters in 228 px (a 320 px phone) still fit at 16.3 px; 24 do not
  // (15.6 px is under 1rem) and become two rows of 12, enlarged to 1.5rem.
  near(layoutSecret(23, 228, 0.6).size, (228 * 0.985) / (23 * 0.6), 1e-9);
  assert.deepEqual(layoutSecret(23, 228, 0.6).rows, [23]);
  assert.deepEqual(layoutSecret(24, 228, 0.6), { size: 24, rows: [12, 12] });
  // 32 characters: 20 fit a row at 18 px, so two rows of 16, at 224.58 / 9.6 = 23.4 px.
  plan = layoutSecret(32, 228, 0.6);
  assert.deepEqual(plan.rows, [16, 16]);
  near(plan.size, 224.58 / 9.6, 1e-9);
  // 128 characters: 23 fit at 16 px, six rows of 22 or 21, at 224.58 / 13.2 = 17.0 px.
  plan = layoutSecret(128, 228, 0.6);
  assert.deepEqual(plan.rows, [22, 22, 21, 21, 21, 21]);
  near(plan.size, 224.58 / 13.2, 1e-9);
  // A passphrase that does not fit keeps its size and breaks between words only.
  assert.deepEqual(layoutSecret(31, 228, 0.6, { pieces: [8, 8, 8, 7] }), { size: 18, rows: [8, 8, 8, 7] });
  assert.deepEqual(layoutSecret(15, 228, 0.6, { pieces: [8, 7] }).rows, [15]);
  // The smaller list: the size is given, only the rows are worked out.
  assert.deepEqual(layoutSecret(20, 162, 0.6, { fixed: 15 }), { size: 15, rows: [10, 10] }); // 17 fit
  assert.deepEqual(layoutSecret(20, 400, 0.6, { fixed: 15 }), { size: 15, rows: [20] });
  assert.deepEqual(layoutSecret(31, 162, 0.6, { fixed: 15, pieces: [8, 8, 8, 7] }), { size: 15, rows: [8, 8, 8, 7] });
  // Nothing is promised for a box that is unknown or absurdly narrow, or a
  // word wider than the box: the text is left to wrap where it must.
  assert.deepEqual(layoutSecret(20, 0, 0.6), { size: 0, rows: null });
  assert.deepEqual(layoutSecret(20, -24, 0.6), { size: 0, rows: null });
  assert.deepEqual(layoutSecret(20, 300, 0), { size: 0, rows: null });
  assert.deepEqual(layoutSecret(0, 300, 0.6), { size: 0, rows: null });
  assert.equal(layoutSecret(128, 60, 0.6).rows, null);
  assert.equal(layoutSecret(40, 100, 0.6, { pieces: [11, 11, 9, 9] }).rows, null);

  // Whatever the box and the face, every row fits and nothing is lost.
  for (const advance of [0.5, 0.6, 0.602, 0.65]) {
    for (let width = 90; width <= 700; width += 7) {
      for (const length of [4, 6, 12, 13, 20, 21, 32, 33, 64, 65, 128]) {
        const { size, rows } = layoutSecret(length, width, advance);
        if (!rows) continue;
        assert.equal(rows.reduce((a, b) => a + b, 0), length);
        assert.ok(Math.max(...rows) * size * advance <= width, `${length} characters in ${width}px at ${size}px`);
        assert.ok(size >= 16 && size <= 36);
        // Two neighbouring rows never fit on one line, so the rows are what is seen.
        for (let i = 1; i < rows.length; i += 1) assert.ok((rows[i - 1] + rows[i]) * size * advance > width, `${length} in ${width}: ${rows} at ${size}`);
        assert.ok(rows.length === 1 || Math.min(...rows) >= 4, `${length} in ${width}: ${rows}`);
      }
    }
  }
});

test('the code never reaches for Math.random, storage or the console itself', async () => {
  const source = await readFile(new URL('../tools/password-generator/tool.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /Math\s*\.\s*random/);
  assert.doesNotMatch(source, /console\s*\./);
  assert.doesNotMatch(source, /localStorage|sessionStorage|document\.title|document\.cookie|history\b|innerHTML|fetch\(|window\.name/);
  // The address is read in one place only (to tell a change of language from
  // leaving the tool) and never written.
  assert.deepEqual(source.match(/\blocation\b[\w.]*/g), ['location.hash']);
  assert.match(source, /decodeURIComponent\(location\.hash\);/);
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
const waitForText = (page, selector, text) => page.waitForFunction(([sel, wanted]) => document.querySelector(sel)?.textContent === wanted, [selector, text]);
// The size of an element in CSS pixels, as the page measures it. Playwright's
// boundingBox() in Firefox passes through page coordinates of single
// precision, so a 44 px button 1000 px down the page comes back 43.99994 px.
const cssBox = (locator) =>
  locator.evaluate((el) => {
    const { width, height } = el.getBoundingClientRect();
    return { width, height };
  });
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

    const before = await secret(page);
    await box('lower').click();
    assert.equal(await box('lower').isChecked(), true, 'the last set stays on');
    await waitForText(page, `${ROOT} fieldset [role="status"]`, strings.en.lastSet);
    assert.equal(await secret(page), before, 'a refused change does not swap the password');

    // Trying again is explained again: the line is emptied and refilled, so a
    // screen reader announces it a second time instead of staying silent.
    await page.evaluate((sel) => {
      window.__seen = [];
      new MutationObserver(() => window.__seen.push(document.querySelector(sel).textContent)).observe(document.querySelector(sel), { childList: true, characterData: true, subtree: true });
    }, `${ROOT} fieldset [role="status"]`);
    await page.locator(`${ROOT} [data-option="lower"]`).focus();
    await page.keyboard.press('Space');
    assert.equal(await box('lower').isChecked(), true, 'from the keyboard too');
    await page.waitForFunction((text) => window.__seen.length >= 2 && window.__seen[window.__seen.length - 1] === text, strings.en.lastSet);
    assert.deepEqual(await page.evaluate(() => window.__seen), ['', strings.en.lastSet]);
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
    const used = page.locator(`${ROOT} [data-used="symbols"]`);
    assert.equal(await used.textContent(), DEFAULT_SYMBOLS, 'an empty box means the usual set, and says so');
    await custom.fill('#+ a1');
    const pw = await secret(page);
    assert.match(pw, /^[a-zA-Z0-9#+]{128}$/);
    assert.match(pw, /[#+]/);
    assert.equal(await custom.getAttribute('aria-invalid'), null);
    // What is really in use is spelled out, so nothing is dropped silently:
    // "€" and "§" are not used, full-width "！" counts as "!", and "|" goes
    // with the look-alikes.
    assert.equal(await used.textContent(), '#+');
    assert.equal(await page.locator(`${ROOT} .field:has([data-option="customSymbols"])`).innerText().then((text) => text.includes(strings.en.symbolsUsed.replace('{symbols}', '#+'))), true);
    assert.ok((await custom.getAttribute('aria-describedby')).split(' ').includes(await used.evaluate((el) => el.parentElement.id)));
    await custom.fill('€§！|😀-');
    assert.equal(await used.textContent(), '!|-');
    assert.match(await secret(page), /^[a-zA-Z0-9!|-]{128}$/);
    await box('noLookalike').check();
    assert.equal(await used.textContent(), '!-');
    assert.match(await secret(page), /^[a-km-zA-HJ-NP-Z2-9!-]{128}$/);
    await box('noLookalike').uncheck();
    await custom.fill('#+ a1');

    // Nothing usable: said plainly, and the usual set carries on.
    const symbolsError = page.locator(`${ROOT} .field:has([data-option="customSymbols"]) .error`);
    await custom.fill('abc');
    assert.equal(await custom.getAttribute('aria-invalid'), 'true');
    assert.equal(await symbolsError.innerText(), strings.en.symbolsError);
    assert.match(await secret(page), /[^a-zA-Z0-9]/);
    assert.equal(await used.textContent(), DEFAULT_SYMBOLS);
    assert.ok((await custom.getAttribute('aria-describedby')).split(' ').includes(await symbolsError.getAttribute('id')));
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
    // They open like any other link: no new tab without a word of warning.
    assert.deepEqual(await credit.locator('a').evaluateAll((links) => links.map((a) => [a.textContent, a.href, a.rel, a.target, a.lang])), [
      ['EFF Large Wordlist', 'https://www.eff.org/dice', 'noopener noreferrer', '', 'en'],
      ['CC BY 3.0 US', 'https://creativecommons.org/licenses/by/3.0/us/', 'noopener noreferrer', '', 'en'],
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
    let refused = 0;
    await page.route('**/wordlist.js*', (route) => {
      refused += 1;
      return route.abort();
    });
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
    assert.ok(refused > 0, 'the word list was asked for and refused');
    // Chromium writes the refused request to the page's console; Firefox and
    // WebKit do not pass a failed load on as a console message at all. In
    // every engine nothing else (an unhandled rejection above all) is logged.
    const logsFailedLoads = (process.env.BENRI_BROWSER || 'chromium') === 'chromium';
    assert.ok((site.errors.length > 0 || !logsFailedLoads) && site.errors.every((e) => /Failed to load resource|ERR_FAILED/.test(e)), site.errors.join('\n'));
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
    const size = await cssBox(third);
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
      // Every string hanging off window, the window's name and the history entry.
      globals: [
        ...Object.getOwnPropertyNames(window).map((name) => {
          try {
            return typeof window[name] === 'string' ? window[name] : '';
          } catch {
            return '';
          }
        }),
        window.name,
        JSON.stringify(history.state),
      ].join('\n'),
      // The whole page (attributes included) apart from the boxes that show the secrets.
      markup: (() => {
        const copy = document.documentElement.cloneNode(true);
        copy.querySelectorAll('[data-secret]').forEach((node) => node.remove());
        return copy.outerHTML;
      })(),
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
          const box = await cssBox(button);
          assert.ok(box.height >= 44 && box.width >= 44, `${lang}: button ${Math.round(box.width)}x${Math.round(box.height)}`);
        }
      }
      // An error message in this language fits too.
      await mode(page, 0);
      await page.locator(`${ROOT} [data-option="customSymbols"]`).fill('abc');
      await page.locator(`${ROOT} [data-option="length"]`).fill('1');
      const errors = page.locator(`${ROOT} .error:visible`);
      const expected = [s.rangeError.replace('{min}', '4').replace('{max}', '128'), s.symbolsError];
      // Firefox leaves the invisible direction isolates around "! # %" in the
      // Arabic text (U+2066, U+2069) out of innerText; textContent keeps them.
      // Elsewhere innerText is compared with them, exactly as it was.
      const isolates = (text) => ((process.env.BENRI_BROWSER || 'chromium') === 'firefox' ? text.replace(/[\u2066-\u2069]/g, '') : text);
      assert.deepEqual((await errors.allInnerTexts()).map(isolates), expected.map(isolates));
      assert.deepEqual(await errors.allTextContents(), expected);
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

test('text at 200% on a 320 px phone: no mode scrolls sideways, in any language', async () => {
  // Found wanting: a checkbox label's longest word ("großschreiben") held its
  // line open in every browser, and in Safari the chosen separator's name ran
  // on past its select (French, German).
  const site = await open({ viewport: { width: 320, height: 640 } });
  try {
    const { page } = site;
    for (const lang of LANG_CODES) {
      await site.goto('password-generator', { lang });
      if (lang === LANG_CODES[0]) await page.locator(`${ROOT} [data-option="more"]`).check();
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      for (const index of [0, 1, 2]) {
        await mode(page, index);
        await page.waitForFunction((sel) => document.querySelector(sel)?.textContent, `${ROOT} [data-secret="main"]`);
        if (index === 1) {
          // Every separator's name, chosen and shown in its box.
          for (const separator of ['hyphen', 'space', 'dot', 'underscore', 'none']) {
            await page.locator(`${ROOT} [data-option="separator"]`).selectOption(separator);
            await noSidewaysScroll(page, `${lang} at 200%, separator ${separator}`);
          }
        }
        await noSidewaysScroll(page, `${lang} at 200%, mode ${index}`);
      }
      await page.evaluate(() => (document.documentElement.style.fontSize = ''));
    }
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

// ------------------------------------------------- old browsers, bad state ----

test('opens and works in a browser from 2020: no Object.hasOwn, .at(), structuredClone, unit formatting or ResizeObserver', async () => {
  const site = await open({ viewport: { width: 768, height: 900 } });
  try {
    await site.page.addInitScript(() => {
      delete Object.hasOwn;
      delete Object.groupBy;
      for (const name of ['at', 'findLast', 'findLastIndex', 'toSorted', 'toReversed', 'toSpliced', 'with']) delete Array.prototype[name];
      delete String.prototype.at;
      delete String.prototype.replaceAll;
      delete globalThis.structuredClone;
      delete window.ResizeObserver;
      // Safari before 14.1 and Chrome before 77 refuse style: 'unit'.
      const Real = Intl.NumberFormat;
      function Old(locale, options) {
        if (options && options.style === 'unit') throw new RangeError('Value unit out of range for Intl.NumberFormat options property style');
        return new Real(locale, options);
      }
      Old.prototype = Real.prototype;
      Old.supportedLocalesOf = Real.supportedLocalesOf;
      Intl.NumberFormat = Old;
      // Options saved on an earlier visit: this is what used to stop the tool opening.
      if (!localStorage.getItem('benri:password-generator:options')) {
        localStorage.setItem('benri:password-generator:options', JSON.stringify({ mode: 'pin', pinLength: 12, separator: 'dot', words: 5 }));
      }
    });
    await site.goto('password-generator');
    const { page } = site;
    assert.deepEqual(await page.evaluate(() => [typeof Object.hasOwn, typeof [].at, typeof window.ResizeObserver, typeof structuredClone]), ['undefined', 'undefined', 'undefined', 'undefined']);
    assert.match(await secret(page), /^[0-9]{12}$/);
    assert.equal(await stat(page, 'entropy'), '39 bits');
    // No unit formatting: the figure is still given, worded without a plural.
    assert.equal(await stat(page, 'crack'), strings.en.unitSecond.replace('{n}', '50'));

    await mode(page, 1);
    await page.waitForFunction((sel) => document.querySelector(sel)?.textContent, `${ROOT} [data-secret="main"]`);
    const words = (await secret(page)).split('.');
    assert.equal(words.length, 5);
    for (const w of words) assert.ok(WORDS.includes(w), w);
    assert.equal(await stat(page, 'crack'), strings.en.unitYear.replace('{n}', '45'));

    await mode(page, 0);
    assert.equal((await secret(page)).length, 20);
    await freshButton(page).click();
    await page.locator(`${ROOT} [data-option="noLookalike"]`).check();
    assert.doesNotMatch(await secret(page), /[0Oo1lI|]/);

    // Without ResizeObserver the fit follows the window instead.
    const size = () => page.locator(`${ROOT} [data-secret="main"]`).evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    const wide = await size();
    await page.setViewportSize({ width: 320, height: 700 });
    await page.waitForFunction(([sel, before]) => parseFloat(getComputedStyle(document.querySelector(sel)).fontSize) < before, [`${ROOT} [data-secret="main"]`, wide]);
    assert.equal((await visualRows(page, `${ROOT} [data-secret="main"]`)).length, 1);
    await noSidewaysScroll(page, 'old browser at 320 px');

    // And it opens again on the next visit, with what was chosen.
    await page.reload();
    await page.waitForSelector(`${ROOT} [data-secret="main"]`);
    assert.equal(await page.locator(`${ROOT} [data-option="noLookalike"]`).isChecked(), true);
    assert.equal((await secret(page)).length, 20);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('no translation leaves the fallback time wording unfilled', () => {
  for (const lang of LANG_CODES) {
    for (const key of ['unitSecond', 'unitMinute', 'unitHour', 'unitDay', 'unitMonth', 'unitYear']) {
      assert.match(strings[lang][key], /\{n\}/, `${lang}.${key}`);
      assert.notEqual(strings[lang][key].replace('{n}', '').trim(), '', `${lang}.${key}`);
    }
    assert.equal(new Set(['unitSecond', 'unitMinute', 'unitHour', 'unitDay', 'unitMonth', 'unitYear'].map((key) => strings[lang][key])).size, 6, lang);
  }
});

test('damaged saved options never stop the tool opening', async () => {
  const site = await open();
  try {
    await site.goto('password-generator');
    const { page } = site;
    const cases = [
      ['{', /^.{20}$/],
      ['', /^.{20}$/],
      ['"text"', /^.{20}$/],
      ['123', /^.{20}$/],
      ['true', /^.{20}$/],
      ['null', /^.{20}$/],
      ['[]', /^.{20}$/],
      ['[1,2,3]', /^.{20}$/],
      ['{"mode":{"a":1},"length":"<b>","words":1e308,"pinLength":-1,"separator":"__proto__","customSymbols":{"x":1},"more":"yes","lower":0}', /^.{20}$/],
      ['{"mode":"passphrase","separator":"constructor"}', /^[a-z]+(-[a-z]+)+$/],
      ['{"mode":"passphrase","separator":"toString","words":7,"capitalize":"no","number":null}', /^[a-z]+(-[a-z]+){6,}$/],
      ['{"mode":"passphrase","separator":["dot"],"words":"12"}', /^[a-z]+(-[a-z]+){4,}$/],
      ['{"mode":"pin","pinLength":1e400}', /^[0-9]{6}$/],
      ['{"mode":"pin","pinLength":99}', /^[0-9]{12}$/],
      ['{"mode":"PIN","length":0.5}', /^.{20}$/],
      ['{"mode":"random","length":128,"customSymbols":"\\ud83d\\ude00\\ud83d","symbols":true,"lower":false,"upper":false,"digits":false}', /^[!-/:-@[-`{-~]{128}$/],
      ['{"mode":"random","lang":"xx-??","locale":"not a tag","length":8}', /^.{8}$/],
      [JSON.stringify({ mode: 'random', customSymbols: '<img src=x onerror=alert(1)>'.repeat(400), length: 12 }), /^.{12}$/],
    ];
    for (const [value, shape] of cases) {
      await page.evaluate((v) => localStorage.setItem('benri:password-generator:options', v), value);
      await page.reload();
      await page.waitForFunction((sel) => document.querySelector(sel)?.textContent, `${ROOT} [data-secret="main"]`);
      assert.match(await secret(page), shape, value.slice(0, 60));
      assert.equal(await page.locator(`${ROOT} [role="alert"]`).count(), 0, value.slice(0, 60));
      // Every control is there and can be used.
      await freshButton(page).click();
      assert.match(await secret(page), shape, value.slice(0, 60));
      assert.equal(await page.locator(`${ROOT} h2`).count(), 1);
    }
    // A damaged language choice (the shell's own key) does not stop it either.
    await page.evaluate(() => localStorage.setItem('benri:lang', '"xx-??"'));
    await page.goto(`${site.url}#/password-generator`);
    await page.waitForFunction((sel) => document.querySelector(sel)?.textContent, `${ROOT} [data-secret="main"]`);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

// ------------------------------------------------------ fit, wrap, copy ----

// The text of an element line by line, as laid out on screen.
function visualRows(page, selector) {
  return page.locator(selector).evaluate((el) => {
    const rows = new Map();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      for (let i = 0; i < node.length; i += 1) {
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const top = Math.round(range.getBoundingClientRect().top);
        rows.set(top, (rows.get(top) || '') + node.data[i]);
      }
    }
    return [...rows.entries()].sort((a, b) => a[0] - b[0]).map((row) => row[1]);
  });
}

// True when every character of the element lies inside its box (nothing spills or is cut off).
function staysInside(page, selector) {
  return page.locator(selector).evaluate((el) => {
    const box = el.closest('.output');
    const style = getComputedStyle(box);
    const inner = box.getBoundingClientRect();
    const minX = inner.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft) - 0.5;
    const maxX = inner.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight) + 0.5;
    const range = document.createRange();
    range.selectNodeContents(el);
    return box.scrollWidth <= box.clientWidth && [...range.getClientRects()].every((r) => r.left >= minX && r.right <= maxX);
  });
}

for (const [width, name] of [
  [768, 'a tablet (two columns)'],
  [740, 'a phone held sideways'],
  [1024, 'a small laptop'],
  [360, 'a phone'],
  [320, 'a small phone'],
]) {
  test(`the secret fits its box on ${name}: one line when possible, never a stray character, never cut off`, async () => {
    const site = await open({ viewport: { width, height: 800 } });
    try {
      await site.goto('password-generator');
      const { page } = site;
      const main = `${ROOT} [data-secret="main"]`;
      const number = page.locator(`${ROOT} [data-option="length"]`);

      // The default password is never broken in two.
      for (let i = 0; i < 3; i += 1) {
        assert.deepEqual((await visualRows(page, main)).map((row) => row.length), [20], `${width}px`);
        assert.ok(await staysInside(page, main));
        await freshButton(page).click();
      }
      assert.ok((await page.locator(main).evaluate((el) => parseFloat(getComputedStyle(el).fontSize))) >= 16);

      // Longer ones go on even rows: no "31 + 1".
      for (const length of [21, 24, 32, 33, 48, 64, 65, 100, 128]) {
        await number.fill(String(length));
        const text = await secret(page);
        const rows = await visualRows(page, main);
        assert.equal(rows.join(''), text);
        const sizes = rows.map((row) => row.length);
        assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `${length} characters at ${width}px: rows of ${sizes}`);
        assert.ok(await staysInside(page, main), `${length} characters at ${width}px`);
        assert.ok((await page.locator(main).evaluate((el) => parseFloat(getComputedStyle(el).fontSize))) >= 16);
      }
      await noSidewaysScroll(page, `${width}px, 128 characters`);

      // The list of extra ones follows the same rule.
      await page.locator(`${ROOT} [data-option="more"]`).check();
      for (const length of [20, 128]) {
        await number.fill(String(length));
        for (let i = 0; i < 5; i += 1) {
          const sel = `${ROOT} li:nth-child(${i + 1}) [data-secret="extra"]`;
          const sizes = (await visualRows(page, sel)).map((row) => row.length);
          assert.equal(sizes.reduce((a, b) => a + b, 0), length);
          assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `extra ${i + 1}, ${length} characters at ${width}px: rows of ${sizes}`);
          assert.ok(await staysInside(page, sel));
        }
      }
      await number.fill('20');

      // Passphrases break between words and nowhere else, whatever joins them.
      await mode(page, 1);
      await page.waitForFunction((sel) => document.querySelector(sel)?.textContent, main);
      await page.locator(`${ROOT} [data-option="number"]`).check();
      for (const count of ['5', '12']) {
        await page.locator(`${ROOT} [data-option="words"]`).fill(count);
        for (const [separator, mark] of [['hyphen', '-'], ['space', ' '], ['dot', '.'], ['underscore', '_'], ['none', '']]) {
          await page.locator(`${ROOT} [data-option="separator"]`).selectOption(separator);
          for (const sel of [main, `${ROOT} li:nth-child(1) [data-secret="extra"]`, `${ROOT} li:nth-child(5) [data-secret="extra"]`]) {
            const pieces = await page.locator(`${sel} > span`).allTextContents();
            const rows = await visualRows(page, sel);
            assert.equal(rows.join(''), await page.locator(sel).textContent());
            if (rows.length > 1) {
              assert.equal(pieces.length, Number(count), 'one piece per word');
              // Each piece is one word of the list, with its digit and separator if it has them.
              pieces.forEach((piece, i) => {
                const word = (i < pieces.length - 1 && mark ? piece.slice(0, -mark.length) : piece).replace(/[0-9]$/, '');
                assert.ok(WORDS.includes(word), `${separator}: "${piece}"`);
              });
              // Each line on screen is a run of whole pieces.
              let at = 0;
              for (const row of rows) {
                let line = '';
                while (line.length < row.length) {
                  line += pieces[at];
                  at += 1;
                }
                assert.equal(line, row, `${count} words joined by ${separator} at ${width}px: a word is split across lines (${JSON.stringify(rows)})`);
              }
            }
            assert.ok(await staysInside(page, sel), `${count} words, ${separator}, ${width}px`);
          }
        }
      }
      await noSidewaysScroll(page, `${width}px, passphrase`);

      // A PIN is always on one line.
      await mode(page, 2);
      for (const digits of ['4', '12']) {
        await page.locator(`${ROOT} [data-option="pinLength"]`).fill(digits);
        assert.deepEqual((await visualRows(page, main)).map((row) => row.length), [Number(digits)]);
        assert.ok(await staysInside(page, main));
      }
      assert.deepEqual(site.errors, []);
    } finally {
      await site.close();
    }
  });
}

test('the fit follows the window when it is resized or turned', async () => {
  const site = await open({ viewport: { width: 1280, height: 800 } });
  try {
    const { page } = site;
    // A "ResizeObserver loop" error reaches the page's error handlers in every
    // engine, but only WebKit's (Safari's console) passes it on to the test as
    // a page error, so the page's own error events are collected as well.
    await page.addInitScript(() => {
      window.__errors = [];
      window.addEventListener('error', (event) => window.__errors.push(String(event.message)));
    });
    await site.goto('password-generator');
    const main = `${ROOT} [data-secret="main"]`;
    const size = () => page.locator(main).evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    const text = await secret(page);
    assert.equal(await size(), 32);
    let last = 32;
    for (const width of [768, 320, 700, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForFunction(([sel, before]) => parseFloat(getComputedStyle(document.querySelector(sel)).fontSize) !== before, [main, last]);
      last = await size();
      assert.deepEqual(await visualRows(page, main), [text], `${width}px: the same password, still on one line`);
      assert.ok(await staysInside(page, main), `${width}px`);
    }
    assert.equal(last, 32);
    assert.deepEqual(await page.evaluate(() => window.__errors), []);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('selecting the secret by hand and copying it gives exactly the secret, however it is wrapped', async () => {
  const site = await open({ viewport: { width: 320, height: 700 }, contextOptions: { permissions: ['clipboard-read', 'clipboard-write'] } });
  try {
    await site.goto('password-generator');
    const { page } = site;
    const main = `${ROOT} [data-secret="main"]`;
    const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
    const check = async (label) => {
      const text = await secret(page);
      assert.ok((await visualRows(page, main)).length > 1, `${label}: wrapped`);
      // A click selects the whole box.
      await page.locator(`${ROOT} .output`).first().click();
      assert.equal(await page.evaluate(() => getSelection().toString()), text, `${label}: selection`);
      await page.keyboard.press('Control+C');
      assert.equal(await clipboard(), text, `${label}: copied by hand`);
      assert.equal(await page.locator(main).innerText(), text, `${label}: as read out`);
      await page.evaluate(() => navigator.clipboard.writeText(''));
      await page.locator(`${ROOT} .btn--primary`).click();
      await page.waitForFunction(() => document.getElementById('toast')?.textContent);
      assert.equal(await clipboard(), text, `${label}: Copy button`);
      assert.doesNotMatch(text, /[\u200b\u00ad\n\r\t]/, 'no invisible break characters in the secret');
    };
    await page.locator(`${ROOT} [data-option="length"]`).fill('128');
    await check('128 characters');

    await page.locator(`${ROOT} [data-option="more"]`).check();
    const fourth = page.locator(`${ROOT} li:nth-child(4) [data-secret="extra"]`);
    const extra = await fourth.textContent();
    assert.equal(extra.length, 128);
    await fourth.click();
    await page.keyboard.press('Control+C');
    assert.equal(await clipboard(), extra);
    await page.getByRole('button', { name: strings.en.copyNth.replace('{n}', '4') }).click();
    assert.equal(await clipboard(), extra);
    await page.locator(`${ROOT} [data-option="more"]`).uncheck();

    await mode(page, 1);
    await page.waitForFunction((sel) => document.querySelector(sel)?.textContent, main);
    await page.locator(`${ROOT} [data-option="words"]`).fill('12');
    await page.locator(`${ROOT} [data-option="capitalize"]`).check();
    await page.locator(`${ROOT} [data-option="number"]`).check();
    for (const separator of ['space', 'none', 'underscore', 'hyphen', 'dot']) {
      await page.locator(`${ROOT} [data-option="separator"]`).selectOption(separator);
      await check(`passphrase joined by ${separator}`);
    }
    assert.equal((await secret(page)).split('.').length, 12);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('a secret selected by hand is still all selected when the window is resized or turned, and a new one never comes up selected', async () => {
  // Fitting a secret again paints it with new nodes. Found wanting: Safari
  // then shrank a selected passphrase to part of it, so that copying it by
  // hand gave only part of the secret; Chromium and Firefox let go of a
  // selected extra one; and Firefox and Safari showed a new secret selected.
  const site = await open({ viewport: { width: 320, height: 700 }, contextOptions: { permissions: ['clipboard-read', 'clipboard-write'] } });
  try {
    await site.goto('password-generator');
    const { page } = site;
    const main = `${ROOT} [data-secret="main"]`;
    const fourth = `${ROOT} li:nth-child(4) [data-secret="extra"]`;
    const selected = () => page.evaluate(() => getSelection().toString());
    await mode(page, 1);
    await page.waitForFunction((sel) => document.querySelector(sel)?.textContent, main);
    await page.locator(`${ROOT} [data-option="words"]`).fill('10');
    await page.locator(`${ROOT} [data-option="more"]`).check();
    for (const [label, box, sel, widths] of [
      ['the passphrase', `${ROOT} .output`, main, [400, 360, 700]],
      ['the fourth one', fourth, fourth, [320, 400]],
    ]) {
      const text = await page.locator(sel).textContent();
      await page.locator(box).first().click();
      assert.equal(await selected(), text, `${label}: selected`);
      for (const width of widths) {
        // Marks what is painted now and waits until it has been painted again.
        await page.locator(sel).evaluate((el) => (el.firstChild.stale = true));
        await page.setViewportSize({ width, height: 700 });
        await page.waitForFunction((s) => !document.querySelector(s).firstChild.stale, sel);
        assert.equal(await selected(), text, `${label} at ${width}px: still all of it selected`);
      }
      await page.keyboard.press('Control+C');
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), text, `${label}: copied by hand after a resize`);
    }
    await page.locator(`${ROOT} .output`).first().click();
    await freshButton(page).click();
    assert.equal(await selected(), '', 'a new passphrase comes up unselected');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

// -------------------------------------------- language switch, colour, voice ----

test('a change of language keeps the very same secrets; leaving the tool forgets them', async () => {
  const site = await open();
  try {
    await site.goto('password-generator');
    const { page } = site;
    const main = `${ROOT} [data-secret="main"]`;
    const shown = async () => [await secret(page), ...(await page.locator(`${ROOT} [data-secret="extra"]`).allTextContents())];
    const switchTo = async (lang) => {
      await page.selectOption('#lang-select', lang);
      await page.waitForFunction((name) => document.querySelector('h1')?.textContent === name, strings[lang].name);
      await page.waitForSelector(main);
    };
    await page.locator(`${ROOT} [data-option="more"]`).check();
    await page.locator(`${ROOT} [data-option="length"]`).fill('24');
    const before = await shown();
    assert.equal(before.length, 6);

    // Someone half-way through using a password must not find another in its place.
    await switchTo('ar');
    assert.deepEqual(await shown(), before);
    assert.equal(await page.locator(`${ROOT} .result__label`).innerText(), strings.ar.labelRandom);
    assert.equal(await stat(page, 'strength'), strings.ar.veryStrong);
    await switchTo('ja');
    assert.deepEqual(await shown(), before);
    // Still nowhere but on screen.
    const stored = await page.evaluate(() => JSON.stringify(Object.entries(localStorage)) + JSON.stringify(Object.entries(sessionStorage)) + location.href + document.title);
    for (const s of before) assert.ok(!stored.includes(s));
    // "New password" still works afterwards.
    await freshButton(page).click();
    const fresh = await shown();
    assert.ok(fresh.every((s) => !before.includes(s)));

    // Passphrases (with their word breaks) and PINs are carried over too.
    await mode(page, 1);
    await page.waitForFunction((sel) => document.querySelector(sel)?.textContent, main);
    await page.locator(`${ROOT} [data-option="separator"]`).selectOption('none');
    const phrases = await shown();
    const pieces = await page.locator(`${main} > span`).allTextContents();
    await switchTo('de');
    assert.deepEqual(await shown(), phrases);
    assert.deepEqual(await page.locator(`${main} > span`).allTextContents(), pieces);
    assert.equal(await stat(page, 'entropy'), '64 Bit');
    await mode(page, 2);
    const pins = await shown();
    await switchTo('en');
    assert.deepEqual(await shown(), pins);

    // Leaving for another page is different: nothing is kept for the return.
    await page.evaluate(() => {
      location.hash = '#/';
    });
    await page.waitForSelector('#tool-tray a');
    await page.evaluate(() => {
      location.hash = '#/password-generator';
    });
    await page.waitForSelector(main);
    const back = await shown();
    assert.equal(back.length, 6);
    assert.ok(back.every((s) => !pins.includes(s)), 'new PINs after coming back');

    // Leaving, changing language on the home page, then coming back: also new.
    await page.locator(`${ROOT} [data-option="pinLength"]`).fill('12');
    const twelve = await shown();
    await page.evaluate(() => {
      location.hash = '#/';
    });
    await page.waitForSelector('#tool-tray a');
    await page.selectOption('#lang-select', 'fr');
    await page.evaluate(() => {
      location.hash = '#/password-generator';
    });
    await page.waitForSelector(main);
    assert.ok((await shown()).every((s) => /^[0-9]{12}$/.test(s) && !twelve.includes(s)));
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('digits and symbols are tinted with enough contrast in both themes, and nothing is drawn behind them', async () => {
  const luminance = (rgb) => {
    const [r, g, b] = rgb
      .match(/[\d.]+/g)
      .slice(0, 3)
      .map((v) => Number(v) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  near(contrast('rgb(255, 255, 255)', 'rgb(0, 0, 0)'), 21, 1e-9);
  near(contrast('rgb(118, 118, 118)', 'rgb(255, 255, 255)'), 4.54, 0.01); // the well-known #767676 on white

  for (const colorScheme of ['light', 'dark']) {
    const site = await open({ colorScheme });
    try {
      await site.goto('password-generator');
      const { page } = site;
      // Underscores sit lowest on the line, where a marker stripe would be.
      await page.locator(`${ROOT} [data-option="customSymbols"]`).fill('_');
      await page.locator(`${ROOT} [data-option="more"]`).check();
      for (const sel of [`${ROOT} [data-secret="main"]`, `${ROOT} li:nth-child(2) [data-secret="extra"]`]) {
        const seen = await page.locator(sel).evaluate((el) => {
          const box = el.closest('.output');
          const behind = [];
          for (let node = el; node && node !== box.parentElement; node = node.parentElement) behind.push([getComputedStyle(node).backgroundImage, getComputedStyle(node).backgroundColor]);
          const colour = (kind) => getComputedStyle(el.querySelector(`[data-kind="${kind}"]`)).color;
          return { behind, digit: colour('digit'), symbol: colour('symbol'), letter: colour('letter') };
        });
        // One flat colour behind the text: the box's own.
        assert.ok(seen.behind.every(([image]) => image === 'none'), `${colorScheme}: ${JSON.stringify(seen.behind)}`);
        const flat = seen.behind.map(([, colour]) => colour).filter((colour) => !/rgba\(.*, 0\)$|transparent/.test(colour));
        assert.equal(flat.length, 1, `${colorScheme}: ${JSON.stringify(seen.behind)}`);
        for (const kind of ['digit', 'symbol', 'letter']) {
          assert.ok(contrast(seen[kind], flat[0]) >= 4.5, `${colorScheme} ${kind}: ${seen[kind]} on ${flat[0]} is ${contrast(seen[kind], flat[0]).toFixed(2)}:1`);
        }
        // Tinted, but colour is not the only cue: the face is monospace with a slashed zero asked for.
        assert.notEqual(seen.digit, seen.letter);
        assert.notEqual(seen.symbol, seen.letter);
        const face = await page.locator(sel).evaluate((el) => [getComputedStyle(el).fontFamily, getComputedStyle(el).fontVariantNumeric]);
        assert.match(face[0], /mono/i);
        assert.match(face[1], /slashed-zero/);
      }
      assert.deepEqual(site.errors, []);
    } finally {
      await site.close();
    }
  }
});

test('screen readers: quiet on opening, one line after a change, and the first passphrase is announced too', async () => {
  const site = await open();
  try {
    await site.goto('password-generator');
    const { page } = site;
    const live = `${ROOT} > div > [role="status"]`;
    await page.waitForTimeout(900);
    assert.equal(await page.locator(live).textContent(), '', 'nothing is announced just for opening the page');

    await freshButton(page).click();
    await waitForText(page, live, strings.en.updated.replace('{strength}', strings.en.veryStrong));
    // The secret itself is never read out unasked.
    assert.ok(!(await page.locator(live).textContent()).includes(await secret(page)));

    // First visit to Passphrase: the word list has to arrive first, and the
    // announcement used to be lost on the way.
    await mode(page, 1);
    await waitForText(page, live, strings.en.updated.replace('{strength}', strings.en.strong));
    await mode(page, 2);
    await waitForText(page, live, strings.en.updated.replace('{strength}', strings.en.weak));

    // A change of language is not news about the password either.
    await page.selectOption('#lang-select', 'es');
    await page.waitForFunction((name) => document.querySelector('h1')?.textContent === name, strings.es.name);
    await page.waitForTimeout(900);
    assert.equal(await page.locator(live).textContent(), '');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('Korean text breaks between words, not inside them', async () => {
  const site = await open({ lang: 'ko', viewport: { width: 360, height: 740 } });
  try {
    await site.goto('password-generator');
    const { page } = site;
    assert.equal(await page.locator(`${ROOT} .note`).first().evaluate((el) => getComputedStyle(el).wordBreak), 'keep-all');
    // Every line of the long hint ends where a word ends.
    const hint = strings.ko.crackHint;
    const rows = await visualRows(page, `${ROOT} .stats + div .note:first-child`);
    assert.ok(rows.length > 2);
    assert.equal(rows.join(''), hint);
    let at = 0;
    for (const row of rows.slice(0, -1)) {
      at += row.length;
      assert.ok(hint[at - 1] === ' ' || hint[at] === ' ', `a line ends inside a word: "${row}"`);
    }
    await noSidewaysScroll(page, 'ko');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('the mode switch: on a phone the choices fill their rows; on a desk it is only as wide as its words', async () => {
  const measure = (page) => page.evaluate((root) => {
    const tray = document.querySelector(`${root} .segmented`);
    const style = getComputedStyle(tray);
    const box = tray.getBoundingClientRect();
    const inner = box.width - parseFloat(style.paddingInlineStart) - parseFloat(style.paddingInlineEnd) - parseFloat(style.borderInlineStartWidth) - parseFloat(style.borderInlineEndWidth);
    const gap = parseFloat(style.columnGap) || 0;
    const rows = new Map();
    for (const label of tray.querySelectorAll('.segmented__label')) {
      const b = label.getBoundingClientRect();
      const key = Math.round(b.top);
      rows.set(key, [...(rows.get(key) || []), b.width]);
    }
    return { inner, gap, tray: box.width, page: document.documentElement.clientWidth, rows: [...rows.values()] };
  }, ROOT);

  for (const [lang, width] of [['en', 320], ['de', 360], ['ar', 320], ['fr', 390]]) {
    const site = await open({ lang, viewport: { width, height: 740 } });
    try {
      await site.goto('password-generator');
      const { page } = site;
      const m = await measure(page);
      assert.ok(m.rows.length > 1, `${lang} at ${width}px is expected to need two rows`);
      for (const row of m.rows) {
        const used = row.reduce((sum, w) => sum + w, 0) + m.gap * (row.length - 1);
        near(used, m.inner, 1.5);
      }
      // Still one press each, and the lone choice on the last row works.
      await mode(page, 2);
      assert.match(await secret(page), /^\d{6}$/);
      await noSidewaysScroll(page, `${lang} ${width}`);
      assert.deepEqual(site.errors, []);
    } finally {
      await site.close();
    }
  }

  const site = await open({ lang: 'en', viewport: { width: 1280, height: 800 } });
  try {
    await site.goto('password-generator');
    const m = await measure(site.page);
    assert.equal(m.rows.length, 1);
    assert.ok(m.tray < m.page / 2, `the switch is ${m.tray}px wide on a ${m.page}px page`);
  } finally {
    await site.close();
  }
});
