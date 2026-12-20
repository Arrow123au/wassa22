// Language detection, string lookup and locale-aware formatting.

import { LANGS, DEFAULT_LANG } from './config.js';
import core from '../../locales/core.js';

const STORAGE_KEY = 'benri:lang';
const byCode = new Map(LANGS.map((l) => [l.code, l]));

function fromQuery() {
  try {
    const q = new URLSearchParams(location.search).get('lang');
    return q && byCode.has(q.toLowerCase()) ? q.toLowerCase() : null;
  } catch {
    return null;
  }
}

function fromStorage() {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v && byCode.has(v) ? v : null;
  } catch {
    return null;
  }
}

function fromBrowser() {
  const prefs = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ''];
  for (const tag of prefs) {
    const base = String(tag).toLowerCase().split('-')[0];
    if (byCode.has(base)) return base;
  }
  return null;
}

let current = fromQuery() || fromStorage() || fromBrowser() || DEFAULT_LANG;
const listeners = new Set();

export function getLang() {
  return current;
}

export function getLangInfo(code = current) {
  return byCode.get(code) || byCode.get(DEFAULT_LANG);
}

export function setLang(code) {
  if (!byCode.has(code) || code === current) return;
  current = code;
  try {
    localStorage.setItem(STORAGE_KEY, code);
  } catch {
    /* private mode: the choice just lasts for this visit */
  }
  // A ?lang= in the address bar would win over the saved choice on the next
  // load, so drop it once the person picks a language by hand.
  try {
    const url = new URL(location.href);
    if (url.searchParams.has('lang')) {
      url.searchParams.delete('lang');
      history.replaceState(null, '', url);
    }
  } catch {
    /* ignore */
  }
  applyDocumentLang();
  listeners.forEach((fn) => fn(code));
}

export function onLangChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function applyDocumentLang() {
  const info = getLangInfo();
  const root = document.documentElement;
  root.lang = info.code === 'zh' ? 'zh-Hans' : info.code;
  root.dir = info.dir;
}

function interpolate(str, vars) {
  if (!vars) return str;
  return str.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

// Builds a lookup function over a `{ en: {...}, ja: {...}, ... }` table.
// Missing keys fall back to English, then to the key itself so a gap is
// visible rather than blank.
export function makeT(table) {
  return (key, vars) => {
    const str = table?.[current]?.[key] ?? table?.[DEFAULT_LANG]?.[key] ?? key;
    return interpolate(str, vars);
  };
}

export const t = makeT(core);

// Locale-aware formatters for the current language. Created on demand because
// the language can change while the page is open.
// Every formatter falls back to something plain rather than throw: browsers
// from 2020-21 lack unit formatting and list formatting, and a tool that
// throws while it is being built cannot be opened at all.
export const fmt = {
  get locale() {
    return getLangInfo().locale;
  },
  number(value, options) {
    const { locale } = getLangInfo();
    let format;
    try {
      format = new Intl.NumberFormat(locale, options);
    } catch {
      // The options are too new for this browser (unit formatting before 2021,
      // compact notation before 2020). Give the number in the plainest correct
      // form, with the unit's English name so that it is still clear what it
      // counts. A tool that wants its own wording uses Intl directly.
      const { style, unit, unitDisplay, notation, compactDisplay, signDisplay, ...rest } = options || {};
      let plain;
      try {
        plain = new Intl.NumberFormat(locale, rest).format(value);
      } catch {
        plain = String(value);
      }
      return style === 'unit' && unit ? `${plain} ${unit}` : plain;
    }
    // Errors from the value itself (a BigInt on a browser that cannot format
    // one) still reach the caller, who knows what to show instead.
    return format.format(value);
  },
  date(value, options) {
    try {
      return new Intl.DateTimeFormat(getLangInfo().locale, options).format(value);
    } catch {
      try {
        return new Date(value).toLocaleString();
      } catch {
        return String(value);
      }
    }
  },
  list(items, options) {
    try {
      return new Intl.ListFormat(getLangInfo().locale, options).format(items);
    } catch {
      return Array.from(items).join(', ');
    }
  },
  plural(value, options) {
    try {
      return new Intl.PluralRules(getLangInfo().locale, options).select(value);
    } catch {
      return 'other';
    }
  },
  relative(value, unit, options) {
    try {
      return new Intl.RelativeTimeFormat(getLangInfo().locale, options).format(value, unit);
    } catch {
      return `${fmt.number(value)} ${unit}`;
    }
  },
};
