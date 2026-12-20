// Small DOM helpers shared by the shell and every tool. No innerHTML anywhere:
// text always goes through textContent, so user input can never become markup.

import { t } from './i18n.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SVG_TAGS = new Set(['svg', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'g', 'ellipse', 'text', 'defs', 'use', 'title']);

/**
 * Create an element.
 *   h('button', { class: 'btn', type: 'button', onclick: fn }, 'Label')
 * Props: `class`, `dataset: {}`, `style: {}`, `on<event>` handlers, boolean
 * attributes (true adds, false/null skips), anything else is setAttribute.
 * Children: nodes, strings, numbers, arrays; null/false are skipped.
 */
export function h(tag, props, ...children) {
  const el = SVG_TAGS.has(tag) ? document.createElementNS(SVG_NS, tag) : document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value == null || value === false) continue;
      if (key === 'class') el.setAttribute('class', value);
      else if (key === 'dataset') Object.assign(el.dataset, value);
      else if (key === 'style' && typeof value === 'object') {
        for (const [p, v] of Object.entries(value)) {
          if (p.startsWith('--')) el.style.setProperty(p, v);
          else el.style[p] = v;
        }
      } else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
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
  el.replaceChildren();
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
    control.setAttribute('aria-describedby', hintEl.id);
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
/** Short confirmation message, announced to screen readers. */
export function toast(message) {
  const region = document.getElementById('toast');
  if (!region) return;
  region.textContent = '';
  // Let the live region notice the change even when the text repeats.
  requestAnimationFrame(() => {
    region.textContent = message;
    region.dataset.visible = 'true';
  });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    region.dataset.visible = 'false';
  }, 2200);
}

/** Copy text and confirm with a toast. Returns true when it worked. */
export async function copyText(text) {
  const value = String(text ?? '');
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value);
    } else {
      const ta = h('textarea', { class: 'visually-hidden', readonly: true, 'aria-hidden': 'true', tabindex: '-1' });
      ta.value = value;
      document.body.append(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      if (!ok) throw new Error('copy rejected');
    }
    toast(t('copied'));
    return true;
  } catch {
    toast(t('copyFailed'));
    return false;
  }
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
    const parts = new Intl.NumberFormat(locale).formatToParts(1234567.5);
    separatorCache.set(locale, {
      decimal: parts.find((p) => p.type === 'decimal')?.value || '.',
      group: parts.find((p) => p.type === 'group')?.value || ',',
    });
  }
  return separatorCache.get(locale);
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
  let s = toAsciiDigits(String(text ?? '')).trim();
  if (!s) return NaN;
  s = s
    .replace(/[\s\u00a0\u202f\u2009'’_]/g, '')
    .replace(/[\u2212\u2012\u2013\uff0d]/g, '-') // minus sign look-alikes
    .replace(/[\u066b\uff0e\u3002]/g, '.') // Arabic decimal, full-width period, ideographic full stop
    // Arabic thousands, the Arabic comma (what an Arabic keyboard types for a
    // decimal mark), full-width comma, ideographic comma
    .replace(/[\u066c\u060c\uff0c\u3001]/g, ',');
  if (!/^[+-]?[\d.,]*\d[\d.,]*(e[+-]?\d+)?$/i.test(s)) return NaN;

  const exp = s.match(/e[+-]?\d+$/i)?.[0] || '';
  let body = exp ? s.slice(0, -exp.length) : s;
  const hasDot = body.includes('.');
  const hasComma = body.includes(',');

  if (hasDot && hasComma) {
    // Whichever comes last is the decimal mark.
    const decimal = body.lastIndexOf('.') > body.lastIndexOf(',') ? '.' : ',';
    const group = decimal === '.' ? ',' : '.';
    body = body.split(group).join('');
    if (body.split(decimal).length > 2) return NaN;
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
      if (!looksGrouped) return NaN;
      body = pieces.join('');
    } else if (sep !== localeDecimal && looksGrouped) {
      body = pieces.join('');
    } else {
      body = pieces.join('.');
    }
  }
  const n = Number(body + exp);
  return Number.isFinite(n) ? n : NaN;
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
