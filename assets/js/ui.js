// Small DOM helpers shared by the shell and every tool. No innerHTML anywhere:
// text always goes through textContent, so user input can never become markup.

import { t } from './i18n.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SVG_TAGS = new Set(['svg', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'g', 'ellipse', 'text', 'defs', 'use', 'title']);
// Elements that run or embed code, or change how every relative URL resolves.
const REFUSED_TAGS = new Set(['script', 'base', 'object', 'embed']);
const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'xlink:href']);

/**
 * Create an element.
 *   h('button', { class: 'btn', type: 'button', onclick: fn }, 'Label')
 * Props: `class`, `dataset: {}`, `style: {}`, `on<event>` handlers, boolean
 * attributes (true adds, false/null skips), anything else is setAttribute.
 * Children: nodes, strings, numbers, arrays; null/false are skipped.
 *
 * It never makes markup that can run script: `on<event>` must be a function
 * (a string would be an inline handler), `javascript:` URLs are left out, and
 * a `style` string is applied through the CSSOM, which the page's
 * Content-Security-Policy allows (a style="" attribute it would block).
 */
export function h(tag, props, ...children) {
  if (REFUSED_TAGS.has(String(tag).toLowerCase())) throw new TypeError(`h() does not create <${tag}>`);
  const el = SVG_TAGS.has(tag) ? document.createElementNS(SVG_NS, tag) : document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value == null || value === false) continue;
      if (key === 'class') el.setAttribute('class', value);
      else if (key === 'dataset') Object.assign(el.dataset, value);
      else if (key === 'style') {
        if (typeof value === 'object') {
          for (const [p, v] of Object.entries(value)) {
            if (p.startsWith('--')) el.style.setProperty(p, v);
            else el.style[p] = v;
          }
        } else el.style.cssText = String(value);
      } else if (/^on/i.test(key)) {
        if (typeof value !== 'function') throw new TypeError(`h(): ${key} must be a function`);
        el.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (URL_ATTRS.has(key.toLowerCase()) && /^javascript:/i.test(String(value).replace(/[\u0000-\u0020]/g, ''))) continue;
      else if (key === 'value' && 'value' in el) el.value = value;
      else if (key === 'checked' && 'checked' in el) el.checked = Boolean(value);
      else if (value === true) el.setAttribute(key, '');
      else el.setAttribute(key, String(value));
    }
  }
  append(el, children);
  return el;
}

function append(parent, children) {
  for (const child of children) {
    if (child == null || child === false) continue;
    if (Array.isArray(child)) append(parent, child);
    else parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

export function clear(el) {
  // replaceChildren() came in 2020 (Chrome 86, Safari 14); emptying the text
  // does the same in the browsers before it.
  if (el.replaceChildren) el.replaceChildren();
  else el.textContent = '';
  return el;
}

/** Inline SVG icon from a path `d` string (24x24 viewBox, stroked). */
export function icon(d, { size = 24, label } = {}) {
  const paths = Array.isArray(d) ? d : [d];
  return h(
    'svg',
    {
      class: 'icon',
      viewBox: '0 0 24 24',
      width: size,
      height: size,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.75',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': label ? null : 'true',
      role: label ? 'img' : null,
      'aria-label': label || null,
      focusable: 'false',
    },
    paths.map((p) => h('path', { d: p })),
  );
}

let uid = 0;
export function nextId(prefix = 'f') {
  uid += 1;
  return `${prefix}-${uid}`;
}

/**
 * A labelled form control. Pass the control element; the label is wired to it.
 *   field('Length', h('input', { type: 'number' }), { hint: 'In metres' })
 */
export function field(labelText, control, { hint } = {}) {
  if (!control.id) control.id = nextId('field');
  const wrap = h('div', { class: 'field' }, h('label', { class: 'field__label', for: control.id }, labelText), control);
  if (hint) {
    const hintEl = h('p', { class: 'field__hint', id: `${control.id}-hint` }, hint);
    // Keep whatever the control is already described by (an error message).
    const ids = (control.getAttribute('aria-describedby') || '').split(/\s+/).filter((id) => id && id !== hintEl.id);
    control.setAttribute('aria-describedby', [...ids, hintEl.id].join(' '));
    wrap.append(hintEl);
  }
  return wrap;
}

/** <select> built from [{ value, label }] or [{ label, options: [...] }] groups. */
export function select(options, { value, onchange, ...attrs } = {}) {
  const el = h('select', { class: 'select', ...attrs });
  const make = (o) => h('option', { value: o.value }, o.label);
  for (const o of options) {
    if (o.options) el.append(h('optgroup', { label: o.label }, o.options.map(make)));
    else el.append(make(o));
  }
  if (value != null) el.value = String(value);
  if (onchange) el.addEventListener('change', () => onchange(el.value));
  return el;
}

/**
 * A row of mutually exclusive choices (radio group styled as tabs).
 *   segmented('Mode', [{ value: 'a', label: 'A' }], { value: 'a', onchange })
 */
export function segmented(legend, options, { value, onchange } = {}) {
  const name = nextId('seg');
  const group = h('fieldset', { class: 'segmented' }, h('legend', { class: 'visually-hidden' }, legend));
  for (const o of options) {
    const id = nextId('seg-opt');
    const input = h('input', { type: 'radio', name, id, value: o.value, class: 'segmented__input' });
    if (String(o.value) === String(value)) input.checked = true;
    input.addEventListener('change', () => input.checked && onchange && onchange(o.value));
    group.append(input, h('label', { for: id, class: 'segmented__label' }, o.label));
  }
  return group;
}

let toastTimer;
let toastFrame;
/** Short confirmation message, announced to screen readers. */
export function toast(message) {
  const region = document.getElementById('toast');
  if (!region) return;
  const text = String(message ?? '');
  cancelAnimationFrame(toastFrame);
  clearTimeout(toastTimer);
  region.textContent = '';
  // Set in the next frame, so the live region notices the change even when
  // the text repeats. The clock to hide it starts then too: in a background
  // tab frames wait, and the message must not be left on screen for good.
  toastFrame = requestAnimationFrame(() => {
    region.textContent = text;
    region.dataset.visible = 'true';
    // Long enough to read: advice after a failure stays longer than "Copied".
    const ms = Math.min(10000, Math.max(2500, 1200 + 70 * text.length));
    toastTimer = setTimeout(() => {
      region.dataset.visible = 'false';
      // Then empty it, so it is not found again later at the end of the page.
      toastTimer = setTimeout(() => {
        region.textContent = '';
      }, 400);
    }, ms);
  });
}

/**
 * Copy with a selection, for browsers without the Clipboard API or when it
 * refuses (plain http, permission denied, page not focused). Focus goes back
 * to where it was, so a keyboard user stays on the button they pressed.
 */
function copyWithSelection(value) {
  const active = document.activeElement;
  const ta = h('textarea', {
    'aria-hidden': 'true',
    tabindex: '-1',
    readonly: true, // no on-screen keyboard on phones
    style: { position: 'fixed', top: '0', left: '0', width: '1px', height: '1px', padding: '0', border: '0', opacity: '0', pointerEvents: 'none' },
  });
  ta.value = value;
  document.body.append(ta);
  let ok = false;
  try {
    ta.select();
    ta.setSelectionRange(0, value.length); // iOS selects nothing with select() alone
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  if (active && active !== document.body && typeof active.focus === 'function') active.focus({ preventScroll: true });
  return ok;
}

/** Copy text and confirm with a toast. Returns true when it worked. */
export async function copyText(text) {
  const value = String(text ?? '');
  let ok = false;
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(value);
      ok = true;
    } catch {
      /* refused: try the older way below */
    }
  }
  if (!ok) ok = copyWithSelection(value);
  toast(t(ok ? 'copied' : 'copyFailed'));
  return ok;
}

const COPY_ICON = ['M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1z', 'M16 5V4a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h1'];

/**
 * A "Copy" button. `getText` is called at click time so it always copies the
 * current value. Pass `label` to name what is copied for screen readers.
 */
export function copyButton(getText, { label, compact = false } = {}) {
  const text = t('copy');
  return h(
    'button',
    {
      type: 'button',
      class: compact ? 'btn btn--quiet btn--icon' : 'btn btn--quiet',
      'aria-label': label || (compact ? text : null),
      title: compact ? label || text : null,
      onclick: () => copyText(typeof getText === 'function' ? getText() : getText),
    },
    icon(COPY_ICON, { size: 18 }),
    compact ? null : h('span', null, text),
  );
}

export function debounce(fn, ms = 150) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

/** localStorage wrapper that never throws and namespaces keys per tool. */
export function makeStore(namespace) {
  const prefix = `benri:${namespace}:`;
  return {
    get(key, fallback = null) {
      try {
        const raw = localStorage.getItem(prefix + key);
        return raw == null ? fallback : JSON.parse(raw);
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(prefix + key, JSON.stringify(value));
      } catch {
        /* storage full or blocked: the tool still works, it just forgets */
      }
    },
    remove(key) {
      try {
        localStorage.removeItem(prefix + key);
      } catch {
        /* ignore */
      }
    },
  };
}

// ------------------------------------------------------- number entry ----

const DIGIT_RANGES = [0x0660, 0x06f0, 0x0966, 0xff10]; // Arabic-Indic, Persian, Devanagari, full-width

function toAsciiDigits(text) {
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    const base = DIGIT_RANGES.find((start) => cp >= start && cp <= start + 9);
    out += base ? String(cp - base) : ch;
  }
  return out;
}

const separatorCache = new Map();
function separators(locale) {
  if (!separatorCache.has(locale)) {
    let parts = [];
    try {
      parts = new Intl.NumberFormat(locale).formatToParts(1234567.5);
    } catch {
      /* not a locale this browser knows: read "." as the decimal mark */
    }
    separatorCache.set(locale, {
      decimal: parts.find((p) => p.type === 'decimal')?.value || '.',
      group: parts.find((p) => p.type === 'group')?.value || ',',
    });
  }
  return separatorCache.get(locale);
}

// Invisible direction marks. Intl puts one before the minus sign of every
// negative number in Arabic ("\u200e-5", "\u061c-٥"), so a figure the site
// itself showed would otherwise not read back.
const BIDI_MARKS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/**
 * The number in `text` as plain ASCII decimal text ("-1234.5", "1.5e3"), or
 * null. Shared by parseLocaleNumber and parseLocaleDecimal so both read every
 * text the same way.
 */
function normalizeNumber(text, locale) {
  let s = toAsciiDigits(String(text ?? ''))
    .replace(BIDI_MARKS, '')
    .trim();
  if (!s) return null;
  s = s
    .replace(/[\s\u00a0\u202f\u2009'’_]/g, '')
    .replace(/[\u2212\u2010-\u2013\ufe63\uff0d]/g, '-') // minus sign look-alikes
    .replace(/[\uff0b\ufe62]/g, '+') // full-width and small plus
    .replace(/[\u066b\uff0e\u3002]/g, '.') // Arabic decimal, full-width period, ideographic full stop
    // Arabic thousands, the Arabic comma (what an Arabic keyboard types for a
    // decimal mark), full-width comma, ideographic comma
    .replace(/[\u066c\u060c\uff0c\u3001]/g, ',');
  if (!/^[+-]?[\d.,]*\d[\d.,]*(e[+-]?\d+)?$/i.test(s)) return null;

  const exp = s.match(/e[+-]?\d+$/i)?.[0] || '';
  let body = exp ? s.slice(0, -exp.length) : s;
  const hasDot = body.includes('.');
  const hasComma = body.includes(',');

  if (hasDot && hasComma) {
    // Whichever comes last is the decimal mark.
    const decimal = body.lastIndexOf('.') > body.lastIndexOf(',') ? '.' : ',';
    const group = decimal === '.' ? ',' : '.';
    body = body.split(group).join('');
    if (body.split(decimal).length > 2) return null;
    body = body.replace(decimal, '.');
  } else if (hasDot || hasComma) {
    const sep = hasDot ? '.' : ',';
    const pieces = body.split(sep);
    const { decimal } = separators(locale);
    const localeDecimal = decimal === ',' ? ',' : '.';
    // Western grouping (1,234,567) or Indian grouping (12,34,567).
    const head = pieces[0].replace(/^[+-]/, '');
    const looksGrouped =
      pieces.length > 1 &&
      head.length >= 1 &&
      head.length <= 3 &&
      pieces[pieces.length - 1].length === 3 &&
      pieces.slice(1, -1).every((p) => p.length === 2 || p.length === 3);
    if (pieces.length > 2) {
      if (!looksGrouped) return null;
      body = pieces.join('');
    } else if (sep !== localeDecimal && looksGrouped) {
      body = pieces.join('');
    } else {
      body = pieces.join('.');
    }
  }
  return body + exp;
}

/**
 * Read a number the way people around the world type it: "1,5" or "1.5",
 * "1 234,56", "1.234,56", "1,234.56", "１２３" (full-width), "١٢٣" (Arabic-Indic).
 * Returns NaN for anything that is not a number, and for an empty string.
 *
 * When only one kind of separator appears, the locale decides what it means,
 * except that a lone separator not followed by exactly three digits can only be
 * a decimal point ("1.5" in German still means one and a half).
 */
export function parseLocaleNumber(text, locale = 'en') {
  const s = normalizeNumber(text, locale);
  const n = s == null ? NaN : Number(s);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * The same reading as parseLocaleNumber, digit for digit, for tools that do
 * exact arithmetic: a double keeps only 15 to 17 digits, so
 * "99999999999999.99" would come back as "…98".
 *   parseLocaleDecimal('1.234,50', 'de') → { text: '1234.50', value: 1234.5 }
 *   parseLocaleDecimal('-.5e400')        → { text: '-0.5e400', value: -Infinity }
 * `text` is plain ASCII: an optional "-", digits, an optional "." with digits,
 * an optional exponent ("e-7"); never "+", never a bare "." at either end.
 * `value` is the nearest double (±Infinity or 0 when the exponent is beyond
 * what a double holds). Returns null when the text is not a number.
 */
export function parseLocaleDecimal(text, locale = 'en') {
  const s = normalizeNumber(text, locale);
  const m = s == null ? null : /^([+-]?)(\d*)\.?(\d*)(?:e([+-]?)0*(\d+))?$/i.exec(s);
  if (!m) return null;
  const [, sign, int, frac, expSign, expDigits] = m;
  const exact =
    (sign === '-' ? '-' : '') +
    (int.replace(/^0+(?=\d)/, '') || '0') +
    (frac ? `.${frac}` : '') +
    (expDigits !== undefined ? `e${expSign === '-' ? '-' : ''}${expDigits}` : '');
  return { text: exact, value: Number(exact) };
}

/**
 * A text box for typing a number. Use this instead of <input type="number">:
 * it shows the decimal keypad on phones and accepts both "1,5" and "1.5".
 *   const input = numberInput({ value: '10', oninput: (n) => ... });
 *   input.valueAsNumber   // not available: call readNumber(input) instead
 * `oninput` receives the parsed number (NaN when empty or invalid).
 */
export function numberInput({ value = '', oninput, locale, allowNegative = true, ...attrs } = {}) {
  const el = h('input', {
    type: 'text',
    inputmode: allowNegative ? 'text' : 'decimal',
    class: 'input ltr',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    ...attrs,
  });
  el.value = String(value);
  el.dataset.number = 'true';
  if (locale) el.dataset.locale = locale;
  if (oninput) el.addEventListener('input', () => oninput(readNumber(el)));
  return el;
}

/** Parsed value of a numberInput (NaN when empty or invalid). */
export function readNumber(input) {
  return parseLocaleNumber(input.value, input.dataset.locale || document.documentElement.lang || 'en');
}
