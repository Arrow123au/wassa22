# How a Benri tool is built

Benri is a static site with **no build step for development and no
dependencies**: plain ES modules, served as files. It must work from any
sub-path (GitHub Pages serves it at `/wassa22/`) and at any depth below it (see
*Addresses* below), offline, on a five-year-old phone, in ten languages
including right-to-left Arabic. Read this page and the reference tool
(`tools/text-counter/`) before writing a tool.

## Files

Each tool owns one folder and one test file. Touch nothing else.

```
tools/<id>/tool.js      the tool (default export with mount())
tools/<id>/strings.js   every string the tool shows, in all ten languages
tools/<id>/…            anything else the tool needs (data, vendored code)
tests/<id>.test.mjs     tests
```

The tool is already listed in `assets/js/registry.js` and `sw.js`; do not edit
those. All imports are **relative** (`../../assets/js/ui.js`) — never start a
path with `/`.

## tool.js

```js
import { h, field, select, segmented, copyButton, numberInput, readNumber, debounce, nextId, icon, clear } from '../../assets/js/ui.js';

export default {
  mount(root, ctx) {
    // build the UI inside `root`
    return () => { /* optional cleanup: stop timers, remove window listeners */ };
  },
};
```

`mount` is called every time the tool page opens **and again whenever the
language changes** (after the cleanup function runs). Keep what the person
entered in `ctx.store` so it survives that — except secrets and private text
(passwords, pasted text), which must never be stored.

`ctx`:

| | |
|---|---|
| `ctx.t(key, vars?)` | this tool's string in the current language (`{name}` placeholders) |
| `ctx.tc(key)` | shared words: `copy copied clear reset download swap close add remove start stop` |
| `ctx.lang` | `en ja zh es fr de pt ko ar hi` |
| `ctx.locale` | BCP 47 tag for `Intl.*` (Arabic and Hindi are pinned to Latin digits) |
| `ctx.dir` | `ltr` or `rtl` |
| `ctx.fmt` | `number(n, opts)`, `date(d, opts)`, `list(items)`, `plural(n)`, `relative(n, unit)` — all in the current locale |
| `ctx.store` | `get(key, fallback)`, `set(key, value)`, `remove(key)` — JSON in localStorage, namespaced to the tool, never throws |
| `ctx.toast(msg)` | brief confirmation, announced to screen readers |
| `ctx.copy(text)` | copy to clipboard and confirm |

`ctx.fmt` never throws for options a browser is too old for: without unit
formatting (before 2021) `fmt.number(5, { style: 'unit', unit: 'minute' })`
gives `5 minute`, and `fmt.list` joins with commas. If a tool has better
wording for that case, it calls `Intl` itself inside `try`/`catch`. Passing a
value the browser cannot format (a `BigInt` on old Safari) still throws. A
decimal *string* handed to `Intl.NumberFormat` is turned into a floating-point
number on Safari before 15.4 and Chrome before 106, so digits past the 15th
are lost there.

**Old browsers and damaged storage.** `mount` must not throw on a browser from
2020–21 (no `Object.hasOwn`, `.at()`, `findLast`, `structuredClone`,
`Intl.Segmenter`, `Intl.ListFormat`), nor when anything it saved comes back as
the wrong type or as nonsense. `tests/resilience.test.mjs` checks both for
every tool.

`h()` skips `null`/`false` children, but the browser's own `el.append(null)`
writes the text "null" — pass possibly-empty children through `h()`. It
refuses to make markup that could run script: it throws for `script`, `base`,
`object` and `embed` and for an `on…` prop that is not a function, and leaves
out `javascript:` addresses. A `style` string is applied through
`el.style.cssText`, which the Content-Security-Policy allows. Use `clear(el)`
rather than `el.replaceChildren()`, which Chrome before 86 and Safari before 14
do not have.

**Exact numbers.** `parseLocaleNumber` gives a double. A tool that does exact
decimal arithmetic calls `parseLocaleDecimal(text, ctx.locale)` instead: the
same reading, digit for digit, as `{ text: '-1234.50', value: -1234.5 }` (plain
ASCII, never `+`, `e-7` style exponent) or `null`. Do not write your own tidying
of separators, digits and signs: it will drift from the shared one.

**Signs in Arabic.** `Intl` writes an invisible direction mark before the sign
of every signed number in Arabic, also with Latin digits (`ctx.locale` is
`ar-u-nu-latn`): `fmt.number(-5)` is `"\u200e-5"`, `fmt.number(-5, { style:
'unit', unit: 'kilometer' })` is `"\u200e-5 كم"`, and `signDisplay: 'always'`
gives `"\u200e+5"`. So in Arabic `text.startsWith('-')`, `/^-?\d/`, splitting a
figure from its unit at the first space, and string equality in tests all go
wrong. Keep `Intl`'s string whole for display (never rebuild it as `'-' + n +
' ' + unit`: in a right-to-left line the minus then lands on the wrong side),
put a figure you show alone in an `ltr` element, read text back only through
`parseLocaleNumber`/`parseLocaleDecimal` (they drop the marks), and in tests
compare with `.replace(/[\u061c\u200e\u200f]/g, '')`.

**Several tabs.** Every tab of the site shares one `localStorage`. A tool whose
saved state another tab can change (a list of cities, a running timer) keeps
what it last read or wrote, and before writing compares that with what is in
storage now: if another tab changed it, take that change in (or merge) instead
of writing over it with an older picture. Listen for the `storage` event to
redraw, and remove the listener in the cleanup function.

```js
let seen = JSON.stringify(ctx.store.get('cities', []));
function save(cities) {
  if (JSON.stringify(ctx.store.get('cities', [])) !== seen) cities = merge(ctx.store.get('cities', []), cities);
  ctx.store.set('cities', cities);
  seen = JSON.stringify(cities);
}
```

Export pure logic (conversion maths, parsers, generators) as **named exports**
so tests can import and check them directly in Node. Keep DOM code inside
`mount`. Module top level must not touch `window`/`document`.

## Rules that are not negotiable

- **No network.** No fetch, no CDN, no fonts, no analytics. The page has a strict
  Content-Security-Policy (`default-src 'self'`): inline `<script>`, inline
  `style="…"` attributes in markup strings, `eval` and remote anything are
  blocked. Setting `el.style.x = …` from JS (or `h(tag, { style: { … } })`) is fine.
- **No `innerHTML`**, `insertAdjacentHTML` or `document.write`. Build DOM with
  `h()`; text goes in as text. User input must never become markup.
- **Every visible string comes from `strings.js`** in all ten languages — labels,
  placeholders, errors, `aria-label`s, option names, units. No English left in
  the code. Numbers and dates are formatted with `ctx.fmt` (never
  `toFixed`/`toLocaleString()` with no locale, never hand-built dates).
- **Numbers people type** go through `numberInput()` / `readNumber()` (or
  `parseLocaleNumber(text, ctx.locale)`), never `<input type="number">` and
  never `parseFloat`: half the world types `1,5`.
- **Right-to-left works.** Use the shared classes and CSS logical properties
  (`margin-inline-start`, `inset-inline-end`, `text-align: start`). Never
  `left`/`right` on their own. Things that are inherently left-to-right
  (numbers, codes, URLs, hex colours, passwords) get class `ltr`.
  Safari before 14.1 ignores `inset-*` and the `margin-inline` /
  `padding-inline` shorthands; where that would misplace something (a bar
  fixed to the bottom of the screen), write the physical property first and
  the logical one after it. Equal on both sides mirrors by itself
  (`left: 0; right: 0; inset-inline: 0;`); one-sided needs the right-to-left
  case too (`left: 1rem; inset-inline-start: 1rem;` plus a separate rule
  `[dir='rtl'] [data-tool='<id>'] .bar { left: auto; right: 1rem; }` — not
  CSS nesting, which those browsers lack either). `.toast` in base.css is the
  example of the first kind.
- **Accessible.** Every control has a visible `<label>` (use `field()`), or an
  `aria-label` if it is icon-only. Everything works with the keyboard alone.
  Results that change as you type are in a region with `role="status"` or
  `aria-live="polite"` (debounced, so it is not noisy). Touch targets are at
  least 44 px. Errors say what is wrong and how to fix it, next to the field,
  with `aria-invalid` on the field. Colour is never the only signal.
- **Phones first.** Nothing scrolls sideways at 320 px wide in any language
  (German and Hindi strings are long — let things wrap), also with the text
  size doubled (see *Text at 200 %* below).
- **Instant.** Results update as the person types; no "Calculate" button unless
  the work is slow or random (e.g. "New password").
- **Honest edge cases.** Empty input shows an empty/neutral result, not `NaN`,
  `undefined`, `Invalid Date` or an error. Division by zero, huge numbers,
  negative numbers, emoji, 10 000-character input: all handled on purpose.

## Styling

Use the shared classes from `assets/css/base.css`. Do **not** add a stylesheet
unless the tool truly needs something the shared classes cannot do; if it does,
put `tools/<id>/tool.css` next to the tool and load it once from `mount` with

```js
const CSS = new URL('./tool.css', import.meta.url).href;
if (!document.querySelector(`link[href="${CSS}"]`)) document.head.append(h('link', { rel: 'stylesheet', href: CSS }));
```

Scope every selector under `[data-tool="<id>"]`, use only the colour tokens
(`var(--ink)`, `--ink-soft`, `--surface`, `--sunken`, `--paper`, `--line`,
`--line-strong`, `--blue`, `--blue-deep`, `--on-blue`, `--mark`, `--on-mark`,
`--danger`, `--ok`) so dark mode works, and never hard-code a colour.

| Class | Use |
|---|---|
| `stack` (`stack--tight`, `stack--loose`) | vertical spacing between children |
| `row` (`row--center`, `row--between`) | children in a line, wrapping; `.field` children share the width |
| `tool-grid` | two columns on wide screens, one on phones |
| `panel`, `panel__title` | a bordered sheet grouping controls or a result; `h2.panel__title` for its heading |
| `field`, `field__label`, `field__hint` | made by `field(label, control, { hint })` |
| `input`, `select`, `textarea` | form controls (`input--code` for monospace) |
| `check` | `<label class="check"><input type="checkbox"> text</label>` |
| `btn`, `btn--primary`, `btn--quiet`, `btn--danger`, `btn--icon`, `btn-row` | buttons |
| `segmented` | made by `segmented(legend, options, { value, onchange })` — pick one of a few modes |
| `result`, `result__label`, `result__value` (`result__value--small`), `result__unit` | **the answer**: one big highlighted figure per tool view |
| `stats` + `stat` | `<dl class="stats"><div class="stat"><dt>label</dt><dd>value</dd></div>…` grid of figures |
| `output` | read-only monospace text the person will copy |
| `table-wrap` > `table` (`td.num` right-aligns) | tabular results |
| `note`, `hint`, `error`, `ok` | small grey text, error text, success text |
| `ltr`, `mono`, `visually-hidden`, `divider` | utilities |

The page already shows the tool's name (`<h1>`) and description above `root`, so
do not repeat them. Headings inside the tool start at `<h2>`.

### Text at 200 %

People with low vision double the text size; on a 320 px phone that leaves
room for about eight big digits. Test with
`document.documentElement.style.fontSize = '200%'` at 320 px in German,
Korean and Hindi.

- Buttons may wrap: `.btn` is never wider than its row and breaks its label as
  a last resort. Do not put `white-space: nowrap` on a label or a button.
- A row of controls uses `flex-wrap` and gives text children
  `min-inline-size: 0`; grids use `minmax(min(100%, 10rem), 1fr)` so a column
  never asks for more than the screen.
- `.result__value` breaks a figure that is wider than its line (and the marker
  follows every line). Where a figure should stay on one line (a time, a
  colour code), fit it to its box instead: make the parent a size container
  and cap the font with container units, the viewport-unit line first for
  browsers without them —
  `container-type: inline-size` on the parent, then
  `font-size: min(13vw, 6rem); font-size: min(20cqi, 6rem); white-space: nowrap;`
  (`tools/timer/tool.css`), or measure and shrink it in script
  (`fitFigures()` in `tools/percentage-calculator/`). `nowrap` only ever goes
  with one of these.

## strings.js

```js
export default {
  en: { name: '…', description: '…', keywords: '…', /* everything else */ },
  ja: { … }, zh: { … }, es: { … }, fr: { … }, de: { … }, pt: { … }, ko: { … }, ar: { … }, hi: { … },
};
```

- `name` (2–3 words), `description` (one plain sentence saying what it does) and
  `keywords` (comma-separated words people would search for, in that language)
  are required. All ten languages must have exactly the same keys and the same
  `{placeholders}`.
- `name` and `description` are also what search results and link previews show:
  the published page of the tool in each language gets them as its title
  (`<name> — Benri`) and description. `scripts/build-site.mjs` imports
  `strings.js` in Node to write them, so the file stays plain data (no DOM, no
  imports of browser-only code) and the build fails if one is missing.
- `zh` is Simplified Chinese, `pt` is Brazilian Portuguese, `es` is neutral
  Spanish, `ar` is Modern Standard Arabic, `hi` is everyday Hindi in Devanagari
  (common English loanwords like टूल, कॉपी are natural).
- Write like a person, not a manual: plain verbs, sentence case, no exclamation
  marks, no "please". Say what a control does ("Copy password"), not how it is
  built. Translate meaning, not words — a native speaker should not be able to
  tell it was translated. Use each language's own punctuation and quotation
  marks. Informal "you" in German (du), French uses vous, Spanish tú, Portuguese você.
- Do not build sentences by gluing translated fragments together; word order
  differs. Use one string with placeholders (`'{count} days left'`), and for
  plurals pick the string with `ctx.fmt.plural(n)` (`one`, `other`, plus
  `zero/two/few/many` in Arabic) — or better, phrase it so no plural is needed
  ("Days: 3"). Prefer `Intl` for units, dates, lists and durations
  (`ctx.fmt.number(5, { style: 'unit', unit: 'kilometer', unitDisplay: 'long' })`).

### Work that carries on after the page is left

A tool that has to keep going while the person uses another tool (a running
countdown) keeps that work in a module-level singleton rather than in `mount`,
and may export a second function:

```js
export function resume(ctx) { /* start the singleton without building any UI; safe to call twice */ }
```

While there is something to carry on with, save `ctx.store.set('wake', true)`
(and `false` when there is not). When the site opens on any page, the shell
loads every tool whose store says `wake: true` and calls its `resume(ctx)`, so
a reload on another tool's page does not silence it. `tools/timer/` is the
example.

A reload can also come from the site itself: when a new version of the site
has been saved and this is its only open tab, moving to another page reloads
it at that address so that every file comes from the new version together.
Anything worth keeping must therefore be in `ctx.store` (or picked up again by
`resume`), never only in memory.

## Addresses

The site has two kinds of address, and a tool works the same under both.

| | home | a tool |
|---|---|---|
| development (`node tests/serve.mjs`, the repository as it is) | `B/` or `B/?lang=ja` | `B/#/timer`, `B/?lang=ja#/timer` |
| published (`scripts/build-site.mjs` writes `_site/`) | `B/ja/` | `B/ja/timer/` |

`B` is wherever the site is served (`https://<user>.github.io/<repo>`). The
published copy has a real page for every tool in every language, each with its
own title, description and links to its other languages, and a `404.html`; the
old `#/` and `?lang=` addresses still open and are replaced by the new form.
Every page is the same app, so a tool never knows which page it was opened
from. What this means for a tool:

- **Relative addresses resolve to the site folder, not to the page.** Every
  published page has `<base href="B/">`, so `fetch('locales/x.json')` or
  `h('a', { href: 'tools/qr-code/' })` points at the same file from
  `B/ja/timer/` as from `B/`. For the tool's own files use
  `new URL('./file', import.meta.url)` (as in *Styling*). Never build an
  address from `location.href` or `location.pathname`: on a published page
  they are two folders deeper.
- **Links to another tool are written `#/<id>`** (`h('a', { href:
  '#/timer' })`, as the timer's alarm bar does). The shell opens them in place
  in both kinds of address, and on a published page then shows `B/<lang>/<id>/`.
  A link to an anchor in the page (`#results`) also stays on the page. Do not
  write `ja/timer/` yourself: development has no such page.
- **Changing page.** The shell fires `hashchange` on `window` after every move
  to another page, also when the address changed without a `#` (a published
  link, back, forward). A tool that reacts to the page changing (the timer
  puts the time left in front of the title) listens for that, and reads
  nothing from the event but the fact that it happened.
- **Changing language.** While a tool's cleanup runs because the language
  changed, `location.hash` is `#/<id>` in both kinds of address (on a
  published page only for that moment), so a tool that keeps what was typed
  through a language change and forgets it when the person leaves can tell
  the two apart by checking that `location.hash` still names it as `#/<id>`
  (`tools/text-counter/` does).

To see a tool at its published addresses, build and serve the copy (the
`--base-url` is exactly the address you will open — the pages load every file
from it, so `localhost` will not do for `127.0.0.1`; delete `_site/` before
building again):

```bash
node scripts/build-site.mjs --base-url http://127.0.0.1:4173 --out _site
node tests/serve.mjs --root _site      # then open http://127.0.0.1:4173/ar/<id>/
```

## Tests

`tests/<id>.test.mjs` uses Node's built-in runner and Playwright (already
installed; do not install anything):

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { open, LANG_CODES } from './helpers.mjs';
import { convert } from '../tools/<id>/tool.js';   // pure logic, tested directly

test('…', async () => {
  const site = await open({ lang: 'en' });          // options: lang, viewport, colorScheme
  try {
    await site.goto('<id>');
    // drive site.page …
    assert.deepEqual(site.errors, []);              // console errors, exceptions, CSP violations
  } finally {
    await site.close();
  }
});
```

Run one file with `node --test tests/<id>.test.mjs`; `node tests/check-strings.mjs`
checks that all ten languages have the same keys. Cover: the pure logic against
independently known answers, the main flow in the browser, empty and invalid
input, the tool mounting cleanly in all ten languages (`LANG_CODES`) with no
errors and no sideways scroll at 320 px, and state surviving a language switch.

Two Playwright habits that have caused false failures here: `fill()` also
fires `change`, as leaving the box would, so a box that tidies itself on
`change` is tidied after every `fill()`; and `check()` throws when a tool
deliberately unticks the box again (a refused permission) — use `click()` there.
`site.stopServer()` takes the server away while the page stays open, for
testing offline use.

To test at the published addresses, build a copy and serve it:

```js
import { open, serveBuilt } from './helpers.mjs';

const built = await serveBuilt();                  // builds into a temporary folder and serves it
const site = await open({ server: built });        // site.close() leaves the server running
await site.page.goto(`${built.url}ar/<id>/`);
// …
await site.close();
await built.close();                               // stops the server and deletes the copy
```

Preview by hand: `node tests/serve.mjs` then open `http://localhost:4173/?lang=ar#/<id>`
(published addresses: see *Addresses*).
