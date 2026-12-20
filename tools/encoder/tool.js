// Text encoder / decoder: Base64, URL percent-encoding, HTML entities, hex,
// Unicode escapes and one-way hashes. Text is always treated as UTF-8 bytes, so
// 日本語, العربية and emoji come out right, and everything runs in this tab.
//
// The pure functions are exported and tested against published vectors
// (RFC 4648, RFC 1321, FIPS 180) in tests/encoder.test.mjs.

import { h, field, segmented, copyButton, icon, nextId, clear } from '../../assets/js/ui.js';

/** A problem with the input. `code` is a key in strings.js, `detail` its values. */
export class CodecError extends Error {
  constructor(code, detail = {}) {
    super(code);
    this.name = 'CodecError';
    this.code = code;
    this.detail = detail;
  }
}

// ------------------------------------------------------------------ text ----

const utf8Encoder = new TextEncoder();
const utf8Strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const asciiDecoder = new TextDecoder();

// In Unicode mode a well-formed surrogate pair is one code point above U+FFFF,
// so these only ever match halves that have lost their partner.
const LONE_SURROGATE = /[\ud800-\udfff]/u;
const LONE_SURROGATES = /[\ud800-\udfff]/gu;
const NON_ASCII = /[^\x00-\x7f]/;
// Control codes that never occur in text people read (tab, line breaks, form
// feed and escape are allowed). Decoded data containing them is binary.
const BINARY_CONTROL = /[\x00-\x08\x0e-\x1a\x1c-\x1f]/;

export function hasLoneSurrogate(text) {
  return LONE_SURROGATE.test(text);
}

/** Text to UTF-8 bytes. A lone surrogate cannot be written in UTF-8 and becomes U+FFFD. */
export function utf8Encode(text) {
  return utf8Encoder.encode(text);
}

/** UTF-8 bytes to text, or null when the bytes are not valid UTF-8. A leading BOM is kept. */
export function utf8Decode(bytes) {
  try {
    return utf8Strict.decode(bytes);
  } catch {
    return null;
  }
}

/** Bytes as text a person can read, or null when they are not (invalid UTF-8, or control codes). */
export function bytesToText(bytes) {
  const text = utf8Decode(bytes);
  return text === null || BINARY_CONTROL.test(text) ? null : text;
}

/**
 * Where a byte sequence stops being well-formed UTF-8 (Unicode Table 3-7):
 * `{ index, length }` of the first bad subsequence, or null when all is well.
 */
export function invalidUtf8At(bytes) {
  const n = bytes.length;
  let i = 0;
  while (i < n) {
    const lead = bytes[i];
    if (lead < 0x80) {
      i += 1;
      continue;
    }
    let need;
    let low = 0x80;
    let high = 0xbf;
    if (lead >= 0xc2 && lead <= 0xdf) need = 1;
    else if (lead >= 0xe0 && lead <= 0xef) {
      need = 2;
      if (lead === 0xe0) low = 0xa0; // no overlong forms
      else if (lead === 0xed) high = 0x9f; // no surrogates
    } else if (lead >= 0xf0 && lead <= 0xf4) {
      need = 3;
      if (lead === 0xf0) low = 0x90;
      else if (lead === 0xf4) high = 0x8f; // nothing above U+10FFFF
    } else return { index: i, length: 1 };
    for (let k = 1; k <= need; k += 1) {
      const next = bytes[i + k];
      if (next === undefined || next < low || next > high) return { index: i, length: k };
      low = 0x80;
      high = 0xbf;
    }
    i += need + 1;
  }
  return null;
}

const segmenters = new Map();
function graphemeSegmenter(locale) {
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') return null;
  if (!segmenters.has(locale)) segmenters.set(locale, new Intl.Segmenter(locale, { granularity: 'grapheme' }));
  return segmenters.get(locale);
}

// Without Intl.Segmenter (Safari before 14.1, Chrome before 87, Firefox before
// 125) this comes close: a flag, or one code point with the accents, variation
// selectors, skin tones and tags that go with it and whatever a zero width
// joiner ties to it, so an emoji family is still one character, not seven.
// Built on first use and inside try/catch, so an engine that cannot read it
// counts code points instead of failing to load.
let clusterPattern;
function clusters() {
  if (clusterPattern === undefined) {
    try {
      clusterPattern = new RegExp('[\\u{1f1e6}-\\u{1f1ff}]{2}|[^](?:[\\p{M}\\u200c\\ufe00-\\ufe0f\\u{1f3fb}-\\u{1f3ff}\\u{e0020}-\\u{e007f}]|\\u200d[^])*', 'gu');
    } catch {
      clusterPattern = null;
    }
  }
  return clusterPattern;
}

// Characters that are always one character to a reader, whatever stands next
// to them: tab, line feed, ASCII, Latin, Greek, Cyrillic, common punctuation,
// kana, Chinese characters, Hangul syllables and full-width forms. None of
// them combines with a neighbour (the test checks every one of them against
// Intl.Segmenter), so text made only of these is counted without it, and
// longer text can be cut between any two of them and counted piece by piece.
export const SIMPLE_RANGES = [
  [0x09, 0x0a], [0x20, 0x7e], [0xa0, 0x2ff], [0x370, 0x3ff], [0x400, 0x482], [0x48a, 0x52f],
  [0x2010, 0x2027], [0x2030, 0x205e], [0x3000, 0x3029], [0x3030, 0x3098], [0x309b, 0x30ff],
  [0x3400, 0x4dbf], [0x4e00, 0x9fff], [0xac00, 0xd7a3], [0xf900, 0xfaff], [0xff01, 0xff9d], [0xffa0, 0xffee],
];
const SIMPLE = SIMPLE_RANGES.map(([from, to]) => `\\u${from.toString(16).padStart(4, '0')}-\\u${to.toString(16).padStart(4, '0')}`).join('');
const NOT_SIMPLE = new RegExp(`[^${SIMPLE}]`);
const SAFE_CUT = new RegExp(`[${SIMPLE}](?=[${SIMPLE}])`, 'g');
const MEASURE_PIECE = 512;

/**
 * Size of a text: characters as a reader counts them (an emoji family is one,
 * as in the text counter) and bytes in UTF-8.
 */
export function measure(text, locale = 'en') {
  const bytes = NON_ASCII.test(text) ? utf8Encode(text).length : text.length;
  // A Windows line break is one character that never joins its neighbours,
  // exactly like a tab. (Not a line feed: "\r\r\n" must not pair up again.)
  const source = text.includes('\r\n') ? text.replace(/\r\n/g, '\t') : text;
  const length = source.length;
  if (!NOT_SIMPLE.test(source)) return { chars: length, bytes };

  const segmenter = graphemeSegmenter(locale);
  const pattern = segmenter ? null : clusters();
  let chars = 0;
  let from = 0;
  while (from < length) {
    let to = length;
    if (length - from > MEASURE_PIECE) {
      SAFE_CUT.lastIndex = from + MEASURE_PIECE;
      const cut = SAFE_CUT.exec(source);
      if (cut) to = cut.index + 1;
    }
    const piece = source.slice(from, to);
    if (!NOT_SIMPLE.test(piece)) chars += piece.length;
    else if (segmenter) for (const _ of segmenter.segment(piece)) chars += 1;
    else if (pattern) {
      pattern.lastIndex = 0;
      while (pattern.exec(piece)) chars += 1;
    } else for (const _ of piece) chars += 1;
    from = to;
  }
  return { chars, bytes };
}

// Positions in messages count characters from 1, with an emoji as one.
function positionOf(text, index) {
  let position = 1;
  for (let i = 0; i < index; i += 1) {
    const unit = text.charCodeAt(i);
    const pairs = unit >= 0xdc00 && unit <= 0xdfff && i > 0 && text.charCodeAt(i - 1) >= 0xd800 && text.charCodeAt(i - 1) <= 0xdbff;
    if (!pairs) position += 1;
  }
  return position;
}

// The character at `index`, or its code point when it would be invisible.
function showChar(text, index) {
  const codePoint = text.codePointAt(index);
  const char = String.fromCodePoint(codePoint);
  return /[\p{C}\p{Z}\p{M}]/u.test(char) ? `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}` : char;
}

// Spaces, line breaks and the invisible characters that ride along when text
// is copied out of an email or a chat. They never mean anything in Base64 or hex.
function isBlank(unit) {
  if (unit <= 0x20) return unit === 0x20 || (unit >= 0x09 && unit <= 0x0d);
  if (unit < 0xa0) return false;
  return (
    unit === 0xa0 ||
    unit === 0x1680 ||
    (unit >= 0x2000 && unit <= 0x200d) ||
    unit === 0x2028 ||
    unit === 0x2029 ||
    unit === 0x202f ||
    unit === 0x205f ||
    unit === 0x2060 ||
    unit === 0x3000 ||
    unit === 0xfeff
  );
}

const codesOf = (text) => Uint8Array.from(text, (ch) => ch.charCodeAt(0));

// ---------------------------------------------------------------- Base64 ----

const B64_STANDARD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_STANDARD_CODES = codesOf(B64_STANDARD);
const B64_URL_CODES = codesOf(`${B64_STANDARD.slice(0, 62)}-_`);
const B64_VALUES = new Int8Array(128).fill(-1);
for (let i = 0; i < 64; i += 1) B64_VALUES[B64_STANDARD_CODES[i]] = i;
B64_VALUES[0x2d] = 62; // "-" and "_" of the URL-safe alphabet
B64_VALUES[0x5f] = 63;

/** Bytes to Base64 (RFC 4648). Builds the result as bytes, so megabytes stay fast. */
export function bytesToBase64(bytes, { urlSafe = false, padding = true } = {}) {
  const table = urlSafe ? B64_URL_CODES : B64_STANDARD_CODES;
  const n = bytes.length;
  const rest = n % 3;
  const out = new Uint8Array(Math.floor(n / 3) * 4 + (rest ? (padding ? 4 : rest + 1) : 0));
  let o = 0;
  let i = 0;
  for (; i + 2 < n; i += 3) {
    const v = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out[o] = table[v >> 18];
    out[o + 1] = table[(v >> 12) & 63];
    out[o + 2] = table[(v >> 6) & 63];
    out[o + 3] = table[v & 63];
    o += 4;
  }
  if (rest === 1) {
    out[o] = table[bytes[i] >> 2];
    out[o + 1] = table[(bytes[i] & 3) << 4];
    o += 2;
  } else if (rest === 2) {
    const v = (bytes[i] << 8) | bytes[i + 1];
    out[o] = table[v >> 10];
    out[o + 1] = table[(v >> 4) & 63];
    out[o + 2] = table[(v & 15) << 2];
    o += 3;
  }
  while (o < out.length) {
    out[o] = 0x3d; // "="
    o += 1;
  }
  return asciiDecoder.decode(out);
}

const DATA_URI = /^\s*data:[^,;]*(?:;[^,;]*)*;base64,/i;

/** Length of a leading `data:…;base64,` prefix, or 0 when the text is not a data: URI. */
export function dataUriPrefixLength(text) {
  // The header of a data: URI is short; do not let the pattern walk megabytes.
  const match = DATA_URI.exec(text.slice(0, 512));
  return match ? match[0].length : 0;
}

/**
 * Base64 to bytes. Takes the standard and the URL-safe alphabet, with or
 * without padding, and skips spaces and line breaks. `start` skips a prefix.
 */
export function base64ToBytes(text, start = 0) {
  const n = text.length;
  const out = new Uint8Array(Math.floor(((n - start) * 3) / 4) + 3);
  let written = 0;
  let acc = 0;
  let bits = 0;
  let symbols = 0;
  let padAt = -1;
  for (let i = start; i < n; i += 1) {
    const unit = text.charCodeAt(i);
    if (unit === 0x3d) {
      if (padAt < 0) padAt = i;
      continue;
    }
    const value = unit < 128 ? B64_VALUES[unit] : -1;
    if (value < 0) {
      if (isBlank(unit)) continue;
      throw new CodecError('errBase64Char', { char: showChar(text, i), position: positionOf(text, i) });
    }
    if (padAt >= 0) throw new CodecError('errBase64Padding', { position: positionOf(text, padAt) });
    acc = ((acc << 6) | value) & 0xffff;
    bits += 6;
    symbols += 1;
    if (bits >= 8) {
      bits -= 8;
      out[written] = (acc >> bits) & 0xff;
      written += 1;
    }
  }
  // Four symbols carry three bytes; one symbol on its own carries nothing whole.
  if (symbols % 4 === 1) throw new CodecError('errBase64Length');
  return out.slice(0, written);
}

// ------------------------------------------------------------------- URL ----

const wellFormed = (text) => (hasLoneSurrogate(text) ? text.replace(LONE_SURROGATES, '\ufffd') : text);

/**
 * Percent-encode. As one value (the default) everything but letters, digits and
 * - _ . ! ~ * ' ( ) is escaped; `whole` keeps the punctuation an address is built
 * from. These are encodeURIComponent and encodeURI, made safe for lone surrogates.
 */
export function encodeUrl(text, { whole = false } = {}) {
  const safe = wellFormed(text);
  return whole ? encodeURI(safe) : encodeURIComponent(safe);
}

/** Percent-decode. Every %XX is decoded as UTF-8; `plusAsSpace` reads form-style "+". */
export function decodeUrl(text, { plusAsSpace = false } = {}) {
  const broken = text.search(/%(?![0-9a-fA-F]{2})/);
  if (broken >= 0) {
    throw new CodecError('errUrlEscape', { sequence: /^%[0-9a-fA-F]?/.exec(text.slice(broken, broken + 2))[0], position: positionOf(text, broken) });
  }
  const source = plusAsSpace ? text.replace(/\+/g, ' ') : text;
  return source.replace(/(?:%[0-9a-fA-F]{2})+/g, (run, offset) => {
    try {
      return decodeURIComponent(run);
    } catch {
      const bytes = new Uint8Array(run.length / 3);
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(run.substr(i * 3 + 1, 2), 16);
      const bad = invalidUtf8At(bytes) || { index: 0, length: 1 };
      throw new CodecError('errUrlUtf8', {
        sequence: run.substr(bad.index * 3, bad.length * 3),
        position: positionOf(text, offset + bad.index * 3),
      });
    }
  });
}

// ------------------------------------------------------------------ HTML ----

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/**
 * Escape the five characters that matter in HTML text and attributes.
 * `nonAscii` also writes every character outside ASCII as a numeric entity.
 */
export function encodeHtml(text, { nonAscii = false } = {}) {
  const basic = text.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
  if (!nonAscii) return basic;
  // U+0080 to U+009F (invisible control codes) are left as they are: a browser
  // reads "&#x85;" as Windows-1252, an ellipsis, so no reference can mean them.
  return basic.replace(/[^\x00-\x9f]/gu, (ch) => {
    const codePoint = ch.codePointAt(0);
    // A lone surrogate is not a character; HTML has no reference for it.
    return `&#x${(codePoint >= 0xd800 && codePoint <= 0xdfff ? 0xfffd : codePoint).toString(16).toUpperCase()};`;
  });
}

// What browsers do with numeric references to the C1 control range: they are
// read as Windows-1252 (HTML Standard, "numeric character reference end state").
const C1_REPLACEMENTS = {
  0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021,
  0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160, 0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018,
  0x92: 0x2019, 0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02dc,
  0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a, 0x9c: 0x0153, 0x9e: 0x017e, 0x9f: 0x0178,
};

function numericReference(digits, radix) {
  const significant = digits.replace(/^0+/, '');
  // Longer than any code point: do not let parseInt lose precision on it.
  const codePoint = significant.length > 7 ? Infinity : parseInt(significant, radix);
  if (!(codePoint > 0) || codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff)) return '\ufffd';
  return String.fromCodePoint(C1_REPLACEMENTS[codePoint] || codePoint);
}

let namedEntities = null;
let legacyEntities = null;

/** The HTML named character references: Map of name (no "&" or ";") to text. */
export function htmlEntities() {
  if (!namedEntities) {
    namedEntities = new Map();
    for (const group of ENTITY_DATA.trim().split(/\s+/)) {
      const [codes, names] = group.split(':');
      const value = String.fromCodePoint(...codes.split('+').map((hex) => parseInt(hex, 16)));
      for (const name of names.split(',')) namedEntities.set(name, value);
    }
    legacyEntities = new Set(LEGACY_ENTITIES.split(' '));
  }
  return namedEntities;
}

/** The 106 names browsers also accept without a closing semicolon (&amp, &copy…). */
export function legacyEntityNames() {
  htmlEntities();
  return legacyEntities;
}

/**
 * Decode named, decimal and hexadecimal character references the way a browser
 * does in text, with its own table and parser: nothing is ever handed to the
 * HTML parser. Anything that is not a known reference is left exactly as it is.
 */
export function decodeHtml(text) {
  if (!text.includes('&')) return text;
  const table = htmlEntities();
  return text.replace(/&(?:#(?:[xX]([0-9a-fA-F]+)|([0-9]+));?|([a-zA-Z][a-zA-Z0-9]*)(;?))/g, (match, hex, decimal, name, semicolon) => {
    if (hex !== undefined) return numericReference(hex, 16);
    if (decimal !== undefined) return numericReference(decimal, 10);
    if (semicolon && table.has(name)) return table.get(name);
    // Without a semicolon only the old names count, and the longest one wins:
    // "&notit;" is "¬it;", as in every browser.
    for (let length = Math.min(name.length, 6); length >= 2; length -= 1) {
      const head = name.slice(0, length);
      if (legacyEntities.has(head)) return table.get(head) + name.slice(length) + semicolon;
    }
    return match;
  });
}

// ------------------------------------------------------------------- hex ----

const HEX_LOWER = codesOf('0123456789abcdef');
const HEX_UPPER = codesOf('0123456789ABCDEF');
const HEX_VALUES = new Int8Array(128).fill(-1);
for (let i = 0; i < 16; i += 1) {
  HEX_VALUES[HEX_LOWER[i]] = i;
  HEX_VALUES[HEX_UPPER[i]] = i;
}

/** Bytes to hex digits, two per byte. */
export function bytesToHex(bytes, { spaces = false, upper = false } = {}) {
  const n = bytes.length;
  if (!n) return '';
  const digits = upper ? HEX_UPPER : HEX_LOWER;
  const step = spaces ? 3 : 2;
  const out = new Uint8Array(n * step - (spaces ? 1 : 0));
  for (let i = 0, o = 0; i < n; i += 1, o += step) {
    out[o] = digits[bytes[i] >> 4];
    out[o + 1] = digits[bytes[i] & 15];
    if (spaces && i < n - 1) out[o + 2] = 0x20;
  }
  return asciiDecoder.decode(out);
}

// Characters people put between bytes: "48 65", "48:65", "48-65", "48,65", "4865.6c6c".
const HEX_SEPARATORS = new Set([0x2c, 0x3a, 0x3b, 0x2d, 0x5f, 0x2e]);

/**
 * Hex to bytes. Digits are read in groups split by spaces, line breaks, commas,
 * colons, hyphens and "0x" or "\x" prefixes. A group needs an even number of
 * digits. A single digit is one byte after a prefix ("0x1, 0x2") and between
 * colons, as in an address written short ("0:1b:2"); anywhere else it is
 * explained as a digit too few ("48 65 6c 6c 6" was cut off, not 0x06).
 */
export function hexToBytes(text) {
  const n = text.length;
  const out = new Uint8Array((n >> 1) + 1);
  let written = 0;
  let count = 0; // digits in the group being read
  let high = 0;
  let groupAt = 0;
  let groups = 0;
  let prefixed = false;
  let bareSingle = -1; // where a one-digit group with no prefix started
  let gap = 0; // since the last group: 0 nothing, 1 colons only, 2 anything else
  let colonsOnly = true; // every gap between two groups so far was colons alone

  const endGroup = () => {
    if (count % 2 === 1) {
      if (count > 1) throw new CodecError('errHexOdd', { count, position: positionOf(text, groupAt) });
      out[written] = high;
      written += 1;
      if (!prefixed && bareSingle < 0) bareSingle = groupAt;
    }
    count = 0;
    prefixed = false;
  };

  for (let i = 0; i < n; i += 1) {
    const unit = text.charCodeAt(i);
    const next = i + 1 < n ? text.charCodeAt(i + 1) : 0;
    // "0x" and "\x" start a byte. "x" is never a digit, so this cannot be misread.
    if ((unit === 0x30 || unit === 0x5c) && (next === 0x78 || next === 0x58)) {
      endGroup();
      gap = 2;
      prefixed = true;
      i += 1;
      continue;
    }
    const value = unit < 128 ? HEX_VALUES[unit] : -1;
    if (value < 0) {
      if (isBlank(unit) || HEX_SEPARATORS.has(unit)) {
        endGroup();
        gap = unit === 0x3a && gap !== 2 ? 1 : 2;
        continue;
      }
      throw new CodecError('errHexChar', { char: showChar(text, i), position: positionOf(text, i) });
    }
    if (count === 0) {
      if (groups > 0 && gap === 2) colonsOnly = false;
      gap = 0;
      groupAt = i;
      groups += 1;
    }
    if (count % 2 === 0) high = value;
    else {
      out[written] = (high << 4) | value;
      written += 1;
    }
    count += 1;
  }
  endGroup();
  // One digit and nothing else is half a byte, not a byte; so is one digit
  // among groups that are not split by colons alone.
  if (bareSingle >= 0 && (groups === 1 || !colonsOnly)) throw new CodecError('errHexOdd', { count: 1, position: positionOf(text, bareSingle) });
  return out.slice(0, written);
}

// -------------------------------------------------------- Unicode escapes ----

// The escape forms the decoder reads: \u{1F600}, \u00E9, \U0001F600 and \xE9.
const ESCAPE_BODY = 'u\\{[0-9a-fA-F]+\\}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|x[0-9a-fA-F]{2}';
// Everything outside printable ASCII, tab and line breaks is written as an escape.
const NEEDS_ESCAPE = '[^\\x09\\x0a\\x0d\\x20-\\x7e]';
const BACKSLASHES_BEFORE_ESCAPE = new RegExp(`\\\\+(?=${ESCAPE_BODY}|${NEEDS_ESCAPE})`, 'g');
const UNICODE_ESCAPE = new RegExp(`(\\\\+)(?:u\\{([0-9a-fA-F]+)\\}|u([0-9a-fA-F]{4})|U([0-9a-fA-F]{8})|x([0-9a-fA-F]{2}))`, 'g');

const hex4 = (unit) => `\\u${unit.toString(16).padStart(4, '0')}`;

/**
 * Write everything outside printable ASCII as \uXXXX (astral characters as a
 * surrogate pair, the form JSON, JavaScript, Java and C# share), or as \u{…}
 * with `braces`. Backslashes that would otherwise read as the start of an
 * escape become \u005c, so decoding always gives the original text back.
 */
export function encodeUnicode(text, { braces = false } = {}) {
  const guarded = text.replace(BACKSLASHES_BEFORE_ESCAPE, (run) => '\\u005c'.repeat(run.length));
  if (braces) return guarded.replace(new RegExp(NEEDS_ESCAPE, 'gu'), (ch) => `\\u{${ch.codePointAt(0).toString(16)}}`);
  return guarded.replace(new RegExp(NEEDS_ESCAPE, 'g'), (unit) => hex4(unit.charCodeAt(0)));
}

/**
 * Turn \uXXXX, \u{…}, \UXXXXXXXX and \xXX into characters. As in Java and
 * JavaScript source, a backslash that is itself escaped ("\\u0041") does not
 * start an escape. Everything else is left alone.
 */
export function decodeUnicode(text) {
  if (!text.includes('\\')) return text;
  return text.replace(UNICODE_ESCAPE, (match, slashes, braced, four, eight, two) => {
    if (slashes.length % 2 === 0) return match;
    const kept = slashes.slice(1);
    if (four !== undefined) return kept + String.fromCharCode(parseInt(four, 16));
    if (two !== undefined) return kept + String.fromCharCode(parseInt(two, 16));
    const digits = (braced !== undefined ? braced : eight).replace(/^0+/, '');
    const codePoint = digits.length > 6 ? Infinity : parseInt(digits || '0', 16);
    if (codePoint > 0x10ffff) throw new CodecError('errCodePoint', { escape: match.slice(slashes.length - 1) });
    return kept + String.fromCodePoint(codePoint);
  });
}

// ---------------------------------------------------------------- hashes ----

export const HASH_ALGORITHMS = ['SHA-256', 'SHA-1', 'SHA-384', 'SHA-512', 'MD5'];
/** Broken for security: fine as a checksum, wrong for passwords and signatures. */
export const WEAK_HASHES = ['SHA-1', 'MD5'];

const MD5_SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
let md5Constants = null;

/** MD5 (RFC 1321) of some bytes, as lowercase hex. Not secure; here for checksums. */
export function md5(bytes) {
  if (!md5Constants) {
    md5Constants = new Int32Array(64);
    for (let i = 0; i < 64; i += 1) md5Constants[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
  }
  const K = md5Constants;
  const length = bytes.length;
  // The message, a 1 bit, zeros, then the length in bits as 64 little-endian bits.
  const total = (((length + 8) >>> 6) + 1) << 6;
  const data = new Uint8Array(total);
  data.set(bytes);
  data[length] = 0x80;
  const view = new DataView(data.buffer);
  view.setUint32(total - 8, (length << 3) >>> 0, true);
  view.setUint32(total - 4, Math.floor(length / 0x20000000), true);

  let a = 0x67452301;
  let b = 0xefcdab89 | 0;
  let c = 0x98badcfe | 0;
  let d = 0x10325476;
  const m = new Int32Array(16);
  for (let offset = 0; offset < total; offset += 64) {
    for (let i = 0; i < 16; i += 1) m[i] = view.getInt32(offset + i * 4, true);
    let A = a;
    let B = b;
    let C = c;
    let D = d;
    for (let i = 0; i < 64; i += 1) {
      let f;
      let g;
      if (i < 16) {
        f = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        f = (D & B) | (~D & C);
        g = (5 * i + 1) & 15;
      } else if (i < 48) {
        f = B ^ C ^ D;
        g = (3 * i + 5) & 15;
      } else {
        f = C ^ (B | ~D);
        g = (7 * i) & 15;
      }
      const shift = MD5_SHIFTS[((i >> 4) << 2) | (i & 3)];
      const sum = (A + f + K[i] + m[g]) | 0;
      A = D;
      D = C;
      C = B;
      B = (B + ((sum << shift) | (sum >>> (32 - shift)))) | 0;
    }
    a = (a + A) | 0;
    b = (b + B) | 0;
    c = (c + C) | 0;
    d = (d + D) | 0;
  }
  const out = new Uint8Array(16);
  const result = new DataView(out.buffer);
  result.setInt32(0, a, true);
  result.setInt32(4, b, true);
  result.setInt32(8, c, true);
  result.setInt32(12, d, true);
  return bytesToHex(out);
}

const webCrypto = () => (typeof globalThis.crypto === 'object' && globalThis.crypto ? globalThis.crypto.subtle : undefined);

/**
 * Hash of some bytes as lowercase hex. The SHA family comes from the browser
 * (crypto.subtle), which exists only on secure pages: https:// or localhost.
 */
export async function hashHex(algorithm, bytes, subtle = webCrypto()) {
  if (!HASH_ALGORITHMS.includes(algorithm)) throw new RangeError(`unknown hash: ${algorithm}`);
  if (algorithm === 'MD5') return md5(bytes);
  if (!subtle || typeof subtle.digest !== 'function') throw new CodecError('errNoSubtle');
  let digest;
  try {
    digest = await subtle.digest(algorithm, bytes);
  } catch {
    throw new CodecError('errHashFailed', { algorithm });
  }
  return bytesToHex(new Uint8Array(digest));
}

// ------------------------------------------------------------- one entry ----

export const FORMATS = ['base64', 'url', 'html', 'hex', 'unicode', 'hash'];
const FLAGS = ['urlSafe', 'noPadding', 'dataUri', 'wholeUrl', 'plusAsSpace', 'nonAscii', 'hexSpaces', 'hexUpper', 'braces'];

export const DEFAULT_OPTIONS = Object.freeze({
  format: 'base64',
  direction: 'encode',
  algorithm: 'SHA-256',
  urlSafe: false,
  noPadding: false,
  dataUri: false,
  wholeUrl: false,
  plusAsSpace: false,
  nonAscii: false,
  hexSpaces: false,
  hexUpper: false,
  braces: false,
});

/** Whatever came out of storage, made safe to use. */
export function sanitizeOptions(raw) {
  const options = { ...DEFAULT_OPTIONS };
  if (!raw || typeof raw !== 'object') return options;
  if (FORMATS.includes(raw.format)) options.format = raw.format;
  if (raw.direction === 'encode' || raw.direction === 'decode') options.direction = raw.direction;
  if (HASH_ALGORITHMS.includes(raw.algorithm)) options.algorithm = raw.algorithm;
  for (const flag of FLAGS) if (typeof raw[flag] === 'boolean') options[flag] = raw[flag];
  return options;
}

/** How many bytes of binary data are shown as hex before the preview stops. */
export const BINARY_PREVIEW_BYTES = 4096;

/**
 * One conversion. `source` is the text, or the bytes of a chosen file (which
 * are always Base64-encoded). Returns
 *   { output, bytes, binary, notes }
 * where `bytes` is the decoded data when there is any, `binary` says that data
 * is not readable text, and `notes` are `{ key, vars }` for strings.js.
 * Throws CodecError when the input cannot be converted. Hashes are separate
 * (hashHex) because the browser computes them asynchronously.
 */
export function convert(source, options = {}, { mime = '' } = {}) {
  const o = { ...DEFAULT_OPTIONS, ...options };
  const notes = [];
  const done = (output, more) => ({ output, bytes: null, binary: false, notes, ...more });

  if (source instanceof Uint8Array) {
    // A data: URI is only valid with the standard alphabet and padding.
    if (o.dataUri) return done(`data:${mime || 'application/octet-stream'};base64,${bytesToBase64(source)}`);
    return done(bytesToBase64(source, { urlSafe: o.urlSafe, padding: !o.noPadding }));
  }

  const text = String(source);
  if (text === '') return done('');
  const encoding = o.direction !== 'decode';
  const toBytes = () => {
    if (hasLoneSurrogate(text)) notes.push({ key: 'noteSurrogate' });
    return utf8Encode(text);
  };
  const fromBytes = (bytes, showAsHex) => {
    const readable = bytesToText(bytes);
    if (readable !== null) return done(readable, { bytes });
    if (!showAsHex) {
      notes.push({ key: 'noteHexBinary' });
      return done('', { bytes, binary: true });
    }
    const shown = Math.min(bytes.length, BINARY_PREVIEW_BYTES);
    notes.push(shown < bytes.length ? { key: 'noteBinaryCut', vars: { shown, total: bytes.length } } : { key: 'noteBinary' });
    return done(bytesToHex(bytes.subarray(0, shown), { spaces: true }), { bytes, binary: true });
  };

  switch (o.format) {
    case 'base64': {
      if (encoding) return done(bytesToBase64(toBytes(), { urlSafe: o.urlSafe, padding: !o.noPadding }));
      const start = dataUriPrefixLength(text);
      if (start) notes.push({ key: 'noteDataUri' });
      return fromBytes(base64ToBytes(text, start), true);
    }
    case 'url':
      if (!encoding) return done(decodeUrl(text, { plusAsSpace: o.plusAsSpace }));
      if (hasLoneSurrogate(text)) notes.push({ key: 'noteSurrogate' });
      return done(encodeUrl(text, { whole: o.wholeUrl }));
    case 'html':
      return done(encoding ? encodeHtml(text, { nonAscii: o.nonAscii }) : decodeHtml(text));
    case 'hex':
      if (encoding) return done(bytesToHex(toBytes(), { spaces: o.hexSpaces, upper: o.hexUpper }));
      // Showing hex for hex would say nothing; the note and Download do the work.
      return fromBytes(hexToBytes(text), false);
    case 'unicode':
      return done(encoding ? encodeUnicode(text, { braces: o.braces }) : decodeUnicode(text));
    default:
      throw new RangeError(`convert() does not handle "${o.format}"`);
  }
}

const SIGNATURES = [
  ['png', 'image/png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  ['jpg', 'image/jpeg', [0xff, 0xd8, 0xff]],
  ['gif', 'image/gif', [0x47, 0x49, 0x46, 0x38]],
  ['pdf', 'application/pdf', [0x25, 0x50, 0x44, 0x46, 0x2d]],
  ['zip', 'application/zip', [0x50, 0x4b, 0x03, 0x04]],
  ['gz', 'application/gzip', [0x1f, 0x8b, 0x08]],
];
const startsWith = (bytes, signature, at = 0) => bytes.length >= at + signature.length && signature.every((byte, i) => bytes[at + i] === byte);

/** A file extension and type for decoded data, from its first bytes. */
export function sniffType(bytes, isText = false) {
  for (const [extension, mime, signature] of SIGNATURES) if (startsWith(bytes, signature)) return { extension, mime };
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return { extension: 'webp', mime: 'image/webp' };
  return isText ? { extension: 'txt', mime: 'text/plain;charset=utf-8' } : { extension: 'bin', mime: 'application/octet-stream' };
}

// ----------------------------------------------------------------- the UI ----

/** Largest file that can be chosen for Base64 encoding (shown to people as 5 MB). */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_FILE_MEGABYTES = 5;
/** The result box shows at most this many characters; Copy and Download keep everything. */
export const DISPLAY_LIMIT = 100000;
// Longer input than this waits for a pause in typing before it is converted.
const INSTANT_LIMIT = 20000;

const ICONS = {
  swap: ['M7 20V4', 'm3 8 4-4 4 4', 'M17 4v16', 'm13 16 4 4 4-4'],
  file: ['M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z', 'M14 3v4h4'],
  download: ['M12 4v11', 'm7 11 5 5 5-5', 'M5 20h14'],
};

const FORMAT_LABELS = { base64: 'fmtBase64', url: 'fmtUrl', html: 'fmtHtml', hex: 'fmtHex', unicode: 'fmtUnicode', hash: 'fmtHash' };
const FORMAT_ABOUT = { base64: 'aboutBase64', url: 'aboutUrl', html: 'aboutHtml', hex: 'aboutHex', unicode: 'aboutUnicode', hash: 'aboutHash' };
// Which options belong to which view.
const OPTION_VIEWS = {
  urlSafe: 'base64/encode',
  noPadding: 'base64/encode',
  dataUri: 'base64/encode',
  wholeUrl: 'url/encode',
  plusAsSpace: 'url/decode',
  nonAscii: 'html/encode',
  hexSpaces: 'hex/encode',
  hexUpper: 'hex/encode',
  braces: 'unicode/encode',
};
const OPTION_LABELS = {
  urlSafe: 'optUrlSafe',
  noPadding: 'optNoPadding',
  dataUri: 'optDataUri',
  wholeUrl: 'optWholeUrl',
  plusAsSpace: 'optPlusAsSpace',
  nonAscii: 'optNonAscii',
  hexSpaces: 'optHexSpaces',
  hexUpper: 'optHexUpper',
  braces: 'optBraces',
};

// What the person typed, and a chosen file, live here in this tab's memory so
// that they survive a change of language. They are never written to storage
// and are dropped on leaving the tool.
let memory = null;

function readFile(file) {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

// Cut a long text for display without splitting a surrogate pair.
function head(text, limit) {
  const last = text.charCodeAt(limit - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? limit - 1 : limit);
}

// Both boxes are dir="auto", so Arabic and Hebrew read from the right, line by
// line. But with dir="auto" Chromium needs seconds to lay out a megabyte (a
// fifth of a second without), so text longer than this gets one direction for
// the whole box instead: the one dir="auto" itself would give the box, decided
// by the first letter.
const AUTO_DIR_LIMIT = 20000;
const LETTER = /\p{L}/u;
// Hebrew, Arabic, Syriac, Thaana, N'Ko and their presentation forms, then the
// right-to-left scripts beyond the BMP (Phoenician … Adlam).
const RTL_LETTER = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;

/** 'rtl' when the first letter in the given pieces of text is a right-to-left one, else 'ltr'. */
export function textDirection(...pieces) {
  for (const piece of pieces) {
    const first = LETTER.exec(piece);
    if (first) return RTL_LETTER.test(first[0]) ? 'rtl' : 'ltr';
  }
  return 'ltr';
}

/**
 * The dir attribute for a box holding `text`: "auto", or a fixed direction for
 * very long text. An empty box takes `empty`, the page's own direction: with
 * dir="auto" it would be left-to-right, and an Arabic placeholder and caret
 * would sit at the wrong end.
 */
export function dirFor(text, empty = 'auto') {
  if (text === '') return empty;
  return text.length > AUTO_DIR_LIMIT ? textDirection(text) : 'auto';
}

export default {
  mount(root, ctx) {
    const { t, tc, fmt, store } = ctx;
    const opts = sanitizeOptions(store.get('options', null));
    if (!memory) memory = { input: '', file: null };

    let alive = true;
    let timer = 0;
    let announceTimer = 0;
    let job = 0;
    // What Copy, Swap and Download act on: always the whole result.
    let current = { output: '', bytes: null, binary: false };

    // Another tab may have changed other settings since this one read them:
    // write only what was changed here, on top of what is stored now.
    const save = (keys) => {
      const stored = sanitizeOptions(store.get('options', null));
      for (const key of keys) stored[key] = opts[key];
      store.set('options', stored);
    };
    // On a phone the boxes start shorter, so the result is in view while typing.
    const rows = window.matchMedia('(max-width: 40rem)').matches ? '5' : '8';
    const view = () => (opts.format === 'hash' ? 'hash' : `${opts.format}/${opts.direction}`);
    const boxDir = (text) => dirFor(text, ctx.dir);

    // File sizes. Intl directly, not ctx.fmt: a browser without unit
    // formatting (Safari before 14.1) gets "5 MB" in its own words rather than
    // the English "5 megabyte".
    const megabytes = (value) => {
      try {
        return new Intl.NumberFormat(ctx.locale, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 }).format(value);
      } catch {
        return t('megabytes', { n: fmt.number(value, { maximumFractionDigits: 1 }) });
      }
    };

    // Numbers in the reader's format; quoted input kept in its own direction so
    // "%A" does not turn into "A%" inside an Arabic sentence.
    const say = (key, vars = {}) => {
      const shown = {};
      for (const [name, value] of Object.entries(vars)) {
        if (typeof value === 'number') shown[name] = fmt.number(value);
        else if (name === 'char') shown[name] = `\u2068${value}\u2069`;
        else if (name === 'sequence' || name === 'escape') shown[name] = `\u2066${value}\u2069`;
        else shown[name] = value;
      }
      return t(key, shown);
    };

    const choose = (group, value) => {
      for (const radio of group.querySelectorAll('input')) radio.checked = radio.value === value;
    };

    const setDir = (box, dir) => {
      if (box.getAttribute('dir') !== dir) box.setAttribute('dir', dir);
    };

    // ------------------------------------------------------ what to do ----

    const formatPicker = segmented(
      t('formatLabel'),
      FORMATS.map((value) => ({ value, label: t(FORMAT_LABELS[value]) })),
      {
        value: opts.format,
        onchange: (value) => {
          opts.format = value;
          changed('format');
        },
      },
    );
    formatPicker.dataset.role = 'format';
    const about = h('p', { class: 'note', dataset: { role: 'about' } });

    const directionPicker = segmented(
      t('directionLabel'),
      [
        { value: 'encode', label: t('encode') },
        { value: 'decode', label: t('decode') },
      ],
      {
        value: opts.direction,
        onchange: (value) => {
          opts.direction = value;
          changed('direction');
        },
      },
    );
    directionPicker.dataset.role = 'direction';

    const algorithmPicker = segmented(
      t('algorithmLabel'),
      HASH_ALGORITHMS.map((value) => ({ value, label: value })),
      {
        value: opts.algorithm,
        onchange: (value) => {
          opts.algorithm = value;
          changed('algorithm');
        },
      },
    );
    algorithmPicker.dataset.role = 'algorithm';
    algorithmPicker.classList.add('ltr');

    // ---------------------------------------------------------- input ----

    const input = h('textarea', {
      class: 'textarea',
      rows,
      dir: boxDir(memory.input),
      spellcheck: 'false',
      autocapitalize: 'off',
      autocomplete: 'off',
      autocorrect: 'off',
      dataset: { role: 'input' },
    });
    input.value = memory.input;
    const inputField = field(' ', input, { hint: ' ' });
    const inputLabel = inputField.querySelector('label');
    const inputSize = inputField.querySelector('.field__hint');
    inputSize.dataset.role = 'in-size';

    const fileName = h('span', { dir: 'auto', dataset: { role: 'file-name' }, style: { minInlineSize: '0', overflowWrap: 'anywhere' } });
    const fileSize = h('p', { class: 'field__hint', dataset: { role: 'file-size' } });
    const fileLabelId = nextId('enc-file');
    const fileField = h(
      'div',
      { class: 'field', hidden: true, role: 'group', 'aria-labelledby': fileLabelId, dataset: { role: 'file' } },
      h('span', { class: 'field__label', id: fileLabelId }, t('fileLabel')),
      h(
        'div',
        { class: 'output', style: { display: 'flex', alignItems: 'center', gap: '0.5rem', fontFamily: 'inherit', fontWeight: '600', userSelect: 'auto' } },
        icon(ICONS.file, { size: 20 }),
        fileName,
      ),
      fileSize,
    );

    const picker = h('input', {
      type: 'file',
      hidden: true,
      tabindex: '-1',
      'aria-hidden': 'true',
      onchange: () => {
        const file = picker.files && picker.files[0];
        picker.value = '';
        if (file) take(file);
      },
    });
    const fileError = h('p', { class: 'error', role: 'alert', hidden: true, dataset: { role: 'file-error' } });

    const checks = {};
    const optionRows = FLAGS.map((key) => {
      const box = h('input', {
        type: 'checkbox',
        checked: opts[key],
        dataset: { option: key },
        onchange: () => {
          opts[key] = box.checked;
          changed(key);
        },
      });
      // With the text enlarged a long word ("Großbuchstaben") can be wider than
      // a phone: it then breaks rather than pushing the page sideways.
      const row = h('label', { class: 'check' }, box, h('span', { style: { minInlineSize: '0', overflowWrap: 'anywhere' } }, t(OPTION_LABELS[key])));
      checks[key] = { row, box };
      return row;
    });
    const optionsTitleId = nextId('enc-options');
    const optionsPanel = h(
      'section',
      { class: 'panel stack stack--tight', 'aria-labelledby': optionsTitleId, dataset: { role: 'options' } },
      h('h2', { class: 'panel__title', id: optionsTitleId }, t('optionsLabel')),
      h('div', { class: 'stack', style: { gap: '0' } }, optionRows),
    );

    const clearBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn',
        dataset: { action: 'clear' },
        onclick: () => {
          memory.file = null;
          input.value = '';
          settleInputDir();
          fileError.hidden = true;
          sync();
          run();
          input.focus();
        },
      },
      tc('clear'),
    );
    const fileBtn = h('button', { type: 'button', class: 'btn', dataset: { action: 'file' }, onclick: () => picker.click() }, icon(ICONS.file, { size: 18 }), h('span', null, t('chooseFile')));
    // Dragging a file is a mouse thing; on a touch screen the hint would only be noise.
    const canDrag = window.matchMedia('(pointer: fine)').matches;
    const dropHint = h('p', { class: 'note', dataset: { role: 'drop-hint' } }, t('dropHint', { limit: megabytes(MAX_FILE_MEGABYTES) }));

    const inputPanel = h(
      'section',
      { class: 'panel stack', dataset: { role: 'input-panel' } },
      inputField,
      fileField,
      h('div', { class: 'btn-row' }, clearBtn, fileBtn, picker),
      fileError,
      dropHint,
    );

    // --------------------------------------------------------- result ----

    const output = h('textarea', {
      class: 'textarea',
      id: nextId('enc-output'),
      rows,
      dir: boxDir(''),
      readonly: true,
      spellcheck: 'false',
      placeholder: t('outputPlaceholder'),
      dataset: { role: 'output' },
      style: { background: 'var(--sunken)' },
    });
    const outputLabel = h('label', { class: 'result__label', id: nextId('enc-result'), for: output.id, dataset: { role: 'out-label' } });

    // A hash is one short value: it gets the marker, like every answer on the site.
    const hashValue = h('span', {
      class: 'result__value result__value--small mono',
      dataset: { role: 'hash' },
      style: { display: 'inline', boxDecorationBreak: 'clone', webkitBoxDecorationBreak: 'clone', fontWeight: '700', letterSpacing: '0', lineHeight: '1.6' },
    });
    // Before there is a hash, the box says what will appear in it (in the
    // reader's own direction, although the box itself is left-to-right).
    const hashHint = h('span', { dir: 'auto', translate: 'yes', style: { display: 'block', fontFamily: 'var(--font)', color: 'var(--ink-soft)', textAlign: 'start', userSelect: 'none', webkitUserSelect: 'none' } }, t('outputPlaceholder'));
    const hashBox = h('div', { class: 'output ltr', role: 'group', 'aria-labelledby': outputLabel.id, translate: 'no', hidden: true }, hashValue, hashHint);

    const errorEl = h('p', { class: 'error', id: nextId('enc-error'), hidden: true, dataset: { role: 'error' } });
    const notesEl = h('div', { class: 'stack stack--tight', hidden: true, dataset: { role: 'notes' } });
    const outputSize = h('p', { class: 'field__hint', dataset: { role: 'out-size' } });
    // Screen readers hear one short line after typing pauses, not every keystroke.
    const status = h('p', { class: 'visually-hidden', role: 'status' });

    const copyBtn = copyButton(() => current.output, { label: t('copyResult') });
    copyBtn.className = 'btn btn--primary';
    copyBtn.dataset.action = 'copy';
    const swapBtn = h(
      'button',
      { type: 'button', class: 'btn', title: t('swapHint'), dataset: { action: 'swap' }, onclick: () => swap() },
      icon(ICONS.swap, { size: 18 }),
      h('span', null, tc('swap')),
    );
    const downloadBtn = h(
      'button',
      { type: 'button', class: 'btn', hidden: true, dataset: { action: 'download' }, onclick: () => download() },
      icon(ICONS.download, { size: 18 }),
      h('span', null, t('downloadFile')),
    );

    const resultPanel = h(
      'section',
      { class: 'panel stack', dataset: { role: 'result-panel' } },
      h('div', { class: 'result', style: { gap: '0.375rem' } }, outputLabel, output, hashBox, outputSize),
      errorEl,
      notesEl,
      h('div', { class: 'btn-row' }, copyBtn, swapBtn, downloadBtn),
      status,
    );

    // ------------------------------------------------------- behaviour ----

    // Code is shown in the monospace font, but a placeholder is a sentence in
    // the reader's language: Arabic or Hindi in a monospace font is spaced out
    // and hard to read, so the font changes only once there is code in the box.
    function codeFont(box, code) {
      box.classList.toggle('mono', code && box.value !== '');
    }

    // Show the controls that belong to the current view, and name things for it.
    function sync() {
      const current_ = view();
      const hash = current_ === 'hash';
      const decoding = !hash && opts.direction === 'decode';
      if (memory.file && current_ !== 'base64/encode') memory.file = null;
      const file = memory.file;

      about.textContent = t(FORMAT_ABOUT[opts.format]);
      directionPicker.hidden = hash;
      algorithmPicker.hidden = !hash;

      inputLabel.textContent = t(hash ? 'inputHash' : decoding ? 'inputDecode' : 'inputEncode');
      input.placeholder = t(decoding ? 'placeholderDecode' : 'placeholderEncode');
      codeFont(input, decoding);
      inputField.hidden = Boolean(file);
      fileField.hidden = !file;
      if (file) {
        fileName.textContent = file.name;
        fileSize.textContent = t('sizeBytes', { bytes: fmt.number(file.bytes.length) });
      }

      let any = false;
      for (const key of FLAGS) {
        const visible = OPTION_VIEWS[key] === current_ && (key !== 'dataUri' || Boolean(file));
        checks[key].row.hidden = !visible;
        any = any || visible;
      }
      optionsPanel.hidden = !any;
      // Inside a data: URI only standard, padded Base64 is valid.
      const fixedAlphabet = Boolean(file) && opts.dataUri;
      checks.urlSafe.box.disabled = fixedAlphabet;
      checks.noPadding.box.disabled = fixedAlphabet;

      const canTakeFile = current_ === 'base64/encode';
      fileBtn.hidden = !canTakeFile;
      dropHint.hidden = !canTakeFile || !canDrag;
      if (!canTakeFile) fileError.hidden = true;

      output.hidden = hash;
      codeFont(output, !decoding);
      hashBox.hidden = !hash;
      swapBtn.hidden = hash;
      balanceSwitches();
    }

    // On a phone the six formats do not fit on one line. Left to themselves
    // they wrap as 5 + 1, one choice alone on a row (Hindi at 390 px); when a
    // switch wraps, every row gets the same number of choices (3 + 3) instead.
    const SWITCH_GAP = '0.25rem'; // .segmented's gap in base.css
    function balance(group) {
      if (group.hidden) return;
      const labels = Array.from(group.querySelectorAll('.segmented__label'));
      const lineCount = () => new Set(labels.map((label) => label.offsetTop)).size;
      for (const label of labels) label.style.flexBasis = '';
      let lines = lineCount();
      // A word too long for an even share pushes a choice down a line; then
      // share out again over the extra line.
      while (lines > 1 && lines < labels.length) {
        const perLine = Math.ceil(labels.length / lines);
        for (const label of labels) label.style.flexBasis = `calc((100% - ${perLine - 1} * ${SWITCH_GAP}) / ${perLine})`;
        const now = lineCount();
        if (now <= lines) return;
        lines = now;
      }
    }
    function balanceSwitches() {
      if (!alive || !root.isConnected) return;
      balance(formatPicker);
      balance(algorithmPicker);
    }
    // Turning the phone or enlarging the text changes how the switches wrap.
    const switchRow = h('div', { class: 'row' }, formatPicker, directionPicker, algorithmPicker);
    let laidOutFor = '';
    let balanceFrame = 0;
    const resizeWatch =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => {
            const room = `${switchRow.clientWidth} ${getComputedStyle(document.documentElement).fontSize}`;
            if (room === laidOutFor) return;
            laidOutFor = room;
            // On the next frame, so the observer is not answering its own change.
            cancelAnimationFrame(balanceFrame);
            balanceFrame = requestAnimationFrame(balanceSwitches);
          })
        : null;

    function changed(...keys) {
      save(keys);
      sync();
      run();
    }

    function show({ output: text = '', bytes = null, binary = false, notes = [], error = '', invalid = false, quiet = false }) {
      current = { output: text, bytes, binary };
      const hash = opts.format === 'hash';
      const cut = !hash && text.length > DISPLAY_LIMIT;
      const visible = cut ? head(text, DISPLAY_LIMIT) : text;
      if (hash) {
        hashValue.textContent = text;
        hashValue.hidden = text === '';
        hashHint.hidden = text !== '';
      } else if (output.value !== visible) {
        setDir(output, boxDir(visible));
        output.value = visible;
        codeFont(output, opts.direction !== 'decode');
      }

      outputLabel.textContent = hash ? t('outHash', { algorithm: opts.algorithm }) : binary ? t('outBytes') : t(opts.direction === 'decode' ? 'outDecoded' : 'outEncoded');

      errorEl.hidden = !error;
      errorEl.textContent = error;
      const describedBy = [inputSize.id];
      if (error && invalid) {
        input.setAttribute('aria-invalid', 'true');
        describedBy.push(errorEl.id);
      } else input.removeAttribute('aria-invalid');
      input.setAttribute('aria-describedby', describedBy.join(' '));

      const lines = notes.map((note) => say(note.key, note.vars));
      if (cut) lines.push(say('noteTruncated', { shown: visible.length, total: text.length }));
      clear(notesEl).append(...lines.map((line) => h('p', { class: 'note' }, line)));
      notesEl.hidden = lines.length === 0;

      const source = input.value;
      if (!memory.file) {
        const size = measure(source, ctx.locale);
        inputSize.textContent = t('size', { chars: fmt.number(size.chars), bytes: fmt.number(size.bytes) });
      }
      if (hash || (!text && !bytes)) outputSize.textContent = '';
      else if (binary) outputSize.textContent = t('sizeBytes', { bytes: fmt.number(bytes.length) });
      else {
        const size = measure(text, ctx.locale);
        outputSize.textContent = t('size', { chars: fmt.number(size.chars), bytes: fmt.number(size.bytes) });
      }
      outputSize.hidden = outputSize.textContent === '';

      clearBtn.disabled = source === '' && !memory.file;
      copyBtn.disabled = text === '';
      swapBtn.disabled = text === '' || binary;
      downloadBtn.hidden = !(bytes && bytes.length) && !cut;

      clearTimeout(announceTimer);
      if (!quiet) {
        const spoken = error || (text ? [outputLabel.textContent, outputSize.textContent].filter(Boolean).join('. ') : '');
        announceTimer = setTimeout(() => {
          if (alive) status.textContent = spoken;
        }, 800);
      }
    }

    function run({ quiet = false } = {}) {
      clearTimeout(timer);
      job += 1;
      const mine = job;
      const text = input.value;
      memory.input = text;

      if (opts.format === 'hash') {
        if (text === '') {
          show({ quiet });
          return;
        }
        const notes = [];
        if (hasLoneSurrogate(text)) notes.push({ key: 'noteSurrogate' });
        if (WEAK_HASHES.includes(opts.algorithm)) notes.push({ key: 'noteWeakHash', vars: { algorithm: opts.algorithm } });
        hashHex(opts.algorithm, utf8Encode(text)).then(
          (digest) => {
            if (alive && mine === job) show({ output: digest, notes, quiet });
          },
          (err) => {
            if (!alive || mine !== job) return;
            if (!(err instanceof CodecError)) throw err;
            show({ error: say(err.code, err.detail), quiet });
          },
        );
        return;
      }

      try {
        const file = memory.file;
        const result = file ? convert(file.bytes, opts, { mime: file.type }) : convert(text, opts);
        show({ ...result, quiet });
      } catch (err) {
        if (!(err instanceof CodecError)) throw err;
        show({ error: say(err.code, err.detail), invalid: true, quiet });
      }
    }

    // The browser lays a paste out before it tells anyone, so the direction of
    // a long text has to be settled while the paste is still on its way in.
    let longDir = '';
    function settleInputDir() {
      const value = input.value;
      const dir = boxDir(value);
      setDir(input, dir);
      codeFont(input, view() !== 'hash' && opts.direction === 'decode');
      if (value.length > AUTO_DIR_LIMIT) longDir = dir;
    }
    settleInputDir();
    input.addEventListener('beforeinput', (event) => {
      // A long text already has its fixed direction; an empty box has the page's.
      if (input.getAttribute('dir') !== 'auto' && input.value !== '') return;
      const added = typeof event.data === 'string' ? event.data : '';
      const value = input.value;
      if (value.length + added.length > AUTO_DIR_LIMIT) {
        setDir(input, textDirection(value.slice(0, input.selectionStart), added, value.slice(input.selectionEnd)));
      } else if (longDir && event.inputType.startsWith('history')) {
        // Undo can bring a long text back, and does not say how long.
        setDir(input, longDir);
      }
    });

    function typed() {
      // Kept at once, not when the conversion runs: a change of language in
      // the pause before a long text is converted must not lose the last keys.
      memory.input = input.value;
      settleInputDir();
      // Short text converts on every keystroke; a pasted megabyte waits for a pause.
      if (input.value.length <= INSTANT_LIMIT) run();
      else {
        clearTimeout(timer);
        timer = setTimeout(run, 250);
      }
    }
    input.addEventListener('input', typed);

    // Chromium's own paste takes time that grows with the square of the length
    // once the text needs more than one font (Japanese, Arabic, emoji): half a
    // minute for a megabyte. Putting a long paste in place here takes a second.
    // The price is that Ctrl+Z does not take such a paste back; Clear does.
    // Long Latin text (Base64, hex, an encoded address) the browser pastes
    // quickly, so that is left to it and can be undone as usual.
    input.addEventListener('paste', (event) => {
      const copied = event.clipboardData ? event.clipboardData.getData('text/plain') : '';
      if (copied.length <= AUTO_DIR_LIMIT || !/[^\x00-\xff]/.test(copied)) return;
      event.preventDefault();
      // A text box holds line feeds only, as after any paste.
      const pasted = copied.replace(/\r\n?/g, '\n');
      const value = input.value;
      const start = input.selectionStart;
      const end = input.selectionEnd;
      setDir(input, textDirection(value.slice(0, start), pasted, value.slice(end)));
      input.setRangeText(pasted, start, end, 'end');
      typed();
    });

    function swap() {
      if (opts.format === 'hash' || current.output === '' || current.binary) return;
      memory.file = null;
      setDir(input, boxDir(current.output));
      input.value = current.output;
      settleInputDir();
      opts.direction = opts.direction === 'decode' ? 'encode' : 'decode';
      choose(directionPicker, opts.direction);
      changed('direction');
    }

    function download() {
      let blob;
      let name;
      if (current.bytes && current.bytes.length) {
        const kind = sniffType(current.bytes, !current.binary);
        blob = new Blob([current.bytes], { type: kind.mime });
        name = `decoded.${kind.extension}`;
      } else if (current.output) {
        blob = new Blob([current.output], { type: 'text/plain;charset=utf-8' });
        name = opts.direction === 'decode' ? 'decoded.txt' : 'encoded.txt';
      } else return;
      const url = URL.createObjectURL(blob);
      const link = h('a', { href: url, download: name, hidden: true });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }

    function fileProblem(message) {
      fileError.textContent = message;
      fileError.hidden = false;
    }

    async function take(file) {
      fileError.hidden = true;
      if (file.size > MAX_FILE_BYTES) {
        // In decimal megabytes, so the size of any file refused is above 5 (5.2 at least).
        fileProblem(t('errFileTooBig', { size: megabytes(file.size / 1e6), limit: megabytes(MAX_FILE_MEGABYTES) }));
        return;
      }
      let bytes;
      try {
        bytes = new Uint8Array(await readFile(file));
      } catch {
        if (alive) fileProblem(t('errFileRead'));
        return;
      }
      if (!alive) return;
      memory.file = { name: file.name, type: file.type, bytes };
      opts.format = 'base64';
      opts.direction = 'encode';
      choose(formatPicker, 'base64');
      choose(directionPicker, 'encode');
      changed('format', 'direction');
    }

    // A file can be dropped on the input from any view; it switches to Base64.
    const carriesFiles = (event) => Boolean(event.dataTransfer) && Array.from(event.dataTransfer.types || []).includes('Files');
    const dropTarget = (on) => {
      inputPanel.style.outline = on ? '3px dashed var(--blue)' : '';
      inputPanel.style.outlineOffset = on ? '-3px' : '';
    };
    inputPanel.addEventListener('dragover', (event) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      dropTarget(true);
    });
    inputPanel.addEventListener('dragleave', (event) => {
      if (!inputPanel.contains(event.relatedTarget)) dropTarget(false);
    });
    inputPanel.addEventListener('drop', (event) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      dropTarget(false);
      const file = event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) take(file);
    });

    root.append(
      h(
        'div',
        { class: 'stack' },
        switchRow,
        // Two columns at most: input beside result, options underneath. On a
        // phone the order is input, result, options, so the answer stays close.
        h('div', { class: 'tool-grid', style: { gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 26rem), 1fr))' } }, inputPanel, resultPanel, optionsPanel),
        h('div', { class: 'stack stack--tight' }, about, h('p', { class: 'note' }, t('privacyHint'))),
      ),
    );
    sync();
    run({ quiet: true });
    if (resizeWatch) resizeWatch.observe(switchRow);

    return () => {
      alive = false;
      clearTimeout(timer);
      clearTimeout(announceTimer);
      cancelAnimationFrame(balanceFrame);
      if (resizeWatch) resizeWatch.disconnect();
      // A language change mounts the tool again at the same address; anything
      // else means the person has left, so forget what they typed.
      let here = '';
      try {
        here = decodeURIComponent(location.hash);
      } catch {
        /* a malformed address is not this tool */
      }
      if (!/^#\/?encoder(?:[/?]|$)/.test(here)) memory = null;
    };
  },
};

// ------------------------------------------------- HTML entity table ----

// The names that also work without a semicolon (HTML 4's Latin-1 set, mostly).
const LEGACY_ENTITIES = [
  'AElig AMP Aacute Acirc Agrave Aring Atilde Auml COPY Ccedil ETH Eacute Ecirc Egrave Euml GT Iacute Icirc Igrave',
  'Iuml LT Ntilde Oacute Ocirc Ograve Oslash Otilde Ouml QUOT REG THORN Uacute Ucirc Ugrave Uuml Yacute aacute',
  'acirc acute aelig agrave amp aring atilde auml brvbar ccedil cedil cent copy curren deg divide eacute ecirc',
  'egrave eth euml frac12 frac14 frac34 gt iacute icirc iexcl igrave iquest iuml laquo lt macr micro middot nbsp',
  'not ntilde oacute ocirc ograve ordf ordm oslash otilde ouml para plusmn pound quot raquo reg sect shy sup1 sup2',
  'sup3 szlig thorn times uacute ucirc ugrave uml uuml yacute yen yuml',
].join(' ');

// Every named character reference in the HTML Standard (2125 names), grouped
// by the text it stands for: "codepoint[+codepoint]:name,name". Kept as
// ASCII-only text so no editor or formatter can quietly change a character.
const ENTITY_DATA = `
9:Tab a:NewLine 21:excl 22:QUOT,quot 23:num 24:dollar 25:percnt 26:AMP,amp 27:apos 28:lpar 29:rpar 2a:ast,midast
2b:plus 2c:comma 2e:period 2f:sol 3a:colon 3b:semi 3c:LT,lt 3c+20d2:nvlt 3d:equals 3d+20e5:bne 3e:GT,gt 3e+20d2:nvgt
3f:quest 40:commat 5b:lbrack,lsqb 5c:bsol 5d:rbrack,rsqb 5e:Hat 5f:UnderBar,lowbar 60:DiacriticalGrave,grave
66+6a:fjlig 7b:lbrace,lcub 7c:VerticalLine,verbar,vert 7d:rbrace,rcub a0:NonBreakingSpace,nbsp a1:iexcl a2:cent
a3:pound a4:curren a5:yen a6:brvbar a7:sect a8:Dot,DoubleDot,die,uml a9:COPY,copy aa:ordf ab:laquo ac:not ad:shy
ae:REG,circledR,reg af:macr,strns b0:deg b1:PlusMinus,plusmn,pm b2:sup2 b3:sup3 b4:DiacriticalAcute,acute b5:micro
b6:para b7:CenterDot,centerdot,middot b8:Cedilla,cedil b9:sup1 ba:ordm bb:raquo bc:frac14 bd:frac12,half be:frac34
bf:iquest c0:Agrave c1:Aacute c2:Acirc c3:Atilde c4:Auml c5:Aring,angst c6:AElig c7:Ccedil c8:Egrave c9:Eacute
ca:Ecirc cb:Euml cc:Igrave cd:Iacute ce:Icirc cf:Iuml d0:ETH d1:Ntilde d2:Ograve d3:Oacute d4:Ocirc d5:Otilde d6:Ouml
d7:times d8:Oslash d9:Ugrave da:Uacute db:Ucirc dc:Uuml dd:Yacute de:THORN df:szlig e0:agrave e1:aacute e2:acirc
e3:atilde e4:auml e5:aring e6:aelig e7:ccedil e8:egrave e9:eacute ea:ecirc eb:euml ec:igrave ed:iacute ee:icirc
ef:iuml f0:eth f1:ntilde f2:ograve f3:oacute f4:ocirc f5:otilde f6:ouml f7:div,divide f8:oslash f9:ugrave fa:uacute
fb:ucirc fc:uuml fd:yacute fe:thorn ff:yuml 100:Amacr 101:amacr 102:Abreve 103:abreve 104:Aogon 105:aogon 106:Cacute
107:cacute 108:Ccirc 109:ccirc 10a:Cdot 10b:cdot 10c:Ccaron 10d:ccaron 10e:Dcaron 10f:dcaron 110:Dstrok 111:dstrok
112:Emacr 113:emacr 116:Edot 117:edot 118:Eogon 119:eogon 11a:Ecaron 11b:ecaron 11c:Gcirc 11d:gcirc 11e:Gbreve
11f:gbreve 120:Gdot 121:gdot 122:Gcedil 124:Hcirc 125:hcirc 126:Hstrok 127:hstrok 128:Itilde 129:itilde 12a:Imacr
12b:imacr 12e:Iogon 12f:iogon 130:Idot 131:imath,inodot 132:IJlig 133:ijlig 134:Jcirc 135:jcirc 136:Kcedil 137:kcedil
138:kgreen 139:Lacute 13a:lacute 13b:Lcedil 13c:lcedil 13d:Lcaron 13e:lcaron 13f:Lmidot 140:lmidot 141:Lstrok
142:lstrok 143:Nacute 144:nacute 145:Ncedil 146:ncedil 147:Ncaron 148:ncaron 149:napos 14a:ENG 14b:eng 14c:Omacr
14d:omacr 150:Odblac 151:odblac 152:OElig 153:oelig 154:Racute 155:racute 156:Rcedil 157:rcedil 158:Rcaron 159:rcaron
15a:Sacute 15b:sacute 15c:Scirc 15d:scirc 15e:Scedil 15f:scedil 160:Scaron 161:scaron 162:Tcedil 163:tcedil 164:Tcaron
165:tcaron 166:Tstrok 167:tstrok 168:Utilde 169:utilde 16a:Umacr 16b:umacr 16c:Ubreve 16d:ubreve 16e:Uring 16f:uring
170:Udblac 171:udblac 172:Uogon 173:uogon 174:Wcirc 175:wcirc 176:Ycirc 177:ycirc 178:Yuml 179:Zacute 17a:zacute
17b:Zdot 17c:zdot 17d:Zcaron 17e:zcaron 192:fnof 1b5:imped 1f5:gacute 237:jmath 2c6:circ 2c7:Hacek,caron
2d8:Breve,breve 2d9:DiacriticalDot,dot 2da:ring 2db:ogon 2dc:DiacriticalTilde,tilde 2dd:DiacriticalDoubleAcute,dblac
311:DownBreve 391:Alpha 392:Beta 393:Gamma 394:Delta 395:Epsilon 396:Zeta 397:Eta 398:Theta 399:Iota 39a:Kappa
39b:Lambda 39c:Mu 39d:Nu 39e:Xi 39f:Omicron 3a0:Pi 3a1:Rho 3a3:Sigma 3a4:Tau 3a5:Upsilon 3a6:Phi 3a7:Chi 3a8:Psi
3a9:Omega,ohm 3b1:alpha 3b2:beta 3b3:gamma 3b4:delta 3b5:epsi,epsilon 3b6:zeta 3b7:eta 3b8:theta 3b9:iota 3ba:kappa
3bb:lambda 3bc:mu 3bd:nu 3be:xi 3bf:omicron 3c0:pi 3c1:rho 3c2:sigmaf,sigmav,varsigma 3c3:sigma 3c4:tau
3c5:upsi,upsilon 3c6:phi 3c7:chi 3c8:psi 3c9:omega 3d1:thetasym,thetav,vartheta 3d2:Upsi,upsih
3d5:phiv,straightphi,varphi 3d6:piv,varpi 3dc:Gammad 3dd:digamma,gammad 3f0:kappav,varkappa 3f1:rhov,varrho
3f5:epsiv,straightepsilon,varepsilon 3f6:backepsilon,bepsi 401:IOcy 402:DJcy 403:GJcy 404:Jukcy 405:DScy 406:Iukcy
407:YIcy 408:Jsercy 409:LJcy 40a:NJcy 40b:TSHcy 40c:KJcy 40e:Ubrcy 40f:DZcy 410:Acy 411:Bcy 412:Vcy 413:Gcy 414:Dcy
415:IEcy 416:ZHcy 417:Zcy 418:Icy 419:Jcy 41a:Kcy 41b:Lcy 41c:Mcy 41d:Ncy 41e:Ocy 41f:Pcy 420:Rcy 421:Scy 422:Tcy
423:Ucy 424:Fcy 425:KHcy 426:TScy 427:CHcy 428:SHcy 429:SHCHcy 42a:HARDcy 42b:Ycy 42c:SOFTcy 42d:Ecy 42e:YUcy 42f:YAcy
430:acy 431:bcy 432:vcy 433:gcy 434:dcy 435:iecy 436:zhcy 437:zcy 438:icy 439:jcy 43a:kcy 43b:lcy 43c:mcy 43d:ncy
43e:ocy 43f:pcy 440:rcy 441:scy 442:tcy 443:ucy 444:fcy 445:khcy 446:tscy 447:chcy 448:shcy 449:shchcy 44a:hardcy
44b:ycy 44c:softcy 44d:ecy 44e:yucy 44f:yacy 451:iocy 452:djcy 453:gjcy 454:jukcy 455:dscy 456:iukcy 457:yicy
458:jsercy 459:ljcy 45a:njcy 45b:tshcy 45c:kjcy 45e:ubrcy 45f:dzcy 2002:ensp 2003:emsp 2004:emsp13 2005:emsp14
2007:numsp 2008:puncsp 2009:ThinSpace,thinsp 200a:VeryThinSpace,hairsp
200b:NegativeMediumSpace,NegativeThickSpace,NegativeThinSpace,NegativeVeryThinSpace,ZeroWidthSpace 200c:zwnj 200d:zwj
200e:lrm 200f:rlm 2010:dash,hyphen 2013:ndash 2014:mdash 2015:horbar 2016:Verbar,Vert 2018:OpenCurlyQuote,lsquo
2019:CloseCurlyQuote,rsquo,rsquor 201a:lsquor,sbquo 201c:OpenCurlyDoubleQuote,ldquo
201d:CloseCurlyDoubleQuote,rdquo,rdquor 201e:bdquo,ldquor 2020:dagger 2021:Dagger,ddagger 2022:bull,bullet 2025:nldr
2026:hellip,mldr 2030:permil 2031:pertenk 2032:prime 2033:Prime 2034:tprime 2035:backprime,bprime 2039:lsaquo
203a:rsaquo 203e:OverBar,oline 2041:caret 2043:hybull 2044:frasl 204f:bsemi 2057:qprime 205f:MediumSpace
205f+200a:ThickSpace 2060:NoBreak 2061:ApplyFunction,af 2062:InvisibleTimes,it 2063:InvisibleComma,ic 20ac:euro
20db:TripleDot,tdot 20dc:DotDot 2102:Copf,complexes 2105:incare 210a:gscr 210b:HilbertSpace,Hscr,hamilt
210c:Hfr,Poincareplane 210d:Hopf,quaternions 210e:planckh 210f:hbar,hslash,planck,plankv 2110:Iscr,imagline
2111:Ifr,Im,image,imagpart 2112:Laplacetrf,Lscr,lagran 2113:ell 2115:Nopf,naturals 2116:numero 2117:copysr
2118:weierp,wp 2119:Popf,primes 211a:Qopf,rationals 211b:Rscr,realine 211c:Re,Rfr,real,realpart 211d:Ropf,reals
211e:rx 2122:TRADE,trade 2124:Zopf,integers 2127:mho 2128:Zfr,zeetrf 2129:iiota 212c:Bernoullis,Bscr,bernou
212d:Cayleys,Cfr 212f:escr 2130:Escr,expectation 2131:Fouriertrf,Fscr 2133:Mellintrf,Mscr,phmmat
2134:order,orderof,oscr 2135:alefsym,aleph 2136:beth 2137:gimel 2138:daleth 2145:CapitalDifferentialD,DD
2146:DifferentialD,dd 2147:ExponentialE,ee,exponentiale 2148:ImaginaryI,ii 2153:frac13 2154:frac23 2155:frac15
2156:frac25 2157:frac35 2158:frac45 2159:frac16 215a:frac56 215b:frac18 215c:frac38 215d:frac58 215e:frac78
2190:LeftArrow,ShortLeftArrow,larr,leftarrow,slarr 2191:ShortUpArrow,UpArrow,uarr,uparrow
2192:RightArrow,ShortRightArrow,rarr,rightarrow,srarr 2193:DownArrow,ShortDownArrow,darr,downarrow
2194:LeftRightArrow,harr,leftrightarrow 2195:UpDownArrow,updownarrow,varr 2196:UpperLeftArrow,nwarr,nwarrow
2197:UpperRightArrow,nearr,nearrow 2198:LowerRightArrow,searr,searrow 2199:LowerLeftArrow,swarr,swarrow
219a:nlarr,nleftarrow 219b:nrarr,nrightarrow 219d:rarrw,rightsquigarrow 219d+338:nrarrw 219e:Larr,twoheadleftarrow
219f:Uarr 21a0:Rarr,twoheadrightarrow 21a1:Darr 21a2:larrtl,leftarrowtail 21a3:rarrtl,rightarrowtail
21a4:LeftTeeArrow,mapstoleft 21a5:UpTeeArrow,mapstoup 21a6:RightTeeArrow,map,mapsto 21a7:DownTeeArrow,mapstodown
21a9:hookleftarrow,larrhk 21aa:hookrightarrow,rarrhk 21ab:larrlp,looparrowleft 21ac:looparrowright,rarrlp
21ad:harrw,leftrightsquigarrow 21ae:nharr,nleftrightarrow 21b0:Lsh,lsh 21b1:Rsh,rsh 21b2:ldsh 21b3:rdsh 21b5:crarr
21b6:cularr,curvearrowleft 21b7:curarr,curvearrowright 21ba:circlearrowleft,olarr 21bb:circlearrowright,orarr
21bc:LeftVector,leftharpoonup,lharu 21bd:DownLeftVector,leftharpoondown,lhard 21be:RightUpVector,uharr,upharpoonright
21bf:LeftUpVector,uharl,upharpoonleft 21c0:RightVector,rharu,rightharpoonup
21c1:DownRightVector,rhard,rightharpoondown 21c2:RightDownVector,dharr,downharpoonright
21c3:LeftDownVector,dharl,downharpoonleft 21c4:RightArrowLeftArrow,rightleftarrows,rlarr 21c5:UpArrowDownArrow,udarr
21c6:LeftArrowRightArrow,leftrightarrows,lrarr 21c7:leftleftarrows,llarr 21c8:upuparrows,uuarr
21c9:rightrightarrows,rrarr 21ca:ddarr,downdownarrows 21cb:ReverseEquilibrium,leftrightharpoons,lrhar
21cc:Equilibrium,rightleftharpoons,rlhar 21cd:nLeftarrow,nlArr 21ce:nLeftrightarrow,nhArr 21cf:nRightarrow,nrArr
21d0:DoubleLeftArrow,Leftarrow,lArr 21d1:DoubleUpArrow,Uparrow,uArr 21d2:DoubleRightArrow,Implies,Rightarrow,rArr
21d3:DoubleDownArrow,Downarrow,dArr 21d4:DoubleLeftRightArrow,Leftrightarrow,hArr,iff
21d5:DoubleUpDownArrow,Updownarrow,vArr 21d6:nwArr 21d7:neArr 21d8:seArr 21d9:swArr 21da:Lleftarrow,lAarr
21db:Rrightarrow,rAarr 21dd:zigrarr 21e4:LeftArrowBar,larrb 21e5:RightArrowBar,rarrb 21f5:DownArrowUpArrow,duarr
21fd:loarr 21fe:roarr 21ff:hoarr 2200:ForAll,forall 2201:comp,complement 2202:PartialD,part 2202+338:npart
2203:Exists,exist 2204:NotExists,nexist,nexists 2205:empty,emptyset,emptyv,varnothing 2207:Del,nabla
2208:Element,in,isin,isinv 2209:NotElement,notin,notinva 220b:ReverseElement,SuchThat,ni,niv
220c:NotReverseElement,notni,notniva 220f:Product,prod 2210:Coproduct,coprod 2211:Sum,sum 2212:minus
2213:MinusPlus,mnplus,mp 2214:dotplus,plusdo 2216:Backslash,setminus,setmn,smallsetminus,ssetmn 2217:lowast
2218:SmallCircle,compfn 221a:Sqrt,radic 221d:Proportional,prop,propto,varpropto,vprop 221e:infin 221f:angrt
2220:ang,angle 2220+20d2:nang 2221:angmsd,measuredangle 2222:angsph 2223:VerticalBar,mid,shortmid,smid
2224:NotVerticalBar,nmid,nshortmid,nsmid 2225:DoubleVerticalBar,par,parallel,shortparallel,spar
2226:NotDoubleVerticalBar,npar,nparallel,nshortparallel,nspar 2227:and,wedge 2228:or,vee 2229:cap 2229+fe00:caps
222a:cup 222a+fe00:cups 222b:Integral,int 222c:Int 222d:iiint,tint 222e:ContourIntegral,conint,oint
222f:Conint,DoubleContourIntegral 2230:Cconint 2231:cwint 2232:ClockwiseContourIntegral,cwconint
2233:CounterClockwiseContourIntegral,awconint 2234:Therefore,there4,therefore 2235:Because,becaus,because 2236:ratio
2237:Colon,Proportion 2238:dotminus,minusd 223a:mDDot 223b:homtht 223c:Tilde,sim,thicksim,thksim 223c+20d2:nvsim
223d:backsim,bsim 223d+331:race 223e:ac,mstpos 223e+333:acE 223f:acd 2240:VerticalTilde,wr,wreath 2241:NotTilde,nsim
2242:EqualTilde,eqsim,esim 2242+338:NotEqualTilde,nesim 2243:TildeEqual,sime,simeq 2244:NotTildeEqual,nsime,nsimeq
2245:TildeFullEqual,cong 2246:simne 2247:NotTildeFullEqual,ncong 2248:TildeTilde,ap,approx,asymp,thickapprox,thkap
2249:NotTildeTilde,nap,napprox 224a:ape,approxeq 224b:apid 224b+338:napid 224c:backcong,bcong 224d:CupCap,asympeq
224d+20d2:nvap 224e:Bumpeq,HumpDownHump,bump 224e+338:NotHumpDownHump,nbump 224f:HumpEqual,bumpe,bumpeq
224f+338:NotHumpEqual,nbumpe 2250:DotEqual,doteq,esdot 2250+338:nedot 2251:doteqdot,eDot 2252:efDot,fallingdotseq
2253:erDot,risingdotseq 2254:Assign,colone,coloneq 2255:ecolon,eqcolon 2256:ecir,eqcirc 2257:circeq,cire 2259:wedgeq
225a:veeeq 225c:triangleq,trie 225f:equest,questeq 2260:NotEqual,ne 2261:Congruent,equiv 2261+20e5:bnequiv
2262:NotCongruent,nequiv 2264:le,leq 2264+20d2:nvle 2265:GreaterEqual,ge,geq 2265+20d2:nvge 2266:LessFullEqual,lE,leqq
2266+338:nlE,nleqq 2267:GreaterFullEqual,gE,geqq 2267+338:NotGreaterFullEqual,ngE,ngeqq 2268:lnE,lneqq
2268+fe00:lvertneqq,lvnE 2269:gnE,gneqq 2269+fe00:gvertneqq,gvnE 226a:Lt,NestedLessLess,ll 226a+338:NotLessLess,nLtv
226a+20d2:nLt 226b:Gt,NestedGreaterGreater,gg 226b+338:NotGreaterGreater,nGtv 226b+20d2:nGt 226c:between,twixt
226d:NotCupCap 226e:NotLess,nless,nlt 226f:NotGreater,ngt,ngtr 2270:NotLessEqual,nle,nleq
2271:NotGreaterEqual,nge,ngeq 2272:LessTilde,lesssim,lsim 2273:GreaterTilde,gsim,gtrsim 2274:NotLessTilde,nlsim
2275:NotGreaterTilde,ngsim 2276:LessGreater,lessgtr,lg 2277:GreaterLess,gl,gtrless 2278:NotLessGreater,ntlg
2279:NotGreaterLess,ntgl 227a:Precedes,pr,prec 227b:Succeeds,sc,succ 227c:PrecedesSlantEqual,prcue,preccurlyeq
227d:SucceedsSlantEqual,sccue,succcurlyeq 227e:PrecedesTilde,precsim,prsim 227f:SucceedsTilde,scsim,succsim
227f+338:NotSucceedsTilde 2280:NotPrecedes,npr,nprec 2281:NotSucceeds,nsc,nsucc 2282:sub,subset
2282+20d2:NotSubset,nsubset,vnsub 2283:Superset,sup,supset 2283+20d2:NotSuperset,nsupset,vnsup 2284:nsub 2285:nsup
2286:SubsetEqual,sube,subseteq 2287:SupersetEqual,supe,supseteq 2288:NotSubsetEqual,nsube,nsubseteq
2289:NotSupersetEqual,nsupe,nsupseteq 228a:subne,subsetneq 228a+fe00:varsubsetneq,vsubne 228b:supne,supsetneq
228b+fe00:varsupsetneq,vsupne 228d:cupdot 228e:UnionPlus,uplus 228f:SquareSubset,sqsub,sqsubset
228f+338:NotSquareSubset 2290:SquareSuperset,sqsup,sqsupset 2290+338:NotSquareSuperset
2291:SquareSubsetEqual,sqsube,sqsubseteq 2292:SquareSupersetEqual,sqsupe,sqsupseteq 2293:SquareIntersection,sqcap
2293+fe00:sqcaps 2294:SquareUnion,sqcup 2294+fe00:sqcups 2295:CirclePlus,oplus 2296:CircleMinus,ominus
2297:CircleTimes,otimes 2298:osol 2299:CircleDot,odot 229a:circledcirc,ocir 229b:circledast,oast
229d:circleddash,odash 229e:boxplus,plusb 229f:boxminus,minusb 22a0:boxtimes,timesb 22a1:dotsquare,sdotb
22a2:RightTee,vdash 22a3:LeftTee,dashv 22a4:DownTee,top 22a5:UpTee,bot,bottom,perp 22a7:models
22a8:DoubleRightTee,vDash 22a9:Vdash 22aa:Vvdash 22ab:VDash 22ac:nvdash 22ad:nvDash 22ae:nVdash 22af:nVDash
22b0:prurel 22b2:LeftTriangle,vartriangleleft,vltri 22b3:RightTriangle,vartriangleright,vrtri
22b4:LeftTriangleEqual,ltrie,trianglelefteq 22b4+20d2:nvltrie 22b5:RightTriangleEqual,rtrie,trianglerighteq
22b5+20d2:nvrtrie 22b6:origof 22b7:imof 22b8:multimap,mumap 22b9:hercon 22ba:intcal,intercal 22bb:veebar 22bd:barvee
22be:angrtvb 22bf:lrtri 22c0:Wedge,bigwedge,xwedge 22c1:Vee,bigvee,xvee 22c2:Intersection,bigcap,xcap
22c3:Union,bigcup,xcup 22c4:Diamond,diam,diamond 22c5:sdot 22c6:Star,sstarf 22c7:divideontimes,divonx 22c8:bowtie
22c9:ltimes 22ca:rtimes 22cb:leftthreetimes,lthree 22cc:rightthreetimes,rthree 22cd:backsimeq,bsime
22ce:curlyvee,cuvee 22cf:curlywedge,cuwed 22d0:Sub,Subset 22d1:Sup,Supset 22d2:Cap 22d3:Cup 22d4:fork,pitchfork
22d5:epar 22d6:lessdot,ltdot 22d7:gtdot,gtrdot 22d8:Ll 22d8+338:nLl 22d9:Gg,ggg 22d9+338:nGg
22da:LessEqualGreater,leg,lesseqgtr 22da+fe00:lesg 22db:GreaterEqualLess,gel,gtreqless 22db+fe00:gesl
22de:cuepr,curlyeqprec 22df:cuesc,curlyeqsucc 22e0:NotPrecedesSlantEqual,nprcue 22e1:NotSucceedsSlantEqual,nsccue
22e2:NotSquareSubsetEqual,nsqsube 22e3:NotSquareSupersetEqual,nsqsupe 22e6:lnsim 22e7:gnsim 22e8:precnsim,prnsim
22e9:scnsim,succnsim 22ea:NotLeftTriangle,nltri,ntriangleleft 22eb:NotRightTriangle,nrtri,ntriangleright
22ec:NotLeftTriangleEqual,nltrie,ntrianglelefteq 22ed:NotRightTriangleEqual,nrtrie,ntrianglerighteq 22ee:vellip
22ef:ctdot 22f0:utdot 22f1:dtdot 22f2:disin 22f3:isinsv 22f4:isins 22f5:isindot 22f5+338:notindot 22f6:notinvc
22f7:notinvb 22f9:isinE 22f9+338:notinE 22fa:nisd 22fb:xnis 22fc:nis 22fd:notnivc 22fe:notnivb 2305:barwed,barwedge
2306:Barwed,doublebarwedge 2308:LeftCeiling,lceil 2309:RightCeiling,rceil 230a:LeftFloor,lfloor 230b:RightFloor,rfloor
230c:drcrop 230d:dlcrop 230e:urcrop 230f:ulcrop 2310:bnot 2312:profline 2313:profsurf 2315:telrec 2316:target
231c:ulcorn,ulcorner 231d:urcorn,urcorner 231e:dlcorn,llcorner 231f:drcorn,lrcorner 2322:frown,sfrown
2323:smile,ssmile 232d:cylcty 232e:profalar 2336:topbot 233d:ovbar 233f:solbar 237c:angzarr 23b0:lmoust,lmoustache
23b1:rmoust,rmoustache 23b4:OverBracket,tbrk 23b5:UnderBracket,bbrk 23b6:bbrktbrk 23dc:OverParenthesis
23dd:UnderParenthesis 23de:OverBrace 23df:UnderBrace 23e2:trpezium 23e7:elinters 2423:blank 24c8:circledS,oS
2500:HorizontalLine,boxh 2502:boxv 250c:boxdr 2510:boxdl 2514:boxur 2518:boxul 251c:boxvr 2524:boxvl 252c:boxhd
2534:boxhu 253c:boxvh 2550:boxH 2551:boxV 2552:boxdR 2553:boxDr 2554:boxDR 2555:boxdL 2556:boxDl 2557:boxDL 2558:boxuR
2559:boxUr 255a:boxUR 255b:boxuL 255c:boxUl 255d:boxUL 255e:boxvR 255f:boxVr 2560:boxVR 2561:boxvL 2562:boxVl
2563:boxVL 2564:boxHd 2565:boxhD 2566:boxHD 2567:boxHu 2568:boxhU 2569:boxHU 256a:boxvH 256b:boxVh 256c:boxVH
2580:uhblk 2584:lhblk 2588:block 2591:blk14 2592:blk12 2593:blk34 25a1:Square,squ,square
25aa:FilledVerySmallSquare,blacksquare,squarf,squf 25ab:EmptyVerySmallSquare 25ad:rect 25ae:marker 25b1:fltns
25b3:bigtriangleup,xutri 25b4:blacktriangle,utrif 25b5:triangle,utri 25b8:blacktriangleright,rtrif
25b9:rtri,triangleright 25bd:bigtriangledown,xdtri 25be:blacktriangledown,dtrif 25bf:dtri,triangledown
25c2:blacktriangleleft,ltrif 25c3:ltri,triangleleft 25ca:loz,lozenge 25cb:cir 25ec:tridot 25ef:bigcirc,xcirc
25f8:ultri 25f9:urtri 25fa:lltri 25fb:EmptySmallSquare 25fc:FilledSmallSquare 2605:bigstar,starf 2606:star 260e:phone
2640:female 2642:male 2660:spades,spadesuit 2663:clubs,clubsuit 2665:hearts,heartsuit 2666:diamondsuit,diams 266a:sung
266d:flat 266e:natur,natural 266f:sharp 2713:check,checkmark 2717:cross 2720:malt,maltese 2736:sext
2758:VerticalSeparator 2772:lbbrk 2773:rbbrk 27c8:bsolhsub 27c9:suphsol 27e6:LeftDoubleBracket,lobrk
27e7:RightDoubleBracket,robrk 27e8:LeftAngleBracket,lang,langle 27e9:RightAngleBracket,rang,rangle 27ea:Lang 27eb:Rang
27ec:loang 27ed:roang 27f5:LongLeftArrow,longleftarrow,xlarr 27f6:LongRightArrow,longrightarrow,xrarr
27f7:LongLeftRightArrow,longleftrightarrow,xharr 27f8:DoubleLongLeftArrow,Longleftarrow,xlArr
27f9:DoubleLongRightArrow,Longrightarrow,xrArr 27fa:DoubleLongLeftRightArrow,Longleftrightarrow,xhArr
27fc:longmapsto,xmap 27ff:dzigrarr 2902:nvlArr 2903:nvrArr 2904:nvHarr 2905:Map 290c:lbarr 290d:bkarow,rbarr
290e:lBarr 290f:dbkarow,rBarr 2910:RBarr,drbkarow 2911:DDotrahd 2912:UpArrowBar 2913:DownArrowBar 2916:Rarrtl
2919:latail 291a:ratail 291b:lAtail 291c:rAtail 291d:larrfs 291e:rarrfs 291f:larrbfs 2920:rarrbfs 2923:nwarhk
2924:nearhk 2925:hksearow,searhk 2926:hkswarow,swarhk 2927:nwnear 2928:nesear,toea 2929:seswar,tosa 292a:swnwar
2933:rarrc 2933+338:nrarrc 2935:cudarrr 2936:ldca 2937:rdca 2938:cudarrl 2939:larrpl 293c:curarrm 293d:cularrp
2945:rarrpl 2948:harrcir 2949:Uarrocir 294a:lurdshar 294b:ldrushar 294e:LeftRightVector 294f:RightUpDownVector
2950:DownLeftRightVector 2951:LeftUpDownVector 2952:LeftVectorBar 2953:RightVectorBar 2954:RightUpVectorBar
2955:RightDownVectorBar 2956:DownLeftVectorBar 2957:DownRightVectorBar 2958:LeftUpVectorBar 2959:LeftDownVectorBar
295a:LeftTeeVector 295b:RightTeeVector 295c:RightUpTeeVector 295d:RightDownTeeVector 295e:DownLeftTeeVector
295f:DownRightTeeVector 2960:LeftUpTeeVector 2961:LeftDownTeeVector 2962:lHar 2963:uHar 2964:rHar 2965:dHar
2966:luruhar 2967:ldrdhar 2968:ruluhar 2969:rdldhar 296a:lharul 296b:llhard 296c:rharul 296d:lrhard
296e:UpEquilibrium,udhar 296f:ReverseUpEquilibrium,duhar 2970:RoundImplies 2971:erarr 2972:simrarr 2973:larrsim
2974:rarrsim 2975:rarrap 2976:ltlarr 2978:gtrarr 2979:subrarr 297b:suplarr 297c:lfisht 297d:rfisht 297e:ufisht
297f:dfisht 2985:lopar 2986:ropar 298b:lbrke 298c:rbrke 298d:lbrkslu 298e:rbrksld 298f:lbrksld 2990:rbrkslu 2991:langd
2992:rangd 2993:lparlt 2994:rpargt 2995:gtlPar 2996:ltrPar 299a:vzigzag 299c:vangrt 299d:angrtvbd 29a4:ange 29a5:range
29a6:dwangle 29a7:uwangle 29a8:angmsdaa 29a9:angmsdab 29aa:angmsdac 29ab:angmsdad 29ac:angmsdae 29ad:angmsdaf
29ae:angmsdag 29af:angmsdah 29b0:bemptyv 29b1:demptyv 29b2:cemptyv 29b3:raemptyv 29b4:laemptyv 29b5:ohbar 29b6:omid
29b7:opar 29b9:operp 29bb:olcross 29bc:odsold 29be:olcir 29bf:ofcir 29c0:olt 29c1:ogt 29c2:cirscir 29c3:cirE 29c4:solb
29c5:bsolb 29c9:boxbox 29cd:trisb 29ce:rtriltri 29cf:LeftTriangleBar 29cf+338:NotLeftTriangleBar 29d0:RightTriangleBar
29d0+338:NotRightTriangleBar 29dc:iinfin 29dd:infintie 29de:nvinfin 29e3:eparsl 29e4:smeparsl 29e5:eqvparsl
29eb:blacklozenge,lozf 29f4:RuleDelayed 29f6:dsol 2a00:bigodot,xodot 2a01:bigoplus,xoplus 2a02:bigotimes,xotime
2a04:biguplus,xuplus 2a06:bigsqcup,xsqcup 2a0c:iiiint,qint 2a0d:fpartint 2a10:cirfnint 2a11:awint 2a12:rppolint
2a13:scpolint 2a14:npolint 2a15:pointint 2a16:quatint 2a17:intlarhk 2a22:pluscir 2a23:plusacir 2a24:simplus
2a25:plusdu 2a26:plussim 2a27:plustwo 2a29:mcomma 2a2a:minusdu 2a2d:loplus 2a2e:roplus 2a2f:Cross 2a30:timesd
2a31:timesbar 2a33:smashp 2a34:lotimes 2a35:rotimes 2a36:otimesas 2a37:Otimes 2a38:odiv 2a39:triplus 2a3a:triminus
2a3b:tritime 2a3c:intprod,iprod 2a3f:amalg 2a40:capdot 2a42:ncup 2a43:ncap 2a44:capand 2a45:cupor 2a46:cupcap
2a47:capcup 2a48:cupbrcap 2a49:capbrcup 2a4a:cupcup 2a4b:capcap 2a4c:ccups 2a4d:ccaps 2a50:ccupssm 2a53:And 2a54:Or
2a55:andand 2a56:oror 2a57:orslope 2a58:andslope 2a5a:andv 2a5b:orv 2a5c:andd 2a5d:ord 2a5f:wedbar 2a66:sdote
2a6a:simdot 2a6d:congdot 2a6d+338:ncongdot 2a6e:easter 2a6f:apacir 2a70:apE 2a70+338:napE 2a71:eplus 2a72:pluse
2a73:Esim 2a74:Colone 2a75:Equal 2a77:ddotseq,eDDot 2a78:equivDD 2a79:ltcir 2a7a:gtcir 2a7b:ltquest 2a7c:gtquest
2a7d:LessSlantEqual,leqslant,les 2a7d+338:NotLessSlantEqual,nleqslant,nles 2a7e:GreaterSlantEqual,geqslant,ges
2a7e+338:NotGreaterSlantEqual,ngeqslant,nges 2a7f:lesdot 2a80:gesdot 2a81:lesdoto 2a82:gesdoto 2a83:lesdotor
2a84:gesdotol 2a85:lap,lessapprox 2a86:gap,gtrapprox 2a87:lne,lneq 2a88:gne,gneq 2a89:lnap,lnapprox 2a8a:gnap,gnapprox
2a8b:lEg,lesseqqgtr 2a8c:gEl,gtreqqless 2a8d:lsime 2a8e:gsime 2a8f:lsimg 2a90:gsiml 2a91:lgE 2a92:glE 2a93:lesges
2a94:gesles 2a95:els,eqslantless 2a96:egs,eqslantgtr 2a97:elsdot 2a98:egsdot 2a99:el 2a9a:eg 2a9d:siml 2a9e:simg
2a9f:simlE 2aa0:simgE 2aa1:LessLess 2aa1+338:NotNestedLessLess 2aa2:GreaterGreater 2aa2+338:NotNestedGreaterGreater
2aa4:glj 2aa5:gla 2aa6:ltcc 2aa7:gtcc 2aa8:lescc 2aa9:gescc 2aaa:smt 2aab:lat 2aac:smte 2aac+fe00:smtes 2aad:late
2aad+fe00:lates 2aae:bumpE 2aaf:PrecedesEqual,pre,preceq 2aaf+338:NotPrecedesEqual,npre,npreceq
2ab0:SucceedsEqual,sce,succeq 2ab0+338:NotSucceedsEqual,nsce,nsucceq 2ab3:prE 2ab4:scE 2ab5:precneqq,prnE
2ab6:scnE,succneqq 2ab7:prap,precapprox 2ab8:scap,succapprox 2ab9:precnapprox,prnap 2aba:scnap,succnapprox 2abb:Pr
2abc:Sc 2abd:subdot 2abe:supdot 2abf:subplus 2ac0:supplus 2ac1:submult 2ac2:supmult 2ac3:subedot 2ac4:supedot
2ac5:subE,subseteqq 2ac5+338:nsubE,nsubseteqq 2ac6:supE,supseteqq 2ac6+338:nsupE,nsupseteqq 2ac7:subsim 2ac8:supsim
2acb:subnE,subsetneqq 2acb+fe00:varsubsetneqq,vsubnE 2acc:supnE,supsetneqq 2acc+fe00:varsupsetneqq,vsupnE 2acf:csub
2ad0:csup 2ad1:csube 2ad2:csupe 2ad3:subsup 2ad4:supsub 2ad5:subsub 2ad6:supsup 2ad7:suphsub 2ad8:supdsub 2ad9:forkv
2ada:topfork 2adb:mlcp 2ae4:Dashv,DoubleLeftTee 2ae6:Vdashl 2ae7:Barv 2ae8:vBar 2ae9:vBarv 2aeb:Vbar 2aec:Not
2aed:bNot 2aee:rnmid 2aef:cirmid 2af0:midcir 2af1:topcir 2af2:nhpar 2af3:parsim 2afd:parsl 2afd+20e5:nparsl fb00:fflig
fb01:filig fb02:fllig fb03:ffilig fb04:ffllig 1d49c:Ascr 1d49e:Cscr 1d49f:Dscr 1d4a2:Gscr 1d4a5:Jscr 1d4a6:Kscr
1d4a9:Nscr 1d4aa:Oscr 1d4ab:Pscr 1d4ac:Qscr 1d4ae:Sscr 1d4af:Tscr 1d4b0:Uscr 1d4b1:Vscr 1d4b2:Wscr 1d4b3:Xscr
1d4b4:Yscr 1d4b5:Zscr 1d4b6:ascr 1d4b7:bscr 1d4b8:cscr 1d4b9:dscr 1d4bb:fscr 1d4bd:hscr 1d4be:iscr 1d4bf:jscr
1d4c0:kscr 1d4c1:lscr 1d4c2:mscr 1d4c3:nscr 1d4c5:pscr 1d4c6:qscr 1d4c7:rscr 1d4c8:sscr 1d4c9:tscr 1d4ca:uscr
1d4cb:vscr 1d4cc:wscr 1d4cd:xscr 1d4ce:yscr 1d4cf:zscr 1d504:Afr 1d505:Bfr 1d507:Dfr 1d508:Efr 1d509:Ffr 1d50a:Gfr
1d50d:Jfr 1d50e:Kfr 1d50f:Lfr 1d510:Mfr 1d511:Nfr 1d512:Ofr 1d513:Pfr 1d514:Qfr 1d516:Sfr 1d517:Tfr 1d518:Ufr
1d519:Vfr 1d51a:Wfr 1d51b:Xfr 1d51c:Yfr 1d51e:afr 1d51f:bfr 1d520:cfr 1d521:dfr 1d522:efr 1d523:ffr 1d524:gfr
1d525:hfr 1d526:ifr 1d527:jfr 1d528:kfr 1d529:lfr 1d52a:mfr 1d52b:nfr 1d52c:ofr 1d52d:pfr 1d52e:qfr 1d52f:rfr
1d530:sfr 1d531:tfr 1d532:ufr 1d533:vfr 1d534:wfr 1d535:xfr 1d536:yfr 1d537:zfr 1d538:Aopf 1d539:Bopf 1d53b:Dopf
1d53c:Eopf 1d53d:Fopf 1d53e:Gopf 1d540:Iopf 1d541:Jopf 1d542:Kopf 1d543:Lopf 1d544:Mopf 1d546:Oopf 1d54a:Sopf
1d54b:Topf 1d54c:Uopf 1d54d:Vopf 1d54e:Wopf 1d54f:Xopf 1d550:Yopf 1d552:aopf 1d553:bopf 1d554:copf 1d555:dopf
1d556:eopf 1d557:fopf 1d558:gopf 1d559:hopf 1d55a:iopf 1d55b:jopf 1d55c:kopf 1d55d:lopf 1d55e:mopf 1d55f:nopf
1d560:oopf 1d561:popf 1d562:qopf 1d563:ropf 1d564:sopf 1d565:topf 1d566:uopf 1d567:vopf 1d568:wopf 1d569:xopf
1d56a:yopf 1d56b:zopf
`;
