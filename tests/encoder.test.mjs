import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash, webcrypto } from 'node:crypto';
import { open, LANG_CODES } from './helpers.mjs';
import { checkStrings } from './check-strings.mjs';
import tool, {
  CodecError,
  hasLoneSurrogate,
  utf8Encode,
  utf8Decode,
  bytesToText,
  invalidUtf8At,
  SIMPLE_RANGES,
  measure,
  bytesToBase64,
  dataUriPrefixLength,
  base64ToBytes,
  encodeUrl,
  decodeUrl,
  encodeHtml,
  htmlEntities,
  legacyEntityNames,
  decodeHtml,
  bytesToHex,
  hexToBytes,
  encodeUnicode,
  decodeUnicode,
  HASH_ALGORITHMS,
  WEAK_HASHES,
  md5,
  hashHex,
  FORMATS,
  DEFAULT_OPTIONS,
  sanitizeOptions,
  BINARY_PREVIEW_BYTES,
  convert,
  sniffType,
  MAX_FILE_BYTES,
  DISPLAY_LIMIT,
} from '../tools/encoder/tool.js';
import strings from '../tools/encoder/strings.js';

const ROOT = '#tool-encoder';
const FAMILY = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}'; // one emoji, seven code points
const GRIN = '\u{1F600}';

// A small seeded generator, so a failure can be run again and seen again.
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
const pickInt = (random, max) => Math.floor(random() * max);

function randomBytes(random, length) {
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) bytes[i] = pickInt(random, 256);
  return bytes;
}

// Text that leans on everything the codecs find awkward.
const ALPHABET = [
  ...'abcXYZ019 \t\n',
  ...'%&<>"\'\\;#+=/-_.:,{}',
  ...'\u00e9\u00fc\u00f1\u00df\u0416\u03a9',
  ...'\u65e5\u672c\u8a9e\u3042\uac00',
  ...'\u0645\u0631\u062d\u0628\u0627',
  '\u0928',
  '\u094d',
  '\u0301',
  '\u200d',
  '\ufe0f',
  GRIN,
  '\u{1F1EF}',
  '\u{1F1F5}',
  '\u{1F469}',
  '\u{1F3FD}',
  '\u{10FFFF}',
  '\u0000',
  '\u007f',
  '\u0085',
  '\u2028',
  '\uffff',
  '\r',
  '\\u',
  '\\x',
  '\\U',
  '&#',
  '&amp',
];
function randomText(random, maxLength, { surrogates = false } = {}) {
  const length = pickInt(random, maxLength + 1);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    if (surrogates && random() < 0.03) out += String.fromCharCode(0xd800 + pickInt(random, 0x800));
    else out += ALPHABET[pickInt(random, ALPHABET.length)];
  }
  return out;
}

const bytesOf = (...values) => Uint8Array.from(values);
const sameBytes = (actual, expected, message) => assert.deepEqual(Array.from(actual), Array.from(expected), message);
const asText = (bytes) => Buffer.from(bytes).toString('latin1');

function fails(fn, code, detail) {
  let thrown = null;
  try {
    fn();
  } catch (err) {
    thrown = err;
  }
  assert.ok(thrown instanceof CodecError, `expected a CodecError "${code}", got ${thrown === null ? 'a result' : thrown}`);
  assert.equal(thrown.code, code);
  if (detail) assert.deepEqual(thrown.detail, detail);
  return thrown;
}

// ----------------------------------------------------------------- Base64 ----

const RFC4648 = [
  ['', ''],
  ['f', 'Zg=='],
  ['fo', 'Zm8='],
  ['foo', 'Zm9v'],
  ['foob', 'Zm9vYg=='],
  ['fooba', 'Zm9vYmE='],
  ['foobar', 'Zm9vYmFy'],
];

test('Base64: the RFC 4648 test vectors, in both directions', () => {
  for (const [plain, encoded] of RFC4648) {
    assert.equal(bytesToBase64(utf8Encode(plain)), encoded);
    assert.equal(bytesToBase64(utf8Encode(plain), { padding: false }), encoded.replace(/=+$/, ''));
    assert.equal(asText(base64ToBytes(encoded)), plain);
    assert.equal(asText(base64ToBytes(encoded.replace(/=+$/, ''))), plain, 'padding is optional when decoding');
    assert.equal(convert(plain, { format: 'base64', direction: 'encode' }).output, encoded);
    assert.equal(convert(encoded, { format: 'base64', direction: 'decode' }).output, plain);
  }
});

test('Base64: text is encoded as UTF-8 (Japanese, Arabic, Hindi, Korean, emoji)', () => {
  // Expected values from Python's base64 module.
  const vectors = [
    ['\u65e5\u672c\u8a9e', '5pel5pys6Kqe'],
    ['Hello, \u65e5\u672c\u8a9e', 'SGVsbG8sIOaXpeacrOiqng=='],
    ['\u0645\u0631\u062d\u0628\u0627 \u0628\u0627\u0644\u0639\u0627\u0644\u0645', '2YXYsdit2KjYpyDYqNin2YTYudin2YTZhQ=='],
    ['\u0928\u092e\u0938\u094d\u0924\u0947', '4KSo4KSu4KS44KWN4KSk4KWH'],
    ['\uc548\ub155\ud558\uc138\uc694', '7JWI64WV7ZWY7IS47JqU'],
    [FAMILY, '8J+RqOKAjfCfkanigI3wn5Gn4oCN8J+Rpg=='],
    ['Hello, World!', 'SGVsbG8sIFdvcmxkIQ=='],
  ];
  for (const [plain, encoded] of vectors) {
    const result = convert(plain, { format: 'base64', direction: 'encode' });
    assert.equal(result.output, encoded, plain);
    assert.deepEqual(result.notes, []);
    const back = convert(encoded, { format: 'base64', direction: 'decode' });
    assert.equal(back.output, plain);
    assert.equal(back.binary, false);
    sameBytes(back.bytes, Buffer.from(plain, 'utf8'));
  }
  // The classic mistake: btoa() alone throws on these, or turns them into Latin-1.
  assert.notEqual(convert('\u00e9', { format: 'base64' }).output, '6Q==');
  assert.equal(convert('\u00e9', { format: 'base64' }).output, 'w6k=');
});

test('Base64: URL-safe alphabet and leaving out the padding', () => {
  const plain = 'subjects?_d=1&x>y';
  assert.equal(convert(plain, { format: 'base64' }).output, 'c3ViamVjdHM/X2Q9MSZ4Pnk=');
  assert.equal(convert(plain, { format: 'base64', urlSafe: true }).output, 'c3ViamVjdHM_X2Q9MSZ4Pnk=');
  assert.equal(convert(plain, { format: 'base64', noPadding: true }).output, 'c3ViamVjdHM/X2Q9MSZ4Pnk');
  assert.equal(convert(plain, { format: 'base64', urlSafe: true, noPadding: true }).output, 'c3ViamVjdHM_X2Q9MSZ4Pnk');
  assert.equal(convert(FAMILY, { format: 'base64', urlSafe: true }).output, '8J-RqOKAjfCfkanigI3wn5Gn4oCN8J-Rpg==');

  assert.equal(bytesToBase64(bytesOf(0xfb, 0xff)), '+/8=');
  assert.equal(bytesToBase64(bytesOf(0xfb, 0xff), { urlSafe: true }), '-_8=');
  assert.equal(bytesToBase64(bytesOf(0xfb, 0xff), { urlSafe: true, padding: false }), '-_8');
  assert.equal(bytesToBase64(bytesOf(0xfb, 0xef, 0xbe)), '++++');
  assert.equal(bytesToBase64(bytesOf(0xff, 0xff, 0xff), { urlSafe: true }), '____');
  assert.equal(bytesToBase64(new Uint8Array(0)), '');
});

test('Base64: the decoder takes either alphabet, with or without padding, and ignores white space', () => {
  const hello = Buffer.from('Hello, World!');
  const forms = [
    'SGVsbG8sIFdvcmxkIQ==',
    'SGVsbG8sIFdvcmxkIQ',
    'SGVsbG8sIFdvcmxkIQ=',
    '  SGVsbG8sIFdvcmxkIQ==  ',
    'SGVs bG8s IFdv cmxk IQ==',
    'SGVsbG8s\nIFdvcmxk\nIQ==\n',
    'SGVsbG8s\r\nIFdvcmxk\r\nIQ==\r\n',
    'SGVsbG8s\tIFdvcmxkIQ = =',
    '\ufeffSGVsbG8sIFdvcmxkIQ==', // a byte order mark from a file
    'SGVsbG8s\u00a0IFdvcmxk\u200bIQ==', // no-break and zero-width spaces from a chat or a web page
  ];
  for (const form of forms) sameBytes(base64ToBytes(form), hello, JSON.stringify(form));

  sameBytes(base64ToBytes('+/8='), [0xfb, 0xff]);
  sameBytes(base64ToBytes('-_8='), [0xfb, 0xff]);
  sameBytes(base64ToBytes('-_8'), [0xfb, 0xff]);
  sameBytes(base64ToBytes('+_8'), [0xfb, 0xff], 'even a mix of the two alphabets');
  sameBytes(base64ToBytes(''), []);
  sameBytes(base64ToBytes(' \n '), []);
  sameBytes(base64ToBytes('8J-RqOKAjfCfkanigI3wn5Gn4oCN8J-Rpg'), Buffer.from(FAMILY));

  // MIME style: 76 columns, CRLF line ends (RFC 2045).
  const random = seeded(7);
  const data = randomBytes(random, 1000);
  const mime = Buffer.from(data).toString('base64').replace(/.{76}/g, '$&\r\n');
  assert.ok(mime.includes('\r\n'));
  sameBytes(base64ToBytes(mime), data);
});

test('Base64: bad input is explained, with the character and where it is', () => {
  fails(() => base64ToBytes('SGVsbG8*'), 'errBase64Char', { char: '*', position: 8 });
  fails(() => base64ToBytes('SGVs!bG8='), 'errBase64Char', { char: '!', position: 5 });
  fails(() => base64ToBytes('\u65e5\u672c'), 'errBase64Char', { char: '\u65e5', position: 1 });
  fails(() => base64ToBytes(`QQ${GRIN}*`), 'errBase64Char', { char: GRIN, position: 3 });
  // An emoji before the problem counts as one position, not two.
  fails(() => convert(`${GRIN}`, { format: 'base64', direction: 'decode' }), 'errBase64Char', { char: GRIN, position: 1 });
  // A character nobody can see is named by its code point.
  fails(() => base64ToBytes('QUJD\u0007'), 'errBase64Char', { char: 'U+0007', position: 5 });
  fails(() => base64ToBytes('QUJD\u0301'), 'errBase64Char', { char: 'U+0301', position: 5 });

  fails(() => base64ToBytes('Z'), 'errBase64Length');
  fails(() => base64ToBytes('SGVsb'), 'errBase64Length');
  fails(() => base64ToBytes('SGVsbG8sIFdvcmxkI'), 'errBase64Length');

  fails(() => base64ToBytes('Zg==Zg=='), 'errBase64Padding', { position: 3 });
  fails(() => base64ToBytes('=Zg'), 'errBase64Padding', { position: 1 });
  fails(() => base64ToBytes('SGVs=bG8'), 'errBase64Padding', { position: 5 });

  // Every code thrown has a sentence in every language.
  for (const code of ['errBase64Char', 'errBase64Length', 'errBase64Padding']) for (const lang of LANG_CODES) assert.ok(strings[lang][code]);
});

test('Base64: agrees with Node\u2019s Buffer on random bytes, every option, both ways', () => {
  const random = seeded(4648);
  for (let round = 0; round < 600; round += 1) {
    const bytes = randomBytes(random, pickInt(random, 200));
    const standard = Buffer.from(bytes).toString('base64');
    const url = Buffer.from(bytes).toString('base64url');
    assert.equal(bytesToBase64(bytes), standard);
    assert.equal(bytesToBase64(bytes, { padding: false }), standard.replace(/=+$/, ''));
    assert.equal(bytesToBase64(bytes, { urlSafe: true, padding: false }), url);
    assert.equal(bytesToBase64(bytes, { urlSafe: true }), url + '='.repeat(standard.length - url.length));
    sameBytes(base64ToBytes(standard), bytes);
    sameBytes(base64ToBytes(url), bytes);
  }
});

test('Base64: half of a surrogate pair cannot be written in UTF-8, and the tool says so', () => {
  assert.equal(hasLoneSurrogate('\ud800x'), true);
  assert.equal(hasLoneSurrogate('x\udc00'), true);
  assert.equal(hasLoneSurrogate(`x${GRIN}y`), false, 'a whole pair is fine');
  assert.equal(hasLoneSurrogate(''), false);

  const lone = convert('\ud800x', { format: 'base64' });
  assert.equal(lone.output, '77+9eA==', 'U+FFFD then "x", as Python and Node encode it');
  assert.deepEqual(lone.notes, [{ key: 'noteSurrogate' }]);
  const trailing = convert('x\udfff', { format: 'base64' });
  assert.equal(trailing.output, 'eO+/vQ==');
  assert.deepEqual(trailing.notes, [{ key: 'noteSurrogate' }]);
  assert.deepEqual(convert(GRIN, { format: 'base64' }).notes, []);
  assert.equal(convert(GRIN, { format: 'base64' }).output, '8J+YgA==');
  // The same holds for hex, which also goes through UTF-8.
  assert.equal(convert('\ud800x', { format: 'hex' }).output, 'efbfbd78');
  assert.deepEqual(convert('\ud800x', { format: 'hex' }).notes, [{ key: 'noteSurrogate' }]);
});

test('Base64 decode: bytes that are not UTF-8 text are shown as hex, with a note, never as garbage', () => {
  const jpeg = convert('/9j/4AAQ', { format: 'base64', direction: 'decode' });
  assert.equal(jpeg.output, 'ff d8 ff e0 00 10');
  assert.equal(jpeg.binary, true);
  assert.deepEqual(jpeg.notes, [{ key: 'noteBinary' }]);
  sameBytes(jpeg.bytes, [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

  // Latin-1 "café" is not UTF-8.
  const latin1 = convert(Buffer.from('caf\u00e9', 'latin1').toString('base64'), { format: 'base64', direction: 'decode' });
  assert.equal(latin1.output, '63 61 66 e9');
  assert.equal(latin1.binary, true);

  // Valid UTF-8 that is clearly not text (NUL bytes) is binary too.
  const nul = convert('AAAAAQ==', { format: 'base64', direction: 'decode' });
  assert.equal(nul.output, '00 00 00 01');
  assert.equal(nul.binary, true);

  // Tabs, line breaks and an escape character are still text.
  for (const text of ['a\tb\r\nc', '\u001b[1mbold\u001b[0m', '\ufeffwith a byte order mark', FAMILY]) {
    const result = convert(Buffer.from(text).toString('base64'), { format: 'base64', direction: 'decode' });
    assert.equal(result.output, text);
    assert.equal(result.binary, false);
    assert.deepEqual(result.notes, []);
  }

  // A long file: only the start is shown, the bytes are all there.
  const big = new Uint8Array(BINARY_PREVIEW_BYTES + 904).fill(0xff);
  const cut = convert(Buffer.from(big).toString('base64'), { format: 'base64', direction: 'decode' });
  assert.equal(cut.output.length, BINARY_PREVIEW_BYTES * 3 - 1);
  assert.deepEqual(cut.notes, [{ key: 'noteBinaryCut', vars: { shown: BINARY_PREVIEW_BYTES, total: big.length } }]);
  assert.equal(cut.bytes.length, big.length);

  assert.equal(utf8Decode(bytesOf(0xe6, 0x97, 0xa5)), '\u65e5');
  assert.equal(utf8Decode(bytesOf(0xe6, 0x97)), null);
  assert.equal(utf8Decode(bytesOf(0xef, 0xbb, 0xbf, 0x41)), '\ufeffA', 'a byte order mark is data, not dropped');
  assert.equal(bytesToText(bytesOf(0x41, 0x00)), null);
  assert.equal(bytesToText(bytesOf(0x41, 0x0a)), 'A\n');
});

test('Base64: a data: URI is recognised when decoding and written when encoding a file', () => {
  assert.equal(dataUriPrefixLength('data:image/png;base64,AAAA'), 22);
  assert.equal(dataUriPrefixLength('  data:text/plain;charset=utf-8;base64,SGVsbG8='), 39);
  assert.equal(dataUriPrefixLength('DATA:;BASE64,QQ=='), 13);
  assert.equal(dataUriPrefixLength('database64'), 0);
  assert.equal(dataUriPrefixLength('data:text/plain,hello'), 0, 'not Base64: nothing to skip');
  assert.equal(dataUriPrefixLength('SGVsbG8='), 0);

  const decoded = convert('data:text/plain;charset=utf-8;base64,SGVsbG8sIOaXpeacrOiqng==', { format: 'base64', direction: 'decode' });
  assert.equal(decoded.output, 'Hello, \u65e5\u672c\u8a9e');
  assert.deepEqual(decoded.notes, [{ key: 'noteDataUri' }]);

  const png = bytesOf(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xfb, 0xff);
  const expected = Buffer.from(png).toString('base64');
  assert.equal(convert(png, { format: 'base64' }).output, expected);
  assert.equal(convert(png, { format: 'base64', urlSafe: true, noPadding: true }).output, Buffer.from(png).toString('base64url'));
  assert.equal(convert(png, { format: 'base64', dataUri: true }, { mime: 'image/png' }).output, `data:image/png;base64,${expected}`);
  // Inside a data: URI only the standard, padded form is valid, whatever else is ticked.
  assert.equal(convert(png, { format: 'base64', dataUri: true, urlSafe: true, noPadding: true }, { mime: 'image/png' }).output, `data:image/png;base64,${expected}`);
  assert.equal(convert(png, { format: 'base64', dataUri: true }).output, `data:application/octet-stream;base64,${expected}`);
  // A file is Base64-encoded whatever the direction says; and it round-trips.
  const round = convert(convert(png, { format: 'base64', dataUri: true }, { mime: 'image/png' }).output, { format: 'base64', direction: 'decode' });
  sameBytes(round.bytes, png);
});

// -------------------------------------------------------------------- URL ----

test('URL: percent-encoding of one value and of a whole address', () => {
  // Expected values from Python's urllib.parse.quote.
  assert.equal(encodeUrl('a b&c=d/\u00e9'), 'a%20b%26c%3Dd%2F%C3%A9');
  assert.equal(encodeUrl('\u0645\u0631\u062d\u0628\u0627'), '%D9%85%D8%B1%D8%AD%D8%A8%D8%A7');
  assert.equal(encodeUrl(FAMILY), '%F0%9F%91%A8%E2%80%8D%F0%9F%91%A9%E2%80%8D%F0%9F%91%A7%E2%80%8D%F0%9F%91%A6');
  assert.equal(encodeUrl('\u65e5\u672c\u8a9e'), '%E6%97%A5%E6%9C%AC%E8%AA%9E');
  assert.equal(encodeUrl("AZaz09-_.!~*'()"), "AZaz09-_.!~*'()", 'the unreserved characters stay');
  assert.equal(encodeUrl('100% + 1'), '100%25%20%2B%201');
  assert.equal(encodeUrl('line\nbreak\ttab'), 'line%0Abreak%09tab');
  assert.equal(encodeUrl(''), '');

  const address = 'https://example.com/a b?q=\u65e5\u672c&x=1#frag';
  assert.equal(encodeUrl(address, { whole: true }), 'https://example.com/a%20b?q=%E6%97%A5%E6%9C%AC&x=1#frag');
  assert.equal(encodeUrl(address), 'https%3A%2F%2Fexample.com%2Fa%20b%3Fq%3D%E6%97%A5%E6%9C%AC%26x%3D1%23frag');
  assert.equal(encodeUrl(';/?:@&=+$,#', { whole: true }), ';/?:@&=+$,#');

  // encodeURIComponent throws URIError on half a surrogate pair; here it must not.
  assert.throws(() => encodeURIComponent('\ud800'), URIError);
  assert.equal(encodeUrl('\ud800'), '%EF%BF%BD');
  assert.equal(encodeUrl('a\udc00b', { whole: true }), 'a%EF%BF%BDb');
  const lone = convert('x\ud83d', { format: 'url' });
  assert.equal(lone.output, 'x%EF%BF%BD');
  assert.deepEqual(lone.notes, [{ key: 'noteSurrogate' }]);
  assert.deepEqual(convert(`x${GRIN}`, { format: 'url' }).notes, []);
  assert.equal(convert('a b', { format: 'url', wholeUrl: true }).output, 'a%20b');
});

test('URL: decoding, with + as a space only when asked', () => {
  assert.equal(decodeUrl('%E6%97%A5%E6%9C%AC%E8%AA%9E'), '\u65e5\u672c\u8a9e');
  assert.equal(decodeUrl('%e6%97%a5'), '\u65e5', 'small hex letters too');
  assert.equal(decodeUrl('%F0%9F%91%A8%E2%80%8D%F0%9F%91%A9%E2%80%8D%F0%9F%91%A7%E2%80%8D%F0%9F%91%A6'), FAMILY);
  assert.equal(decodeUrl('a%20b%26c%3Dd%2F%C3%A9'), 'a b&c=d/\u00e9');
  assert.equal(decodeUrl('https://example.com/a%20b?q=%E6%97%A5%E6%9C%AC&x=1#frag'), 'https://example.com/a b?q=\u65e5\u672c&x=1#frag');
  assert.equal(decodeUrl('\u65e5\u672c %41'), '\u65e5\u672c A', 'text that is already readable passes through');
  assert.equal(decodeUrl('%25'), '%');
  assert.equal(decodeUrl('%2525'), '%25', 'decoded once, not twice');
  assert.equal(decodeUrl('%00'), '\u0000');
  assert.equal(decodeUrl(''), '');
  assert.equal(decodeUrl('no escapes at all'), 'no escapes at all');

  assert.equal(decodeUrl('a+b%20c'), 'a+b c');
  assert.equal(decodeUrl('a+b%20c', { plusAsSpace: true }), 'a b c');
  assert.equal(decodeUrl('1%2B1+%3D+2', { plusAsSpace: true }), '1+1 = 2', 'an escaped plus stays a plus');
  assert.equal(convert('q=caf%C3%A9+au+lait', { format: 'url', direction: 'decode', plusAsSpace: true }).output, 'q=caf\u00e9 au lait');
  assert.equal(convert('q=caf%C3%A9+au+lait', { format: 'url', direction: 'decode' }).output, 'q=caf\u00e9+au+lait');
});

test('URL: malformed sequences get a clear error instead of a crash', () => {
  // The example from the brief: three bytes of a Devanagari letter, the last cut short.
  assert.throws(() => decodeURIComponent('%E0%A4%A'), URIError);
  fails(() => decodeUrl('%E0%A4%A'), 'errUrlEscape', { sequence: '%A', position: 7 });
  fails(() => convert('%E0%A4%A', { format: 'url', direction: 'decode' }), 'errUrlEscape', { sequence: '%A', position: 7 });

  fails(() => decodeUrl('100%'), 'errUrlEscape', { sequence: '%', position: 4 });
  fails(() => decodeUrl('100% sure'), 'errUrlEscape', { sequence: '%', position: 4 });
  fails(() => decodeUrl('ab%zz'), 'errUrlEscape', { sequence: '%', position: 3 });
  fails(() => decodeUrl('%4'), 'errUrlEscape', { sequence: '%4', position: 1 });
  fails(() => decodeUrl('%4g'), 'errUrlEscape', { sequence: '%4', position: 1 });
  fails(() => decodeUrl(`${GRIN}%zz`), 'errUrlEscape', { sequence: '%', position: 2 });
  fails(() => decodeUrl('ok%20then%'), 'errUrlEscape', { sequence: '%', position: 10 });

  // Complete escapes whose bytes are not UTF-8.
  fails(() => decodeUrl('%E0%A4'), 'errUrlUtf8', { sequence: '%E0%A4', position: 1 });
  fails(() => decodeUrl('ok%FFx'), 'errUrlUtf8', { sequence: '%FF', position: 3 });
  fails(() => decodeUrl('%C3%28'), 'errUrlUtf8', { sequence: '%C3', position: 1 });
  fails(() => decodeUrl('caf%E9'), 'errUrlUtf8', { sequence: '%E9', position: 4 });
  fails(() => decodeUrl('%C0%AF'), 'errUrlUtf8', { sequence: '%C0', position: 1 });
  fails(() => decodeUrl('%ED%A0%80'), 'errUrlUtf8', { sequence: '%ED', position: 1 });
  fails(() => decodeUrl('%F4%90%80%80'), 'errUrlUtf8', { sequence: '%F4', position: 1 });
  fails(() => decodeUrl('%E6%97%A5%E6%97'), 'errUrlUtf8', { sequence: '%E6%97', position: 10 });
  fails(() => decodeUrl('a+b%FF', { plusAsSpace: true }), 'errUrlUtf8', { sequence: '%FF', position: 4 });
});

test('URL: whatever is encoded decodes to the same text again', () => {
  const random = seeded(3986);
  for (let round = 0; round < 1500; round += 1) {
    const text = randomText(random, 40);
    assert.equal(decodeUrl(encodeUrl(text)), text);
    assert.equal(decodeUrl(encodeUrl(text, { whole: true })), text.replace(/%(?![0-9a-fA-F]{2})/g, '%'), JSON.stringify(text));
    assert.equal(encodeUrl(text), encodeURIComponent(text));
    assert.equal(encodeUrl(text, { whole: true }), encodeURI(text));
    // Form style: spaces written as "+", real plus signs escaped.
    assert.equal(decodeUrl(encodeUrl(text).replace(/%20/g, '+'), { plusAsSpace: true }), text);
  }
});

// ------------------------------------------------------------------- HTML ----

test('HTML: escaping the five characters, and everything outside ASCII when asked', () => {
  // Python's html.escape gives the same, with &#x27; for the apostrophe; both are the same character.
  assert.equal(encodeHtml('<a href="x">Tom & Jerry\'s</a>'), '&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;');
  assert.equal(encodeHtml('&amp;'), '&amp;amp;', 'an entity that is already there is escaped again, so it shows as written');
  assert.equal(encodeHtml('plain text, 100% safe'), 'plain text, 100% safe');
  assert.equal(encodeHtml('caf\u00e9 \u65e5\u672c ' + GRIN), 'caf\u00e9 \u65e5\u672c ' + GRIN, 'other characters are left alone by default');
  assert.equal(encodeHtml(''), '');

  assert.equal(encodeHtml('\u00e9', { nonAscii: true }), '&#xE9;');
  assert.equal(encodeHtml('caf\u00e9 \u65e5\u672c ' + GRIN, { nonAscii: true }), 'caf&#xE9; &#x65E5;&#x672C; &#x1F600;');
  assert.equal(encodeHtml('<\u00e9>', { nonAscii: true }), '&lt;&#xE9;&gt;');
  assert.equal(encodeHtml('\u00a0', { nonAscii: true }), '&#xA0;');
  assert.equal(encodeHtml('a\ud800b', { nonAscii: true }), 'a&#xFFFD;b', 'half a surrogate pair has no reference');
  assert.equal(encodeHtml('tab\there', { nonAscii: true }), 'tab\there');
  // A browser reads &#x85; as Windows-1252 (an ellipsis), so no reference can
  // stand for the control codes U+0080 to U+009F: they stay as they are.
  assert.equal(decodeHtml('&#x85;'), '\u2026');
  assert.equal(encodeHtml('a\u0085b\u009f\u00a0', { nonAscii: true }), 'a\u0085b\u009f&#xA0;');
  assert.match(encodeHtml(FAMILY, { nonAscii: true }), /^(?:&#x[0-9A-F]+;){7}$/);
});

test('HTML: decoding named, decimal and hexadecimal references as a browser does', () => {
  const vectors = [
    ['&amp;', '&'],
    ['&lt;b&gt;', '<b>'],
    ['&quot;', '"'],
    ['&apos;', "'"],
    ['&#39;', "'"],
    ['&#x27;', "'"],
    ['&nbsp;', '\u00a0'],
    ['&copy;', '\u00a9'],
    ['&eacute;', '\u00e9'],
    ['&Eacute;', '\u00c9'],
    ['&euro;', '\u20ac'],
    ['&hellip;', '\u2026'],
    ['&mdash;', '\u2014'],
    ['&there4;', '\u2234'],
    ['&frac12;', '\u00bd'],
    ['&NonBreakingSpace;', '\u00a0'],
    // Decimal and hexadecimal.
    ['&#233;', '\u00e9'],
    ['&#xE9;', '\u00e9'],
    ['&#Xe9;', '\u00e9'],
    ['&#128512;', GRIN],
    ['&#x1F600;', GRIN],
    ['&#00000000065;', 'A'],
    ['&#9;', '\t'],
    ['&#13;', '\r'],
    ['&#xFFFF;', '\uffff'],
    // Names that stand for two code points.
    ['&NotEqualTilde;', '\u2242\u0338'],
    ['&ThickSpace;', '\u205f\u200a'],
    ['&bne;', '=\u20e5'],
    ['&acE;', '\u223e\u0333'],
    ['&fjlig;', 'fj'],
    // No closing semicolon: numbers always, names only from the old list.
    ['&#128512', GRIN],
    ['&#x41g', 'Ag'],
    ['&#65x', 'Ax'],
    ['&copy 2024', '\u00a9 2024'],
    ['&lt', '<'],
    ['&AMP;', '&'],
    ['&ampx', '&x'],
    ['&ltx;', '<x;'],
    ['&Aacute', '\u00c1'],
    ['&aacuteX', '\u00e1X'],
    ['&sup2x', '\u00b2x'],
    ['&frac12', '\u00bd'],
    ['&notit;', '\u00acit;'],
    ['&notin;', '\u2209'],
    ['&there4', '&there4'],
    ['&hellip', '&hellip'],
    // Numbers that are not characters.
    ['&#0;', '\ufffd'],
    ['&#xD800;', '\ufffd'],
    ['&#xDFFF;', '\ufffd'],
    ['&#x110000;', '\ufffd'],
    ['&#99999999999;', '\ufffd'],
    ['&#x10FFFF;', '\u{10FFFF}'],
    // The C1 range is read as Windows-1252, as every browser does.
    ['&#128;', '\u20ac'],
    ['&#150;', '\u2013'],
    ['&#x80;', '\u20ac'],
    ['&#x9F;', '\u0178'],
    ['&#x81;', '\u0081'],
    // Not references at all: left exactly as written.
    ['&foo;', '&foo;'],
    ['&;', '&;'],
    ['& ', '& '],
    ['&#;', '&#;'],
    ['&#x;', '&#x;'],
    ['&#xZ;', '&#xZ;'],
    ['AT&T', 'AT&T'],
    ['Q&A', 'Q&A'],
    ['a && b', 'a && b'],
    ['fish & chips', 'fish & chips'],
    ['', ''],
    // Decoded once, not twice.
    ['&amp;lt;', '&lt;'],
    ['&amp;amp;', '&amp;'],
    ['&#38;#60;', '&#60;'],
    // In a sentence.
    ['&lt;p class=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s caf&eacute; &mdash; &copy;&nbsp;2024&lt;/p&gt;', '<p class="x">Tom & Jerry\'s caf\u00e9 \u2014 \u00a9\u00a02024</p>'],
  ];
  for (const [encoded, plain] of vectors) assert.equal(decodeHtml(encoded), plain, encoded);
  assert.equal(convert('&lt;b&gt;', { format: 'html', direction: 'decode' }).output, '<b>');
  assert.equal(convert('<b>', { format: 'html', direction: 'encode' }).output, '&lt;b&gt;');
  assert.equal(convert('\u00e9', { format: 'html', direction: 'encode', nonAscii: true }).output, '&#xE9;');
});

test('HTML: the table of names is the whole HTML standard list', () => {
  const table = htmlEntities();
  const legacy = legacyEntityNames();
  assert.equal(table.size, 2125, 'names that end in a semicolon');
  assert.equal(legacy.size, 106, 'names that also work without one');
  for (const name of legacy) assert.ok(table.has(name), name);
  for (const [name, value] of table) {
    assert.match(name, /^[A-Za-z][A-Za-z0-9]*$/);
    assert.ok(value.length >= 1 && [...value].length <= 2, name);
    assert.equal(decodeHtml(`&${name};`), value);
  }
  for (const name of legacy) assert.ok(name.length >= 2 && name.length <= 6, name);
  // HTML 4's Latin-1 names: exactly the code points U+00A0 to U+00FF.
  const latin1 = new Map();
  for (const name of legacy) if (table.get(name).codePointAt(0) >= 0xa0) latin1.set(table.get(name), name);
  assert.equal(latin1.size, 96);
  for (let cp = 0xa0; cp <= 0xff; cp += 1) assert.ok(latin1.has(String.fromCharCode(cp)), cp.toString(16));
  // Spot checks across the alphabet.
  const spots = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', Alpha: '\u0391', omega: '\u03c9', hearts: '\u2665', rarr: '\u2192', rArr: '\u21d2', infin: '\u221e', ne: '\u2260', trade: '\u2122', zwnj: '\u200c', CounterClockwiseContourIntegral: '\u2233', zscr: '\u{1D4CF}', Aopf: '\u{1D538}' };
  for (const [name, value] of Object.entries(spots)) assert.equal(table.get(name), value, name);
  assert.equal(table.has('AMP'), true);
  assert.equal(table.has('Amp'), false, 'names are case-sensitive');
  assert.equal(decodeHtml('&Amp;'), '&Amp;');
});

test('HTML: escaped text always decodes to the same text again', () => {
  const random = seeded(1998);
  for (let round = 0; round < 1500; round += 1) {
    const text = randomText(random, 40, { surrogates: true });
    assert.equal(decodeHtml(encodeHtml(text)), text);
    const sound = randomText(random, 40);
    assert.equal(decodeHtml(encodeHtml(sound, { nonAscii: true })), sound);
    assert.match(encodeHtml(sound, { nonAscii: true }), /^[\x00-\x9f]*$/);
    assert.doesNotMatch(encodeHtml(text), /[<>"']/);
  }
});

// -------------------------------------------------------------------- hex ----

test('Hex: UTF-8 bytes as two digits each', () => {
  assert.equal(bytesToHex(utf8Encode('Hello')), '48656c6c6f');
  assert.equal(bytesToHex(utf8Encode('Hello'), { spaces: true }), '48 65 6c 6c 6f');
  assert.equal(bytesToHex(utf8Encode('Hello'), { upper: true }), '48656C6C6F');
  assert.equal(bytesToHex(utf8Encode('Hello'), { spaces: true, upper: true }), '48 65 6C 6C 6F');
  assert.equal(bytesToHex(bytesOf(0, 1, 0x0a, 0xff)), '00010aff');
  assert.equal(bytesToHex(bytesOf(7), { spaces: true }), '07');
  assert.equal(bytesToHex(new Uint8Array(0)), '');
  assert.equal(bytesToHex(new Uint8Array(0), { spaces: true }), '');

  // Expected values from Python's bytes.hex().
  assert.equal(convert('\u65e5\u672c\u8a9e', { format: 'hex' }).output, 'e697a5e69cace8aa9e');
  assert.equal(convert('\u65e5\u672c\u8a9e', { format: 'hex', hexSpaces: true }).output, 'e6 97 a5 e6 9c ac e8 aa 9e');
  assert.equal(convert('\u0645\u0631\u062d\u0628\u0627 \u0628\u0627\u0644\u0639\u0627\u0644\u0645', { format: 'hex' }).output, 'd985d8b1d8add8a8d8a720d8a8d8a7d984d8b9d8a7d984d985');
  assert.equal(convert(FAMILY, { format: 'hex', hexUpper: true }).output, 'F09F91A8E2808DF09F91A9E2808DF09F91A7E2808DF09F91A6');
  assert.equal(convert('Hello, \u65e5\u672c\u8a9e', { format: 'hex' }).output, '48656c6c6f2c20e697a5e69cace8aa9e');
});

test('Hex: the decoder reads the forms people actually paste', () => {
  const hello = Buffer.from('Hello');
  const forms = [
    '48656c6c6f',
    '48656C6C6F',
    '48 65 6C 6c 6F',
    '  48 65 6c 6c 6f\n',
    '48:65:6c:6c:6f',
    '48-65-6c-6c-6f',
    '48,65,6c,6c,6f',
    '48, 65, 6c, 6c, 6f',
    '0x48 0x65 0x6c 0x6c 0x6f',
    '0x48,0x65,0x6C,0x6C,0x6F',
    '0X48, 0X65, 0X6C, 0X6C, 0X6F',
    '\\x48\\x65\\x6c\\x6c\\x6f',
    '0x48656c6c6f',
    '4865\n6c6c\r\n6f',
    '4865 6c6c 6f',
    '48 65\t6c\u00a06c 6f',
  ];
  for (const form of forms) sameBytes(hexToBytes(form), hello, JSON.stringify(form));

  sameBytes(hexToBytes(''), []);
  sameBytes(hexToBytes(' \n'), []);
  sameBytes(hexToBytes('00ff'), [0, 255]);
  // One digit standing between separators is a byte, as in "0x1, 0x2" or a MAC address written short.
  sameBytes(hexToBytes('0x1 0x2 0xA'), [1, 2, 10]);
  sameBytes(hexToBytes('0:1b:2'), [0, 0x1b, 2]);
  sameBytes(hexToBytes('0x7'), [7]);
  sameBytes(hexToBytes('480x65'), [0x48, 0x65]);
  sameBytes(hexToBytes('1:2:3'), [1, 2, 3]);
  sameBytes(hexToBytes('  0:1b:2\n'), [0, 0x1b, 2]);
  sameBytes(hexToBytes('0x1,0x2'), [1, 2]);
  sameBytes(hexToBytes('\\x9'), [9]);

  assert.equal(convert('e6 97 a5 e6 9c ac e8 aa 9e', { format: 'hex', direction: 'decode' }).output, '\u65e5\u672c\u8a9e');
  assert.equal(convert('F09F91A8E2808DF09F91A9E2808DF09F91A7E2808DF09F91A6', { format: 'hex', direction: 'decode' }).output, FAMILY);

  // Bytes that are not text: nothing to show (they were typed as hex already), but they can be saved.
  const binary = convert('ff d8 ff e0', { format: 'hex', direction: 'decode' });
  assert.equal(binary.output, '');
  assert.equal(binary.binary, true);
  assert.deepEqual(binary.notes, [{ key: 'noteHexBinary' }]);
  sameBytes(binary.bytes, [0xff, 0xd8, 0xff, 0xe0]);
});

test('Hex: an odd number of digits or a wrong character is explained', () => {
  fails(() => hexToBytes('486'), 'errHexOdd', { count: 3, position: 1 });
  fails(() => hexToBytes('48 656'), 'errHexOdd', { count: 3, position: 4 });
  fails(() => hexToBytes('48656c6c6'), 'errHexOdd', { count: 9, position: 1 });
  fails(() => hexToBytes('4'), 'errHexOdd', { count: 1, position: 1 });
  fails(() => hexToBytes(' 4 '), 'errHexOdd', { count: 1, position: 2 });
  fails(() => hexToBytes('0x486'), 'errHexOdd', { count: 3, position: 3 });
  // A lone digit among spaced or comma-separated bytes is a digit too few, not
  // a byte: "48 65 6c 6c 6" was cut off, and must not quietly end in 0x06.
  fails(() => hexToBytes('48 65 6c 6c 6'), 'errHexOdd', { count: 1, position: 13 });
  fails(() => hexToBytes('48 65 9'), 'errHexOdd', { count: 1, position: 7 });
  fails(() => hexToBytes('4 5'), 'errHexOdd', { count: 1, position: 1 });
  fails(() => hexToBytes('48,6'), 'errHexOdd', { count: 1, position: 4 });
  fails(() => hexToBytes('48:6 6c'), 'errHexOdd', { count: 1, position: 4 });
  fails(() => convert('48 65 6c 6c 6', { format: 'hex', direction: 'decode' }), 'errHexOdd', { count: 1, position: 13 });

  fails(() => hexToBytes('48 6g'), 'errHexChar', { char: 'g', position: 5 });
  fails(() => hexToBytes('xyz'), 'errHexChar', { char: 'x', position: 1 });
  fails(() => hexToBytes('48 65 6c 6c 6f!'), 'errHexChar', { char: '!', position: 15 });
  fails(() => hexToBytes('\uff14\uff18'), 'errHexChar', { char: '\uff14', position: 1 });
  fails(() => hexToBytes(`${GRIN}48`), 'errHexChar', { char: GRIN, position: 1 });
  fails(() => hexToBytes(`48${GRIN}zz`), 'errHexChar', { char: GRIN, position: 3 });
  fails(() => convert('hello', { format: 'hex', direction: 'decode' }), 'errHexChar', { char: 'h', position: 1 });
});

test('Hex: random bytes survive every spelling', () => {
  const random = seeded(16);
  for (let round = 0; round < 500; round += 1) {
    const bytes = randomBytes(random, pickInt(random, 120));
    const reference = Buffer.from(bytes).toString('hex');
    assert.equal(bytesToHex(bytes), reference);
    for (const options of [{}, { spaces: true }, { upper: true }, { spaces: true, upper: true }]) sameBytes(hexToBytes(bytesToHex(bytes, options)), bytes);
    sameBytes(hexToBytes(Array.from(bytes, (byte) => `0x${byte.toString(16)}`).join(', ')), bytes.length === 1 ? bytes : bytes, 'short 0x forms');
    sameBytes(hexToBytes(Array.from(bytes, (byte) => `\\x${byte.toString(16).padStart(2, '0')}`).join('')), bytes);
  }
});

// -------------------------------------------------------- Unicode escapes ----

test('Unicode escapes: writing and reading \\uXXXX, \\u{…}, \\UXXXXXXXX and \\xXX', () => {
  assert.equal(encodeUnicode('caf\u00e9'), 'caf\\u00e9');
  assert.equal(encodeUnicode('\u65e5\u672c\u8a9e'), '\\u65e5\\u672c\\u8a9e');
  assert.equal(encodeUnicode(GRIN), '\\ud83d\\ude00', 'a surrogate pair, as JSON and Java write it');
  assert.equal(encodeUnicode(GRIN, { braces: true }), '\\u{1f600}');
  assert.equal(encodeUnicode('caf\u00e9 ' + GRIN, { braces: true }), 'caf\\u{e9} \\u{1f600}');
  assert.equal(encodeUnicode('plain ASCII ~ stays'), 'plain ASCII ~ stays');
  assert.equal(encodeUnicode('a\tb\nc\r\n'), 'a\tb\nc\r\n', 'tabs and line breaks stay readable');
  assert.equal(encodeUnicode('\u0000\u001b\u007f\u00a0'), '\\u0000\\u001b\\u007f\\u00a0');
  assert.equal(encodeUnicode('\ud800'), '\\ud800', 'half a pair is kept as it is');
  assert.equal(encodeUnicode(''), '');
  assert.equal(convert('\u00e9', { format: 'unicode' }).output, '\\u00e9');
  assert.equal(convert('\u00e9', { format: 'unicode', braces: true }).output, '\\u{e9}');

  assert.equal(decodeUnicode('caf\\u00e9'), 'caf\u00e9');
  assert.equal(decodeUnicode('caf\\u00E9'), 'caf\u00e9');
  assert.equal(decodeUnicode('\\u65e5\\u672c\\u8a9e'), '\u65e5\u672c\u8a9e');
  assert.equal(decodeUnicode('\\ud83d\\ude00'), GRIN);
  assert.equal(decodeUnicode('\\u{1F600}'), GRIN);
  assert.equal(decodeUnicode('\\u{1f600}'), GRIN);
  assert.equal(decodeUnicode('\\U0001F600'), GRIN);
  assert.equal(decodeUnicode('\\xE9t\\xe9'), '\u00e9t\u00e9');
  assert.equal(decodeUnicode('\\u{41}\\u{0}'), 'A\u0000');
  assert.equal(decodeUnicode('\\u{0000000041}'), 'A');
  assert.equal(decodeUnicode('\\u{10FFFF}'), '\u{10FFFF}');
  assert.equal(decodeUnicode('no escapes'), 'no escapes');
  assert.equal(decodeUnicode(''), '');
  assert.equal(convert('\\u65e5\\u672c', { format: 'unicode', direction: 'decode' }).output, '\u65e5\u672c');

  // Not escapes: left alone.
  for (const text of ['\\u12', '\\uZZZZ', '\\u{}', '\\u{xyz}', '\\x4', 'C:\\temp\\new', 'C:\\users\\me', '\\n\\t', '\\U0001F60']) assert.equal(decodeUnicode(text), text, text);

  // An escaped backslash does not start an escape (Java and JavaScript agree).
  assert.equal(decodeUnicode('\\\\u0041'), '\\\\u0041');
  assert.equal(decodeUnicode('\\\\\\u0041'), '\\\\A');
  assert.equal(decodeUnicode('\\u005cu0041'), '\\u0041', 'and so text that looks like an escape can be written');
  assert.equal(encodeUnicode('\\u0041'), '\\u005cu0041');
  assert.equal(encodeUnicode('C:\\x86\\bin'), 'C:\\u005cx86\\bin');
  assert.equal(encodeUnicode('C:\\temp\\new'), 'C:\\temp\\new', 'ordinary backslashes are not touched');

  fails(() => decodeUnicode('\\u{110000}'), 'errCodePoint', { escape: '\\u{110000}' });
  fails(() => decodeUnicode('ok \\U00110000'), 'errCodePoint', { escape: '\\U00110000' });
  fails(() => decodeUnicode('\\u{FFFFFFFFFFFF}'), 'errCodePoint', { escape: '\\u{FFFFFFFFFFFF}' });
  fails(() => convert('\\u{110000}', { format: 'unicode', direction: 'decode' }), 'errCodePoint');
});

test('Unicode escapes: every text comes back unchanged, and JSON reads the result the same way', () => {
  const random = seeded(0x5c);
  for (let round = 0; round < 3000; round += 1) {
    const text = randomText(random, 30, { surrogates: true });
    for (const braces of [false, true]) {
      const escaped = encodeUnicode(text, { braces });
      assert.match(escaped, /^[\x09\x0a\x0d\x20-\x7e]*$/, 'only printable ASCII comes out');
      assert.equal(decodeUnicode(escaped), text, JSON.stringify(text));
    }
    // JSON.parse is an independent reader of \uXXXX.
    const plain = text.replace(/[\\"\x00-\x1f]/g, '');
    assert.equal(JSON.parse(`"${encodeUnicode(plain)}"`), plain);
  }
});

// ----------------------------------------------------------------- hashes ----

// FIPS 180 examples ("abc") and the well-known digests of the empty string.
const SHA_VECTORS = {
  'SHA-1': ['a9993e364706816aba3e25717850c26c9cd0d89d', 'da39a3ee5e6b4b0d3255bfef95601890afd80709'],
  'SHA-256': ['ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  'SHA-384': [
    'cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7',
    '38b060a751ac96384cd9327eb1b1e36a21fdb71114be07434c0cc7bf63f6e1da274edebfe76f65fbd51ad2f14898b95b',
  ],
  'SHA-512': [
    'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f',
    'cf83e1357eefb8bdf1542850d66d8007d620e4050b5715dc83f4a921d36ce9ce47d0d13c5d85f2b0ff8318d2877eec2f63b931bd47417a81a538327af927da3e',
  ],
};

test('Hash: SHA-1, SHA-256, SHA-384 and SHA-512 of "abc" and of the empty string', async () => {
  assert.deepEqual(HASH_ALGORITHMS, ['SHA-256', 'SHA-1', 'SHA-384', 'SHA-512', 'MD5']);
  assert.deepEqual(WEAK_HASHES, ['SHA-1', 'MD5']);
  for (const [algorithm, [abc, empty]] of Object.entries(SHA_VECTORS)) {
    assert.equal(await hashHex(algorithm, utf8Encode('abc'), webcrypto.subtle), abc, algorithm);
    assert.equal(await hashHex(algorithm, utf8Encode(''), webcrypto.subtle), empty, algorithm);
    assert.match(abc, /^[0-9a-f]+$/, 'lowercase hex');
  }
  // More published vectors: the two-block message of FIPS 180 and a million "a".
  const twoBlocks = utf8Encode('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq');
  assert.equal(await hashHex('SHA-256', twoBlocks, webcrypto.subtle), '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  assert.equal(await hashHex('SHA-1', twoBlocks, webcrypto.subtle), '84983e441c3bd26ebaae4aa1f95129e5e54670f1');
  const million = utf8Encode('a'.repeat(1000000));
  assert.equal(await hashHex('SHA-256', million, webcrypto.subtle), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');
  assert.equal(await hashHex('SHA-1', million, webcrypto.subtle), '34aa973cd4c4daa4f61eeb2bdbad27316534016f');
  // Text is hashed as UTF-8 (value from Python's hashlib).
  assert.equal(await hashHex('SHA-256', utf8Encode('\u65e5\u672c\u8a9e'), webcrypto.subtle), '77710aedc74ecfa33685e33a6c7df5cc83004da1bdcef7fb280f5c2b2e97e0a5');
  // By default the function finds crypto.subtle on its own.
  assert.equal(await hashHex('SHA-256', utf8Encode('abc')), SHA_VECTORS['SHA-256'][0]);
});

test('Hash: MD5 passes the RFC 1321 test suite and agrees with OpenSSL at every length', () => {
  const suite = [
    ['', 'd41d8cd98f00b204e9800998ecf8427e'],
    ['a', '0cc175b9c0f1b6a831c399e269772661'],
    ['abc', '900150983cd24fb0d6963f7d28e17f72'],
    ['message digest', 'f96b697d7cb7938d525a2f31aaf161d0'],
    ['abcdefghijklmnopqrstuvwxyz', 'c3fcd3d76192e4007dfb496cca67e13b'],
    ['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', 'd174ab98d277d9f5a5611c2c9f419d9f'],
    ['1234567890'.repeat(8), '57edf4a22be3c955ac49da2e2107b67a'],
    ['The quick brown fox jumps over the lazy dog', '9e107d9d372bb6826bd81d3542a419d6'],
    ['\u65e5\u672c\u8a9e', '00110af8b4393ef3f72c50be5b332bec'],
  ];
  for (const [text, digest] of suite) assert.equal(md5(utf8Encode(text)), digest, text);
  assert.equal(md5(utf8Encode('a'.repeat(1000000))), '7707d6ae4e027c70eea2a935c2296f21');

  // Padding is where MD5 implementations go wrong: check every length around the block edges.
  const random = seeded(1321);
  for (let length = 0; length <= 260; length += 1) {
    const bytes = randomBytes(random, length);
    assert.equal(md5(bytes), createHash('md5').update(bytes).digest('hex'), `length ${length}`);
  }
  const large = randomBytes(random, 300007);
  assert.equal(md5(large), createHash('md5').update(large).digest('hex'));
});

test('Hash: MD5 needs no crypto.subtle; the SHA family says so plainly when it is missing', async () => {
  assert.equal(await hashHex('MD5', utf8Encode('abc'), undefined), '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(await hashHex('MD5', utf8Encode('abc'), null), '900150983cd24fb0d6963f7d28e17f72');
  for (const algorithm of ['SHA-1', 'SHA-256', 'SHA-384', 'SHA-512']) {
    for (const subtle of [null, {}, { digest: 'nope' }]) {
      await assert.rejects(hashHex(algorithm, utf8Encode('abc'), subtle), (err) => err instanceof CodecError && err.code === 'errNoSubtle');
    }
    const broken = { digest: async () => Promise.reject(new Error('NotSupportedError')) };
    await assert.rejects(hashHex(algorithm, utf8Encode('abc'), broken), (err) => err instanceof CodecError && err.code === 'errHashFailed' && err.detail.algorithm === algorithm);
    const throws = {
      digest() {
        throw new Error('boom');
      },
    };
    await assert.rejects(hashHex(algorithm, utf8Encode('abc'), throws), (err) => err instanceof CodecError && err.code === 'errHashFailed');
  }
  await assert.rejects(hashHex('SHA-3', utf8Encode('abc'), webcrypto.subtle), RangeError);
  await assert.rejects(hashHex('sha-256', utf8Encode('abc'), webcrypto.subtle), RangeError);

  // Each algorithm against OpenSSL on random data.
  const random = seeded(180);
  const names = { 'SHA-1': 'sha1', 'SHA-256': 'sha256', 'SHA-384': 'sha384', 'SHA-512': 'sha512', MD5: 'md5' };
  for (let round = 0; round < 40; round += 1) {
    const bytes = randomBytes(random, pickInt(random, 500));
    for (const algorithm of HASH_ALGORITHMS) assert.equal(await hashHex(algorithm, bytes, webcrypto.subtle), createHash(names[algorithm]).update(bytes).digest('hex'));
  }
});

// ------------------------------------------------------- UTF-8 and sizes ----

test('invalidUtf8At finds the first ill-formed sequence (Unicode table 3-7)', () => {
  assert.equal(invalidUtf8At(new Uint8Array(0)), null);
  assert.equal(invalidUtf8At(Buffer.from(`A\u00e9\u65e5${GRIN}\u{10FFFF}\u0000\u007f\u0080\u07ff\u0800\uffff`)), null);
  const cases = [
    [[0x80], 0, 1],
    [[0xbf], 0, 1],
    [[0xff], 0, 1],
    [[0xf5, 0x80, 0x80, 0x80], 0, 1],
    [[0xc0, 0xaf], 0, 1], // overlong "/"
    [[0xc1, 0xbf], 0, 1],
    [[0x41, 0xe0, 0x9f, 0x80], 1, 1], // overlong three-byte form
    [[0xed, 0xa0, 0x80], 0, 1], // a surrogate
    [[0xf0, 0x8f, 0x80, 0x80], 0, 1],
    [[0xf4, 0x90, 0x80, 0x80], 0, 1], // above U+10FFFF
    [[0xe6, 0x97], 0, 2], // cut short
    [[0xf0, 0x9f, 0x98], 0, 3],
    [[0xf0, 0x9f, 0x41], 0, 2],
    [[0xc3], 0, 1],
    [[0xc3, 0x28], 0, 1],
    [[0x41, 0x42, 0xc3, 0xa9, 0xff], 4, 1],
    // The example of Unicode table 3-8: 61 F1 80 80 E1 80 C2 62 80 63 80 BF 64.
    [[0x61, 0xf1, 0x80, 0x80, 0xe1, 0x80, 0xc2, 0x62, 0x80, 0x63, 0x80, 0xbf, 0x64], 1, 3],
  ];
  for (const [bytes, index, length] of cases) assert.deepEqual(invalidUtf8At(Uint8Array.from(bytes)), { index, length }, bytes.map((b) => b.toString(16)).join(' '));

  // Agrees with the browser's strict decoder about what is valid at all.
  const strict = new TextDecoder('utf-8', { fatal: true });
  const interesting = [0x00, 0x41, 0x7f, 0x80, 0x8f, 0x90, 0x9f, 0xa0, 0xbf, 0xc0, 0xc1, 0xc2, 0xdf, 0xe0, 0xe1, 0xec, 0xed, 0xee, 0xef, 0xf0, 0xf1, 0xf3, 0xf4, 0xf5, 0xff];
  const random = seeded(37);
  let valid = 0;
  for (let round = 0; round < 30000; round += 1) {
    const bytes = Uint8Array.from({ length: pickInt(random, 7) }, () => interesting[pickInt(random, interesting.length)]);
    let ok = true;
    try {
      strict.decode(bytes);
    } catch {
      ok = false;
    }
    assert.equal(invalidUtf8At(bytes) === null, ok, Array.from(bytes, (b) => b.toString(16)).join(' '));
    if (ok) valid += 1;
  }
  assert.ok(valid > 1000 && valid < 29000, 'the sample has both kinds');
});

const graphemes = (text) => {
  let count = 0;
  for (const _ of new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text)) count += 1;
  return count;
};

test('measure counts characters as a reader does, and bytes in UTF-8', () => {
  const cases = [
    ['', 0, 0],
    ['abc', 3, 3],
    ['Hello, World!', 13, 13],
    ['\u65e5\u672c\u8a9e', 3, 9],
    ['\u0645\u0631\u062d\u0628\u0627', 5, 10],
    ['caf\u00e9', 4, 5],
    ['cafe\u0301', 4, 6], // e + combining accent is one character
    [GRIN, 1, 4],
    [FAMILY, 1, 25],
    ['\u{1F1EF}\u{1F1F5}', 1, 8], // a flag
    ['\u{1F44D}\u{1F3FD}', 1, 8], // thumbs up with a skin tone
    ['a\r\nb', 3, 4], // a Windows line break is one character
    ['\r\n', 1, 2],
    ['\r\r\n', 2, 3],
    ['\n\n', 2, 2],
    ['\ud800', 1, 3], // half a pair: three bytes of U+FFFD
    ['Hello, \u65e5\u672c\u8a9e', 10, 16],
    ['\uac00\ub098\ub2e4', 3, 9],
  ];
  for (const [text, chars, bytes] of cases) assert.deepEqual(measure(text), { chars, bytes }, JSON.stringify(text));

  // Against Intl.Segmenter on awkward text, including long text that is counted piece by piece.
  const random = seeded(29);
  for (let round = 0; round < 1500; round += 1) {
    const text = randomText(random, round % 10 === 0 ? 3000 : 60, { surrogates: true });
    const expected = { chars: graphemes(text), bytes: Buffer.byteLength(text, 'utf8') };
    assert.deepEqual(measure(text), expected, JSON.stringify(text.slice(0, 80)));
  }
  for (const unit of ['Benri \u4fbf\u5229 text ' + GRIN + ' caf\u00e9. ', '\u0928\u092e\u0938\u094d\u0924\u0947 \u0926\u0941\u0928\u093f\u092f\u093e ', FAMILY + '\u{1F1EF}\u{1F1F5}', 'a\r\n', 'e\u0301', '\u0e01\u0e33\u0e19\u0e31\u0e19 ']) {
    const text = unit.repeat(Math.ceil(5000 / unit.length));
    assert.deepEqual(measure(text), { chars: graphemes(text), bytes: Buffer.byteLength(text, 'utf8') }, unit);
  }
});

test('the characters counted without Intl.Segmenter really are one character each, next to anything', () => {
  // measure() counts these by length and cuts long text between any two of
  // them, which is only right if none of them ever joins a neighbour.
  const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
  const count = (text) => {
    let n = 0;
    for (const _ of segmenter.segment(text)) n += 1;
    return n;
  };
  const neighbours = ['a', '\n', '\u65e5', '\uac00', '\uac01', '\u3042', '\u00e9', '\u042f', '\u3002', '\u00a9'];
  const bad = [];
  let total = 0;
  for (const [from, to] of SIMPLE_RANGES) {
    assert.ok(from <= to && to < 0xd800 || from > 0xdfff, 'ranges stay inside the BMP and off the surrogates');
    for (let cp = from; cp <= to; cp += 1) {
      total += 1;
      const ch = String.fromCharCode(cp);
      if (count(ch + ch) !== 2) bad.push(`U+${cp.toString(16)} twice`);
      for (const other of neighbours) if (count(other + ch + other) !== 3) bad.push(`U+${cp.toString(16)} between U+${other.codePointAt(0).toString(16)}`);
    }
  }
  assert.deepEqual(bad.slice(0, 20), []);
  assert.ok(total > 40000, 'covers Latin, Greek, Cyrillic, kana, Chinese characters and Hangul');
  // Characters that do join are not on the list.
  const simple = (cp) => SIMPLE_RANGES.some(([from, to]) => cp >= from && cp <= to);
  for (const cp of [0x0d, 0x0301, 0x200d, 0xfe0f, 0x3099, 0xff9e, 0x0903, 0x094d, 0x0e31, 0x1100, 0x1160, 0x0600, 0xd800, 0x20e3]) assert.equal(simple(cp), false, `U+${cp.toString(16)}`);
});

test('without Intl.Segmenter (older browsers) an emoji family, a flag or an accented letter is still one character', () => {
  const real = Object.getOwnPropertyDescriptor(Intl, 'Segmenter');
  delete Intl.Segmenter;
  try {
    const cases = [
      [FAMILY, 1],
      ['\u{1F1EF}\u{1F1F5}', 1],
      ['\u{1F1EF}\u{1F1F5}\u{1F1EF}', 2],
      ['\u{1F44D}\u{1F3FD}', 1],
      ['\u2764\ufe0f', 1],
      ['1\ufe0f\u20e3', 1],
      ['\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}', 1], // the flag of England
      ['cafe\u0301', 4],
      ['a\r\nb', 3],
      [GRIN + GRIN, 2],
      ['\u0645\u0631\u062d\u0628\u0627', 5],
      ['\ud800x', 2],
      [FAMILY.repeat(1000), 1000],
      [`abc${FAMILY}`.repeat(500), 2000],
    ];
    for (const [text, chars] of cases) assert.equal(measure(text, 'en').chars, chars, JSON.stringify(text.slice(0, 20)));
  } finally {
    Object.defineProperty(Intl, 'Segmenter', real);
  }
  assert.equal(measure(FAMILY, 'en').chars, 1);
});

// ------------------------------------------------------ the rest of convert ----

test('convert: empty input gives an empty result in every format, and unknown formats are refused', () => {
  assert.deepEqual(FORMATS, ['base64', 'url', 'html', 'hex', 'unicode', 'hash']);
  for (const format of FORMATS.filter((f) => f !== 'hash')) {
    for (const direction of ['encode', 'decode']) {
      assert.deepEqual(convert('', { format, direction }), { output: '', bytes: null, binary: false, notes: [] });
    }
  }
  assert.throws(() => convert('abc', { format: 'hash' }), RangeError);
  assert.throws(() => convert('abc', { format: 'rot13' }), RangeError);
  // Defaults: Base64, encode.
  assert.equal(convert('abc').output, 'YWJj');
  assert.equal(convert('abc', {}).output, 'YWJj');
});

test('sanitizeOptions keeps what is valid and replaces the rest', () => {
  assert.ok(Object.isFrozen(DEFAULT_OPTIONS));
  assert.deepEqual(sanitizeOptions(null), { ...DEFAULT_OPTIONS });
  assert.deepEqual(sanitizeOptions('nonsense'), { ...DEFAULT_OPTIONS });
  assert.deepEqual(sanitizeOptions([]), { ...DEFAULT_OPTIONS });
  assert.deepEqual(sanitizeOptions({ format: 'rot13', direction: 'sideways', algorithm: 'CRC', urlSafe: 'yes', hexUpper: 1, extra: 'x', text: 'secret' }), { ...DEFAULT_OPTIONS });
  const good = { format: 'hash', direction: 'decode', algorithm: 'MD5', urlSafe: true, noPadding: true, dataUri: true, wholeUrl: true, plusAsSpace: true, nonAscii: true, hexSpaces: true, hexUpper: true, braces: true };
  assert.deepEqual(sanitizeOptions(good), good);
  assert.notEqual(sanitizeOptions(null), DEFAULT_OPTIONS, 'a fresh object each time');
  assert.deepEqual(Object.keys(DEFAULT_OPTIONS).sort(), Object.keys(good).sort());
  assert.equal(DEFAULT_OPTIONS.format, 'base64');
  assert.equal(DEFAULT_OPTIONS.direction, 'encode');
  assert.equal(DEFAULT_OPTIONS.algorithm, 'SHA-256');
});

test('sniffType names a downloaded file from its first bytes', () => {
  const kinds = [
    [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0], 'png', 'image/png'],
    [[0xff, 0xd8, 0xff, 0xe0], 'jpg', 'image/jpeg'],
    [[0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 'gif', 'image/gif'],
    [[0x25, 0x50, 0x44, 0x46, 0x2d, 0x31], 'pdf', 'application/pdf'],
    [[0x50, 0x4b, 0x03, 0x04], 'zip', 'application/zip'],
    [[0x1f, 0x8b, 0x08, 0x00], 'gz', 'application/gzip'],
    [[0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50], 'webp', 'image/webp'],
    [[0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45], 'bin', 'application/octet-stream'],
    [[1, 2, 3], 'bin', 'application/octet-stream'],
    [[], 'bin', 'application/octet-stream'],
  ];
  for (const [bytes, extension, mime] of kinds) assert.deepEqual(sniffType(Uint8Array.from(bytes)), { extension, mime });
  assert.deepEqual(sniffType(utf8Encode('hello'), true), { extension: 'txt', mime: 'text/plain;charset=utf-8' });
  assert.deepEqual(sniffType(utf8Encode('%PDF-1.7 and so on'), true), { extension: 'pdf', mime: 'application/pdf' });
  assert.equal(MAX_FILE_BYTES, 5 * 1024 * 1024);
  assert.equal(DISPLAY_LIMIT, 100000);
});

// ------------------------------------------------------- strings and source ----

test('strings: ten languages, translated, nothing left of the placeholder, every key in use', async () => {
  assert.deepEqual((await checkStrings()).filter((problem) => problem.includes('tools/encoder/')), []);
  const source = await readFile(new URL('../tools/encoder/tool.js', import.meta.url), 'utf8');
  const keys = Object.keys(strings.en);
  for (const lang of LANG_CODES) {
    const dict = strings[lang];
    assert.equal('comingSoon' in dict, false, lang);
    assert.deepEqual(Object.keys(dict).sort(), [...keys].sort(), lang);
    for (const key of keys) assert.doesNotMatch(dict[key], /coming soon|\bTODO\b|\bundefined\b|\[object/, `${lang}.${key}`);
    if (lang !== 'en') {
      for (const key of ['name', 'description', 'privacyHint', 'inputEncode', 'errBase64Length', 'noteBinary', 'aboutHash', 'optNoPadding']) {
        assert.notEqual(dict[key], strings.en[key], `${lang}.${key} is still English`);
      }
    }
    assert.ok(dict.keywords.split(',').length >= 5, `${lang} has search keywords`);
    assert.ok(dict.name.length <= 30, `${lang}: the name fits a card`);
  }
  // Every key is used by the tool, and every key the tool uses exists.
  for (const key of keys) {
    if (['name', 'description', 'keywords'].includes(key)) continue;
    assert.ok(source.includes(`'${key}'`), `strings key "${key}" is never used`);
  }
  const used = new Set();
  for (const match of source.matchAll(/\b(?:t|say)\(\s*'(\w+)'/g)) used.add(match[1]);
  for (const match of source.matchAll(/new CodecError\('(\w+)'/g)) used.add(match[1]);
  for (const match of source.matchAll(/key: '(\w+)'/g)) used.add(match[1]);
  for (const match of source.matchAll(/: '((?:fmt|about|opt)[A-Z]\w+)'/g)) used.add(match[1]);
  assert.ok(used.size > 40);
  for (const key of used) assert.ok(key in strings.en, `the tool uses "${key}", which strings.js does not have`);

  // Samples of code inside Arabic sentences are kept left-to-right, and French keeps its thin rules.
  assert.match(strings.ar.aboutHtml, /\u2066&lt;\u2069/);
  assert.match(strings.ar.aboutUrl, /\u2066%20\u2069/);
  assert.doesNotMatch(Object.values(strings.fr).join('\n'), / [:;?!\u00bb]/, 'French: a no-break space before : ; ? !');
  for (const lang of LANG_CODES) {
    // The samples are the same in every language.
    assert.ok(strings[lang].aboutHtml.includes('&lt;'), lang);
    assert.ok(strings[lang].aboutUrl.includes('%20'), lang);
    assert.ok(strings[lang].errUrlEscape.includes('%25'), lang);
    assert.ok(strings[lang].optNonAscii.includes('&#xE9;'), lang);
    assert.ok(strings[lang].aboutUnicode.includes('\\uXXXX'), lang);
  }
});

test('source: no HTML parsing of input, no network, no storage of text, safe to import outside a page', async () => {
  const source = await readFile(new URL('../tools/encoder/tool.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|createContextualFragment|\beval\(|new Function/);
  assert.doesNotMatch(source, /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|importScripts|https?:\/\/(?!\s)/);
  assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB|document\.cookie/);
  assert.doesNotMatch(source, /\(\?<[=!]/, 'no lookbehind: older Safari cannot parse it');
  for (const match of source.matchAll(/^import .* from '([^']+)';$/gm)) assert.match(match[1], /^\.\.?\//, 'imports are relative');
  // Only settings go into the store: one key, read at the start and read again
  // just before a change is written, so another tab's changes are kept.
  assert.deepEqual([...source.matchAll(/store\.(?:set|get)\('(\w+)'/g)].map((m) => m[1]).sort(), ['options', 'options', 'options']);
  // This file imported the module in Node, where there is no window or document.
  assert.equal(typeof globalThis.document, 'undefined');
  assert.equal(typeof tool.mount, 'function');
});

test('a megabyte is converted in a blink in every format', () => {
  const unit = 'Benri \u4fbf\u5229 text, with emoji ' + GRIN + ' and accents caf\u00e9 & <tags> 100% \\u0041. ';
  const text = unit.repeat(Math.ceil(1048576 / unit.length));
  assert.ok(text.length >= 1048576);
  const timed = (label, fn) => {
    const start = performance.now();
    const result = fn();
    const ms = performance.now() - start;
    assert.ok(ms < 2500, `${label} took ${Math.round(ms)} ms`);
    return result;
  };
  for (const format of ['base64', 'url', 'html', 'hex', 'unicode']) {
    const options = { format, direction: 'encode', nonAscii: true };
    const encoded = timed(`${format} encode`, () => convert(text, options));
    const decoded = timed(`${format} decode`, () => convert(encoded.output, { format, direction: 'decode' }));
    assert.equal(decoded.output === text, true, `${format} round trip of a megabyte`);
    timed(`${format} measure`, () => measure(encoded.output));
  }
  timed('measure', () => measure(text));
  timed('md5', () => md5(utf8Encode(text)));
  // Twice the input takes about twice the time, not four times: nothing quadratic.
  const time = (fn) => {
    let best = Infinity;
    for (let i = 0; i < 3; i += 1) {
      const start = performance.now();
      fn();
      best = Math.min(best, performance.now() - start);
    }
    return best;
  };
  const double = text + text;
  for (const format of ['base64', 'url', 'html', 'hex', 'unicode']) {
    const one = time(() => convert(text, { format }));
    const two = time(() => convert(double, { format }));
    assert.ok(two < one * 3.2 + 30, `${format}: ${Math.round(one)} ms for 1 MB, ${Math.round(two)} ms for 2 MB`);
  }
});

test('textDirection and dirFor: long text gets one direction, decided by its first letter', async () => {
  const { textDirection, dirFor } = await import('../tools/encoder/tool.js');
  assert.equal(textDirection('Hello \u0645\u0631\u062d\u0628\u0627'), 'ltr');
  assert.equal(textDirection('\u0645\u0631\u062d\u0628\u0627 Hello'), 'rtl');
  assert.equal(textDirection('123 \u05e9\u05dc\u05d5\u05dd abc'), 'rtl', 'digits and spaces do not decide');
  assert.equal(textDirection('"\u2026 (\u65e5\u672c\u8a9e)'), 'ltr');
  assert.equal(textDirection('\u{1E900}'), 'rtl', 'Adlam, beyond the BMP');
  assert.equal(textDirection('12345 +=/'), 'ltr');
  assert.equal(textDirection(''), 'ltr');
  assert.equal(textDirection('', '123', '\u0645', 'a'), 'rtl', 'the first piece that has a letter decides');
  assert.equal(textDirection('', 'a', '\u0645'), 'ltr');
  assert.equal(dirFor(''), 'auto');
  assert.equal(dirFor('', 'rtl'), 'rtl', 'an empty box takes the page\u2019s direction when one is given');
  assert.equal(dirFor('a', 'rtl'), 'auto');
  assert.equal(dirFor('\u0645'.repeat(20000)), 'auto');
  assert.equal(dirFor('\u0645'.repeat(20001)), 'rtl');
  assert.equal(dirFor('QmVucmk='.repeat(5000)), 'ltr');
});

// ---------------------------------------------------------- in the browser ----

const sel = (role) => `${ROOT} [data-role="${role}"]`;
const act = (name) => `${ROOT} [data-action="${name}"]`;
const opt = (name) => `${ROOT} input[data-option="${name}"]`;
const pick = (page, group, value) => page.click(`${ROOT} [data-role="${group}"] input[value="${value}"] + label`);
const picked = (page, group) => page.$eval(`${ROOT} [data-role="${group}"] input:checked`, (el) => el.value);
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const storedOptions = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('benri:encoder:options')));
const clipboard = (page) => page.evaluate(() => navigator.clipboard.readText());
const say = (template, vars = {}) => template.replace(/\{(\w+)\}/g, (_, name) => vars[name]);
// Quoted input is wrapped in invisible direction marks; they are not part of the wording.
const withoutMarks = (text) => text.replace(/[\u2066-\u2069]/g, '');
const en = strings.en;
const number = (n) => new Intl.NumberFormat('en-US').format(n);
const sizeLine = (chars, bytes) => say(en.size, { chars: number(chars), bytes: number(bytes) });

async function save(page, selector) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

async function visibleOptions(page) {
  return page.$$eval(`${ROOT} input[data-option]`, (boxes) => boxes.filter((box) => box.offsetParent !== null).map((box) => box.dataset.option));
}

test('browser: text is converted as it is typed; copy, swap and clear do what they say', async () => {
  const site = await open({ contextOptions: { permissions: ['clipboard-read', 'clipboard-write'] } });
  try {
    const { page } = site;
    await site.goto('encoder');
    const input = page.locator(sel('input'));
    const output = page.locator(sel('output'));

    // Empty, both boxes follow the page (so a placeholder starts on the
    // reader's side); with text in them, the text decides. Both have a label.
    assert.equal(await input.getAttribute('dir'), 'ltr');
    assert.equal(await output.getAttribute('dir'), 'ltr');
    assert.equal(await output.evaluate((el) => el.readOnly), true);
    assert.equal(await page.locator(ROOT).getByLabel(en.inputEncode, { exact: true }).count(), 1);
    assert.equal(await page.locator(ROOT).getByRole('textbox', { name: en.outEncoded, exact: true }).count(), 1);
    assert.equal(await picked(page, 'format'), 'base64');
    assert.equal(await picked(page, 'direction'), 'encode');
    assert.equal(await page.locator(sel('about')).textContent(), en.aboutBase64);
    // Nothing typed yet: nothing to copy, swap or clear, and no error.
    for (const name of ['copy', 'swap', 'clear']) assert.equal(await page.locator(act(name)).isDisabled(), true, name);
    assert.equal(await page.locator(sel('error')).isHidden(), true);
    assert.equal(await page.locator(act('download')).isHidden(), true);
    assert.equal(await input.getAttribute('aria-invalid'), null);
    assert.equal(await output.getAttribute('placeholder'), en.outputPlaceholder);

    // Every keystroke shows a result at once.
    const steps = [];
    for (const letter of 'foobar') {
      await input.press(letter);
      steps.push(await output.inputValue());
    }
    assert.deepEqual(steps, ['Zg==', 'Zm8=', 'Zm9v', 'Zm9vYg==', 'Zm9vYmE=', 'Zm9vYmFy']);
    assert.equal(await input.getAttribute('dir'), 'auto');
    assert.equal(await output.getAttribute('dir'), 'auto');

    await input.fill('Hello, \u65e5\u672c\u8a9e');
    assert.equal(await output.inputValue(), 'SGVsbG8sIOaXpeacrOiqng==');
    assert.equal(await page.locator(sel('in-size')).textContent(), sizeLine(10, 16));
    assert.equal(await page.locator(sel('out-size')).textContent(), sizeLine(24, 24));
    assert.equal(await page.locator(sel('out-label')).textContent(), en.outEncoded);
    // An emoji family is one character, 25 bytes.
    await input.fill(FAMILY);
    assert.equal(await page.locator(sel('in-size')).textContent(), sizeLine(1, 25));
    assert.equal(await output.inputValue(), '8J+RqOKAjfCfkanigI3wn5Gn4oCN8J+Rpg==');
    await input.fill('Hello, \u65e5\u672c\u8a9e');

    // A screen reader hears one line once the typing has paused.
    await page.waitForFunction((root) => document.querySelector(`${root} [role="status"]`).textContent !== '', ROOT);
    assert.equal(await page.locator(`${ROOT} [role="status"]`).textContent(), `${en.outEncoded}. ${sizeLine(24, 24)}`);

    await page.click(act('copy'));
    assert.equal(await clipboard(page), 'SGVsbG8sIOaXpeacrOiqng==');
    assert.equal(await page.locator(act('copy')).getAttribute('aria-label'), en.copyResult);

    // Swap: the result becomes the input and the direction flips.
    await page.click(act('swap'));
    assert.equal(await input.inputValue(), 'SGVsbG8sIOaXpeacrOiqng==');
    assert.equal(await picked(page, 'direction'), 'decode');
    assert.equal(await output.inputValue(), 'Hello, \u65e5\u672c\u8a9e');
    assert.equal(await page.locator(ROOT).getByLabel(en.inputDecode, { exact: true }).count(), 1);
    assert.equal(await page.locator(sel('out-label')).textContent(), en.outDecoded);
    assert.equal(await page.locator(sel('out-size')).textContent(), sizeLine(10, 16));
    assert.equal((await storedOptions(page)).direction, 'decode');
    await page.click(act('swap'));
    assert.equal(await input.inputValue(), 'Hello, \u65e5\u672c\u8a9e');
    assert.equal(await picked(page, 'direction'), 'encode');
    assert.equal(await output.inputValue(), 'SGVsbG8sIOaXpeacrOiqng==');

    // Arabic reads from the right in both boxes when it is what they hold.
    await input.fill('\u0645\u0631\u062d\u0628\u0627');
    assert.equal(await input.evaluate((el) => getComputedStyle(el).direction), 'rtl');
    assert.equal(await output.evaluate((el) => getComputedStyle(el).direction), 'ltr');
    assert.equal(await output.inputValue(), '2YXYsdit2KjYpw==');

    // An ordinary paste is the browser's own (so Ctrl+Z works) and converts at once.
    await input.fill('');
    await page.evaluate(() => navigator.clipboard.writeText('caf\u00e9 \u2615'));
    await input.focus();
    await page.keyboard.press('Control+V');
    assert.equal(await input.inputValue(), 'caf\u00e9 \u2615');
    assert.equal(await output.inputValue(), Buffer.from('caf\u00e9 \u2615').toString('base64'));
    await page.keyboard.press('Control+Z');
    assert.equal(await input.inputValue(), '');
    assert.equal(await output.inputValue(), '');

    // Clear empties both sides and puts the cursor back in the input.
    await input.fill('something');
    await page.click(act('clear'));
    assert.equal(await input.inputValue(), '');
    assert.equal(await output.inputValue(), '');
    assert.equal(await input.evaluate((el) => el === document.activeElement), true);
    assert.equal(await page.locator(sel('out-size')).isHidden(), true);
    assert.equal(await page.locator(sel('in-size')).textContent(), sizeLine(0, 0));
    for (const name of ['copy', 'swap', 'clear']) assert.equal(await page.locator(act(name)).isDisabled(), true, name);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('browser: every format in both directions, with its options', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto('encoder');
    const input = page.locator(sel('input'));
    const output = page.locator(sel('output'));
    const view = async (format, direction) => {
      await pick(page, 'format', format);
      await pick(page, 'direction', direction);
    };

    // Base64
    await input.fill('subjects?_d=1&x>y');
    assert.equal(await output.inputValue(), 'c3ViamVjdHM/X2Q9MSZ4Pnk=');
    assert.deepEqual(await visibleOptions(page), ['urlSafe', 'noPadding']);
    await page.check(opt('urlSafe'));
    assert.equal(await output.inputValue(), 'c3ViamVjdHM_X2Q9MSZ4Pnk=');
    await page.check(opt('noPadding'));
    assert.equal(await output.inputValue(), 'c3ViamVjdHM_X2Q9MSZ4Pnk');
    await page.uncheck(opt('urlSafe'));
    assert.equal(await output.inputValue(), 'c3ViamVjdHM/X2Q9MSZ4Pnk');
    await pick(page, 'direction', 'decode');
    assert.deepEqual(await visibleOptions(page), []);
    assert.equal(await page.locator(sel('options')).isHidden(), true);
    await input.fill('c3ViamVjdHM_X2Q9MSZ4Pnk');
    assert.equal(await output.inputValue(), 'subjects?_d=1&x>y');
    await input.fill(' 5pel5pys\n6Kqe ');
    assert.equal(await output.inputValue(), '\u65e5\u672c\u8a9e');

    // URL
    await view('url', 'encode');
    assert.equal(await page.locator(sel('about')).textContent(), en.aboutUrl);
    assert.deepEqual(await visibleOptions(page), ['wholeUrl']);
    await input.fill('a b&c=d/\u00e9');
    assert.equal(await output.inputValue(), 'a%20b%26c%3Dd%2F%C3%A9');
    await page.check(opt('wholeUrl'));
    assert.equal(await output.inputValue(), 'a%20b&c=d/%C3%A9');
    await pick(page, 'direction', 'decode');
    assert.deepEqual(await visibleOptions(page), ['plusAsSpace']);
    await input.fill('q=caf%C3%A9+au+lait');
    assert.equal(await output.inputValue(), 'q=caf\u00e9+au+lait');
    await page.check(opt('plusAsSpace'));
    assert.equal(await output.inputValue(), 'q=caf\u00e9 au lait');

    // HTML
    await view('html', 'encode');
    assert.deepEqual(await visibleOptions(page), ['nonAscii']);
    await input.fill('<p class="x">Tom & Jerry\'s caf\u00e9</p>');
    assert.equal(await output.inputValue(), '&lt;p class=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s caf\u00e9&lt;/p&gt;');
    await page.check(opt('nonAscii'));
    assert.equal(await output.inputValue(), '&lt;p class=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s caf&#xE9;&lt;/p&gt;');
    await pick(page, 'direction', 'decode');
    assert.deepEqual(await visibleOptions(page), []);
    await input.fill('&lt;b&gt;&copy; 2024 &#8212; caf&eacute; &#x1F600;&lt;/b&gt; &unknown; &notit;');
    assert.equal(await output.inputValue(), `<b>\u00a9 2024 \u2014 caf\u00e9 ${GRIN}</b> &unknown; \u00acit;`);
    // Markup in the input is text and nothing else: it is never parsed or run.
    await input.fill('&lt;img src=x onerror=&quot;window.hacked=1&quot;&gt;<img src=x onerror="window.hacked=2">');
    assert.equal(await output.inputValue(), '<img src=x onerror="window.hacked=1"><img src=x onerror="window.hacked=2">');
    assert.equal(await page.evaluate(() => window.hacked), undefined);
    assert.equal(await page.locator(`${ROOT} img`).count(), 0);

    // Hex
    await view('hex', 'encode');
    assert.deepEqual(await visibleOptions(page), ['hexSpaces', 'hexUpper']);
    await input.fill('Hi \u65e5');
    assert.equal(await output.inputValue(), '486920e697a5');
    await page.check(opt('hexSpaces'));
    assert.equal(await output.inputValue(), '48 69 20 e6 97 a5');
    await page.check(opt('hexUpper'));
    assert.equal(await output.inputValue(), '48 69 20 E6 97 A5');
    await pick(page, 'direction', 'decode');
    assert.deepEqual(await visibleOptions(page), []);
    await input.fill('0x48, 0x69');
    assert.equal(await output.inputValue(), 'Hi');
    await input.fill('48:69:20:E6:97:A5');
    assert.equal(await output.inputValue(), 'Hi \u65e5');

    // Unicode escapes
    await view('unicode', 'encode');
    assert.deepEqual(await visibleOptions(page), ['braces']);
    await input.fill(`caf\u00e9 ${GRIN}`);
    assert.equal(await output.inputValue(), 'caf\\u00e9 \\ud83d\\ude00');
    await page.check(opt('braces'));
    assert.equal(await output.inputValue(), 'caf\\u{e9} \\u{1f600}');
    await pick(page, 'direction', 'decode');
    await input.fill('\\u65e5\\u672c \\u{1F600} \\U0001F600 \\xe9');
    assert.equal(await output.inputValue(), `\u65e5\u672c ${GRIN} ${GRIN} \u00e9`);

    // The choices are remembered; the text is not part of them.
    assert.deepEqual(await storedOptions(page), {
      format: 'unicode',
      direction: 'decode',
      algorithm: 'SHA-256',
      urlSafe: false,
      noPadding: true,
      dataUri: false,
      wholeUrl: true,
      plusAsSpace: true,
      nonAscii: true,
      hexSpaces: true,
      hexUpper: true,
      braces: true,
    });
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('browser: input that cannot be decoded is explained next to the result, and marked on the input', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto('encoder');
    const input = page.locator(sel('input'));
    const output = page.locator(sel('output'));
    const error = page.locator(sel('error'));
    const errorText = async () => withoutMarks(await error.textContent());

    await pick(page, 'direction', 'decode');
    await input.fill('SGVsbG8*');
    assert.equal(await error.isVisible(), true);
    assert.equal(await errorText(), say(en.errBase64Char, { char: '*', position: 8 }));
    assert.equal(await input.getAttribute('aria-invalid'), 'true');
    assert.ok((await input.getAttribute('aria-describedby')).split(' ').includes(await error.getAttribute('id')));
    assert.equal(await page.locator(`${sel('result-panel')} ${'[data-role="error"]'}`).count(), 1, 'the message sits with the result');
    assert.equal(await output.inputValue(), '');
    assert.equal(await page.locator(act('copy')).isDisabled(), true);
    assert.equal(await page.locator(act('swap')).isDisabled(), true);
    // The error is announced once, after a pause.
    await page.waitForFunction((root) => document.querySelector(`${root} [role="status"]`).textContent !== '', ROOT);
    assert.equal(withoutMarks(await page.locator(`${ROOT} [role="status"]`).textContent()), say(en.errBase64Char, { char: '*', position: 8 }));

    // Fixing the input clears it at once.
    await input.fill('SGVsbG8=');
    assert.equal(await error.isHidden(), true);
    assert.equal(await input.getAttribute('aria-invalid'), null);
    assert.equal((await input.getAttribute('aria-describedby')).includes(await error.getAttribute('id')), false);
    assert.equal(await output.inputValue(), 'Hello');

    await input.fill('SGVsb');
    assert.equal(await errorText(), en.errBase64Length);
    await input.fill('SGVs=bG8=');
    assert.equal(await errorText(), say(en.errBase64Padding, { position: 5 }));

    await pick(page, 'format', 'url');
    await input.fill('%E0%A4%A');
    assert.equal(await errorText(), say(en.errUrlEscape, { sequence: '%A', position: 7 }));
    assert.equal(await input.getAttribute('aria-invalid'), 'true');
    await input.fill('%E0%A4');
    assert.equal(await errorText(), say(en.errUrlUtf8, { sequence: '%E0%A4', position: 1 }));
    await input.fill('%E0%A4%A8');
    assert.equal(await error.isHidden(), true);
    assert.equal(await output.inputValue(), '\u0928');

    await pick(page, 'format', 'hex');
    await input.fill('48 656');
    assert.equal(await errorText(), say(en.errHexOdd, { position: 4, count: 3 }));
    await input.fill('48 6g');
    assert.equal(await errorText(), say(en.errHexChar, { char: 'g', position: 5 }));

    await pick(page, 'format', 'unicode');
    await input.fill('\\u{110000}');
    assert.equal(await errorText(), say(en.errCodePoint, { escape: '\\u{110000}' }));

    // Changing direction makes the same text valid input again.
    await pick(page, 'direction', 'encode');
    assert.equal(await error.isHidden(), true);
    assert.equal(await input.getAttribute('aria-invalid'), null);

    // Half a surrogate pair is not an error, but the tool says what it did.
    await pick(page, 'format', 'base64');
    await input.evaluate((el) => {
      el.value = '\ud800x';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert.equal(await output.inputValue(), '77+9eA==');
    assert.equal(await page.locator(`${sel('notes')} .note`).textContent(), en.noteSurrogate);
    assert.equal(await error.isHidden(), true);
    await input.fill('fine');
    assert.equal(await page.locator(sel('notes')).isHidden(), true);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('browser: hashes of "abc" in every algorithm, with a copy button and a warning on the weak ones', async () => {
  const site = await open({ contextOptions: { permissions: ['clipboard-read', 'clipboard-write'] } });
  try {
    const { page } = site;
    await site.goto('encoder');
    const input = page.locator(sel('input'));
    const hash = page.locator(sel('hash'));
    const shows = (digest) => page.waitForFunction(({ selector, digest: wanted }) => document.querySelector(selector).textContent === wanted, { selector: sel('hash'), digest });

    await input.fill('abc');
    await pick(page, 'format', 'hash');
    assert.equal(await page.locator(sel('direction')).isHidden(), true);
    assert.equal(await page.locator(sel('algorithm')).isVisible(), true);
    assert.equal(await page.locator(sel('output')).isHidden(), true);
    assert.equal(await page.locator(act('swap')).isHidden(), true);
    assert.equal(await page.locator(sel('options')).isHidden(), true);
    assert.equal(await picked(page, 'algorithm'), 'SHA-256');
    assert.equal(await page.locator(ROOT).getByLabel(en.inputHash, { exact: true }).count(), 1);
    assert.equal(await page.locator(sel('about')).textContent(), en.aboutHash);

    const expected = { ...Object.fromEntries(Object.entries(SHA_VECTORS).map(([name, [abc]]) => [name, abc])), MD5: '900150983cd24fb0d6963f7d28e17f72' };
    for (const algorithm of ['SHA-256', 'SHA-1', 'SHA-384', 'SHA-512', 'MD5']) {
      await pick(page, 'algorithm', algorithm);
      await shows(expected[algorithm]);
      assert.equal(await page.locator(sel('out-label')).textContent(), say(en.outHash, { algorithm }));
      const notes = await page.locator(`${sel('notes')} .note`).allTextContents();
      assert.deepEqual(notes, WEAK_HASHES.includes(algorithm) ? [say(en.noteWeakHash, { algorithm })] : [], algorithm);
      await page.click(act('copy'));
      assert.equal(await clipboard(page), expected[algorithm]);
      assert.equal(await sideways(page) <= 0, true);
    }
    // The answer carries the site's marker, and is selectable text in a left-to-right box.
    assert.equal(await hash.evaluate((el) => el.classList.contains('result__value')), true);
    assert.equal(await hash.evaluate((el) => el.closest('.ltr') !== null), true);

    // Text is hashed as UTF-8; an empty input has no hash to show.
    await pick(page, 'algorithm', 'SHA-256');
    await input.fill('\u65e5\u672c\u8a9e');
    await shows('77710aedc74ecfa33685e33a6c7df5cc83004da1bdcef7fb280f5c2b2e97e0a5');
    await input.fill('');
    await shows('');
    assert.equal(await page.locator(act('copy')).isDisabled(), true);
    // The empty box says what will appear in it, and the marker is not drawn under nothing.
    assert.equal(await hash.isHidden(), true);
    assert.equal(await page.locator(`${sel('hash')} + span`).textContent(), en.outputPlaceholder);
    assert.equal(await page.locator(`${sel('hash')} + span`).isVisible(), true);
    // Typing fast never leaves an older hash on screen.
    await input.pressSequentially('abc');
    await shows(SHA_VECTORS['SHA-256'][0]);
    assert.equal(await hash.isVisible(), true);
    assert.equal(await page.locator(`${sel('hash')} + span`).isHidden(), true);
    assert.equal((await storedOptions(page)).format, 'hash');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('browser: without crypto.subtle the SHA hashes say why, in the reader\u2019s language, and MD5 still works', async () => {
  const site = await open({ lang: 'ja' });
  try {
    const { page } = site;
    await site.context.addInitScript(() => {
      Object.defineProperty(globalThis.crypto, 'subtle', { value: undefined, configurable: true });
    });
    await site.goto('encoder');
    assert.equal(await page.evaluate(() => globalThis.crypto.subtle), undefined);
    await page.fill(sel('input'), 'abc');
    await pick(page, 'format', 'hash');
    const error = page.locator(sel('error'));
    await error.waitFor({ state: 'visible' });
    assert.equal(await error.textContent(), strings.ja.errNoSubtle);
    assert.equal(await page.locator(sel('hash')).textContent(), '');
    assert.equal(await page.locator(sel('input')).getAttribute('aria-invalid'), null, 'the text is not what is wrong');
    await pick(page, 'algorithm', 'MD5');
    await page.waitForFunction((selector) => document.querySelector(selector).textContent === '900150983cd24fb0d6963f7d28e17f72', sel('hash'));
    assert.equal(await error.isHidden(), true);
    assert.equal(await page.locator(`${sel('notes')} .note`).textContent(), say(strings.ja.noteWeakHash, { algorithm: 'MD5' }));
    // The other formats do not need it at all.
    await pick(page, 'format', 'base64');
    assert.equal(await page.locator(sel('output')).inputValue(), 'YWJj');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('browser: a file is Base64-encoded, with a data: prefix on request, and a size limit that is explained', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto('encoder');
    const output = page.locator(sel('output'));
    const chooser = `${ROOT} input[type="file"]`;
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(randomBytes(seeded(5), 300))]);
    const base64 = png.toString('base64');
    const shows = (text) => page.waitForFunction(({ selector, text: wanted }) => document.querySelector(selector).value === wanted, { selector: sel('output'), text });

    assert.equal(await page.locator(act('file')).isVisible(), true);
    assert.equal(await page.locator(sel('drop-hint')).textContent(), say(en.dropHint, { limit: '5 MB' }));
    await page.fill(sel('input'), 'typed text');
    await page.setInputFiles(chooser, { name: 'pixel \u753b\u50cf.png', mimeType: 'image/png', buffer: png });
    await shows(base64);
    assert.equal(await page.locator(sel('file')).isVisible(), true);
    assert.equal(await page.locator(sel('file-name')).textContent(), 'pixel \u753b\u50cf.png');
    assert.equal(await page.locator(sel('file-size')).textContent(), say(en.sizeBytes, { bytes: '308' }));
    assert.equal(await page.locator(sel('input')).isHidden(), true);
    assert.equal(await page.locator(sel('out-size')).textContent(), sizeLine(base64.length, base64.length));
    assert.deepEqual(await visibleOptions(page), ['urlSafe', 'noPadding', 'dataUri']);

    await page.check(opt('urlSafe'));
    await page.check(opt('noPadding'));
    await shows(png.toString('base64url'));
    await page.check(opt('dataUri'));
    await shows(`data:image/png;base64,${base64}`);
    assert.equal(await page.locator(opt('urlSafe')).isDisabled(), true, 'a data: URI is always standard Base64');
    assert.equal(await page.locator(opt('noPadding')).isDisabled(), true);
    await page.uncheck(opt('dataUri'));
    assert.equal(await page.locator(opt('urlSafe')).isDisabled(), false);
    await shows(png.toString('base64url'));
    await page.uncheck(opt('urlSafe'));
    await page.uncheck(opt('noPadding'));
    await shows(base64);

    // Swap takes the Base64 as text and decodes it: the bytes are back, shown as hex because a PNG is not text.
    await page.click(act('swap'));
    assert.equal(await page.locator(sel('file')).isHidden(), true);
    assert.equal(await page.locator(sel('input')).inputValue(), base64);
    assert.equal(await page.locator(sel('out-label')).textContent(), en.outBytes);
    assert.equal(await output.inputValue(), png.toString('hex').replace(/../g, '$& ').trim());
    assert.equal(await page.locator(sel('out-size')).textContent(), say(en.sizeBytes, { bytes: '308' }));

    // Clear drops a chosen file too.
    await pick(page, 'direction', 'encode');
    await page.setInputFiles(chooser, { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Hello, \u65e5\u672c\u8a9e') });
    await shows('SGVsbG8sIOaXpeacrOiqng==');
    await page.click(act('clear'));
    assert.equal(await page.locator(sel('file')).isHidden(), true);
    assert.equal(await page.locator(sel('input')).isVisible(), true);
    assert.equal(await page.locator(sel('input')).inputValue(), '');
    assert.equal(await output.inputValue(), '');
    assert.deepEqual(await visibleOptions(page), ['urlSafe', 'noPadding']);

    // The same file can be chosen again straight away.
    await page.setInputFiles(chooser, { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Hello, \u65e5\u672c\u8a9e') });
    await shows('SGVsbG8sIOaXpeacrOiqng==');
    // Leaving Base64 encoding lets go of the file.
    await pick(page, 'format', 'hex');
    assert.equal(await page.locator(sel('file')).isHidden(), true);
    assert.equal(await page.locator(act('file')).isHidden(), true);
    assert.equal(await page.locator(sel('drop-hint')).isHidden(), true);

    // A file dropped on the input is taken from any view, and switches to Base64.
    const transfer = await page.evaluateHandle(() => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'dropped.jpg', { type: 'image/jpeg' }));
      return data;
    });
    await page.dispatchEvent(sel('input-panel'), 'dragover', { dataTransfer: transfer });
    await page.dispatchEvent(sel('input-panel'), 'drop', { dataTransfer: transfer });
    await shows('/9j/4A==');
    assert.equal(await picked(page, 'format'), 'base64');
    assert.equal(await picked(page, 'direction'), 'encode');
    assert.equal(await page.locator(sel('file-name')).textContent(), 'dropped.jpg');
    assert.equal(await page.locator(sel('input-panel')).evaluate((el) => el.style.outline), '', 'the drop highlight is gone');

    // Too large: a sentence with both sizes, and the previous file stays.
    const error = page.locator(sel('file-error'));
    assert.equal(await error.isHidden(), true);
    await page.setInputFiles(chooser, { name: 'huge.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(MAX_FILE_BYTES + 1) });
    await error.waitFor({ state: 'visible' });
    assert.equal(await error.textContent(), say(en.errFileTooBig, { size: '5.2 MB', limit: '5 MB' }));
    assert.equal(await error.getAttribute('role'), 'alert');
    assert.equal(await page.locator(sel('file-name')).textContent(), 'dropped.jpg');
    assert.equal(await output.inputValue(), '/9j/4A==');

    // Exactly at the limit is fine: seven megabytes of Base64, of which the box shows the start.
    const full = Buffer.alloc(MAX_FILE_BYTES, 0x61);
    await page.setInputFiles(chooser, { name: 'limit.txt', mimeType: 'text/plain', buffer: full });
    await page.waitForFunction((selector) => document.querySelector(selector).textContent === 'limit.txt', sel('file-name'), { timeout: 60000 });
    assert.equal(await error.isHidden(), true);
    assert.equal((await output.inputValue()).length, DISPLAY_LIMIT);
    const total = Math.ceil(MAX_FILE_BYTES / 3) * 4;
    assert.equal(await page.locator(`${sel('notes')} .note`).textContent(), say(en.noteTruncated, { shown: number(DISPLAY_LIMIT), total: number(total) }));
    assert.equal(await page.locator(sel('out-size')).textContent(), sizeLine(total, total));
    const saved = await save(page, act('download'));
    assert.equal(saved.name, 'encoded.txt');
    assert.equal(saved.bytes.length, total);
    assert.equal(saved.bytes.toString('latin1') === full.toString('base64'), true);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('browser: decoded bytes can be saved as a file with a fitting name', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto('encoder');
    const input = page.locator(sel('input'));
    const output = page.locator(sel('output'));
    const download = page.locator(act('download'));
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(randomBytes(seeded(6), 120))]);

    // While encoding short text there is nothing to download.
    await input.fill('Hello');
    assert.equal(await download.isHidden(), true);

    await pick(page, 'direction', 'decode');
    await input.fill(png.toString('base64'));
    assert.equal(await page.locator(sel('out-label')).textContent(), en.outBytes);
    assert.equal(await page.locator(`${sel('notes')} .note`).textContent(), en.noteBinary);
    assert.equal(await output.inputValue(), png.toString('hex').replace(/../g, '$& ').trim());
    assert.equal(await page.locator(act('swap')).isDisabled(), true, 'a hex preview is not something to encode again');
    assert.equal(await download.isVisible(), true);
    let saved = await save(page, act('download'));
    assert.equal(saved.name, 'decoded.png');
    assert.deepEqual(saved.bytes, png);

    // A data: URI pasted whole.
    await input.fill(`data:image/png;base64,${png.toString('base64')}`);
    assert.deepEqual(await page.locator(`${sel('notes')} .note`).allTextContents(), [en.noteDataUri, en.noteBinary]);
    saved = await save(page, act('download'));
    assert.deepEqual(saved.bytes, png);

    // More bytes than the preview shows: the note says so, the file has them all.
    const long = Buffer.from(randomBytes(seeded(8), BINARY_PREVIEW_BYTES + 1000));
    long[0] = 0xff;
    await input.fill(long.toString('base64'));
    assert.equal(await page.locator(`${sel('notes')} .note`).textContent(), say(en.noteBinaryCut, { shown: number(BINARY_PREVIEW_BYTES), total: number(long.length) }));
    assert.equal((await output.inputValue()).length, BINARY_PREVIEW_BYTES * 3 - 1);
    assert.equal(await page.locator(sel('out-size')).textContent(), say(en.sizeBytes, { bytes: number(long.length) }));
    saved = await save(page, act('download'));
    assert.equal(saved.name, 'decoded.bin');
    assert.deepEqual(saved.bytes, long);

    // Decoded text can be saved too, as UTF-8.
    await input.fill('SGVsbG8sIOaXpeacrOiqng==');
    assert.equal(await output.inputValue(), 'Hello, \u65e5\u672c\u8a9e');
    saved = await save(page, act('download'));
    assert.equal(saved.name, 'decoded.txt');
    assert.equal(saved.bytes.toString('utf8'), 'Hello, \u65e5\u672c\u8a9e');

    // Hex that is not text: nothing to show, everything to save.
    await pick(page, 'format', 'hex');
    await input.fill('ff d8 ff e0 00 10');
    assert.equal(await output.inputValue(), '');
    assert.equal(await page.locator(`${sel('notes')} .note`).textContent(), en.noteHexBinary);
    assert.equal(await page.locator(sel('out-size')).textContent(), say(en.sizeBytes, { bytes: '6' }));
    saved = await save(page, act('download'));
    assert.equal(saved.name, 'decoded.jpg');
    assert.deepEqual(saved.bytes, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]));

    await input.fill('');
    assert.equal(await download.isHidden(), true);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('browser: a megabyte pasted in does not freeze the page', async () => {
  const site = await open({ contextOptions: { permissions: ['clipboard-read', 'clipboard-write'] } });
  try {
    const { page } = site;
    await site.goto('encoder');
    const input = page.locator(sel('input'));
    const output = page.locator(sel('output'));
    const line = `Benri \u4fbf\u5229 text, with emoji ${GRIN} and accents caf\u00e9.\n`;
    const big = line.repeat(Math.ceil(1048576 / line.length));
    const expected = Buffer.from(big).toString('base64');
    assert.ok(big.length >= 1048576);

    // A real paste, from the clipboard, with the keyboard.
    await page.evaluate((text) => navigator.clipboard.writeText(text), big);
    await page.evaluate((selector) => {
      const box = document.querySelector(selector);
      window.pasteProbe = { beats: 0, longest: 0 };
      box.addEventListener('paste', () => {
        const probe = window.pasteProbe;
        probe.start = performance.now();
        let last = probe.start;
        const beat = () => {
          const now = performance.now();
          probe.longest = Math.max(probe.longest, now - last);
          probe.beats += 1;
          last = now;
          if (!probe.done) setTimeout(beat, 20);
        };
        setTimeout(beat, 0);
      }, { capture: true, once: true });
    }, sel('input'));
    await input.focus();
    await page.keyboard.press('Control+V');
    await page.waitForFunction((selector) => document.querySelector(selector).value !== '', sel('output'), { timeout: 60000 });
    const probe = await page.evaluate(() => {
      window.pasteProbe.done = true;
      return { ...window.pasteProbe, total: performance.now() - window.pasteProbe.start };
    });
    // Seven seconds with dir="auto" alone, a minute and a half with the browser's own paste: now about one.
    assert.ok(probe.total < 15000, `the result took ${Math.round(probe.total)} ms`);
    assert.ok(probe.longest < 10000, `the page was stuck for ${Math.round(probe.longest)} ms`);

    assert.equal((await input.inputValue()) === big, true, 'all of the text arrived');
    assert.equal(await input.getAttribute('dir'), 'ltr', 'long text gets one direction, so the browser can lay it out fast');
    assert.equal(await output.getAttribute('dir'), 'ltr');
    assert.equal((await output.inputValue()) === expected.slice(0, DISPLAY_LIMIT), true, 'the box shows the start');
    assert.equal(await page.locator(`${sel('notes')} .note`).textContent(), say(en.noteTruncated, { shown: number(DISPLAY_LIMIT), total: number(expected.length) }));
    assert.equal(await page.locator(sel('in-size')).textContent(), sizeLine(graphemes(big), Buffer.byteLength(big)));
    assert.equal(await page.locator(sel('out-size')).textContent(), sizeLine(expected.length, expected.length));

    // Copy and Download give all of it.
    await page.click(act('copy'));
    assert.equal((await clipboard(page)) === expected, true, 'Copy takes the whole result');
    const saved = await save(page, act('download'));
    assert.equal(saved.name, 'encoded.txt');
    assert.equal(saved.bytes.toString('latin1') === expected, true);

    // Swap moves the whole result across, not just what was visible, and decodes it.
    await page.click(act('swap'));
    assert.equal((await input.inputValue()) === expected, true);
    assert.equal(await input.getAttribute('dir'), 'ltr');
    assert.equal(await picked(page, 'direction'), 'decode');
    const shown = await output.inputValue();
    assert.equal(shown.length <= DISPLAY_LIMIT && shown.length >= DISPLAY_LIMIT - 1, true);
    assert.equal(big.startsWith(shown), true);
    assert.equal(/[\ud800-\udbff]$/.test(shown), false, 'the cut never splits an emoji in two');
    assert.equal(await page.locator(sel('out-size')).textContent(), sizeLine(graphemes(big), Buffer.byteLength(big)));
    await page.click(act('copy'));
    assert.equal((await clipboard(page)) === big, true);

    // While the text is long, typing waits for a pause before converting again.
    const early = await page.evaluate(({ inputSelector, errorSelector }) => {
      const box = document.querySelector(inputSelector);
      box.setRangeText('*', box.value.length, box.value.length, 'end');
      box.dispatchEvent(new Event('input', { bubbles: true }));
      return document.querySelector(errorSelector).hidden;
    }, { inputSelector: sel('input'), errorSelector: sel('error') });
    assert.equal(early, true, 'nothing is converted inside the keystroke');
    await page.locator(sel('error')).waitFor({ state: 'visible' });
    assert.equal(withoutMarks(await page.locator(sel('error')).textContent()), say(en.errBase64Char, { char: '*', position: number(expected.length + 1) }));
    assert.equal(await input.getAttribute('aria-invalid'), 'true');

    // Back to empty boxes: they follow the page again.
    await page.click(act('clear'));
    assert.equal(await input.getAttribute('dir'), 'ltr');
    assert.equal(await output.getAttribute('dir'), 'ltr');

    // A megabyte and a half of Base64 is pasted by the browser itself, with the
    // direction settled before it lands, and Ctrl+Z takes it back.
    await page.evaluate((text) => navigator.clipboard.writeText(text), expected);
    await page.evaluate((selector) => {
      const box = document.querySelector(selector);
      window.dirAtInput = null;
      box.addEventListener('beforeinput', (event) => {
        window.pasteKind = event.inputType;
        queueMicrotask(() => {
          window.dirAtInput = box.getAttribute('dir');
        });
      }, { once: true });
    }, sel('input'));
    await input.focus();
    const before = Date.now();
    await page.keyboard.press('Control+V');
    await page.waitForFunction((selector) => document.querySelector(selector).value !== '', sel('output'), { timeout: 60000 });
    assert.ok(Date.now() - before < 15000, `pasting Base64 took ${Date.now() - before} ms`);
    assert.equal(await page.evaluate(() => window.pasteKind), 'insertFromPaste');
    assert.equal(await page.evaluate(() => window.dirAtInput), 'ltr', 'the direction is fixed before the browser lays the paste out');
    assert.equal((await input.inputValue()) === expected, true);
    assert.equal(big.startsWith(await output.inputValue()), true);
    await input.focus();
    await page.keyboard.press('Control+Z');
    await page.waitForFunction((selector) => document.querySelector(selector).value === '', sel('input'));
    await page.waitForFunction((selector) => document.querySelector(selector).value === '', sel('output'));
    assert.equal(await input.getAttribute('dir'), 'ltr');

    await pick(page, 'direction', 'encode');
    await input.fill('abc');
    assert.equal(await output.inputValue(), 'YWJj');

    // A long paste lands where the cursor is, replacing what is selected, with plain line feeds.
    const arabic = '\u0645\u0631\u062d\u0628\u0627 \u0628\u0627\u0644\u0639\u0627\u0644\u0645\r\n'.repeat(2500);
    await page.evaluate((text) => navigator.clipboard.writeText(text), arabic);
    await input.evaluate((box) => {
      box.focus();
      box.setSelectionRange(1, 2);
    });
    await page.keyboard.press('Control+V');
    const pasted = `a${arabic.replace(/\r\n/g, '\n')}c`;
    await page.waitForFunction(({ selector, length }) => document.querySelector(selector).value.length === length, { selector: sel('input'), length: pasted.length });
    assert.equal((await input.inputValue()) === pasted, true);
    assert.equal(await input.getAttribute('dir'), 'ltr', 'the first letter decides, as with dir="auto"');
    await page.waitForFunction(({ selector, length }) => document.querySelector(selector).value.length === length, { selector: sel('output'), length: Buffer.from(pasted).toString('base64').length });
    // Long Arabic on its own reads from the right, in the input and as a decoded result.
    await page.click(act('clear'));
    await input.focus();
    await page.keyboard.press('Control+V');
    await page.waitForFunction((selector) => document.querySelector(selector).value !== '', sel('output'));
    assert.equal(await input.getAttribute('dir'), 'rtl');
    assert.equal(await output.getAttribute('dir'), 'ltr');
    await page.click(act('swap'));
    assert.equal(await input.getAttribute('dir'), 'ltr');
    assert.equal(await output.getAttribute('dir'), 'rtl');
    assert.equal((await output.inputValue()) === arabic.replace(/\r\n/g, '\n'), true);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('browser: all ten languages at 320 px: translated, nothing sideways, no errors', async () => {
  const site = await open({ viewport: { width: 320, height: 640 } });
  try {
    const { page } = site;
    const camelKeys = Object.keys(en).filter((key) => /[a-z][A-Z]/.test(key));
    const check = async (label) => {
      assert.equal(await sideways(page) <= 0, true, `${label} scrolls sideways`);
      const text = await page.locator(ROOT).innerText();
      assert.doesNotMatch(text, /\{[a-z][A-Za-z]*\}/, `${label} shows a placeholder`);
      for (const key of camelKeys) assert.equal(text.includes(key), false, `${label} shows the key "${key}"`);
    };
    const awkward = '%E0%A4%A*\u65e5\u672c\u8a9e\\u{110000}';
    for (const lang of LANG_CODES) {
      const dict = strings[lang];
      await site.goto('encoder', { lang });
      assert.equal(await page.locator(`${sel('format')} legend`).textContent(), dict.formatLabel, lang);
      assert.equal(await page.locator(`${sel('direction')} legend`).textContent(), dict.directionLabel, lang);
      assert.equal(await page.locator(ROOT).getByLabel(dict.inputEncode, { exact: true }).count(), 1, lang);
      assert.equal(await page.evaluate(() => document.documentElement.dir), lang === 'ar' ? 'rtl' : 'ltr');
      const errorsSeen = new Set();
      for (const format of FORMATS) {
        await pick(page, 'format', format);
        assert.equal(await page.locator(sel('about')).textContent(), dict[`about${format[0].toUpperCase()}${format.slice(1)}`], `${lang} ${format}`);
        if (format === 'hash') {
          for (const algorithm of ['SHA-512', 'MD5']) {
            await pick(page, 'algorithm', algorithm);
            await page.fill(sel('input'), awkward);
            await page.waitForFunction((selector) => document.querySelector(selector).textContent !== '', sel('hash'));
            assert.equal(await page.locator(sel('out-label')).textContent(), say(dict.outHash, { algorithm }), lang);
            await check(`${lang} hash ${algorithm}`);
          }
          continue;
        }
        for (const direction of ['encode', 'decode']) {
          await pick(page, 'direction', direction);
          await page.fill(sel('input'), '');
          await check(`${lang} ${format} ${direction} empty`);
          await page.fill(sel('input'), awkward);
          const error = page.locator(sel('error'));
          if (await error.isVisible()) errorsSeen.add(format);
          else assert.equal(await page.locator(sel('out-label')).textContent(), direction === 'encode' ? dict.outEncoded : dict.outDecoded, `${lang} ${format}`);
          await check(`${lang} ${format} ${direction}`);
          // The long result of a long input must wrap inside its box too.
          await page.fill(sel('input'), 'https://example.com/a-very-long-address/without-any-space/'.repeat(8));
          await check(`${lang} ${format} ${direction} long`);
        }
      }
      assert.deepEqual([...errorsSeen].sort(), ['base64', 'hex', 'unicode', 'url'], `${lang}: each decoder explained its problem`);
      // A chosen file, the too-large message and the binary note.
      await pick(page, 'format', 'base64');
      await pick(page, 'direction', 'decode');
      await page.fill(sel('input'), '/9j/4AAQSkZJRgABAQ==');
      assert.equal(await page.locator(`${sel('notes')} .note`).textContent(), dict.noteBinary, lang);
      assert.equal(await page.locator(sel('out-label')).textContent(), dict.outBytes, lang);
      await check(`${lang} binary`);
      await pick(page, 'direction', 'encode');
      await page.setInputFiles(`${ROOT} input[type="file"]`, { name: 'a-file-with-a-very-long-name-that-has-to-wrap-somewhere.png', mimeType: 'image/png', buffer: Buffer.from([1, 2, 3]) });
      await page.locator(sel('file')).waitFor({ state: 'visible' });
      assert.equal(await page.locator(`${sel('file')} .field__label`).textContent(), dict.fileLabel, lang);
      await check(`${lang} file`);
      await page.setInputFiles(`${ROOT} input[type="file"]`, { name: 'big.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(MAX_FILE_BYTES + 1) });
      await page.locator(sel('file-error')).waitFor({ state: 'visible' });
      await check(`${lang} file too large`);
      await page.click(act('clear'));
      // The page title and heading are in the language as well.
      assert.equal(await page.locator('h1').first().textContent(), dict.name, lang);
    }
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('browser: in Arabic, code samples inside sentences keep their own left-to-right order', async () => {
  const site = await open({ lang: 'ar', viewport: { width: 360, height: 740 } });
  try {
    const { page } = site;
    await site.goto('encoder');
    // Every sample wrapped in direction isolates (%20, &lt;, data:, \uXXXX, quoted
    // input in error messages): its characters must run left to right on screen.
    const samples = () =>
      page.evaluate((root) => {
        const walker = document.createTreeWalker(document.querySelector(root), NodeFilter.SHOW_TEXT);
        const found = [];
        let node;
        while ((node = walker.nextNode())) {
          if (!node.parentElement || node.parentElement.offsetParent === null) continue;
          const text = node.data;
          let start = -1;
          for (let i = 0; i < text.length; i += 1) {
            if (text[i] === '\u2066' || text[i] === '\u2068') start = i;
            else if (text[i] === '\u2069' && start >= 0) {
              const lines = new Map();
              for (let k = start + 1; k < i; k += 1) {
                if (/\s/.test(text[k])) continue;
                const range = document.createRange();
                range.setStart(node, k);
                range.setEnd(node, k + 1);
                const box = range.getBoundingClientRect();
                const line = Math.round(box.top);
                if (!lines.has(line)) lines.set(line, []);
                lines.get(line).push(box.left);
              }
              let inOrder = true;
              for (const xs of lines.values()) for (let k = 1; k < xs.length; k += 1) if (xs[k] <= xs[k - 1]) inOrder = false;
              found.push({ sample: text.slice(start + 1, i), inOrder });
              start = -1;
            }
          }
        }
        return found;
      }, ROOT);
    const seen = new Set();
    const collect = async (view) => {
      for (const { sample, inOrder } of await samples()) {
        assert.equal(inOrder, true, `${view}: "${sample}" is shown out of order`);
        seen.add(sample);
      }
    };
    for (const format of FORMATS) {
      await pick(page, 'format', format);
      for (const direction of format === 'hash' ? ['encode'] : ['encode', 'decode']) {
        if (format !== 'hash') await pick(page, 'direction', direction);
        await page.fill(sel('input'), '%E0%A4%A*\u65e5\\u{110000}');
        await collect(`${format} ${direction}`);
      }
    }
    await pick(page, 'format', 'base64');
    await pick(page, 'direction', 'encode');
    await page.setInputFiles(`${ROOT} input[type="file"]`, { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from([1, 2, 3]) });
    await page.locator(sel('file')).waitFor({ state: 'visible' });
    await collect('file');
    for (const sample of ['%20', '&lt;', '<', '&#xE9;', 'data:', '\\uXXXX', '\\u{\u2026}', '%A', '\\u{110000}', '/ ? : & = #', '0x']) assert.ok(seen.has(sample), `saw ${sample}`);
    // A lone "<" would be mirrored into ">" by the right-to-left text around it; inside its isolate it is not.
    assert.match(strings.ar.aboutHtml, /\u2066<\u2069/);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('browser: settings are remembered, text never is, and it is forgotten on leaving', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto('encoder');
    const secret = 'secret-marker \u65e5\u672c\u8a9e';
    await pick(page, 'format', 'hex');
    await page.check(opt('hexSpaces'));
    await page.fill(sel('input'), secret);
    const hex = Buffer.from(secret).toString('hex').replace(/../g, '$& ').trim();
    assert.equal(await page.locator(sel('output')).inputValue(), hex);

    // A change of language keeps the text, the result and the settings.
    await page.selectOption('#lang-select', 'ja');
    await page.waitForFunction(({ selector, text }) => document.querySelector(selector)?.textContent === text, { selector: `${sel('format')} legend`, text: strings.ja.formatLabel });
    assert.equal(await page.locator(sel('input')).inputValue(), secret);
    assert.equal(await page.locator(sel('output')).inputValue(), hex);
    assert.equal(await picked(page, 'format'), 'hex');
    assert.equal(await page.locator(opt('hexSpaces')).isChecked(), true);
    assert.equal(await page.locator(sel('out-label')).textContent(), strings.ja.outEncoded);
    assert.equal(await page.locator(sel('in-size')).textContent(), say(strings.ja.size, { chars: '17', bytes: '23' }));
    assert.equal(await page.locator(`${ROOT} .note`).last().textContent(), strings.ja.privacyHint);

    // A chosen file survives it as well.
    await pick(page, 'format', 'base64');
    await page.setInputFiles(`${ROOT} input[type="file"]`, { name: 'keep.bin', mimeType: 'application/octet-stream', buffer: Buffer.from([0xfb, 0xff]) });
    await page.waitForFunction((selector) => document.querySelector(selector).value === '+/8=', sel('output'));
    await page.selectOption('#lang-select', 'de');
    await page.waitForFunction(({ selector, text }) => document.querySelector(selector)?.textContent === text, { selector: `${sel('format')} legend`, text: strings.de.formatLabel });
    assert.equal(await page.locator(sel('file-name')).textContent(), 'keep.bin');
    assert.equal(await page.locator(sel('output')).inputValue(), '+/8=');
    await page.click(act('clear'));
    await page.fill(sel('input'), secret);

    // Nothing typed is in storage or in the address: only the settings are.
    const kept = await page.evaluate(() => ({ local: JSON.stringify(Object.entries(localStorage)), session: JSON.stringify(Object.entries(sessionStorage)), address: location.href, cookie: document.cookie }));
    for (const where of Object.values(kept)) {
      assert.equal(where.includes('secret-marker'), false);
      assert.equal(where.includes(Buffer.from(secret).toString('base64').slice(0, 12)), false);
      assert.equal(where.includes('\u65e5\u672c\u8a9e'), false);
    }
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('benri:encoder:'))), ['benri:encoder:options']);
    assert.deepEqual(await storedOptions(page), { ...DEFAULT_OPTIONS, hexSpaces: true });

    // Leaving the tool forgets the text; the settings stay.
    await page.evaluate(() => {
      location.hash = '#/text-counter';
    });
    await page.waitForSelector('#tool-text-counter > *');
    await page.evaluate(() => {
      location.hash = '#/encoder';
    });
    await page.waitForSelector(`${ROOT} > *`);
    assert.equal(await page.locator(sel('input')).inputValue(), '');
    assert.equal(await page.locator(sel('output')).inputValue(), '');
    await pick(page, 'format', 'hex');
    assert.equal(await page.locator(opt('hexSpaces')).isChecked(), true);

    // After a reload the settings are back and the text is not.
    await pick(page, 'direction', 'decode');
    await page.fill(sel('input'), '48 69');
    await page.reload();
    await page.waitForSelector(`${ROOT} > *`);
    assert.equal(await picked(page, 'format'), 'hex');
    assert.equal(await picked(page, 'direction'), 'decode');
    assert.equal(await page.locator(sel('input')).inputValue(), '');
    assert.equal(await page.locator(ROOT).getByLabel(strings.de.inputDecode, { exact: true }).count(), 1);

    // Whatever is in storage, the tool starts.
    for (const junk of ['{"format":"nope","direction":7,"hexUpper":"yes","algorithm":"CRC"}', '"text"', 'not json at all', '[1,2,3]', 'null']) {
      await page.evaluate((value) => localStorage.setItem('benri:encoder:options', value), junk);
      await page.reload();
      await page.waitForSelector(`${ROOT} > *`);
      assert.equal(await picked(page, 'format'), 'base64', junk);
      assert.equal(await picked(page, 'direction'), 'encode', junk);
      await page.fill(sel('input'), 'abc');
      assert.equal(await page.locator(sel('output')).inputValue(), 'YWJj');
    }
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('browser: the entity decoder agrees with Chromium\u2019s own HTML parser', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto('encoder');
    // Thousands of awkward strings built from the pieces references are made of.
    // No "<", carriage return or NUL: the parser treats those specially before
    // references come into it at all.
    const random = seeded(2231);
    const names = [...htmlEntities().keys()];
    const pieces = ['&', '&', '&', '&#', '&#x', '&#X', ';', ';', ' ', 'a', 'x', 'X', 'g', '0', '1', '9', '65', '128', '150', '159', '1114111', '1114112', '55296', 'D800', '10FFFF', '110000', 'FFFF', '80', '9f', '0', '00041', 'amp', 'lt', 'gt', 'not', 'notin', 'copy', 'AElig', 'there4', 'frac12', 'sup2', 'Aacute', 'para', 'quot', 'QUOT', 'nbsp', '=', '\u00e9', '\u65e5', '\n'];
    const corpus = [];
    for (let i = 0; i < 6000; i += 1) {
      let text = '';
      const length = 1 + pickInt(random, 7);
      for (let k = 0; k < length; k += 1) text += random() < 0.15 ? names[pickInt(random, names.length)] : pieces[pickInt(random, pieces.length)];
      corpus.push(text);
    }
    for (const name of names) corpus.push(`&${name};`, `x&${name} y`, `&${name}z;`, `&${name.slice(0, -1)};`);
    const result = await page.evaluate(async (texts) => {
      const { decodeHtml: decode } = await import('/tools/encoder/tool.js');
      // Test only: the tool itself never hands anything to the parser. One whole
      // document, so the real tokenizer reads it (element.innerHTML takes a
      // shortcut in Chromium that turns "&#x;" into U+FFFD, against the standard).
      const parsed = new DOMParser().parseFromString(`<!doctype html><body>${texts.map((text) => `<p>${text}</p>`).join('')}`, 'text/html');
      const paragraphs = parsed.querySelectorAll('body > p');
      const differences = [];
      texts.forEach((text, i) => {
        const expected = paragraphs[i].textContent;
        const actual = decode(text);
        if (actual !== expected) differences.push([text, actual, expected]);
      });
      return { checked: paragraphs.length, differences: differences.slice(0, 10), count: differences.length };
    }, corpus);
    assert.equal(result.checked, corpus.length);
    assert.deepEqual(result.differences, []);
    assert.equal(result.count, 0);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('browser: on a phone the controls are big enough, long results wrap, and the result follows the input', async () => {
  const site = await open({ viewport: { width: 360, height: 740 }, lang: 'de' });
  try {
    const { page } = site;
    await site.goto('encoder');
    await page.fill(sel('input'), 'Stra\u00dfenbahnhaltestelle '.repeat(40));
    const small = async (label) => {
      // (The options of a segmented control are 36 px inside a 44 px bar: shared design.)
      const tooSmall = await page.$$eval(`${ROOT} button, ${ROOT} .segmented, ${ROOT} label.check`, (nodes) =>
        nodes
          .filter((node) => node.offsetParent !== null)
          .map((node) => ({ text: node.textContent.trim().slice(0, 40), height: node.getBoundingClientRect().height, width: node.getBoundingClientRect().width }))
          .filter((box) => box.height < 43.5 || box.width < 43.5),
      );
      assert.deepEqual(tooSmall, [], label);
      assert.equal(await sideways(page) <= 0, true, label);
    };
    await small('base64');
    for (const format of ['url', 'html', 'hex', 'unicode', 'hash']) {
      await pick(page, 'format', format);
      await small(format);
    }
    await pick(page, 'algorithm', 'SHA-512');
    await page.waitForFunction((selector) => document.querySelector(selector).textContent.length === 128, sel('hash'));
    await small('SHA-512');
    const box = await page.locator(sel('hash')).evaluate((el) => {
      const outer = el.parentElement.getBoundingClientRect();
      return { lines: el.getClientRects().length, inside: Array.from(el.getClientRects()).every((r) => r.left >= outer.left - 0.5 && r.right <= outer.right + 0.5) };
    });
    assert.ok(box.lines >= 3, 'a 128-digit hash wraps over several lines');
    assert.equal(box.inside, true, 'and stays inside its box');

    // One column: input first, then the result, then the options.
    await pick(page, 'format', 'base64');
    const order = await page.evaluate((root) => ['input-panel', 'result-panel', 'options'].map((role) => Math.round(document.querySelector(`${root} [data-role="${role}"]`).getBoundingClientRect().top)), ROOT);
    assert.ok(order[0] < order[1] && order[1] < order[2], `panels are stacked in reading order: ${order}`);
    const widths = await page.evaluate((root) => ['input-panel', 'result-panel'].map((role) => Math.round(document.querySelector(`${root} [data-role="${role}"]`).getBoundingClientRect().width)), ROOT);
    assert.equal(widths[0], widths[1]);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
  // On a wide screen the result sits beside the input, top edges level.
  const wide = await open({ viewport: { width: 1280, height: 800 } });
  try {
    await wide.goto('encoder');
    const boxes = await wide.page.evaluate((root) => ['input-panel', 'result-panel'].map((role) => {
      const r = document.querySelector(`${root} [data-role="${role}"]`).getBoundingClientRect();
      return { top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width) };
    }), ROOT);
    assert.equal(boxes[0].top, boxes[1].top);
    assert.ok(boxes[0].left < boxes[1].left);
    assert.equal(boxes[0].width, boxes[1].width);
    const tops = await wide.page.evaluate((root) => ['input', 'output'].map((role) => Math.round(document.querySelector(`${root} [data-role="${role}"]`).getBoundingClientRect().top)), ROOT);
    assert.equal(tops[0], tops[1], 'the two boxes line up');
    assert.deepEqual(wide.errors, []);
  } finally {
    await wide.close();
  }
});

// ------------------------------------------------- found in the review ----

test('browser: in Arabic the empty boxes start on the right; typed Latin text still reads from the left', async () => {
  const site = await open({ lang: 'ar', viewport: { width: 360, height: 740 } });
  try {
    const { page } = site;
    await site.goto('encoder');
    const input = page.locator(sel('input'));
    const output = page.locator(sel('output'));
    const direction = (box) => box.evaluate((el) => getComputedStyle(el).direction);
    const code = (box) => box.evaluate((el) => el.classList.contains('mono'));
    // An empty dir="auto" box is left to right, so the Arabic placeholder would start on the wrong side.
    assert.equal(await direction(input), 'rtl');
    assert.equal(await direction(output), 'rtl');
    // A placeholder is a sentence: it is not set in the monospace font meant for code.
    assert.equal(await code(output), false);
    await input.fill('Hello');
    assert.equal(await direction(input), 'ltr');
    assert.equal(await direction(output), 'ltr');
    assert.equal(await output.inputValue(), 'SGVsbG8=');
    assert.equal(await code(output), true);
    assert.equal(await code(input), false);
    await page.click(act('clear'));
    assert.equal(await direction(input), 'rtl');
    assert.equal(await direction(output), 'rtl');
    assert.equal(await code(output), false);
    await pick(page, 'direction', 'decode');
    assert.equal(await code(input), false);
    await input.fill('SGVsbG8=');
    assert.equal(await code(input), true);
    assert.equal(await code(output), false);
    await page.click(act('swap'));
    assert.equal(await code(input), false);
    assert.equal(await code(output), true);
    await page.click(act('clear'));
    await pick(page, 'direction', 'encode');
    // And when the last character is deleted by hand.
    await input.fill('a');
    await input.press('Backspace');
    assert.equal(await direction(input), 'rtl');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('browser: where Intl cannot name units (Safari before 14.1), sizes are still written in the reader\u2019s language', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.context.addInitScript(() => {
      const Real = Intl.NumberFormat;
      const NumberFormat = function NumberFormat(locales, options) {
        if (options && options.style === 'unit') throw new RangeError('Invalid option : style');
        return new Real(locales, options);
      };
      NumberFormat.prototype = Real.prototype;
      NumberFormat.supportedLocalesOf = Real.supportedLocalesOf.bind(Real);
      Intl.NumberFormat = NumberFormat;
    });
    const locales = { de: 'de', fr: 'fr', ar: 'ar-u-nu-latn', ja: 'ja', en: 'en' };
    for (const [lang, locale] of Object.entries(locales)) {
      await site.goto('encoder', { lang });
      const words = strings[lang];
      const mb = (n) => say(words.megabytes, { n: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n) });
      const hint = await page.locator(sel('drop-hint')).textContent();
      assert.equal(hint, say(words.dropHint, { limit: mb(5) }), lang);
      await page.setInputFiles(`${ROOT} input[type="file"]`, { name: 'huge.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(MAX_FILE_BYTES + 1) });
      const error = page.locator(sel('file-error'));
      await error.waitFor({ state: 'visible' });
      const message = await error.textContent();
      assert.equal(message, say(words.errFileTooBig, { size: mb((MAX_FILE_BYTES + 1) / 1e6), limit: mb(5) }), lang);
      if (lang !== 'en') assert.doesNotMatch(`${hint} ${message}`, /megabyte/i, `${lang}: no English unit name`);
    }
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('browser: two tabs change different settings, and neither undoes the other\u2019s', async () => {
  const site = await open();
  try {
    const { page, context } = site;
    await site.goto('encoder');
    const other = await context.newPage();
    const otherErrors = [];
    other.on('pageerror', (err) => otherErrors.push(err.message));
    other.on('console', (msg) => msg.type() === 'error' && otherErrors.push(msg.text()));
    await other.goto(page.url());
    await other.waitForSelector(`${ROOT} > *`);

    // The second tab switches to hex; the first, still showing Base64, then ticks URL-safe.
    await pick(other, 'format', 'hex');
    await page.check(opt('urlSafe'));
    assert.deepEqual(await storedOptions(page), { ...DEFAULT_OPTIONS, format: 'hex', urlSafe: true });
    // And the other way round.
    await other.check(opt('hexUpper'));
    assert.deepEqual(await storedOptions(page), { ...DEFAULT_OPTIONS, format: 'hex', urlSafe: true, hexUpper: true });
    await pick(page, 'direction', 'decode');
    assert.deepEqual(await storedOptions(page), { ...DEFAULT_OPTIONS, format: 'hex', direction: 'decode', urlSafe: true, hexUpper: true });
    // Damaged storage in between is replaced, not merged.
    await page.evaluate(() => localStorage.setItem('benri:encoder:options', '{"format":7'));
    await other.uncheck(opt('hexUpper'));
    assert.deepEqual(await storedOptions(page), DEFAULT_OPTIONS);
    assert.deepEqual(site.errors, []);
    assert.deepEqual(otherErrors, []);
  } finally {
    await site.close();
  }
});

test('browser: a change of language straight after a keystroke in long text keeps that keystroke', async () => {
  const site = await open();
  try {
    const { page } = site;
    await site.goto('encoder');
    const long = 'a'.repeat(25000); // past the 20,000 characters converted on every keystroke
    await page.fill(sel('input'), long);
    await page.waitForFunction((selector) => document.querySelector(selector).value !== '', sel('output'));
    // The keystroke and the change of language land inside the pause before the text is converted.
    await page.evaluate((selector) => {
      const box = document.querySelector(selector);
      box.setRangeText('Z', box.value.length, box.value.length, 'end');
      box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'Z' }));
      const language = document.querySelector('#lang-select');
      language.value = 'ja';
      language.dispatchEvent(new Event('change', { bubbles: true }));
    }, sel('input'));
    await page.waitForFunction(({ selector, text }) => document.querySelector(selector)?.textContent === text, { selector: `${sel('format')} legend`, text: strings.ja.formatLabel });
    const kept = await page.locator(sel('input')).inputValue();
    assert.equal(kept.length, long.length + 1);
    assert.equal(kept.endsWith('aZ'), true);
    await page.waitForFunction(({ selector, expected }) => document.querySelector(selector).value === expected, { selector: sel('output'), expected: Buffer.from(`${long}Z`).toString('base64').slice(0, DISPLAY_LIMIT) });
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

// Choices per row of a segmented switch, top to bottom.
const rowsOf = (page, group) =>
  page.$$eval(`${ROOT} [data-role="${group}"] .segmented__label`, (labels) => {
    const rows = new Map();
    for (const label of labels) {
      const top = Math.round(label.getBoundingClientRect().top);
      rows.set(top, (rows.get(top) || 0) + 1);
    }
    return [...rows.entries()].sort((a, b) => a[0] - b[0]).map((entry) => entry[1]);
  });
const even = (rows) => Math.max(...rows) - Math.min(...rows) <= 1;

test('browser: on a phone a switch that wraps has even rows, never one choice alone; text at 200% never scrolls sideways', async () => {
  const site = await open({ viewport: { width: 390, height: 800 } });
  try {
    const { page } = site;
    for (const lang of LANG_CODES) {
      for (const width of [320, 360, 390, 414]) {
        await page.setViewportSize({ width, height: 800 });
        await site.goto('encoder', { lang });
        await page.waitForTimeout(50);
        const rows = await rowsOf(page, 'format');
        assert.ok(even(rows), `${lang} ${width}px: format rows ${rows}`);
        await pick(page, 'format', 'hash');
        await page.waitForTimeout(50);
        const algorithms = await rowsOf(page, 'algorithm');
        assert.ok(even(algorithms), `${lang} ${width}px: algorithm rows ${algorithms}`);
        await pick(page, 'format', 'base64');
      }
      // Text enlarged to 200% on a 320 px screen: every view fits, the switches stay even.
      await page.setViewportSize({ width: 320, height: 700 });
      await site.goto('encoder', { lang });
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      for (const format of FORMATS) {
        await pick(page, 'format', format);
        for (const direction of format === 'hash' ? ['encode'] : ['encode', 'decode']) {
          if (format !== 'hash') await pick(page, 'direction', direction);
          await page.waitForTimeout(30);
          assert.ok((await sideways(page)) <= 0, `${lang} ${format} ${direction} at 200% scrolls sideways by ${await sideways(page)} px`);
          assert.ok(even(await rowsOf(page, 'format')), `${lang} ${format} at 200%: format rows ${await rowsOf(page, 'format')}`);
        }
      }
      await page.evaluate(() => (document.documentElement.style.fontSize = ''));
    }
    // Wide again: back on one row, with nothing left over from the phone layout.
    await page.setViewportSize({ width: 1280, height: 800 });
    await site.goto('encoder', { lang: 'hi' });
    await page.setViewportSize({ width: 390, height: 800 });
    // The switch is evened out on the frame after the one that wraps it, so
    // for one frame it shows 5 + 1; Firefox's polling can land on that frame.
    // Wait for the share-out (a width on every choice), then check the rows.
    await page.waitForFunction((root) => {
      const labels = [...document.querySelectorAll(`${root} [data-role="format"] .segmented__label`)];
      const tops = new Set(labels.map((l) => Math.round(l.getBoundingClientRect().top)));
      return tops.size === 2 && labels.every((l) => l.style.flexBasis !== '');
    }, ROOT);
    assert.deepEqual(await rowsOf(page, 'format'), [3, 3]);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForFunction((root) => [...document.querySelectorAll(`${root} [data-role="format"] .segmented__label`)].every((l) => l.style.flexBasis === ''), ROOT);
    assert.deepEqual(await rowsOf(page, 'format'), [6]);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});
