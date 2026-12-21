// What base.css promises for reading: colour contrast in both themes, print,
// forced colours, text enlarged to 200% on a 320 px screen, and focus that a
// sticky header never hides.
import test from 'node:test';
import assert from 'node:assert/strict';
import { open } from './helpers.mjs';

function luminance(hex) {
  const n = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
function blend(top, alpha, under) {
  const ch = (hex, i) => parseInt(hex.replace('#', '').slice(i, i + 2), 16);
  return `#${[0, 2, 4].map((i) => Math.round(ch(top, i) * alpha + ch(under, i) * (1 - alpha)).toString(16).padStart(2, '0')).join('')}`;
}

const TOKENS = ['paper', 'surface', 'sunken', 'ink', 'ink-soft', 'line-strong', 'blue', 'blue-deep', 'on-blue', 'mark', 'on-mark', 'danger', 'ok'];
const readTokens = (page) =>
  page.evaluate((names) => {
    const cs = getComputedStyle(document.documentElement);
    return Object.fromEntries(names.map((n) => [n, cs.getPropertyValue(`--${n}`).trim().toLowerCase()]));
  }, TOKENS);

test('every pair of colours the site puts together is readable, in both themes', async () => {
  const site = await open();
  try {
    const themes = {};
    await site.goto();
    themes.light = await readTokens(site.page);
    await site.page.emulateMedia({ colorScheme: 'dark' });
    themes['dark (device)'] = await readTokens(site.page);
    await site.page.emulateMedia({ colorScheme: 'light' });
    await site.page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    themes['dark (chosen)'] = await readTokens(site.page);
    assert.deepEqual(themes['dark (device)'], themes['dark (chosen)'], 'the two dark blocks in base.css say the same');

    const failures = [];
    const need = (theme, fg, bg, min, c) => {
      const ratio = contrast(c[fg] ?? fg, c[bg] ?? bg);
      if (ratio < min) failures.push(`${theme}: ${fg} on ${bg} is ${ratio.toFixed(2)}:1, needs ${min}:1`);
    };
    for (const [theme, c] of Object.entries(themes)) {
      for (const bg of ['paper', 'surface', 'sunken']) {
        for (const fg of ['ink', 'ink-soft', 'blue', 'blue-deep', 'danger', 'ok']) need(theme, fg, bg, 4.5, c);
        need(theme, 'line-strong', bg, 3, c); // borders of boxes people type in (1.4.11)
        need(theme, 'ink', bg, 3, c); // the dark ring of the focus indicator
      }
      need(theme, 'on-blue', 'blue', 4.5, c); // a hovered or focused tool card
      need(theme, 'on-mark', 'mark', 4.5, c);
      // The focus indicator is a yellow ring outside an ink ring. Where yellow
      // is faint on the page (the light theme), the ink ring must stand out
      // from both the page and the yellow.
      for (const bg of ['paper', 'surface', 'sunken']) {
        if (contrast(c.mark, c[bg]) < 3) need(theme, 'ink', 'mark', 3, c);
      }
      // The answer sits on the marker: in the light theme at full strength,
      // in the dark theme at 42 % over the panel.
      const marker = theme === 'light' ? c.mark : blend(c.mark, 0.42, c.surface);
      need(theme, 'ink', marker, 4.5, c);
      if (theme === 'light') need(theme, 'ink-soft', marker, 4.5, c);
      else need(theme, 'ink', marker, 4.5, c); // the unit is ink there
    }
    assert.deepEqual(failures, []);

    // And the unit on the dimmed marker really is ink in the dark theme.
    await site.goto('unit-converter');
    await site.page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    const unit = await site.page.evaluate(() => {
      const el = document.querySelector('.result__value .result__unit');
      return el && [getComputedStyle(el).color, getComputedStyle(document.documentElement).getPropertyValue('--ink').trim()];
    });
    if (unit) assert.equal(unit[0], 'rgb(234, 240, 255)');
  } finally {
    await site.close();
  }
});

test('the marker is under every line of a long answer', async () => {
  const site = await open({ viewport: { width: 320, height: 700 } });
  try {
    await site.goto();
    const out = await site.page.evaluate(() => {
      const p = document.createElement('p');
      p.className = 'result__value';
      p.textContent = '123,456,789,012,345.25 km';
      document.querySelector('main').append(p);
      const cs = getComputedStyle(p);
      const lines = Math.round(p.getBoundingClientRect().height / parseFloat(cs.lineHeight));
      const [, tile] = cs.backgroundSize.split(' ');
      return { lines, repeat: cs.backgroundRepeat, tile: parseFloat(tile), lineHeight: parseFloat(cs.lineHeight) };
    });
    assert.ok(out.lines >= 2, 'the test answer wraps');
    assert.match(out.repeat, /repeat-y|no-repeat repeat|repeat/);
    assert.ok(Math.abs(out.tile - out.lineHeight) < 0.5, `one stripe per line: tile ${out.tile}px, line ${out.lineHeight}px`);
  } finally {
    await site.close();
  }
});

test('printing a dark page gives dark ink on white paper with the marker', async () => {
  const site = await open({ colorScheme: 'dark' });
  try {
    await site.goto('unit-converter');
    await site.page.emulateMedia({ media: 'print', colorScheme: 'dark' });
    const printed = await site.page.evaluate(() => {
      const value = document.querySelector('.result__value');
      return {
        body: getComputedStyle(document.body).backgroundColor,
        ink: getComputedStyle(document.body).color,
        header: getComputedStyle(document.querySelector('.site-header')).display,
        mark: getComputedStyle(value).getPropertyValue('--result-mark').trim(),
        marker: getComputedStyle(value).backgroundImage,
      };
    });
    assert.equal(printed.body, 'rgb(255, 255, 255)');
    assert.equal(printed.ink, 'rgb(16, 27, 59)');
    assert.equal(printed.header, 'none');
    assert.match(printed.mark, /#ffc93c/i);
    assert.match(printed.marker, /rgb\(255, 201, 60\)/);
    // With the page's own dark choice too.
    await site.page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    assert.equal(await site.page.evaluate(() => getComputedStyle(document.body).color), 'rgb(16, 27, 59)');
  } finally {
    await site.close();
  }
});

test('in forced colours the answer and the toast keep a visible shape', async () => {
  const site = await open();
  try {
    await site.goto('unit-converter');
    await site.page.emulateMedia({ forcedColors: 'active' });
    await site.page.evaluate(async () => {
      const { toast } = await import('./assets/js/ui.js');
      toast('Copied');
    });
    await site.page.waitForFunction(() => document.getElementById('toast').dataset.visible === 'true');
    const out = await site.page.evaluate(() => ({
      value: getComputedStyle(document.querySelector('.result__value')).textDecorationLine,
      toastBorder: getComputedStyle(document.getElementById('toast')).borderTopStyle,
      toastWidth: getComputedStyle(document.getElementById('toast')).borderTopWidth,
    }));
    assert.equal(out.value, 'underline');
    assert.equal(out.toastBorder, 'solid');
    assert.notEqual(out.toastWidth, '0px');
  } finally {
    await site.close();
  }
});

test('with text at 200 % on a 320 px screen, no button runs out of its panel', async () => {
  const site = await open({ viewport: { width: 320, height: 640 } });
  try {
    const cases = [
      ['encoder', 'de'],
      ['encoder', 'es'],
      ['qr-code', 'de'],
      ['qr-code', 'fr'],
      ['date-calculator', 'es'],
      ['unit-converter', 'de'],
      ['password-generator', 'es'],
      ['timer', 'ko'],
      ['', 'hi'],
      ['', 'ar'],
    ];
    const problems = [];
    for (const [id, lang] of cases) {
      await site.goto(id, { lang });
      await site.page.evaluate(() => {
        document.documentElement.style.fontSize = '200%';
      });
      await site.page.waitForTimeout(100);
      const found = await site.page.evaluate(() => {
        const out = [];
        for (const btn of document.querySelectorAll('main .btn')) {
          const b = btn.getBoundingClientRect();
          if (!b.width) continue;
          const panel = btn.parentElement.closest('.panel, .tool, main').getBoundingClientRect();
          if (b.right > panel.right + 1 || b.left < panel.left - 1) out.push(`"${btn.textContent.trim()}" ${Math.round(b.left)}–${Math.round(b.right)} in ${Math.round(panel.left)}–${Math.round(panel.right)}`);
        }
        return out;
      });
      for (const f of found) problems.push(`${lang} ${id || 'home'}: ${f}`);
    }
    assert.deepEqual(problems, []);
  } finally {
    await site.close();
  }
});

test('the sticky header never hides the control that has focus', async () => {
  const site = await open({ viewport: { width: 320, height: 640 } });
  try {
    for (const [id, big] of [
      ['unit-converter', false],
      ['unit-converter', true],
      ['text-counter', true],
    ]) {
      await site.goto(id);
      if (big) await site.page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await site.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await site.page.focus('.site-footer a');
      const hidden = [];
      const covered = [];
      for (let i = 0; i < 40; i++) {
        await site.page.keyboard.press('Shift+Tab');
        // What a person sees once the browser is done: WebKit scrolls to the
        // focus at its next frame, and Firefox may then still scroll back to
        // the caret of the text box just left.
        await site.page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        const r = await site.page.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body || el.closest('.site-header')) return null;
          const b = el.getBoundingClientRect();
          const header = document.querySelector('.site-header').getBoundingClientRect();
          return { name: el.textContent.trim().slice(0, 20) || el.tagName, hidden: b.bottom <= header.bottom, covered: b.top < header.bottom - 0.5 };
        });
        if (r === null) break;
        if (r.hidden) hidden.push(r.name);
        if (r.covered) covered.push(r.name);
      }
      assert.deepEqual(hidden, [], `${id}${big ? ' at 200 %' : ''}`);
      // Not even partly: the focus ring is drawn around the control's edge.
      assert.deepEqual(covered, [], `${id}${big ? ' at 200 %' : ''}: partly under the header`);

      // Focus a tool moves by script without scrolling (the timer does, to its
      // status line, and then shows its read-out) is left where the tool put it.
      const kept = await site.page.evaluate(async () => {
        const header = document.querySelector('.site-header').getBoundingClientRect();
        const el = document.querySelector('#app input, #app select, #app textarea');
        window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - header.height / 2);
        const y = window.scrollY;
        const under = el.getBoundingClientRect().top < header.bottom;
        el.focus({ preventScroll: true });
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        return { under, focused: document.activeElement === el, moved: window.scrollY - y };
      });
      assert.deepEqual(kept, { under: true, focused: true, moved: 0 }, `${id}${big ? ' at 200 %' : ''}: focus({ preventScroll: true })`);
    }
  } finally {
    await site.close();
  }
});
