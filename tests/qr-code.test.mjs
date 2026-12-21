// QR code maker.
//
// The tests that matter most DECODE the generated symbols with an independent
// reader and compare the result with the input. The reader is jsQR, a dev-only
// dependency: it is not part of the site and must not be committed. Install it
// outside the tracked files and tell the test where it is:
//
//   npm install --prefix "$HOME/.cache/benri-dev" jsqr
//   QR_DECODER_DIR="$HOME/.cache/benri-dev" node --test tests/qr-code.test.mjs
//
// (`npm install --no-save jsqr` in the repository also works: node_modules/ is
// git-ignored.) Without jsQR the decode tests are SKIPPED with a message — they
// do not fail — and the decoder-free checks below still run: published
// capacities, finder/timing/alignment patterns, format and version bits against
// the tables in ISO/IEC 18004, a published codeword example, and snapshots.
//
// A second, optional reader is ZXing-C++ (the npm package zxing-wasm), the
// engine inside many phone apps. It is asked to guess the text encoding the
// way they do when a code carries no ECI marker, which checks that Japanese,
// Arabic and emoji are read back as UTF-8:
//
//   npm install --prefix "$HOME/.cache/benri-dev" jsqr zxing-wasm

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { open, LANG_CODES } from './helpers.mjs';
import {
  buildPayload,
  CAPACITY,
  cleanPhone,
  colourProblem,
  contrastRatio,
  encode,
  fit,
  formatName,
  isEmail,
  LEVELS,
  mailtoPayload,
  normalizeHex,
  normalizeUrl,
  readOptions,
  segmentMode,
  smsPayload,
  svgPath,
  telPayload,
  toPng,
  toPngCompressed,
  toSvg,
  typedLength,
  typedLimit,
  TYPES,
  vcardPayload,
  wifiPayload,
  zlibDeflate,
} from '../tools/qr-code/tool.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadDecoder() {
  const dirs = [process.env.QR_DECODER_DIR, ROOT, ...(process.env.NODE_PATH || '').split(path.delimiter)].filter(Boolean);
  for (const dir of dirs) {
    try {
      const mod = createRequire(path.join(dir, 'noop.js'))('jsqr');
      return mod.default || mod;
    } catch {
      /* try the next place */
    }
  }
  return null;
}
const jsQR = loadDecoder();
const needsDecoder = jsQR ? {} : { skip: 'jsQR is not installed, so decoding is not checked. See the top of this file for the one-line install.' };

/** ZXing-C++ compiled to WebAssembly, or null. */
async function loadZxingCpp() {
  const dirs = [process.env.QR_DECODER_DIR, ROOT, ...(process.env.NODE_PATH || '').split(path.delimiter)].filter(Boolean);
  for (const dir of dirs) {
    try {
      const require = createRequire(path.join(dir, 'noop.js'));
      const reader = require('zxing-wasm/reader');
      const wasm = require.resolve('zxing-wasm/reader/zxing_reader.wasm');
      await reader.prepareZXingModule({ overrides: { wasmBinary: await readFile(wasm) }, fireImmediately: true });
      return reader;
    } catch {
      /* try the next place */
    }
  }
  return null;
}
const zxingCpp = await loadZxingCpp();
const needsZxing = zxingCpp ? {} : { skip: 'zxing-wasm is not installed, so the second reader is not used. See the top of this file.' };

/** Text as ZXing-C++ reads it, guessing the encoding as phone apps do. */
async function scanZxing({ rgba, width, height }) {
  const found = await zxingCpp.readBarcodes(
    { data: new Uint8ClampedArray(rgba), width, height, colorSpace: 'srgb' },
    { formats: ['QRCode'], tryHarder: true, tryInvert: false, characterSet: 'Unknown' },
  );
  return found.length ? found[0].text : null;
}

// ------------------------------------------------------------- helpers ----

const at = (qr, x, y) => qr.modules[y * qr.size + x];

/** Paint a symbol the plain way (independent of the tool's own PNG writer). */
function paint(qr, scale = 4, margin = 4) {
  const side = (qr.size + 2 * margin) * scale;
  const rgba = new Uint8ClampedArray(side * side * 4).fill(255);
  for (let y = 0; y < qr.size; y += 1) {
    for (let x = 0; x < qr.size; x += 1) {
      if (!at(qr, x, y)) continue;
      for (let dy = 0; dy < scale; dy += 1) {
        for (let dx = 0; dx < scale; dx += 1) {
          const p = (((y + margin) * scale + dy) * side + (x + margin) * scale + dx) * 4;
          rgba[p] = 0;
          rgba[p + 1] = 0;
          rgba[p + 2] = 0;
        }
      }
    }
  }
  return { rgba, width: side, height: side };
}

/** Decoded text, taken from the raw bytes so that the comparison is exact. */
function scan({ rgba, width, height }) {
  const found = jsQR(rgba, width, height, { inversionAttempts: 'dontInvert' });
  if (!found) return null;
  return { text: new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(found.binaryData)), data: found.data, version: found.version };
}

function assertRoundTrip(text, level, label = JSON.stringify(text).slice(0, 60)) {
  const qr = encode(text, level);
  assert.ok(qr && qr.ok, `${label} at ${level} should encode`);
  const result = scan(paint(qr, qr.version > 25 ? 3 : 4));
  assert.ok(result, `${label} at ${level} (version ${qr.version}) was not readable`);
  assert.equal(result.text, text, `${label} at ${level} decoded to something else`);
  assert.equal(result.version, qr.version);
  return qr;
}

// A second, bit-by-bit CRC-32 so the PNG chunks are not checked with the
// writer's own table.
function crc32(buf) {
  let crc = ~0;
  for (const byte of buf) {
    crc ^= byte;
    for (let k = 0; k < 8; k += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

function readPng(bytes) {
  const buf = Buffer.from(bytes);
  assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'PNG signature');
  const chunks = [];
  for (let p = 8; p < buf.length; ) {
    const length = buf.readUInt32BE(p);
    const type = buf.toString('latin1', p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + length);
    assert.equal(buf.readUInt32BE(p + 8 + length), crc32(buf.subarray(p + 4, p + 8 + length)), `CRC of ${type}`);
    chunks.push({ type, data });
    p += 12 + length;
  }
  assert.deepEqual(chunks.map((c) => c.type), ['IHDR', 'PLTE', 'IDAT', 'IEND']);
  const [ihdr, plte, idat] = chunks.map((c) => c.data);
  const width = ihdr.readUInt32BE(0);
  const height = ihdr.readUInt32BE(4);
  assert.deepEqual([...ihdr.subarray(8)], [1, 3, 0, 0, 0], 'one bit per pixel, palette, not interlaced');
  const raw = zlib.inflateSync(idat); // also verifies the Adler-32
  const stride = 1 + Math.ceil(width / 8);
  assert.equal(raw.length, stride * height);
  const pixel = (x, y) => (raw[y * stride + 1 + (x >> 3)] >> (7 - (x & 7))) & 1;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    assert.equal(raw[y * stride], 0, 'scanline filter');
    for (let x = 0; x < width; x += 1) {
      const colour = pixel(x, y) * 3;
      rgba.set([plte[colour], plte[colour + 1], plte[colour + 2], 255], (y * width + x) * 4);
    }
  }
  return { width, height, palette: [...plte], pixel, rgba, bytes: buf.length };
}

/** Every square of the symbol is one solid block of whole pixels in the image. */
function assertCrisp(png, qr, size, margin) {
  const { scale, side, offset } = fit(size, qr.size, margin);
  assert.equal(png.width, side);
  assert.equal(png.height, side);
  assert.ok(Number.isInteger(scale) && scale >= 1);
  assert.ok(offset >= margin * scale, 'the margin is at least what was asked for');
  for (let y = 0; y < side; y += 1) {
    for (let x = 0; x < side; x += 1) {
      const mx = Math.floor((x - offset) / scale);
      const my = Math.floor((y - offset) / scale);
      const inside = mx >= 0 && my >= 0 && mx < qr.size && my < qr.size;
      const expected = inside ? at(qr, mx, my) : 0;
      if (png.pixel(x, y) !== expected) assert.fail(`pixel ${x},${y} should be ${expected}`);
    }
  }
}

/** Turn the SVG path back into a grid. */
function rasterizePath(d, total) {
  const grid = new Uint8Array(total * total);
  const re = /M(\d+) (\d+)h(\d+)v1h-(\d+)z/g;
  let consumed = 0;
  for (const m of d.matchAll(re)) {
    assert.equal(m[3], m[4]);
    for (let i = 0; i < Number(m[3]); i += 1) grid[Number(m[2]) * total + Number(m[1]) + i] += 1;
    consumed += m[0].length;
  }
  assert.equal(consumed, d.length, 'the path holds nothing but row rectangles');
  return grid;
}

// Format information for every level and mask — ISO/IEC 18004, table C.1.
const FORMAT_BITS = {
  L: ['111011111000100', '111001011110011', '111110110101010', '111100010011101', '110011000101111', '110001100011000', '110110001000001', '110100101110110'],
  M: ['101010000010010', '101000100100101', '101111001111100', '101101101001011', '100010111111001', '100000011001110', '100111110010111', '100101010100000'],
  Q: ['011010101011111', '011000001101000', '011111100110001', '011101000000110', '010010010110100', '010000110000011', '010111011011010', '010101111101101'],
  H: ['001011010001001', '001001110111110', '001110011100111', '001100111010000', '000011101100010', '000001001010101', '000110100001100', '000100000111011'],
};

/** The 15 format bits as printed in the standard (most significant first), both copies. */
function formatBits(qr) {
  const n = qr.size;
  const first = [];
  const second = [];
  for (let i = 0; i < 15; i += 1) {
    // Copy 1 wraps round the top-left finder; copy 2 is split between the
    // other two. Bit 0 is the least significant.
    let a;
    if (i <= 5) a = [8, i];
    else if (i === 6) a = [8, 7];
    else if (i === 7) a = [8, 8];
    else if (i === 8) a = [7, 8];
    else a = [14 - i, 8];
    const b = i <= 7 ? [n - 1 - i, 8] : [8, n - 15 + i];
    first.unshift(at(qr, a[0], a[1]));
    second.unshift(at(qr, b[0], b[1]));
  }
  return [first.join(''), second.join('')];
}

const FINDER = ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111'];

function assertFunctionPatterns(qr) {
  const n = qr.size;
  assert.equal(n, 17 + 4 * qr.version);
  for (const [ox, oy] of [
    [0, 0],
    [n - 7, 0],
    [0, n - 7],
  ]) {
    for (let y = 0; y < 7; y += 1) {
      let row = '';
      for (let x = 0; x < 7; x += 1) row += at(qr, ox + x, oy + y);
      assert.equal(row, FINDER[y], `finder pattern at ${ox},${oy}`);
    }
    // The light separator: the ring of squares just outside the finder.
    for (let i = -1; i <= 7; i += 1) {
      for (const [x, y] of [
        [ox - 1, oy + i],
        [ox + 7, oy + i],
        [ox + i, oy - 1],
        [ox + i, oy + 7],
      ]) {
        if (x >= 0 && y >= 0 && x < n && y < n) assert.equal(at(qr, x, y), 0, `separator at ${x},${y}`);
      }
    }
  }
  for (let i = 8; i < n - 8; i += 1) {
    assert.equal(at(qr, i, 6), (i + 1) % 2, 'horizontal timing pattern');
    assert.equal(at(qr, 6, i), (i + 1) % 2, 'vertical timing pattern');
  }
  assert.equal(at(qr, 8, n - 8), 1, 'the dark square beside the bottom-left finder');
  if (qr.version >= 2) {
    // Every version from 2 up has an alignment pattern centred 7 squares in
    // from the bottom-right corner.
    const c = n - 7;
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        assert.equal(at(qr, c + dx, c + dy), Math.max(Math.abs(dx), Math.abs(dy)) === 1 ? 0 : 1, 'alignment pattern');
      }
    }
  }
  const [first, second] = formatBits(qr);
  assert.equal(first, FORMAT_BITS[qr.level][qr.mask], 'format bits (level and mask)');
  assert.equal(second, first, 'second copy of the format bits');
}

/** Version 1 only: undo the mask and read the 26 codewords in placement order. */
function readVersion1Codewords(qr) {
  assert.equal(qr.version, 1);
  const n = qr.size;
  const mask = [
    (x, y) => (x + y) % 2 === 0,
    (x, y) => y % 2 === 0,
    (x) => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
    (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
    (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ][qr.mask];
  const reserved = (x, y) => (x <= 8 && y <= 8) || (x >= n - 8 && y <= 8) || (x <= 8 && y >= n - 8) || x === 6 || y === 6;
  const bits = [];
  let upward = true;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // the vertical timing column is skipped
    for (let step = 0; step < n; step += 1) {
      const y = upward ? n - 1 - step : step;
      for (const x of [right, right - 1]) if (!reserved(x, y)) bits.push(at(qr, x, y) ^ (mask(x, y) ? 1 : 0));
    }
    upward = !upward;
  }
  const codewords = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) codewords.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  return codewords;
}

// Small deterministic random source for the fuzz test.
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

// ----------------------------------------------------- what goes in ----

test('Wi-Fi text follows the WIFI: format and escapes \\ ; , : and "', () => {
  // Examples from the ZXing barcode-contents reference.
  assert.equal(wifiPayload({ ssid: 'mynetwork', password: 'mypass', security: 'WPA' }), 'WIFI:T:WPA;S:mynetwork;P:mypass;;');
  assert.equal(wifiPayload({ ssid: '"foo;bar\\baz"', password: 'x' }), 'WIFI:T:WPA;S:\\"foo\\;bar\\\\baz\\";P:x;;');
  assert.equal(wifiPayload({ ssid: 'a,b:c', password: 'p:q,r;s"t\\u' }), 'WIFI:T:WPA;S:a\\,b\\:c;P:p\\:q\\,r\\;s\\"t\\\\u;;');
  assert.equal(wifiPayload({ ssid: 'Guest', security: 'nopass', password: 'ignored' }), 'WIFI:T:nopass;S:Guest;;');
  assert.equal(wifiPayload({ ssid: 'Old', password: 'abcde', security: 'WEP', hidden: true }), 'WIFI:T:WEP;S:Old;P:abcde;H:true;;');
  // Hex-looking and non-Latin values go in as they are, never wrapped in quotes.
  assert.equal(wifiPayload({ ssid: 'カフェ', password: 'deadbeef' }), 'WIFI:T:WPA;S:カフェ;P:deadbeef;;');
});

test('email becomes a mailto: link, percent-encoded as in RFC 6068', () => {
  // Examples from RFC 6068, section 6.
  assert.equal(mailtoPayload({ to: 'infobot@example.com', subject: 'current-issue' }), 'mailto:infobot@example.com?subject=current-issue');
  assert.equal(mailtoPayload({ to: 'infobot@example.com', body: 'send current-issue' }), 'mailto:infobot@example.com?body=send%20current-issue');
  assert.equal(
    mailtoPayload({ to: 'infobot@example.com', body: 'send current-issue\nsend index' }),
    'mailto:infobot@example.com?body=send%20current-issue%0D%0Asend%20index',
  );
  assert.equal(mailtoPayload({ to: 'user@example.org', subject: 'café' }), 'mailto:user@example.org?subject=caf%C3%A9');
  assert.equal(mailtoPayload({ to: 'chris@example.com' }), 'mailto:chris@example.com');
  // Characters that would break the link are encoded; several addresses are joined with commas.
  assert.equal(
    mailtoPayload({ to: 'a+b@example.com; c@example.org', subject: 'Q&A = 100%?', body: '#1 😀' }),
    'mailto:a%2Bb@example.com,c@example.org?subject=Q%26A%20%3D%20100%25%3F&body=%231%20%F0%9F%98%80',
  );
  assert.equal(mailtoPayload({ to: 'x@example.com', subject: '  ', body: '\n' }), 'mailto:x@example.com');
  // A broken half of an emoji must not throw.
  assert.equal(mailtoPayload({ to: 'x@example.com', subject: 'a\ud83d' }), 'mailto:x@example.com?subject=a%EF%BF%BD');
  assert.ok(isEmail('name.surname+tag@sub.example.co.jp'));
  assert.ok(isEmail('用户@例子.中国'));
  for (const bad of ['plain', 'a@b', '@example.com', 'a@@example.com', 'a b@example.com', 'a@example..com']) assert.ok(!isEmail(bad), bad);
});

test('phone numbers are reduced to digits with an optional leading +', () => {
  assert.equal(cleanPhone('+1 (201) 555-0123'), '+12015550123');
  assert.equal(cleanPhone(' 090-1234-5678 '), '09012345678');
  assert.equal(cleanPhone('+49 30 1234.5678'), '+493012345678');
  assert.equal(cleanPhone('٠١٢٣٤٥٦٧٨٩'), '0123456789'); // Arabic-Indic digits
  assert.equal(cleanPhone('+९१ ९८७६५ ४३२१०'), '+919876543210'); // Devanagari digits
  assert.equal(cleanPhone('＋８１ ９０ １２３４ ５６７８'), '+819012345678'); // full-width
  assert.equal(cleanPhone('*123#'), '*123#');
  for (const bad of ['', '   ', 'call me', '1-800-FLOWERS', '12+34', '+', '()', 'ext. 5']) assert.equal(cleanPhone(bad), '', JSON.stringify(bad));
  assert.equal(telPayload('+1-201-555-0123'), 'tel:+12015550123'); // RFC 3966 example
  assert.equal(telPayload('*123#'), 'tel:*123%23');
  assert.equal(telPayload('nope'), '');
  assert.equal(smsPayload({ number: '+44 20 7946 0958', message: 'On my way: 5 min' }), 'SMSTO:+442079460958:On my way: 5 min');
  assert.equal(smsPayload({ number: '12345', message: '  ' }), 'SMSTO:12345');
  assert.equal(smsPayload({ number: 'x', message: 'hi' }), '');
});

test('contact card is vCard 3.0 with CRLF line endings and escaped values', () => {
  assert.equal(
    vcardPayload({ given: 'Ana', family: 'García; López', org: 'Acme, Inc.', phone: '+34 600 123 456', email: 'ana@example.com', url: 'example.com/a,b' }),
    [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'N:García\\; López;Ana;;;',
      'FN:Ana García\\; López',
      'ORG:Acme\\, Inc.',
      'TEL:+34600123456',
      'EMAIL;TYPE=INTERNET:ana@example.com',
      'URL:https://example.com/a,b',
      'END:VCARD',
      '',
    ].join('\r\n'),
  );
  // Only what was filled in appears; backslashes and line breaks are escaped.
  assert.equal(vcardPayload({ given: 'A\\B\nC' }), 'BEGIN:VCARD\r\nVERSION:3.0\r\nN:;A\\\\B\\nC;;;\r\nFN:A\\\\B\\nC\r\nEND:VCARD\r\n');
  // A company with no person still gets the required FN line.
  assert.equal(vcardPayload({ org: 'Benri' }), 'BEGIN:VCARD\r\nVERSION:3.0\r\nN:;;;;\r\nFN:Benri\r\nORG:Benri\r\nEND:VCARD\r\n');
  const card = vcardPayload({ given: '太郎', family: '山田' }, 'ja');
  assert.ok(card.includes('\r\nN:山田;太郎;;;\r\nFN:山田 太郎\r\n'));
  assert.ok(!/[^\r]\n/.test(card), 'no bare line feeds');
  assert.equal(formatName('小明', '王', 'zh'), '王小明');
  assert.equal(formatName('민수', '김', 'ko'), '김민수');
  assert.equal(formatName('John', 'Smith', 'ja'), 'John Smith');
  assert.equal(formatName('', 'Smith'), 'Smith');
  assert.equal(normalizeUrl('example.com'), 'https://example.com');
  assert.equal(normalizeUrl(' http://example.com/x '), 'http://example.com/x');
  assert.equal(normalizeUrl(''), '');
});

test('the form asks for what is missing instead of making a broken code', () => {
  assert.deepEqual(buildPayload('text', { text: '   ' }), { prompt: 'promptText', field: 'text', invalid: false, notes: {} });
  assert.deepEqual(buildPayload('text', { text: ' https://example.com/a?b=1 ' }), { text: 'https://example.com/a?b=1', kind: 'link', notes: {} });
  assert.equal(buildPayload('text', { text: 'hello there' }).kind, 'text');
  assert.equal(buildPayload('text', { text: 'www.example.com' }).kind, 'link');
  assert.deepEqual(buildPayload('text', { text: 'example.com/menu' }), { text: 'example.com/menu', kind: 'text', notes: { text: 'schemeNote' } });
  assert.equal(buildPayload('text', { text: 'mailto:a@example.com' }).kind, 'email');

  assert.equal(buildPayload('wifi', { ssid: '', password: 'x' }).prompt, 'promptWifi');
  assert.equal(buildPayload('wifi', { ssid: 'Net', password: '' }).prompt, 'promptWifiPassword');
  assert.equal(buildPayload('wifi', { ssid: 'Net', password: '', security: 'nopass' }).text, 'WIFI:T:nopass;S:Net;;');
  assert.deepEqual(buildPayload('wifi', { ssid: 'Net ', password: 'short' }), {
    text: 'WIFI:T:WPA;S:Net ;P:short;;',
    kind: 'wifi',
    notes: { ssid: 'edgeSpaceNote', password: 'wifiShortNote' },
  });
  assert.deepEqual(buildPayload('wifi', { ssid: 'Net', password: 'long enough', hidden: true }).notes, {});

  assert.equal(buildPayload('email', { emailTo: '' }).prompt, 'promptEmail');
  assert.deepEqual(buildPayload('email', { emailTo: 'not-an-address' }), { prompt: 'invalidEmail', field: 'emailTo', invalid: true, notes: {} });
  assert.equal(buildPayload('email', { emailTo: 'a@example.com', subject: 'Hi' }).text, 'mailto:a@example.com?subject=Hi');

  assert.equal(buildPayload('phone', { phone: '' }).prompt, 'promptPhone');
  assert.equal(buildPayload('phone', { phone: 'abc' }).prompt, 'invalidPhone');
  assert.equal(buildPayload('phone', { phone: '+81 90 1234 5678' }).text, 'tel:+819012345678');
  assert.equal(buildPayload('sms', { smsNumber: '5551234', smsMessage: 'Hi' }).text, 'SMSTO:5551234:Hi');
  assert.equal(buildPayload('sms', { smsNumber: 'abc' }).field, 'smsNumber');

  assert.equal(buildPayload('contact', {}).prompt, 'promptContact');
  assert.equal(buildPayload('contact', { given: 'A', cEmail: 'nope' }).field, 'cEmail');
  assert.equal(buildPayload('contact', { given: 'A', cPhone: 'nope' }).field, 'cPhone');
  assert.equal(buildPayload('contact', { given: 'A' }).kind, 'contact');
});

test('colour warnings use the WCAG contrast ratio', () => {
  // Reference values from the WCAG 2 definition.
  assert.equal(Math.round(contrastRatio('#000000', '#ffffff') * 100) / 100, 21);
  assert.equal(Math.round(contrastRatio('#767676', '#ffffff') * 100) / 100, 4.54);
  assert.equal(Math.round(contrastRatio('#ff0000', '#ffffff') * 100) / 100, 4);
  assert.equal(contrastRatio('#123456', '#123456'), 1);
  assert.equal(contrastRatio('#fff', '#000'), contrastRatio('#000', '#fff'));
  assert.equal(colourProblem('#000000', '#ffffff'), null);
  assert.equal(colourProblem('#1d3fd0', '#fff7e0'), null);
  assert.equal(colourProblem('#ffffff', '#000000'), 'inverted');
  assert.equal(colourProblem('#ffff00', '#ffffff'), 'low');
  assert.equal(colourProblem('#bbbbbb', '#ffffff'), 'low');
  assert.equal(colourProblem('#333333', '#000000'), 'low');
  assert.equal(colourProblem('#000000', '#000000'), 'low');
});

// How two real readers take a WIFI: text apart, written from their sources
// rather than from the tool. ZXing (Android's barcode library, also used by
// many scanner apps): ResultParser.matchSinglePrefixedField looks for the
// first "S:" etc. anywhere and ends the value at the first semicolon with an
// even number of backslashes before it; unescapeBackslash drops each escaping
// backslash.
function zxingWifi(text) {
  assert.ok(text.startsWith('WIFI:'));
  const raw = text.slice(5);
  const field = (prefix) => {
    let i = raw.indexOf(prefix);
    if (i < 0) return null;
    i += prefix.length;
    const start = i;
    for (;;) {
      i = raw.indexOf(';', i);
      if (i < 0) {
        i = raw.length;
        break;
      }
      let slashes = 0;
      for (let j = i - 1; j >= 0 && raw[j] === '\\'; j -= 1) slashes += 1;
      if (slashes % 2 === 0) break;
      i += 1;
    }
    return raw.slice(start, i).replace(/\\([\s\S])/g, '$1');
  };
  return { type: field('T:'), ssid: field('S:'), password: field('P:'), hidden: field('H:') === 'true' };
}
// Android Settings (WifiQrCode.java, Android 10 and later): splits on every
// semicolon not directly after a backslash, then removeBackSlash.
function androidWifi(text) {
  const parts = text.slice(5).split(/(?<!\\);/);
  const get = (prefix) => {
    const hit = parts.map((p) => p.replace(/^\s+/, '')).find((p) => p.startsWith(prefix));
    return hit == null ? null : hit.slice(prefix.length);
  };
  const unescape = (value) => {
    if (value == null) return null;
    let out = '';
    let escaped = false;
    for (const ch of value) {
      if (ch !== '\\' || escaped) {
        out += ch;
        escaped = false;
      } else escaped = true;
    }
    return out;
  };
  return { type: get('T:'), ssid: unescape(get('S:')), password: unescape(get('P:')), hidden: String(get('H:')).toLowerCase() === 'true' };
}

test('Wi-Fi names and passwords with \\ ; , : " come back intact in two real parsers', () => {
  const names = ['Café "Guest"; 5G', 'a,b:c', 'back\\slash', 'カフェ Wi-Fi', 'مقهى', '🍵 tea', ' lead', 'H:true', 'P:x;S:y', 'semi;', '"quoted"', '\\;', 'T:nopass', 'net\\'];
  const passwords = ['p\\a:ss,w;ord 日本', ';;;;', '\\\\', '"', 'S:evil;P:other', 'T:nopass;', 'ends\\', 'plain-password', 'with space ', '密码😀'];
  for (const [i, ssid] of names.entries()) {
    for (const security of ['WPA', 'WEP', 'nopass']) {
      const password = passwords[(i + security.length) % passwords.length];
      const hidden = i % 2 === 0;
      const text = wifiPayload({ ssid, password, security, hidden });
      const expected = { type: security, ssid, password: security === 'nopass' ? null : password, hidden };
      assert.deepEqual(zxingWifi(text), expected, `ZXing reading ${text}`);
      // Android's split cannot tell an escaped backslash from an escaping one
      // before a semicolon, so a value that ends in a backslash is cut short
      // there whatever the generator does; every other value must survive.
      if (!/\\$/.test(ssid) && !(security !== 'nopass' && /\\$/.test(password))) assert.deepEqual(androidWifi(text), expected, `Android reading ${text}`);
    }
  }
});

/** A vCard 3.0 reader written from RFC 2426, independent of the tool. */
function readVcard(text) {
  assert.ok(text.endsWith('\r\n') && !/[^\r]\n|\r(?!\n)/.test(text), 'CRLF line endings only');
  const lines = text.replace(/\r\n[ \t]/g, '').split('\r\n').slice(0, -1);
  assert.deepEqual([lines[0], lines[1], lines[lines.length - 1]], ['BEGIN:VCARD', 'VERSION:3.0', 'END:VCARD']);
  // Text values: split structured ones on unescaped semicolons, then unescape.
  const components = (value) => {
    const out = [''];
    for (let i = 0; i < value.length; i += 1) {
      const c = value[i];
      if (c === '\\') {
        const next = value[(i += 1)];
        out[out.length - 1] += next === 'n' || next === 'N' ? '\n' : next;
      } else if (c === ';') out.push('');
      else out[out.length - 1] += c;
    }
    return out;
  };
  const card = {};
  for (const line of lines.slice(2, -1)) {
    const colon = line.indexOf(':');
    const [name, ...params] = line.slice(0, colon).split(';');
    const value = line.slice(colon + 1);
    card[name] = { params, value, parts: components(value) };
  }
  return card;
}

test('contact cards read back field by field, in any script', () => {
  const people = [
    { given: 'Léa', family: 'O’Brien; Jr.', org: 'Société, SA; Paris', phone: '+33 1 23 45 67 89', email: 'lea@example.fr', url: 'example.fr/a?b=1,2' },
    { given: '太郎', family: '山田', org: '株式会社 便利', phone: '+81 90-1234-5678', email: 'taro@example.jp', url: 'https://例え.jp/' },
    { given: 'محمد', family: 'العلي', org: 'شركة الرياض', phone: '+966 ٥٠ ١٢٣ ٤٥٦٧', email: '', url: '' },
    { given: 'Ana 🌸', family: 'García', org: 'Back\\slash\nNew line, Inc.', phone: '', email: 'ana@example.com', url: '' },
  ];
  for (const person of people) {
    const card = readVcard(vcardPayload(person, 'ja'));
    assert.deepEqual(card.N.parts, [person.family, person.given, '', '', '']);
    assert.ok(card.FN.parts[0].includes(person.given) && card.FN.parts[0].includes(person.family));
    assert.deepEqual(card.ORG.parts, [person.org]);
    if (person.phone) assert.equal(card.TEL.value, cleanPhone(person.phone));
    else assert.equal(card.TEL, undefined);
    if (person.email) assert.deepEqual([card.EMAIL.params, card.EMAIL.parts[0]], [['TYPE=INTERNET'], person.email]);
    if (person.url) assert.equal(card.URL.value, normalizeUrl(person.url));
  }
  assert.equal(readVcard(vcardPayload(people[2])).TEL.value, '+966501234567');
});

test('damaged saved options fall back one by one and never throw', () => {
  const store = (raw) => ({ get: () => JSON.parse(raw) });
  const defaults = { type: 'text', size: 1024, level: 'M', margin: 4, fg: '#000000', bg: '#ffffff' };
  for (const raw of [
    '{"fg":{"toString":1}}',
    '{"bg":{"valueOf":1,"toString":1}}',
    '{"type":"constructor","size":"1024","level":"toString","margin":"4","fg":5,"bg":null}',
    '{"type":"__proto__","size":1e308,"margin":-1,"level":["M"],"fg":["#fff"]}',
    '{"__proto__":{"type":"wifi"}}',
    '"options"',
    '[1,2]',
    'null',
    '0',
  ]) {
    assert.deepEqual(readOptions(store(raw)), defaults, raw);
  }
  // Good fields survive next to damaged ones.
  assert.deepEqual(readOptions(store('{"type":"wifi","size":512,"level":"H","margin":{"x":1},"fg":"#123","bg":{"toString":1}}')), {
    ...defaults,
    type: 'wifi',
    size: 512,
    level: 'H',
    fg: '#112233',
  });
  for (const bad of [{ toString: 1 }, ['#fff'], 5, null, undefined, '#ggg', 'red']) assert.equal(normalizeHex(bad, '#abcdef'), '#abcdef');
});

// ------------------------------------------------- the symbol itself ----

test('the smallest mode that fits the text is chosen', () => {
  assert.equal(segmentMode('0123456789'), 'numeric');
  assert.equal(segmentMode('HELLO WORLD'), 'alphanumeric');
  assert.equal(segmentMode('HTTPS://EXAMPLE.COM/A-B'), 'alphanumeric');
  assert.equal(segmentMode('hello world'), 'byte');
  assert.equal(segmentMode('A_B'), 'byte');
  assert.equal(segmentMode('１２３'), 'byte'); // full-width digits are not QR digits
  assert.equal(encode('0123456789', 'L').mode, 'numeric');
  assert.equal(encode('', 'M'), null);
});

test('symbol size follows the capacity table of ISO/IEC 18004', () => {
  // Largest number of bytes that fits each version, per level (table 7).
  const BYTES = {
    1: { L: 17, M: 14, Q: 11, H: 7 },
    2: { L: 32, M: 26, Q: 20, H: 14 },
    3: { L: 53, M: 42, Q: 32, H: 24 },
    4: { L: 78, M: 62, Q: 46, H: 34 },
    5: { L: 106, M: 84, Q: 60, H: 44 },
    10: { L: 271, M: 213, Q: 151, H: 119 },
    20: { L: 858, M: 666, Q: 482, H: 382 },
    40: { L: 2953, M: 2331, Q: 1663, H: 1273 },
  };
  for (const [version, table] of Object.entries(BYTES)) {
    for (const level of LEVELS) {
      const fits = encode('a'.repeat(table[level]), level);
      assert.equal(fits.version, Number(version), `${table[level]} bytes at ${level}`);
      assert.equal(fits.size, 17 + 4 * Number(version));
      assert.equal(fits.level, level);
      assert.equal(fits.modules.length, fits.size * fits.size);
      const over = encode('a'.repeat(table[level] + 1), level);
      if (version === '40') assert.equal(over.ok, false);
      else assert.equal(over.version, Number(version) + 1);
    }
  }
  assert.equal(encode('1'.repeat(41), 'L').version, 1); // 41 digits fill version 1-L
  assert.equal(encode('1'.repeat(42), 'L').version, 2);
  assert.equal(encode('1'.repeat(17), 'H').version, 1);
  assert.equal(encode('A'.repeat(25), 'L').version, 1); // 25 alphanumerics fill version 1-L
  assert.equal(encode('A'.repeat(26), 'L').version, 2);
  assert.equal(encode('A'.repeat(16), 'Q').version, 1);
  // Multi-byte text is counted in UTF-8 bytes: 5 × 3 bytes fit version 1-L, 6 × 3 do not.
  assert.equal(encode('日本語日本', 'L').version, 1);
  assert.equal(encode('日本語日本語', 'L').version, 2);
});

test('text that cannot fit is reported, not thrown', () => {
  for (const [mode, ch] of [
    ['numeric', '7'],
    ['alphanumeric', 'A'],
    ['byte', 'a'],
  ]) {
    for (const level of LEVELS) {
      const max = CAPACITY[mode][level];
      assert.equal(encode(ch.repeat(max), level).version, 40, `${mode} ${level}`);
      const over = encode(ch.repeat(max + 1), level);
      // The figure offered is for the level in use: shortening to it gives a code.
      assert.deepEqual(over, { ok: false, reason: 'too-long', mode, fitsLower: level !== 'L', maxChars: max });
      assert.equal(encode(ch.repeat(over.maxChars), level).ok, true);
    }
  }
  assert.deepEqual(encode('a'.repeat(2954), 'H'), { ok: false, reason: 'too-long', mode: 'byte', fitsLower: false, maxChars: 1273 });
  // Three-byte characters: about a third as many fit.
  assert.deepEqual(encode('あ'.repeat(1000), 'L'), { ok: false, reason: 'too-long', mode: 'byte', fitsLower: false, maxChars: 984 });
  // A pasted megabyte is turned away without trying to build it.
  const started = performance.now();
  assert.equal(encode('x'.repeat(1_000_000), 'L').ok, false);
  assert.ok(performance.now() - started < 500);
});

test('finder, timing and alignment patterns and the format bits are where the standard puts them', () => {
  const samples = ['A', 'https://example.com', 'x'.repeat(150), 'x'.repeat(190), 'y'.repeat(700), '日本語'.repeat(40), 'z'.repeat(1273)];
  const masks = new Set();
  for (const text of samples) {
    for (const level of LEVELS) {
      const qr = encode(text, level);
      assertFunctionPatterns(qr);
      masks.add(qr.mask);
    }
  }
  assert.ok(masks.size >= 4, 'several different masks were exercised');
});

test('version information matches the published bit strings', () => {
  // ISO/IEC 18004, table D.1: version 7 = 0x07C94, 8 = 0x085BC, 40 = 0x28C69.
  for (const [length, version, bits] of [
    [154, 7, 0x07c94],
    [192, 8, 0x085bc],
    [2953, 40, 0x28c69],
  ]) {
    const qr = encode('a'.repeat(length), 'L');
    assert.equal(qr.version, version);
    let bottomLeft = 0;
    let topRight = 0;
    for (let i = 0; i < 18; i += 1) {
      const a = qr.size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      bottomLeft |= at(qr, b, a) << i;
      topRight |= at(qr, a, b) << i;
    }
    assert.equal(bottomLeft, bits, `version ${version}, bottom-left copy`);
    assert.equal(topRight, bits, `version ${version}, top-right copy`);
  }
});

test('"HELLO WORLD" produces the codewords of the published worked example', () => {
  // Thonky's QR code tutorial works this message through by hand: the data
  // codewords for 1-Q and 1-M, and the ten error-correction codewords for 1-M.
  const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  const m = readVersion1Codewords(encode('HELLO WORLD', 'M'));
  assert.deepEqual(m.slice(0, 16), data);
  assert.deepEqual(m.slice(16), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  const q = readVersion1Codewords(encode('HELLO WORLD', 'Q'));
  assert.deepEqual(q.slice(0, 13), data.slice(0, 13));
  assert.equal(q.length, 26);
});

test('the same input always gives the same symbol (snapshot)', () => {
  const qr = encode('https://example.com', 'M');
  assert.equal(qr.version, 2);
  assert.equal(qr.mask, 1);
  assert.equal(createHash('sha256').update(qr.modules).digest('hex'), '8bf2dcbeeedba5c1dc6cdaa85b40ef3401a32bfbd11d83c10dac3dbc0db23926');
  assert.equal(createHash('sha256').update(toSvg(qr)).digest('hex'), 'ee131939a1660ae01a9b8ed00e68fd88ef00183b53ce442ff4efb92a45ad1b42');
  assert.deepEqual(encode('https://example.com', 'M'), qr);
});

// --------------------------------------------------------- the files ----

test('SVG is one path with a viewBox and crisp edges, and redraws the exact grid', () => {
  for (const [text, level, margin] of [
    ['https://example.com', 'M', 4],
    ['日本語のテキスト', 'H', 0],
    ['x'.repeat(900), 'L', 8],
  ]) {
    const qr = encode(text, level);
    const total = qr.size + 2 * margin;
    const svg = toSvg(qr, { size: 512, margin, fg: '#1D3FD0', bg: '#fff7e0' });
    assert.ok(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" '));
    assert.ok(svg.includes(`viewBox="0 0 ${total} ${total}" width="512" height="512" shape-rendering="crispEdges"`));
    assert.ok(svg.includes(`<rect width="${total}" height="${total}" fill="#fff7e0"/>`));
    assert.equal(svg.match(/<path /g).length, 1);
    assert.equal(svg.match(/<(?!\?xml|svg|rect|path|\/svg)/g), null, 'nothing but svg, rect and path');
    const d = svg.match(/<path fill="#1d3fd0" d="([^"]+)"\/>/)[1];
    assert.equal(d, svgPath(qr, margin));
    const grid = rasterizePath(d, total);
    for (let y = 0; y < total; y += 1) {
      for (let x = 0; x < total; x += 1) {
        const inside = x >= margin && y >= margin && x < margin + qr.size && y < margin + qr.size;
        assert.equal(grid[y * total + x], inside ? at(qr, x - margin, y - margin) : 0);
      }
    }
  }
  // Colours that are not hex never reach the markup.
  assert.ok(toSvg(encode('1', 'L'), { fg: '"/><script>', bg: 'red' }).includes('fill="#ffffff"/><path fill="#000000"'));
});

test('PNG has exactly the size asked for, whole pixels per square, and valid chunks', async () => {
  const cases = [
    ['https://example.com', 'M', 1024, 4],
    ['https://example.com', 'M', 256, 0],
    ['A', 'L', 2048, 8],
    ['x'.repeat(1200), 'Q', 512, 4],
    ['a'.repeat(2953), 'L', 1024, 4],
    ['a'.repeat(2953), 'L', 256, 8],
  ];
  for (const [text, level, size, margin] of cases) {
    const qr = encode(text, level);
    const options = { size, margin, fg: '#102030', bg: '#f0e0d0' };
    const stored = readPng(toPng(qr, options));
    assert.equal(stored.width, size);
    assert.deepEqual(stored.palette, [0xf0, 0xe0, 0xd0, 0x10, 0x20, 0x30]);
    assertCrisp(stored, qr, size, margin);
    const small = readPng(await toPngCompressed(qr, options));
    assertCrisp(small, qr, size, margin);
    assert.ok(small.bytes < stored.bytes / 4, 'the download is compressed');
  }
  // 1024 px is on offer, and the largest symbol still gets whole pixels at the smallest size.
  assert.deepEqual(fit(1024, 25, 4), { scale: 31, side: 1024, offset: 124 });
  assert.deepEqual(fit(256, 177, 8), { scale: 1, side: 256, offset: 39 });
  assert.deepEqual(fit(100, 177, 4), { scale: 1, side: 185, offset: 4 });
});

// ------------------------------------------------------------ decoding ----

const SAMPLES = {
  ascii: 'Hello, world! 123 ~ {ok}',
  longUrl: `https://www.example.com/a/very/long/path/that/keeps/going/and/going/index.html?utm_source=newsletter&utm_medium=email&utm_campaign=${'spring-sale-'.repeat(8)}&id=1234567890#section-42`,
  japanese: '日本語のテキストです。漢字・ひらがな・カタカナ、それに「記号」も。',
  arabic: 'مرحبا بالعالم، هذا نص عربي للتجربة ١٢٣',
  hindi: 'नमस्ते दुनिया, यह एक परीक्षण है',
  emoji: 'Party 🎉 family 👨‍👩‍👧‍👦 flag 🇯🇵 skin 👍🏽',
  wifi: wifiPayload({ ssid: 'Café "Guest"; 5G', password: 'p\\a:ss,w;ord 日本', security: 'WPA', hidden: true }),
  email: mailtoPayload({ to: 'hello@example.com', subject: 'Größe & Preis', body: 'Line one\nLine two' }),
  sms: smsPayload({ number: '+81 90 1234 5678', message: 'こんにちは' }),
  contact: vcardPayload({ given: 'Léa', family: 'Dupont', org: 'Société, SA', phone: '+33 1 23 45 67 89', email: 'lea@example.fr', url: 'example.fr' }),
  digits: '31415926535897932384626433832795028841971693993751',
  upper: 'HTTPS://EXAMPLE.COM/MENU-2024 50% OFF',
};

test('decoded codes match the input at every error-correction level', needsDecoder, () => {
  for (const [name, text] of Object.entries(SAMPLES)) {
    for (const level of LEVELS) assertRoundTrip(text, level, name);
  }
  assert.equal(encode(SAMPLES.digits, 'M').mode, 'numeric');
  assert.equal(encode(SAMPLES.upper, 'M').mode, 'alphanumeric');
  // jsQR's own text decoding agrees for the scripts people worry about.
  for (const name of ['japanese', 'arabic', 'emoji', 'wifi']) {
    assert.equal(scan(paint(encode(SAMPLES[name], 'M'))).data, SAMPLES[name]);
  }
});

test('codes filled to capacity still decode', needsDecoder, () => {
  const mixed = Array.from({ length: 2953 }, (_, i) => String.fromCharCode(33 + ((i * 7) % 90))).join('');
  for (const level of LEVELS) {
    const qr = assertRoundTrip(mixed.slice(0, CAPACITY.byte[level]), level, `full byte symbol at ${level}`);
    assert.equal(qr.version, 40);
    assertRoundTrip(mixed.slice(0, CAPACITY.byte[level] - 1), level, `one byte under capacity at ${level}`);
  }
  const digits = Array.from({ length: 7089 }, (_, i) => (i * 7 + 3) % 10).join('');
  assert.equal(assertRoundTrip(digits, 'L', '7089 digits').version, 40);
  assert.equal(assertRoundTrip(digits.slice(0, 3057), 'H', '3057 digits').version, 40);
  const upper = Array.from({ length: 4296 }, (_, i) => '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:'[(i * 11) % 45]).join('');
  assert.equal(assertRoundTrip(upper, 'L', '4296 alphanumerics').version, 40);
  // 984 three-byte characters and one more byte: exactly 2953 bytes of Japanese.
  assert.equal(assertRoundTrip(`${'日本語のテキスト'.repeat(123)}a`, 'L', 'full symbol of Japanese').version, 40);
  // Around the points where the length field widens (versions 9→10 and 26→27).
  for (const length of [230, 231, 271, 272, 1367, 1368, 1465, 1466]) assertRoundTrip(mixed.slice(0, length), 'L', `${length} bytes`);
});

test('random text of every kind survives the round trip', needsDecoder, () => {
  const random = seeded(20240229);
  const alphabets = [
    'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .,;:!?/\\"\'&=%#@+-_()[]{}<>\n\t',
    'あいうえおカキクケコ漢字日本語東京大阪、。「」ー',
    'ابتثجحخدذرزسشصضطظعغفقكلمنهوي ٠١٢٣٤٥٦٧٨٩',
    'äöüßéèêñçøåœ€£¥абвгдежзийклмнопрстуфхцчшщ',
    '0123456789',
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 $%*+-./:',
  ];
  const emoji = ['😀', '🎉', '👍🏽', '🇧🇷', '👨‍👩‍👧', '❤️'];
  for (let n = 0; n < 60; n += 1) {
    const alphabet = Array.from(alphabets[Math.floor(random() * alphabets.length)]);
    const length = 1 + Math.floor(random() * (n % 6 === 0 ? 600 : 120));
    let text = '';
    for (let i = 0; i < length; i += 1) text += random() < 0.03 ? emoji[Math.floor(random() * emoji.length)] : alphabet[Math.floor(random() * alphabet.length)];
    assertRoundTrip(text, LEVELS[Math.floor(random() * 4)], `random case ${n}`);
  }
});

test('the PNG and SVG files decode to the input', needsDecoder, async () => {
  for (const [text, level, size, margin] of [
    [SAMPLES.longUrl, 'M', 1024, 4],
    [SAMPLES.wifi, 'Q', 512, 4],
    [SAMPLES.japanese, 'H', 256, 2],
    [SAMPLES.emoji, 'L', 2048, 4],
  ]) {
    const qr = encode(text, level);
    const options = { size, margin, fg: '#1d3fd0', bg: '#fff7e0' };
    for (const bytes of [toPng(qr, options), await toPngCompressed(qr, options)]) {
      const png = readPng(bytes);
      assert.equal(scan(png).text, text);
    }
    // The SVG, painted from its path alone.
    const total = qr.size + 2 * margin;
    const grid = rasterizePath(toSvg(qr, options).match(/ d="([^"]+)"/)[1], total);
    assert.equal(scan(paint({ size: total, modules: grid }, 4, 0)).text, text);
  }
});

test('a second reader that guesses the encoding, as phone apps do, reads UTF-8 back', needsZxing, async () => {
  // No ECI marker is written, so a reader has to guess between UTF-8,
  // Shift_JIS and ISO-8859-1. Short and Japanese texts are where a wrong
  // guess would show.
  const texts = [
    SAMPLES.japanese,
    SAMPLES.arabic,
    SAMPLES.hindi,
    SAMPLES.emoji,
    SAMPLES.wifi,
    'é',
    'Grüße',
    '漢字',
    'ｱｲｳｴｵ', // half-width katakana: also valid Shift_JIS
    'テスト',
    vcardPayload({ given: '太郎', family: '山田', org: '株式会社 便利', phone: '+81 90 1234 5678' }, 'ja'),
    vcardPayload({ given: 'محمد', family: 'العلي', org: 'شركة' }),
    vcardPayload({ given: 'Ana 🌸', family: 'García', org: 'Café; Bar, Inc.' }),
    wifiPayload({ ssid: 'カフェ', password: 'パスワード12' }),
  ];
  for (const text of texts) {
    for (const level of ['L', 'H']) {
      const qr = encode(text, level);
      const png = readPng(toPng(qr, { size: 1024, margin: 4 }));
      assert.equal(await scanZxing(png), text, `${JSON.stringify(text).slice(0, 40)} at ${level}`);
    }
  }
});

// ------------------------------------------------------- in the browser ----

const TOOL = '#tool-qr-code';
const field = (name) => `${TOOL} [data-field="${name}"]`;

async function chooseType(page, type) {
  await page.click(`${TOOL} .segmented__input[value="${type}"] + label`);
}

/** Wait for the preview to show a new picture; returns its address. */
async function waitForCode(page, previous = '') {
  const handle = await page.waitForFunction(
    (prev) => {
      const img = document.querySelector('#tool-qr-code .qr-image');
      return img && !img.hidden && img.src !== prev && img.complete && img.naturalWidth > 0 ? img.src : false;
    },
    previous,
  );
  return handle.jsonValue();
}

async function waitForNoCode(page) {
  await page.waitForFunction(() => document.querySelector('#tool-qr-code .qr-image').hidden);
}

/** The preview as Chromium itself decoded and painted it. */
async function previewPixels(page) {
  const shot = await page.evaluate(async () => {
    const img = document.querySelector('#tool-qr-code .qr-image');
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const g = canvas.getContext('2d');
    g.drawImage(img, 0, 0);
    const { data } = g.getImageData(0, 0, canvas.width, canvas.height);
    let binary = '';
    for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode.apply(null, data.subarray(i, i + 0x8000));
    return { width: canvas.width, height: canvas.height, base64: btoa(binary) };
  });
  return { width: shot.width, height: shot.height, rgba: new Uint8ClampedArray(Buffer.from(shot.base64, 'base64')) };
}

/** The picture the browser painted shows this symbol: the middle of every square has the right colour. */
function assertShows(seen, qr, size, margin, label) {
  assert.ok(qr && qr.ok, `${label}: the expected text encodes`);
  assert.equal(seen.width, size);
  assert.equal(seen.height, size);
  const { scale, offset } = fit(size, qr.size, margin);
  for (let y = 0; y < qr.size; y += 1) {
    for (let x = 0; x < qr.size; x += 1) {
      const p = ((offset + y * scale + (scale >> 1)) * seen.width + offset + x * scale + (scale >> 1)) * 4;
      if ((seen.rgba[p] < 128 ? 1 : 0) !== at(qr, x, y)) assert.fail(`${label}: square ${x},${y} differs from the expected code`);
    }
  }
}

async function waitForMessage(page, text) {
  await page.waitForFunction((expected) => document.querySelector('#tool-qr-code .qr-message').textContent === expected, text);
}

async function download(page, selector) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('typing a link draws a code; PNG and SVG download and decode', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.goto('qr-code');
    // Nothing typed yet: a prompt, no picture, nothing to download.
    assert.equal(await page.locator(`${TOOL} .qr-frame`).getAttribute('data-state'), 'empty');
    assert.equal(await page.locator(`${TOOL} .qr-message`).innerText(), 'Type or paste something and your code appears here.');
    for (const key of ['png', 'svg']) assert.ok(await page.locator(`${TOOL} [data-qr="${key}"]`).isDisabled());
    assert.ok(await page.locator(`${TOOL} .qr-image`).isHidden());

    const url = 'https://example.com/menu?table=12&lang=ja';
    await page.fill(field('text'), url);
    const first = await waitForCode(page);
    assert.equal(await page.locator(`${TOOL} [data-qr="kind"]`).innerText(), 'Link');
    assert.equal(await page.locator(`${TOOL} .qr-image`).getAttribute('alt'), 'QR code: Link');
    assert.equal(await page.locator(`${TOOL} .qr-frame`).getAttribute('data-state'), 'ready');

    // What Chromium paints from the hand-written PNG is the expected symbol.
    const expected = encode(url, 'M');
    const seen = await previewPixels(page);
    assertShows(seen, expected, 1024, 4, 'link');
    if (jsQR) assert.equal(scan(seen).text, url);

    const png = await download(page, `${TOOL} [data-qr="png"]`);
    assert.equal(png.name, 'qr-code.png');
    const image = readPng(png.bytes);
    assertCrisp(image, expected, 1024, 4);
    assert.ok(png.bytes.length < 20000, 'the downloaded PNG is compressed');
    if (jsQR) assert.equal(scan(image).text, url);

    const svg = await download(page, `${TOOL} [data-qr="svg"]`);
    assert.equal(svg.name, 'qr-code.svg');
    assert.equal(svg.bytes.toString('utf8'), toSvg(expected, { size: 1024, margin: 4 }));
    // A well-formed document on its own, as an editor would open it.
    const parsed = await page.evaluate((text) => {
      const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
      const root = doc.documentElement;
      return { error: doc.getElementsByTagName('parsererror').length, name: root.localName, ns: root.namespaceURI, viewBox: root.getAttribute('viewBox'), paths: root.getElementsByTagName('path').length };
    }, svg.bytes.toString('utf8'));
    assert.deepEqual(parsed, { error: 0, name: 'svg', ns: 'http://www.w3.org/2000/svg', viewBox: `0 0 ${expected.size + 8} ${expected.size + 8}`, paths: 1 });
    // The browser accepts it as an image of the stated size.
    const natural = await page.evaluate(async (text) => {
      const img = new Image();
      img.src = `data:image/svg+xml,${encodeURIComponent(text)}`;
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    }, svg.bytes.toString('utf8'));
    assert.deepEqual(natural, [1024, 1024]);

    // Options redraw at once and change the files.
    await page.selectOption(field('size'), '512');
    const second = await waitForCode(page, first);
    await page.selectOption(field('level'), 'H');
    const third = await waitForCode(page, second);
    await page.selectOption(field('margin'), '2');
    await waitForCode(page, third);
    const again = readPng((await download(page, `${TOOL} [data-qr="png"]`)).bytes);
    assertCrisp(again, encode(url, 'H'), 512, 2);
    if (jsQR) assert.equal(scan(again).text, url);

    // Clear empties the form and takes the code away.
    await page.locator(`${TOOL} .panel .btn-row button`).first().click();
    await waitForNoCode(page);
    assert.equal(await page.inputValue(field('text')), '');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('every kind of code can be made from its form', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.goto('qr-code');
    let last = '';
    const expectCode = async (text, kind) => {
      // Several fields were just filled and the redraw is debounced, so the
      // first new picture may be of a half-filled form: look again until the
      // picture is the expected one.
      let seen;
      for (let attempt = 0; ; attempt += 1) {
        last = await waitForCode(page, attempt ? '' : last);
        seen = await previewPixels(page);
        try {
          assertShows(seen, encode(text, 'M'), 1024, 4, kind);
          break;
        } catch (err) {
          if (attempt >= 20) throw err;
          await page.waitForTimeout(100);
        }
      }
      assert.equal(await page.locator(`${TOOL} [data-qr="kind"]`).innerText(), kind);
      if (jsQR) assert.equal(scan(seen).text, text);
    };

    await chooseType(page, 'wifi');
    await waitForMessage(page, 'Enter the network name and your code appears here.');
    await page.fill(field('ssid'), 'Café; Guest');
    await waitForMessage(page, 'Enter the password, or set security to “No password”.');
    await page.fill(field('password'), 'p:a"ss\\word, 1');
    await expectCode('WIFI:T:WPA;S:Café\\; Guest;P:p\\:a\\"ss\\\\word\\, 1;;', 'Wi-Fi network');
    await page.check(field('hidden'));
    await expectCode('WIFI:T:WPA;S:Café\\; Guest;P:p\\:a\\"ss\\\\word\\, 1;H:true;;', 'Wi-Fi network');
    await page.selectOption(field('security'), 'nopass');
    assert.ok(await page.locator(field('password')).isHidden());
    await expectCode('WIFI:T:nopass;S:Café\\; Guest;H:true;;', 'Wi-Fi network');

    await chooseType(page, 'email');
    await waitForNoCode(page);
    await page.fill(field('emailTo'), 'hello@example.com');
    await page.fill(field('subject'), 'Tables & chairs');
    await page.fill(field('body'), 'Two lines\nhere');
    await expectCode('mailto:hello@example.com?subject=Tables%20%26%20chairs&body=Two%20lines%0D%0Ahere', 'Email');

    await chooseType(page, 'phone');
    await waitForNoCode(page);
    await page.fill(field('phone'), '+81 (90) 1234-5678');
    await expectCode('tel:+819012345678', 'Phone number');

    await chooseType(page, 'sms');
    await waitForNoCode(page);
    await page.fill(field('smsNumber'), '+1 212 555 0123');
    await page.fill(field('smsMessage'), 'Running late');
    await expectCode('SMSTO:+12125550123:Running late', 'Text message');

    await chooseType(page, 'contact');
    await waitForNoCode(page);
    await page.fill(field('given'), 'Ana');
    await page.fill(field('family'), 'García');
    await page.fill(field('cPhone'), '+34 600 123 456');
    await page.fill(field('cEmail'), 'ana@example.com');
    await page.fill(field('org'), 'Acme, Inc.');
    await page.fill(field('cUrl'), 'example.com');
    await expectCode(
      'BEGIN:VCARD\r\nVERSION:3.0\r\nN:García;Ana;;;\r\nFN:Ana García\r\nORG:Acme\\, Inc.\r\nTEL:+34600123456\r\nEMAIL;TYPE=INTERNET:ana@example.com\r\nURL:https://example.com\r\nEND:VCARD\r\n',
      'Contact',
    );

    // Going back to an earlier kind finds what was typed there.
    await chooseType(page, 'phone');
    await expectCode('tel:+819012345678', 'Phone number');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('missing, wrong and oversized input gets a plain message, never a broken code', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.goto('qr-code');
    const message = page.locator(`${TOOL} .qr-message`);

    // A half-typed address is not called wrong until the person leaves the field.
    await chooseType(page, 'email');
    await page.fill(field('emailTo'), 'someone');
    await page.waitForFunction(() => document.querySelector('#tool-qr-code .qr-message').textContent.startsWith('This does not look like'));
    assert.equal(await page.locator(field('emailTo')).getAttribute('aria-invalid'), null);
    await page.locator(field('emailTo')).blur();
    await page.waitForSelector(`${field('emailTo')}[aria-invalid="true"]`);
    const errorId = (await page.locator(field('emailTo')).getAttribute('aria-describedby')).split(' ').pop();
    assert.equal(await page.locator(`#${errorId}`).innerText(), 'This does not look like an email address. Check for a missing @ or a typo.');
    assert.ok(await page.locator(`${TOOL} [data-qr="png"]`).isDisabled());
    await page.fill(field('emailTo'), 'someone@example.com');
    await waitForCode(page);
    assert.equal(await page.locator(field('emailTo')).getAttribute('aria-invalid'), null);

    await chooseType(page, 'phone');
    await page.fill(field('phone'), 'call me maybe');
    await page.locator(field('phone')).blur();
    await page.waitForSelector(`${field('phone')}[aria-invalid="true"]`);
    assert.ok((await message.innerText()).startsWith('A phone number has only digits'));

    // Gentle notes that do not block the code.
    await chooseType(page, 'wifi');
    await page.fill(field('ssid'), 'Home ');
    await page.fill(field('password'), 'abc');
    await waitForCode(page);
    const formNotes = page.locator(`${TOOL} .qr-layout > section:first-child .field__hint:visible`);
    const notes = await formNotes.allInnerTexts();
    assert.deepEqual(notes, [
      'There is a space at the start or the end. Remove it unless it really belongs there.',
      'Wi-Fi passwords usually have at least 8 characters. Check this one for typos.',
    ]);

    await chooseType(page, 'text');
    await page.fill(field('text'), 'example.com');
    await waitForCode(page);
    assert.equal(await page.locator(`${TOOL} [data-qr="kind"]`).innerText(), 'Text');
    assert.ok((await formNotes.innerText()).includes('https://'));

    // Too long for the chosen level, then too long for any QR code.
    await page.selectOption(field('level'), 'H');
    await page.fill(field('text'), 'a'.repeat(2000));
    await waitForNoCode(page);
    await waitForMessage(page, 'This is too long for the error correction you chose. Pick a lower level or shorten the content.');
    assert.equal(await page.locator(`${TOOL} .qr-frame`).getAttribute('data-state'), 'error');
    await page.selectOption(field('level'), 'L');
    await waitForCode(page);
    assert.ok(await page.locator(`${TOOL} .note`, { hasText: 'very fine pattern' }).isVisible());
    await page.fill(field('text'), '😀'.repeat(10000));
    await waitForNoCode(page);
    await waitForMessage(page, 'This is too long for a QR code. Shorten it to about 738 characters.');
    assert.ok(await page.locator(`${TOOL} [data-qr="svg"]`).isDisabled());
    // The screen-reader summary follows once typing has stopped.
    await page.waitForFunction(() => document.querySelector('#tool-qr-code [role="status"].visually-hidden').textContent.startsWith('This is too long'));
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('colours that will not scan are flagged in words, and options can be reset', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.goto('qr-code');
    await page.fill(field('text'), 'colour test');
    let last = await waitForCode(page);
    const warning = page.locator(`${TOOL} [data-qr="colour-warning"]`);
    assert.ok(await warning.isHidden());

    await page.fill(field('fg'), '#ffe45c');
    last = await waitForCode(page, last);
    assert.ok((await warning.innerText()).startsWith('These two colours are too alike'));

    await page.fill(field('bg'), '#101840');
    last = await waitForCode(page, last);
    assert.ok((await warning.innerText()).startsWith('A light code on a dark background'));

    await page.fill(field('fg'), '#0b2a6f');
    await page.fill(field('bg'), '#fff4d6');
    last = await waitForCode(page, last);
    await page.waitForFunction(() => document.querySelector('#tool-qr-code [data-qr="colour-warning"]').hidden);
    const png = readPng((await download(page, `${TOOL} [data-qr="png"]`)).bytes);
    assert.deepEqual(png.palette, [0xff, 0xf4, 0xd6, 0x0b, 0x2a, 0x6f]);
    if (jsQR) assert.equal(scan(png).text, 'colour test');

    await page.selectOption(field('size'), '2048');
    await page.selectOption(field('margin'), '0');
    await page.click(`${TOOL} button:has-text("Reset options")`);
    assert.equal(await page.inputValue(field('size')), '1024');
    assert.equal(await page.inputValue(field('margin')), '4');
    assert.equal(await page.inputValue(field('level')), 'M');
    assert.equal(await page.inputValue(field('fg')), '#000000');
    assert.equal(await page.inputValue(field('bg')), '#ffffff');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('"Copy image" puts a PNG on the clipboard, and is absent where that is impossible', async () => {
  const site = await open({ contextOptions: { permissions: ['clipboard-read', 'clipboard-write'] } });
  const { page } = site;
  // Headless Firefox and WebKit keep only text on their clipboards: an image
  // written there reads back as nothing (no item in Firefox, an item without
  // types in WebKit), whatever page writes it and however. There the test
  // reads what the tool hands to the clipboard; Chromium reads the clipboard.
  const textOnlyClipboard = (process.env.BENRI_BROWSER || 'chromium') !== 'chromium';
  if (textOnlyClipboard) {
    await page.addInitScript(() => {
      const write = navigator.clipboard.write.bind(navigator.clipboard);
      navigator.clipboard.write = (items) => {
        window.__written = items;
        return write(items);
      };
    });
  }
  try {
    await site.goto('qr-code');
    const copy = page.locator(`${TOOL} [data-qr="copy"]`);
    assert.equal(await copy.count(), 1);
    assert.ok(await copy.isDisabled());
    await page.fill(field('text'), 'copy me');
    await waitForCode(page);
    await page.bringToFront();
    await copy.click();
    await page.waitForFunction(() => document.getElementById('toast').textContent === 'Image copied');
    const clip = await page.evaluate(async (written) => {
      const items = written ? window.__written : await navigator.clipboard.read();
      const blob = await items[0].getType('image/png');
      const bitmap = await createImageBitmap(blob);
      return { types: items[0].types, width: bitmap.width, height: bitmap.height };
    }, textOnlyClipboard);
    assert.deepEqual(clip, { types: ['image/png'], width: 1024, height: 1024 });
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }

  const old = await open();
  try {
    await old.context.addInitScript(() => {
      delete window.ClipboardItem;
    });
    await old.goto('qr-code');
    await old.page.fill(field('text'), 'no clipboard images here');
    await waitForCode(old.page);
    assert.equal(await old.page.evaluate(() => typeof window.ClipboardItem), 'undefined');
    assert.equal(await old.page.locator(`${TOOL} [data-qr="copy"]`).count(), 0);
    assert.equal(await old.page.locator(`${TOOL} [data-qr="png"]`).count(), 1);
    assert.deepEqual(old.errors, []);
  } finally {
    await old.close();
  }
});

test('what was typed survives a language switch, is never stored, and is forgotten on leaving', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.goto('qr-code');
    await chooseType(page, 'wifi');
    await page.fill(field('ssid'), 'SecretNetwork');
    await page.fill(field('password'), 'hunter2-hunter2');
    await page.selectOption(field('level'), 'Q');
    await page.selectOption(field('size'), '512');
    const before = await waitForCode(page);

    await page.selectOption('#lang-select', 'ja');
    await page.waitForFunction(() => document.documentElement.lang === 'ja' && document.querySelector('#tool-qr-code .panel__title')?.textContent === 'コードの内容');
    await waitForCode(page, before);
    assert.equal(await page.inputValue(field('ssid')), 'SecretNetwork');
    assert.equal(await page.inputValue(field('password')), 'hunter2-hunter2');
    assert.ok(await page.locator(`${TOOL} .segmented__input[value="wifi"]`).isChecked());
    assert.equal(await page.inputValue(field('level')), 'Q');
    assert.equal(await page.inputValue(field('size')), '512');
    assert.equal(await page.locator(`${TOOL} [data-qr="kind"]`).innerText(), 'Wi-Fiネットワーク');
    if (jsQR) assert.equal(scan(await previewPixels(page)).text, 'WIFI:T:WPA;S:SecretNetwork;P:hunter2-hunter2;;');

    // Only the harmless options are kept; the network name and password never reach storage.
    const stored = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]));
    assert.ok(!stored.includes('SecretNetwork') && !stored.includes('hunter2'), stored);
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('benri:qr-code:options'))), {
      type: 'wifi',
      size: 512,
      level: 'Q',
      margin: 4,
      fg: '#000000',
      bg: '#ffffff',
    });

    // Leaving the tool forgets the content; the options come back from storage.
    await page.evaluate(() => {
      location.hash = '#/';
    });
    await page.waitForSelector('#tool-tray a');
    await page.evaluate(() => {
      location.hash = '#/qr-code';
    });
    await page.waitForSelector(`${TOOL} .qr-frame`);
    assert.equal(await page.inputValue(field('ssid')), '');
    assert.equal(await page.inputValue(field('password')), '');
    assert.ok(await page.locator(`${TOOL} .segmented__input[value="wifi"]`).isChecked());
    assert.equal(await page.inputValue(field('level')), 'Q');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('mounts in all ten languages at 320 px with no errors and no sideways scroll', async () => {
  const site = await open({ viewport: { width: 320, height: 640 } });
  const { page } = site;
  try {
    for (const lang of LANG_CODES) {
      await site.goto('qr-code', { lang });
      assert.equal(await page.evaluate(() => document.documentElement.lang.slice(0, 2)), lang);
      assert.ok((await sideways(page)) <= 0, `${lang}: empty form scrolls sideways`);
      for (const type of ['wifi', 'email', 'phone', 'sms', 'contact', 'text']) {
        await chooseType(page, type);
        assert.ok((await sideways(page)) <= 0, `${lang}/${type} scrolls sideways`);
      }
      // With a code, with every warning showing, and with the longest message.
      await page.fill(field('text'), 'example.com');
      await waitForCode(page);
      await page.fill(field('fg'), '#ffffff');
      await page.fill(field('bg'), '#000000');
      await page.waitForFunction(() => !document.querySelector('#tool-qr-code [data-qr="colour-warning"]').hidden);
      assert.ok((await sideways(page)) <= 0, `${lang}: code and warnings scroll sideways`);
      await page.fill(field('text'), 'x'.repeat(3000));
      await waitForNoCode(page);
      assert.ok((await sideways(page)) <= 0, `${lang}: error message scrolls sideways`);
      // Nothing falls back to a raw key or to an empty label.
      const labels = await page.locator(`${TOOL} label:visible, ${TOOL} button:visible, ${TOOL} h2, ${TOOL} option`).allInnerTexts();
      for (const label of labels) assert.ok(label.trim() && !/^[a-z]+(_\w+|([A-Z][a-z]+)+)$/.test(label.trim()), `${lang}: suspicious label ${JSON.stringify(label)}`);
      await page.evaluate(() => localStorage.clear());
    }
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

// --------------------------------------------------- review regressions ----

// Playwright's WebKit takes a screenshot by putting a <style> element into the
// page for that moment, and the page's Content-Security-Policy refuses it
// (WebKit reports that in the console; Chromium and Firefox apply theirs out
// of the page's reach). The tool itself never adds a <style>, not even inside
// an SVG (the code on screen is a PNG): that is checked, and only that one
// report, made while the screenshot is taken, is set aside.
const INJECTED_STYLE =
  "console: Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive of the Content Security Policy.";
async function screenshotOf(site, locator) {
  assert.equal(await site.page.locator('style').count(), 0, 'no <style> element of its own on the page');
  const before = site.errors.length;
  const bytes = await locator.screenshot();
  await site.page.evaluate(() => 0); // any console message sent during the screenshot has arrived by now
  if ((process.env.BENRI_BROWSER || 'chromium') === 'webkit') {
    const during = site.errors.splice(before);
    const injected = during.indexOf(INJECTED_STYLE);
    if (injected !== -1) during.splice(injected, 1);
    site.errors.push(...during);
  }
  return bytes;
}

/** RGBA pixels of a screenshot (8-bit RGB or RGBA PNG, any filter). */
function readScreenshot(bytes) {
  const buf = Buffer.from(bytes);
  let p = 8;
  let width;
  let height;
  let type;
  const idat = [];
  while (p < buf.length) {
    const length = buf.readUInt32BE(p);
    const kind = buf.toString('latin1', p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + length);
    if (kind === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      assert.equal(data[8], 8);
      type = data[9];
    } else if (kind === 'IDAT') idat.push(data);
    p += 12 + length;
  }
  const channels = type === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = new Uint8Array(height * stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x += 1) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= channels ? out[y * stride + x - channels] : 0;
      const b = y ? out[(y - 1) * stride + x] : 0;
      const c = x >= channels && y ? out[(y - 1) * stride + x - channels] : 0;
      const paeth = () => {
        const q = a + b - c;
        const [pa, pb, pc] = [Math.abs(q - a), Math.abs(q - b), Math.abs(q - c)];
        return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      };
      out[y * stride + x] = (v + [0, a, b, (a + b) >> 1, paeth()][filter]) & 255;
    }
  }
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) rgba.set([out[i * channels], out[i * channels + 1], out[i * channels + 2], 255], i * 4);
  return { rgba, width, height };
}

test('on screen the code stays dark on light with its quiet zone, in the dark theme and in forced colours', needsDecoder, async () => {
  for (const contextOptions of [{}, { forcedColors: 'active' }]) {
    const site = await open({ colorScheme: 'dark', contextOptions: { deviceScaleFactor: 1, ...contextOptions } });
    const { page } = site;
    try {
      await site.goto('qr-code');
      const url = 'https://example.com/dark?mode=1';
      await page.fill(field('text'), url);
      await waitForCode(page);
      // What a camera pointed at the screen would see: only the frame, so
      // the quiet zone has to come from the picture itself.
      const shot = readScreenshot(await screenshotOf(site, page.locator(`${TOOL} .qr-frame`)));
      assert.equal(scan(shot)?.text, url, JSON.stringify(contextOptions));
      // The corner of the picture inside the frame's border is light.
      const inset = 3;
      const p = (inset * shot.width + inset) * 4;
      assert.ok(shot.rgba[p] > 200 && shot.rgba[p + 1] > 200 && shot.rgba[p + 2] > 200, 'the quiet zone is light');
      assert.deepEqual(site.errors, []);
    } finally {
      await site.close();
    }
  }
});

test('a damaged saved field cannot stop the tool from opening', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.goto('qr-code');
    for (const raw of ['{"fg":{"toString":1}}', '{"bg":{"valueOf":1,"toString":1},"type":"wifi"}', '{"type":"constructor","level":"__proto__","size":"1024"}']) {
      await page.evaluate((value) => localStorage.setItem('benri:qr-code:options', value), raw);
      await page.reload();
      await page.waitForSelector(`${TOOL} > *`);
      assert.equal(await page.locator(`${TOOL} [role="alert"]`).count(), 0, raw);
      await chooseType(page, 'text');
      await page.fill(field('text'), `opened with ${raw}`);
      await waitForCode(page);
      assert.equal(await page.inputValue(field('fg')), '#000000');
      assert.equal(await page.inputValue(field('bg')), '#ffffff');
    }
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('a tab left open in the background does not undo options chosen in another tab', async () => {
  const site = await open();
  const { page, context } = site;
  try {
    await site.goto('qr-code');
    const other = await context.newPage();
    await other.goto(`${site.url}?lang=en#/qr-code`);
    await other.waitForSelector(`${TOOL} > *`);
    await other.selectOption(field('level'), 'H');
    await other.selectOption(field('size'), '2048');
    await other.fill(field('fg'), '#0b2a6f');
    await other.close();
    // The first tab still shows its own options; changing one of them saves that one only.
    await chooseType(page, 'wifi');
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('benri:qr-code:options'))), {
      type: 'wifi',
      size: 2048,
      level: 'H',
      margin: 4,
      fg: '#0b2a6f',
      bg: '#ffffff',
    });
    await page.selectOption(field('margin'), '2');
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('benri:qr-code:options'))).level, 'H');
    // A reload shows what was saved last.
    await page.reload();
    await page.waitForSelector(`${TOOL} > *`);
    assert.deepEqual([await page.inputValue(field('level')), await page.inputValue(field('size')), await page.inputValue(field('margin'))], ['H', '2048', '2']);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('leaving with the cursor in a box leaves nothing running behind', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.goto('qr-code');
    await page.evaluate(() => {
      window.qrBlobs = { made: 0, freed: 0 };
      const make = URL.createObjectURL;
      const free = URL.revokeObjectURL;
      URL.createObjectURL = (blob) => {
        window.qrBlobs.made += 1;
        return make(blob);
      };
      URL.revokeObjectURL = (url) => {
        window.qrBlobs.freed += 1;
        return free(url);
      };
    });
    for (const [type, name, value] of [
      ['text', 'text', 'still typing'],
      ['email', 'emailTo', 'half@typ'],
    ]) {
      await chooseType(page, type);
      await page.fill(field(name), value);
      await page.waitForTimeout(300);
      const status = await page.evaluateHandle(() => document.querySelector('#tool-qr-code [role="status"].visually-hidden'));
      // The box still has focus when the page is taken down (Chrome then sends it a blur).
      await page.evaluate(() => {
        location.hash = '#/';
      });
      await page.waitForSelector('#tool-tray a');
      await page.waitForTimeout(1200);
      const { made, freed } = await page.evaluate(() => window.qrBlobs);
      assert.equal(made, freed, `${type}: every preview picture is released`);
      assert.equal(await status.evaluate((el) => el.textContent), '', `${type}: nothing announced after leaving`);
      await page.evaluate(() => {
        location.hash = '#/qr-code';
      });
      await page.waitForSelector(`${TOOL} .qr-frame`);
      assert.equal(await page.inputValue(field(name)), '', 'what was typed is forgotten');
    }
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('a half-typed address is not called wrong out loud, and the mark survives a language change', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.goto('qr-code');
    const status = `${TOOL} [role="status"].visually-hidden`;
    await chooseType(page, 'email');
    await page.waitForFunction((sel) => document.querySelector(sel).textContent.startsWith('Enter an email address'), status);
    await page.fill(field('emailTo'), 'someone');
    await page.waitForTimeout(1300);
    assert.ok((await page.locator(status).textContent()).startsWith('Enter an email address'), 'nothing new is said while typing');
    await page.locator(field('emailTo')).blur();
    await page.waitForFunction((sel) => document.querySelector(sel).textContent.startsWith('This does not look like'), status);

    await page.selectOption('#lang-select', 'de');
    await page.waitForFunction(() => document.documentElement.lang === 'de' && document.querySelector('#tool-qr-code [data-field="emailTo"]'));
    assert.equal(await page.inputValue(field('emailTo')), 'someone');
    assert.equal(await page.getAttribute(field('emailTo'), 'aria-invalid'), 'true');
    const errorId = (await page.getAttribute(field('emailTo'), 'aria-describedby')).split(' ').pop();
    assert.ok((await page.locator(`#${errorId}`).innerText()).startsWith('Das sieht nicht nach einer E-Mail-Adresse aus'));
    await page.waitForTimeout(1200);
    assert.equal(await page.locator(status).textContent(), '', 'a language change is not announced');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('the length offered for text that is too long fits the chosen level', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.goto('qr-code');
    await page.selectOption(field('level'), 'H');
    await page.fill(field('text'), 'a'.repeat(3000));
    await waitForMessage(page, 'This is too long for a QR code. Shorten it to about 1,273 characters.');
    await page.fill(field('text'), 'a'.repeat(1273));
    await waitForCode(page);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('on phones no kind of code is left alone on a row, and enlarged text neither scrolls sideways nor is cut off', async () => {
  const rowsOf = (page) =>
    page.evaluate(() => {
      const rows = {};
      for (const label of document.querySelectorAll('#tool-qr-code .segmented__label')) {
        const top = Math.round(label.getBoundingClientRect().top);
        rows[top] = (rows[top] || 0) + 1;
      }
      return Object.values(rows);
    });
  for (const lang of ['de', 'fr', 'es', 'ko', 'ja', 'hi', 'ar']) {
    for (const width of [320, 360, 390]) {
      const site = await open({ lang, viewport: { width, height: 740 } });
      try {
        await site.goto('qr-code');
        const rows = await rowsOf(site.page);
        assert.ok(new Set(rows).size === 1, `${lang} at ${width}px: rows of ${rows.join(' + ')}`);
        assert.ok((await sideways(site.page)) <= 0);
        if (width === 320) {
          await site.page.evaluate(() => {
            document.documentElement.style.fontSize = '200%';
          });
          for (const type of TYPES) {
            await chooseType(site.page, type);
            assert.ok((await sideways(site.page)) <= 0, `${lang}/${type} with text at 200% scrolls sideways`);
          }
          await chooseType(site.page, 'text');
          await site.page.fill(field('text'), 'x'.repeat(3000));
          await waitForNoCode(site.page);
          const clipped = await site.page.evaluate(() => {
            const frame = document.querySelector('#tool-qr-code .qr-frame').getBoundingClientRect();
            const text = document.querySelector('#tool-qr-code .qr-message').getBoundingClientRect();
            return text.top < frame.top || text.bottom > frame.bottom || text.left < frame.left || text.right > frame.right;
          });
          assert.equal(clipped, false, `${lang}: the message is cut off by its frame`);
          assert.ok((await rowsOf(site.page)).every((n) => n === 1), `${lang}: one kind per row with text at 200%`);
        }
        assert.deepEqual(site.errors, []);
      } finally {
        await site.close();
      }
    }
  }
});

// ------------------------------------------- second review regressions ----

test('the figure offered for content that is too long counts what was typed, and cutting to it gives a code', () => {
  const cases = [
    // A Japanese letter in an email link is nine characters (%E6%97%A5).
    ['email', { emailTo: 'a@example.com', subject: 'Hi', body: '日本語のテキスト'.repeat(400) }, 'body'],
    ['email', { emailTo: 'a@example.com', body: 'plain words '.repeat(400) }, 'body'],
    ['sms', { smsNumber: '+1 212 555 0123', smsMessage: 'x'.repeat(8000) }, 'smsMessage'],
    ['sms', { smsNumber: '+1 212 555 0123', smsMessage: 'X'.repeat(8000) }, 'smsMessage'], // alphanumeric mode
    // Every semicolon in a Wi-Fi password is written as two characters.
    ['wifi', { ssid: 'n', password: ';'.repeat(3000), security: 'WPA' }, 'password'],
    ['wifi', { ssid: 'カフェ'.repeat(800), password: 'not used', security: 'nopass' }, 'ssid'],
    ['contact', { given: 'Ана', family: 'Ivanova', org: 'Компания, ООО; '.repeat(300) }, 'org'],
    ['text', { text: '😀a'.repeat(3000) }, 'text'],
    ['text', { text: '7'.repeat(9000) }, 'text'],
  ];
  for (const [type, data, key] of cases) {
    const chars = Array.from(data[key]);
    for (const level of LEVELS) {
      const label = `${type} ${key} at ${level}`;
      assert.equal(encode(buildPayload(type, data).text, level).ok, false, `${label} is too long to begin with`);
      const limit = typedLimit(type, data, level);
      assert.ok(limit > 0 && limit < typedLength(type, data), label);
      // Shorten the longest box by what is over: a code. One character more: none.
      const over = typedLength(type, data) - limit;
      const cut = (extra) => encode(buildPayload(type, { ...data, [key]: chars.slice(0, chars.length - over + extra).join('') }).text, level).ok;
      assert.equal(cut(0), true, `${label}: shortening to ${limit} gives a code`);
      assert.equal(cut(1), false, `${label}: ${limit} is the most that fits`);
    }
  }
  // 400 × 8 Japanese letters in an email at M: far fewer than the 2,331 bytes a symbol holds.
  assert.equal(typedLimit('email', cases[0][1], 'M'), 269);
  assert.equal(typedLength('wifi', { ssid: 'ab', password: 'cd', security: 'nopass' }), 2);
  assert.equal(typedLength('text', { text: '  日本  ' }), 2);
  // A damaged kind or level is read as text at M, without throwing.
  assert.equal(typedLimit('constructor', { text: 'x'.repeat(5000) }, '__proto__'), 2331);
});

test('downloads are compressed even where the browser has no CompressionStream', async () => {
  // The hand-written deflate, read back by Node's own zlib.
  let seed = 7;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  for (const length of [0, 1, 3, 258, 259, 65535, 65536, 70001]) {
    for (const kind of ['random', 'runs', 'rows']) {
      const raw = Uint8Array.from({ length }, (_, i) => (kind === 'random' ? (random() * 256) | 0 : kind === 'runs' ? (((i / 37) | 0) % 2) * 255 : (i % 129) * 7));
      for (const distances of [[1], [1, 129], [1, 32768]]) {
        assert.ok(Buffer.from(raw).equals(zlib.inflateSync(Buffer.from(zlibDeflate(raw, distances)))), `${kind} ${length} ${distances}`);
      }
    }
  }
  const saved = globalThis.CompressionStream;
  try {
    globalThis.CompressionStream = undefined; // Safari before 16.4
    for (const [text, level, size, margin] of [
      ['https://example.com', 'M', 2048, 4],
      ['x'.repeat(2953), 'L', 2048, 8],
      ['日本語'.repeat(100), 'H', 1024, 3],
    ]) {
      const qr = encode(text, level);
      const options = { size, margin, fg: '#102030', bg: '#f0e0d0' };
      const stored = readPng(toPng(qr, options));
      const small = readPng(await toPngCompressed(qr, options));
      assertCrisp(small, qr, size, margin);
      assert.ok(small.bytes < stored.bytes / 5, `${small.bytes} bytes against ${stored.bytes} stored`);
    }
  } finally {
    globalThis.CompressionStream = saved;
  }
});

test('tool.css gives every logical offset a physical one first, for Safari before 14.1', async () => {
  const css = await readFile(path.join(ROOT, 'tools/qr-code/tool.css'), 'utf8');
  const blocks = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/\{[^{}]*\}/g) || [];
  for (const block of blocks) {
    for (const m of block.matchAll(/inset-(block|inline)-(start|end)\s*:/g)) {
      const physical = m[1] === 'block' ? (m[2] === 'start' ? 'top' : 'bottom') : null;
      const before = block.slice(0, m.index);
      if (physical) assert.match(before, new RegExp(`(^|[;{\\s])${physical}\\s*:`), `${m[0]} without ${physical} before it`);
      else assert.match(before, /(^|[;{\s])(left|right)\s*:/, `${m[0]} without left or right before it`);
    }
  }
});

test('with storage blocked or full, a language switch keeps the kind, the options and the code', async () => {
  for (const mode of ['blocked', 'full']) {
    const site = await open();
    const { page } = site;
    try {
      await site.context.addInitScript((m) => {
        const fail = () => {
          throw new DOMException('no storage', m === 'full' ? 'QuotaExceededError' : 'SecurityError');
        };
        Storage.prototype.setItem = fail;
        if (m === 'blocked') Storage.prototype.getItem = fail;
      }, mode);
      await site.goto('qr-code');
      await chooseType(page, 'wifi');
      await page.fill(field('ssid'), 'Home');
      await page.fill(field('password'), 'secret-password');
      await page.selectOption(field('level'), 'H');
      await page.selectOption(field('size'), '512');
      await page.fill(field('fg'), '#1d3fd0');
      const before = await waitForCode(page);
      await page.selectOption('#lang-select', 'de');
      await page.waitForFunction(() => document.documentElement.lang === 'de' && document.querySelector('#tool-qr-code .panel__title')?.textContent === 'Inhalt des Codes');
      await waitForCode(page, before);
      assert.ok(await page.locator(`${TOOL} .segmented__input[value="wifi"]`).isChecked(), mode);
      assert.deepEqual(
        [await page.inputValue(field('ssid')), await page.inputValue(field('level')), await page.inputValue(field('size')), await page.inputValue(field('fg'))],
        ['Home', 'H', '512', '#1d3fd0'],
        mode,
      );
      assertShows(await previewPixels(page), encode('WIFI:T:WPA;S:Home;P:secret-password;;', 'H'), 512, 4, mode);
      assert.deepEqual(site.errors, []);
    } finally {
      await site.close();
    }
  }
});

test('a colour warning is said once when it appears, not on opening or on a language switch', async () => {
  const site = await open();
  const { page } = site;
  const status = `${TOOL} [role="status"].visually-hidden`;
  try {
    await site.goto('');
    await page.evaluate(() => localStorage.setItem('benri:qr-code:options', JSON.stringify({ fg: '#ffffff', bg: '#000000' })));
    await site.goto('qr-code');
    const warning = page.locator(`${TOOL} [data-qr="colour-warning"]`);
    assert.ok((await warning.innerText()).startsWith('A light code on a dark background'));
    // Only one live region in the tool, and the warning is not one.
    assert.equal(await page.locator(`${TOOL} [role="status"], ${TOOL} [aria-live], ${TOOL} [role="alert"]`).count(), 1);
    const id = await warning.getAttribute('id');
    for (const name of ['fg', 'bg']) assert.equal(await page.getAttribute(field(name), 'aria-describedby'), id);
    await page.fill(field('text'), 'hello');
    await page.waitForFunction((sel) => document.querySelector(sel).textContent !== '', status);
    assert.equal(await page.locator(status).textContent(), 'QR code updated. It scans as: Text.', 'the warning that was there on opening is not repeated');

    await page.fill(field('fg'), '#000000');
    await page.fill(field('bg'), '#ffffff');
    await page.waitForFunction(() => document.querySelector('#tool-qr-code [data-qr="colour-warning"]').hidden);
    assert.equal(await page.getAttribute(field('fg'), 'aria-describedby'), null);
    await page.fill(field('bg'), '#222222');
    await page.waitForFunction((sel) => document.querySelector(sel).textContent.includes('too alike'), status);
    assert.equal(
      await page.locator(status).textContent(),
      'QR code updated. It scans as: Text. These two colours are too alike for cameras to tell apart. Make the code darker or the background lighter.',
    );
    await page.fill(field('text'), 'hello again');
    await page.waitForFunction((sel) => document.querySelector(sel).textContent === 'QR code updated. It scans as: Text.', status);

    await page.selectOption('#lang-select', 'ja');
    await page.waitForFunction(() => document.documentElement.lang === 'ja' && document.querySelector('#tool-qr-code [data-qr="colour-warning"]'));
    await page.waitForTimeout(1200);
    assert.equal(await page.locator(status).textContent(), '', 'nothing is said on a language switch');
    assert.ok(!(await page.locator(`${TOOL} [data-qr="colour-warning"]`).isHidden()));
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('the message for content too long counts what was typed into the form', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.goto('qr-code');
    await chooseType(page, 'email');
    const data = { emailTo: 'a@example.com', subject: '', body: '日本語のテキスト'.repeat(125) };
    await page.fill(field('emailTo'), data.emailTo);
    await page.fill(field('body'), data.body);
    const limit = typedLimit('email', data, 'M');
    assert.ok(limit < 1000);
    await waitForMessage(page, `This is too long for a QR code. Shorten it to about ${limit} characters.`);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('with a margin under 4 the code on screen still has 4 squares of its own background around it', async () => {
  for (const contextOptions of [{ colorScheme: 'dark' }, { colorScheme: 'dark', forcedColors: 'active' }, { colorScheme: 'light' }]) {
    const site = await open({ colorScheme: contextOptions.colorScheme, contextOptions: { deviceScaleFactor: 1, ...contextOptions } });
    const { page } = site;
    const label = JSON.stringify(contextOptions);
    try {
      await site.goto('qr-code');
      const url = 'https://example.com/scan-me';
      await page.fill(field('text'), url);
      let last = await waitForCode(page);
      const qr = encode(url, 'M');
      for (const margin of [0, 1, 3, 4]) {
        if (margin !== 4) {
          await page.selectOption(field('margin'), String(margin));
          last = await waitForCode(page, last);
        }
        const frame = page.locator(`${TOOL} .qr-frame`);
        const box = await frame.boundingBox();
        const img = await page.locator(`${TOOL} .qr-image`).boundingBox();
        const shot = readScreenshot(await screenshotOf(site, frame));
        // Where the code's squares are on the screenshot.
        const square = img.width / (qr.size + 2 * margin);
        const left = img.x - box.x + margin * square;
        const top = img.y - box.y + margin * square;
        const light = (x, y) => {
          const p = (Math.round(y) * shot.width + Math.round(x)) * 4;
          return shot.rgba[p] > 200 && shot.rgba[p + 1] > 200 && shot.rgba[p + 2] > 200;
        };
        // Two and three and a half squares out from each side of the code, all the way along.
        for (const out of [2, 3.5]) {
          for (let i = -out; i <= qr.size + out; i += 0.5) {
            const along = i * square;
            for (const [x, y] of [
              [left + along, top - out * square],
              [left + along, top + (qr.size + out) * square],
              [left - out * square, top + along],
              [left + (qr.size + out) * square, top + along],
            ]) {
              if (!light(x, y)) assert.fail(`${label}, margin ${margin}: dark at ${out} squares out (${Math.round(x)}, ${Math.round(y)})`);
            }
          }
        }
        // And the code itself is there: its top-left finder is dark at the centre.
        assert.ok(!light(left + 3.5 * square, top + 3.5 * square), `${label}, margin ${margin}: finder`);
        if (zxingCpp) assert.equal(await scanZxing(shot), url, `${label}, margin ${margin}: ZXing`);
        if (jsQR) assert.equal(scan(shot)?.text, url, `${label}, margin ${margin}: jsQR`);
      }
      // The downloads keep the margin that was chosen.
      assertCrisp(readPng((await download(page, `${TOOL} [data-qr="png"]`)).bytes), qr, 1024, 3);
      assert.deepEqual(site.errors, []);
    } finally {
      await site.close();
    }
  }
});

test('Clear puts the cursor in the first box as shown, family name first in Japanese', async () => {
  const site = await open({ lang: 'ja' });
  const { page } = site;
  try {
    await site.goto('qr-code');
    await chooseType(page, 'contact');
    await page.fill(field('family'), '山田');
    await page.fill(field('given'), '太郎');
    await waitForCode(page);
    await page.locator(`${TOOL} .qr-layout > section:first-child .btn-row button`).click();
    await waitForNoCode(page);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.field), 'family');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});
