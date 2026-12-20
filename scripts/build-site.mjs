#!/usr/bin/env node
// Makes the published site from the repository.
//
//   node scripts/build-site.mjs --base-url https://example.github.io/repo --out _site
//
// The repository is the site as it is (development needs no build: hash
// addresses, ./#/timer). Published, every page in every language gets an
// address of its own, so search engines can index it and link previews can
// describe it in that language:
//
//   B/                 home; the language is picked as before (the x-default)
//   B/<lang>/          home in that language
//   B/<lang>/<tool>/   that tool in that language
//
// This script copies what the site serves (nothing else), writes those 110
// pages from index.html, with the site's full address where search engines
// and link previews need it and a <base href> so every relative address
// still means the same file at any depth, then 404.html, sitemap.xml and
// robots.txt, and finally names the offline copy (VERSION in sw.js) after a
// hash of everything it wrote. Titles and descriptions come from the same
// strings the app shows (locales/core.js, tools/<id>/strings.js).
//
// It stops with a message and exit code 1 on anything missing or inconsistent.
// Node 20 or later, no dependencies.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** What the site serves, copied as it is. */
export const SERVED = ['index.html', 'manifest.webmanifest', 'sw.js', 'robots.txt', 'assets', 'locales', 'tools'];

// og:locale for each language (language_TERRITORY, as Facebook lists them:
// es_LA is its general Spanish, ar_AR its Arabic).
const OG_LOCALES = { en: 'en_US', ja: 'ja_JP', zh: 'zh_CN', es: 'es_LA', fr: 'fr_FR', de: 'de_DE', pt: 'pt_BR', ko: 'ko_KR', ar: 'ar_AR', hi: 'hi_IN' };

export class BuildError extends Error {}

function fail(message) {
  throw new BuildError(message);
}

const esc = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * The site's address as the deploy gives it (no trailing slash needed),
 * checked, with one trailing slash. https only, except http on this computer
 * for local tests and previews.
 */
export function parseBaseUrl(raw) {
  if (!raw) fail('no --base-url: give the address the site is published at, such as https://example.github.io/repo');
  let url;
  try {
    url = new URL(raw);
  } catch {
    fail(`--base-url ${JSON.stringify(raw)} is not an address`);
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) fail(`--base-url must start with https:// (http:// only for localhost): ${raw}`);
  if (/[?#]/.test(raw) || url.username || url.password) fail(`--base-url must be a plain folder address, without ?, # or a user name: ${raw}`);
  url.pathname = url.pathname.replace(/\/*$/, '/');
  return url.href;
}

async function importFrom(root, rel) {
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) fail(`${rel} is missing`);
  try {
    return await import(pathToFileURL(file).href);
  } catch (err) {
    fail(`${rel} could not be read: ${err.message}`);
  }
}

/** A list written in a classic script as `const NAME = [ 'a', 'b' ];`. */
function listIn(source, name, file) {
  const m = new RegExp(`(?:const|var) ${name} = \\[([^\\]]*)\\]`).exec(source);
  if (!m) fail(`${file}: no ${name} list found`);
  return [...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]);
}

function sameList(a, b) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Copies a file or folder; dotfiles (.DS_Store, .gitkeep, an editor's leftovers) are never published. */
function copyTree(from, to) {
  const stat = fs.statSync(from);
  if (stat.isDirectory()) {
    fs.mkdirSync(to, { recursive: true });
    for (const name of fs.readdirSync(from).sort()) if (!name.startsWith('.')) copyTree(path.join(from, name), path.join(to, name));
  } else if (stat.isFile()) fs.copyFileSync(from, to);
  else fail(`${from} is neither a file nor a folder`);
}

function filesUnder(dir, prefix = '') {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .flatMap((e) => (e.isDirectory() ? filesUnder(path.join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`]));
}

/** Replaces the one match of `re` in the template; anything else means index.html changed in a way this script does not know. */
function replaceOne(html, re, replace, what) {
  const all = html.match(new RegExp(re.source, `${re.flags.replace('g', '')}g`)) || [];
  if (all.length !== 1) fail(`index.html: expected one ${what}, found ${all.length}`);
  // Always a function: in a replacement string, a "$&" or "$1" in a
  // translated title would be read as a pattern.
  return html.replace(re, typeof replace === 'function' ? replace : () => replace);
}

/** The "this needs JavaScript" sentence of each language, from the <noscript> in index.html. */
function noscriptLines(template, codes, tagToCode) {
  const block = /<noscript>([\s\S]*?)<\/noscript>/.exec(template);
  if (!block) fail('index.html: no <noscript>');
  const lines = {};
  const en = /<p class="home-intro__text">\s*([\s\S]*?)\s*<\/p>/.exec(block[1]);
  if (en) lines.en = en[1].replace(/\s+/g, ' ');
  for (const m of block[1].matchAll(/<li lang="([^"]+)"[^>]*>([\s\S]*?)<\/li>/g)) lines[tagToCode[m[1]] || m[1]] = m[2].replace(/\s+/g, ' ').trim();
  const missing = codes.filter((code) => !lines[code]);
  if (missing.length) fail(`index.html: the <noscript> has no sentence in ${missing.join(', ')}`);
  return lines;
}

/**
 * Builds the site into `out`, which must not exist or be empty. Returns
 * { version, pages } (pages: the addresses written, front door first).
 */
export async function build({ baseUrl, out, root = REPO }) {
  const base = parseBaseUrl(baseUrl);
  const rootDir = path.resolve(root);
  if (!out) fail('no --out folder');
  const outDir = path.resolve(out);
  if (outDir === rootDir || rootDir.startsWith(outDir + path.sep)) fail(`--out ${out} would write over the repository`);
  for (const name of SERVED) {
    const src = path.join(rootDir, name);
    if (outDir === src || outDir.startsWith(src + path.sep)) fail(`--out ${out} is inside ${name}, which is published`);
  }
  if (fs.existsSync(outDir) && (!fs.statSync(outDir).isDirectory() || fs.readdirSync(outDir).length)) fail(`--out ${out} already exists and is not an empty folder: remove it first`);
  for (const name of SERVED) if (!fs.existsSync(path.join(rootDir, name))) fail(`${name} is missing: the site cannot be published without it`);

  // ---------------------------------------------------- what the app knows --
  const { LANGS, TOOL_IDS, SITE_NAME } = await importFrom(rootDir, 'assets/js/config.js');
  const { alternates, pageUrl, langTag } = await importFrom(rootDir, 'assets/js/address.js');
  const core = (await importFrom(rootDir, 'locales/core.js')).default;
  const toolStrings = {};
  for (const id of TOOL_IDS) toolStrings[id] = (await importFrom(rootDir, `tools/${id}/strings.js`)).default;
  const codes = LANGS.map((l) => l.code);

  const text = (table, lang, key, where) => {
    const value = table?.[lang]?.[key];
    if (typeof value !== 'string' || !value.trim()) fail(`${where}: "${key}" is missing in ${lang}`);
    return value.trim();
  };
  for (const code of codes) if (!OG_LOCALES[code]) fail(`scripts/build-site.mjs: no og:locale for the language ${code}`);

  // The offline copy and the first script must know the same languages and
  // tools, or some pages would not open offline or in the right language.
  const sw = fs.readFileSync(path.join(rootDir, 'sw.js'), 'utf8');
  if (!sameList(listIn(sw, 'LANG_CODES', 'sw.js'), codes)) fail('sw.js: LANG_CODES differs from LANGS in assets/js/config.js');
  if (!sameList(listIn(sw, 'TOOL_IDS', 'sw.js'), TOOL_IDS)) fail('sw.js: TOOL_IDS differs from assets/js/config.js');
  if ((sw.match(/^const VERSION = 'dev';$/gm) || []).length !== 1) fail("sw.js: expected one line `const VERSION = 'dev';` to write the version into");
  const boot = fs.readFileSync(path.join(rootDir, 'assets/js/boot.js'), 'utf8');
  if (!sameList(listIn(boot, 'SUPPORTED', 'assets/js/boot.js'), codes)) fail('assets/js/boot.js: SUPPORTED differs from LANGS in assets/js/config.js');
  for (const id of TOOL_IDS) if (!fs.existsSync(path.join(rootDir, 'tools', id, 'tool.js'))) fail(`tools/${id}/tool.js is missing`);

  const template = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const tagToCode = Object.fromEntries(codes.map((c) => [langTag(c), c]));
  const needsScript = noscriptLines(template, codes, tagToCode);
  const ogImage = new URL('assets/icons/icon-512.png', base).href;
  if (!fs.existsSync(path.join(rootDir, 'assets/icons/icon-512.png'))) fail('assets/icons/icon-512.png (the link preview picture) is missing');

  // ------------------------------------------------------------- the pages --
  /** A list of links for the <noscript> of a page. */
  const linkList = (links, indent) =>
    [
      `${indent}<ul class="home-intro__text">`,
      ...links.map(({ href, text: label, lang }) => {
        const tag = lang ? ` hreflang="${langTag(lang)}" lang="${langTag(lang)}"${LANGS.find((l) => l.code === lang).dir === 'rtl' ? ' dir="rtl"' : ''}` : '';
        return `${indent}  <li><a href="${esc(href)}"${tag}>${esc(label)}</a></li>`;
      }),
      `${indent}</ul>`,
    ].join('\n');
  const languageLinks = LANGS.map((l) => ({ href: pageUrl(l.code, '', base), text: l.name, lang: l.code }));

  /**
   * index.html for one address. `page` is null for 404.html; `lang` is null
   * for the front door, B/, which picks the language itself.
   */
  function render({ lang, id, url, title, description, heading, intro, links = [] }) {
    const notFound = url === null;
    const dir = lang && LANGS.find((l) => l.code === lang).dir;
    let html = template;
    html = replaceOne(
      html,
      /<html\b[^>]*>/,
      lang ? `<html lang="${langTag(lang)}" dir="${dir}" data-routing="path">` : '<html lang="en" dir="ltr" data-routing="path">',
      '<html> tag',
    );
    // Every relative address below (manifest, icons, scripts, the service
    // worker, the modules' imports) is read against the site's folder, at any
    // depth. After the Content-Security-Policy, so that base-uri applies.
    html = replaceOne(html, /<meta\s+http-equiv="Content-Security-Policy"[^>]*\/>/, (m) => `${m}\n    <base href="${esc(base)}" />`, 'Content-Security-Policy');
    if (title) html = replaceOne(html, /<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`, '<title>');
    if (description) html = replaceOne(html, /<meta\s+name="description"\s+content="[^"]*"\s*\/>/, `<meta name="description" content="${esc(description)}" />`, 'meta description');
    // The repository's own language links and the note about them go.
    html = html
      .replace(/\n[ \t]*<!--[\s\S]*?-->[ \t]*(?=\n)/g, '')
      .replace(/\n[ \t]*<link rel="alternate" hreflang="[^"]*" href="[^"]*" \/>[ \t]*(?=\n)/g, '')
      .replace(/\n{3,}/g, '\n\n');
    const head = [];
    if (notFound) head.push('<meta name="robots" content="noindex" />');
    else {
      head.push(`<link rel="canonical" href="${esc(url)}" />`);
      for (const [hreflang, href] of alternates(id, base)) head.push(`<link rel="alternate" hreflang="${hreflang}" href="${esc(href)}" />`);
    }
    if (id) head.push(`<link rel="modulepreload" href="tools/${id}/tool.js" />`);
    html = replaceOne(html, /\n([ \t]*)<meta property="og:type"/, (m, indent) => `\n${head.map((line) => indent + line).join('\n')}\n\n${indent}<meta property="og:type"`, 'og:type');

    html = notFound
      ? replaceOne(html, /\n[ \t]*<meta property="og:url" content="[^"]*" \/>/, '', 'og:url')
      : replaceOne(html, /<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${esc(url)}" />`, 'og:url');
    html = replaceOne(html, /<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${esc(ogImage)}" />`, 'og:image');
    if (title) html = replaceOne(html, /<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${esc(title)}" />`, 'og:title');
    const pageLang = lang || 'en';
    const social = [
      `<meta property="og:locale" content="${OG_LOCALES[pageLang]}" />`,
      ...codes.filter((c) => c !== pageLang).map((c) => `<meta property="og:locale:alternate" content="${OG_LOCALES[c]}" />`),
      '<meta name="twitter:card" content="summary" />',
    ];
    html = replaceOne(
      html,
      /([ \t]*)<meta\s+property="og:description"\s+content="([^"]*)"\s*\/>/,
      (m, indent, old) => [`${indent}<meta property="og:description" content="${description ? esc(description) : old}" />`, ...social.map((line) => indent + line)].join('\n'),
      'og:description',
    );

    // Without JavaScript (a visitor, or a search engine that does not run
    // the page) the page still says what it is, and its links lead on to the
    // other pages: home to every tool, a tool back home, the front door to
    // every language.
    if (lang) {
      html = replaceOne(
        html,
        /(<noscript>\n?)([ \t]*)[\s\S]*?(\n?[ \t]*<\/noscript>)/,
        (m, open, indent, close) =>
          `${open}${indent}<section class="home-intro">\n${indent}  <h1 class="home-intro__title">${esc(heading)}</h1>\n${indent}  <p class="home-intro__text">${esc(intro)}</p>\n${indent}  <p class="home-intro__text">${needsScript[lang]}</p>\n${linkList(links, `${indent}  `)}\n${indent}</section>${close}`,
        '<noscript>',
      );
      // "#app" would be read against <base href> as B/#app, the front door:
      // without JavaScript (which otherwise takes the click) that is where
      // the skip link would go. The page's own address keeps it on the page.
      html = replaceOne(html, /<a class="skip-link" href="#app">[^<]*<\/a>/, `<a class="skip-link" href="${esc(url)}#app">${esc(text(core, lang, 'skipToContent', 'locales/core.js'))}</a>`, 'skip link');
    } else {
      html = replaceOne(html, /\n([ \t]*)<\/section>(\s*<\/noscript>)/, (m, indent, close) => `\n${linkList(languageLinks, `${indent}  `)}\n${indent}</section>${close}`, '</section></noscript>');
    }
    if (/(?:href|src|content)="\.\//.test(html)) fail(`${url || '404.html'}: a "./" address is left`);
    return html;
  }

  const pages = [];
  pages.push({ file: 'index.html', url: base, lang: null, id: '' });
  for (const lang of codes) {
    pages.push({
      file: `${lang}/index.html`,
      url: pageUrl(lang, '', base),
      lang,
      id: '',
      title: `${SITE_NAME} — ${text(core, lang, 'tagline', 'locales/core.js')}`,
      description: text(core, lang, 'intro', 'locales/core.js'),
      heading: text(core, lang, 'tagline', 'locales/core.js'),
      intro: text(core, lang, 'intro', 'locales/core.js'),
      links: TOOL_IDS.map((id) => ({ href: pageUrl(lang, id, base), text: text(toolStrings[id], lang, 'name', `tools/${id}/strings.js`) })),
    });
    for (const id of TOOL_IDS) {
      const where = `tools/${id}/strings.js`;
      const name = text(toolStrings[id], lang, 'name', where);
      const description = text(toolStrings[id], lang, 'description', where);
      const home = [{ href: pageUrl(lang, '', base), text: text(core, lang, 'allTools', 'locales/core.js') }];
      pages.push({ file: `${lang}/${id}/index.html`, url: pageUrl(lang, id, base), lang, id, title: `${name} — ${SITE_NAME}`, description, heading: name, intro: description, links: home });
    }
  }

  // -------------------------------------------------------------- writing --
  fs.mkdirSync(outDir, { recursive: true });
  for (const name of SERVED) copyTree(path.join(rootDir, name), path.join(outDir, name));
  for (const page of pages) {
    const file = path.join(outDir, page.file);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, render(page));
  }
  // GitHub Pages answers every unknown address in the folder with 404.html
  // (status 404): the app, which shows its own "not found" page.
  fs.writeFileSync(path.join(outDir, '404.html'), render({ lang: null, id: '', url: null, title: SITE_NAME }));

  const sitemap = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...pages.flatMap((page) => [
      '  <url>',
      `    <loc>${esc(page.url)}</loc>`,
      ...alternates(page.id, base).map(([hreflang, href]) => `    <xhtml:link rel="alternate" hreflang="${hreflang}" href="${esc(href)}"/>`),
      '  </url>',
    ]),
    '</urlset>',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(outDir, 'sitemap.xml'), sitemap);

  const robots = fs.readFileSync(path.join(rootDir, 'robots.txt'), 'utf8');
  if (/^\s*sitemap:/im.test(robots)) fail('robots.txt already names a sitemap; the build writes that line');
  fs.writeFileSync(path.join(outDir, 'robots.txt'), `${robots.replace(/\s*$/, '')}\nSitemap: ${new URL('sitemap.xml', base).href}\n`);

  // A returning visitor's browser installs a new offline copy only when sw.js
  // changes, so it carries a hash of everything published (sw.js itself
  // still saying 'dev'): a change to any page is a new version.
  const hash = crypto.createHash('sha256');
  for (const rel of filesUnder(outDir)) {
    hash.update(`${rel}\0`);
    hash.update(crypto.createHash('sha256').update(fs.readFileSync(path.join(outDir, rel))).digest('hex'));
    hash.update('\n');
  }
  const version = hash.digest('hex').slice(0, 16);
  const swOut = path.join(outDir, 'sw.js');
  const stamped = fs.readFileSync(swOut, 'utf8').replace(/^const VERSION = 'dev';$/m, `const VERSION = '${version}';`);
  if (!new RegExp(`^const VERSION = '${version}';$`, 'm').test(stamped)) fail('sw.js: could not write the version');
  fs.writeFileSync(swOut, stamped);

  return { version, pages: pages.map((p) => p.url) };
}

// ------------------------------------------------------------------ command --

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const m = /^--(base-url|out|root)(?:=(.*))?$/.exec(argv[i]);
    if (!m) fail(`unknown argument ${argv[i]}\nusage: node scripts/build-site.mjs --base-url https://example.github.io/repo --out _site`);
    const value = m[2] !== undefined ? m[2] : argv[(i += 1)];
    if (value === undefined) fail(`--${m[1]} needs a value`);
    args[m[1]] = value;
  }
  return args;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const { version, pages } = await build({ baseUrl: args['base-url'], out: args.out || '_site', root: args.root || REPO });
    console.log(`Built ${pages.length} pages and 404.html into ${args.out || '_site'} for ${pages[0]}`);
    console.log(`Version ${version}`);
  } catch (err) {
    const message = err instanceof BuildError ? err.message : err.stack || String(err);
    if (process.env.GITHUB_ACTIONS) console.log(`::error::${message.split('\n')[0]}`);
    console.error(`build-site: ${message}`);
    process.exit(1);
  }
}
