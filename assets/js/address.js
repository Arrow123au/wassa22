// Page addresses.
//
// Served as it is from the repository (development, the tests), every page
// is a hash address: ./#/unit-converter. The published site, made by
// scripts/build-site.mjs, gives each page in each language an address of its
// own that search engines can index and link previews can describe:
//
//   B/                 home, in the language the visitor's browser asks for
//   B/ja/              home in Japanese
//   B/ja/timer/        the timer in Japanese
//
// (B is the site's folder.) Its pages say so with <html data-routing="path">
// and carry <base href="B/">, so every relative address in them, and in the
// modules, still means the same file at any depth.
//
// Safe to import in Node (scripts/build-site.mjs uses the address helpers).

import { LANGS, TOOL_IDS, DEFAULT_LANG } from './config.js';

const CODES = LANGS.map((l) => l.code);

/** The site's folder, with a trailing slash: where index.html is. */
export const BASE = new URL('../../', import.meta.url).href;

/** True on the published site, whose pages have real addresses. */
export const PATH_MODE = typeof document !== 'undefined' && document.documentElement.getAttribute('data-routing') === 'path';

/** The tag for <html lang> and hreflang: Simplified Chinese is zh-Hans. */
export function langTag(code) {
  return code === 'zh' ? 'zh-Hans' : code;
}

/** The address of home ('') or a tool in a language: B/ja/ or B/ja/timer/. */
export function pageUrl(lang, id = '', base = BASE) {
  return new URL(id ? `${lang}/${id}/` : `${lang}/`, base).href;
}

/**
 * The language versions of a page, as [hreflang, address] pairs, for
 * <link rel="alternate"> and the sitemap. Every version lists all of them,
 * itself included. Searchers in a language the site does not have (x-default)
 * get the front door, B/, for home, which picks a language by itself, and
 * the English page for a tool, the language most of them read.
 */
export function alternates(id = '', base = BASE) {
  return [
    ['x-default', id ? pageUrl(DEFAULT_LANG, id, base) : new URL(base).href],
    ...CODES.map((code) => [langTag(code), pageUrl(code, id, base)]),
  ];
}

/**
 * What a published address names: { lang, id }. `lang` is a language code,
 * or '' when the address has none (B/, B/index.html). `id` is '' for home, a
 * tool id, or null when the address is no page of the site (B/xx/,
 * B/ja/nope/). The language of B/ja/nope/ is still ja: its "not found" page
 * is in Japanese. "index.html" and a missing last slash are allowed.
 */
export function readAddress(href, base = BASE) {
  const none = { lang: '', id: null };
  let url;
  let root;
  try {
    root = new URL(base);
    url = new URL(href, root);
  } catch {
    return none;
  }
  if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) return none;
  const rest = url.pathname.slice(root.pathname.length).replace(/(^|\/)index\.html$/, '$1');
  if (rest === '') return { lang: '', id: '' };
  const parts = rest.replace(/\/$/, '').split('/');
  let lang;
  try {
    lang = decodeURIComponent(parts[0]);
  } catch {
    return none;
  }
  if (!CODES.includes(lang)) return none;
  if (parts.length === 1) return { lang, id: '' };
  if (parts.length > 2) return { lang, id: null };
  let id;
  try {
    id = decodeURIComponent(parts[1]);
  } catch {
    return { lang, id: null };
  }
  return { lang, id: TOOL_IDS.includes(id) ? id : null };
}

/**
 * What a #/ address names: '' for home, the name in its first segment
 * (lower case; it may be no tool at all), null for one that cannot be read
 * (#/%E0%A4%A), or undefined when the hash is not a #/ address at all (an
 * in-page anchor such as #app, or no hash).
 */
export function readHash(hash) {
  if (!hash.startsWith('#/')) return undefined;
  let raw;
  try {
    raw = decodeURIComponent(hash.slice(2));
  } catch {
    return null;
  }
  // Only the first segment names a tool; tools may use the rest themselves.
  return raw.trim().split(/[/?]/)[0].toLowerCase();
}
