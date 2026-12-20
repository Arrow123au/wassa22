// QR code maker: text or link, Wi-Fi, email, phone, SMS and contact card.
//
// Everything above `export default` is pure and runs in Node, so the tests can
// build a code, decode it with an independent reader and compare.
//
// The symbol itself comes from Project Nayuki's encoder (vendor/qrcodegen.js,
// MIT). This file decides what text goes in, which mode to use, and turns the
// finished grid into an SVG and a PNG without a <canvas>: browsers that
// randomise canvas read-back to stop fingerprinting would otherwise hand
// people a damaged image.

import { h, field, select, segmented, nextId } from '../../assets/js/ui.js';
import qrcodegen from './vendor/qrcodegen.js';

const { QrCode, QrSegment } = qrcodegen;

// ------------------------------------------------------------- content ----

export const TYPES = ['text', 'wifi', 'email', 'phone', 'sms', 'contact'];

/** Replace lone surrogates so nothing downstream throws on broken pasted text. */
function wellFormed(value) {
  const s = String(value ?? '');
  if (typeof s.toWellFormed === 'function') return s.toWellFormed();
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += s[i] + s[i + 1];
        i += 1;
      } else out += '\ufffd';
    } else if (c >= 0xdc00 && c <= 0xdfff) out += '\ufffd';
    else out += s[i];
  }
  return out;
}

const DIGIT_ZEROS = [0x0660, 0x06f0, 0x0966, 0xff10]; // Arabic-Indic, Persian, Devanagari, full-width
function asciiDigits(text) {
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    const zero = DIGIT_ZEROS.find((start) => cp >= start && cp <= start + 9);
    out += zero ? String(cp - zero) : ch;
  }
  return out;
}

/**
 * Wi-Fi network, in the format phone cameras understand:
 *   WIFI:T:WPA;S:name;P:password;H:true;;
 * Backslash, semicolon, comma, colon and double quote are escaped with a
 * backslash. Values are never wrapped in quotes: current Android and iOS
 * readers would take the quotes as part of the name or password.
 */
export function wifiPayload({ ssid = '', password = '', security = 'WPA', hidden = false } = {}) {
  const esc = (s) => wellFormed(s).replace(/([\\;,:"])/g, '\\$1');
  const type = security === 'WEP' || security === 'nopass' ? security : 'WPA';
  let out = `WIFI:T:${type};S:${esc(ssid)};`;
  if (type !== 'nopass') out += `P:${esc(password)};`;
  if (hidden) out += 'H:true;';
  return `${out};`;
}

export function splitEmails(text) {
  return wellFormed(text)
    .split(/[\s,;]+/)
    .filter(Boolean);
}

export function isEmail(address) {
  return /^[^\s@,;<>()]+@[^\s@,;<>()]+\.[^\s@,;<>().]+$/.test(address) && !address.includes('..');
}

/** mailto: link (RFC 6068): everything outside the unreserved set is percent-encoded as UTF-8. */
export function mailtoPayload({ to = '', subject = '', body = '' } = {}) {
  const addresses = splitEmails(to).map((a) => encodeURIComponent(a).replace(/%40/g, '@'));
  const params = [];
  const subjectLine = wellFormed(subject).replace(/[\r\n]+/g, ' ').trim();
  if (subjectLine) params.push(`subject=${encodeURIComponent(subjectLine)}`);
  const message = wellFormed(body).replace(/\r\n?|\n/g, '\r\n');
  if (message.trim()) params.push(`body=${encodeURIComponent(message)}`);
  return `mailto:${addresses.join(',')}${params.length ? `?${params.join('&')}` : ''}`;
}

/**
 * "+81 (90) 1234-5678" -> "+819012345678". Digits written in other scripts
 * are converted. Returns '' when the text is not a phone number.
 */
export function cleanPhone(input) {
  const s = asciiDigits(String(input ?? ''))
    .replace(/\uff0b/g, '+')
    .trim();
  if (!/^\+?[\d\s\u00a0\u202f().\/*#\-\u2010-\u2015]+$/.test(s)) return '';
  const body = s.replace(/[^\d*#]/g, '');
  if (!/\d/.test(body)) return '';
  return (s.startsWith('+') ? '+' : '') + body;
}

export function telPayload(number) {
  const clean = cleanPhone(number);
  return clean ? `tel:${clean.replace(/#/g, '%23')}` : '';
}

/** SMSTO:number:message — the form both iPhone and Android cameras act on. */
export function smsPayload({ number = '', message = '' } = {}) {
  const clean = cleanPhone(number);
  if (!clean) return '';
  const text = wellFormed(message);
  return text.trim() ? `SMSTO:${clean}:${text}` : `SMSTO:${clean}`;
}

export function normalizeUrl(input) {
  const url = wellFormed(input).trim().replace(/\s+/g, '');
  if (!url) return '';
  return /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
}

const CJK_NAME = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u30fc\u30fb]+$/u;

/** The name as one line: family name first for names written in Chinese, Japanese or Korean script. */
export function formatName(given, family, lang = 'en') {
  if (!given || !family) return given || family || '';
  if (CJK_NAME.test(given) && CJK_NAME.test(family)) return lang === 'ja' ? `${family} ${given}` : `${family}${given}`;
  return `${given} ${family}`;
}

/**
 * Contact card: vCard 3.0 (RFC 2426). Lines end in CRLF; backslash, comma,
 * semicolon and line breaks inside a value are escaped.
 */
export function vcardPayload({ given = '', family = '', org = '', phone = '', email = '', url = '' } = {}, lang = 'en') {
  const tidy = (s) => wellFormed(s).trim();
  const esc = (s) =>
    tidy(s)
      .replace(/\\/g, '\\\\')
      .replace(/\r\n?|\n/g, '\\n')
      .replace(/([,;])/g, '\\$1');
  const g = tidy(given);
  const f = tidy(family);
  const o = tidy(org);
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', `N:${esc(f)};${esc(g)};;;`, `FN:${esc(formatName(g, f, lang) || o)}`];
  if (o) lines.push(`ORG:${esc(o)}`);
  const tel = cleanPhone(phone);
  if (tel) lines.push(`TEL:${tel}`);
  const mail = tidy(email);
  if (mail) lines.push(`EMAIL;TYPE=INTERNET:${esc(mail)}`);
  const link = normalizeUrl(url);
  if (link) lines.push(`URL:${link}`);
  lines.push('END:VCARD');
  return `${lines.join('\r\n')}\r\n`;
}

function kindOfText(text) {
  if (/^(https?:\/\/|www\.)\S+$/i.test(text)) return 'link';
  if (/^mailto:/i.test(text)) return 'email';
  if (/^tel:/i.test(text)) return 'phone';
  if (/^sms(to)?:/i.test(text)) return 'sms';
  if (/^WIFI:/.test(text)) return 'wifi';
  if (/^(BEGIN:VCARD|MECARD:)/i.test(text)) return 'contact';
  return 'text';
}

const BARE_DOMAIN = /^(?!www\.)[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}([/?#]\S*)?$/i;
const hasEdgeSpace = (s) => s !== s.trim();

/**
 * What the form currently describes.
 *   { text, kind, notes }            ready to encode
 *   { prompt, field, invalid, notes } something is missing (`invalid` when a
 *                                     field is filled in but wrong)
 * `prompt` and the values in `notes` are keys in strings.js; `field` and the
 * keys of `notes` name the input they belong to.
 */
export function buildPayload(type, data = {}, lang = 'en') {
  const d = (key) => wellFormed(data[key]);
  const notes = {};
  const missing = (prompt, fieldName, invalid = false) => ({ prompt, field: fieldName, invalid, notes });

  if (type === 'wifi') {
    const ssid = d('ssid');
    const password = d('password');
    const security = data.security === 'WEP' || data.security === 'nopass' ? data.security : 'WPA';
    if (ssid && hasEdgeSpace(ssid)) notes.ssid = 'edgeSpaceNote';
    if (security !== 'nopass' && password) {
      if (hasEdgeSpace(password)) notes.password = 'edgeSpaceNote';
      else if (security === 'WPA' && Array.from(password).length < 8) notes.password = 'wifiShortNote';
    }
    if (!ssid.trim()) return missing('promptWifi', 'ssid');
    if (security !== 'nopass' && !password) return missing('promptWifiPassword', 'password');
    return { text: wifiPayload({ ssid, password, security, hidden: Boolean(data.hidden) }), kind: 'wifi', notes };
  }

  if (type === 'email') {
    const addresses = splitEmails(d('emailTo'));
    if (!addresses.length) return missing('promptEmail', 'emailTo');
    if (!addresses.every(isEmail)) return missing('invalidEmail', 'emailTo', true);
    return { text: mailtoPayload({ to: d('emailTo'), subject: d('subject'), body: d('body') }), kind: 'email', notes };
  }

  if (type === 'phone') {
    if (!d('phone').trim()) return missing('promptPhone', 'phone');
    const text = telPayload(d('phone'));
    if (!text) return missing('invalidPhone', 'phone', true);
    return { text, kind: 'phone', notes };
  }

  if (type === 'sms') {
    if (!d('smsNumber').trim()) return missing('promptPhone', 'smsNumber');
    const text = smsPayload({ number: d('smsNumber'), message: d('smsMessage') });
    if (!text) return missing('invalidPhone', 'smsNumber', true);
    return { text, kind: 'sms', notes };
  }

  if (type === 'contact') {
    const card = { given: d('given'), family: d('family'), org: d('org'), phone: d('cPhone'), email: d('cEmail'), url: d('cUrl') };
    if (!card.given.trim() && !card.family.trim() && !card.org.trim()) return missing('promptContact', 'given');
    if (card.phone.trim() && !cleanPhone(card.phone)) return missing('invalidPhone', 'cPhone', true);
    if (card.email.trim() && !isEmail(card.email.trim())) return missing('invalidEmail', 'cEmail', true);
    return { text: vcardPayload(card, lang), kind: 'contact', notes };
  }

  const text = d('text').trim();
  if (!text) return missing('promptText', 'text');
  if (BARE_DOMAIN.test(text)) notes.text = 'schemeNote';
  return { text, kind: kindOfText(text), notes };
}

/**
 * How many characters the person typed into the boxes that make up the code
 * (not the password of an open network, which is left out of it).
 */
export function typedLength(type, data = {}) {
  if (!typedKeys(type, data)) return Array.from(wellFormed(data.text).trim()).length;
  return typedKeys(type, data).reduce((n, key) => n + Array.from(wellFormed(data[key])).length, 0);
}

function typedKeys(type, data) {
  if (type === 'wifi') return data.security === 'nopass' ? ['ssid'] : ['ssid', 'password'];
  if (type === 'email') return ['emailTo', 'subject', 'body'];
  if (type === 'phone') return ['phone'];
  if (type === 'sms') return ['smsNumber', 'smsMessage'];
  if (type === 'contact') return ['given', 'family', 'org', 'cPhone', 'cEmail', 'cUrl'];
  return null; // text: the one box, trimmed
}

/** Whether `text` fits the largest symbol at `level`: the test `encode` makes first. */
function fitsSymbol(text, level) {
  const mode = segmentMode(text);
  const length = mode === 'byte' ? new TextEncoder().encode(text).length : text.length;
  return length <= CAPACITY[mode][level];
}

/**
 * For content too long for a code: how many characters, counted as typed,
 * do fit. The figure that `encode` gives counts the finished text, which can
 * be far longer than what was typed (a Japanese letter in an email link is
 * nine characters, %E6%97%A5; a semicolon in a Wi-Fi password is two). This
 * cuts the longest box from its end until the code fits, so that shortening
 * to the figure offered really does give a code.
 */
export function typedLimit(type, data = {}, level = 'M', lang = 'en') {
  const lvl = LEVELS.includes(level) ? level : 'M';
  const keys = typedKeys(type, data) || ['text'];
  let key = keys[0];
  let longest = -1;
  for (const k of keys) {
    const n = Array.from(wellFormed(data[k])).length;
    if (n > longest) [key, longest] = [k, n];
  }
  const chars = Array.from(wellFormed(data[key]));
  const fits = (n) => {
    const payload = buildPayload(type, { ...data, [key]: chars.slice(0, n).join('') }, lang);
    return !payload.text || fitsSymbol(payload.text, lvl);
  };
  const typed = typedLength(type, data);
  if (!fits(0)) {
    // The other boxes are too long by themselves: say roughly, from the share
    // of the finished text that fits.
    const text = wellFormed(buildPayload(type, data, lang).text);
    const mode = segmentMode(text);
    const length = mode === 'byte' ? new TextEncoder().encode(text).length : text.length;
    return Math.max(1, Math.floor((CAPACITY[mode][lvl] * typed) / Math.max(1, length)));
  }
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(mid)) lo = mid;
    else hi = mid - 1;
  }
  return Math.max(1, typed - (chars.length - lo));
}

// ------------------------------------------------------------- encoding ----

export const LEVELS = ['L', 'M', 'Q', 'H'];
const ECC = { L: QrCode.Ecc.LOW, M: QrCode.Ecc.MEDIUM, Q: QrCode.Ecc.QUARTILE, H: QrCode.Ecc.HIGH };

// How much the largest symbol (version 40) holds — ISO/IEC 18004, table 7.
// Digits, characters and bytes respectively.
export const CAPACITY = {
  numeric: { L: 7089, M: 5596, Q: 3993, H: 3057 },
  alphanumeric: { L: 4296, M: 3391, Q: 2420, H: 1852 },
  byte: { L: 2953, M: 2331, Q: 1663, H: 1273 },
};

/** The most compact mode that can hold the whole text. */
export function segmentMode(text) {
  if (/^[0-9]+$/.test(text)) return 'numeric';
  if (/^[0-9A-Z $%*+\-./:]+$/.test(text)) return 'alphanumeric';
  return 'byte';
}

/**
 * Encode text as a QR code.
 *   null                                           for empty text
 *   { ok: true, size, version, level, mask, mode, modules }
 *       `modules` is a Uint8Array of size*size, row by row, 1 = dark
 *   { ok: false, reason: 'too-long', fitsLower, maxChars, mode }
 *       `fitsLower`: a lower error-correction level would make it fit
 *       `maxChars`: roughly how many characters of this kind of text fit
 *
 * Text that is not all digits or upper-case alphanumerics is stored as UTF-8
 * bytes with no ECI marker, which is what phone cameras expect.
 */
export function encode(input, level = 'M') {
  const text = wellFormed(input);
  if (!text) return null;
  const lvl = LEVELS.includes(level) ? level : 'M';
  const mode = segmentMode(text);
  const bytes = mode === 'byte' ? new TextEncoder().encode(text) : null;
  const length = bytes ? bytes.length : text.length;

  const tooLong = () => {
    const chars = Array.from(text).length;
    // The figure is for the level in use, so that shortening the text to it
    // really does give a code without changing anything else.
    const max = CAPACITY[mode][lvl];
    return {
      ok: false,
      reason: 'too-long',
      mode,
      fitsLower: lvl !== 'L' && length <= CAPACITY[mode].L,
      maxChars: bytes ? Math.floor((max * chars) / length) : max,
    };
  };
  // Checked first so that a pasted megabyte is turned away at once.
  if (length > CAPACITY[mode][lvl]) return tooLong();

  let segment;
  if (mode === 'numeric') segment = QrSegment.makeNumeric(text);
  else if (mode === 'alphanumeric') segment = QrSegment.makeAlphanumeric(text);
  else segment = QrSegment.makeBytes(bytes);

  let qr;
  try {
    // boostEcl is off: the level the person picked is the level they get.
    qr = QrCode.encodeSegments([segment], ECC[lvl], 1, 40, -1, false);
  } catch (err) {
    if (err instanceof RangeError) return tooLong();
    throw err;
  }
  const { size } = qr;
  const modules = new Uint8Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) if (qr.getModule(x, y)) modules[y * size + x] = 1;
  }
  return { ok: true, size, version: qr.version, level: lvl, mask: qr.mask, mode, modules };
}

// -------------------------------------------------------------- colours ----

export function normalizeHex(value, fallback = '#000000') {
  // Only a string can be a colour. Anything else (a damaged saved value such
  // as {"toString":1}) would make String() throw.
  if (typeof value !== 'string') return fallback;
  const s = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  return fallback;
}

function rgb(hex) {
  const n = parseInt(normalizeHex(hex).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** WCAG 2 relative luminance, 0 (black) to 1 (white). */
export function luminance(hex) {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio, 1 (identical) to 21 (black on white). */
export function contrastRatio(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// Below about 3:1 the dark and light squares differ by less than half the
// reflectance range, which is where print-quality grading (ISO/IEC 15415
// symbol contrast) drops under grade B and cameras start to fail.
export const MIN_CONTRAST = 3;

/** 'low' (too alike to scan), 'inverted' (light code on dark), or null. */
export function colourProblem(fg, bg) {
  if (contrastRatio(fg, bg) < MIN_CONTRAST) return 'low';
  if (luminance(fg) > luminance(bg)) return 'inverted';
  return null;
}

// -------------------------------------------------------------- drawing ----

export const SIZES = [256, 512, 1024, 2048];
export const MARGINS = [0, 1, 2, 3, 4, 6, 8];
export const DEFAULTS = { type: 'text', size: 1024, level: 'M', margin: 4, fg: '#000000', bg: '#ffffff' };

/**
 * Whole pixels per square for an image `size` pixels wide. The image keeps
 * exactly the size asked for; pixels left over widen the margin evenly.
 */
export function fit(size, count, margin) {
  const total = count + 2 * margin;
  const scale = Math.max(1, Math.floor(size / total));
  const side = Math.max(size, total * scale);
  return { scale, side, offset: Math.floor((side - count * scale) / 2) };
}

/** One path covering every dark square, a row at a time, in square units. */
export function svgPath(qr, margin = DEFAULTS.margin) {
  const { size, modules } = qr;
  let d = '';
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!modules[y * size + x]) continue;
      let run = 1;
      while (x + run < size && modules[y * size + x + run]) run += 1;
      d += `M${x + margin} ${y + margin}h${run}v1h-${run}z`;
      x += run;
    }
  }
  return d;
}

export function toSvg(qr, { size = DEFAULTS.size, margin = DEFAULTS.margin, fg = DEFAULTS.fg, bg = DEFAULTS.bg } = {}) {
  const total = qr.size + 2 * margin;
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${size}" height="${size}" shape-rendering="crispEdges">` +
    `<rect width="${total}" height="${total}" fill="${normalizeHex(bg, DEFAULTS.bg)}"/>` +
    `<path fill="${normalizeHex(fg, DEFAULTS.fg)}" d="${svgPath(qr, margin)}"/>` +
    '</svg>\n'
  );
}

// PNG, written by hand: one bit per pixel with a two-colour palette (0 =
// background, 1 = code), every scanline unfiltered.

function scanlines(qr, { size = DEFAULTS.size, margin = DEFAULTS.margin } = {}) {
  const { scale, side, offset } = fit(size, qr.size, margin);
  const stride = 1 + Math.ceil(side / 8); // filter byte + packed pixels
  const data = new Uint8Array(side * stride);
  const line = new Uint8Array(stride);
  for (let y = 0; y < qr.size; y += 1) {
    line.fill(0);
    for (let x = 0; x < qr.size; x += 1) {
      if (!qr.modules[y * qr.size + x]) continue;
      const start = offset + x * scale;
      for (let px = start; px < start + scale; px += 1) line[1 + (px >> 3)] |= 0x80 >> (px & 7);
    }
    for (let row = 0; row < scale; row += 1) data.set(line, (offset + y * scale + row) * stride);
  }
  return { side, data };
}

let crcTable;
function crc32(bytes, start, end) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = start; i < end; i += 1) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function adler32(bytes) {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** A valid zlib stream that stores the bytes without compressing them. */
function zlibStore(raw) {
  const blocks = Math.max(1, Math.ceil(raw.length / 65535));
  const out = new Uint8Array(2 + blocks * 5 + raw.length + 4);
  out[0] = 0x78;
  out[1] = 0x01;
  let p = 2;
  for (let i = 0; i < blocks; i += 1) {
    const start = i * 65535;
    const len = Math.min(65535, raw.length - start);
    out[p] = i === blocks - 1 ? 1 : 0;
    out[p + 1] = len & 255;
    out[p + 2] = len >>> 8;
    out[p + 3] = ~len & 255;
    out[p + 4] = (~len >>> 8) & 255;
    out.set(raw.subarray(start, start + len), p + 5);
    p += 5 + len;
  }
  new DataView(out.buffer).setUint32(p, adler32(raw));
  return out;
}

// Deflate with the fixed Huffman codes of RFC 1951, section 3.2.6, looking
// for repeats only one byte back (runs of light or dark) and one scanline
// back (every row of squares is drawn `scale` times over). For the pictures
// made here that is nearly as small as a full compressor; it is used where
// the browser has no CompressionStream (Safari before 16.4).
const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];

/** A valid zlib stream of `raw`, compressed. `distances`: how far back to look for repeats. */
export function zlibDeflate(raw, distances = [1]) {
  const out = [0x78, 0x01];
  let acc = 0; // bits not yet written, least significant first
  let bits = 0;
  const put = (value, count) => {
    acc |= value << bits;
    bits += count;
    while (bits >= 8) {
      out.push(acc & 255);
      acc >>>= 8;
      bits -= 8;
    }
  };
  // Huffman codes go out most significant bit first.
  const code = (value, count) => {
    let reversed = 0;
    for (let i = 0; i < count; i += 1) reversed |= ((value >> i) & 1) << (count - 1 - i);
    put(reversed, count);
  };
  const symbol = (s) => {
    if (s < 144) code(0x30 + s, 8);
    else if (s < 256) code(0x190 + s - 144, 9);
    else if (s < 280) code(s - 256, 7);
    else code(0xc0 + s - 280, 8);
  };
  const lastIndex = (table, value) => {
    let i = table.length - 1;
    while (table[i] > value) i -= 1;
    return i;
  };
  put(1, 1); // the last block
  put(1, 2); // fixed Huffman codes
  const n = raw.length;
  for (let i = 0; i < n; ) {
    let best = 0;
    let bestDistance = 0;
    for (const d of distances) {
      if (d > i || d > 32768) continue;
      let length = 0;
      while (length < 258 && i + length < n && raw[i + length] === raw[i + length - d]) length += 1;
      if (length > best) {
        best = length;
        bestDistance = d;
      }
    }
    if (best >= 3) {
      const l = lastIndex(LENGTH_BASE, best);
      symbol(257 + l);
      put(best - LENGTH_BASE[l], LENGTH_EXTRA[l]);
      const d = lastIndex(DIST_BASE, bestDistance);
      code(d, 5);
      put(bestDistance - DIST_BASE[d], DIST_EXTRA[d]);
      i += best;
    } else {
      symbol(raw[i]);
      i += 1;
    }
  }
  symbol(256); // end of block
  if (bits) out.push(acc & 255);
  const sum = adler32(raw);
  out.push(sum >>> 24, (sum >>> 16) & 255, (sum >>> 8) & 255, sum & 255);
  return Uint8Array.from(out);
}

async function zlibCompress(raw, stride) {
  const fallback = () => zlibDeflate(raw, [1, stride]);
  if (typeof CompressionStream !== 'function' || typeof Response !== 'function') return fallback();
  try {
    const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return fallback();
  }
}

function pngFile(side, zlibData, fg, bg) {
  const chunk = (type, data) => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
    return out;
  };
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, side);
  view.setUint32(4, side);
  header[8] = 1; // bit depth
  header[9] = 3; // palette
  const parts = [
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    chunk('IHDR', header),
    chunk('PLTE', Uint8Array.from([...rgb(normalizeHex(bg, DEFAULTS.bg)), ...rgb(normalizeHex(fg, DEFAULTS.fg))])),
    chunk('IDAT', zlibData),
    chunk('IEND', new Uint8Array(0)),
  ];
  const file = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let p = 0;
  for (const part of parts) {
    file.set(part, p);
    p += part.length;
  }
  return file;
}

/** PNG bytes, built at once (stored, not compressed). Used for the preview. */
export function toPng(qr, options = {}) {
  const { side, data } = scanlines(qr, options);
  return pngFile(side, zlibStore(data), options.fg, options.bg);
}

/** The same picture as a small file: compressed where the browser can. Used for downloads. */
export async function toPngCompressed(qr, options = {}) {
  const { side, data } = scanlines(qr, options);
  return pngFile(side, await zlibCompress(data, 1 + Math.ceil(side / 8)), options.fg, options.bg);
}

// ------------------------------------------------------------------ UI ----

const blankContent = () => ({
  text: '',
  ssid: '',
  password: '',
  security: 'WPA',
  hidden: false,
  emailTo: '',
  subject: '',
  body: '',
  phone: '',
  smsNumber: '',
  smsMessage: '',
  given: '',
  family: '',
  org: '',
  cPhone: '',
  cEmail: '',
  cUrl: '',
});

const TYPE_FIELDS = {
  text: ['text'],
  wifi: ['ssid', 'password', 'hidden'],
  email: ['emailTo', 'subject', 'body'],
  phone: ['phone'],
  sms: ['smsNumber', 'smsMessage'],
  contact: ['given', 'family', 'org', 'cPhone', 'cEmail', 'cUrl'],
};

// What the person typed lives here, in this tab's memory, so that it survives
// a change of language. It is never written to storage (it may hold a Wi-Fi
// password or someone's contact details) and is dropped on leaving the tool.
// The fields already left once (whose mistakes are pointed out) go with it,
// and so do the options this tab shows: when storage is blocked or full they
// would otherwise fall back to the defaults (back to "Text or link", with the
// Wi-Fi code just made gone from the screen).
let memory = null;
let memoryTouched = null;
let memoryOptions = null;

const DENSE_VERSION = 20;
const QUIET = 4; // squares of blank border a scanner expects (ISO/IEC 18004)
const PERCENT = { L: 0.07, M: 0.15, Q: 0.25, H: 0.3 };
const FAMILY_NAME_FIRST = new Set(['ja', 'zh', 'ko']);

export function readOptions(store) {
  const raw = store.get('options', null);
  const saved = raw && typeof raw === 'object' ? raw : {};
  return {
    type: TYPES.includes(saved.type) ? saved.type : DEFAULTS.type,
    size: SIZES.includes(saved.size) ? saved.size : DEFAULTS.size,
    level: LEVELS.includes(saved.level) ? saved.level : DEFAULTS.level,
    margin: MARGINS.includes(saved.margin) ? saved.margin : DEFAULTS.margin,
    fg: normalizeHex(saved.fg, DEFAULTS.fg),
    bg: normalizeHex(saved.bg, DEFAULTS.bg),
  };
}

export default {
  mount(root, ctx) {
    const { t, tc, fmt } = ctx;

    const CSS = new URL('./tool.css', import.meta.url).href;
    if (!document.querySelector(`link[href="${CSS}"]`)) document.head.append(h('link', { rel: 'stylesheet', href: CSS }));

    if (!memory) {
      memory = blankContent();
      memoryTouched = new Set();
      memoryOptions = null;
    }
    // Changed in place from here on, so the memory always holds what is shown.
    const opts = memoryOptions || readOptions(ctx.store);
    memoryOptions = opts;
    const data = memory;
    const touched = memoryTouched;
    const parts = {}; // per input: { control, hintId, note, error }
    let current = null; // the code on screen: { qr, kind }
    let previewUrl = null;
    let typingTimer;
    let announceTimer;
    let lastSpoken = '';
    let lastWarning = '';
    // Set by the cleanup. Taking the page down while a box has focus makes
    // Chrome send that box a blur; nothing may be drawn or timed after that.
    let disposed = false;

    // Only the options this tab changed are written, over whatever is saved
    // now: a tab left open in the background must not undo choices made since
    // in another tab.
    const saveOptions = (...keys) => {
      const latest = readOptions(ctx.store);
      for (const key of keys) latest[key] = opts[key];
      ctx.store.set('options', latest);
    };

    // ---- content form ----

    function wire(key, control, event = 'input') {
      control.addEventListener(event, () => {
        if (disposed) return;
        data[key] = control.type === 'checkbox' ? control.checked : control.value;
        if (event === 'input') scheduleUpdate();
        else update();
      });
      // Complaints about a half-typed address wait until the person moves on.
      control.addEventListener('blur', () => {
        if (disposed) return;
        if (String(data[key]).trim() && !touched.has(key)) {
          touched.add(key);
          update({ announce: 'changed' });
        }
      });
    }

    function textField(key, label, { hint, multiline = false, ...attrs } = {}) {
      const control = multiline
        ? h('textarea', { class: 'textarea', dir: 'auto', spellcheck: 'false', autocapitalize: 'off', ...attrs })
        : h('input', { type: 'text', class: 'input', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off', ...attrs });
      control.value = data[key];
      control.dataset.field = key;
      wire(key, control);
      const wrap = field(label, control, { hint });
      const note = h('p', { class: 'field__hint', id: `${control.id}-note`, hidden: true });
      const error = h('p', { class: 'error', id: `${control.id}-error`, hidden: true });
      wrap.append(note, error);
      parts[key] = { control, wrap, note, error, hintId: hint ? `${control.id}-hint` : null };
      return wrap;
    }

    function setMessages(key, noteText, errorText) {
      const { control, note, error, hintId } = parts[key];
      note.textContent = noteText || '';
      note.hidden = !noteText;
      error.textContent = errorText || '';
      error.hidden = !errorText;
      if (errorText) control.setAttribute('aria-invalid', 'true');
      else control.removeAttribute('aria-invalid');
      const ids = [hintId, noteText && note.id, errorText && error.id].filter(Boolean);
      if (ids.length) control.setAttribute('aria-describedby', ids.join(' '));
      else control.removeAttribute('aria-describedby');
    }

    const hiddenBox = h('input', { type: 'checkbox', checked: data.hidden, dataset: { field: 'hidden' } });
    wire('hidden', hiddenBox, 'change');

    const securitySelect = select(
      [
        { value: 'WPA', label: t('securityWpa') },
        { value: 'WEP', label: t('securityWep') },
        { value: 'nopass', label: t('securityNone') },
      ],
      {
        value: data.security,
        dataset: { field: 'security' },
        onchange: (value) => {
          data.security = value;
          update();
        },
      },
    );

    const nameFields = [
      textField('given', t('givenLabel'), { autocomplete: 'given-name', autocapitalize: 'words', dir: 'auto' }),
      textField('family', t('familyLabel'), { autocomplete: 'family-name', autocapitalize: 'words', dir: 'auto' }),
    ];
    if (FAMILY_NAME_FIRST.has(ctx.lang)) nameFields.reverse();

    const groups = {
      text: h(
        'div',
        { class: 'stack' },
        textField('text', t('textLabel'), { multiline: true, rows: '4', placeholder: t('textPlaceholder'), class: 'textarea qr-text' }),
      ),
      wifi: h(
        'div',
        { class: 'stack' },
        textField('ssid', t('ssidLabel'), { dir: 'auto' }),
        field(t('securityLabel'), securitySelect),
        textField('password', t('passwordLabel'), { class: 'input input--code ltr' }),
        h('label', { class: 'check' }, hiddenBox, h('span', null, t('hiddenLabel'))),
      ),
      email: h(
        'div',
        { class: 'stack' },
        textField('emailTo', t('emailToLabel'), { type: 'email', inputmode: 'email', class: 'input ltr' }),
        textField('subject', t('subjectLabel'), { dir: 'auto', autocapitalize: 'sentences', spellcheck: 'true' }),
        textField('body', t('messageLabel'), { multiline: true, rows: '3', class: 'textarea qr-text', autocapitalize: 'sentences', spellcheck: 'true' }),
      ),
      phone: h('div', { class: 'stack' }, textField('phone', t('phoneLabel'), { type: 'tel', inputmode: 'tel', hint: t('phoneHint') })),
      sms: h(
        'div',
        { class: 'stack' },
        textField('smsNumber', t('phoneLabel'), { type: 'tel', inputmode: 'tel', hint: t('phoneHint') }),
        textField('smsMessage', t('messageLabel'), { multiline: true, rows: '3', class: 'textarea qr-text', autocapitalize: 'sentences', spellcheck: 'true' }),
      ),
      contact: h(
        'div',
        { class: 'stack' },
        h('div', { class: 'row' }, nameFields),
        textField('cPhone', t('phoneLabel'), { type: 'tel', inputmode: 'tel', autocomplete: 'tel' }),
        textField('cEmail', t('emailToLabel'), { type: 'email', inputmode: 'email', autocomplete: 'email', class: 'input ltr' }),
        textField('org', t('orgLabel'), { autocomplete: 'organization', autocapitalize: 'words', dir: 'auto' }),
        textField('cUrl', t('urlLabel'), { type: 'url', inputmode: 'url', autocomplete: 'url', class: 'input ltr' }),
      ),
    };

    function showType() {
      for (const type of TYPES) groups[type].hidden = type !== opts.type;
    }

    const typeControl = segmented(
      t('typeLegend'),
      TYPES.map((type) => ({ value: type, label: t(`type_${type}`) })),
      {
        value: opts.type,
        onchange: (type) => {
          if (disposed) return;
          opts.type = type;
          saveOptions('type');
          showType();
          update();
        },
      },
    );

    const clearBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn',
        onclick: () => {
          const fresh = blankContent();
          for (const key of TYPE_FIELDS[opts.type]) {
            data[key] = fresh[key];
            touched.delete(key);
            if (key === 'hidden') hiddenBox.checked = false;
            else parts[key].control.value = '';
          }
          update();
          // The first box as it is shown: in Japanese, Chinese and Korean the
          // family name comes before the given name.
          const first = groups[opts.type].querySelector('input:not([type="checkbox"]), textarea');
          if (first) first.focus();
        },
      },
      tc('clear'),
    );

    const contentPanel = h(
      'section',
      { class: 'panel stack' },
      h('h2', { class: 'panel__title' }, t('contentTitle')),
      // The wrapper is what tool.css measures to lay the six kinds out in even rows.
      h('div', { class: 'qr-types' }, typeControl),
      TYPES.map((type) => groups[type]),
      h('div', { class: 'btn-row' }, clearBtn),
      h('p', { class: 'note' }, t('privacyNote')),
    );

    // ---- result ----

    const preview = h('img', { class: 'qr-image', alt: '', hidden: true, draggable: 'true' });
    // The picture sits on a sheet of its own background colour. With a margin
    // under 4 squares the sheet tops the blank border up to 4 on screen, so
    // that the code can still be scanned from a dark page; a dashed line then
    // shows where the file ends.
    const sheet = h('div', { class: 'qr-sheet', hidden: true }, preview);
    const message = h('p', { class: 'qr-message note' });
    const frame = h('div', { class: 'qr-frame', dataset: { state: 'empty' } }, sheet, message);
    const kindValue = h('p', { class: 'result__value result__value--small', dataset: { qr: 'kind' } });
    // Kept in the layout while there is no code, so nothing below it jumps.
    const kindBlock = h('div', { class: 'result' }, h('p', { class: 'result__label' }, t('scansAs')), kindValue);
    const denseNote = h('p', { class: 'note', hidden: true }, t('denseNote'));
    const status = h('p', { class: 'visually-hidden', role: 'status' });

    const drawOptions = () => ({ size: opts.size, margin: opts.margin, fg: opts.fg, bg: opts.bg });

    function save(blob, name) {
      const url = URL.createObjectURL(blob);
      const link = h('a', { href: url, download: name, hidden: true });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }

    const pngBlob = async () => new Blob([await toPngCompressed(current.qr, drawOptions())], { type: 'image/png' });

    const pngBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn--primary',
        dataset: { qr: 'png' },
        onclick: async () => {
          if (current) save(await pngBlob(), 'qr-code.png');
        },
      },
      t('downloadPng'),
    );
    const svgBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn',
        dataset: { qr: 'svg' },
        onclick: () => {
          if (current) save(new Blob([toSvg(current.qr, drawOptions())], { type: 'image/svg+xml' }), 'qr-code.svg');
        },
      },
      t('downloadSvg'),
    );

    // Copying a picture needs ClipboardItem; without it the button is left out.
    const canCopyImage =
      typeof ClipboardItem === 'function' && Boolean(navigator.clipboard) && typeof navigator.clipboard.write === 'function' && window.isSecureContext;
    const copyBtn = canCopyImage
      ? h(
          'button',
          {
            type: 'button',
            class: 'btn',
            dataset: { qr: 'copy' },
            onclick: async () => {
              if (!current) return;
              const blob = pngBlob();
              try {
                try {
                  // The promise goes in unresolved: Safari only allows the write
                  // while it can still see the tap that asked for it.
                  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
                } catch {
                  // Chrome before version 98 takes only a finished Blob.
                  await navigator.clipboard.write([new ClipboardItem({ 'image/png': await blob })]);
                }
                ctx.toast(t('imageCopied'));
              } catch {
                ctx.toast(t('copyImageFailed'));
              }
            },
          },
          t('copyImage'),
        )
      : null;
    const actionButtons = [pngBtn, svgBtn, copyBtn].filter(Boolean);

    const resultPanel = h(
      'section',
      { class: 'panel stack qr-result' },
      h('h2', { class: 'panel__title' }, t('resultTitle')),
      frame,
      kindBlock,
      denseNote,
      h('div', { class: 'btn-row' }, actionButtons),
      status,
    );

    // ---- options ----

    const sizeSelect = select(
      SIZES.map((n) => ({ value: n, label: t('sizeOption', { n: fmt.number(n, { useGrouping: false }) }) })),
      {
        value: opts.size,
        dataset: { field: 'size' },
        onchange: (value) => {
          opts.size = Number(value);
          optionChanged('size');
        },
      },
    );
    const marginSelect = select(
      MARGINS.map((n) => ({ value: n, label: n === DEFAULTS.margin ? t('marginStandard', { n: fmt.number(n) }) : fmt.number(n) })),
      {
        value: opts.margin,
        dataset: { field: 'margin' },
        onchange: (value) => {
          opts.margin = Number(value);
          optionChanged('margin');
        },
      },
    );
    const levelSelect = select(
      LEVELS.map((level) => ({ value: level, label: t(`level_${level}`, { percent: fmt.number(PERCENT[level], { style: 'percent' }) }) })),
      {
        value: opts.level,
        dataset: { field: 'level' },
        onchange: (value) => {
          opts.level = value;
          optionChanged('level');
        },
      },
    );

    function colourInput(key) {
      const input = h('input', { type: 'color', class: 'input', value: opts[key], dataset: { field: key } });
      input.addEventListener('input', () => {
        if (disposed) return;
        opts[key] = normalizeHex(input.value, DEFAULTS[key]);
        scheduleUpdate();
      });
      input.addEventListener('change', () => {
        if (disposed) return;
        opts[key] = normalizeHex(input.value, DEFAULTS[key]);
        optionChanged(key);
      });
      return input;
    }
    const fgInput = colourInput('fg');
    const bgInput = colourInput('bg');
    // Not a live region of its own: that would be read out on every opening
    // and language change while saved colours are poor. The summary below
    // says it once when it appears or changes, and both colour boxes point
    // to it.
    const colourWarning = h('p', { class: 'error', id: nextId('qr-colour'), hidden: true, dataset: { qr: 'colour-warning' } });

    function optionChanged(...keys) {
      if (disposed) return;
      saveOptions(...keys);
      update();
    }

    const resetBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn',
        onclick: () => {
          Object.assign(opts, { ...DEFAULTS, type: opts.type });
          sizeSelect.value = String(opts.size);
          marginSelect.value = String(opts.margin);
          levelSelect.value = opts.level;
          fgInput.value = opts.fg;
          bgInput.value = opts.bg;
          optionChanged('size', 'level', 'margin', 'fg', 'bg');
        },
      },
      t('resetOptions'),
    );

    const optionsPanel = h(
      'section',
      { class: 'panel stack' },
      h('h2', { class: 'panel__title' }, t('optionsTitle')),
      h('div', { class: 'row qr-pair' }, field(t('sizeLabel'), sizeSelect, { hint: t('sizeHint') }), field(t('marginLabel'), marginSelect, { hint: t('marginHint') })),
      field(t('levelLabel'), levelSelect, { hint: t('levelHint') }),
      h('div', { class: 'row' }, field(t('fgLabel'), fgInput), field(t('bgLabel'), bgInput)),
      colourWarning,
      h('div', { class: 'btn-row' }, resetBtn),
    );

    // ---- drawing ----

    function setPreview(blob) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = blob ? URL.createObjectURL(blob) : null;
      if (previewUrl) preview.src = previewUrl;
      else preview.removeAttribute('src');
      preview.hidden = !blob;
      sheet.hidden = !blob;
    }

    /** On screen the blank border is never under QUIET squares (see `sheet`). */
    function frameCode(qr) {
      const extra = Math.max(0, QUIET - opts.margin);
      // Padding in percent is a share of the sheet's width: `extra` squares of
      // a picture that is qr.size + 2 × margin squares wide.
      sheet.style.padding = extra ? `${(100 * extra) / (qr.size + 2 * (opts.margin + extra))}%` : '';
      sheet.style.backgroundColor = opts.bg;
      sheet.dataset.topUp = extra ? 'true' : 'false';
    }

    /**
     * Redraw everything from the form. `announce`: true to read the outcome
     * out once typing pauses, false not to (opening, a language change), or
     * 'changed' to read it out only if it differs from what was last read.
     */
    function update({ announce = true } = {}) {
      if (disposed) return;
      clearTimeout(typingTimer);
      const payload = buildPayload(opts.type, data, ctx.lang);

      for (const key of Object.keys(parts)) {
        const noteKey = payload.notes[key];
        const wrong = payload.invalid && payload.field === key && touched.has(key);
        setMessages(key, noteKey ? t(noteKey) : '', wrong ? t(payload.prompt) : '');
      }
      parts.password.wrap.hidden = data.security === 'nopass';
      clearBtn.disabled = !TYPE_FIELDS[opts.type].some((key) => (key === 'hidden' ? data.hidden : data[key] !== ''));

      const problem = colourProblem(opts.fg, opts.bg);
      const warning = problem === 'low' ? t('warnLowContrast') : problem === 'inverted' ? t('warnInverted') : '';
      colourWarning.textContent = warning;
      colourWarning.hidden = !warning;
      for (const input of [fgInput, bgInput]) {
        if (warning) input.setAttribute('aria-describedby', colourWarning.id);
        else input.removeAttribute('aria-describedby');
      }

      const qr = payload.text ? encode(payload.text, opts.level) : null;
      let spoken;
      if (qr && qr.ok) {
        const kind = t(`kind_${payload.kind}`);
        current = { qr, kind: payload.kind };
        setPreview(new Blob([toPng(qr, drawOptions())], { type: 'image/png' }));
        frameCode(qr);
        preview.alt = t('previewAlt', { kind });
        message.hidden = true;
        message.textContent = '';
        frame.dataset.state = 'ready';
        kindValue.textContent = kind;
        denseNote.hidden = qr.version < DENSE_VERSION;
        spoken = t('statusReady', { kind });
      } else {
        current = null;
        setPreview(null);
        if (qr) {
          spoken = qr.fitsLower ? t('tooLongLevel') : t('tooLong', { max: fmt.number(typedLimit(opts.type, data, opts.level, ctx.lang)) });
          frame.dataset.state = 'error';
        } else {
          spoken = t(payload.prompt);
          frame.dataset.state = 'empty';
        }
        message.textContent = spoken;
        message.hidden = false;
        message.className = qr ? 'qr-message error' : 'qr-message note';
        kindValue.textContent = '';
        denseNote.hidden = true;
      }
      kindBlock.style.visibility = current ? '' : 'hidden';
      for (const btn of actionButtons) btn.disabled = !current;

      // One summary for screen readers once the typing has paused. An address
      // still being typed is not called wrong out loud: that waits, as the
      // mark on the field does, until the person moves on.
      clearTimeout(announceTimer);
      // A colour warning is said once, after the summary, when it appears or changes.
      const premature = !qr && payload.invalid && !touched.has(payload.field);
      const said = warning && warning !== lastWarning ? `${spoken} ${warning}` : spoken;
      if (!announce) {
        lastSpoken = spoken;
        lastWarning = warning;
      } else if (!premature && !(announce === 'changed' && spoken === lastSpoken && warning === lastWarning)) {
        announceTimer = setTimeout(() => {
          status.textContent = said;
          lastSpoken = spoken;
          lastWarning = warning;
        }, 900);
      }
    }

    function scheduleUpdate() {
      if (disposed) return;
      clearTimeout(typingTimer);
      typingTimer = setTimeout(() => update(), 120);
    }

    root.append(h('div', { class: 'qr-layout' }, contentPanel, resultPanel, optionsPanel));
    showType();
    update({ announce: false });

    return () => {
      disposed = true;
      clearTimeout(typingTimer);
      clearTimeout(announceTimer);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = null;
      // A language change mounts the tool again at the same address; anything
      // else means the person has left, so forget what they typed.
      let here = '';
      try {
        here = decodeURIComponent(location.hash);
      } catch {
        /* a malformed address is not this tool */
      }
      if (!/^#\/?qr-code(?:[/?]|$)/.test(here)) {
        memory = null;
        memoryTouched = null;
        memoryOptions = null;
      }
    };
  },
};
