import { test } from 'node:test';
import assert from 'node:assert/strict';
import { open } from './helpers.mjs';
import { analyze } from '../tools/text-counter/tool.js';

test('analyze counts the way a reader would', () => {
  const a = analyze('Hello world. How are you?\n\nFine 👨‍👩‍👧!', 'en', 'en');
  assert.equal(a.words, 6);
  assert.equal(a.sentences, 3);
  assert.equal(a.lines, 3);
  assert.equal(a.paragraphs, 2);
  // The family emoji is one character to a reader, 18 bytes on disk.
  assert.equal(analyze('👨‍👩‍👧', 'en', 'en').characters, 1);
  assert.equal(analyze('👨‍👩‍👧', 'en', 'en').bytes, 18);
  assert.equal(analyze('', 'en', 'en').lines, 0);
  assert.equal(analyze('日本語のテキストです。', 'ja', 'ja').characters, 11);
  assert.ok(analyze('日本語のテキストです。', 'ja', 'ja').words >= 3);
});

test('text counter updates as you type and clears', async () => {
  const site = await open();
  try {
    await site.goto('text-counter');
    await site.page.fill('#tool-text-counter textarea', 'one two three');
    assert.equal(await site.page.locator('[data-stat="words"]').innerText(), '3');
    assert.equal(await site.page.locator('[data-stat="characters"]').innerText(), '13');
    assert.equal(await site.page.locator('[data-stat="noSpaces"]').innerText(), '11');
    await site.page.click('#tool-text-counter button');
    assert.equal(await site.page.locator('[data-stat="characters"]').innerText(), '0');
    assert.deepEqual(site.errors, []);
  } finally {
    await site.close();
  }
});
