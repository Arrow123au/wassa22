// The published site as search engines and link previews read it, without a
// browser: a page for every language and tool, each in its language, with its
// own address, its language versions, and nothing that breaks at its depth;
// a sitemap with every page; 404.html; robots.txt.
//
// Without SITE_DIR this builds a copy with scripts/build-site.mjs and also
// checks that the build stops on mistakes. With SITE_DIR (and SITE_URL, the
// address it was built for), the deploy workflow checks the folder it is
// about to publish.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LANGS, TOOL_IDS, SITE_NAME } from '../assets/js/config.js';
import core from '../locales/core.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(REPO, 'scripts/build-site.mjs');
const CODES = LANGS.map((l) => l.code);
const TAG = (code) => (code === 'zh' ? 'zh-Hans' : code);
const OG = { en: 'en_US', ja: 'ja_JP', zh: 'zh_CN', es: 'es_LA', fr: 'fr_FR', de: 'de_DE', pt: 'pt_BR', ko: 'ko_KR', ar: 'ar_AR', hi: 'hi_IN' };
const strings = Object.fromEntries(await Promise.all(TOOL_IDS.map(async (id) => [id, (await import(`../tools/${id}/strings.js`)).default])));

let SITE;
let B; // the site's address, with its trailing slash
let tmp = null;
if (process.env.SITE_DIR) {
  SITE = path.resolve(process.env.SITE_DIR);
  assert.ok(process.env.SITE_URL, 'SITE_URL (the address the site was built for) is needed with SITE_DIR');
  B = `${process.env.SITE_URL.replace(/\/+$/, '')}/`;
} else {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'benri-site-'));
  SITE = path.join(tmp, 'site');
  B = 'https://example.github.io/benri/';
  execFileSync(process.execPath, [SCRIPT, '--base-url', 'https://example.github.io/benri', '--out', SITE], { encoding: 'utf8', stdio: 'pipe' });
}
test.after(() => {
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

// ------------------------------------------------------------- reading ----

const decode = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** Every <tag …> in the page as { at, attrs }. */
function tags(html, name) {
  return [...html.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'gi'))].map((m) => ({
    at: m.index,
    attrs: Object.fromEntries([...m[1].matchAll(/([\w:-]+)="([^"]*)"/g)].map((a) => [a[1].toLowerCase(), decode(a[2])])),
  }));
}

function head(html) {
  const metaName = (n) => tags(html, 'meta').filter((t) => t.attrs.name === n).map((t) => t.attrs.content);
  const metaProp = (p) => tags(html, 'meta').filter((t) => t.attrs.property === p).map((t) => t.attrs.content);
  const links = tags(html, 'link');
  return {
    html: tags(html, 'html')[0].attrs,
    base: tags(html, 'base'),
    title: decode(/<title>([^<]*)<\/title>/.exec(html)?.[1] ?? ''),
    description: metaName('description'),
    robots: metaName('robots'),
    twitter: metaName('twitter:card'),
    canonical: links.filter((l) => l.attrs.rel === 'canonical').map((l) => l.attrs.href),
    alternates: links.filter((l) => l.attrs.rel === 'alternate').map((l) => [l.attrs.hreflang, l.attrs.href]),
    og: (p) => metaProp(`og:${p}`),
    noscript: /<noscript>([\s\S]*?)<\/noscript>/.exec(html)?.[1] ?? '',
    skip: /<a class="skip-link" href="[^"]*">([^<]*)<\/a>/.exec(html)?.[1],
    skipHref: decode(/<a class="skip-link" href="([^"]*)">/.exec(html)?.[1] ?? ''),
  };
}

const read = (rel) => fs.readFileSync(path.join(SITE, rel), 'utf8');
const url = (lang, id = '') => `${B}${lang}/${id ? `${id}/` : ''}`;
const fileOf = (address) => {
  assert.ok(address.startsWith(B), `${address} is not on the site`);
  const rel = decodeURIComponent(new URL(address).pathname.slice(new URL(B).pathname.length));
  return rel === '' || rel.endsWith('/') ? `${rel}index.html` : rel;
};

/** What the site should be: every page, front door first. */
const PAGES = [
  { file: 'index.html', url: B, lang: null, id: '' },
  ...CODES.flatMap((lang) => [{ file: `${lang}/index.html`, url: url(lang), lang, id: '' }, ...TOOL_IDS.map((id) => ({ file: `${lang}/${id}/index.html`, url: url(lang, id), lang, id }))]),
];

/** The language versions every version of a page lists, itself included (x-default: B/ for home, English for a tool). */
const cluster = (id) => [['x-default', id ? url('en', id) : B], ...CODES.map((code) => [TAG(code), url(code, id)])];

// --------------------------------------------------------------- pages ----

test('there is a page for every language and tool, and no other', () => {
  const html = (dir) =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .flatMap((e) => (e.isDirectory() ? html(path.join(dir, e.name)) : e.name.endsWith('.html') ? [path.relative(SITE, path.join(dir, e.name)).split(path.sep).join('/')] : []));
  const found = html(SITE).filter((f) => !f.startsWith('tools/') && !f.startsWith('assets/'));
  assert.deepEqual(found.sort(), [...PAGES.map((p) => p.file), '404.html'].sort());
  assert.equal(PAGES.length, 1 + CODES.length * (1 + TOOL_IDS.length));
});

test('each page is in its language, with its own title, description, address and language versions', () => {
  for (const page of PAGES) {
    const h = head(read(page.file));
    const where = page.file;
    const lang = page.lang || 'en';
    const name = page.id ? strings[page.id][lang].name : null;
    const title = page.lang ? (page.id ? `${name} — ${SITE_NAME}` : `${SITE_NAME} — ${core[lang].tagline}`) : `${SITE_NAME} — ${core.en.tagline}`;
    const description = page.id ? strings[page.id][lang].description : page.lang ? core[lang].intro : null;

    assert.equal(h.html.lang, TAG(lang), where);
    assert.equal(h.html.dir, lang === 'ar' ? 'rtl' : 'ltr', where);
    assert.equal(h.html['data-routing'], 'path', where);
    assert.equal(h.title, title, where);
    assert.equal(h.description.length, 1, where);
    if (description) assert.equal(h.description[0], description, where);
    assert.deepEqual(h.canonical, [page.url], `${where}: canonical`);
    assert.deepEqual(h.alternates, cluster(page.id), `${where}: hreflang`);
    assert.deepEqual(h.og('url'), [page.url], where);
    assert.deepEqual(h.og('title'), [title], where);
    if (description) assert.deepEqual(h.og('description'), [description], where);
    assert.deepEqual(h.og('locale'), [OG[lang]], where);
    assert.deepEqual(h.og('locale:alternate').sort(), CODES.filter((c) => c !== lang).map((c) => OG[c]).sort(), where);
    assert.deepEqual(h.og('image'), [`${B}assets/icons/icon-512.png`], where);
    assert.deepEqual(h.twitter, ['summary'], where);
    assert.deepEqual(h.robots, [], where);
    if (page.lang) {
      // Without JavaScript: the page's own heading and description, and why
      // it needs JavaScript, in its language.
      assert.match(h.noscript, new RegExp(`<h1 class="home-intro__title">${(name || core[lang].tagline).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</h1>`), where);
      assert.match(h.noscript, /JavaScript/, where);
      assert.equal(h.skip, core[lang].skipToContent, where);
    }
    // The skip link stays on the page (with <base href>, "#app" would be the front door's).
    assert.equal(new URL(h.skipHref, B).href, `${page.url}#app`, `${where}: skip link`);
    // …and its links lead on, so that a search engine that does not run the
    // page finds every other page: home to each tool, a tool back home, the
    // front door to each language.
    const links = [...h.noscript.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((m) => [decode(m[1]), decode(m[2])]);
    const expected = !page.lang ? LANGS.map((l) => [url(l.code), l.name]) : page.id ? [[url(lang), core[lang].allTools]] : TOOL_IDS.map((id) => [url(lang, id), strings[id][lang].name]);
    assert.deepEqual(links, expected, `${where}: links without JavaScript`);
  }
});

test('language versions are complete, absolute and reciprocal', () => {
  const listed = new Map(PAGES.map((p) => [p.url, head(read(p.file)).alternates]));
  for (const page of PAGES) {
    const own = listed.get(page.url);
    assert.ok(own.some(([, href]) => href === page.url), `${page.url} does not list itself`);
    assert.equal(new Set(own.map(([lang]) => lang)).size, own.length, `${page.url}: a language twice`);
    for (const [hreflang, href] of own) {
      assert.match(href, /^https?:\/\//, `${page.url}: ${hreflang} is not absolute`);
      const back = listed.get(href);
      assert.ok(back, `${page.url} names ${href} (${hreflang}), which is not a page`);
      const mine = own.find(([, h]) => h === page.url)[0];
      assert.ok(back.some(([l, h]) => l === mine && h === page.url), `${href} does not name ${page.url} back`);
    }
  }
});

test('no address in a page breaks at its depth', () => {
  const root = new URL(B).pathname;
  for (const file of [...PAGES.map((p) => p.file), '404.html']) {
    const html = read(file);
    const bases = tags(html, 'base');
    assert.equal(bases.length, 1, `${file}: one <base>`);
    assert.equal(bases[0].attrs.href, B, `${file}: <base href>`);
    const refs = ['link', 'script', 'a', 'img', 'meta'].flatMap((name) =>
      tags(html, name).flatMap((t) =>
        Object.entries(t.attrs)
          .filter(([k]) => k === 'href' || k === 'src' || (k === 'content' && /^og:(url|image)$/.test(t.attrs.property || '')))
          .map(([, value]) => ({ at: t.at, value, tag: name, rel: t.attrs.rel })),
      ),
    );
    for (const ref of refs) {
      if (ref.value.startsWith('#')) assert.ok(file === 'index.html' || file === '404.html', `${file}: ${ref.value} would lead to the front door`);
      if (ref.value.startsWith('#')) continue; // the front door's own skip link; 404.html's is handled by the app
      const absolute = /^[a-z][a-z0-9+.-]*:/i.test(ref.value);
      // Search engines and link previews do not all honour <base>: what they read is absolute.
      if (ref.tag === 'meta' || ref.rel === 'canonical' || ref.rel === 'alternate') assert.ok(absolute, `${file}: ${ref.value} is relative`);
      if (!absolute) assert.ok(ref.at > bases[0].at, `${file}: ${ref.value} comes before <base>`);
      assert.ok(!ref.value.startsWith('/'), `${file}: ${ref.value} starts at the server's root, not the site's`);
      const target = new URL(ref.value, B);
      if (target.origin !== new URL(B).origin) continue;
      assert.ok(target.pathname.startsWith(root), `${file}: ${ref.value} leaves the site`);
      assert.ok(fs.existsSync(path.join(SITE, fileOf(target.href.split(/[?#]/)[0]))), `${file}: ${ref.value} is not published`);
    }
  }
});

test('404.html is the app, kept out of search results', () => {
  const h = head(read('404.html'));
  assert.deepEqual([...h.noscript.matchAll(/<a href="([^"]*)"/g)].map((m) => m[1]), CODES.map((code) => url(code)), 'without JavaScript, a way on to each language');
  assert.equal(h.html['data-routing'], 'path');
  assert.equal(h.title, SITE_NAME);
  assert.deepEqual(h.robots, ['noindex']);
  assert.deepEqual(h.canonical, []);
  assert.deepEqual(h.alternates, []);
  assert.deepEqual(h.og('url'), []);
  assert.match(read('404.html'), /<script type="module" src="assets\/js\/app\.js"><\/script>/);
});

test('the front door and every page keep the strict Content-Security-Policy and no inline script', () => {
  const shell = fs.readFileSync(path.join(REPO, 'index.html'), 'utf8');
  const policy = (html) => tags(html, 'meta').find((t) => t.attrs['http-equiv'] === 'Content-Security-Policy')?.attrs.content;
  for (const file of [...PAGES.map((p) => p.file), '404.html']) {
    const html = read(file);
    assert.equal(policy(html), policy(shell), file);
    for (const script of tags(html, 'script')) assert.ok(script.attrs.src, `${file}: an inline script`);
    assert.doesNotMatch(html, /\sstyle="|\son[a-z]+="/i, `${file}: inline style or handler`);
  }
});

// ------------------------------------------------- sitemap and robots ----

/** Null if the document is well-formed XML, else what is wrong. Enough XML for a sitemap: elements, attributes, entities. */
function xmlProblem(xml) {
  const decl = /^<\?xml version="1\.0" encoding="UTF-8"\?>\s*/.exec(xml);
  if (!decl) return 'no XML declaration at the start';
  const entity = '&(?:amp|lt|gt|quot|apos|#\\d+|#x[\\da-fA-F]+);';
  const tag = new RegExp(`<(/?)([A-Za-z_][\\w.-]*(?::[A-Za-z_][\\w.-]*)?)((?:\\s+[A-Za-z_][\\w.:-]*\\s*=\\s*"(?:[^"<&]|${entity})*")*)\\s*(/?)>`, 'y');
  const stack = [];
  let roots = 0;
  let pos = decl[0].length;
  while (pos < xml.length) {
    const lt = xml.indexOf('<', pos);
    const text = xml.slice(pos, lt === -1 ? xml.length : lt);
    if (new RegExp(`&(?!${entity.slice(1)})`).test(text)) return `a bare & near ${pos}`;
    if (text.trim() && !stack.length) return 'text outside the root element';
    if (lt === -1) break;
    tag.lastIndex = lt;
    const m = tag.exec(xml);
    if (!m) return `a malformed tag at ${lt}: ${xml.slice(lt, lt + 60)}`;
    const [, close, name, attrs, selfClose] = m;
    if (close) {
      if (attrs.trim() || selfClose) return `a malformed end tag </${name}>`;
      if (stack.pop() !== name) return `</${name}> does not close the open element`;
    } else {
      const names = [...attrs.matchAll(/([\w.:-]+)\s*=/g)].map((a) => a[1]);
      if (new Set(names).size !== names.length) return `<${name}> has an attribute twice`;
      if (!stack.length) roots += 1;
      if (!selfClose) stack.push(name);
    }
    pos = tag.lastIndex;
  }
  if (stack.length) return `<${stack[stack.length - 1]}> is not closed`;
  return roots === 1 ? null : `${roots} root elements`;
}

test('the XML check itself catches what it should', () => {
  assert.equal(xmlProblem('<?xml version="1.0" encoding="UTF-8"?>\n<a x="1"><b/><c>t &amp; u</c></a>\n'), null);
  for (const bad of ['<a></a>', '<?xml version="1.0" encoding="UTF-8"?><a><b></a></b>', '<?xml version="1.0" encoding="UTF-8"?><a>&</a>', '<?xml version="1.0" encoding="UTF-8"?><a/><b/>', '<?xml version="1.0" encoding="UTF-8"?><a x=1/>', '<?xml version="1.0" encoding="UTF-8"?><a>']) {
    assert.ok(xmlProblem(bad), bad);
  }
});

test('sitemap.xml is well-formed and lists every page with its language versions', () => {
  const xml = read('sitemap.xml');
  assert.equal(xmlProblem(xml), null);
  assert.match(xml, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9" xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml">/);
  const entries = [...xml.matchAll(/<url>\s*<loc>([^<]*)<\/loc>([\s\S]*?)<\/url>/g)].map((m) => ({
    loc: decode(m[1]),
    alternates: [...m[2].matchAll(/<xhtml:link rel="alternate" hreflang="([^"]+)" href="([^"]+)"\/>/g)].map((a) => [a[1], decode(a[2])]),
  }));
  assert.equal((xml.match(/<url>/g) || []).length, entries.length);
  assert.deepEqual(entries.map((e) => e.loc), PAGES.map((p) => p.url));
  for (const [i, entry] of entries.entries()) assert.deepEqual(entry.alternates, cluster(PAGES[i].id), entry.loc);
});

test('robots.txt names the sitemap and keeps what the repository says', () => {
  const robots = read('robots.txt');
  assert.match(robots, new RegExp(`^Sitemap: ${B.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}sitemap\\.xml$`, 'm'));
  for (const line of fs.readFileSync(path.join(REPO, 'robots.txt'), 'utf8').split('\n').filter(Boolean)) assert.ok(robots.split('\n').includes(line), line);
});

// ------------------------------------------------------------ mistakes ----

/** A copy of the repository as a checkout would have it, to break on purpose. */
function checkout() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'benri-break-'));
  const skip = new Set(['.git', '.claude', 'node_modules', 'test-results', '_site']);
  fs.cpSync(REPO, dir, { recursive: true, filter: (src) => !path.relative(REPO, src).split(path.sep).some((part) => skip.has(part)) });
  return dir;
}

const run = (cwd, ...args) => spawnSync(process.execPath, ['scripts/build-site.mjs', ...args], { cwd, encoding: 'utf8' });

test('the build stops, with a message, on anything missing or inconsistent', { skip: Boolean(process.env.SITE_DIR) }, () => {
  const dir = checkout();
  try {
    const expectFailure = (pattern, ...args) => {
      const out = path.join(dir, '_site');
      const result = run(dir, ...args);
      assert.notEqual(result.status, 0, `${args.join(' ')} should fail:\n${result.stdout}`);
      assert.match(result.stderr, pattern, args.join(' '));
      fs.rmSync(out, { recursive: true, force: true });
    };
    const good = ['--base-url', 'https://example.github.io/benri', '--out', '_site'];
    expectFailure(/no --base-url/, '--out', '_site');
    expectFailure(/no --base-url/, '--base-url', '', '--out', '_site');
    expectFailure(/https:\/\//, '--base-url', 'http://example.github.io/benri', '--out', '_site');
    expectFailure(/not an address/, '--base-url', 'example.github.io', '--out', '_site');
    expectFailure(/plain folder address/, '--base-url', 'https://example.github.io/benri?x=1', '--out', '_site');
    expectFailure(/unknown argument/, ...good, '--fast');
    expectFailure(/write over the repository/, '--base-url', 'https://example.github.io/benri', '--out', '.');
    expectFailure(/inside tools/, '--base-url', 'https://example.github.io/benri', '--out', 'tools/x');
    fs.mkdirSync(path.join(dir, 'old'));
    fs.writeFileSync(path.join(dir, 'old', 'keep.txt'), 'mine');
    expectFailure(/not an empty folder/, '--base-url', 'https://example.github.io/benri', '--out', 'old');
    assert.equal(fs.readFileSync(path.join(dir, 'old', 'keep.txt'), 'utf8'), 'mine', 'nothing of it was touched');

    // Broken sources: each is put back before the next.
    const breakFile = (rel, change, pattern) => {
      const file = path.join(dir, rel);
      const before = fs.existsSync(file) ? fs.readFileSync(file) : null;
      change(file);
      expectFailure(pattern, ...good);
      if (before === null) fs.rmSync(file, { force: true });
      else fs.writeFileSync(file, before);
    };
    breakFile('robots.txt', (f) => fs.rmSync(f), /robots\.txt is missing/);
    breakFile('tools/timer/tool.js', (f) => fs.rmSync(f), /tools\/timer\/tool\.js is missing/);
    breakFile('tools/timer/strings.js', (f) => fs.writeFileSync(f, 'export default { en: { name: "Timer" } };'), /"description" is missing in en|"name" is missing in ja/);
    breakFile('locales/core.js', (f) => fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/^(\s*)tagline: '[^']*',\n/m, '')), /"tagline" is missing in en/);
    breakFile('sw.js', (f) => fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(", 'hi'];", '];')), /LANG_CODES differs/);
    breakFile('sw.js', (f) => fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace("const VERSION = 'dev';", "const VERSION = 'abc';")), /VERSION/);
    breakFile('index.html', (f) => fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/<meta property="og:type"[^>]*>/, '')), /og:type/);
    breakFile('index.html', (f) => fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/<li lang="ko">[^<]*<\/li>/, '')), /<noscript> has no sentence in ko/);

    // And it works again once all is well.
    const ok = run(dir, ...good);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /^Version [0-9a-f]{16}$/m);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the build writes every string as it is, and publishes no dotfiles', { skip: Boolean(process.env.SITE_DIR) }, () => {
  const dir = checkout();
  try {
    // "$&" and "$'" mean something in a replacement string; quotes, < and &
    // need escaping in an attribute.
    const odd = `Minuteur $& $' $1 "l'heure" <b> & co`;
    const file = path.join(dir, 'tools/timer/strings.js');
    const source = fs.readFileSync(file, 'utf8');
    const fr = source.indexOf('\n  fr:');
    const at = source.indexOf('name:', fr);
    fs.writeFileSync(file, `${source.slice(0, at)}name: ${JSON.stringify(odd)},${source.slice(source.indexOf('\n', at))}`);
    for (const junk of ['tools/timer/.DS_Store', 'assets/.editorconfig', 'locales/.gitkeep']) fs.writeFileSync(path.join(dir, junk), 'x');
    const result = run(dir, '--base-url', 'https://example.github.io/benri', '--out', '_site');
    assert.equal(result.status, 0, result.stderr);
    const html = fs.readFileSync(path.join(dir, '_site/fr/timer/index.html'), 'utf8');
    const h = head(html);
    assert.equal(h.title, `${odd} — ${SITE_NAME}`);
    assert.deepEqual(h.og('title'), [`${odd} — ${SITE_NAME}`]);
    assert.match(h.noscript, /<h1 class="home-intro__title">Minuteur \$&amp; \$' \$1 &quot;l'heure&quot; &lt;b&gt; &amp; co<\/h1>/);
    const listed = [];
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : listed.push(e.name)));
    walk(path.join(dir, '_site'));
    assert.deepEqual(listed.filter((name) => name.startsWith('.')), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
