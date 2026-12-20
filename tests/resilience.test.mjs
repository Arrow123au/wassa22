// Two things that must never stop a tool from opening, checked for every tool:
// a browser a few years old, and saved data that has been damaged.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { open } from './helpers.mjs';
import { TOOL_IDS } from '../assets/js/config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Takes away what browsers from 2020-21 (and Firefox ESR 115) do not have. */
function imitateOldBrowser() {
  // Chrome before 86 and Safari before 14 (the shell supports them).
  for (const proto of [Element.prototype, Document.prototype, DocumentFragment.prototype]) delete proto.replaceChildren;
  delete Object.hasOwn;
  for (const proto of [Array.prototype, String.prototype, Object.getPrototypeOf(Uint8Array.prototype)]) delete proto.at;
  for (const name of ['findLast', 'findLastIndex', 'toSorted', 'toReversed', 'toSpliced', 'with']) delete Array.prototype[name];
  delete globalThis.structuredClone;
  delete Intl.Segmenter;
  delete Intl.ListFormat;
  delete Intl.supportedValuesOf;
  delete Intl.DurationFormat;
  delete Crypto.prototype.randomUUID;
  // Safari before 14.1 throws on unit formatting and on the newer notations.
  const NumberFormat = Intl.NumberFormat;
  Intl.NumberFormat = function (locales, options) {
    if (options && (options.style === 'unit' || options.unit)) throw new RangeError('style: unit is not supported');
    return new NumberFormat(locales, options);
  };
  Intl.NumberFormat.prototype = NumberFormat.prototype;
  Intl.NumberFormat.supportedLocalesOf = NumberFormat.supportedLocalesOf;
  // …and has no time zone name styles beyond 'short' and 'long'.
  const DateTimeFormat = Intl.DateTimeFormat;
  Intl.DateTimeFormat = function (locales, options) {
    if (options && options.timeZoneName && !['short', 'long'].includes(options.timeZoneName)) {
      throw new RangeError('timeZoneName is not supported');
    }
    return new DateTimeFormat(locales, options);
  };
  Intl.DateTimeFormat.prototype = DateTimeFormat.prototype;
  Intl.DateTimeFormat.supportedLocalesOf = DateTimeFormat.supportedLocalesOf;
  try {
    delete Navigator.prototype.wakeLock;
  } catch {
    /* not there anyway */
  }
}

/** Visits every mode of the open tool and types into its boxes; returns nothing. */
async function useEverything(page, id) {
  const root = page.locator(`#tool-${id}`);
  const typeIntoBoxes = async () => {
    const boxes = root.locator(
      'textarea:visible:not([readonly]):not([disabled]), input:visible:not([readonly]):not([disabled]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=file]):not([type=date]):not([type=time]):not([type=datetime-local])',
    );
    const n = Math.min(await boxes.count(), 3);
    for (let i = 0; i < n; i += 1) {
      await boxes.nth(i).fill('12', { timeout: 3000 }).catch(() => {});
    }
  };
  await typeIntoBoxes();
  const modes = root.locator('.segmented').first().locator('.segmented__label');
  const count = await modes.count();
  for (let i = 0; i < count; i += 1) {
    await modes.nth(i).click({ timeout: 3000 }).catch(() => {});
    await typeIntoBoxes();
  }
  await page.waitForTimeout(350); // let debounced work and lazy imports finish
}

async function assertOpen(site, id, what) {
  await site.page.waitForSelector(`#tool-${id} > *`);
  assert.equal(await site.page.locator(`#tool-${id} [role="alert"] .error`).count(), 0, `${id} could not be loaded (${what})`);
  assert.ok((await site.page.locator(`#tool-${id}`).innerText()).trim().length > 20, `${id} is empty (${what})`);
  assert.deepEqual(site.errors, [], `${id} (${what})`);
}

for (const id of TOOL_IDS) {
  test(`${id}: opens and works in a browser from 2020-21`, async () => {
    const site = await open({ lang: 'en' });
    try {
      await site.context.addInitScript(imitateOldBrowser);
      for (const lang of ['en', 'ar', 'ja']) {
        await site.goto(id, { lang });
        await useEverything(site.page, id);
        await assertOpen(site, id, `old browser, ${lang}`);
      }
      // Saved state written by the visit above is read back on the next one.
      await site.page.reload();
      await assertOpen(site, id, 'old browser, after a reload');
    } finally {
      await site.close();
    }
  });
}

// Every key a tool saves under, read from its source.
function savedKeys(id) {
  const dir = path.join(ROOT, 'tools', id);
  const source = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.js') && f !== 'strings.js' && f !== 'wordlist.js')
    .map((f) => fs.readFileSync(path.join(dir, f), 'utf8'))
    .join('\n');
  const keys = new Set();
  for (const m of source.matchAll(/store\s*\.\s*(?:get|set|remove)\(\s*(['"`])([^'"`$]+)\1/g)) keys.add(m[2]);
  return [...keys];
}

const GARBAGE = [
  '"??"',
  '"constructor"',
  '"__proto__"',
  '""',
  '0',
  '-1',
  '1e308',
  'null',
  'true',
  '[]',
  '[null,"x",{"a":[]},-5]',
  '{}',
  '{"length":-1,"status":"running","mode":"__proto__","value":{"toString":1},"lang":"??","locale":"??","list":"x","laps":"x","endAt":"soon"}',
  JSON.stringify('9'.repeat(5000)),
  '{not json',
];

for (const id of TOOL_IDS) {
  test(`${id}: damaged saved data cannot stop it from opening`, async () => {
    const keys = savedKeys(id);
    const site = await open({ lang: 'en' });
    try {
      // Use the tool once so that it has saved what it normally saves.
      await site.goto(id);
      await useEverything(site.page, id);
      const used = await site.page.evaluate((prefix) => Object.keys(localStorage).filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length)), `benri:${id}:`);
      const all = [...new Set([...keys, ...used])];
      for (const value of GARBAGE) {
        await site.page.evaluate(
          ({ prefix, names, raw }) => {
            for (const name of names) localStorage.setItem(prefix + name, raw);
          },
          { prefix: `benri:${id}:`, names: all, raw: value },
        );
        await site.page.reload();
        await assertOpen(site, id, `every saved value set to ${value.slice(0, 40)}`);
        await useEverything(site.page, id);
        await assertOpen(site, id, `after use, saved values were ${value.slice(0, 40)}`);
      }
    } finally {
      await site.close();
    }
  });
}

test('damaged site settings (language, theme) fall back to the defaults', async () => {
  const site = await open({ lang: 'en' });
  try {
    await site.goto('');
    for (const value of ['??', '', 'constructor', '{"a":1}', 'x'.repeat(3000)]) {
      await site.page.evaluate((raw) => {
        localStorage.setItem('benri:lang', raw);
        localStorage.setItem('benri:theme', raw);
      }, value);
      await site.page.goto(`${site.url}#/`);
      await site.page.reload();
      await site.page.waitForSelector('#tool-tray a');
      assert.equal(await site.page.locator('#tool-tray a').count(), TOOL_IDS.length);
      assert.equal(await site.page.evaluate(() => document.documentElement.lang), 'en');
      assert.deepEqual(site.errors, [], `saved language and theme set to ${value.slice(0, 20)}`);
    }
  } finally {
    await site.close();
  }
});
