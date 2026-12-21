import { test } from 'node:test';
import assert from 'node:assert/strict';
import { open, LANG_CODES } from './helpers.mjs';
import { analyze, countSteps, readingTime, WORDS_PER_MINUTE, CHARS_PER_MINUTE } from '../tools/text-counter/tool.js';
import strings from '../tools/text-counter/strings.js';

const ID = 'text-counter';
const ROOT = `#tool-${ID}`;
const BOX = `${ROOT} textarea`;
const stat = (key) => `${ROOT} [data-stat="${key}"]`;
const role = (name) => `${ROOT} [data-role="${name}"]`;
const LOCALES = ['en', 'ja', 'zh-Hans', 'es', 'fr', 'de', 'pt', 'ko', 'ar-u-nu-latn', 'hi-u-nu-latn'];

// ------------------------------------------------------------ pure logic ----
// Expected values are counted by hand, or come from a second method (Node's
// own Buffer and Intl.Segmenter), never from the implementation.

const graphemes = (s) => [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(s)].length;

test('characters are counted as a reader counts them', () => {
  const ONE = {
    family: '👨‍👩‍👧‍👦',
    flag: '🇯🇵',
    'tag flag (Scotland)': '🏴󠁧󠁢󠁳󠁣󠁴󠁿',
    'skin tone': '👍🏽',
    keycap: '1️⃣',
    'ZWJ emoji': '❤️‍🔥',
    'rainbow flag': '🏳️‍🌈',
    'e + combining acute': 'e\u0301',
    'a + two marks': 'a\u0308\u0304',
    'Devanagari conjunct स्त्री': 'स्त्री',
    'Bengali conjunct': 'স্ত্রী',
    'Hangul in jamo (macOS file names)': '각'.normalize('NFD'),
    'Thai with tone mark': 'ที่',
    'CR LF': '\r\n',
    'Han beyond the BMP': '𠀋',
  };
  for (const [what, s] of Object.entries(ONE)) {
    assert.equal(analyze(s).characters, 1, what);
    assert.equal(analyze(s, 'en', { segmenter: false }).characters, 1, `${what}, without Intl.Segmenter`);
  }
  assert.equal(analyze('क्षत्रिय').characters, 3); // क्ष त्रि य
  assert.equal(analyze('🇯🇵🇺🇸🇩🇪').characters, 3);
  assert.equal(analyze('').characters, 0);
  assert.equal(analyze('Hello, world!').characters, 13);
  // UTF-8 bytes, checked against Node's own encoder.
  for (const s of [...Object.values(ONE), 'Größe', '日本語', 'abc', '', 'a\ud800b', '\udc00']) {
    assert.equal(analyze(s).bytes, Buffer.byteLength(s, 'utf8'), JSON.stringify(s));
  }
  assert.equal(analyze('👨‍👩‍👧').bytes, 18); // 4 + 3 + 4 + 3 + 4
});

test('without spaces leaves out every kind of white space and nothing else', () => {
  // a ␠ b ⇥ c NBSP d IDEOGRAPHIC-SPACE e NNBSP f CRLF g
  const a = analyze('a b\tc\u00a0d\u3000e\u202ff\r\ng');
  assert.equal(a.characters, 13);
  assert.equal(a.noSpaces, 7);
  assert.equal(analyze('   \n\t').noSpaces, 0);
  assert.equal(analyze('日本語 テキスト').noSpaces, 7);
  // A space and the accent written on it is a visible character.
  assert.equal(analyze(' \u0301').noSpaces, 1);
  // Removing the space between two regional indicators must not make a flag.
  assert.equal(analyze('🇯 🇵').noSpaces, 2);
});

test('words: spaced languages by hand, unspaced ones as Intl.Segmenter has them', () => {
  const BY_HAND = {
    'The quick brown fox jumps over the lazy dog.': 9,
    "Don't stop — it's 3.14 or 1,000 apples!": 7,
    'Größenverhältnisse: Die Straße ist 3,5 km lang.': 7,
    'Ça va ? Oui, très bien.': 5,
    '日本語のテキストです。': 4, // 日本語 / の / テキスト / です
    '안녕하세요. 저는 학생입니다!': 3,
    'مرحبا بالعالم. كيف حالك؟ أنا بخير!': 6,
    'नमस्ते दुनिया। आप कैसे हैं? क्षत्रिय और स्त्री।': 8,
    '👍 — 🇯🇵 ...': 0,
    '': 0,
    '   \n ': 0,
  };
  for (const [s, n] of Object.entries(BY_HAND)) assert.equal(analyze(s).words, n, JSON.stringify(s));
  const segmented = (s) => [...new Intl.Segmenter('zh', { granularity: 'word' }).segment(s)].filter((p) => p.isWordLike).length;
  for (const s of ['我是学生。你好吗？今天天气很好！', 'สวัสดีครับ ผมชื่อสมชาย ภาษาไทยไม่มีการเว้นวรรคระหว่างคำ', 'これはペンです。This is a pen.']) {
    assert.equal(analyze(s).words, segmented(s), s);
    assert.ok(analyze(s).words > 3, s);
  }
});

test('sentences end at . ! ? (and 。！？ । ؟) or a line break, not at titles, initials or quoted speech', () => {
  const CASES = {
    'Hello world. How are you?\nFine!': 3,
    'Mr. Smith went to Washington. He liked it.': 2,
    'Dr. Who is here. Mrs. Brown is not.': 2,
    'J. R. R. Tolkien wrote it.': 1,
    'The U.S. Army is big. It is.': 2,
    'We use e.g. apples. And pears.': 2,
    'Pi is 3.14 exactly.': 1,
    'Wait... what?! Really?!': 2,
    '“Stop!” he said. Then he left.': 2,
    '"Where?" she asked. Nobody knew.': 2,
    '« Stop ! » dit-il. Puis il part.': 2,
    '« Stop ! » Il part.': 2,
    '„Wohin?“ fragte sie. Niemand.': 2,
    'She said (really!) that it was fine.': 1,
    '今日は晴れ。明日は雨！本当？': 3,
    '我是学生。你好吗？': 2,
    'नमस्ते दुनिया। आप कैसे हैं?': 2,
    'كيف حالك؟ أنا بخير.': 2,
    'Title\nFirst line of the body': 2,
    '- one\n- two\n- three': 3,
    'Dr. No.\nMrs. Robinson': 2,
    'Mr.\nSmith': 2,
    '👍👍\n---\n': 0,
    '': 0,
    '  \n\n ': 0,
  };
  for (const [s, n] of Object.entries(CASES)) {
    assert.equal(analyze(s).sentences, n, JSON.stringify(s));
    assert.equal(analyze(s, 'en', { segmenter: false }).sentences, n, `${JSON.stringify(s)}, without Intl.Segmenter`);
  }
});

test('lines are line breaks (a last one does not count); paragraphs are lines with text', () => {
  const CASES = [
    // text, lines, paragraphs
    ['', 0, 0],
    ['a', 1, 1],
    ['a\n', 1, 1],
    ['a\nb', 2, 2],
    ['a\n\nb', 3, 2],
    ['a\n\n\n\nb\n', 5, 2],
    ['\n', 1, 0],
    ['\n\n', 2, 0],
    ['   ', 1, 0],
    ['  \n\t\n', 2, 0],
    ['a\r\nb\r\n', 2, 2],
    ['a\rb\rc', 3, 3],
    ['a\r\n\r\nb\n\nc\r\rd', 7, 4],
    ['Title\n\nFirst paragraph.\nSecond paragraph.\n\n\u3000\nEnd', 7, 4],
  ];
  for (const [s, lines, paragraphs] of CASES) {
    for (const options of [undefined, { segmenter: false }]) {
      const a = analyze(s, 'en', options);
      assert.deepEqual([a.lines, a.paragraphs], [lines, paragraphs], JSON.stringify(s));
    }
  }
});

test('counts depend on the text only, never on the language of the page', () => {
  const sample =
    'Hello world. 日本語のテキストです。我是学生。안녕하세요! สวัสดีครับ مرحبا بالعالم؟ नमस्ते दुनिया। 👨‍👩‍👧 🇯🇵\n\nMr. Smith.';
  const en = analyze(sample, 'en');
  for (const locale of LOCALES) assert.deepEqual(analyze(sample, locale), en, locale);
});

test('reading time follows the script of the text', () => {
  assert.equal(WORDS_PER_MINUTE, 240);
  assert.deepEqual(CHARS_PER_MINUTE, { ja: 500, ko: 500, zh: 350 });
  const close = (actual, expected, what) => assert.ok(Math.abs(actual - expected) < 1e-6, `${what}: ${actual} ≠ ${expected}`);
  close(analyze('word '.repeat(240)).seconds, 60, '240 English words');
  close(analyze('あ'.repeat(500)).seconds, 60, '500 kana');
  close(analyze('日本'.repeat(100) + 'の'.repeat(300)).seconds, 60, '500 Japanese characters, kanji with kana');
  close(analyze('中'.repeat(350)).seconds, 60, '350 Chinese characters');
  close(analyze('한'.repeat(500)).seconds, 60, '500 Hangul syllables');
  close(analyze('word '.repeat(120) + 'あ'.repeat(250)).seconds, 60, 'half English, half Japanese');
  // The same Japanese text takes the same time whatever the page's language.
  const ja = '日本語のテキストです。'.repeat(40);
  for (const locale of LOCALES) close(analyze(ja, locale).seconds, analyze(ja, 'en').seconds, locale);
  // Punctuation, emoji and spaces take no reading time.
  assert.equal(analyze('— 👍 🇯🇵 ... 。').seconds, 0);

  assert.deepEqual(readingTime(0), { kind: 'none' });
  assert.deepEqual(readingTime(NaN), { kind: 'none' });
  assert.deepEqual(readingTime(0.2), { kind: 'under' });
  assert.deepEqual(readingTime(59.9), { kind: 'under' });
  assert.deepEqual(readingTime(60), { kind: 'time', hours: 0, minutes: 1 });
  assert.deepEqual(readingTime(89), { kind: 'time', hours: 0, minutes: 1 });
  assert.deepEqual(readingTime(90), { kind: 'time', hours: 0, minutes: 2 });
  assert.deepEqual(readingTime(3599), { kind: 'time', hours: 1, minutes: 0 });
  assert.deepEqual(readingTime(3630), { kind: 'time', hours: 1, minutes: 1 });
  assert.deepEqual(readingTime(54373), { kind: 'time', hours: 15, minutes: 6 });
});

test('without Intl.Segmenter the counts stay close', () => {
  const samples = [
    'The quick brown fox jumps over the lazy dog. Is it? Yes!\n\nA second paragraph 👨‍👩‍👧 🇯🇵.',
    'Größenverhältnisse: Die Straße ist 3,5 km lang. Wirklich? Ja!',
    'مرحبا بالعالم. كيف حالك؟ أنا بخير!',
    'नमस्ते दुनिया। आप कैसे हैं? क्षत्रिय और स्त्री।',
    '안녕하세요. 저는 학생입니다! 반갑습니다?',
    'Hello world. 👨‍👩‍👧 🇯🇵 e\u0301 क्षत्रिय\n\nSecond paragraph here. 3 apples. 4 Pears.',
  ];
  for (const s of samples) {
    const { seconds, ...modern } = analyze(s);
    const { seconds: oldSeconds, ...old } = analyze(s, 'en', { segmenter: false });
    assert.deepEqual(old, modern, s);
    assert.ok(Math.abs(oldSeconds - seconds) < 1e-9, s);
  }
  // Japanese: a run of kanji is one word, as is each run of kana.
  assert.equal(analyze('日本語のテキストです。', 'en', { segmenter: false }).words, 4);
  // Chinese: each character, as Microsoft Word counts it; never one word a clause.
  assert.equal(analyze('我是学生。', 'en', { segmenter: false }).words, 4);
  // A superscript, a fraction or a circled number on its own is not a word here either.
  assert.equal(analyze('x² ½ ① Ⅻ 3.14', 'en', { segmenter: false }).words, 3);
  assert.equal(analyze('x² ½ ① Ⅻ 3.14').words, 3);
  // Grapheme counts match Intl.Segmenter on a mixed text.
  const mixed = '👨‍👩‍👧‍👦🇯🇵👍🏽1️⃣❤️‍🔥e\u0301क्षत्रिय স্ত্রী ที่ 各' + '각'.normalize('NFD') + '\r\n𠀋';
  assert.equal(analyze(mixed, 'en', { segmenter: false }).characters, graphemes(mixed));
});

test('a megabyte is counted correctly, and a little at a time', () => {
  const unit = 'The quick brown fox jumps over the lazy dog. 日本語のテキストです。 Ça va? 👨‍👩‍👧 नमस्ते।\n';
  const one = analyze(unit);
  const times = Math.ceil(1048576 / unit.length);
  const big = unit.repeat(times);
  const a = analyze(big);
  // Every piece ends with a line break, so the counts simply add up.
  for (const key of ['characters', 'noSpaces', 'words', 'sentences', 'lines', 'paragraphs', 'bytes']) assert.equal(a[key], one[key] * times, key);
  assert.equal(a.bytes, Buffer.byteLength(big, 'utf8'));
  // The generator pauses often enough for the page to stay responsive.
  let pauses = 0;
  const steps = countSteps(big, 'en');
  let step = steps.next();
  while (!step.done) {
    pauses += 1;
    step = steps.next();
  }
  assert.ok(pauses > 500, `only ${pauses} pauses`);
  assert.deepEqual(step.value, a);
});

test('strings: every language has its own text, and the same placeholders', () => {
  const keys = Object.keys(strings.en);
  for (const lang of LANG_CODES) {
    assert.deepEqual(Object.keys(strings[lang]).sort(), [...keys].sort(), lang);
    for (const key of keys) assert.ok(strings[lang][key].trim(), `${lang}.${key}`);
  }
  const sameAsEnglish = new Set(['bytes', 'minutesShort']); // "Bytes (UTF-8)", "{n} min" are right in several languages
  for (const lang of LANG_CODES.filter((l) => l !== 'en')) {
    for (const key of keys.filter((k) => !sameAsEnglish.has(k) && k !== 'hoursMinutes')) {
      assert.notEqual(strings[lang][key], strings.en[key], `${lang}.${key} is still English`);
    }
  }
  // French puts a (non-breaking) space before a colon.
  assert.match(strings.fr.summary, /\u00a0:/);
  assert.equal(/ :/.test(strings.fr.summary), false);
  // Chinese is Simplified.
  assert.equal(/[們這個數讀間]/.test(Object.values(strings.zh).join('')), false);
});

// --------------------------------------------------------------- browser ----

const BIDI = /[\u200e\u200f\u061c\u2066-\u2069]/g;
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const figures = (page) => page.$$eval(`${ROOT} dd`, (dds) => Object.fromEntries(dds.map((d) => [d.dataset.stat, d.textContent])));
const idle = (page) => page.waitForFunction((sel) => !document.querySelector(sel).hasAttribute('aria-busy'), role('stats'), { timeout: 30000 });
const GARBAGE = /NaN|Infinity|undefined|\bnull\b|\[object|Invalid/;

/** Puts text in the box as a paste would (one input event). */
const paste = (page, text) =>
  page.evaluate(
    ([sel, value]) => {
      const box = document.querySelector(sel);
      box.focus();
      box.value = value;
      box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }));
    },
    [BOX, text],
  );

test('counts update as you type; Copy copies, Clear clears and Undo brings it back', async () => {
  const site = await open({ contextOptions: { permissions: ['clipboard-read', 'clipboard-write'] } });
  try {
    const { page } = site;
    await site.goto(ID);
    assert.deepEqual(await figures(page), {
      characters: '0',
      noSpaces: '0',
      words: '0',
      sentences: '0',
      lines: '0',
      paragraphs: '0',
      bytes: '0',
      seconds: '0 minutes',
    });
    assert.equal(await page.locator(role('copy')).isDisabled(), true);
    assert.equal(await page.locator(role('clear')).isDisabled(), true);

    await page.locator(BOX).pressSequentially('Mr. Smith is here. Hi!\nNew line 👨‍👩‍👧');
    assert.deepEqual(await figures(page), {
      characters: '33',
      noSpaces: '26',
      words: '7',
      sentences: '3',
      lines: '2',
      paragraphs: '2',
      bytes: '50',
      seconds: 'Under a minute',
    });
    await page.locator(BOX).fill('word '.repeat(1500));
    assert.equal(await page.locator(stat('words')).textContent(), '1,500');
    assert.equal(await page.locator(stat('characters')).textContent(), '7,500');
    assert.equal(await page.locator(stat('seconds')).textContent(), '6 minutes'); // 1500 / 240 = 6.25
    await paste(page, 'word '.repeat(240 * 75));
    await idle(page);
    assert.equal(await page.locator(stat('seconds')).textContent(), '1 hour 15 minutes');

    await page.locator(BOX).fill('Copy me, 日本語 👍');
    await page.locator(role('copy')).click();
    await page.waitForFunction(() => document.getElementById('toast').textContent === 'Copied');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Copy me, 日本語 👍');

    await page.locator(role('clear')).click();
    assert.equal(await page.locator(BOX).inputValue(), '');
    assert.equal(await page.evaluate((sel) => document.activeElement === document.querySelector(sel), BOX), true);
    assert.equal(await page.locator(stat('characters')).textContent(), '0');
    assert.equal(await page.locator(role('clear')).isDisabled(), true);
    await page.keyboard.press('Control+z');
    assert.equal(await page.locator(BOX).inputValue(), 'Copy me, 日本語 👍');
    assert.equal(await page.locator(stat('characters')).textContent(), '14');
    assert.doesNotMatch(await page.locator(ROOT).innerText(), GARBAGE);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('every browser counts the same words, whatever its segmenter calls word-like', async () => {
  // Firefox's Intl.Segmenter cuts these where Chromium and Safari do, but says
  // "not word-like" for many of the pieces (old count in Firefox in brackets).
  const BY_HAND = {
    'हिंदी में लिखा': 3, // [1] a word ending in a vowel sign before a space
    'नमस्ते दुनिया। आप कैसे हैं? क्षत्रिय और स्त्री।': 8, // [3]
    'cafe\u0301 au lait': 3, // [2] an accent written as a combining mark
    '日本語のテキストです。': 4, // [3] 日本語 / の / テキスト / です
    'これはペンです': 4, // [3] これ / は / ペン / です
    '東京': 1, // [0] the last word of the text
    'Ünïcödé 日本語': 2, // [1]
    'x² ½ ① Ⅻ 3.14': 3, // x, Ⅻ, 3.14: a superscript or a fraction alone is not a word
    '👍 — 🇯🇵 ...': 0,
  };
  const site = await open();
  try {
    const { page } = site;
    await site.goto(ID);
    for (const [text, words] of Object.entries(BY_HAND)) {
      await page.locator(BOX).fill(text);
      assert.equal(await page.locator(stat('words')).textContent(), String(words), JSON.stringify(text));
    }
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('the text is private: never stored, gone on reload or on leaving, kept across a language switch', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto(ID);
    const secret = 'My secret diary entry. Ünïcödé 日本語';
    await page.locator(BOX).fill(secret);
    await page.locator(BOX).evaluate((box) => {
      box.setSelectionRange(3, 9);
      box.dispatchEvent(new Event('select'));
    });
    assert.equal(await page.locator(stat('words')).textContent(), '6');

    // A language switch mounts the tool again: same text, same selection, new words, and nothing read out.
    await page.selectOption('#lang-select', 'de');
    await page.waitForFunction((sel) => document.querySelector(sel)?.value, BOX);
    assert.equal(await page.locator(BOX).inputValue(), secret);
    assert.deepEqual(await page.locator(BOX).evaluate((box) => [box.selectionStart, box.selectionEnd]), [3, 9]);
    assert.equal(await page.locator(stat('words')).textContent(), '6');
    assert.equal(await page.locator(`${ROOT} dt`).first().textContent(), strings.de.characters);
    assert.equal(await page.locator(role('clear')).textContent(), 'Leeren');
    for (const lang of ['ar', 'ja', 'hi', 'en']) {
      await page.selectOption('#lang-select', lang);
      await page.waitForFunction(([sel, l]) => document.documentElement.lang.startsWith(l) && document.querySelector(sel)?.value, [BOX, lang]);
      assert.equal(await page.locator(BOX).inputValue(), secret, lang);
      assert.equal(await page.locator(stat('characters')).textContent(), '34', lang);
      assert.equal(await page.locator(`${ROOT} dt`).nth(7).textContent(), strings[lang].readingTime, lang);
    }
    await page.waitForTimeout(1000);
    assert.equal(await page.locator(`${ROOT} [role="status"]`).textContent(), '');
    assert.equal(await page.locator(ROOT).count(), 1);

    // Nowhere but on the screen.
    const everywhere = await page.evaluate(() => JSON.stringify({ ls: { ...localStorage }, ss: { ...sessionStorage }, url: location.href, title: document.title, cookie: document.cookie }));
    assert.equal(everywhere.includes('secret'), false, everywhere);
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((k) => !['benri:lang', 'benri:theme'].includes(k))), []);
    assert.equal(await page.locator(BOX).getAttribute('autocomplete'), 'off');
    assert.equal(await page.locator(BOX).getAttribute('spellcheck'), 'false');

    // Gone on reload…
    await page.reload();
    await page.waitForSelector(BOX);
    assert.equal(await page.locator(BOX).inputValue(), '');
    // …and on leaving the tool, however often.
    await page.locator(BOX).fill(secret);
    for (let i = 0; i < 4; i += 1) {
      await page.evaluate(() => {
        location.hash = '#/';
      });
      await page.waitForSelector('#tool-tray a');
      await page.evaluate((id) => {
        location.hash = `#/${id}`;
      }, ID);
      await page.waitForSelector(BOX);
    }
    assert.equal(await page.locator(BOX).inputValue(), '');
    assert.equal(await page.locator(ROOT).count(), 1);
    assert.equal(await page.locator('textarea').count(), 1);
    assert.equal(await page.locator(`${ROOT} [role="status"]`).count(), 1);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('screen readers hear one summary once typing pauses, in their language, and nothing unasked', async () => {
  const site = await open({ lang: 'fr' });
  try {
    const { page } = site;
    const status = `${ROOT} [role="status"]`;
    await site.goto(ID);
    // One polite live region; the figures themselves are not live.
    assert.equal(await page.locator(`${ROOT} [role="status"], ${ROOT} [aria-live]:not([aria-live="off"])`).count(), 1);
    await page.waitForTimeout(1000);
    assert.equal(await page.locator(status).textContent(), '');

    await page.locator(BOX).pressSequentially('Bonjour tout le monde', { delay: 20 });
    // Not while typing…
    assert.equal(await page.locator(status).textContent(), '');
    // …but once it pauses, with French punctuation and French numbers.
    await page.waitForFunction((sel) => document.querySelector(sel).textContent !== '', status);
    assert.equal(await page.locator(status).textContent(), 'Caractères\u00a0: 21. Mots\u00a0: 4.');

    // A long text is read out only when it has been counted, with its final counts.
    await paste(page, 'mot '.repeat(300000));
    await page.waitForFunction((sel) => /300/.test(document.querySelector(sel).textContent), status, { timeout: 30000 });
    assert.equal((await page.locator(status).textContent()).replace(/\u202f/g, ' '), 'Caractères\u00a0: 1 200 000. Mots\u00a0: 300 000.');
    assert.equal(await page.locator(role('stats')).getAttribute('aria-busy'), null);

    await page.locator(role('clear')).click();
    await page.waitForFunction((sel) => /Mots\u00a0: 0\./.test(document.querySelector(sel).textContent), status);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('a 1 MB paste never freezes the page and gives the same counts as counting at once', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto(ID);
    const unit = 'The quick brown fox jumps over the lazy dog. 日本語のテキストです。 Ça va? 👨‍👩‍👧 नमस्ते।\n';
    const big = unit.repeat(Math.ceil(1048576 / unit.length));
    await paste(page, big);
    // A long text gets a fixed direction: dir="auto" costs Chromium seconds on a megabyte.
    assert.equal(await page.locator(BOX).getAttribute('dir'), 'ltr');
    await page.waitForTimeout(100);
    // Measure the longest gap between timer ticks while typing into the counted megabyte.
    await page.evaluate(() => {
      window.__gaps = [];
      let last = performance.now();
      window.__ping = setInterval(() => {
        const now = performance.now();
        window.__gaps.push(now - last);
        last = now;
      }, 20);
    });
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' Extra words here', { delay: 40 });
    await idle(page);
    const longest = await page.evaluate(() => {
      clearInterval(window.__ping);
      return Math.max(...window.__gaps);
    });
    assert.ok(longest < 400, `the page froze for ${Math.round(longest)} ms`);
    assert.equal(await page.locator(role('counting')).isHidden(), true);

    const expected = analyze(`${big} Extra words here`, 'en');
    // Counted at once by this browser too, so a slice-by-slice count that drifts
    // from the browser's own one-go count is caught in every engine.
    const atOnce = await page.evaluate(async (text) => (await import('./tools/text-counter/tool.js')).analyze(text, 'en'), `${big} Extra words here`);
    const shown = await figures(page);
    for (const key of ['characters', 'noSpaces', 'words', 'sentences', 'lines', 'paragraphs', 'bytes']) {
      assert.equal(shown[key], new Intl.NumberFormat('en').format(expected[key]), key);
      assert.equal(shown[key], new Intl.NumberFormat('en').format(atOnce[key]), `${key}, counted at once in the page`);
    }
    // Formatted independently with Intl: whole hours and minutes.
    const total = Math.round(expected.seconds / 60);
    const long = (n, u) => new Intl.NumberFormat('en', { style: 'unit', unit: u, unitDisplay: 'long' }).format(n);
    assert.equal(shown.seconds, `${long(Math.floor(total / 60), 'hour')} ${long(total % 60, 'minute')}`);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('leaving in the middle of a long count stops it cleanly', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto(ID);
    await paste(page, 'word '.repeat(200000));
    await page.evaluate(() => {
      location.hash = '#/';
    });
    await page.waitForSelector('#tool-tray a');
    await page.waitForTimeout(1500);
    await page.evaluate((id) => {
      location.hash = `#/${id}`;
    }, ID);
    await page.waitForSelector(BOX);
    assert.equal(await page.locator(BOX).inputValue(), '');
    assert.equal(await page.locator(stat('words')).textContent(), '0');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('all ten languages mount clean and fit a 320 px phone, even with text enlarged', async () => {
  const site = await open({ viewport: { width: 320, height: 700 } });
  try {
    const { page } = site;
    for (const lang of LANG_CODES) {
      await site.goto(ID, { lang });
      await page.locator(BOX).fill('Hello world. 日本語のテキストです。👨‍👩‍👧\n\nمرحبا بالعالم. नमस्ते दुनिया।');
      const shown = await page.locator(ROOT).innerText();
      assert.doesNotMatch(shown, GARBAGE, lang);
      for (const key of ['characters', 'charactersNoSpaces', 'words', 'readingTime', 'definitions']) assert.ok(shown.replace(BIDI, '').includes(strings[lang][key]), `${lang}.${key}`);
      assert.equal(await sideways(page), 0, lang);
      assert.equal(await page.locator(`${ROOT} h1`).count(), 0, 'headings in a tool start at h2');
    }
    // Text at 200 %: one figure a row, still no sideways scroll.
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    await page.waitForFunction((sel) => getComputedStyle(document.querySelector(sel)).gridTemplateColumns.split(' ').length === 1, role('stats'));
    assert.equal(await sideways(page), 0);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('figures never break in the middle of a number on phones, and the grid has no lonely last cell', async () => {
  const unit = 'Größenverhältnisse 日本語 안녕하세요 मनमोहन क्षत्रिय مرحبا 👨‍👩‍👧\n';
  const big = unit.repeat(Math.ceil(1100000 / unit.length));
  for (const [lang, width] of [['de', 320], ['hi', 320], ['ar', 360], ['ko', 360], ['ja', 390], ['en', 1280], ['ko', 768]]) {
    const site = await open({ lang, viewport: { width, height: 800 } });
    try {
      const { page } = site;
      await site.goto(ID);
      await paste(page, big);
      await idle(page);
      await page.waitForTimeout(100);
      const problems = await page.evaluate((root) => {
        const out = [];
        for (const dd of document.querySelectorAll(`${root} dd`)) {
          if (dd.dataset.stat !== 'seconds' && dd.firstElementChild.getClientRects().length !== 1) out.push(`${dd.dataset.stat} "${dd.textContent}" is broken`);
          if (dd.scrollWidth > dd.clientWidth + 1) out.push(`${dd.dataset.stat} spills over`);
        }
        return out;
      }, ROOT);
      assert.deepEqual(problems, [], `${lang} ${width}`);
      const columns = await page.locator(role('stats')).evaluate((dl) => getComputedStyle(dl).gridTemplateColumns.split(' ').length);
      assert.equal(columns, width >= 700 ? 4 : 2, `${lang} ${width}`);
      assert.equal(await sideways(page), 0);
      assert.deepEqual(site.errors, []);
    } finally {
      await site.close();
    }
  }
});

test('keyboard and assistive technology: named controls, sensible order, big targets, right direction', async () => {
  for (const [lang, width] of [['en', 360], ['ar', 360]]) {
    const site = await open({ lang, viewport: { width, height: 740 } });
    try {
      const { page } = site;
      await site.goto(ID);
      const s = strings[lang];
      const box = page.getByRole('textbox', { name: s.inputLabel });
      assert.equal(await box.count(), 1);
      assert.equal(await box.evaluate((el) => document.getElementById(el.getAttribute('aria-describedby')).textContent), s.privacyHint);
      // An empty box reads in the page's direction; text sets its own.
      assert.equal(await box.evaluate((el) => getComputedStyle(el).direction), lang === 'ar' ? 'rtl' : 'ltr');
      await box.fill(lang === 'ar' ? 'مرحبا بالعالم' : 'Hello world');
      assert.equal(await box.evaluate((el) => getComputedStyle(el).direction), lang === 'ar' ? 'rtl' : 'ltr');
      await box.fill(lang === 'ar' ? 'Hello مرحبا' : 'مرحبا Hello');
      assert.equal(await box.evaluate((el) => getComputedStyle(el).direction), lang === 'ar' ? 'ltr' : 'rtl');

      // Keyboard only: from the box, Tab reaches Copy then Clear; Clear works with Space.
      await box.focus();
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.dataset.role), 'copy');
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.dataset.role), 'clear');
      const ring = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
      assert.notEqual(ring, 'none');
      await page.keyboard.press('Space');
      assert.equal(await box.inputValue(), '');
      await page.keyboard.press('Shift+Tab');
      assert.equal(await page.evaluate(() => document.activeElement.closest('header') !== null || document.activeElement.classList.contains('back-link')), true);

      await box.fill('abc');
      const problems = await page.evaluate((root) => {
        const out = [];
        for (const el of document.querySelectorAll(`${root} button, ${root} textarea`)) {
          const r = el.getBoundingClientRect();
          if (r.width < 44 || r.height < 44) out.push(`small: ${el.tagName} ${Math.round(r.width)}×${Math.round(r.height)}`);
        }
        return out;
      }, ROOT);
      assert.deepEqual(problems, []);
      assert.equal(await page.getByRole('button', { name: lang === 'ar' ? 'نسخ' : 'Copy' }).count(), 1);
      assert.equal(await page.getByRole('button', { name: lang === 'ar' ? 'مسح' : 'Clear' }).count(), 1);
      // Each figure is a term and its value.
      assert.equal(await page.locator(`${ROOT} dl dt`).count(), 8);
      assert.equal(await page.locator(`${ROOT} dl dd`).count(), 8);
      assert.deepEqual(site.errors, []);
    } finally {
      await site.close();
    }
  }
});

/** Takes away what browsers from 2020-21 do not have (as tests/resilience.test.mjs does). */
function imitateOldBrowser() {
  delete Intl.Segmenter;
  delete Intl.ListFormat;
  const NumberFormat = Intl.NumberFormat;
  Intl.NumberFormat = function (locales, options) {
    if (options && (options.style === 'unit' || options.unit)) throw new RangeError('style: unit is not supported');
    return new NumberFormat(locales, options);
  };
  Intl.NumberFormat.prototype = NumberFormat.prototype;
  Intl.NumberFormat.supportedLocalesOf = NumberFormat.supportedLocalesOf;
}

test('a 2020-21 browser counts the same and words the reading time in the page language', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.context.addInitScript(imitateOldBrowser);
    const sample = 'Hello world. 👨‍👩‍👧 🇯🇵 e\u0301 क्षत्रिय\n\nSecond paragraph here.';
    const expected = analyze(sample, 'en');
    const WANT = {
      en: ['1 min', '1 hr 15 min'],
      ja: ['1 分', '1 時間 15 分'],
      de: ['1 Min.', '1 Std. 15 Min.'],
      fr: ['1\u00a0min', '1\u00a0h et 15\u00a0min'],
      ar: ['1 د', '1 س و15 د'],
      hi: ['1 मिनट', '1 घं॰ 15 मिनट'],
      zh: ['1分钟', '1小时15分钟'],
    };
    for (const [lang, [minute, long]] of Object.entries(WANT)) {
      await site.goto(ID, { lang });
      assert.equal(await page.evaluate(() => typeof Intl.Segmenter), 'undefined');
      await page.locator(BOX).fill(sample);
      const shown = await figures(page);
      for (const key of ['characters', 'noSpaces', 'words', 'sentences', 'lines', 'paragraphs', 'bytes']) assert.equal(shown[key], String(expected[key]), `${lang} ${key}`);
      assert.equal(shown.seconds, strings[lang].underMinute);
      await page.locator(BOX).fill('word '.repeat(240));
      assert.equal(await page.locator(stat('seconds')).textContent(), minute, lang);
      await paste(page, 'word '.repeat(240 * 75));
      await idle(page);
      assert.equal(await page.locator(stat('seconds')).textContent(), long, lang);
    }
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});
