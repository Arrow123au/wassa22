// Language detection, string lookup and locale-aware formatting.

import { LANGS, DEFAULT_LANG } from './config.js';
import { PATH_MODE, readAddress } from './address.js';
import core from '../../locales/core.js';

const STORAGE_KEY = 'benri:lang';
const byCode = new Map(LANGS.map((l) => [l.code, l]));

// boot.js makes the same choice before the page is drawn, with the same
// rules written in older JavaScript; tests/shell-i18n.test.mjs keeps them equal.

/**
 * The site language for a BCP 47 tag ("pt-BR" → pt, "es-419" → es), or null.
 * `weak` marks a near miss: Traditional Chinese (zh-TW, zh-HK, zh-MO,
 * zh-Hant) gets the Simplified Chinese pages and Hindi in Latin letters
 * (hi-Latn) the Devanagari ones only when nothing else the person listed fits.
 */
export function matchLanguage(tag) {
  const parts = String(tag || '')
    .toLowerCase()
    .replace(/_/g, '-')
    .split('-');
  const code = parts[0];
  if (!byCode.has(code)) return null;
  const weak =
    (code === 'zh' && !parts.includes('hans') && (parts.includes('hant') || ['tw', 'hk', 'mo'].includes(parts[1]))) ||
    (code === 'hi' && parts.includes('latn'));
  return { code, weak };
}

/** The best site language for a list of preferences, best first. */
export function pickLanguage(tags) {
  let nearMiss = null;
  for (const tag of tags) {
    const match = matchLanguage(tag);
    if (match && !match.weak) return match.code;
    if (match && !nearMiss) nearMiss = match.code;
  }
  return nearMiss;
}

// On the published site the address names the language (B/ja/timer/), and
// that wins over everything else; only the front door, B/, picks one.
function fromPath() {
  try {
    return PATH_MODE ? readAddress(location.href).lang || null : null;
  } catch {
    return null;
  }
}

function fromQuery() {
  try {
    const q = new URLSearchParams(location.search).get('lang');
    return q ? matchLanguage(q.trim())?.code || null : null;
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
  try {
    return pickLanguage(navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || '']);
  } catch {
    return null;
  }
}

/** The language for an address that names none: ?lang=, then the saved choice, then the browser's. */
export function detectLang() {
  return fromQuery() || fromStorage() || fromBrowser() || DEFAULT_LANG;
}

let current = fromPath() || detectLang();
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

/**
 * Shows the site in a language without taking it as the person's choice:
 * for going back to a page whose address names another language. Nothing is
 * saved and the listeners are not called; the caller draws the page again.
 * Returns true if the language changed.
 */
export function useLang(code) {
  if (!byCode.has(code) || code === current) return false;
  current = code;
  applyDocumentLang();
  return true;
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
