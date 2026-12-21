// The site shell: header, home screen, tool pages, language and theme controls.

import { SITE_NAME, LANGS } from './config.js';
import { t, fmt, getLang, getLangInfo, setLang, useLang, detectLang, matchLanguage, onLangChange, applyDocumentLang } from './i18n.js';
import { PATH_MODE, BASE, pageUrl, alternates, readAddress, readHash } from './address.js';
import { tools, getTool } from './registry.js';
import { h, clear, icon, select, toast, copyText, makeStore, debounce } from './ui.js';

const REPO_URL = 'https://github.com/Arrow123au/wassa22';
const THEME_KEY = 'benri:theme';
const THEMES = ['auto', 'light', 'dark'];

const ICON = {
  search: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'm20 20-4-4'],
  back: ['M19 12H5', 'm11 6-6 6 6 6'],
  auto: ['M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', 'M12 4v16', 'M12 8l5 0', 'M12 12h7.500', 'M12 16h5'],
  light: ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M12 2.500v2', 'M12 19.500v2', 'M2.500 12h2', 'M19.500 12h2', 'm5.300 5.300 1.400 1.400', 'm17.300 17.300 1.400 1.400', 'm5.300 18.700 1.400-1.400', 'm17.300 6.700 1.400-1.400'],
  dark: ['M20 14.500A8 8 0 0 1 9.500 4a8 8 0 1 0 10.500 10.500z'],
};

const app = document.getElementById('app');
let cleanupTool = null;
let renderToken = 0;

// ---------------------------------------------------------------- theme ----

function getTheme() {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return THEMES.includes(v) ? v : 'auto';
  } catch {
    return 'auto';
  }
}

function setTheme(theme) {
  try {
    if (theme === 'auto') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* ignore */
  }
  if (theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  syncThemeColor();
}

/** The browser's own bar takes the page colour of the theme in use. */
function syncThemeColor() {
  const paper = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim();
  if (!paper) return;
  // index.html has one per system scheme; a theme picked here wins over both.
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute('content', paper));
}

// --------------------------------------------------------------- routing ----
//
// Two kinds of address (see address.js). Served from the repository, every
// page is a hash: #/timer. On the published site (PATH_MODE) every page in
// every language has its own, B/ja/timer/, and moving between them is done
// with history.pushState: links are real addresses that work in a new tab
// and that search engines follow, but clicking one does not reload.

/**
 * Hash addresses: what the address names. '' for the home page, a tool id
 * (or a name that is none), null for an address that cannot be read
 * (#/%E0%A4%A), or undefined for a plain in-page anchor (#app, the skip
 * link's target), which is not a page of its own.
 */
function currentRoute() {
  const hash = location.hash;
  if (hash === '' || hash === '#') return '';
  return readHash(hash);
}

/**
 * Path mode: the page the address names, { lang, id } as readAddress()
 * gives it. A #/ address (an old link, or a link a tool wrote) names the
 * page in place of the path, until it is replaced by the page's own address
 * — also on the "not found" page, where the timer's "Open timer" (#/timer)
 * must still lead to the timer.
 */
function currentPage() {
  const page = readAddress(location.href);
  const hash = readHash(location.hash);
  return hash === undefined ? page : { lang: page.lang, id: hash };
}

const isPage = (id) => id === '' || Boolean(id && getTool(id));

/** Where a link to home ('') or a tool leads, in the language in use. */
function pageHref(id = '') {
  return PATH_MODE ? pageUrl(getLang(), id) : `#/${id}`;
}

/**
 * Path mode: the page's own address. B/ (which picks the language by itself)
 * stays B/ unless the page or a ?lang= names a language; the rest of the
 * query and an in-page anchor are kept, ?lang= and a #/ address are not.
 */
function canonical(page, lang) {
  const query = new URLSearchParams(location.search);
  const asked = query.has('lang') && matchLanguage((query.get('lang') || '').trim());
  const url = new URL(page.lang || page.id || asked ? pageUrl(lang, page.id) : BASE);
  if (query.has('lang')) {
    query.delete('lang');
    url.search = query.toString();
  } else url.search = location.search;
  url.hash = readHash(location.hash) === undefined ? location.hash : '';
  return url.href;
}

/** Path mode: puts an address in the address bar, as a new step in the history or in place of this one. */
function setAddress(href, { push = false } = {}) {
  if (href !== location.href) {
    if (push) history.pushState(null, '', href);
    else history.replaceState(history.state, '', href);
  }
  syncSkipLink();
}

/**
 * Path mode: the head describes the page on screen (its own address and its
 * language versions), as the published page of that address does, for
 * search engines that run the page.
 */
function describe() {
  document.querySelectorAll('link[rel="canonical"], link[rel="alternate"][hreflang]').forEach((el) => el.remove());
  const page = currentPage();
  if (!isPage(page.id)) return; // "not found" is no page to point anyone to
  // Arrived from 404.html: its "noindex" is not about this page.
  document.querySelectorAll('meta[name="robots"]').forEach((el) => el.remove());
  const self = page.lang || page.id ? pageUrl(getLang(), page.id) : BASE;
  document.head.append(
    h('link', { rel: 'canonical', href: self }),
    ...alternates(page.id).map(([hreflang, href]) => h('link', { rel: 'alternate', hreflang, href })),
  );
}

let shown = null; // path mode: "lang/id" of the page on screen, or on its way

/**
 * Path mode: show the page the address now names, after a link, back or
 * forward, or a #/ address. Any other form of a page's address (a #/ one,
 * index.html, ?lang=) is replaced by the page's own.
 */
async function followAddress() {
  const page = currentPage();
  const lang = page.lang || detectLang();
  if (isPage(page.id)) setAddress(canonical(page, lang));
  const key = `${lang}/${page.id}`;
  if (key === shown) {
    // The same page (an in-page anchor, or the second of the popstate and
    // hashchange pair a #/ address brings): nothing to draw again.
    describe();
    return;
  }
  shown = key;
  if (await updateBeforeNavigating()) return;
  if (useLang(lang)) drawFrame();
  render({ moveFocus: true });
  // Tools were written when every page was a #/ address, and learn that the
  // page changed from "hashchange" (the timer then puts the time left in front
  // of the new title). pushState fires nothing, so say it the same way.
  try {
    window.dispatchEvent(new HashChangeEvent('hashchange', { newURL: location.href }));
  } catch {
    /* a browser without the constructor: the timer catches up on its next tick */
  }
}

/**
 * Path mode: a click on a link to a page of the site opens it in place.
 * Only a plain click: with a modifier key, the middle button or "open in new
 * tab" the browser follows the real address. Links that start with "#" are
 * meant for this page — an anchor, or a #/ address a tool wrote — which
 * <base href> would otherwise turn into B/#…, the front door.
 */
function onLinkClick(event) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
  if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
  const raw = link.getAttribute('href');
  if (raw.startsWith('#')) {
    event.preventDefault();
    location.hash = raw; // the hashchange (and popstate) that follows opens a #/ address
    return;
  }
  if (readAddress(link.href).id === null) return; // a file, another site, or no page: the browser's job
  event.preventDefault();
  setAddress(link.href, { push: true });
  followAddress();
}

// ---------------------------------------------------------------- header ----

function renderHeader() {
  const langSelect = select(
    LANGS.map((l) => ({ value: l.code, label: l.name })),
    { value: getLang(), onchange: setLang, id: 'lang-select', 'aria-label': t('language') },
  );
  // Each language name is written in its own script, so tag it for fonts and
  // screen readers.
  [...langSelect.options].forEach((opt, i) => {
    opt.lang = LANGS[i].code === 'zh' ? 'zh-Hans' : LANGS[i].code;
  });

  const theme = getTheme();
  const themeLabels = { auto: t('themeAuto'), light: t('themeLight'), dark: t('themeDark') };
  const themeBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--quiet btn--icon',
      id: 'theme-toggle',
      'aria-label': `${t('theme')}: ${themeLabels[theme]}`,
      title: `${t('theme')}: ${themeLabels[theme]}`,
      onclick: () => {
        const next = THEMES[(THEMES.indexOf(getTheme()) + 1) % THEMES.length];
        setTheme(next);
        renderHeader();
        document.getElementById('theme-toggle')?.focus();
        toast(`${t('theme')}: ${{ auto: t('themeAuto'), light: t('themeLight'), dark: t('themeDark') }[next]}`);
      },
    },
    icon(ICON[theme], { size: 20 }),
  );

  const header = h(
    'header',
    { class: 'site-header' },
    h(
      'div',
      { class: 'site-header__inner' },
      h(
        'a',
        { class: 'brand', href: pageHref(), 'aria-label': `${SITE_NAME} — ${t('allTools')}` },
        h('span', { class: 'brand__name' }, SITE_NAME),
        h('span', { class: 'brand__gloss', lang: 'ja', 'aria-hidden': 'true' }, '便利'),
      ),
      h(
        'div',
        { class: 'site-header__controls' },
        h('label', { class: 'visually-hidden', for: 'lang-select' }, t('language')),
        langSelect,
        themeBtn,
      ),
    ),
    h('div', { class: 'ruler', 'aria-hidden': 'true' }),
  );

  const old = document.querySelector('.site-header');
  if (old) old.replaceWith(header);
  else app.before(header);
  measureHeader(header);
}

// ------------------------------------------------- focus and the header ----
//
// The header stays at the top of the window, so a control the keyboard moves
// to must not end up underneath it (WCAG 2.4.11). Browsers scroll a newly
// focused control clear of html's scroll-padding (base.css), which is kept
// equal to the header's height here. Firefox, though, does not scroll while
// any of the control is inside the window, even when the header covers all
// of it; so after Tab the control is checked and, if the header covers any
// of it, scrolled to just below. Only after Tab: a tool that moves the focus
// itself without scrolling, and shows something else (the timer), is left
// as it is.

let headerObserver = null;

/** Keeps --header-size (base.css) equal to the header's height as it wraps and unwraps. */
function measureHeader(header) {
  if (typeof ResizeObserver !== 'function') return; // base.css then allows 5rem
  if (!headerObserver) {
    headerObserver = new ResizeObserver(() => {
      const shown = document.querySelector('.site-header');
      if (shown) document.documentElement.style.setProperty('--header-size', `${Math.ceil(shown.getBoundingClientRect().height)}px`);
    });
  }
  headerObserver.disconnect();
  headerObserver.observe(header);
}

function keepFocusClearOfHeader() {
  // Down from Tab's keydown to the focus it moves (or to the key coming up).
  // Not a timer: Chromium runs those only well after the next input events.
  let tabbing = false;
  const notTabbing = () => {
    tabbing = false;
  };
  window.addEventListener(
    'keydown',
    (event) => {
      tabbing = event.key === 'Tab';
    },
    true,
  );
  window.addEventListener('keyup', notTabbing, true);
  window.addEventListener('pointerdown', notTabbing, true);
  const reveal = (el) => {
    const header = document.querySelector('.site-header');
    if (!header || document.activeElement !== el || header.contains(el)) return;
    // Only what comes after the header can be under it (the skip link is above it).
    if (!(header.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) return;
    const edge = header.getBoundingClientRect().bottom;
    const box = el.getBoundingClientRect();
    if (edge <= 0 || box.top >= edge || (!box.width && !box.height)) return;
    // Room for the focus ring, as scroll-padding leaves (0.5rem).
    const room = parseFloat(getComputedStyle(document.documentElement).fontSize) / 2 || 8;
    window.scrollBy(0, box.top - edge - room);
  };
  document.addEventListener('focusin', (event) => {
    if (!tabbing || !(event.target instanceof Element)) return;
    tabbing = false;
    reveal(event.target);
    // Once more when the browser has done its own scrolling: WebKit scrolls
    // to the focus only then, and Firefox may then still bring back into
    // view the caret of a text box the focus has just left.
    requestAnimationFrame(() => reveal(event.target));
  });
}

function renderFooter() {
  const footer = h(
    'footer',
    { class: 'site-footer' },
    h(
      'div',
      { class: 'site-footer__inner' },
      h('p', null, t('footerPrivacy'), ' ', t('footerOffline')),
      h('p', null, h('a', { href: REPO_URL, rel: 'noopener' }, t('sourceCode'))),
    ),
  );
  const old = document.querySelector('.site-footer');
  if (old) old.replaceWith(footer);
  else app.after(footer);
}

// ------------------------------------------------------------------ home ----

/**
 * Folds the differences people do not type: case, accents ("resume" finds
 * "résumé"), full- and half-width forms, ß, Arabic short vowels and hamza
 * seats, hiragana for katakana, the Hindi nukta and chandrabindu.
 */
function normalize(str) {
  return String(str)
    .toLocaleLowerCase(fmt.locale)
    .normalize('NFKD') // also splits أ into ا + hamza and ザ into サ + mark
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '') // harakat, hamza marks, dagger alef, tatweel
    .replace(/\u0671/g, '\u0627')
    .replace(/\u0649/g, '\u064a') // alef maqsura → ya
    .replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60)) // hiragana → katakana
    .replace(/\u093c/g, '') // nukta: ज़ → ज
    .replace(/\u0901/g, '\u0902'); // chandrabindu → anusvara
}

function toolSearchText(tool) {
  // Match in the current language and in English, so "qr" or "password" still
  // finds things whatever the interface language is.
  const parts = [tool.id, tool.t('name'), tool.t('description'), tool.t('keywords')];
  const en = tool.strings.en || {};
  parts.push(en.name, en.description, en.keywords);
  return normalize(parts.filter(Boolean).join(' '));
}

function renderHome() {
  document.title = `${SITE_NAME} — ${t('tagline')}`;
  setMetaDescription(t('intro'));

  const tray = h('ul', { class: 'tray', id: 'tool-tray' });
  const empty = h('p', { class: 'tray-empty', hidden: true });
  // How many tools are left, said once typing pauses. A region that is in the
  // page from the start is announced reliably; one that appears is not.
  const heard = h('p', { class: 'visually-hidden', role: 'status', id: 'tool-search-status' });
  const announce = debounce((text) => {
    heard.textContent = text;
  }, 600);

  const index = tools.map((tool) => ({ tool, text: toolSearchText(tool) }));

  function draw(query, { say = false } = {}) {
    const q = normalize(query.trim());
    const matches = q ? index.filter((entry) => q.split(/\s+/).every((word) => entry.text.includes(word))) : index;
    if (say) announce(matches.length ? t('resultsCount', { count: fmt.number(matches.length) }) : t('noResults', { query: query.trim() }));
    clear(tray);
    for (const { tool } of matches) {
      tray.append(
        h(
          'li',
          { class: 'tray__cell' },
          h(
            'a',
            { class: 'tray__link', href: pageHref(tool.id) },
            h('span', { class: 'tray__icon' }, icon(tool.icon, { size: 28 })),
            h('span', { class: 'tray__name' }, tool.t('name')),
            h('span', { class: 'tray__desc' }, tool.t('description')),
          ),
        ),
      );
    }
    empty.hidden = matches.length > 0;
    tray.hidden = matches.length === 0;
    empty.textContent = matches.length ? '' : t('noResults', { query: query.trim() });
  }

  const search = h('input', {
    type: 'search',
    class: 'input search__input',
    id: 'tool-search',
    placeholder: t('searchPlaceholder'),
    autocomplete: 'off',
    spellcheck: 'false',
    enterkeyhint: 'search',
    'aria-controls': 'tool-tray',
    oninput: (e) => draw(e.target.value, { say: true }),
    onkeydown: (e) => {
      // Enter also confirms a Japanese, Chinese or Korean input method's
      // conversion; that one must not open a tool.
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
        const first = tray.querySelector('a');
        if (first && search.value.trim()) first.click();
      }
    },
  });

  clear(app).append(
    h(
      'section',
      { class: 'home-intro' },
      h('h1', { class: 'home-intro__title', tabindex: '-1' }, t('tagline')),
      h('p', { class: 'home-intro__text' }, t('intro')),
      h(
        'div',
        { class: 'search' },
        h('label', { class: 'visually-hidden', for: 'tool-search' }, t('searchLabel')),
        h('span', { class: 'search__icon' }, icon(ICON.search, { size: 20 })),
        search,
      ),
    ),
    h('section', { 'aria-label': t('allTools') }, tray, empty, heard),
  );
  draw('');
}

// ------------------------------------------------------------- tool page ----

function setMetaDescription(text) {
  const meta = document.querySelector('meta[name="description"]');
  if (meta) meta.setAttribute('content', text);
}

/** What a tool is handed: its strings, the language in use and the shared helpers. */
function makeCtx(tool) {
  const info = getLangInfo();
  return {
    t: tool.t, // this tool's strings
    tc: t, // shared strings: copy, clear, reset, download, swap, close, add, remove, start, stop
    lang: info.code,
    locale: info.locale,
    dir: info.dir,
    fmt,
    store: makeStore(tool.id),
    toast,
    copy: copyText,
  };
}

/**
 * A tool with something still going (a countdown, say) saves `wake: true` in
 * its store. It is then loaded on whichever page the site opens on and its
 * exported resume(ctx) is called, so a reload elsewhere does not silence it.
 */
function wakeBackgroundTools() {
  for (const tool of tools) {
    if (makeStore(tool.id).get('wake') !== true) continue;
    tool
      .load()
      .then((mod) => {
        if (typeof mod.resume === 'function') mod.resume(makeCtx(tool));
      })
      .catch(() => {});
  }
}

async function renderTool(tool, token) {
  document.title = `${tool.t('name')} — ${SITE_NAME}`;
  setMetaDescription(tool.t('description'));

  const root = h('div', { class: 'tool', id: `tool-${tool.id}`, dataset: { tool: tool.id } });
  const status = h('p', { class: 'tool-status', role: 'status' }, t('loading'));

  clear(app).append(
    h(
      'article',
      { class: 'tool-page' },
      h('a', { class: 'back-link', href: pageHref() }, icon(ICON.back, { size: 18 }), h('span', null, t('allTools'))),
      h(
        'header',
        { class: 'tool-page__header' },
        h('span', { class: 'tool-page__icon' }, icon(tool.icon, { size: 32 })),
        h('div', null, h('h1', { class: 'tool-page__title', tabindex: '-1' }, tool.t('name')), h('p', { class: 'tool-page__desc' }, tool.t('description'))),
      ),
      status,
      root,
    ),
  );

  try {
    const mod = await tool.load();
    if (token !== renderToken) return; // navigated away while loading
    status.remove();
    const result = await mod.default.mount(root, makeCtx(tool));
    if (token !== renderToken) {
      if (typeof result === 'function') result();
      return;
    }
    cleanupTool = typeof result === 'function' ? result : null;
  } catch (err) {
    if (token !== renderToken) return;
    console.error(err);
    clear(root);
    status.remove();
    root.append(
      h(
        'div',
        { class: 'panel stack', role: 'alert' },
        h('p', { class: 'error' }, t('loadError')),
        h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn btn--primary', onclick: () => location.reload() }, t('retry'))),
      ),
    );
  }
}

function renderNotFound() {
  document.title = SITE_NAME;
  setMetaDescription(t('intro'));
  clear(app).append(
    h(
      'section',
      { class: 'home-intro' },
      h('h1', { class: 'home-intro__title', tabindex: '-1' }, t('notFound')),
      h('p', null, h('a', { class: 'back-link', href: pageHref() }, icon(ICON.back, { size: 18 }), h('span', null, t('allTools')))),
    ),
  );
}

// ----------------------------------------------------------------- render ----

function render({ moveFocus = false } = {}) {
  renderToken += 1;
  const token = renderToken;
  if (cleanupTool) {
    try {
      cleanupTool();
    } catch (err) {
      console.error(err);
    }
    cleanupTool = null;
  }

  let id;
  if (PATH_MODE) id = currentPage().id;
  else {
    const route = currentRoute();
    id = route === undefined ? '' : route; // a bare #app opens the home page
  }
  const tool = id ? getTool(id) : null;
  document.body.dataset.view = tool ? 'tool' : 'home';

  if (id === '') renderHome();
  else if (tool) renderTool(tool, token);
  else renderNotFound();
  if (PATH_MODE) describe();

  if (moveFocus) {
    window.scrollTo(0, 0);
    app.querySelector('h1')?.focus({ preventScroll: true });
  }
}

/** The skip link is in index.html; give it this language's words. */
function renderSkipLink() {
  const link = document.querySelector('.skip-link');
  if (link) link.textContent = t('skipToContent');
}

/**
 * Path mode: with <base href>, the skip link's "#app" would name B/#app.
 * Its click is handled below, but its address should still be this page's.
 */
function syncSkipLink() {
  const link = document.querySelector('.skip-link');
  if (link && PATH_MODE) link.setAttribute('href', `${location.href.split('#')[0]}#app`);
}

/** Everything around the page that has words in it. */
function drawFrame() {
  renderSkipLink();
  renderHeader();
  renderFooter();
}

/**
 * Path mode: the language was picked in the menu. The same page in that
 * language takes the place of this one in the history (the back button
 * still leads where it did), drawn without a reload.
 */
function showInNewLanguage() {
  const page = currentPage();
  if (!isPage(page.id)) {
    render(); // "not found" has no address in another language
    return;
  }
  const lang = getLang();
  const href = canonical({ lang, id: page.id }, lang);
  shown = `${lang}/${page.id}`;
  if (!page.id) {
    setAddress(href);
    render();
    return;
  }
  // Tools that keep what was typed through a change of language, and forget
  // it once the person leaves, check as they close that the address still
  // names them as #/<id>, as it did when every page was a #/ address. For
  // that moment it does.
  setAddress(`${href.split('#')[0]}#/${page.id}`);
  render();
  setAddress(href);
}

// --------------------------------------------------------------- updates ----

const FOCUS_AFTER_RELOAD = 'benri:focus-heading';
let updateRequested = false;
let lastUpdateCheck = Date.now();

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // The new version this tab asked for has taken over: load every file
    // from it, at the address the person was going to.
    if (updateRequested) location.reload();
  });
  if (location.protocol !== 'https:') return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

/**
 * Called when the person moves to another page, the moment when nothing is
 * lost by reloading. If a new version of the site has been saved and waits,
 * and this is the site's only tab, it takes over and the page reloads at the
 * new address. Returns true when that is happening.
 */
async function updateBeforeNavigating() {
  if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) return false;
  let reg;
  try {
    reg = await navigator.serviceWorker.getRegistration();
  } catch {
    return false;
  }
  if (!reg) return false;
  // A tab left open for days still looks for new versions now and then.
  if (Date.now() - lastUpdateCheck > 60 * 60 * 1000) {
    lastUpdateCheck = Date.now();
    reg.update().catch(() => {});
  }
  const waiting = reg.waiting;
  if (!waiting) return false;
  updateRequested = true;
  const taking = await new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = (event) => resolve(event.data === true);
    setTimeout(() => resolve(false), 1000);
    waiting.postMessage('activate-if-alone', [channel.port2]);
  });
  updateRequested = taking;
  if (!taking) return false;
  try {
    sessionStorage.setItem(FOCUS_AFTER_RELOAD, '1');
  } catch {
    /* the heading just is not focused */
  }
  setTimeout(() => location.reload(), 3000); // if the hand-over never arrives
  return true;
}

function start() {
  applyDocumentLang();
  drawFrame();
  let focusHeading = false;
  try {
    focusHeading = sessionStorage.getItem(FOCUS_AFTER_RELOAD) === '1';
    sessionStorage.removeItem(FOCUS_AFTER_RELOAD);
  } catch {
    /* storage blocked */
  }
  if (PATH_MODE) {
    // An old address (B/#/timer, B/?lang=ko, B/index.html) or another form of
    // this one becomes the page's own, without a reload.
    const page = currentPage();
    if (isPage(page.id)) setAddress(canonical(page, getLang()));
    else syncSkipLink();
    shown = `${getLang()}/${page.id}`;
  }
  render({ moveFocus: focusHeading });
  syncThemeColor();
  wakeBackgroundTools();
  keepFocusClearOfHeader();

  window.addEventListener('hashchange', async (event) => {
    if (PATH_MODE) {
      if (event.isTrusted) followAddress(); // not the one followAddress() sends to the tools
      return;
    }
    if (currentRoute() === undefined) return; // an in-page anchor, not a page
    if (await updateBeforeNavigating()) return;
    render({ moveFocus: true });
  });
  if (PATH_MODE) {
    window.addEventListener('popstate', () => followAddress());
    document.addEventListener('click', onLinkClick);
  }
  // The skip link moves focus without changing the address: #app is not a
  // page, and the back button should not have to step over it.
  document.querySelector('.skip-link')?.addEventListener('click', (event) => {
    event.preventDefault();
    app.focus();
  });
  onLangChange(() => {
    drawFrame();
    if (PATH_MODE) showInNewLanguage();
    else render();
    document.getElementById('lang-select')?.focus();
  });
  const scheme = window.matchMedia('(prefers-color-scheme: dark)');
  // Safari before 14 has only the older addListener.
  if (scheme.addEventListener) scheme.addEventListener('change', syncThemeColor);
  else if (scheme.addListener) scheme.addListener(syncThemeColor);

  registerServiceWorker();
}

start();
