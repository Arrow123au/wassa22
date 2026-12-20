// Color converter, contrast checker and palette builder.
//
// One color is kept as sRGB channels (0–255, not rounded) plus an alpha, and
// every notation is derived from it. The maths and the parser are plain
// functions, exported so the tests can check them in Node; the DOM code lives
// in mount().

import { h, segmented, copyButton, nextId, icon, clear } from '../../assets/js/ui.js';

// ------------------------------------------------------ CSS named colors ----
// The 148 names from CSS Color 4 (CSS named-color table).

const NAME_TABLE =
  'aliceblue:f0f8ff,antiquewhite:faebd7,aqua:00ffff,aquamarine:7fffd4,azure:f0ffff,beige:f5f5dc,bisque:ffe4c4,black:000000,' +
  'blanchedalmond:ffebcd,blue:0000ff,blueviolet:8a2be2,brown:a52a2a,burlywood:deb887,cadetblue:5f9ea0,chartreuse:7fff00,' +
  'chocolate:d2691e,coral:ff7f50,cornflowerblue:6495ed,cornsilk:fff8dc,crimson:dc143c,cyan:00ffff,darkblue:00008b,' +
  'darkcyan:008b8b,darkgoldenrod:b8860b,darkgray:a9a9a9,darkgreen:006400,darkgrey:a9a9a9,darkkhaki:bdb76b,darkmagenta:8b008b,' +
  'darkolivegreen:556b2f,darkorange:ff8c00,darkorchid:9932cc,darkred:8b0000,darksalmon:e9967a,darkseagreen:8fbc8f,' +
  'darkslateblue:483d8b,darkslategray:2f4f4f,darkslategrey:2f4f4f,darkturquoise:00ced1,darkviolet:9400d3,deeppink:ff1493,' +
  'deepskyblue:00bfff,dimgray:696969,dimgrey:696969,dodgerblue:1e90ff,firebrick:b22222,floralwhite:fffaf0,forestgreen:228b22,' +
  'fuchsia:ff00ff,gainsboro:dcdcdc,ghostwhite:f8f8ff,gold:ffd700,goldenrod:daa520,gray:808080,green:008000,greenyellow:adff2f,' +
  'grey:808080,honeydew:f0fff0,hotpink:ff69b4,indianred:cd5c5c,indigo:4b0082,ivory:fffff0,khaki:f0e68c,lavender:e6e6fa,' +
  'lavenderblush:fff0f5,lawngreen:7cfc00,lemonchiffon:fffacd,lightblue:add8e6,lightcoral:f08080,lightcyan:e0ffff,' +
  'lightgoldenrodyellow:fafad2,lightgray:d3d3d3,lightgreen:90ee90,lightgrey:d3d3d3,lightpink:ffb6c1,lightsalmon:ffa07a,' +
  'lightseagreen:20b2aa,lightskyblue:87cefa,lightslategray:778899,lightslategrey:778899,lightsteelblue:b0c4de,' +
  'lightyellow:ffffe0,lime:00ff00,limegreen:32cd32,linen:faf0e6,magenta:ff00ff,maroon:800000,mediumaquamarine:66cdaa,' +
  'mediumblue:0000cd,mediumorchid:ba55d3,mediumpurple:9370db,mediumseagreen:3cb371,mediumslateblue:7b68ee,' +
  'mediumspringgreen:00fa9a,mediumturquoise:48d1cc,mediumvioletred:c71585,midnightblue:191970,mintcream:f5fffa,' +
  'mistyrose:ffe4e1,moccasin:ffe4b5,navajowhite:ffdead,navy:000080,oldlace:fdf5e6,olive:808000,olivedrab:6b8e23,orange:ffa500,' +
  'orangered:ff4500,orchid:da70d6,palegoldenrod:eee8aa,palegreen:98fb98,paleturquoise:afeeee,palevioletred:db7093,' +
  'papayawhip:ffefd5,peachpuff:ffdab9,peru:cd853f,pink:ffc0cb,plum:dda0dd,powderblue:b0e0e6,purple:800080,' +
  'rebeccapurple:663399,red:ff0000,rosybrown:bc8f8f,royalblue:4169e1,saddlebrown:8b4513,salmon:fa8072,sandybrown:f4a460,' +
  'seagreen:2e8b57,seashell:fff5ee,sienna:a0522d,silver:c0c0c0,skyblue:87ceeb,slateblue:6a5acd,slategray:708090,' +
  'slategrey:708090,snow:fffafa,springgreen:00ff7f,steelblue:4682b4,tan:d2b48c,teal:008080,thistle:d8bfd8,tomato:ff6347,' +
  'turquoise:40e0d0,violet:ee82ee,wheat:f5deb3,white:ffffff,whitesmoke:f5f5f5,yellow:ffff00,yellowgreen:9acd32';

/** name -> '#rrggbb' for every CSS named color. */
export const NAMED_COLORS = new Map(NAME_TABLE.split(',').map((pair) => [pair.split(':')[0], `#${pair.split(':')[1]}`]));

// ---------------------------------------------------------------- basics ----

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const wrapHue = (deg) => ((deg % 360) + 360) % 360;

/**
 * A channel as the whole number 0–255 it is stored as. Exact halves round up,
 * as CSS does; the tiny nudge keeps 127.49999999999 (a half that floating
 * point lost) from rounding the wrong way.
 */
export const to8 = (x) => clamp(Math.round(x + 1e-9), 0, 255);

const hexPair = (v) => v.toString(16).padStart(2, '0');

/** '#rrggbb', or '#rrggbbaa' when the color is not fully opaque. */
export function toHex(rgb, alpha = 1) {
  const a = to8(alpha * 255);
  return `#${rgb.map((v) => hexPair(to8(v))).join('')}${a < 255 ? hexPair(a) : ''}`;
}

function fromHexDigits(digits) {
  const full = digits.length <= 4 ? [...digits].map((d) => d + d).join('') : digits;
  const at = (i) => parseInt(full.slice(i, i + 2), 16);
  return { rgb: [at(0), at(2), at(4)], alpha: full.length === 8 ? at(6) / 255 : 1 };
}

// ----------------------------------------------------- HSL, HSV, HWB, CMYK ----
// RGB is 0–255 everywhere; hue is in degrees; every other part is 0–100.

function hueOf(r, g, b, max, d) {
  if (d === 0) return 0;
  let hue;
  if (max === r) hue = ((g - b) / d) % 6;
  else if (max === g) hue = (b - r) / d + 2;
  else hue = (r - g) / d + 4;
  return wrapHue(hue * 60);
}

export function rgbToHsl([r, g, b]) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 510;
  const s = d === 0 ? 0 : d / 255 / (1 - Math.abs(2 * l - 1));
  return [hueOf(r, g, b, max, d), clamp(s, 0, 1) * 100, l * 100];
}

export function hslToRgb([hue, sat, light]) {
  const s = clamp(sat, 0, 100) / 100;
  const l = clamp(light, 0, 100) / 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + wrapHue(hue) / 30) % 12;
    return (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255;
  };
  return [f(0), f(8), f(4)];
}

export function rgbToHsv([r, g, b]) {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  return [hueOf(r, g, b, max, d), max === 0 ? 0 : (d / max) * 100, (max / 255) * 100];
}

export function hsvToRgb([hue, sat, value]) {
  const s = clamp(sat, 0, 100) / 100;
  const v = clamp(value, 0, 100) / 100;
  const f = (n) => {
    const k = (n + wrapHue(hue) / 60) % 6;
    return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255;
  };
  return [f(5), f(3), f(1)];
}

export function hwbToRgb([hue, white, black]) {
  const w = clamp(white, 0, 100) / 100;
  const b = clamp(black, 0, 100) / 100;
  if (w + b >= 1) {
    const grey = (w / (w + b)) * 255;
    return [grey, grey, grey];
  }
  return hslToRgb([hue, 100, 50]).map((v) => v * (1 - w - b) + w * 255);
}

/** The plain device formula: no ink profile, so only a rough guide for print. */
export function rgbToCmyk([r, g, b]) {
  const max = Math.max(r, g, b);
  if (max <= 0) return [0, 0, 0, 100];
  return [(1 - r / max) * 100, (1 - g / max) * 100, (1 - b / max) * 100, (1 - max / 255) * 100];
}

export function cmykToRgb([c, m, y, k]) {
  const white = 255 * (1 - clamp(k, 0, 100) / 100);
  return [c, m, y].map((ink) => white * (1 - clamp(ink, 0, 100) / 100));
}

// ---------------------------------------------------------- OKLab, OKLCH ----
// Björn Ottosson's OKLab with the reference matrices from CSS Color 4:
// sRGB -> linear light -> XYZ (D65) -> cone responses -> cube root -> Lab.
// The way back uses the exact inverses, so a color survives the round trip.

const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linearToSrgb = (c) => {
  const abs = Math.abs(c);
  return Math.sign(c) * (abs <= 0.0031308 ? abs * 12.92 : 1.055 * abs ** (1 / 2.4) - 0.055);
};

const LINEAR_TO_XYZ = [
  [506752 / 1228815, 87881 / 245763, 12673 / 70218],
  [87098 / 409605, 175762 / 245763, 12673 / 175545],
  [7918 / 409605, 87881 / 737289, 1001167 / 1053270],
];
const XYZ_TO_LMS = [
  [0.819022437996703, 0.3619062600528904, -0.1288737815209879],
  [0.0329836539323885, 0.9292868615863434, 0.0361446663506424],
  [0.0481771893596242, 0.2642395317527308, 0.6335478284694309],
];
const LMS_TO_LAB = [
  [0.210454268309314, 0.7936177747023054, -0.0040720430116193],
  [1.9779985324311684, -2.42859224204858, 0.450593709617411],
  [0.0259040424655478, 0.7827717124575296, -0.8086757549230774],
];

const apply = (m, v) => m.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
const multiply = (a, b) => a.map((row) => [0, 1, 2].map((j) => row[0] * b[0][j] + row[1] * b[1][j] + row[2] * b[2][j]));
function invert(m) {
  const [[a, b, c], [d, e, f], [g, hh, i]] = m;
  const A = e * i - f * hh;
  const B = f * g - d * i;
  const C = d * hh - e * g;
  const det = a * A + b * B + c * C;
  return [
    [A / det, (c * hh - b * i) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, (c * d - a * f) / det],
    [C / det, (b * g - a * hh) / det, (a * e - b * d) / det],
  ];
}

const LINEAR_TO_LMS = multiply(XYZ_TO_LMS, LINEAR_TO_XYZ);
const LMS_TO_LINEAR = invert(LINEAR_TO_LMS);
const LAB_TO_LMS = invert(LMS_TO_LAB);

export function rgbToOklab(rgb) {
  const lms = apply(
    LINEAR_TO_LMS,
    rgb.map((v) => srgbToLinear(v / 255)),
  );
  return apply(LMS_TO_LAB, lms.map(Math.cbrt));
}

/** OKLab to sRGB without limiting the result: channels may fall outside 0–255. */
function oklabToRgbUnclamped(lab) {
  const lms = apply(LAB_TO_LMS, lab).map((v) => v ** 3);
  return apply(LMS_TO_LINEAR, lms).map((v) => linearToSrgb(v) * 255);
}

/** [lightness 0–1, chroma, hue in degrees]. */
export function rgbToOklch(rgb) {
  const [L, a, b] = rgbToOklab(rgb);
  return [L, Math.hypot(a, b), wrapHue((Math.atan2(b, a) * 180) / Math.PI)];
}

const lchToLab = ([L, C, hue]) => [L, C * Math.cos((hue * Math.PI) / 180), C * Math.sin((hue * Math.PI) / 180)];

// Half an 8-bit step: anything closer to the gamut than this rounds into it.
const GAMUT_SLACK = 0.5;
const fits = (rgb) => rgb.every((v) => v >= -GAMUT_SLACK && v <= 255 + GAMUT_SLACK);

/** Whether an OKLCH color can be shown in sRGB as it is. */
export function oklchInGamut([L, C, hue]) {
  return fits(oklabToRgbUnclamped(lchToLab([clamp(L, 0, 1), Math.max(0, C), hue])));
}

/**
 * OKLCH to sRGB. A color outside the sRGB gamut keeps its lightness and hue
 * and loses chroma until it fits (the CSS Color 4 approach), rather than
 * having each channel cut off, which would shift the hue.
 */
export function oklchToRgb([lightness, chroma, hue]) {
  const L = clamp(lightness, 0, 1);
  const C = Math.max(0, chroma);
  if (L >= 1) return [255, 255, 255];
  if (L <= 0) return [0, 0, 0];
  const at = (c) => oklabToRgbUnclamped(lchToLab([L, c, hue]));
  let rgb = at(C);
  if (!fits(rgb)) {
    let lo = 0;
    // No sRGB color has a chroma near 0.5, so the search can start there: from
    // an absurd chroma (1e308) forty halvings would never get down to the gamut.
    let hi = Math.min(C, 0.5);
    for (let i = 0; i < 40; i += 1) {
      const mid = (lo + hi) / 2;
      if (fits(at(mid))) lo = mid;
      else hi = mid;
    }
    rgb = at(lo);
  }
  return rgb.map((v) => clamp(v, 0, 255));
}

// ---------------------------------------------------------------- parser ----
// A real parser for what people type and paste: hex with or without #, the
// CSS names, and CSS function syntax in both the comma and the space forms.
// A parsed color is { rgb: [r, g, b], alpha } — plus `hue`/`sat` when the
// text gave them (so grey keeps the hue that was typed) and `mapped: true`
// when an OKLCH/OKLab color had to be pulled into the sRGB gamut.

const HEX_RE = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/;
const NUMBER_RE = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|deg|°|grad|rad|turn)?$/;
const HUE_UNITS = new Map([
  ['', 1],
  ['deg', 1],
  ['°', 1],
  ['grad', 0.9],
  ['rad', 180 / Math.PI],
  ['turn', 360],
]);

// Arabic-Indic, Persian and Devanagari digits: each run of ten starts at its zero.
const LOCAL_DIGITS = /[\u0660-\u0669\u06f0-\u06f9\u0966-\u096f]/g;
const DIGIT_ZEROS = [0x0660, 0x06f0, 0x0966];
const asciiDigit = (ch) => {
  const code = ch.charCodeAt(0);
  return String(code - DIGIT_ZEROS.find((zero) => code >= zero && code <= zero + 9));
};

// Invisible marks that come along when a code is copied out of a sentence,
// above all on a right-to-left page: direction marks and isolates, zero-width
// spaces and joiners, the byte-order mark, a soft hyphen.
const INVISIBLE = /[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
// Far longer than any color anyone types; read as "not a color" at once,
// rather than spending time tidying a pasted page.
const TOO_LONG = 1000;

/** Lower-case, half-width, ASCII digits, no wrapping quotes, `color:` or `;`. */
function tidy(input) {
  const text = String(input == null ? '' : input)
    .replace(INVISIBLE, '')
    .trim();
  if (text.length > TOO_LONG) return '';
  return text
    .normalize('NFKC') // full-width ＃１ｄ３ｆｄ０ from a Japanese keyboard
    .replace(LOCAL_DIGITS, asciiDigit)
    .replace(/\u066b/g, '.') // Arabic decimal separator: ٠٫٥
    .replace(/[\u060c\u3001]/g, ',')
    .replace(/\u066a/g, '%')
    .replace(/[\u2212\u2013]/g, '-')
    .toLowerCase()
    .trim()
    .replace(/^[a-z-]+\s*:\s*/, '')
    .replace(/[\s;]+$/, '')
    .replace(/^["'`]+|["'`]+$/g, '')
    .trim();
}

function readToken(text) {
  if (text === 'none') return { value: 0, unit: '' };
  const m = NUMBER_RE.exec(text);
  if (!m) return null;
  const value = Number(m[1]);
  return Number.isFinite(value) ? { value, unit: m[2] || '' } : null;
}

// A plain number, or a percentage of `whole`.
const asNumber = (tok, whole) => (tok.unit === '%' ? (tok.value / 100) * whole : tok.unit === '' ? tok.value : null);
// A percentage; a bare number is read as one too (CSS allows hsl(120 50 50)).
const asPercent = (tok) => (tok.unit === '%' || tok.unit === '' ? tok.value : null);
const asHue = (tok) => (HUE_UNITS.has(tok.unit) ? wrapHue(tok.value * HUE_UNITS.get(tok.unit)) : null);
const complete = (values) => values.every((v) => v != null);

function fromLab(L, lch) {
  const light = clamp(L, 0, 1);
  const color = { rgb: oklchToRgb([light, lch[1], lch[2]]) };
  if (light > 0 && light < 1 && !oklchInGamut([light, lch[1], lch[2]])) color.mapped = true;
  return color;
}

const FUNCTIONS = new Map();
FUNCTIONS.set('rgb', (c) => {
  const rgb = c.map((tok) => asNumber(tok, 255));
  return complete(rgb) ? { rgb: rgb.map((v) => clamp(v, 0, 255)) } : null;
});
FUNCTIONS.set('hsl', (c) => {
  const parts = [asHue(c[0]), asPercent(c[1]), asPercent(c[2])];
  if (!complete(parts)) return null;
  const sat = clamp(parts[1], 0, 100);
  return { rgb: hslToRgb(parts), hue: parts[0], sat };
});
FUNCTIONS.set('hsv', (c) => {
  const parts = [asHue(c[0]), asPercent(c[1]), asPercent(c[2])];
  return complete(parts) ? { rgb: hsvToRgb(parts), hue: parts[0] } : null;
});
FUNCTIONS.set('hwb', (c) => {
  const parts = [asHue(c[0]), asPercent(c[1]), asPercent(c[2])];
  return complete(parts) ? { rgb: hwbToRgb(parts), hue: parts[0] } : null;
});
// cmyk(86% 70% 0% 18%) is how print values are written: bare numbers are percentages.
FUNCTIONS.set('cmyk', (c) => {
  const parts = c.map(asPercent);
  return complete(parts) ? { rgb: cmykToRgb(parts) } : null;
});
// CSS device-cmyk(): bare numbers run from 0 to 1.
FUNCTIONS.set('device-cmyk', (c) => {
  const parts = c.map((tok) => asNumber(tok, 1));
  return complete(parts) ? { rgb: cmykToRgb(parts.map((v) => v * 100)) } : null;
});
FUNCTIONS.set('oklch', (c) => {
  const parts = [asNumber(c[0], 1), asNumber(c[1], 0.4), asHue(c[2])];
  return complete(parts) ? fromLab(parts[0], [parts[0], Math.max(0, parts[1]), parts[2]]) : null;
});
FUNCTIONS.set('oklab', (c) => {
  const parts = [asNumber(c[0], 1), asNumber(c[1], 0.4), asNumber(c[2], 0.4)];
  if (!complete(parts)) return null;
  const hue = wrapHue((Math.atan2(parts[2], parts[1]) * 180) / Math.PI);
  return fromLab(parts[0], [parts[0], Math.hypot(parts[1], parts[2]), hue]);
});
FUNCTIONS.set('rgba', FUNCTIONS.get('rgb'));
FUNCTIONS.set('hsla', FUNCTIONS.get('hsl'));
FUNCTIONS.set('hsb', FUNCTIONS.get('hsv'));

/**
 * The values inside the brackets, apart by spaces or by commas. Half the world
 * writes one and a half as "1,5", so a comma between two digits is read as a
 * decimal comma when the values are otherwise apart by spaces alone
 * ("0,45 0,22 266", "229 76,5% 46%"). Where the commas could mean either
 * ("229, 76,5%, 46%" is also four values), nothing is read, rather than a
 * different color being shown without a word.
 */
function splitValues(text, count) {
  const fits = (parts) => parts.length === count || parts.length === count + 1;
  const split = (s) => s.trim().split(/\s*,\s*|\s+/);
  const plain = split(text);
  if (/\d,\d/.test(text)) {
    const decimal = text.replace(/(\d),(?=\d)/g, '$1.');
    const parts = split(decimal);
    if (fits(parts)) {
      if (!decimal.includes(',')) return parts;
      return fits(plain) ? null : parts;
    }
  }
  return plain;
}

function parseFunction(name, body) {
  const halves = body.split('/');
  if (halves.length > 2) return null;
  const count = name.endsWith('cmyk') ? 4 : 3;
  const parts = splitValues(halves[0], count);
  if (!parts) return null;
  // "/ 0,5": the alpha on its own can only be one number.
  let alphaText = halves.length === 2 ? halves[1].trim().replace(/^([+-]?\d*),(?=\d+%?$)/, '$1.') : null;
  // rgba(1, 2, 3, 0.5): the old way of writing alpha.
  if (alphaText === null && parts.length === count + 1) alphaText = parts.pop();
  if (parts.length !== count) return null;
  const tokens = parts.map(readToken);
  if (!complete(tokens)) return null;
  let alpha = 1;
  if (alphaText !== null) {
    const tok = readToken(alphaText);
    const value = tok && asNumber(tok, 1);
    if (value == null) return null;
    alpha = clamp(value, 0, 1);
  }
  const color = FUNCTIONS.get(name)(tokens);
  if (!color) return null;
  color.alpha = alpha;
  return color;
}

/**
 * Read a color from text. Returns null when the text is not a color.
 * `bareHex: false` insists on the # (used where bare digits mean something
 * else, such as the hue someone is half-way through typing).
 */
export function parseColor(input, { bareHex = true } = {}) {
  const text = tidy(input);
  if (!text) return null;
  if (text === 'transparent') return { rgb: [0, 0, 0], alpha: 0 };
  if (NAMED_COLORS.has(text)) return fromHexDigits(NAMED_COLORS.get(text).slice(1));
  const hex = HEX_RE.exec(text);
  if (hex) return bareHex || text[0] === '#' ? fromHexDigits(hex[1]) : null;
  // A missing ")" at the very end is fine, as it is in CSS.
  const fn = /^([a-z-]+)\s*\(([^()]*)\)?$/.exec(text);
  return fn && FUNCTIONS.has(fn[1]) ? parseFunction(fn[1], fn[2]) : null;
}

export const FORMATS = ['hex', 'rgb', 'hsl', 'hsv', 'cmyk', 'oklch'];

/**
 * Read what was typed into the box for one notation: the bare parts of that
 * notation ("29, 63, 208" in the RGB box), or any color at all.
 */
export function parseAs(format, input) {
  const text = tidy(input);
  const bare = /^[\d.+-]/.test(text) && !text.includes('(');
  if (format !== 'hex') {
    if (bare) return parseFunction(format, text);
    return parseColor(text, { bareHex: false });
  }
  const color = parseColor(text);
  // "29, 63, 208" with nothing around it can only be RGB.
  if (!color && bare && /[\s,]/.test(text)) return parseFunction('rgb', text);
  return color;
}

// ------------------------------------------------------------ formatting ----

/** Up to `digits` decimals, no trailing zeros, always a full stop. */
function round(x, digits) {
  const p = 10 ** digits;
  const v = Math.round(x * p) / p;
  return String(v === 0 ? 0 : v);
}

const hueText = (hue, digits) => {
  const text = round(hue, digits);
  return text === '360' ? '0' : text;
};

/**
 * Alpha the way CSS itself writes it out: the fewest decimals (three at most)
 * that still give the same 8-bit value, so #1d3fd080 reads "/ 0.5" and not
 * "/ 0.502", and the text always agrees with the hex code beside it.
 */
function alphaSuffix(alpha) {
  const want = to8(alpha * 255);
  if (want >= 255) return '';
  for (let digits = 1; digits <= 3; digits += 1) {
    for (const source of [alpha, want / 255]) {
      const text = round(source, digits);
      if (to8(Number(text) * 255) === want) return ` / ${text}`;
    }
  }
  return ` / ${round(want / 255, 3)}`;
}

/**
 * HSL of a color object. A grey has no hue and black or white no saturation,
 * so those come from what the person last set, if anything: dragging
 * lightness to 0 and back must not lose the color.
 */
export function hslOf(color) {
  const hsl = rgbToHsl(color.rgb);
  if (hsl[1] < 1e-7 && color.hue != null) hsl[0] = color.hue;
  if ((hsl[2] < 1e-7 || hsl[2] > 100 - 1e-7) && color.sat != null) hsl[1] = color.sat;
  return hsl;
}

function hsvOf(color) {
  const hsv = rgbToHsv(color.rgb);
  if (hsv[1] < 1e-7 && color.hue != null) hsv[0] = color.hue;
  return hsv;
}

// How far from the 8-bit value a channel may land when text is read back.
// Half a step would do for this parser, but an exact half is a coin toss in a
// browser working in 32-bit floats, so copied CSS keeps clear of the edge.
const SAFE = 0.4;

/**
 * The shortest text that still names exactly this color: whole numbers when
 * they are enough, more decimals only when the hex code would otherwise come
 * back different. What was typed or set on a slider is tried first, so
 * hsl(217 76% 46%) stays as it is; failing that, the numbers come from the
 * 8-bit color the hex code names.
 */
function shortest(color, build) {
  const target = color.rgb.map(to8);
  const want = toHex(target);
  const stored = { ...color, rgb: target };
  const entered = color.rgb.every(Number.isInteger) ? null : color;
  // Rounded OKLCH numbers can fall just outside sRGB. This parser would pull
  // them back in, a browser would cut the channels off instead, so text that
  // needs mapping is never handed out.
  const reads = (text, same) => {
    const back = parseColor(text);
    return Boolean(back) && !back.mapped && same(back.rgb);
  };
  for (let level = 0; level < 4; level += 1) {
    if (entered) {
      const text = build(entered, level);
      if (reads(text, (rgb) => toHex(rgb) === want)) return text;
    }
    const text = build(stored, level);
    if (reads(text, (rgb) => rgb.every((v, i) => Math.abs(v - target[i]) <= SAFE))) return text;
  }
  return build(stored, 4);
}

/** A color object as text in one notation, ready to paste into CSS. */
export function formatColor(format, color) {
  const { rgb } = color;
  const alpha = color.alpha == null ? 1 : color.alpha;
  const a = alphaSuffix(alpha);
  switch (format) {
    case 'hex':
      return toHex(rgb, alpha);
    case 'rgb':
      return `rgb(${rgb.map(to8).join(' ')}${a})`;
    case 'hsl':
      return shortest(color, (source, d) => {
        const [hue, s, l] = hslOf(source);
        return `hsl(${hueText(hue, d)} ${round(s, d)}% ${round(l, d)}%${a})`;
      });
    case 'hsv':
      return shortest(color, (source, d) => {
        const [hue, s, v] = hsvOf(source);
        return `hsv(${hueText(hue, d)} ${round(s, d)}% ${round(v, d)}%${a})`;
      });
    case 'cmyk':
      return `cmyk(${rgbToCmyk(rgb)
        .map((v) => `${round(v, 0)}%`)
        .join(' ')})`;
    case 'oklch':
      return shortest(color, (source, d) => {
        const [L, C, hue] = rgbToOklch(source.rgb);
        const chroma = round(C, d + 2);
        return `oklch(${round(L, d + 2)} ${chroma} ${chroma === '0' ? '0' : hueText(hue, d)}${a})`;
      });
    default:
      return '';
  }
}

// -------------------------------------------------------------- contrast ----

/** WCAG 2.x relative luminance of an sRGB color, 0 (black) to 1 (white). */
export function relativeLuminance(rgb) {
  const [r, g, b] = rgb.map((v) => srgbToLinear(to8(v) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio of two opaque colors, 1 to 21. */
export function contrastRatio(a, b) {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const WHITE = [255, 255, 255];

/** A see-through color as it looks on top of an opaque one. */
export function flatten(color, backdrop = WHITE) {
  const alpha = color.alpha == null ? 1 : color.alpha;
  return color.rgb.map((v, i) => backdrop[i] + (v - backdrop[i]) * alpha);
}

/** Contrast of text on a background; see-through colors are flattened first (the page behind is white). */
export function contrastOf(text, background) {
  const bg = flatten(background);
  return contrastRatio(flatten(text, bg), bg);
}

export const WCAG_LEVELS = [
  ['aaNormal', 4.5],
  ['aaLarge', 3],
  ['aaaNormal', 7],
  ['aaaLarge', 4.5],
];

/**
 * The ratio to two decimals for display. It never rounds up across a pass
 * mark: 4.497 is shown as 4.49, not as a 4.5 that fails.
 */
export function roundRatio(ratio) {
  const rounded = Math.round(ratio * 100) / 100;
  for (const [, limit] of WCAG_LEVELS) {
    if (ratio < limit && rounded >= limit) return Math.floor(ratio * 100) / 100;
  }
  return rounded;
}

/**
 * The text color closest to the given one that reaches `target` on the
 * background, changing only its HSL lightness. Returns the same color when it
 * already passes, and null when no lightness can (very see-through text).
 */
export function suggestTextColor(text, background, target = 4.5) {
  const bg = flatten(background);
  const alpha = text.alpha == null ? 1 : text.alpha;
  const ratio = (rgb) => contrastRatio(flatten({ rgb, alpha }, bg), bg);
  if (ratio(text.rgb) >= target) return text;
  const [hue, sat, light] = hslOf(text);
  // Start in the direction the text already leans, away from the background.
  const order = relativeLuminance(text.rgb) > relativeLuminance(bg) ? [1, -1] : [-1, 1];
  for (let step = 1; step <= 1000; step += 1) {
    for (const direction of order) {
      const raw = light + direction * step * 0.1;
      if (raw <= -0.1 || raw >= 100.1) continue;
      const rgb = hslToRgb([hue, sat, clamp(raw, 0, 100)]).map(to8);
      if (ratio(rgb) >= target) return { rgb, alpha, hue, sat };
    }
  }
  return null;
}

/** Black or white, whichever reads better on the color. */
export function readableOn(rgb) {
  return contrastRatio(rgb, [0, 0, 0]) >= contrastRatio(rgb, WHITE) ? '#000000' : '#ffffff';
}

// --------------------------------------------------------------- palette ----

/**
 * Lighter and darker versions of a color, light to dark: evenly spaced OKLCH
 * lightness with the same hue, and as much of the chroma as each step can
 * hold. The step nearest the color is the color itself (`base: true`).
 */
export function tintsAndShades(rgb, steps = 9) {
  const base = rgb.map(to8);
  const [L, C, hue] = rgbToOklch(base);
  const lightest = 0.96;
  const darkest = 0.2;
  const targets = Array.from({ length: steps }, (_, i) => lightest - ((lightest - darkest) * i) / (steps - 1));
  let nearest = 0;
  targets.forEach((target, i) => {
    if (Math.abs(target - L) < Math.abs(targets[nearest] - L)) nearest = i;
  });
  return targets.map((target, i) => {
    const step = i === nearest ? base : oklchToRgb([target, C, hue]).map(to8);
    return { rgb: step, hex: toHex(step), base: i === nearest };
  });
}

/** Classic color-wheel partners: the same saturation and lightness, the hue turned. */
export function harmonies(rgb) {
  const base = rgb.map(to8);
  const [hue, s, l] = rgbToHsl(base);
  const turn = (deg) => (deg === 0 ? toHex(base) : toHex(hslToRgb([hue + deg, s, l])));
  return {
    complementary: [turn(0), turn(180)],
    analogous: [turn(-30), turn(0), turn(30)],
    triadic: [turn(0), turn(120), turn(240)],
  };
}

// Where two names share a color, the one people know better is offered.
const SECOND_NAMES = new Set(['aqua', 'fuchsia']);
let namedLab = null;

/** The CSS name closest to a color (by distance in OKLab). `exact` when it is that color. */
export function nearestNamed(rgb) {
  if (!namedLab) {
    namedLab = [...NAMED_COLORS]
      .filter(([name]) => !name.includes('grey') && !SECOND_NAMES.has(name))
      .map(([name, hex]) => ({ name, hex, lab: rgbToOklab(fromHexDigits(hex.slice(1)).rgb) }));
  }
  const lab = rgbToOklab(rgb.map(to8));
  let best = null;
  let bestDistance = Infinity;
  for (const entry of namedLab) {
    const distance = Math.hypot(lab[0] - entry.lab[0], lab[1] - entry.lab[1], lab[2] - entry.lab[2]);
    if (distance < bestDistance) {
      best = entry;
      bestDistance = distance;
    }
  }
  return { name: best.name, hex: best.hex, exact: best.hex === toHex(rgb) };
}

// -------------------------------------------------------------------- UI ----

const VIEWS = ['convert', 'contrast', 'palette'];
const VIEW_LABELS = { convert: 'viewConvert', contrast: 'viewContrast', palette: 'viewPalette' };
const DEFAULT_MAIN = '#1d3fd0';
const DEFAULT_SECOND = '#ffffff';

// What a wrong entry is answered with: the message key and values that work.
const EXAMPLES = {
  hex: ['errAny', { hex: '#1d3fd0', name: 'teal', css: 'rgb(29 63 208)' }],
  rgb: ['errRgb', { example: '29, 63, 208' }],
  hsl: ['errHsl', { example: '229, 76%, 46%' }],
  hsv: ['errHsv', { example: '229, 86%, 82%' }],
  cmyk: ['errCmyk', { example: '86%, 70%, 0%, 18%' }],
  oklch: ['errOklch', { example: '0.45 0.22 266' }],
};

const STATE_FIELDS = ['main', 'second', 'view'];

// What this tab last showed, kept in memory for the next mount: a language
// switch builds the tool again, and the colors must come back exactly as they
// were (a grey keeps the hue it was given, 41.7% stays 41.7%), with anything
// half typed still in its box. Storage only holds HEX codes.
let memory = null;

const ICON_CHECK = 'm5 12.500 4.500 4.500L19 7.500';
const ICON_CROSS = ['M6.500 6.500l11 11', 'M17.500 6.500l-11 11'];
const ICON_SWAP = ['M7.500 4v16', 'm3.500 16 4 4 4-4', 'M16.500 20V4', 'm12.500 8 4-4 4 4'];

// Keeps a figure such as "4.5:1" in one piece and reading left to right inside
// a sentence in any language: no line break in the middle, no reordering in Arabic.
const isolate = (text) => `\u2066${text.replace(/ /g, '\u00a0')}\u2069`;

// For el.style: the comma form every browser has always understood.
function cssColor(color) {
  const [r, g, b] = color.rgb.map(to8);
  const alpha = color.alpha == null ? 1 : color.alpha;
  return `rgba(${r}, ${g}, ${b}, ${round(alpha, 3)})`;
}

export default {
  mount(root, ctx) {
    const { t, fmt } = ctx;

    const CSS = new URL('./tool.css', import.meta.url).href;
    if (!document.querySelector(`link[href="${CSS}"]`)) document.head.append(h('link', { rel: 'stylesheet', href: CSS }));

    // ---- state ----

    // The saved state as an object of strings; anything damaged is left out.
    const readSaved = () => {
      const value = ctx.store.get('state', null);
      const out = {};
      if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
      for (const key of STATE_FIELDS) {
        const field = value[key];
        if (typeof field !== 'string') continue;
        if (key === 'view' ? VIEWS.includes(field) : parseColor(field)) out[key] = field;
      }
      return out;
    };
    const saved = readSaved();
    // Nothing has been saved over it since this tab last looked: what was on
    // screen, at full precision. Storage that is full or blocked changes
    // nothing either, so the colors on screen are not lost to it.
    const kept = memory && typeof memory === 'object' ? memory : null;
    const unchanged = (key) => Boolean(kept) && kept.seen[key] === saved[key];
    const restore = (key, fallback) => (unchanged(key) ? kept[key] : parseColor(saved[key] || fallback));
    const state = {
      main: restore('main', DEFAULT_MAIN),
      second: restore('second', DEFAULT_SECOND),
      view: unchanged('view') ? kept.view : saved.view || 'convert',
    };
    // What this tab last read from storage (or wrote and read back).
    let seen = saved;

    const current = (key) => (key === 'view' ? state.view : toHex(state[key].rgb, state[key].alpha));
    /**
     * Writes only what changed here. Another tab may have saved a newer color
     * since this one was opened; that is kept, never written over with the
     * older picture this tab still has of it.
     */
    function save(changed) {
      const now = readSaved();
      const next = {};
      for (const key of STATE_FIELDS) next[key] = changed.includes(key) || !now[key] ? current(key) : now[key];
      ctx.store.set('state', next);
      seen = readSaved();
    }

    const controls = []; // everything that shows a color and can change it: { el, sync() }
    const drafts = []; // the text boxes, to keep what is half typed in them for the next mount
    const timers = new Set();
    let undoColor = null;

    function setColor(which, color, source, { keepMessage = false, also = [] } = {}) {
      state[which] = color;
      save([which, ...also]);
      if (!keepMessage) clearSuggestion();
      for (const control of controls) if (control.el !== source) control.sync();
      paint();
      announce();
    }

    const percent = (value) => fmt.number(value / 100, { style: 'percent', maximumFractionDigits: 0 });
    // Browsers before 2021 cannot format units; ctx.fmt would then write the
    // English "229 degree" in every language. The degree sign is the same everywhere.
    let degreeFormat = null;
    try {
      degreeFormat = new Intl.NumberFormat(ctx.locale, { style: 'unit', unit: 'degree', unitDisplay: 'narrow', maximumFractionDigits: 0 });
    } catch {
      degreeFormat = null;
    }
    const degrees = (value) => (degreeFormat ? degreeFormat.format(value) : `${fmt.number(value, { maximumFractionDigits: 0 })}°`);
    const ratioText = (value) => t('ratioValue', { ratio: fmt.number(value, { maximumFractionDigits: 2 }) });

    // ---- screen readers ----

    // One short line, said once things settle. Every change cancels the line
    // still waiting, so nothing is read out after it has stopped being true,
    // and leaving the tool cancels it too.
    const live = h('p', { class: 'visually-hidden', role: 'status' });
    let liveTimer = 0;
    function say(text, delay) {
      clearTimeout(liveTimer);
      timers.delete(liveTimer);
      liveTimer = setTimeout(() => {
        live.textContent = typeof text === 'function' ? text() : text;
      }, delay);
      timers.add(liveTimer);
    }

    /**
     * A translated sentence with codes in it: each {placeholder} becomes a
     * left-to-right, monospace code, wherever the language puts it.
     */
    function sentence(key, codes) {
      const marks = {};
      for (const name of Object.keys(codes)) marks[name] = `\u0000${name}\u0000`;
      return t(key, marks)
        .split('\u0000')
        .map((piece, i) => (i % 2 ? h('span', { class: 'ltr mono cc-code' }, codes[piece]) : piece));
    }

    // ---- text boxes ----

    function describe(input, ids) {
      const list = ids.filter(Boolean);
      if (list.length) input.setAttribute('aria-describedby', list.join(' '));
      else input.removeAttribute('aria-describedby');
    }

    /** A text box bound to one color in one notation. */
    function colorInput(which, format, hintId) {
      const input = h('input', {
        type: 'text',
        class: 'input input--code ltr',
        id: nextId('cc-input'),
        autocomplete: 'off',
        autocapitalize: 'off',
        autocorrect: 'off',
        spellcheck: 'false',
        dataset: { field: `${which}-${format}` },
      });
      const note = h('p', { class: 'field__hint', id: `${input.id}-note`, hidden: true }, t('gamutNote'));
      const error = h('p', { class: 'error', id: `${input.id}-error`, hidden: true });
      let timer = 0;

      function show({ wrong = false, mapped = false, quiet = false } = {}) {
        clearTimeout(timer);
        timers.delete(timer);
        const appears = wrong && error.hidden;
        error.hidden = !wrong;
        clear(error);
        if (wrong) {
          const [key, codes] = EXAMPLES[format];
          error.append(...sentence(key, codes));
        }
        note.hidden = !mapped;
        if (wrong) input.setAttribute('aria-invalid', 'true');
        else input.removeAttribute('aria-invalid');
        describe(input, [hintId, mapped && note.id, wrong && error.id]);
        // The field says it is wrong only when it has focus; the message is
        // also said once, when it first appears.
        if (appears && !quiet) say(error.textContent, 100);
      }

      const read = () => parseAs(format, input.value);
      const write = () => {
        input.value = formatColor(format, state[which]);
      };

      input.addEventListener('input', () => {
        // An empty box is not a mistake: the color simply stays as it was.
        if (!input.value.trim()) {
          show();
          return;
        }
        const color = read();
        if (color) {
          // CMYK has no alpha of its own, so the color keeps the one it had,
          // unless what was pasted in carries one (rgb(… / 0.5)).
          if (format === 'cmyk' && color.alpha === 1) color.alpha = state[which].alpha;
          show({ mapped: Boolean(color.mapped) });
          setColor(which, color, input);
        } else {
          // Half-typed values are not complained about until typing pauses.
          clearTimeout(timer);
          timers.delete(timer);
          timer = setTimeout(() => show({ wrong: true }), 700);
          timers.add(timer);
        }
      });
      const settle = () => {
        if (!input.value.trim() || read()) {
          show();
          write();
        } else {
          show({ wrong: true });
        }
      };
      input.addEventListener('blur', settle);
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') settle();
      });

      controls.push({
        el: input,
        sync() {
          show();
          write();
        },
      });
      drafts.push({
        key: `${which}-${format}-${drafts.filter((d) => d.which === which && d.format === format).length}`,
        which,
        format,
        // Text that is not simply the color written out: half typed, wrong, or typed another way.
        take: () => (input.value !== formatColor(format, state[which]) ? { text: input.value, wrong: !error.hidden, mapped: !note.hidden } : null),
        put(draft) {
          input.value = draft.text;
          show({ wrong: draft.wrong, mapped: draft.mapped, quiet: true });
        },
      });
      return { input, note, error };
    }

    function picker(which, name) {
      const el = h('input', {
        type: 'color',
        class: 'input cc-picker',
        'aria-label': t('pickerLabel', { name }),
        title: t('pickerLabel', { name }),
        dataset: { field: `${which}-picker` },
      });
      el.addEventListener('input', () => {
        const picked = parseColor(el.value);
        if (picked) setColor(which, { rgb: picked.rgb, alpha: state[which].alpha }, el);
      });
      controls.push({
        el,
        sync() {
          el.value = toHex(state[which].rgb);
        },
      });
      return el;
    }

    /** Label, native picker and a box that takes any color. */
    function colorField(which, label, hint) {
      const hintId = hint ? nextId('cc-hint') : null;
      const { input, note, error } = colorInput(which, 'hex', hintId);
      if (hintId) input.setAttribute('aria-describedby', hintId);
      return h(
        'div',
        { class: 'field' },
        h('label', { class: 'field__label', for: input.id }, label),
        h('div', { class: 'cc-entry' }, picker(which, label), input),
        hint ? h('p', { class: 'field__hint', id: hintId }, hint) : null,
        note,
        error,
      );
    }

    function notationRow(format, hint) {
      const hintId = hint ? nextId('cc-hint') : null;
      const { input, note, error } = colorInput('main', format, hintId);
      if (hintId) input.setAttribute('aria-describedby', hintId);
      return h(
        'div',
        { class: 'field cc-format' },
        h('label', { class: 'field__label', for: input.id }, t(format)),
        input,
        copyButton(() => formatColor(format, state.main), { label: t('copyItem', { item: t(format) }), compact: true }),
        hint ? h('p', { class: 'field__hint', id: hintId }, hint) : null,
        note,
        error,
      );
    }

    // ---- sliders ----

    const towards = ctx.dir === 'rtl' ? 'to left' : 'to right';
    const gradient = (colors) => `linear-gradient(${towards}, ${colors.join(', ')})`;

    function slider(key, label, max, apply) {
      const input = h('input', { type: 'range', min: '0', max: String(max), step: '1', id: nextId('cc-slider'), dataset: { slider: key } });
      const value = h('span', { class: 'cc-slider__value', 'aria-hidden': 'true' });
      const fill = h('div', { class: 'cc-strip__fill' });
      input.addEventListener('input', () => apply(Number(input.value), input));
      const wrap = h(
        'div',
        { class: 'field cc-slider' },
        h('div', { class: 'cc-slider__head' }, h('label', { class: 'field__label', for: input.id }, label), value),
        h('div', { class: 'cc-strip', 'aria-hidden': 'true' }, fill),
        input,
      );
      const part = { wrap, input, value, fill, read: () => 0, text: String };
      controls.push({
        el: input,
        sync() {
          input.value = String(Math.round(part.read()));
        },
      });
      return part;
    }

    const setHsl = (index) => (value, el) => {
      const hsl = hslOf(state.main);
      hsl[index] = value;
      setColor('main', { rgb: hslToRgb(hsl), alpha: state.main.alpha, hue: hsl[0], sat: hsl[1] }, el);
    };
    const sliders = {
      hue: slider('hue', t('hue'), 360, setHsl(0)),
      sat: slider('sat', t('saturation'), 100, setHsl(1)),
      light: slider('light', t('lightness'), 100, setHsl(2)),
      alpha: slider('alpha', t('opacity'), 100, (value, el) => setColor('main', { ...state.main, alpha: value / 100 }, el)),
    };
    sliders.hue.read = () => hslOf(state.main)[0];
    sliders.hue.text = degrees;
    sliders.sat.read = () => hslOf(state.main)[1];
    sliders.sat.text = percent;
    sliders.light.read = () => hslOf(state.main)[2];
    sliders.light.text = percent;
    sliders.alpha.read = () => state.main.alpha * 100;
    sliders.alpha.text = percent;
    sliders.hue.fill.style.backgroundImage = gradient([0, 60, 120, 180, 240, 300, 360].map((deg) => toHex(hslToRgb([deg, 100, 50]))));

    // ---- view: convert ----

    const swatchFill = h('div', { class: 'cc-swatch__fill' });
    const hexOut = h('p', { class: 'result__value ltr mono', dataset: { out: 'hex' } });
    const nameDot = h('span', { class: 'cc-dot', 'aria-hidden': 'true' });
    const nameLabel = h('span', { class: 'field__label', id: nextId('cc-name') });
    const nameOut = h('span', { class: 'cc-name ltr mono', dataset: { out: 'name' } });
    const nameHex = h('span', { class: 'note ltr mono', dataset: { out: 'name-hex' } });

    const convertView = h(
      'section',
      { class: 'tool-grid', dataset: { view: 'convert' }, 'aria-label': t('viewConvert') },
      h(
        'div',
        { class: 'panel stack' },
        h('div', { class: 'cc-swatch', 'aria-hidden': 'true' }, swatchFill),
        h(
          'div',
          { class: 'cc-entry cc-entry--center' },
          h('div', { class: 'result cc-grow' }, h('span', { class: 'result__label' }, t('hex')), hexOut),
          copyButton(() => formatColor('hex', state.main), { label: t('copyItem', { item: t('hex') }) }),
        ),
        colorField('main', t('colorLabel'), t('colorHint')),
        sliders.hue.wrap,
        sliders.sat.wrap,
        sliders.light.wrap,
        sliders.alpha.wrap,
      ),
      h(
        'div',
        { class: 'panel stack cc-formats' },
        h('h2', { class: 'panel__title' }, t('formatsTitle')),
        // CMYK is labelled as an estimate right where it is read.
        FORMATS.filter((format) => format !== 'hex').map((format) => notationRow(format, format === 'cmyk' ? t('cmykNote') : null)),
        h(
          'div',
          { class: 'field', role: 'group', 'aria-labelledby': nameLabel.id },
          nameLabel,
          h(
            'div',
            { class: 'cc-entry cc-entry--center' },
            h('div', { class: 'cc-named' }, nameDot, nameOut, nameHex),
            copyButton(() => nameOut.textContent, { label: t('copyItem', { item: t('exactName') }), compact: true }),
          ),
        ),
      ),
    );

    // ---- view: contrast ----

    const previewFill = h(
      'div',
      { class: 'cc-preview__fill' },
      h('p', { class: 'cc-preview__large' }, t('sampleLarge')),
      h('p', { class: 'cc-preview__normal' }, t('sampleNormal')),
    );
    const preview = h('div', { class: 'cc-preview' }, previewFill);
    // The measurement assumes a white page behind a see-through background, so the preview shows one.
    preview.style.backgroundColor = DEFAULT_SECOND;
    const ratioOut = h('p', { class: 'result__value ltr', dataset: { out: 'ratio' } });
    const alphaNote = h('p', { class: 'note', hidden: true, dataset: { out: 'alpha-note' } }, t('alphaNote'));

    const checks = WCAG_LEVELS.map(([key, limit]) => {
      const verdict = h('span', { class: 'cc-check__verdict', dataset: { check: key } });
      const row = h(
        'li',
        { class: 'cc-check' },
        h('span', { class: 'cc-check__name' }, t(key)),
        h('span', { class: 'note' }, t('atLeast', { ratio: isolate(ratioText(limit)) })),
        verdict,
      );
      return { key, limit, verdict, row };
    });

    const suggestMessage = h('p', { class: 'note cc-message', role: 'status', dataset: { out: 'suggestion' } });
    const undoButton = h('button', { type: 'button', class: 'btn btn--quiet', hidden: true, dataset: { action: 'undo' } }, t('undo'));
    const suggestButton = h('button', { type: 'button', class: 'btn', dataset: { action: 'suggest' } }, t('suggest'));

    function clearSuggestion() {
      undoColor = null;
      undoButton.hidden = true;
      suggestMessage.textContent = '';
    }
    suggestButton.addEventListener('click', () => {
      clearSuggestion();
      if (contrastOf(state.main, state.second) >= 4.5) {
        suggestMessage.textContent = t('suggestAlready');
        return;
      }
      const next = suggestTextColor(state.main, state.second);
      if (!next) {
        suggestMessage.textContent = t('suggestNone');
        return;
      }
      const before = state.main;
      setColor('main', next, null, { keepMessage: true });
      undoColor = before;
      undoButton.hidden = false;
      suggestMessage.append(...sentence('suggestDone', { from: toHex(before.rgb, before.alpha), to: toHex(next.rgb, next.alpha) }));
    });
    undoButton.addEventListener('click', () => {
      if (undoColor) setColor('main', undoColor, null);
      suggestButton.focus();
    });

    const swapButton = h(
      'button',
      {
        type: 'button',
        class: 'btn cc-swap',
        dataset: { action: 'swap' },
        onclick: () => {
          const { main, second } = state;
          state.second = main;
          setColor('main', second, null, { also: ['second'] });
        },
      },
      icon(ICON_SWAP, { size: 18 }),
      h('span', null, t('swapColors')),
    );

    const contrastView = h(
      'section',
      { class: 'tool-grid', dataset: { view: 'contrast' }, 'aria-label': t('viewContrast') },
      h(
        'div',
        { class: 'panel stack' },
        colorField('main', t('textColor')),
        h('div', { class: 'btn-row' }, swapButton),
        colorField('second', t('backgroundColor')),
        h('hr', { class: 'divider' }),
        h('div', { class: 'btn-row' }, suggestButton, undoButton),
        suggestMessage,
      ),
      h(
        'div',
        { class: 'panel stack' },
        h('div', { class: 'field' }, h('span', { class: 'field__label' }, t('preview')), preview),
        h('div', { class: 'result' }, h('span', { class: 'result__label' }, t('ratioLabel')), ratioOut),
        h(
          'ul',
          { class: 'cc-checks' },
          checks.map((check) => check.row),
        ),
        h('p', { class: 'note' }, t('largeNote')),
        alphaNote,
      ),
    );

    // ---- view: palette ----

    function chip() {
      const code = h('span', { class: 'ltr mono' });
      const button = h('button', { type: 'button', class: 'cc-chip', onclick: () => ctx.copy(button.dataset.hex) }, code);
      return {
        button,
        set(hex, isBase = false) {
          button.dataset.hex = hex;
          button.style.backgroundColor = hex;
          button.style.color = readableOn(parseColor(hex).rgb);
          button.setAttribute('aria-label', t('copyItem', { item: hex }));
          button.title = t('copyItem', { item: hex });
          if (isBase) button.setAttribute('aria-current', 'true');
          else button.removeAttribute('aria-current');
          code.textContent = hex;
        },
      };
    }
    const chips = (count, key) => {
      const list = Array.from({ length: count }, chip);
      return {
        list,
        el: h(
          'div',
          { class: key === 'tints' ? 'cc-chips cc-chips--fill' : 'cc-chips', dataset: { chips: key } },
          list.map((c) => c.button),
        ),
      };
    };
    const tintChips = chips(9, 'tints');
    const harmonyChips = {
      complementary: chips(2, 'complementary'),
      analogous: chips(3, 'analogous'),
      triadic: chips(3, 'triadic'),
    };

    const paletteView = h(
      'section',
      { class: 'stack', dataset: { view: 'palette' }, 'aria-label': t('viewPalette') },
      h('div', { class: 'panel stack' }, colorField('main', t('colorLabel'), t('colorHint'))),
      h('div', { class: 'panel stack' }, h('h2', { class: 'panel__title' }, t('tintsTitle')), h('p', { class: 'note' }, t('paletteHint')), tintChips.el),
      h(
        'div',
        { class: 'panel stack' },
        h('h2', { class: 'panel__title' }, t('harmoniesTitle')),
        h(
          'div',
          { class: 'cc-harmonies' },
          Object.keys(harmonyChips).map((key) => h('div', { class: 'stack stack--tight' }, h('h3', { class: 'label' }, t(key)), harmonyChips[key].el)),
        ),
      ),
    );

    // ---- painting ----

    const views = { convert: convertView, contrast: contrastView, palette: paletteView };

    function paint() {
      const { main, second } = state;
      const opaque = { rgb: main.rgb, alpha: 1 };

      // Convert
      swatchFill.style.backgroundColor = cssColor(main);
      hexOut.textContent = toHex(main.rgb, main.alpha);
      const [hue, sat, light] = hslOf(main);
      for (const part of Object.values(sliders)) {
        const shown = part.text(Math.round(part.read()));
        part.value.textContent = shown;
        part.input.setAttribute('aria-valuetext', shown);
      }
      sliders.sat.fill.style.backgroundImage = gradient([0, 100].map((s) => toHex(hslToRgb([hue, s, light]))));
      sliders.light.fill.style.backgroundImage = gradient([0, 50, 100].map((l) => toHex(hslToRgb([hue, sat, l]))));
      sliders.alpha.fill.style.backgroundImage = gradient([cssColor({ rgb: main.rgb, alpha: 0 }), cssColor(opaque)]);
      const named = nearestNamed(main.rgb);
      nameLabel.textContent = named.exact ? t('exactName') : t('nearestName');
      nameOut.textContent = named.name;
      nameHex.textContent = named.exact ? '' : named.hex;
      nameDot.style.backgroundColor = named.hex;

      // Contrast
      const ratio = contrastOf(main, second);
      ratioOut.textContent = ratioText(roundRatio(ratio));
      previewFill.style.backgroundColor = cssColor(second);
      previewFill.style.color = cssColor(main);
      for (const check of checks) {
        const pass = ratio >= check.limit;
        check.verdict.className = `cc-check__verdict ${pass ? 'ok' : 'error'}`;
        check.verdict.dataset.pass = String(pass);
        clear(check.verdict).append(icon(pass ? ICON_CHECK : ICON_CROSS, { size: 18 }), h('span', null, t(pass ? 'pass' : 'fail')));
      }
      alphaNote.hidden = to8(main.alpha * 255) === 255 && to8(second.alpha * 255) === 255;

      // Palette
      tintsAndShades(main.rgb).forEach((step, i) => tintChips.list[i].set(step.hex, step.base));
      const partners = harmonies(main.rgb);
      for (const key of Object.keys(harmonyChips)) partners[key].forEach((hex, i) => harmonyChips[key].list[i].set(hex));
    }

    // Screen readers hear one short sentence once the changes settle, worded
    // as a whole in each language, about what is true when it is said.
    const announce = () =>
      say(() => {
        const { main, second } = state;
        if (state.view === 'contrast') {
          const ratio = contrastOf(main, second);
          return t(ratio >= 4.5 ? 'liveContrastPass' : 'liveContrastFail', { ratio: ratioText(roundRatio(ratio)) });
        }
        return t('liveColor', { hex: toHex(main.rgb, main.alpha), rgb: formatColor('rgb', main) });
      }, 800);

    function showView(view) {
      state.view = view;
      for (const key of VIEWS) views[key].hidden = key !== view;
    }

    root.append(
      h(
        'div',
        { class: 'stack' },
        segmented(
          t('viewLabel'),
          VIEWS.map((view) => ({ value: view, label: t(VIEW_LABELS[view]) })),
          {
            value: state.view,
            onchange: (view) => {
              showView(view);
              save(['view']);
            },
          },
        ),
        convertView,
        contrastView,
        paletteView,
        live,
      ),
    );

    showView(state.view);
    for (const control of controls) control.sync();
    paint();
    // Text that was half typed (or typed its own way) before a language switch.
    if (kept && Array.isArray(kept.drafts)) {
      for (const { key, draft } of kept.drafts) {
        const box = drafts.find((d) => d.key === key);
        if (box && unchanged(box.which)) box.put(draft);
      }
    }

    let unmounted = false;
    return () => {
      if (unmounted) return;
      unmounted = true;
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      memory = {
        seen,
        main: state.main,
        second: state.second,
        view: state.view,
        drafts: drafts.map((d) => ({ key: d.key, draft: d.take() })).filter((d) => d.draft),
      };
    };
  },
};
