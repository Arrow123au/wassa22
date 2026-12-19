import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkStrings } from './check-strings.mjs';

test('every strings table has all ten languages with matching keys', async () => {
  assert.deepEqual(await checkStrings(), []);
});
