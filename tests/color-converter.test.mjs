import { test } from 'node:test';
import assert from 'node:assert/strict';
import { open, LANG_CODES } from './helpers.mjs';
import {
  NAMED_COLORS,
  FORMATS,
  WCAG_LEVELS,
  to8,
  toHex,
  parseColor,
  parseAs,
  formatColor,
  rgbToHsl,
  hslToRgb,
  rgbToHsv,
  hsvToRgb,
  hwbToRgb,
  rgbToCmyk,
  cmykToRgb,
  rgbToOklab,
  rgbToOklch,
  oklchToRgb,
  oklchInGamut,
  hslOf,
  relativeLuminance,
  contrastRatio,
  contrastOf,
  flatten,
  roundRatio,
  suggestTextColor,
  readableOn,
  tintsAndShades,
  harmonies,
  nearestNamed,
} from '../tools/color-converter/tool.js';
import strings from '../tools/color-converter/strings.js';

const ID = 'color-converter';
const T = `#tool-${ID}`;

const hexOf = (text, options) => {
  const color = parseColor(text, options);
  return color ? toHex(color.rgb, color.alpha) : null;
};
const rgbOf = (text) => parseColor(text).rgb;
const near = (actual, expected, tolerance, message) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message || 'value'}: got ${actual}, expected ${expected} ± ${tolerance}`);
const nearAll = (actual, expected, tolerance, message) => expected.forEach((want, i) => near(actual[i], want, tolerance, `${message || 'value'}[${i}]`));

// A small repeatable random source, so a failure can be reproduced.
function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

// Every #rgb shorthand color (4096 of them, corners and greys included) plus 3000 random ones.
function sampleColors() {
  const colors = [];
  for (let r = 0; r < 16; r += 1) for (let g = 0; g < 16; g += 1) for (let b = 0; b < 16; b += 1) colors.push([r * 17, g * 17, b * 17]);
  const next = random(20261219);
  for (let i = 0; i < 3000; i += 1) colors.push([Math.floor(next() * 256), Math.floor(next() * 256), Math.floor(next() * 256)]);
  return colors;
}

// ------------------------------------------------------------ pure logic ----
// Expected values come from the CSS specifications, WebAIM's contrast checker,
// published OKLCH tables or arithmetic worked outside this code base.

test('named colors: all 148 CSS names, with the values from the CSS table', () => {
  assert.equal(NAMED_COLORS.size, 148);
  const known = {
    aliceblue: '#f0f8ff',
    black: '#000000',
    chocolate: '#d2691e',
    cornflowerblue: '#6495ed',
    crimson: '#dc143c',
    darkgray: '#a9a9a9',
    darkgrey: '#a9a9a9',
    fuchsia: '#ff00ff',
    gold: '#ffd700',
    gray: '#808080',
    green: '#008000',
    hotpink: '#ff69b4',
    indigo: '#4b0082',
    lightgoldenrodyellow: '#fafad2',
    lime: '#00ff00',
    navy: '#000080',
    orange: '#ffa500',
    rebeccapurple: '#663399',
    red: '#ff0000',
    royalblue: '#4169e1',
    teal: '#008080',
    tomato: '#ff6347',
    white: '#ffffff',
    yellowgreen: '#9acd32',
  };
  for (const [name, hex] of Object.entries(known)) assert.equal(NAMED_COLORS.get(name), hex, name);
  for (const [name, hex] of NAMED_COLORS) {
    assert.match(name, /^[a-z]+$/);
    assert.match(hex, /^#[0-9a-f]{6}$/);
    assert.equal(hexOf(name), hex);
    assert.equal(hexOf(name.toUpperCase()), hex);
  }
  // Both spellings of every grey are there.
  for (const name of NAMED_COLORS.keys()) {
    if (name.includes('gray')) assert.equal(NAMED_COLORS.get(name.replace('gray', 'grey')), NAMED_COLORS.get(name));
  }
});

test('parseColor reads hex with or without #, in 3, 4, 6 and 8 digits', () => {
  assert.equal(hexOf('#1d3fd0'), '#1d3fd0');
  assert.equal(hexOf('1d3fd0'), '#1d3fd0');
  assert.equal(hexOf('#1D3FD0'), '#1d3fd0');
  assert.equal(hexOf('  #abc  '), '#aabbcc');
  assert.equal(hexOf('abc'), '#aabbcc');
  assert.equal(hexOf('#abcd'), '#aabbccdd');
  assert.equal(hexOf('#1d3fd080'), '#1d3fd080');
  assert.equal(hexOf('1d3fd0ff'), '#1d3fd0');
  assert.deepEqual(parseColor('#1d3fd0'), { rgb: [29, 63, 208], alpha: 1 });
  near(parseColor('#00000080').alpha, 128 / 255, 1e-12);
  // What people actually paste: a declaration, quotes, a full-width keyboard.
  assert.equal(hexOf('color: #1d3fd0;'), '#1d3fd0');
  assert.equal(hexOf('"#1d3fd0"'), '#1d3fd0');
  assert.equal(hexOf('＃１ｄ３ｆｄ０'), '#1d3fd0');
  assert.equal(hexOf('#1d3fd0', { bareHex: false }), '#1d3fd0');
  assert.equal(hexOf('1d3fd0', { bareHex: false }), null);
  assert.equal(hexOf('transparent'), '#00000000');
});

test('parseColor reads CSS functions: commas or spaces, percentages, alpha, angle units', () => {
  const cases = [
    ['rgb(29, 63, 208)', '#1d3fd0'],
    ['rgb(29 63 208)', '#1d3fd0'],
    ['RGB( 29 , 63 , 208 )', '#1d3fd0'],
    ['rgba(29, 63, 208, 0.5)', '#1d3fd080'],
    ['rgba(29,63,208,.5)', '#1d3fd080'],
    ['rgb(29 63 208 / 50%)', '#1d3fd080'],
    ['rgb(29 63 208 / 0)', '#1d3fd000'],
    ['rgb(100%, 0%, 0%)', '#ff0000'],
    ['rgb(100% 50% 0%)', '#ff8000'],
    ['rgb(300, -20, 128)', '#ff0080'], // out-of-range channels are clamped, as in CSS
    ['rgb(none 255 none)', '#00ff00'],
    ['rgb(29 63 208', '#1d3fd0'], // CSS closes an open bracket at the end
    ['rgb(1e2 0 0)', '#640000'],
    // HSL: examples from the CSS Color specification.
    ['hsl(0, 100%, 50%)', '#ff0000'],
    ['hsl(120, 100%, 50%)', '#00ff00'],
    ['hsl(120, 100%, 25%)', '#008000'],
    ['hsl(120, 75%, 75%)', '#8fef8f'],
    ['hsl(240 100% 50%)', '#0000ff'],
    ['hsl(30 50% 40%)', '#996633'],
    ['hsl(229 76% 46%)', '#1c3dce'], // worked by hand: 28.15, 60.84, 206.45
    ['hsl(217, 76%, 46%)', '#1c60ce'], // 28.15, 96.50 (just under), 206.45
    ['hsla(120, 100%, 50%, 0.5)', '#00ff0080'],
    ['hsl(120deg 100% 50%)', '#00ff00'],
    ['hsl(0.5turn 100% 50%)', '#00ffff'],
    ['hsl(200grad 100% 50%)', '#00ffff'],
    ['hsl(3.14159265rad 100% 50%)', '#00ffff'],
    ['hsl(-120 100% 50%)', '#0000ff'],
    ['hsl(480 100% 50%)', '#00ff00'],
    ['hsl(120 100 50)', '#00ff00'],
    ['hsl(120° 100% 50%)', '#00ff00'],
    ['hsl(0 0% 50%)', '#808080'],
    ['hsl(0 0% 100% / 25%)', '#ffffff40'],
    // HWB, HSV and CMYK.
    ['hwb(0 0% 0%)', '#ff0000'],
    ['hwb(120 0% 50%)', '#008000'],
    ['hwb(0 100% 0%)', '#ffffff'],
    ['hwb(0 40% 80%)', '#555555'], // white + black over 100%: a grey of w / (w + b)
    ['hsv(200 50% 50%)', '#406a80'], // 63.75, 106.25, 127.5
    ['hsb(0, 100%, 100%)', '#ff0000'],
    ['cmyk(0% 100% 100% 0%)', '#ff0000'],
    ['cmyk(0, 0, 0, 100)', '#000000'],
    ['device-cmyk(0 1 1 0)', '#ff0000'],
    // OKLCH and OKLab.
    ['oklch(1 0 0)', '#ffffff'],
    ['oklch(0 0 0)', '#000000'],
    ['oklch(100% 0 0)', '#ffffff'],
    ['oklab(1 0 0)', '#ffffff'],
    ['oklch(0.627955 0.257683 29.2339)', '#ff0000'],
    ['oklch(62.7955% 0.257683 29.2339 / 0.5)', '#ff000080'],
    // Digits from other scripts.
    ['rgb(٢٩, ٦٣, ٢٠٨)', '#1d3fd0'],
    ['rgb(२९ ६३ २०८)', '#1d3fd0'],
    ['rgb(۲۹ ۶۳ ۲۰۸)', '#1d3fd0'],
  ];
  for (const [text, hex] of cases) assert.equal(hexOf(text), hex, text);
});

test('parseColor returns null for anything that is not a color', () => {
  const junk = [
    '',
    '   ',
    '#',
    '#12',
    '#12345',
    '#1234567',
    '#123456789',
    '#ggg',
    '12',
    'notacolor',
    'reddish',
    'rgb',
    'rgb()',
    'rgb(1, 2)',
    'rgb(1, 2, 3, 4, 5)',
    'rgb(a, b, c)',
    'rgb(1,, 2, 3)',
    'rgb(1 2 3 / )',
    'rgb(1 2 3 / 4 / 5)',
    'rgb(10deg 2 3)',
    'hsl(120% 50% 50%)',
    'hsl(120 50deg 50%)',
    'hsl(120 50%)',
    'cmyk(1 2 3)',
    'oklch(0.5 0.1)',
    'foo(1 2 3)',
    'rgb(1 2 3))',
    'rgb((1 2 3)',
    'rgb(1e999 0 0)',
    'currentcolor',
    null,
    undefined,
    42,
  ];
  for (const text of junk) assert.equal(parseColor(text), null, JSON.stringify(text));
});

test('parseAs reads the bare parts of one notation, or any color', () => {
  const as = (format, text) => {
    const color = parseAs(format, text);
    return color ? toHex(color.rgb, color.alpha) : null;
  };
  assert.equal(as('rgb', '29, 63, 208'), '#1d3fd0');
  assert.equal(as('rgb', '29 63 208'), '#1d3fd0');
  assert.equal(as('rgb', '29,63,208,0.5'), '#1d3fd080');
  assert.equal(as('rgb', '100% 0% 0%'), '#ff0000');
  assert.equal(as('hsl', '229, 76%, 46%'), '#1c3dce');
  assert.equal(as('hsl', '229 76 46'), '#1c3dce');
  assert.equal(as('hsv', '200 50 50'), '#406a80');
  assert.equal(as('cmyk', '0 100 100 0'), '#ff0000');
  assert.equal(as('cmyk', '0%, 100%, 100%, 0%'), '#ff0000');
  assert.equal(as('oklch', '1 0 0'), '#ffffff');
  // Any box takes a whole color too.
  assert.equal(as('rgb', '#ff0000'), '#ff0000');
  assert.equal(as('hsl', 'teal'), '#008080');
  assert.equal(as('cmyk', 'rgb(255 0 0)'), '#ff0000');
  assert.equal(as('hex', 'hsl(120 100% 50%)'), '#00ff00');
  assert.equal(as('hex', 'ff0000'), '#ff0000');
  assert.equal(as('hex', '29, 63, 208'), '#1d3fd0');
  // A hue half typed must not be mistaken for a hex code.
  assert.equal(as('hsl', '120'), null);
  assert.equal(as('hsl', '229 76'), null);
  assert.equal(as('rgb', 'ff0000'), null);
  assert.equal(as('rgb', '123'), null);
  assert.equal(as('rgb', ''), null);
  assert.equal(as('oklch', '0.5'), null);
});

test('HEX, RGB, HSL, HSV and CMYK agree with values worked by hand', () => {
  const blue = [29, 63, 208]; // #1d3fd0
  nearAll(rgbToHsl(blue), [228.6034, 75.5274, 46.4706], 1e-3, 'hsl');
  nearAll(rgbToHsv(blue), [228.6034, 86.0577, 81.5686], 1e-3, 'hsv');
  nearAll(rgbToCmyk(blue), [86.0577, 69.7115, 0, 18.4314], 1e-3, 'cmyk');
  const table = [
    // rgb, hsl, hsv, cmyk
    [[255, 0, 0], [0, 100, 50], [0, 100, 100], [0, 100, 100, 0]],
    [[0, 255, 0], [120, 100, 50], [120, 100, 100], [100, 0, 100, 0]],
    [[0, 0, 255], [240, 100, 50], [240, 100, 100], [100, 100, 0, 0]],
    [[255, 255, 0], [60, 100, 50], [60, 100, 100], [0, 0, 100, 0]],
    [[0, 255, 255], [180, 100, 50], [180, 100, 100], [100, 0, 0, 0]],
    [[255, 0, 255], [300, 100, 50], [300, 100, 100], [0, 100, 0, 0]],
    [[255, 255, 255], [0, 0, 100], [0, 0, 100], [0, 0, 0, 0]],
    [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0, 100]],
    [[128, 128, 128], [0, 0, 50.196], [0, 0, 50.196], [0, 0, 0, 49.804]],
    [[0, 128, 0], [120, 100, 25.098], [120, 100, 50.196], [100, 0, 100, 49.804]],
    [[153, 102, 51], [30, 50, 40], [30, 66.667, 60], [0, 33.333, 66.667, 40]],
  ];
  for (const [rgb, hsl, hsv, cmyk] of table) {
    nearAll(rgbToHsl(rgb), hsl, 1e-3, `hsl of ${rgb}`);
    nearAll(rgbToHsv(rgb), hsv, 1e-3, `hsv of ${rgb}`);
    nearAll(rgbToCmyk(rgb), cmyk, 1e-3, `cmyk of ${rgb}`);
    nearAll(hslToRgb(hsl), rgb, 0.01, `rgb from hsl ${hsl}`);
    nearAll(hsvToRgb(hsv), rgb, 0.01, `rgb from hsv ${hsv}`);
    nearAll(cmykToRgb(cmyk), rgb, 0.01, `rgb from cmyk ${cmyk}`);
  }
  nearAll(hwbToRgb([120, 0, 50]), [0, 127.5, 0], 1e-9, 'hwb');
  nearAll(hslToRgb([229, 76, 46]), [28.152, 60.8396, 206.448], 1e-6, 'hsl(229 76% 46%)');
  assert.equal(toHex([29, 63, 208]), '#1d3fd0');
  assert.equal(toHex([29, 63, 208], 0.5), '#1d3fd080');
  assert.equal(toHex([28.4, 62.5, 207.6]), '#1c3fd0');
  assert.equal(to8(127.5), 128);
  assert.equal(to8(127.49999999999), 128); // a half that floating point lost
  assert.equal(to8(127.49), 127);
  assert.equal(to8(-4), 0);
  assert.equal(to8(300), 255);
});

test('OKLCH matches published values for the primaries, white, black and grey', () => {
  // L, C, h as listed by oklch.com and the CSS Color 4 tables.
  const published = [
    ['#ff0000', 0.628, 0.2577, 29.23],
    ['#00ff00', 0.8664, 0.2948, 142.5],
    ['#0000ff', 0.452, 0.3132, 264.05],
    ['#ffff00', 0.968, 0.211, 109.77],
    ['#00ffff', 0.9054, 0.1546, 194.77],
    ['#ff00ff', 0.7017, 0.3225, 328.36],
  ];
  for (const [hex, L, C, hue] of published) {
    const lch = rgbToOklch(rgbOf(hex));
    near(lch[0], L, 0.0001, `${hex} L`);
    near(lch[1], C, 0.0001, `${hex} C`);
    near(lch[2], hue, 0.01, `${hex} h`);
  }
  nearAll(rgbToOklab([255, 255, 255]), [1, 0, 0], 1e-9, 'white');
  nearAll(rgbToOklab([0, 0, 0]), [0, 0, 0], 1e-12, 'black');
  // Greys have no chroma at all, and sRGB mid-grey sits at L = 0.6.
  for (let v = 0; v <= 255; v += 5) near(rgbToOklch([v, v, v])[1], 0, 1e-9, `grey ${v}`);
  near(rgbToOklch([128, 128, 128])[0], 0.5999, 0.0001, 'mid-grey L');
});

test('OKLCH and OKLab agree with the examples in CSS Color 4', () => {
  // Each line of the specification gives the same color in several notations;
  // its sRGB percentages are rounded and came by way of lab(), hence the tolerance.
  const examples = [
    ['oklch(40.101% 0.12332 21.555)', 'oklab(40.101% 0.1147 0.0453)', [49.06, 13.87, 15.9]],
    ['oklch(59.686% 0.15619 49.7694)', 'oklab(59.686% 0.1009 0.1192)', [77.61, 36.34, 2.45]],
    ['oklch(0.65125 0.13138 104.097)', 'oklab(0.65125 -0.0320 0.1274)', [61.65, 57.51, 9.28]],
    ['oklch(0.66016 0.15546 134.231)', 'oklab(66.016% -0.1084 0.1114)', [40.73, 65.12, 22.35]],
    ['oklch(72.322% 0.12403 247.996)', 'oklab(72.322% -0.0465 -0.1150)', [38.29, 67.27, 93.85]],
  ];
  for (const [lch, lab, percent] of examples) {
    for (const text of [lch, lab]) {
      const color = parseColor(text);
      assert.ok(!color.mapped, `${text} is inside sRGB`);
      nearAll(
        color.rgb.map((v) => v / 2.55),
        percent,
        0.2,
        text,
      );
    }
    // The two notations name one color.
    nearAll(rgbOf(lch), rgbOf(lab), 0.2, `${lch} vs ${lab}`);
  }
});

test('OKLCH outside sRGB is brought into gamut by lowering chroma, keeping lightness and hue', () => {
  assert.equal(oklchInGamut([0.7, 0.1, 150]), true);
  assert.equal(oklchInGamut([0.7, 0.4, 150]), false);
  assert.equal(parseColor('oklch(0.7 0.4 150)').mapped, true);
  assert.equal(parseColor('oklch(0.7 0.1 150)').mapped, undefined);
  const next = random(7);
  let mapped = 0;
  for (let i = 0; i < 2000; i += 1) {
    const lch = [0.02 + next() * 0.96, 0.2 + next() * 0.3, next() * 360];
    const rgb = oklchToRgb(lch);
    for (const v of rgb) assert.ok(v >= 0 && v <= 255, `channel ${v} for ${lch}`);
    const back = rgbToOklch(rgb);
    assert.ok(back[1] <= lch[1] + 1e-6, `chroma only goes down for ${lch}`);
    // Near black, half an 8-bit step is several hundredths of OKLCH lightness.
    near(back[0], lch[0], 0.06, `lightness roughly kept for ${lch}`);
    if (oklchInGamut(lch)) {
      // Blues and purples this vivid do fit: they come through as they are.
      near(back[1], lch[1], 0.02, `chroma kept for ${lch}`);
      continue;
    }
    mapped += 1;
    // "The same lightness and hue" can only be asked for where 8-bit steps are fine.
    if (lch[0] >= 0.25 && lch[0] <= 0.9) {
      near(back[0], lch[0], 0.002, `lightness kept for ${lch}`);
      const turn = Math.abs(((back[2] - lch[2] + 540) % 360) - 180);
      assert.ok(turn < 1.5, `hue kept for ${lch}: off by ${turn}`);
      // And no more chroma is given up than needed: a little more would leave the gamut.
      assert.equal(oklchInGamut([back[0], back[1] + 0.01, back[2]]), false, `as vivid as sRGB allows for ${lch}`);
    }
  }
  assert.ok(mapped > 1500, `${mapped} of 2000 samples were outside sRGB`);
  // Colors already in gamut pass through untouched.
  nearAll(oklchToRgb(rgbToOklch([29, 63, 208])), [29, 63, 208], 1e-6, 'in gamut');
  assert.deepEqual(oklchToRgb([1, 0.3, 40]), [255, 255, 255]);
  assert.deepEqual(oklchToRgb([0, 0.3, 40]), [0, 0, 0]);
  assert.deepEqual(oklchToRgb([1.7, 0, 0]), [255, 255, 255]);
});

test('round trip: HEX -> every notation -> HEX gives back the same HEX', () => {
  const colors = sampleColors();
  assert.ok(colors.length > 7000);
  for (const rgb of colors) {
    const hex = toHex(rgb);
    // The conversions themselves.
    assert.equal(toHex(parseColor(hex).rgb), hex);
    assert.equal(toHex(hslToRgb(rgbToHsl(rgb))), hex, `hsl ${hex}`);
    assert.equal(toHex(hsvToRgb(rgbToHsv(rgb))), hex, `hsv ${hex}`);
    assert.equal(toHex(cmykToRgb(rgbToCmyk(rgb))), hex, `cmyk ${hex}`);
    assert.equal(toHex(oklchToRgb(rgbToOklch(rgb))), hex, `oklch ${hex}`);
    // And the text the Copy buttons hand out, read back by the parser.
    const color = { rgb, alpha: 1 };
    for (const format of ['hex', 'rgb', 'hsl', 'hsv', 'oklch']) {
      const text = formatColor(format, color);
      assert.equal(hexOf(text), hex, `${format}: ${text}`);
    }
  }
});

test('formatColor writes valid CSS, as short as it can be without changing the color', () => {
  const blue = parseColor('#1d3fd0');
  assert.equal(formatColor('hex', blue), '#1d3fd0');
  assert.equal(formatColor('rgb', blue), 'rgb(29 63 208)');
  assert.equal(formatColor('hsl', blue), 'hsl(228.6 75.5% 46.5%)');
  assert.equal(formatColor('hsv', blue), 'hsv(228.6 86.1% 81.6%)');
  assert.equal(formatColor('cmyk', blue), 'cmyk(86% 70% 0% 18%)');
  assert.equal(formatColor('oklch', blue), 'oklch(0.455 0.224 266)');
  const red = parseColor('red');
  assert.equal(formatColor('hsl', red), 'hsl(0 100% 50%)');
  assert.equal(formatColor('hsv', red), 'hsv(0 100% 100%)');
  assert.equal(formatColor('cmyk', red), 'cmyk(0% 100% 100% 0%)');
  // Red sits on the edge of sRGB. Rounded to "0.628 0.258 29.2" it would fall
  // outside, where a browser cuts channels off, so it gets the digits it needs.
  assert.equal(formatColor('oklch', red), 'oklch(0.628 0.2577 29.23)');
  assert.equal(oklchInGamut([0.628, 0.258, 29.2]), false);
  for (const rgb of sampleColors()) {
    const [, L, C, hue] = /^oklch\((\S+) (\S+) (\S+)\)$/.exec(formatColor('oklch', { rgb, alpha: 1 })).map(Number);
    assert.ok(oklchInGamut([L, C, hue]), `oklch text for ${toHex(rgb)} is inside sRGB`);
  }
  assert.equal(formatColor('oklch', parseColor('white')), 'oklch(1 0 0)');
  assert.equal(formatColor('oklch', parseColor('black')), 'oklch(0 0 0)');
  assert.equal(formatColor('hsl', parseColor('#808080')), 'hsl(0 0% 50.2%)');
  // Alpha.
  const half = parseColor('rgb(29 63 208 / 0.5)');
  assert.equal(formatColor('hex', half), '#1d3fd080');
  assert.equal(formatColor('rgb', half), 'rgb(29 63 208 / 0.5)');
  assert.equal(formatColor('hsl', half), 'hsl(228.6 75.5% 46.5% / 0.5)');
  assert.equal(formatColor('oklch', half), 'oklch(0.455 0.224 266 / 0.5)');
  // Alpha is written as CSS itself writes it: the fewest decimals that give the same hex.
  assert.equal(formatColor('rgb', parseColor('#1d3fd080')), 'rgb(29 63 208 / 0.5)');
  assert.equal(formatColor('rgb', parseColor('#33669940')), 'rgb(51 102 153 / 0.25)');
  assert.equal(formatColor('rgb', parseColor('#1d3fd001')), 'rgb(29 63 208 / 0.004)');
  assert.equal(formatColor('rgb', parseColor('#1d3fd0fe')), 'rgb(29 63 208 / 0.996)');
  assert.equal(formatColor('rgb', parseColor('#1d3fd000')), 'rgb(29 63 208 / 0)');
  assert.equal(formatColor('rgb', parseColor('rgb(29 63 208 / 0.4999)')), 'rgb(29 63 208 / 0.498)');
  assert.equal(hexOf('rgb(29 63 208 / 0.4999)'), '#1d3fd07f');
  for (let a = 0; a < 256; a += 1) {
    const hex = toHex([29, 63, 208], a / 255);
    for (const format of ['rgb', 'hsl', 'hsv', 'oklch']) assert.equal(hexOf(formatColor(format, parseColor(hex))), hex, `${format} of ${hex}`);
  }
  // Whole numbers that were typed stay whole numbers.
  for (const text of ['hsl(217 76% 46%)', 'hsl(30 50% 40%)', 'hsl(300 25% 60%)', 'hsl(217 0% 50%)', 'hsl(217 76% 0%)', 'hsl(217 76% 100%)']) {
    assert.equal(formatColor('hsl', parseColor(text)), text);
  }
  assert.equal(formatColor('oklch', parseColor('oklch(0.7 0.15 150)')), 'oklch(0.7 0.15 150)');
  assert.equal(formatColor('hsv', parseColor('hsv(200 50% 50%)')), 'hsv(200 50% 50%)');
  // Every notation of a typed color still lands on the same hex.
  const next = random(99);
  for (let i = 0; i < 2000; i += 1) {
    const typed = `hsl(${Math.floor(next() * 360)} ${Math.floor(next() * 101)}% ${Math.floor(next() * 101)}%)`;
    const color = parseColor(typed);
    assert.equal(formatColor('hsl', color), typed);
    for (const format of ['rgb', 'hsv', 'oklch']) assert.equal(hexOf(formatColor(format, color)), toHex(color.rgb), `${format} of ${typed}`);
  }
  assert.deepEqual(FORMATS, ['hex', 'rgb', 'hsl', 'hsv', 'cmyk', 'oklch']);
});

test('grey keeps the hue it was given, black and white keep their saturation', () => {
  assert.deepEqual(hslOf(parseColor('hsl(217 0% 50%)')).map(Math.round), [217, 0, 50]);
  assert.deepEqual(hslOf(parseColor('hsl(217 76% 0%)')).map(Math.round), [217, 76, 0]);
  assert.deepEqual(hslOf(parseColor('hsl(217 76% 100%)')).map(Math.round), [217, 76, 100]);
  assert.deepEqual(hslOf(parseColor('#808080')).map(Math.round), [0, 0, 50]);
  assert.deepEqual(hslOf(parseColor('hsl(217 76% 46%)')).map(Math.round), [217, 76, 46]);
});

test('contrast: WCAG relative luminance and ratios match WebAIM', () => {
  // 10/255 is below the 0.04045 knee (linear part), 11/255 is above it.
  near(relativeLuminance([10, 10, 10]), 0.003035269835488375, 1e-15, 'luminance of #0a0a0a');
  near(relativeLuminance([11, 11, 11]), 0.0033465357638991604, 1e-15, 'luminance of #0b0b0b');
  near(relativeLuminance([255, 255, 255]), 1, 1e-12);
  assert.equal(relativeLuminance([0, 0, 0]), 0);
  near(relativeLuminance([255, 0, 0]), 0.2126, 1e-12);
  near(relativeLuminance([0, 255, 0]), 0.7152, 1e-12);
  near(relativeLuminance([0, 0, 255]), 0.0722, 1e-12);
  const webaim = [
    ['#777777', '#ffffff', 4.48],
    ['#767676', '#ffffff', 4.54],
    ['#000000', '#ffffff', 21],
    ['#0000ff', '#ffffff', 8.59],
    ['#ff0000', '#ffffff', 4],
    ['#00ff00', '#ffffff', 1.37],
    ['#ffff00', '#ffffff', 1.07],
    ['#808080', '#ffffff', 3.95],
    ['#595959', '#ffffff', 7],
    ['#ff0000', '#000000', 5.25],
    ['#1d3fd0', '#ffffff', 7.85],
    ['#ffffff', '#ffffff', 1],
  ];
  for (const [a, b, ratio] of webaim) {
    near(contrastRatio(rgbOf(a), rgbOf(b)), ratio, 0.005, `${a} on ${b}`);
    near(contrastRatio(rgbOf(b), rgbOf(a)), ratio, 0.005, `${b} on ${a}`);
  }
  near(contrastRatio(rgbOf('#777'), rgbOf('#fff')), 4.478089453577214, 1e-12);
  assert.deepEqual(WCAG_LEVELS, [
    ['aaNormal', 4.5],
    ['aaLarge', 3],
    ['aaaNormal', 7],
    ['aaaLarge', 4.5],
  ]);
});

test('contrast: see-through colors are flattened first', () => {
  // Half-transparent black on white is mid-grey: 127.5, stored as 128.
  nearAll(flatten({ rgb: [0, 0, 0], alpha: 0.5 }), [127.5, 127.5, 127.5], 1e-12);
  near(contrastOf(parseColor('rgb(0 0 0 / 0.5)'), parseColor('#fff')), 3.9494396480491156, 1e-9);
  near(contrastOf(parseColor('#000'), parseColor('#fff')), 21, 1e-9);
  near(contrastOf(parseColor('rgb(0 0 0 / 0)'), parseColor('#fff')), 1, 1e-9);
  // A see-through background sits on a white page.
  near(contrastOf(parseColor('#000'), parseColor('rgb(0 0 0 / 0)')), 21, 1e-9);
  near(contrastOf(parseColor('#fff'), parseColor('rgb(0 0 0 / 0.5)')), 3.9494396480491156, 1e-9);
});

test('contrast: the displayed ratio never rounds up over a pass mark', () => {
  assert.equal(roundRatio(4.478089), 4.48);
  assert.equal(roundRatio(4.4961), 4.49);
  assert.equal(roundRatio(4.5), 4.5);
  assert.equal(roundRatio(4.504), 4.5);
  assert.equal(roundRatio(2.9951), 2.99);
  assert.equal(roundRatio(6.999), 6.99);
  assert.equal(roundRatio(7.0047), 7);
  assert.equal(roundRatio(3.9985), 4);
  assert.equal(roundRatio(21), 21);
  assert.equal(roundRatio(1), 1);
});

test('suggestTextColor finds the nearest lightness that reaches AA', () => {
  const white = parseColor('#fff');
  // The well-known pair: #777 just fails on white, #767676 is the first grey that passes.
  assert.equal(toHex(suggestTextColor(parseColor('#777'), white).rgb), '#767676');
  // Already passing: handed back untouched.
  const black = parseColor('#000');
  assert.equal(suggestTextColor(black, white), black);
  const next = random(4242);
  let checked = 0;
  for (let i = 0; i < 400; i += 1) {
    const text = { rgb: [Math.floor(next() * 256), Math.floor(next() * 256), Math.floor(next() * 256)], alpha: 1 };
    const background = { rgb: [Math.floor(next() * 256), Math.floor(next() * 256), Math.floor(next() * 256)], alpha: 1 };
    if (contrastRatio(text.rgb, background.rgb) >= 4.5) continue;
    checked += 1;
    const fixed = suggestTextColor(text, background);
    assert.ok(fixed, `a fix exists for ${toHex(text.rgb)} on ${toHex(background.rgb)}`);
    const ratio = contrastRatio(fixed.rgb, background.rgb);
    assert.ok(ratio >= 4.5, `${toHex(fixed.rgb)} on ${toHex(background.rgb)} is ${ratio}`);
    for (const v of fixed.rgb) assert.ok(Number.isInteger(v) && v >= 0 && v <= 255);
    // Only lightness moved: the result is the original hue and saturation at
    // a new lightness, give or take the rounding to whole channel values.
    const before = rgbToHsl(text.rgb);
    const lightness = rgbToHsl(fixed.rgb)[2];
    nearAll(fixed.rgb, hslToRgb([before[0], before[1], lightness]), 2, `${toHex(text.rgb)} -> ${toHex(fixed.rgb)}`);
    // And it is the nearest that passes: nothing closer to the original does.
    const moved = Math.abs(lightness - before[2]);
    for (let closer = 0.25; closer <= moved - 0.5; closer += 0.25) {
      for (const direction of [-1, 1]) {
        const l = before[2] + direction * closer;
        if (l < 0 || l > 100) continue;
        const candidate = hslToRgb([before[0], before[1], l]).map(to8);
        assert.ok(contrastRatio(candidate, background.rgb) < 4.5, `${toHex(candidate)} is closer to ${toHex(text.rgb)} than ${toHex(fixed.rgb)} and passes on ${toHex(background.rgb)}`);
      }
    }
  }
  assert.ok(checked > 150, `${checked} failing pairs were checked`);
  // Light text on a dark background gets lighter, dark on light gets darker.
  const lighter = suggestTextColor(parseColor('#666'), parseColor('#333'));
  assert.ok(relativeLuminance(lighter.rgb) > relativeLuminance([102, 102, 102]));
  const darker = suggestTextColor(parseColor('#999'), parseColor('#ccc'));
  assert.ok(relativeLuminance(darker.rgb) < relativeLuminance([153, 153, 153]));
  // Alpha is kept, and counted: this half-transparent grey needs to go darker than #767676.
  const faint = suggestTextColor(parseColor('rgb(119 119 119 / 0.8)'), white);
  assert.equal(faint.alpha, 0.8);
  assert.ok(contrastOf(faint, white) >= 4.5);
  assert.ok(faint.rgb[0] < 118);
  // Text this faint cannot pass whatever its lightness.
  assert.equal(suggestTextColor(parseColor('rgb(119 119 119 / 0.2)'), white), null);
});

test('readableOn picks black or white, and the label always passes AA', () => {
  assert.equal(readableOn([255, 255, 255]), '#000000');
  assert.equal(readableOn([0, 0, 0]), '#ffffff');
  assert.equal(readableOn([255, 255, 0]), '#000000');
  assert.equal(readableOn([0, 0, 255]), '#ffffff');
  for (const rgb of sampleColors()) {
    const label = rgbOf(readableOn(rgb));
    const other = label[0] === 0 ? [255, 255, 255] : [0, 0, 0];
    const ratio = contrastRatio(label, rgb);
    assert.ok(ratio >= 4.5, `${toHex(rgb)}: ${ratio}`);
    assert.ok(ratio >= contrastRatio(other, rgb));
  }
});

test('tints and shades: nine steps, light to dark, the color itself among them', () => {
  const next = random(31);
  const bases = [[29, 63, 208], [255, 0, 0], [0, 0, 0], [255, 255, 255], [128, 128, 128], [255, 255, 0], [1, 2, 3], [250, 251, 252]];
  for (let i = 0; i < 300; i += 1) bases.push([Math.floor(next() * 256), Math.floor(next() * 256), Math.floor(next() * 256)]);
  for (const base of bases) {
    const steps = tintsAndShades(base);
    const hex = toHex(base);
    assert.equal(steps.length, 9);
    assert.equal(steps.filter((s) => s.base).length, 1, `${hex} appears once`);
    assert.equal(steps.find((s) => s.base).hex, hex);
    for (const step of steps) {
      assert.match(step.hex, /^#[0-9a-f]{6}$/);
      assert.equal(toHex(step.rgb), step.hex);
    }
    // Lightest first: OKLCH lightness never goes up along the row.
    const lightness = steps.map((s) => rgbToOklch(s.rgb)[0]);
    for (let i = 1; i < 9; i += 1) assert.ok(lightness[i] <= lightness[i - 1] + 0.004, `${hex}: step ${i} is lighter than step ${i - 1}`);
    assert.ok(lightness[0] > 0.9 && lightness[8] < 0.3, `${hex}: spans light to dark`);
    // Same hue family wherever there is enough chroma to tell.
    const [, baseChroma, baseHue] = rgbToOklch(base);
    if (baseChroma > 0.05) {
      for (const step of steps) {
        const [, chroma, hue] = rgbToOklch(step.rgb);
        if (chroma > 0.04) assert.ok(Math.abs(((hue - baseHue + 540) % 360) - 180) < 8, `${hex}: ${step.hex} drifted in hue`);
      }
    }
  }
  assert.deepEqual(
    tintsAndShades([128, 128, 128]).map((s) => new Set(s.rgb).size),
    Array(9).fill(1),
    'tints of grey are grey',
  );
});

test('harmonies turn the hue: complementary, analogous, triadic', () => {
  assert.deepEqual(harmonies([255, 0, 0]), {
    complementary: ['#ff0000', '#00ffff'],
    analogous: ['#ff0080', '#ff0000', '#ff8000'],
    triadic: ['#ff0000', '#00ff00', '#0000ff'],
  });
  assert.deepEqual(harmonies([0, 0, 255]).complementary, ['#0000ff', '#ffff00']);
  assert.deepEqual(harmonies([255, 255, 0]).triadic, ['#ffff00', '#00ffff', '#ff00ff']);
  // #996633 is hsl(30 50% 40%): its complement is hsl(210 50% 40%) = #336699.
  assert.deepEqual(harmonies([153, 102, 51]).complementary, ['#996633', '#336699']);
  assert.deepEqual(harmonies([153, 102, 51]).analogous, ['#993333', '#996633', '#999933']);
  // Grey has no hue to turn.
  assert.deepEqual(harmonies([128, 128, 128]).triadic, ['#808080', '#808080', '#808080']);
});

test('nearestNamed finds the exact name, or the closest one', () => {
  for (const [name, hex] of NAMED_COLORS) {
    const found = nearestNamed(rgbOf(hex));
    assert.equal(found.exact, true, name);
    assert.equal(found.hex, hex, name);
    assert.equal(NAMED_COLORS.get(found.name), hex);
  }
  assert.equal(nearestNamed([255, 0, 0]).name, 'red');
  assert.equal(nearestNamed([0, 255, 255]).name, 'cyan');
  assert.equal(nearestNamed([255, 0, 255]).name, 'magenta');
  assert.equal(nearestNamed([128, 128, 128]).name, 'gray');
  assert.deepEqual(nearestNamed([254, 1, 1]), { name: 'red', hex: '#ff0000', exact: false });
  assert.deepEqual(nearestNamed([1, 1, 1]), { name: 'black', hex: '#000000', exact: false });
  assert.deepEqual(nearestNamed([250, 250, 250]).exact, false);
  assert.equal(nearestNamed([65, 105, 226]).name, 'royalblue');
});

test('conversions agree with a second implementation over a grid, the gamut edges and every grey', () => {
  // Written here, not borrowed from the tool: HSL from the CSS Color 4 sample
  // code, OKLab with Björn Ottosson's published linear-sRGB -> LMS matrix (the
  // tool goes through XYZ with the CSS Color 4 matrices instead), luminance
  // from WCAG 2.x.
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const oklab = (rgb) => {
    const [r, g, b] = rgb.map((v) => lin(v / 255));
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const hsl = (rgb) => {
    const [r, g, b] = rgb.map((v) => v / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    const light = (max + min) / 2;
    let hue = NaN;
    let sat = 0;
    if (d !== 0) {
      sat = light === 0 || light === 1 ? 0 : (max - light) / Math.min(light, 1 - light);
      if (max === r) hue = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) hue = (b - r) / d + 2;
      else hue = (r - g) / d + 4;
      hue *= 60;
    }
    return [hue, sat * 100, light * 100];
  };
  const luminance = (rgb) => 0.2126 * lin(rgb[0] / 255) + 0.7152 * lin(rgb[1] / 255) + 0.0722 * lin(rgb[2] / 255);
  const turn = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

  const grid = [];
  for (let r = 0; r <= 255; r += 15) for (let g = 0; g <= 255; g += 15) for (let b = 0; b <= 255; b += 15) grid.push([r, g, b]);
  for (const a of [0, 255]) for (const c of [0, 255]) for (let v = 0; v < 256; v += 1) grid.push([a, c, v], [a, v, c], [v, a, c]);
  for (let v = 0; v < 256; v += 1) grid.push([v, v, v]);
  for (const rgb of grid) {
    const label = toHex(rgb);
    const [hue, sat, light] = hsl(rgb);
    const tool = rgbToHsl(rgb);
    near(tool[1], sat, 1e-9, `${label} saturation`);
    near(tool[2], light, 1e-9, `${label} lightness`);
    if (sat > 0) assert.ok(turn(tool[0], hue) < 1e-9, `${label} hue ${tool[0]} vs ${hue}`);
    nearAll(rgbToOklab(rgb), oklab(rgb), 1e-6, `${label} OKLab`);
    near(relativeLuminance(rgb), luminance(rgb), 1e-15, `${label} luminance`);
    const ratio = (Math.max(luminance(rgb), 1) + 0.05) / (Math.min(luminance(rgb), 1) + 0.05);
    near(contrastRatio(rgb, [255, 255, 255]), ratio, 1e-12, `${label} on white`);
    if (rgb[0] === rgb[1] && rgb[1] === rgb[2]) {
      assert.equal(rgbToHsl(rgb)[1], 0, `${label} grey has no saturation`);
      assert.equal(rgbToHsv(rgb)[1], 0, `${label} grey has no HSV saturation`);
      assert.ok(rgbToOklch(rgb)[1] < 1e-6, `${label} grey has no chroma`);
    }
  }
});

test('typed the way people type: decimal commas, other scripts, invisible marks, absurd and huge input', () => {
  const as = (format, text) => {
    const color = parseAs(format, text);
    return color ? toHex(color.rgb, color.alpha) : null;
  };
  // A decimal comma means the same as a decimal point. These used to give a
  // different color without a word: "229 76,5% 46%" was read as four values.
  assert.equal(as('hsl', '229 76,5% 46%'), hexOf('hsl(229 76.5% 46%)'));
  assert.equal(as('hsl', '229 76,5 46'), hexOf('hsl(229 76.5% 46%)'));
  assert.equal(as('hsl', 'hsl(229,5 76% 46%)'), hexOf('hsl(229.5 76% 46%)'));
  assert.equal(as('oklch', '0,45 0,22 266'), hexOf('oklch(0.45 0.22 266)'));
  assert.equal(as('oklch', '0.45 0,22 266'), hexOf('oklch(0.45 0.22 266)'));
  assert.equal(as('hsv', '200 50,5 50'), hexOf('hsv(200 50.5% 50%)'));
  assert.equal(as('cmyk', '86,1 70 0 18'), hexOf('cmyk(86.1% 70% 0% 18%)'));
  assert.equal(as('rgb', '29 63 208 / 0,5'), '#1d3fd080');
  assert.equal(as('rgb', 'rgba(29, 63, 208, 0,5)'), '#1d3fd080');
  assert.equal(as('hsl', '229, 76,5%, 46,5%'), hexOf('hsl(229 76.5% 46.5%)'));
  // Where a comma could mean either, nothing is read: an error beats a wrong color.
  assert.equal(as('hsl', '229, 76,5%, 46%'), null);
  assert.equal(as('rgb', '10,20, 30, 1'), null);
  // Commas between values work as before.
  for (const text of ['29,63,208', '29, 63, 208', '29 , 63 , 208', '29,63, 208', 'rgb(29,63,208)']) assert.equal(as('rgb', text), '#1d3fd0', text);
  assert.equal(as('rgb', 'rgba(29,63,208,.5)'), '#1d3fd080');
  assert.equal(as('rgb', 'rgba(29,63,208,1)'), '#1d3fd0');
  // Arabic-Indic and Persian digits with the Arabic decimal separator, full-width forms.
  assert.equal(as('oklch', '٠٫٤٥ ٠٫٢٢ ٢٦٦'), hexOf('oklch(0.45 0.22 266)'));
  assert.equal(as('oklch', '۰٫۴۵ ۰٫۲۲ ۲۶۶'), hexOf('oklch(0.45 0.22 266)'));
  assert.equal(as('oklch', '０．４５ ０．２２ ２６６'), hexOf('oklch(0.45 0.22 266)'));
  assert.equal(as('hsl', '٢٢٩ ٧٦٪ ٤٦٪'), '#1c3dce');
  // A code copied out of a sentence brings invisible direction marks with it
  // (from this tool's own Arabic page, too).
  for (const text of ['\u2066#1d3fd0\u2069', '\u200e#1d3fd0', '#1d3fd0\u200f', '\ufeff#1d3fd0', '#1d3fd0\u200b', '\u061c#1d3fd0', '\u2066rgb(29\u00a063\u00a0208)\u2069']) {
    assert.equal(hexOf(text), '#1d3fd0', JSON.stringify(text));
  }
  // An absurd chroma is still brought into sRGB at its hue, not turned grey.
  const vivid = parseColor('oklch(0.6 1e308 140)');
  assert.deepEqual(vivid.rgb.map(to8), parseColor('oklch(0.6 0.5 140)').rgb.map(to8));
  assert.ok(rgbToOklch(vivid.rgb)[1] > 0.1, 'still vivid');
  // Emoji and pasted pages are not colors, and are turned down at once.
  for (const text of ['😀', '#😀😀😀', 'rgb(😀 1 2)', 'x'.repeat(10000), `${' ;'.repeat(5000)}x`, `${';'.repeat(20000)}x`]) {
    const start = performance.now();
    assert.equal(parseAs('hex', text), null);
    assert.equal(parseAs('hsl', text), null);
    assert.ok(performance.now() - start < 40, `${text.slice(0, 10)}… took ${performance.now() - start} ms`);
  }
});

test('strings: ten languages, the same keys, nothing left in English', () => {
  const keys = Object.keys(strings.en);
  assert.ok(!keys.includes('comingSoon'));
  for (const lang of LANG_CODES) {
    assert.deepEqual(Object.keys(strings[lang]).sort(), [...keys].sort(), lang);
    for (const key of keys) assert.ok(strings[lang][key].trim(), `${lang}.${key}`);
    assert.ok(strings[lang].keywords.split(',').length >= 8, `${lang} keywords`);
  }
  // Notation names are code and stay as they are; every sentence must be translated.
  const sentences = keys.filter((k) => /^(description|colorHint|cmykNote|err|gamutNote|sample|largeNote|alphaNote|suggest|paletteHint|formatsTitle|tintsTitle|nearestName)/.test(k));
  assert.ok(sentences.length >= 20);
  for (const lang of LANG_CODES.filter((l) => l !== 'en')) {
    for (const key of sentences) assert.notEqual(strings[lang][key], strings.en[key], `${lang}.${key} is still English`);
  }
});

// --------------------------------------------------------------- browser ----

const BIDI = /[\u200e\u200f\u061c\u2066-\u2069]/g;
const clean = (text) => text.replace(BIDI, '').replace(/[\u00a0\u202f]/g, ' ').trim();
const inView = (view, selector) => `${T} [data-view="${view}"] ${selector}`;
const box = (key, view = 'convert') => inView(view, `[data-field="${key}"]`);
const out = (key) => `${T} [data-out="${key}"]`;
const slider = (key) => `${T} [data-slider="${key}"]`;
const showView = (page, view) => page.locator(`${T} .segmented__input[value="${view}"] + label`).click();
const text = async (page, selector) => clean(await page.locator(selector).innerText());
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const errorOf = (page, selector) =>
  page.locator(selector).evaluate((el) => {
    const p = document.getElementById(`${el.id}-error`);
    return { invalid: el.getAttribute('aria-invalid') === 'true', shown: !p.hidden, text: p.textContent, described: (el.getAttribute('aria-describedby') || '').split(' ').includes(p.id) };
  });
const GARBAGE = /NaN|Infinity|undefined|\bnull\b|\[object|Invalid/;

test('Chromium agrees: the 148 names, and what the parser makes of CSS it is given', async () => {
  const site = await open();
  try {
    await site.goto(ID);
    // The browser's own CSS engine is the independent answer here. The tool
    // itself never asks the DOM what a color means.
    const paint = (list) =>
      site.page.evaluate((colors) => {
        const canvas = document.createElement('canvas');
        canvas.width = 1;
        canvas.height = 1;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        return colors.map((color) => {
          ctx.clearRect(0, 0, 1, 1);
          ctx.fillStyle = '#010203';
          ctx.fillStyle = color; // an invalid color leaves the marker in place
          ctx.fillRect(0, 0, 1, 1);
          return [...ctx.getImageData(0, 0, 1, 1).data];
        });
      }, list);

    const names = [...NAMED_COLORS.keys()];
    const painted = await paint(names);
    names.forEach((name, i) => assert.equal(toHex(painted[i].slice(0, 3)), NAMED_COLORS.get(name), name));

    const next = random(555);
    const pick = (n) => Math.floor(next() * n);
    const samples = [];
    for (let i = 0; i < 250; i += 1) {
      samples.push(`hsl(${pick(360)} ${pick(101)}% ${pick(101)}%)`);
      samples.push(`hsl(${pick(360)}, ${pick(101)}%, ${pick(101)}%)`);
      samples.push(`rgb(${pick(101)}% ${pick(101)}% ${pick(101)}%)`);
      samples.push(`hwb(${pick(360)} ${pick(51)}% ${pick(51)}%)`);
      samples.push(`rgb(${pick(256)}, ${pick(256)}, ${pick(256)})`);
    }
    // OKLCH colors that are inside sRGB (outside it, browsers clip rather than map).
    while (samples.length < 1500) {
      const lch = [0.15 + next() * 0.8, next() * 0.12, next() * 360];
      if (oklchInGamut([lch[0], lch[1] + 0.02, lch[2]])) samples.push(`oklch(${lch[0].toFixed(4)} ${lch[1].toFixed(4)} ${lch[2].toFixed(2)})`);
    }
    const theirs = await paint(samples);
    let exact = 0;
    samples.forEach((sample, i) => {
      const mine = parseColor(sample).rgb.map(to8);
      assert.equal(theirs[i][3], 255, `${sample} was understood by the browser`);
      // Browsers work in 32-bit floats, so a channel sitting on a rounding edge may land one step away.
      mine.forEach((v, c) => assert.ok(Math.abs(v - theirs[i][c]) <= 1, `${sample}: ${mine} vs ${theirs[i].slice(0, 3)}`));
      if (mine.every((v, c) => v === theirs[i][c])) exact += 1;
    });
    assert.ok(exact / samples.length > 0.97, `${exact} of ${samples.length} match exactly`);

    // What the Copy buttons give is CSS the browser accepts, and it paints the same color.
    const colors = sampleColors().filter((_, i) => i % 23 === 0);
    for (const format of ['hex', 'rgb', 'hsl', 'oklch']) {
      const texts = colors.map((rgb) => formatColor(format, { rgb, alpha: 1 }));
      const supported = await site.page.evaluate((list) => list.every((value) => CSS.supports('color', value)), texts);
      assert.ok(supported, `${format} output is valid CSS`);
      const shown = await paint(texts);
      // HEX, RGB and HSL must paint exactly. Chromium's own OKLCH conversion
      // runs in single precision and can land one step away in a dark channel
      // of a vivid color (the numbers here agree with the CSS reference maths).
      const slack = format === 'oklch' ? 1 : 0;
      let same = 0;
      colors.forEach((rgb, i) => {
        rgb.forEach((v, c) => assert.ok(Math.abs(v - shown[i][c]) <= slack, `${texts[i]} paints ${shown[i].slice(0, 3)}, not ${rgb}`));
        if (rgb.every((v, c) => v === shown[i][c])) same += 1;
      });
      assert.ok(same / colors.length > 0.97, `${format}: ${same} of ${colors.length} paint exactly`);
    }
    for (const value of ['rgb(29 63 208 / 0.5)', 'hsl(228.6 75.5% 46.5% / 0.5)', 'oklch(0.455 0.224 266 / 0.5)', '#1d3fd080']) {
      assert.ok(await site.page.evaluate((v) => CSS.supports('color', v), value), value);
    }
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('convert: one color in every notation, editable from any of them', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.goto(ID);
    // The starting color.
    assert.equal(await text(page, out('hex')), '#1d3fd0');
    assert.equal(await page.inputValue(box('main-hex')), '#1d3fd0');
    assert.equal(await page.inputValue(box('main-rgb')), 'rgb(29 63 208)');
    assert.equal(await page.inputValue(box('main-hsl')), 'hsl(228.6 75.5% 46.5%)');
    assert.equal(await page.inputValue(box('main-hsv')), 'hsv(228.6 86.1% 81.6%)');
    assert.equal(await page.inputValue(box('main-cmyk')), 'cmyk(86% 70% 0% 18%)');
    assert.equal(await page.inputValue(box('main-oklch')), 'oklch(0.455 0.224 266)');
    assert.equal(await page.inputValue(box('main-picker')), '#1d3fd0');
    assert.equal(await page.inputValue(slider('hue')), '229');
    assert.equal(await page.inputValue(slider('sat')), '76');
    assert.equal(await page.inputValue(slider('light')), '46');
    assert.equal(await page.inputValue(slider('alpha')), '100');

    // The big swatch is set from script (no style attribute in markup, so the CSP is happy).
    const swatch = () => page.locator(`${T} .cc-swatch__fill`).evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(await swatch(), 'rgb(29, 63, 208)');

    // A CSS name.
    await page.fill(box('main-hex'), 'Teal');
    assert.equal(await text(page, out('hex')), '#008080');
    assert.equal(await page.inputValue(box('main-rgb')), 'rgb(0 128 128)');
    assert.equal(await page.inputValue(box('main-hsl')), 'hsl(180 100% 25.1%)');
    assert.equal(await page.inputValue(box('main-cmyk')), 'cmyk(100% 0% 0% 50%)');
    assert.equal(await page.inputValue(box('main-picker')), '#008080');
    assert.equal(await swatch(), 'rgb(0, 128, 128)');
    assert.equal(await text(page, out('name')), 'teal');
    assert.equal(await text(page, out('name-hex')), '');
    // The box being typed in is left alone and keeps the focus…
    assert.equal(await page.inputValue(box('main-hex')), 'Teal');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.field), 'main-hex');
    // …and is tidied up once the person leaves it.
    await page.locator(box('main-hex')).blur();
    assert.equal(await page.inputValue(box('main-hex')), '#008080');

    // Pasted CSS, old and new syntax.
    for (const [typed, hex] of [
      ['rgba(29, 63, 208, 1)', '#1d3fd0'],
      ['hsl(120, 100%, 25%)', '#008000'],
      ['hsl(120 100% 50%)', '#00ff00'],
      ['rgb(100% 0% 0%)', '#ff0000'],
      ['#abc', '#aabbcc'],
      ['abc', '#aabbcc'],
      ['oklch(0.627955 0.257683 29.2339)', '#ff0000'],
      ['background: #1d3fd0;', '#1d3fd0'],
    ]) {
      await page.fill(box('main-hex'), typed);
      assert.equal(await text(page, out('hex')), hex, typed);
    }

    // Each notation's own box, with just its numbers.
    await page.fill(box('main-rgb'), '255, 0, 0');
    assert.equal(await text(page, out('hex')), '#ff0000');
    assert.equal(await page.inputValue(box('main-hex')), '#ff0000');
    assert.equal(await page.inputValue(box('main-rgb')), '255, 0, 0');
    assert.equal(await page.inputValue(box('main-hsl')), 'hsl(0 100% 50%)');
    assert.equal(await page.inputValue(box('main-oklch')), 'oklch(0.628 0.2577 29.23)');
    assert.equal(await text(page, out('name')), 'red');
    await page.keyboard.press('Enter');
    assert.equal(await page.inputValue(box('main-rgb')), 'rgb(255 0 0)');

    await page.fill(box('main-hsl'), '229, 76, 46');
    assert.equal(await text(page, out('hex')), '#1c3dce');
    assert.equal(await page.inputValue(box('main-hsl')), '229, 76, 46');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.field), 'main-hsl');
    assert.equal(await page.inputValue(box('main-rgb')), 'rgb(28 61 206)');
    assert.equal(await page.inputValue(slider('hue')), '229');
    assert.equal(await page.inputValue(slider('sat')), '76');
    assert.equal(await page.inputValue(slider('light')), '46');
    await page.locator(box('main-hsl')).blur();
    assert.equal(await page.inputValue(box('main-hsl')), 'hsl(229 76% 46%)');

    await page.fill(box('main-hsv'), '200 50 50');
    assert.equal(await text(page, out('hex')), '#406a80');
    await page.fill(box('main-cmyk'), '0 100 100 0');
    assert.equal(await text(page, out('hex')), '#ff0000');
    await page.fill(box('main-oklch'), '1 0 0');
    assert.equal(await text(page, out('hex')), '#ffffff');
    assert.equal(await text(page, out('name')), 'white');
    await page.fill(box('main-oklch'), 'oklch(0.7 0.15 150)');
    assert.equal(await text(page, out('hex')), toHex(oklchToRgb([0.7, 0.15, 150])));
    await page.locator(box('main-oklch')).blur();
    assert.equal(await page.inputValue(box('main-oklch')), 'oklch(0.7 0.15 150)');

    // Not a named color: the nearest one is offered, with its own code.
    await page.fill(box('main-hex'), '#fe0101');
    assert.equal(await text(page, out('name')), 'red');
    assert.equal(await text(page, out('name-hex')), '#ff0000');

    // Screen readers get one line once things settle.
    await page.waitForFunction((sel) => document.querySelector(sel).textContent.includes('#fe0101'), `${T} p.visually-hidden[role="status"]`);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('convert: a wrong value is flagged on its own box and the color stays', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.goto(ID);
    await page.fill(box('main-hex'), '#ff8000');

    // Half-typed input is not complained about straight away…
    await page.fill(box('main-rgb'), '255, 12');
    assert.deepEqual(await errorOf(page, box('main-rgb')), { invalid: false, shown: false, text: '', described: false });
    // …only once typing pauses.
    await page.waitForFunction((sel) => document.querySelector(sel).getAttribute('aria-invalid') === 'true', box('main-rgb'));
    const rgbError = await errorOf(page, box('main-rgb'));
    assert.equal(rgbError.shown, true);
    assert.equal(rgbError.described, true);
    assert.equal(clean(rgbError.text), 'RGB needs three numbers from 0 to 255, such as 29, 63, 208.');
    // The color is still the last valid one, everywhere.
    assert.equal(await text(page, out('hex')), '#ff8000');
    assert.equal(await page.inputValue(box('main-hex')), '#ff8000');
    assert.equal(await page.inputValue(box('main-hsl')), 'hsl(30.1 100% 50%)');
    assert.equal(await page.inputValue(box('main-rgb')), '255, 12');
    // No other box is marked.
    assert.equal(await page.locator(`${T} [aria-invalid="true"]`).count(), 1);
    assert.equal(await page.locator(`${T} p.error:visible`).count(), 1);

    // Leaving the box keeps the text and the message so it can be fixed.
    await page.locator(box('main-rgb')).blur();
    assert.equal(await page.inputValue(box('main-rgb')), '255, 12');
    assert.equal((await errorOf(page, box('main-rgb'))).shown, true);
    // Finishing the value clears it at once.
    await page.fill(box('main-rgb'), '255, 12, 0');
    assert.deepEqual(await errorOf(page, box('main-rgb')), { invalid: false, shown: false, text: '', described: false });
    assert.equal(await text(page, out('hex')), '#ff0c00');

    // On blur the complaint is immediate.
    await page.fill(box('main-hsl'), 'hsl(12');
    await page.locator(box('main-hsl')).blur();
    const hslError = await errorOf(page, box('main-hsl'));
    assert.equal(hslError.invalid, true);
    assert.equal(clean(hslError.text), 'HSL needs a hue from 0 to 360 and two percentages, such as 229, 76%, 46%.');
    assert.equal(await text(page, out('hex')), '#ff0c00');
    // Changing the color somewhere else replaces the abandoned text.
    await page.fill(box('main-hex'), 'navy');
    assert.equal(await page.inputValue(box('main-hsl')), 'hsl(240 100% 25.1%)');
    assert.equal((await errorOf(page, box('main-hsl'))).invalid, false);

    // Every box has its own message, with an example that really works.
    const expected = {
      'main-hex': /^That is not a color this tool can read\. Try #1d3fd0, teal or rgb\(29 63 208\)\.$/,
      'main-hsv': /^HSV needs .* such as 229, 86%, 82%\.$/,
      'main-cmyk': /^CMYK needs four percentages, such as 86%, 70%, 0%, 18%\.$/,
      'main-oklch': /^OKLCH needs .* such as 0\.45 0\.22 266\.$/,
    };
    for (const [key, pattern] of Object.entries(expected)) {
      await page.fill(box(key), 'zzz');
      await page.locator(box(key)).blur();
      const state = await errorOf(page, box(key));
      assert.equal(state.invalid, true, key);
      assert.match(clean(state.text), pattern);
      assert.equal(await text(page, out('hex')), '#000080', `${key} left the color alone`);
      await page.fill(box(key), '');
    }
    for (const [format, example] of [
      ['rgb', '29, 63, 208'],
      ['hsl', '229, 76%, 46%'],
      ['hsv', '229, 86%, 82%'],
      ['cmyk', '86%, 70%, 0%, 18%'],
      ['oklch', '0.45 0.22 266'],
    ]) {
      assert.ok(parseAs(format, example), `${format} example parses`);
    }

    // An empty box is not an error: nothing changes, and it refills on leaving.
    await page.fill(box('main-rgb'), '');
    await page.waitForTimeout(900);
    assert.deepEqual(await errorOf(page, box('main-rgb')), { invalid: false, shown: false, text: '', described: false });
    assert.equal(await text(page, out('hex')), '#000080');
    await page.locator(box('main-rgb')).blur();
    assert.equal(await page.inputValue(box('main-rgb')), 'rgb(0 0 128)');
    assert.equal(await page.locator(`${T} [aria-invalid="true"]`).count(), 0);

    // An OKLCH color no sRGB screen can show: used, but said so.
    await page.fill(box('main-oklch'), 'oklch(0.7 0.4 150)');
    assert.equal(await page.locator(`${box('main-oklch')} ~ p.field__hint`).isVisible(), true);
    assert.equal(await text(page, out('hex')), toHex(oklchToRgb([0.7, 0.4, 150])));
    assert.equal((await errorOf(page, box('main-oklch'))).invalid, false);
    await page.fill(box('main-oklch'), 'oklch(0.7 0.1 150)');
    assert.equal(await page.locator(`${box('main-oklch')} ~ p.field__hint`).isVisible(), false);

    assert.doesNotMatch(await page.locator(T).innerText(), GARBAGE);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('convert: the picker and the sliders stay in step with the text', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.goto(ID);
    await page.fill(box('main-picker'), '#ff0000');
    assert.equal(await text(page, out('hex')), '#ff0000');
    assert.equal(await page.inputValue(box('main-hex')), '#ff0000');
    assert.equal(await page.inputValue(slider('hue')), '0');
    assert.equal(await page.inputValue(slider('sat')), '100');
    assert.equal(await page.inputValue(slider('light')), '50');

    await page.fill(slider('hue'), '120');
    assert.equal(await text(page, out('hex')), '#00ff00');
    assert.equal(await page.inputValue(box('main-picker')), '#00ff00');
    assert.equal(await page.inputValue(box('main-hsl')), 'hsl(120 100% 50%)');
    assert.equal(await page.locator(slider('hue')).getAttribute('aria-valuetext'), '120°');

    // Down to grey and back: the hue is remembered.
    await page.fill(slider('sat'), '0');
    assert.equal(await text(page, out('hex')), '#808080');
    assert.equal(await page.inputValue(slider('hue')), '120');
    assert.equal(await page.inputValue(box('main-hsl')), 'hsl(120 0% 50%)');
    await page.fill(slider('sat'), '100');
    assert.equal(await text(page, out('hex')), '#00ff00');
    // Down to black and back: hue and saturation are remembered.
    await page.fill(slider('light'), '0');
    assert.equal(await text(page, out('hex')), '#000000');
    assert.equal(await page.inputValue(slider('hue')), '120');
    assert.equal(await page.inputValue(slider('sat')), '100');
    await page.fill(slider('light'), '25');
    assert.equal(await text(page, out('hex')), '#008000');
    assert.equal(await text(page, out('name')), 'green');
    assert.equal(await page.locator(slider('light')).getAttribute('aria-valuetext'), '25%');

    // Opacity.
    await page.fill(slider('alpha'), '50');
    assert.equal(await text(page, out('hex')), '#00800080');
    assert.equal(await page.inputValue(box('main-hex')), '#00800080');
    assert.equal(await page.inputValue(box('main-rgb')), 'rgb(0 128 0 / 0.5)');
    assert.equal(await page.inputValue(box('main-hsl')), 'hsl(120 100% 25% / 0.5)');
    assert.equal(await page.inputValue(box('main-cmyk')), 'cmyk(100% 0% 100% 50%)');
    assert.equal(await page.locator(`${T} .cc-swatch__fill`).evaluate((el) => getComputedStyle(el).backgroundColor), 'rgba(0, 128, 0, 0.5)');
    // The picker has no alpha: choosing there keeps the opacity. So does CMYK.
    await page.fill(box('main-picker'), '#336699');
    assert.equal(await text(page, out('hex')), '#33669980');
    await page.fill(box('main-cmyk'), '0 100 100 0');
    assert.equal(await text(page, out('hex')), '#ff000080');
    assert.equal(await page.inputValue(slider('alpha')), '50');
    // Typing an opaque color makes it opaque; typing alpha moves the slider.
    await page.fill(box('main-hex'), '#336699');
    assert.equal(await page.inputValue(slider('alpha')), '100');
    await page.fill(box('main-rgb'), 'rgb(51 102 153 / 25%)');
    assert.equal(await page.inputValue(slider('alpha')), '25');
    assert.equal(await text(page, out('hex')), '#33669940');

    // Keyboard on a slider.
    await page.fill(box('main-hex'), '#ff0000');
    await page.focus(slider('hue'));
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.inputValue(slider('hue')), '1');
    assert.equal(await page.inputValue(box('main-hsl')), 'hsl(1 100% 50%)');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('convert: every Copy button copies valid CSS for the current color', async () => {
  const site = await open({ contextOptions: { permissions: ['clipboard-read', 'clipboard-write'] } });
  const { page } = site;
  try {
    await site.goto(ID);
    const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
    // The confirmation appears once the clipboard has been written.
    const confirmed = async (action) => {
      await page.evaluate(() => {
        const toast = document.getElementById('toast');
        toast.dataset.visible = 'false';
        toast.textContent = '';
      });
      await action();
      await page.waitForFunction(() => document.getElementById('toast').dataset.visible === 'true' && document.getElementById('toast').textContent !== '');
      return page.evaluate(() => document.getElementById('toast').textContent);
    };
    const copy = async (name) => {
      assert.equal(await confirmed(() => page.getByRole('button', { name, exact: true }).click()), 'Copied');
      return clipboard();
    };
    assert.equal(await copy('Copy HEX'), '#1d3fd0');
    assert.equal(await copy('Copy RGB'), 'rgb(29 63 208)');
    assert.equal(await copy('Copy HSL'), 'hsl(228.6 75.5% 46.5%)');
    assert.equal(await copy('Copy HSV / HSB'), 'hsv(228.6 86.1% 81.6%)');
    assert.equal(await copy('Copy CMYK'), 'cmyk(86% 70% 0% 18%)');
    assert.equal(await copy('Copy OKLCH'), 'oklch(0.455 0.224 266)');
    assert.equal(await copy('Copy CSS name'), 'mediumblue');
    // It copies the color, not whatever is half typed in the box.
    await page.fill(box('main-rgb'), '255, 0, 0, 0.5');
    assert.equal(await copy('Copy RGB'), 'rgb(255 0 0 / 0.5)');
    assert.equal(await copy('Copy HEX'), '#ff000080');
    assert.equal(await copy('Copy HSL'), 'hsl(0 100% 50% / 0.5)');
    assert.equal(await copy('Copy CSS name'), 'red');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('contrast: ratio, the four WCAG levels, swap and a suggested fix', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.goto(ID);
    await showView(page, 'contrast');
    assert.equal(await page.locator(`${T} [data-view="convert"]`).isVisible(), false);
    const verdicts = () =>
      page.locator(`${T} [data-check]`).evaluateAll((els) => Object.fromEntries(els.map((el) => [el.dataset.check, { pass: el.dataset.pass === 'true', word: el.textContent, icon: Boolean(el.querySelector('svg')) }])));

    // Starts with the color from the converter on white.
    assert.equal(await page.inputValue(box('main-hex', 'contrast')), '#1d3fd0');
    assert.equal(await page.inputValue(box('second-hex', 'contrast')), '#ffffff');
    assert.equal(await text(page, out('ratio')), '7.85:1');

    await page.fill(box('main-hex', 'contrast'), '#777');
    await page.fill(box('second-hex', 'contrast'), 'white');
    assert.equal(await text(page, out('ratio')), '4.48:1');
    // Words and icons, not color alone.
    assert.deepEqual(await verdicts(), {
      aaNormal: { pass: false, word: 'Fail', icon: true },
      aaLarge: { pass: true, word: 'Pass', icon: true },
      aaaNormal: { pass: false, word: 'Fail', icon: true },
      aaaLarge: { pass: false, word: 'Fail', icon: true },
    });
    const rows = (await page.locator(`${T} .cc-check`).allInnerTexts()).map(clean).map((row) => row.replace(/\s+/g, ' '));
    assert.deepEqual(rows, ['AA, normal text at least 4.5:1 Fail', 'AA, large text at least 3:1 Pass', 'AAA, normal text at least 7:1 Fail', 'AAA, large text at least 4.5:1 Fail']);

    // The preview really is those two colors, at 24 px and 16 px.
    const preview = await page.locator(`${T} .cc-preview__fill`).evaluate((el) => ({
      color: getComputedStyle(el).color,
      background: getComputedStyle(el).backgroundColor,
      large: getComputedStyle(el.querySelector('.cc-preview__large')).fontSize,
      normal: getComputedStyle(el.querySelector('.cc-preview__normal')).fontSize,
      text: el.textContent,
    }));
    assert.deepEqual(preview, { color: 'rgb(119, 119, 119)', background: 'rgb(255, 255, 255)', large: '24px', normal: '16px', text: 'Large textNormal text looks like this. Is it easy to read?' });

    // Swap.
    await page.click(`${T} [data-action="swap"]`);
    assert.equal(await page.inputValue(box('main-hex', 'contrast')), '#ffffff');
    assert.equal(await page.inputValue(box('second-hex', 'contrast')), '#777777');
    assert.equal(await page.inputValue(box('second-picker', 'contrast')), '#777777');
    assert.equal(await text(page, out('ratio')), '4.48:1');
    await page.click(`${T} [data-action="swap"]`);
    assert.equal(await page.inputValue(box('main-hex', 'contrast')), '#777777');

    // Suggest: lightness is nudged until AA passes. #767676 is the known answer.
    assert.equal(await page.locator(`${T} [data-action="undo"]`).isVisible(), false);
    await page.click(`${T} [data-action="suggest"]`);
    assert.equal(await page.inputValue(box('main-hex', 'contrast')), '#767676');
    assert.equal(await text(page, out('ratio')), '4.54:1');
    assert.equal((await verdicts()).aaNormal.pass, true);
    assert.equal(await text(page, out('suggestion')), 'Text color changed from #777777 to #767676.');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.action), 'suggest');
    // Undo puts the old color back and hands the focus back.
    await page.click(`${T} [data-action="undo"]`);
    assert.equal(await page.inputValue(box('main-hex', 'contrast')), '#777777');
    assert.equal(await text(page, out('ratio')), '4.48:1');
    assert.equal(await page.locator(`${T} [data-action="undo"]`).isVisible(), false);
    assert.equal(await text(page, out('suggestion')), '');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.action), 'suggest');
    // Nothing to fix.
    await page.fill(box('main-hex', 'contrast'), 'black');
    assert.equal(await text(page, out('ratio')), '21:1');
    assert.equal(Object.values(await verdicts()).every((v) => v.pass && v.word === 'Pass'), true);
    await page.click(`${T} [data-action="suggest"]`);
    assert.equal(await text(page, out('suggestion')), 'These colors already pass AA for normal text.');
    assert.equal(await page.inputValue(box('main-hex', 'contrast')), '#000000');
    // A colored pair keeps its hue: a lighter blue for a dark background.
    await page.fill(box('main-hex', 'contrast'), '#1d3fd0');
    await page.fill(box('second-hex', 'contrast'), '#101b3b');
    assert.equal((await verdicts()).aaNormal.pass, false);
    await page.click(`${T} [data-action="suggest"]`);
    const fixed = parseColor(await page.inputValue(box('main-hex', 'contrast')));
    assert.ok(contrastRatio(fixed.rgb, [16, 27, 59]) >= 4.5);
    near(rgbToHsl(fixed.rgb)[0], 228.6, 1.5, 'hue kept');
    assert.ok(rgbToHsl(fixed.rgb)[2] > 46.5, 'went lighter');
    assert.equal((await verdicts()).aaNormal.pass, true);
    // Editing a color clears the note about the change.
    await page.fill(box('second-hex', 'contrast'), '#000');
    assert.equal(await text(page, out('suggestion')), '');

    // See-through text is measured as it looks on the background, and the note says so.
    assert.equal(await page.locator(out('alpha-note')).isVisible(), false);
    await page.fill(box('main-hex', 'contrast'), 'rgb(0 0 0 / 0.5)');
    await page.fill(box('second-hex', 'contrast'), '#fff');
    assert.equal(await text(page, out('ratio')), '3.95:1');
    assert.equal(await page.locator(out('alpha-note')).isVisible(), true);
    // Text too faint for any lightness to pass.
    await page.fill(box('main-hex', 'contrast'), 'rgb(119 119 119 / 0.2)');
    await page.click(`${T} [data-action="suggest"]`);
    assert.match(await text(page, out('suggestion')), /^No lighter or darker version/);
    assert.equal(await page.locator(`${T} [data-action="undo"]`).isVisible(), false);

    // A wrong value is flagged on its own box only.
    await page.fill(box('second-hex', 'contrast'), 'nope');
    await page.locator(box('second-hex', 'contrast')).blur();
    assert.equal((await errorOf(page, box('second-hex', 'contrast'))).invalid, true);
    assert.equal((await errorOf(page, box('main-hex', 'contrast'))).invalid, false);
    assert.equal(await text(page, out('ratio')), '1.27:1'); // (119 x 0.2 + 255 x 0.8 = 227.8) on white

    // The picker for the background.
    await page.fill(box('second-picker', 'contrast'), '#000000');
    assert.equal(await page.inputValue(box('second-hex', 'contrast')), '#000000');
    assert.equal((await errorOf(page, box('second-hex', 'contrast'))).invalid, false);

    await page.waitForFunction((sel) => /^Contrast ratio 1\.\d\d:1\. Fails AA for normal text\.$/.test(document.querySelector(sel).textContent), `${T} p.visually-hidden[role="status"]`);
    assert.doesNotMatch(await page.locator(T).innerText(), GARBAGE);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('palette: tints, shades and harmonies are buttons that copy their HEX', async () => {
  const site = await open({ contextOptions: { permissions: ['clipboard-read', 'clipboard-write'] } });
  const { page } = site;
  try {
    await site.goto(ID);
    await showView(page, 'palette');
    const chips = (group) =>
      page.locator(`${T} [data-chips="${group}"] button`).evaluateAll((els) =>
        els.map((el) => ({
          label: el.getAttribute('aria-label'),
          text: el.textContent,
          hex: el.dataset.hex,
          background: getComputedStyle(el).backgroundColor,
          color: getComputedStyle(el).color,
          current: el.getAttribute('aria-current'),
          inline: el.getAttribute('style'),
          codeDirection: getComputedStyle(el.firstElementChild).direction,
          height: el.getBoundingClientRect().height,
        })),
      );
    const channels = (css) => css.match(/\d+/g).slice(0, 3).map(Number);
    // Worked here rather than borrowed from the tool.
    const luminance = (rgb) => {
      const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

    for (const base of ['#1d3fd0', '#ffffff', '#000000', '#ffe066', '#7a7a7a']) {
      await page.fill(box('main-hex', 'palette'), base);
      const tints = await chips('tints');
      assert.equal(tints.length, 9);
      assert.equal(tints.filter((c) => c.current === 'true').length, 1);
      assert.equal(tints.find((c) => c.current === 'true').hex, base);
      const groups = { tints, complementary: await chips('complementary'), analogous: await chips('analogous'), triadic: await chips('triadic') };
      assert.deepEqual([groups.complementary.length, groups.analogous.length, groups.triadic.length], [2, 3, 3]);
      for (const [group, list] of Object.entries(groups)) {
        for (const chip of list) {
          assert.match(chip.hex, /^#[0-9a-f]{6}$/);
          assert.equal(chip.text, chip.hex);
          assert.equal(chip.label, `Copy ${chip.hex}`, 'the name says what is copied');
          assert.equal(toHex(channels(chip.background)), chip.hex, `${group}: painted with its own color`);
          assert.ok(ratio(channels(chip.color), channels(chip.background)) >= 4.5, `${group} ${chip.hex}: label is readable`);
          assert.equal(chip.codeDirection, 'ltr');
          assert.ok(chip.height >= 44, 'big enough to tap');
        }
      }
      assert.deepEqual(
        groups.tints.map((c) => c.hex),
        tintsAndShades(rgbOf(base)).map((s) => s.hex),
      );
    }

    await page.fill(box('main-hex', 'palette'), 'red');
    assert.deepEqual((await chips('complementary')).map((c) => c.hex), ['#ff0000', '#00ffff']);
    assert.deepEqual((await chips('analogous')).map((c) => c.hex), ['#ff0080', '#ff0000', '#ff8000']);
    assert.deepEqual((await chips('triadic')).map((c) => c.hex), ['#ff0000', '#00ff00', '#0000ff']);

    // Click and keyboard both copy.
    await page.getByRole('button', { name: 'Copy #00ffff' }).click();
    await page.waitForFunction(() => document.getElementById('toast').dataset.visible === 'true');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '#00ffff');
    await page.getByRole('button', { name: 'Copy #0000ff' }).focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => navigator.clipboard.readText().then((v) => v === '#0000ff'));

    // The picker works here too, and the other views follow.
    await page.fill(box('main-picker', 'palette'), '#996633');
    assert.deepEqual((await chips('complementary')).map((c) => c.hex), ['#996633', '#336699']);
    await showView(page, 'convert');
    assert.equal(await text(page, out('hex')), '#996633');
    assert.equal(await page.inputValue(box('main-hsl')), 'hsl(30 50% 40%)');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('markup: no style attributes in the source, labels on every control, codes left-to-right', async () => {
  const site = await open({ lang: 'ar', viewport: { width: 360, height: 740 } });
  const { page } = site;
  try {
    await site.goto(ID);
    assert.equal(await page.evaluate(() => document.documentElement.dir), 'rtl');
    for (const view of ['convert', 'contrast', 'palette']) {
      await showView(page, view);
      const report = await page.locator(`${T} [data-view="${view}"]`).evaluate((section) => {
        const visible = (el) => el.getClientRects().length > 0;
        const name = (el) => {
          if (el.getAttribute('aria-label')) return el.getAttribute('aria-label');
          const label = el.id && document.querySelector(`label[for="${el.id}"]`);
          return (label ? label.textContent : el.textContent).trim();
        };
        const controls = [...section.querySelectorAll('input, button, select, textarea')].filter(visible);
        return {
          unnamed: controls.filter((el) => !name(el)).map((el) => el.outerHTML.slice(0, 80)),
          small: controls.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => `${el.outerHTML.slice(0, 60)} ${el.getBoundingClientRect().height}`),
          notLtr: [...section.querySelectorAll('input[type="text"], .mono')].filter((el) => getComputedStyle(el).direction !== 'ltr').length,
          notMono: [...section.querySelectorAll('input[type="text"], .mono')].filter((el) => !/mono/i.test(getComputedStyle(el).fontFamily)).length,
          codes: section.querySelectorAll('input[type="text"], .mono').length,
        };
      });
      assert.deepEqual(report.unnamed, [], `${view}: controls without a name`);
      assert.deepEqual(report.small, [], `${view}: controls smaller than 44 px`);
      assert.equal(report.notLtr, 0, `${view}: every color code reads left to right`);
      assert.equal(report.notMono, 0, `${view}: every color code is monospace`);
      assert.ok(report.codes >= 2);
    }
    // The ratio and the big HEX read left to right inside the Arabic page.
    for (const key of ['hex', 'ratio']) assert.equal(await page.locator(out(key)).evaluate((el) => getComputedStyle(el).direction), 'ltr');
    // The tool's files never write markup or style attributes as text.
    const { readFile } = await import('node:fs/promises');
    const source = await readFile(new URL('../tools/color-converter/tool.js', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /innerHTML|insertAdjacentHTML|document\.write|setAttribute\(\s*['"]style|style=|getComputedStyle|parseFloat|type:\s*'number'/);
    // A CSP violation would show up here.
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('colors and view survive a language switch and a reload; bad saved data is ignored', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.goto(ID);
    await page.fill(box('main-hex'), 'hsl(30 50% 40% / 0.5)');
    await showView(page, 'contrast');
    await page.fill(box('second-hex', 'contrast'), '#0a0a0a');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('benri:color-converter:state'))), { main: '#99663380', second: '#0a0a0a', view: 'contrast' });

    await page.selectOption('#lang-select', 'ja');
    await page.waitForFunction(() => document.documentElement.lang === 'ja' && document.querySelector('#tool-color-converter [data-view="contrast"]'));
    assert.equal(await page.locator(`${T} [data-view="contrast"]`).isVisible(), true);
    assert.equal(await page.locator(`${T} .segmented__input[value="contrast"]`).isChecked(), true);
    assert.equal(await page.inputValue(box('main-hex', 'contrast')), '#99663380');
    assert.equal(await page.inputValue(box('second-hex', 'contrast')), '#0a0a0a');
    assert.equal(await text(page, `${T} [data-view="contrast"] label >> nth=0`), '文字の色');
    await showView(page, 'convert');
    assert.equal(await page.inputValue(box('main-hsl')), 'hsl(30 50% 40% / 0.5)');
    assert.equal(await page.inputValue(slider('alpha')), '50');
    assert.equal(await page.locator(slider('hue')).getAttribute('aria-valuetext'), '30°');

    await page.selectOption('#lang-select', 'ar');
    await page.waitForFunction(() => document.documentElement.lang === 'ar' && document.querySelector('#tool-color-converter [data-view="convert"]'));
    assert.equal(await page.locator(`${T} [data-view="convert"]`).isVisible(), true);
    assert.equal(await text(page, out('hex')), '#99663380');

    await page.reload();
    await page.waitForSelector(`${T} > *`);
    assert.equal(await text(page, out('hex')), '#99663380');
    await showView(page, 'contrast');
    assert.equal(await page.inputValue(box('second-hex', 'contrast')), '#0a0a0a');

    // Whatever is in storage, the tool opens.
    for (const junk of ['{"main":"nonsense","second":42,"view":"sideways"}', 'not json', '[]', 'null', '{"main":{"rgb":[1,2,3]}}']) {
      await page.evaluate((value) => localStorage.setItem('benri:color-converter:state', value), junk);
      await page.reload();
      await page.waitForSelector(`${T} > *`);
      assert.equal(await text(page, out('hex')), '#1d3fd0', junk);
      assert.equal(await page.locator(`${T} [data-view="convert"]`).isVisible(), true);
      await showView(page, 'contrast');
      assert.equal(await page.inputValue(box('second-hex', 'contrast')), '#ffffff');
    }
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('all ten languages: every view mounts clean and fits a 320 px phone', async () => {
  const site = await open({ viewport: { width: 320, height: 640 } });
  const { page } = site;
  try {
    const seen = new Set();
    for (const lang of LANG_CODES) {
      await page.goto('about:blank');
      await site.goto(ID, { lang });
      assert.equal(await page.evaluate(() => document.documentElement.lang.slice(0, 2)), lang);
      assert.equal(await text(page, '.tool-page__title'), strings[lang].name);
      seen.add(await text(page, `${T} .panel__title >> nth=0`));

      assert.ok((await sideways(page)) <= 0, `${lang}: convert scrolls sideways`);
      // The longest things this view can show: alpha everywhere, and every error at once.
      await page.fill(box('main-hex'), '#12345678');
      for (const format of ['rgb', 'hsl', 'hsv', 'cmyk', 'oklch']) {
        await page.fill(box(`main-${format}`), 'x');
        await page.locator(box(`main-${format}`)).blur();
      }
      await page.fill(box('main-hex'), 'x');
      await page.locator(box('main-hex')).blur();
      assert.equal(await page.locator(`${T} p.error:visible`).count(), 6, `${lang}: six messages`);
      assert.ok((await sideways(page)) <= 0, `${lang}: convert with errors scrolls sideways`);
      const messages = (await page.locator(`${T} p.error:visible`).allInnerTexts()).map(clean);
      for (const message of messages) assert.ok(message.length > 20 && !/\{|\}/.test(message), `${lang}: ${message}`);
      if (lang !== 'en') for (const message of messages) assert.doesNotMatch(message, /needs|such as|That is not/, `${lang}: message is translated`);
      await page.fill(box('main-oklch'), 'oklch(0.7 0.4 150 / 0.5)');
      assert.ok((await sideways(page)) <= 0, `${lang}: gamut note scrolls sideways`);

      await showView(page, 'contrast');
      assert.ok((await sideways(page)) <= 0, `${lang}: contrast scrolls sideways`);
      await page.fill(box('main-hex', 'contrast'), '#777777');
      await page.fill(box('second-hex', 'contrast'), '#ffffff');
      assert.match(await text(page, out('ratio')), /^4[.,]48:1$/, `${lang}: ratio`);
      await page.click(`${T} [data-action="suggest"]`);
      assert.match(await text(page, out('suggestion')), /#777777.*#767676/, `${lang}: suggestion names both colors`);
      assert.ok((await sideways(page)) <= 0, `${lang}: suggestion scrolls sideways`);
      await page.fill(box('main-hex', 'contrast'), 'rgb(119 119 119 / 0.2)');
      await page.click(`${T} [data-action="suggest"]`);
      await page.fill(box('second-hex', 'contrast'), 'x');
      await page.locator(box('second-hex', 'contrast')).blur();
      assert.ok((await sideways(page)) <= 0, `${lang}: contrast notes scroll sideways`);

      await showView(page, 'palette');
      assert.equal(await page.locator(`${T} .cc-chip`).count(), 17);
      assert.ok((await sideways(page)) <= 0, `${lang}: palette scrolls sideways`);

      // Nothing falls back to a raw key, an empty label or a broken number.
      for (const view of ['convert', 'contrast', 'palette']) {
        await showView(page, view);
        const labels = await page.locator(`${T} label:visible, ${T} button:visible, ${T} h2:visible, ${T} h3:visible, ${T} .note:visible, ${T} .field__hint:visible`).evaluateAll((els) => els.map((el) => el.getAttribute('aria-label') || el.textContent));
        assert.ok(labels.length > 5);
        for (const label of labels) assert.ok(label.trim() && !/^[a-z]+([A-Z][a-z]+)+$/.test(label.trim()), `${lang}/${view}: suspicious label ${JSON.stringify(label)}`);
        assert.doesNotMatch(await page.locator(T).innerText(), GARBAGE, `${lang}/${view}`);
      }
      await page.evaluate(() => localStorage.clear());
    }
    assert.equal(seen.size, LANG_CODES.length, 'each language has its own heading');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('right-to-left and dark: sliders, swatches and codes still line up', async () => {
  const site = await open({ lang: 'ar', viewport: { width: 360, height: 740 }, colorScheme: 'dark' });
  const { page } = site;
  try {
    await site.goto(ID);
    // The hue strip runs the same way as the slider beside it.
    const strip = await page.locator(`${slider('hue')}`).evaluate((el) => el.parentElement.querySelector('.cc-strip__fill').style.backgroundImage);
    assert.match(strip, /^linear-gradient\(to left, /);
    await page.fill(slider('hue'), '0');
    await page.fill(slider('sat'), '100');
    await page.fill(slider('light'), '50');
    assert.equal(await text(page, out('hex')), '#ff0000');
    // The page is dark, but the swatch and the preview show the real colors.
    assert.equal(await page.locator(`${T} .cc-swatch__fill`).evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(255, 0, 0)');
    await showView(page, 'contrast');
    assert.equal(await page.locator(`${T} .cc-preview__fill`).evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(255, 255, 255)');
    assert.equal(await text(page, out('ratio')), '4:1');
    assert.ok((await sideways(page)) <= 0);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

// ------------------------------------------------- regressions (review) ----

/** The error message element that belongs to a box. */
const errorFor = async (page, selector) => `#${await page.locator(selector).getAttribute('id')}-error`;

/** How many lines an element's text runs over. */
const linesOf = (page, selector) =>
  page.locator(selector).evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size;
  });

test('phones and text at 200 %: the HEX code stays in one piece and nothing scrolls sideways', async () => {
  const site = await open({ viewport: { width: 320, height: 700 } });
  const { page } = site;
  try {
    for (const [lang, zoom] of [...LANG_CODES.map((l) => [l, '100%']), ...LANG_CODES.map((l) => [l, '200%'])]) {
      await page.goto('about:blank');
      await site.goto(ID, { lang });
      await page.evaluate((z) => {
        document.documentElement.style.fontSize = z;
      }, zoom);
      // The longest code, beside a Copy button whose label is long in German or Hindi.
      await page.fill(box('main-hex'), '#12345678');
      await page.locator(box('main-hex')).blur();
      assert.equal(await linesOf(page, out('hex')), 1, `${lang} ${zoom}: #12345678 broke over lines`);
      assert.ok((await sideways(page)) <= 0, `${lang} ${zoom}: convert scrolls sideways`);
      // The picker leaves the box beside it room to show a code.
      const width = await page.locator(box('main-hex')).evaluate((el) => el.getBoundingClientRect().width);
      assert.ok(width >= 120, `${lang} ${zoom}: the color box is only ${width} px wide`);
      await showView(page, 'contrast');
      await page.fill(box('main-hex', 'contrast'), '#777');
      await page.fill(box('second-hex', 'contrast'), '#fff');
      await page.click(`${T} [data-action="suggest"]`);
      assert.ok((await sideways(page)) <= 0, `${lang} ${zoom}: contrast scrolls sideways`);
      await showView(page, 'palette');
      assert.ok((await sideways(page)) <= 0, `${lang} ${zoom}: palette scrolls sideways`);
      await page.evaluate(() => localStorage.clear());
    }
    // The swatch is sized, not positioned with inset (Safari before 14.1 has no inset).
    const { readFile } = await import('node:fs/promises');
    const css = await readFile(new URL('../tools/color-converter/tool.css', import.meta.url), 'utf8');
    assert.doesNotMatch(css, /(^|[\s;{])inset(-[a-z-]+)?\s*:/m);
    assert.doesNotMatch(css, /(^|[\s;{])(left|right|margin-left|margin-right|padding-left|padding-right)\s*:/m);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

/** What a browser from 2020–21 lacks: unit and list formatting, replaceChildren. */
function oldBrowser() {
  delete Intl.ListFormat;
  for (const proto of [Element.prototype, Document.prototype, DocumentFragment.prototype]) delete proto.replaceChildren;
  const NumberFormat = Intl.NumberFormat;
  Intl.NumberFormat = function (locales, options) {
    if (options && (options.style === 'unit' || options.unit)) throw new RangeError('style: unit is not supported');
    return new NumberFormat(locales, options);
  };
  Intl.NumberFormat.prototype = NumberFormat.prototype;
  Intl.NumberFormat.supportedLocalesOf = NumberFormat.supportedLocalesOf;
}

test('an older browser: the hue is in degrees, not "229 degree", and messages keep their language', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.context.addInitScript(oldBrowser);
    const lists = {
      en: 'Try #1d3fd0, teal or rgb(29 63 208).',
      ja: '#1d3fd0、teal、rgb(29 63 208) のように',
      ar: 'جرّب #1d3fd0 أو teal أو rgb(29 63 208).',
      de: 'Versuch es mit #1d3fd0, teal oder rgb(29 63 208).',
    };
    for (const lang of Object.keys(lists)) {
      await page.goto('about:blank');
      await site.goto(ID, { lang });
      assert.equal(await page.locator(slider('hue')).getAttribute('aria-valuetext'), '229°', lang);
      assert.equal(clean(await page.locator(`${T} .cc-slider__value >> nth=0`).innerText()), '229°', lang);
      await page.fill(box('main-hex'), 'zzz');
      await page.locator(box('main-hex')).blur();
      assert.ok(clean(await page.locator(await errorFor(page, box('main-hex'))).innerText()).includes(lists[lang]), lang);
      // Every view and button still works.
      await page.fill(box('main-hsl'), '120 50 50');
      await showView(page, 'contrast');
      await page.click(`${T} [data-action="swap"]`);
      await page.click(`${T} [data-action="suggest"]`);
      assert.match(await text(page, out('suggestion')), /#ffffff.*#3d3d3d/);
      await showView(page, 'palette');
      assert.equal(await page.locator(`${T} .cc-chip`).count(), 17);
      assert.doesNotMatch(await page.locator(T).innerText(), /degree|NaN|undefined/);
      await page.evaluate(() => localStorage.clear());
    }
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('a language switch keeps the exact color, the hue of a grey and what is half typed', async () => {
  const site = await open();
  const { page } = site;
  const switchTo = async (lang) => {
    await page.selectOption('#lang-select', lang);
    await page.waitForFunction((l) => document.documentElement.lang.startsWith(l) && document.querySelector('#tool-color-converter [data-slider]'), lang);
  };
  try {
    await site.goto(ID);
    // A grey keeps the hue the slider was at (it used to come back as 0).
    await page.fill(slider('hue'), '200');
    await page.fill(slider('sat'), '0');
    await switchTo('de');
    assert.equal(await page.inputValue(slider('hue')), '200');
    assert.equal(await page.inputValue(box('main-hsl')), 'hsl(200 0% 46.5%)');
    await page.fill(slider('sat'), '50');
    assert.equal(await page.inputValue(box('main-hsl')), 'hsl(200 50% 46.5%)');
    // A typed color is not rounded to 8 bits on the way (41.7% came back as 41.8%).
    await page.fill(box('main-hsl'), 'hsl(200.25 33.3% 41.7%)');
    await page.locator(box('main-hsl')).blur();
    const typed = await page.inputValue(box('main-hsl'));
    assert.equal(typed, 'hsl(200.3 33.3% 41.7%)');
    await switchTo('fr');
    assert.equal(await page.inputValue(box('main-hsl')), typed);
    // Half-typed text stays in its box, and a message stays, in the new language.
    await page.fill(box('main-rgb'), '12, 34');
    await page.fill(box('main-cmyk'), 'zzz');
    await page.locator(box('main-cmyk')).blur();
    await switchTo('ja');
    assert.equal(await page.inputValue(box('main-rgb')), '12, 34');
    assert.equal(await page.inputValue(box('main-cmyk')), 'zzz');
    assert.equal((await errorOf(page, box('main-cmyk'))).invalid, true);
    assert.match(clean((await errorOf(page, box('main-cmyk'))).text), /^CMYK は 4 つのパーセント値を/);
    // A reload starts from what was saved (HEX codes only).
    await page.reload();
    await page.waitForSelector(`${T} > *`);
    assert.equal(await page.inputValue(box('main-rgb')), 'rgb(71 118 142)'); // worked by hand: 70.9, 117.8, 141.7
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('storage that is full or blocked: the colors on screen survive a language switch', async () => {
  const site = await open();
  const { page } = site;
  try {
    await site.context.addInitScript(() => {
      Storage.prototype.setItem = function () {
        throw new DOMException('full', 'QuotaExceededError');
      };
    });
    await site.goto(ID);
    await page.fill(box('main-hex'), '#ff8000');
    await showView(page, 'contrast');
    await page.fill(box('second-hex', 'contrast'), '#102030');
    await page.selectOption('#lang-select', 'ko');
    await page.waitForFunction(() => document.documentElement.lang === 'ko' && document.querySelector('#tool-color-converter [data-view="contrast"]'));
    assert.equal(await page.inputValue(box('main-hex', 'contrast')), '#ff8000');
    assert.equal(await page.inputValue(box('second-hex', 'contrast')), '#102030');
    assert.equal(await page.locator(`${T} [data-view="contrast"]`).isVisible(), true);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('two tabs: one never writes its older colors over the newer ones another saved', async () => {
  const site = await open();
  const { page: a, context } = site;
  const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('benri:color-converter:state')));
  try {
    await site.goto(ID);
    await a.fill(box('main-hex'), '#47768e');
    const b = await context.newPage();
    await b.goto(`${site.url}?lang=en#/${ID}`);
    await b.waitForSelector(`${T} > *`);
    await b.fill(box('main-hex'), '#ff0000');
    await showView(b, 'contrast');
    await b.fill(box('second-hex', 'contrast'), '#000000');
    assert.deepEqual(await saved(b), { main: '#ff0000', second: '#000000', view: 'contrast' });
    // The first tab, asleep meanwhile, changes only its view: the colors the
    // other tab chose stay saved.
    await a.bringToFront();
    await showView(a, 'palette');
    assert.deepEqual(await saved(a), { main: '#ff0000', second: '#000000', view: 'palette' });
    // What it does change is saved, and only that.
    await a.fill(box('main-hex', 'palette'), '#00ff00');
    assert.deepEqual(await saved(a), { main: '#00ff00', second: '#000000', view: 'palette' });
    await b.close();
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('screen readers: errors are said when they appear, in whole sentences, never on load', async () => {
  const site = await open({ lang: 'fr' });
  const { page } = site;
  const live = `${T} > .stack > p.visually-hidden[role="status"]`;
  const heard = () => page.locator(live).textContent();
  try {
    await site.goto(ID);
    await page.waitForTimeout(1000);
    assert.equal(await heard(), '', 'nothing on load');
    // A wrong value: its message is said once typing pauses (it used to be silent).
    await page.fill(box('main-rgb'), '255, 12');
    await page.waitForFunction((sel) => document.querySelector(sel).textContent !== '', live);
    assert.match(clean(await heard()), /^RGB demande trois nombres de 0 à 255, par exemple 29, 63, 208\.$/);
    // A color: one sentence of the language, not "HEX: … RGB: …" glued in English order.
    await page.fill(box('main-rgb'), '255, 12, 0');
    await page.waitForFunction((sel) => document.querySelector(sel).textContent.startsWith('Couleur'), live);
    assert.equal(clean(await heard()), 'Couleur #ff0c00, rgb(255 12 0).');
    await showView(page, 'contrast');
    await page.fill(box('main-hex', 'contrast'), '#777');
    await page.waitForFunction((sel) => document.querySelector(sel).textContent.startsWith('Rapport'), live);
    assert.equal(clean(await heard()), 'Rapport de contraste 4,48:1. Non conforme au niveau AA pour un texte normal.');
    // Codes inside sentences are left-to-right monospace, like every other code.
    await page.click(`${T} [data-action="suggest"]`);
    const codes = await page.locator(`${out('suggestion')} .ltr.mono`).allInnerTexts();
    assert.deepEqual(codes, ['#777777', '#767676']);
    await page.fill(box('second-hex', 'contrast'), 'zzz');
    await page.locator(box('second-hex', 'contrast')).blur();
    assert.deepEqual(await page.locator(`${await errorFor(page, box('second-hex', 'contrast'))} .ltr.mono`).allInnerTexts(), ['#1d3fd0', 'teal', 'rgb(29 63 208)']);
    // A language switch is not announced.
    await page.selectOption('#lang-select', 'de');
    await page.waitForFunction(() => document.documentElement.lang === 'de');
    await page.waitForTimeout(1000);
    assert.equal(await heard(), '');
    // CMYK is said to be an estimate on the box itself.
    await showView(page, 'convert');
    const hint = await page.locator(box('main-cmyk')).evaluate((el) => el.getAttribute('aria-describedby').split(' ').map((id) => document.getElementById(id).textContent).join(' '));
    assert.match(hint, /grober Näherungswert/);
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});

test('decimal commas typed into the boxes give the color meant, not another one', async () => {
  const site = await open({ lang: 'de' });
  const { page } = site;
  try {
    await site.goto(ID);
    await page.fill(box('main-hsl'), '229 76,5% 46%');
    assert.equal(await text(page, out('hex')), hexOf('hsl(229 76.5% 46%)'));
    assert.equal(await page.inputValue(slider('alpha')), '100');
    await page.fill(box('main-oklch'), '0,45 0,22 266');
    assert.equal(await text(page, out('hex')), hexOf('oklch(0.45 0.22 266)'));
    // Ambiguous: flagged, and the color stays.
    await page.fill(box('main-hsl'), '229, 76,5%, 46%');
    await page.locator(box('main-hsl')).blur();
    assert.equal((await errorOf(page, box('main-hsl'))).invalid, true);
    assert.equal(await text(page, out('hex')), hexOf('oklch(0.45 0.22 266)'));
    // A see-through color pasted into the CMYK box keeps its own alpha.
    await page.fill(box('main-cmyk'), 'rgb(255 0 0 / 0.5)');
    assert.equal(await text(page, out('hex')), '#ff000080');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});
