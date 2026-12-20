// The site shell: header, home screen, tool pages, language and theme controls.

import { SITE_NAME, LANGS } from './config.js';
import { t, fmt, getLang, getLangInfo, setLang, onLangChange, applyDocumentLang } from './i18n.js';
import { tools, getTool } from './registry.js';
import { h, clear, icon, select, toast, copyText, makeStore } from './ui.js';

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

function syncThemeColor() {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const paper = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim();
  if (paper) meta.setAttribute('content', paper);
}

// --------------------------------------------------------------- routing ----

function currentRoute() {
  const raw = decodeURIComponent(location.hash.replace(/^#\/?/, '')).trim();
  // Only the first segment names a tool; tools may use the rest themselves.
  const id = raw.split(/[/?]/)[0];
  return id;
}

function toolHref(id) {
  return `#/${id}`;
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
        { class: 'brand', href: '#/', 'aria-label': `${SITE_NAME} — ${t('allTools')}` },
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

function normalize(str) {
  return String(str).toLocaleLowerCase(fmt.locale).normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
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
  const empty = h('p', { class: 'tray-empty', role: 'status', hidden: true });

  const index = tools.map((tool) => ({ tool, text: toolSearchText(tool) }));

  function draw(query) {
    const q = normalize(query.trim());
    const matches = q ? index.filter((entry) => q.split(/\s+/).every((word) => entry.text.includes(word))) : index;
    clear(tray);
    for (const { tool } of matches) {
      tray.append(
        h(
          'li',
          { class: 'tray__cell' },
          h(
            'a',
            { class: 'tray__link', href: toolHref(tool.id) },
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
    oninput: (e) => draw(e.target.value),
    onkeydown: (e) => {
      if (e.key === 'Enter') {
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
    h('section', { 'aria-label': t('allTools') }, tray, empty),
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
      h('a', { class: 'back-link', href: '#/' }, icon(ICON.back, { size: 18 }), h('span', null, t('allTools'))),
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
  clear(app).append(
    h(
      'section',
      { class: 'home-intro' },
      h('h1', { class: 'home-intro__title', tabindex: '-1' }, t('notFound')),
      h('p', null, h('a', { class: 'back-link', href: '#/' }, icon(ICON.back, { size: 18 }), h('span', null, t('allTools')))),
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

  const id = currentRoute();
  const tool = id ? getTool(id) : null;
  document.body.dataset.view = tool ? 'tool' : 'home';

  if (!id) renderHome();
  else if (tool) renderTool(tool, token);
  else renderNotFound();

  if (moveFocus) {
    window.scrollTo(0, 0);
    app.querySelector('h1')?.focus({ preventScroll: true });
  }
}

function start() {
  applyDocumentLang();
  renderHeader();
  renderFooter();
  render();
  syncThemeColor();
  wakeBackgroundTools();

  window.addEventListener('hashchange', () => render({ moveFocus: true }));
  onLangChange(() => {
    renderHeader();
    renderFooter();
    render();
    document.getElementById('lang-select')?.focus();
  });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncThemeColor);

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
}

start();
