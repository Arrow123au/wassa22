// Text counter: characters, words, sentences, lines, paragraphs, UTF-8 bytes
// and an estimated reading time, counted the way a reader counts them.
//
// What each figure means (the note under the figures says the same):
// - Characters: what a reader sees as one character, an extended grapheme
//   cluster (Unicode UAX #29). An emoji, a flag, a family emoji, a letter with
//   accents or a Devanagari conjunct is one.
// - Characters without spaces: the same, leaving out white space (spaces of
//   every width, tabs and line breaks).
// - Words: Intl.Segmenter's words, which has dictionaries for Chinese,
//   Japanese, Thai and other scripts written without spaces. A word has a
//   letter or digit in it, so a dash or an emoji on its own is not one.
// - Sentences: a sentence ends at . ! ? (or 。！？ ؟ । and the like) or at a
//   line break, and has a letter or digit in it. A title such as "Mr." or an
//   initial such as "J." does not end one.
// - Lines: every line break starts a new line, blank lines included; a break
//   at the very end does not. Where the box wraps a long line is not a line.
// - Paragraphs: lines with text in them, as in a word processor, where Enter
//   starts a new paragraph. Blank lines are not paragraphs.
// - Bytes: the length of the text in UTF-8.
// - Reading time: words at WORDS_PER_MINUTE, and Chinese, Japanese and Korean
//   characters at their own rates, whatever the language of the page.
//
// The counts depend only on the text, never on the interface language.
//
// The text is private. It is never written to storage, the address or the
// title. It lives in the box and, so that a change of language does not wipe
// it, in this module's memory until the person leaves the tool.

import { h, field, copyButton } from '../../assets/js/ui.js';

/**
 * Silent reading rates. Adults read English non-fiction at about 238 words a
 * minute and fiction at about 260 (Brysbaert 2019, a meta-analysis of 190
 * studies). Japanese is commonly put at 400–600 characters a minute, Korean
 * Hangul at about 500 syllables, and Chinese, whose characters carry more
 * each, at 300–400.
 */
export const WORDS_PER_MINUTE = 240;
export const CHARS_PER_MINUTE = { ja: 500, ko: 500, zh: 350 };

// Unicode White_Space, plus the zero width space and the byte order mark,
// which nobody counts as a character of their text.
const SPACE = new Set([9, 10, 11, 12, 13, 32, 0x85, 0xa0, 0x1680, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0x200b, 0xfeff]);
for (let c = 0x2000; c <= 0x200a; c += 1) SPACE.add(c);

const HAN = 1;
const KANA = 2;
const HANGUL = 3;

/** The East Asian script a code point is read in at a characters-per-minute rate (0 for any other). */
function scriptOf(cp) {
  if (cp < 0x1100) return 0;
  if (cp >= 0x4e00 && cp <= 0x9fff) return HAN;
  if (cp >= 0xac00 && cp <= 0xd7a3) return HANGUL;
  if (cp >= 0x3040 && cp <= 0x30ff) return cp === 0x30fb ? 0 : KANA; // not the middle dot
  if (cp >= 0x3400 && cp <= 0x4dbf) return HAN;
  if (cp <= 0x11ff || (cp >= 0x3130 && cp <= 0x318f) || (cp >= 0xa960 && cp <= 0xa97f) || (cp >= 0xd7b0 && cp <= 0xd7ff)) return HANGUL;
  if ((cp >= 0x31f0 && cp <= 0x31ff) || (cp >= 0xff66 && cp <= 0xff9f)) return KANA;
  if ((cp >= 0xf900 && cp <= 0xfaff) || cp === 0x3005 || cp === 0x3007 || (cp >= 0x20000 && cp <= 0x3ffff)) return HAN;
  return 0;
}

const HAS_WORD = /[\p{L}\p{N}]/u;
// A piece the segmenter (or the fallback) cut out is a word when it has a
// letter, a digit or a Roman numeral in it (² ½ ① on their own are not
// words). In Chromium and Safari that is what isWordLike says, bar a handful
// of rare characters, but Firefox's isWordLike says no for many real words, so
// it is not asked: a word ending in a vowel sign or an accent before a space
// (हिंदी में, café), the last word of Chinese or Japanese text (東京。),
// particles (は, の), Thai (ไทย).
const WORD_PIECE = /[\p{L}\p{Nd}\p{Nl}]/u;
// A piece that ends like this does not end its sentence: a title, or an
// initial ("J. R. R. Tolkien", "the U.S. Army"). Only spaces may follow; a
// line break always ends a sentence.
const ENDS_WITH_TITLE = /(?:^|[^\p{L}\p{N}])(?:\p{Lu}|Mr|Mrs|Ms|Mx|Dr|Prof|Sr|Sra|Srta|Jr|St|Mt|Mme|Mlle|Hr|Dra)\.[\t \u00a0\u202f]*$/u;
// Quoted or bracketed speech that ends in ! or ? and goes on in lower case is
// one sentence: “Stop!” he said. « Stop ! » dit-il. „Wohin?“ fragte sie.
const CLOSER = '[)\\]}"\'”’“‘»«」』）】〉》]'; // German closes quotes with “ ‘, Swiss and Danish with «
const ENDS_WITH_QUOTED_STOP = new RegExp(`[!?！？‼⁇⁈⁉]${CLOSER}+[\\t \\u00a0\\u202f]*$`);
const GOES_ON_LOWER = /^[\t \u00a0\u202f]*\p{Ll}/u;
const CLOSER_THEN_LOWER = new RegExp(`^${CLOSER}[\\t \\u00a0\\u202f]*\\p{Ll}`, 'u');
const ENDS_WITH_BREAK = /[\n\r\u0085\u2028\u2029]\s*$/;

// ------------------------------------------------------------ segmenting ----

const segmenters = new Map();
function segmenter(locale, granularity) {
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') return null;
  const key = `${locale}|${granularity}`;
  if (!segmenters.has(key)) {
    let made = null;
    try {
      made = new Intl.Segmenter(locale, { granularity });
    } catch {
      try {
        made = new Intl.Segmenter(undefined, { granularity });
      } catch {
        made = null;
      }
    }
    segmenters.set(key, made);
  }
  return segmenters.get(key);
}

// Without Intl.Segmenter (Firefox before 125, Safari before 14.1, Chrome
// before 87) these come close. Built on first use and inside try/catch, so an
// engine that cannot read them falls back further instead of failing to load.
let fallbackPatterns;
function patterns() {
  if (fallbackPatterns === undefined) {
    try {
      // A character: CR LF, a pair of regional indicators (a flag), or one code
      // point with the marks, joiners, variation selectors, skin tones and tags
      // that go with it, the emoji joined to it by a zero width joiner, and the
      // consonants joined to it by a virama (Devanagari, Bengali, Gujarati,
      // Oriya, Telugu and Malayalam conjuncts).
      const extend = '[\\p{M}\\u200c\\u200d\\u0e33\\u0eb3\\ufe00-\\ufe0f\\u{1f3fb}-\\u{1f3ff}\\u{e0020}-\\u{e007f}\\u{e0100}-\\u{e01ef}]';
      const virama = '[\\u094d\\u09cd\\u0acd\\u0b4d\\u0c4d\\u0d4d]';
      const pictograph = '[\\u00a9\\u00ae\\u203c\\u2049\\u2122\\u2139\\u2190-\\u21ff\\u2300-\\u23ff\\u2600-\\u27bf\\u2b00-\\u2bff\\u3030\\u303d\\u3297\\u3299\\u{1f000}-\\u{1faff}]';
      // A Hangul syllable spelled out in jamo, as macOS writes Korean file names.
      const [L, V, T] = ['[\\u1100-\\u115f\\ua960-\\ua97c]', '[\\u1160-\\u11a7\\ud7b0-\\ud7c6]', '[\\u11a8-\\u11ff\\ud7cb-\\ud7fb]'];
      const hangul = `${L}*(?:${V}+|[\\uac00-\\ud7a3]${V}*)${T}*|${L}+|${T}+`;
      fallbackPatterns = {
        character: new RegExp(`\\r\\n|[\\u{1f1e6}-\\u{1f1ff}]{2}|(?:${hangul}|[^])(?:${virama}\\u200d?\\p{L}|\\u200d${pictograph}|${extend})*`, 'gu'),
        // A word: a run of Han characters, of hiragana or of katakana, or a run
        // of anything else that is not white space (a word when it has a
        // letter or digit in it).
        word: new RegExp('\\p{Script=Han}+|\\p{Script=Hiragana}+|[\\p{Script=Katakana}\\u30fc\\uff70]+|[^\\s\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\u30fc\\uff70]+', 'gu'),
      };
    } catch {
      fallbackPatterns = null;
    }
  }
  return fallbackPatterns;
}

const STOPS = '.!?。！？｡؟۔।॥‼⁇⁈⁉';
const WIDE_STOPS = '。！？｡؟۔।॥'; // these end a sentence even with no space after them
const CONTINUES = ',-:\u055d\u060c\u060d\u07f8\u1802\u1808\u2013\u2014\u3001\ufe10\ufe11\ufe13\ufe31\ufe32\ufe50\ufe51\ufe55\ufe58\ufe63\uff0c\uff0d\uff1a\uff64';
const CLOSERS = '"\'”’“‘»«)]}」』）】〉》';
const isLower = (ch) => ch.toLowerCase() === ch && ch.toUpperCase() !== ch;
const LETTER_AT = /\p{L}/u;
/** The first letter at or after `from`, unless a line break or a stop comes first. */
function nextLetter(text, from) {
  for (let i = from; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\n' || ch === '\r' || STOPS.includes(ch)) return '';
    if (LETTER_AT.test(ch)) return ch;
  }
  return '';
}

/** Sentences without Intl.Segmenter, by the same rules: a stop followed by a space, a wide stop, or a line break. */
function* fallbackSentences(text) {
  const n = text.length;
  let start = 0;
  let i = 0;
  while (i < n) {
    const c = text[i];
    if (c === '\n' || c === '\r') {
      i += c === '\r' && text[i + 1] === '\n' ? 2 : 1;
      yield text.slice(start, i);
      start = i;
    } else if (STOPS.includes(c)) {
      let j = i + 1;
      while (j < n && (STOPS.includes(text[j]) || CLOSERS.includes(text[j]))) j += 1;
      let k = j;
      while (k < n && text[k] !== '\n' && text[k] !== '\r' && SPACE.has(text.charCodeAt(k))) k += 1;
      let ends;
      if (k === n || text[k] === '\n' || text[k] === '\r') ends = true;
      else if (k === j) ends = WIDE_STOPS.includes(c);
      // A comma, colon or dash after the stop carries the sentence on ("Why? — Because").
      else if (CONTINUES.includes(text[k]) || STOPS.includes(text[k])) ends = false;
      // After a full stop, a word in lower case carries the sentence on ("e.g.
      // this"), even with numbers, emoji or punctuation before it, as in UAX #29.
      else ends = !(c === '.' && isLower(nextLetter(text, k)));
      if (ends) {
        yield text.slice(start, k);
        start = k;
        i = k;
      } else {
        i = j;
      }
    } else {
      i += 1;
    }
  }
  if (start < n) yield text.slice(start);
}

// ---------------------------------------------------------------- counting ----

const STEP = 2048; // pieces between pauses

/**
 * Counts `text` a step at a time: a generator that yields now and then so a
 * long text can be counted in slices without freezing the page, and returns
 * the counts. `analyze` runs it to the end in one go.
 */
export function* countSteps(text, locale = 'en', { segmenter: useSegmenter = true } = {}) {
  const str = String(text ?? '');
  const out = { characters: 0, noSpaces: 0, words: 0, sentences: 0, lines: 0, paragraphs: 0, bytes: 0, seconds: 0 };
  const script = [0, 0, 0, 0];
  let otherWords = 0; // words read at words-per-minute
  let n = 0;

  // Characters, and which of them are spaces or East Asian.
  const graphemes = useSegmenter ? segmenter(locale, 'grapheme') : null;
  const fallback = graphemes ? null : patterns();
  const tally = (piece) => {
    out.characters += 1;
    if (piece.length === 1 ? SPACE.has(piece.charCodeAt(0)) : piece === '\r\n') return;
    out.noSpaces += 1;
    script[scriptOf(piece.codePointAt(0))] += 1;
  };
  if (graphemes) {
    for (const { segment } of graphemes.segment(str)) {
      tally(segment);
      if (++n === STEP) {
        n = 0;
        yield;
      }
    }
  } else if (fallback) {
    const re = fallback.character;
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(str))) {
      tally(m[0]);
      if (++n === STEP) {
        n = 0;
        yield;
      }
    }
  } else {
    for (const ch of str) tally(ch);
  }

  // Words.
  const wordSeg = useSegmenter ? segmenter(locale, 'word') : null;
  if (wordSeg) {
    for (const part of wordSeg.segment(str)) {
      if (WORD_PIECE.test(part.segment)) {
        out.words += 1;
        if (!scriptOf(part.segment.codePointAt(0))) otherWords += 1;
      }
      if (++n === STEP) {
        n = 0;
        yield;
      }
    }
  } else if (fallback) {
    const re = fallback.word;
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(str))) {
      const kind = scriptOf(m[0].codePointAt(0));
      // In Japanese a run of kanji is mostly one word (日本語, 今日); Chinese
      // has no kana to mark where words end, so each character counts as one,
      // as Microsoft Word counts Chinese.
      if (kind === HAN) out.words += script[KANA] ? 1 : Array.from(m[0]).length;
      else if (kind === KANA || WORD_PIECE.test(m[0])) {
        out.words += 1;
        if (!kind) otherWords += 1;
      }
      if (++n === STEP) {
        n = 0;
        yield;
      }
    }
  } else {
    for (const token of str.split(/\s+/)) {
      if (WORD_PIECE.test(token)) {
        out.words += 1;
        if (!scriptOf(token.codePointAt(0))) otherWords += 1;
      }
    }
  }

  // Sentences. A piece ending in a title or an initial runs on into the next,
  // and so does quoted speech followed by a word in lower case; a line break
  // always ends a sentence.
  const sentenceSeg = useSegmenter ? segmenter(locale, 'sentence') : null;
  let runsOn = false;
  let quoted = false;
  let afterBreak = true;
  for (const piece of sentenceSeg ? sentenceSeg.segment(str) : fallbackSentences(str)) {
    const segment = typeof piece === 'string' ? piece : piece.segment;
    if (HAS_WORD.test(segment)) {
      const goesOn = !afterBreak && (runsOn || (quoted && GOES_ON_LOWER.test(segment)) || CLOSER_THEN_LOWER.test(segment));
      if (!goesOn) out.sentences += 1;
      runsOn = ENDS_WITH_TITLE.test(segment);
      quoted = ENDS_WITH_QUOTED_STOP.test(segment);
    }
    afterBreak = ENDS_WITH_BREAK.test(segment);
    if (++n === STEP) {
      n = 0;
      yield;
    }
  }

  // Lines, paragraphs and UTF-8 bytes in one pass over the code units.
  let breaks = 0;
  let lineHasText = false;
  const len = str.length;
  for (let i = 0; i < len; i += 1) {
    const c = str.charCodeAt(i);
    if (c < 0x80) out.bytes += 1;
    else if (c < 0x800) out.bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < len && str.charCodeAt(i + 1) >= 0xdc00 && str.charCodeAt(i + 1) <= 0xdfff) {
      out.bytes += 4;
      i += 1;
      lineHasText = true;
      continue;
    } else out.bytes += 3; // a lone surrogate is written as U+FFFD, three bytes
    if (c === 10 || c === 13) {
      if (c === 13 && str.charCodeAt(i + 1) === 10) {
        out.bytes += 1;
        i += 1;
      }
      breaks += 1;
      if (lineHasText) out.paragraphs += 1;
      lineHasText = false;
    } else if (!lineHasText && !SPACE.has(c)) {
      lineHasText = true;
    }
    if ((i & 0xffff) === 0xffff) yield;
  }
  if (lineHasText) out.paragraphs += 1;
  const last = str.charCodeAt(len - 1);
  out.lines = len === 0 ? 0 : breaks + (last === 10 || last === 13 ? 0 : 1);

  // Reading time, by the script of the text. Han characters are read at the
  // Japanese rate when there is kana with them, else at the Chinese rate.
  const hanRate = script[KANA] ? CHARS_PER_MINUTE.ja : CHARS_PER_MINUTE.zh;
  out.seconds =
    (otherWords / WORDS_PER_MINUTE + script[HAN] / hanRate + script[KANA] / CHARS_PER_MINUTE.ja + script[HANGUL] / CHARS_PER_MINUTE.ko) * 60;
  return out;
}

/**
 * Every count for `text`, at once. The locale only picks the segmenter's
 * rules, which give the same counts for every language of the page.
 * `{ segmenter: false }` counts as a browser without Intl.Segmenter does.
 */
export function analyze(text, locale = 'en', options) {
  const steps = countSteps(text, locale, options);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/** How to say a reading time: nothing to read, under a minute, or whole hours and minutes. */
export function readingTime(seconds) {
  if (!(seconds > 0)) return { kind: 'none' };
  if (seconds < 60) return { kind: 'under' };
  const total = Math.round(seconds / 60);
  return { kind: 'time', hours: Math.floor(total / 60), minutes: total % 60 };
}

// ------------------------------------------------------------------- page ----

// Chromium needs a second or more to lay out a megabyte in a box with
// dir="auto", against a fraction of that without. Text longer than this gets
// the direction that dir="auto" would have given it, fixed.
const AUTO_DIR_LIMIT = 20000;
const LETTER = /\p{L}/u;
const RTL_LETTER = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;

// Text up to this length is counted on every key; longer text a moment after
// typing stops, in slices, so the page never freezes.
const SYNC_LIMIT = 10000;
const SLICE_MS = 12;
const START_DELAY = 120; // after the last key, before a long count starts
const NOTE_DELAY = 400; // "Counting…" appears only when a count takes this long
const FIGURE_SIZES = ['', '1.25rem', '1.0625rem', '0.9375rem', '0.8125rem'];

const ROWS = [
  ['characters', 'characters'],
  ['noSpaces', 'charactersNoSpaces'],
  ['words', 'words'],
  ['sentences', 'sentences'],
  ['lines', 'lines'],
  ['paragraphs', 'paragraphs'],
  ['bytes', 'bytes'],
  ['seconds', 'readingTime'],
];

// What the person typed, kept here (never in storage) so that it survives a
// change of language, which mounts the tool again. Dropped on leaving the tool.
let memory = null;

const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

export default {
  mount(root, ctx) {
    const { t, tc, fmt } = ctx;
    if (!memory) memory = { text: '', start: 0, end: 0, scroll: 0 };

    let alive = true;
    let job = 0;
    let startTimer = 0;
    let sliceTimer = 0;
    let announceTimer = 0;
    let noteTimer = 0;
    let busy = false;
    let wantAnnounce = false;
    let shown = analyze('', ctx.locale);

    const textarea = h('textarea', {
      class: 'textarea',
      rows: '10',
      placeholder: t('placeholder'),
      // Kept out of spell-check services, autofill and the browser's saved
      // form state: the text stays in this tab only.
      spellcheck: 'false',
      autocomplete: 'off',
      autocorrect: 'off',
      dir: ctx.dir,
    });

    const values = {};
    const stats = h(
      'dl',
      { class: 'stats', dataset: { role: 'stats' } },
      ROWS.map(([key, label]) => {
        values[key] = h('span', { dir: key === 'seconds' ? null : 'ltr' });
        return h('div', { class: 'stat' }, h('dt', null, t(label)), h('dd', { dataset: { stat: key }, style: { overflowWrap: 'normal' } }, values[key]));
      }),
    );
    const counting = h('p', { class: 'note', dataset: { role: 'counting' }, hidden: true }, t('counting'));

    // Screen readers hear one short summary once typing pauses and the counts
    // are in, not every figure on every key, and nothing when the page opens.
    const summary = h('p', { class: 'visually-hidden', role: 'status' });

    const copyBtn = copyButton(() => textarea.value);
    copyBtn.dataset.role = 'copy';
    const clearBtn = h('button', { type: 'button', class: 'btn', dataset: { role: 'clear' }, onclick: clearText }, tc('clear'));

    const note = h(
      'div',
      { class: 'stack stack--tight' },
      h('p', { class: 'note' }, t('definitions')),
      h(
        'p',
        { class: 'note' },
        t('readingRates', {
          wpm: fmt.number(WORDS_PER_MINUTE),
          ja: fmt.number(CHARS_PER_MINUTE.ja),
          zh: fmt.number(CHARS_PER_MINUTE.zh),
        }),
      ),
    );

    // ---------------------------------------------------------- figures ----

    function unit(value, name) {
      try {
        // Intl directly, not ctx.fmt: a browser without unit formatting gets
        // the tool's own short wording rather than the English unit name.
        return new Intl.NumberFormat(ctx.locale, { style: 'unit', unit: name, unitDisplay: 'long' }).format(value);
      } catch {
        return t(name === 'hour' ? 'hoursShort' : 'minutesShort', { n: fmt.number(value) });
      }
    }

    function readingText(seconds) {
      const time = readingTime(seconds);
      if (time.kind === 'none') return unit(0, 'minute');
      if (time.kind === 'under') return t('underMinute');
      if (!time.hours) return unit(time.minutes, 'minute');
      if (!time.minutes) return unit(time.hours, 'hour');
      return t('hoursMinutes', { hours: unit(time.hours, 'hour'), minutes: unit(time.minutes, 'minute') });
    }

    function show(counts) {
      shown = counts;
      for (const [key] of ROWS) values[key].textContent = key === 'seconds' ? readingText(counts.seconds) : fmt.number(counts[key]);
      fitFigures();
    }

    // While a long text is being counted the figures are marked busy, and if it
    // takes a while a note says so (not for a moment's count: no flicker).
    function setBusy(on) {
      if (on === busy) return;
      busy = on;
      clearTimeout(noteTimer);
      if (on) {
        stats.setAttribute('aria-busy', 'true');
        noteTimer = setTimeout(() => {
          if (alive && busy) counting.hidden = false;
        }, NOTE_DELAY);
      } else {
        stats.removeAttribute('aria-busy');
        counting.hidden = true;
      }
    }

    // Four figures a row on a wide screen, two on a phone, one when the text
    // is enlarged: never seven and a lonely eighth.
    const rootPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    function fitGrid() {
      const width = stats.clientWidth;
      if (!width) return;
      const rem = rootPx();
      const columns = width >= 4 * 9.5 * rem ? 4 : width >= 2 * 8.5 * rem ? 2 : 1;
      stats.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
    }

    // A long figure is made smaller rather than broken in the middle
    // ("1,281,32" over "8"), which would read as two numbers.
    function fitFigures() {
      const cells = [...stats.querySelectorAll('dd')];
      const fits = () => cells.every((dd) => dd.scrollWidth <= dd.clientWidth + 1);
      for (const cell of cells) cell.style.overflowWrap = 'normal';
      for (const size of FIGURE_SIZES) {
        for (const cell of cells) cell.style.fontSize = size;
        if (fits()) return;
      }
      // Still too wide at the smallest size: wrap rather than spill over.
      for (const cell of cells) cell.style.overflowWrap = 'anywhere';
    }

    // Turning the phone or enlarging the text changes how much room there is.
    // (Larger text changes the height of the figures, so this hears of it.)
    let laidOutAt = '';
    const resizeWatch =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => {
            const room = `${stats.clientWidth} ${rootPx()}`;
            if (room === laidOutAt) return;
            laidOutAt = room;
            // On the next frame, so the observer is not answering its own change.
            requestAnimationFrame(() => {
              if (!alive) return;
              fitGrid();
              fitFigures();
            });
          })
        : null;

    // --------------------------------------------------------- counting ----

    function announceSoon() {
      clearTimeout(announceTimer);
      announceTimer = setTimeout(() => {
        if (!alive || busy || !wantAnnounce) return;
        wantAnnounce = false;
        summary.textContent = t('summary', { characters: fmt.number(shown.characters), words: fmt.number(shown.words) });
      }, 800);
    }

    function counted(counts) {
      setBusy(false);
      show(counts);
      if (wantAnnounce) announceSoon();
    }

    function recount() {
      const text = textarea.value;
      job += 1;
      const mine = job;
      clearTimeout(startTimer);
      clearTimeout(sliceTimer);
      if (text.length <= SYNC_LIMIT) {
        counted(analyze(text, ctx.locale));
        return;
      }
      setBusy(true);
      startTimer = setTimeout(() => {
        const steps = countSteps(text, ctx.locale);
        const slice = () => {
          if (!alive || mine !== job) return;
          const until = now() + SLICE_MS;
          let step = steps.next();
          while (!step.done && now() < until) step = steps.next();
          if (step.done) counted(step.value);
          else sliceTimer = setTimeout(slice, 0);
        };
        slice();
      }, START_DELAY);
    }

    function boxDirection(text) {
      const first = LETTER.exec(text);
      if (!first) return ctx.dir;
      if (text.length <= AUTO_DIR_LIMIT) return 'auto';
      return RTL_LETTER.test(first[0]) ? 'rtl' : 'ltr';
    }

    function changed() {
      const text = textarea.value;
      memory.text = text;
      const dir = boxDirection(text);
      if (textarea.getAttribute('dir') !== dir) textarea.setAttribute('dir', dir);
      copyBtn.disabled = text === '';
      clearBtn.disabled = text === '';
    }

    function clearText() {
      textarea.focus();
      textarea.select();
      // Deleting through the editing commands keeps Undo (Ctrl+Z) able to
      // bring the text back; a browser without them just empties the box.
      let done = false;
      try {
        done = document.execCommand('delete');
      } catch {
        done = false;
      }
      if (!done || textarea.value !== '') {
        textarea.value = '';
        onInput();
      }
    }

    // Where the caret and the scroll were, for the next mount. Reading the
    // scroll position would force a layout, so it is only read when it moves.
    function remember() {
      if (!alive || !memory) return;
      memory.start = textarea.selectionStart;
      memory.end = textarea.selectionEnd;
    }

    function onInput() {
      wantAnnounce = true;
      clearTimeout(announceTimer);
      changed();
      remember();
      recount();
    }
    textarea.addEventListener('input', onInput);
    textarea.addEventListener('select', remember);
    textarea.addEventListener('keyup', remember);
    textarea.addEventListener('pointerup', remember);
    textarea.addEventListener(
      'scroll',
      () => {
        if (alive && memory) memory.scroll = textarea.scrollTop;
      },
      { passive: true },
    );

    root.append(
      h(
        'div',
        { class: 'stack' },
        h('div', { class: 'panel stack' }, field(t('inputLabel'), textarea, { hint: t('privacyHint') }), h('div', { class: 'btn-row' }, copyBtn, clearBtn)),
        h('div', { class: 'stack stack--tight' }, counting, stats),
        note,
        summary,
      ),
    );

    // Back after a change of language: the same text, where it was. The
    // direction is settled before anything makes the box lay itself out.
    const { start, end, scroll } = memory;
    textarea.value = memory.text;
    changed();
    if (textarea.value) {
      try {
        textarea.setSelectionRange(start, end);
      } catch {
        /* nothing to restore */
      }
      textarea.scrollTop = scroll;
    }
    show(shown);
    fitGrid();
    recount();
    resizeWatch?.observe(stats);

    return () => {
      alive = false;
      clearTimeout(startTimer);
      clearTimeout(sliceTimer);
      clearTimeout(announceTimer);
      clearTimeout(noteTimer);
      resizeWatch?.disconnect();
      // A language change mounts the tool again at the same address; anything
      // else means the person has left, so forget what they typed.
      let here = '';
      try {
        here = decodeURIComponent(location.hash);
      } catch {
        /* a malformed address is not this tool */
      }
      if (!/^#\/?text-counter(?:[/?]|$)/.test(here)) memory = null;
    };
  },
};
