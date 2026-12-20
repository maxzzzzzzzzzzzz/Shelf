import assert from 'node:assert/strict';
import { test } from 'node:test';

import { excerptAround, findMatches } from '../src/lib/search.ts';

test('findMatches is case-insensitive and reports every offset', () => {
  assert.deepEqual(findMatches('The cat sat. The CAT ran.', 'cat'), [4, 17]);
  assert.deepEqual(findMatches('aaaa', 'aa'), [0, 2]);
});

test('findMatches ignores empty queries and respects the cap', () => {
  assert.deepEqual(findMatches('text', '   '), []);
  assert.equal(findMatches('a a a a a', 'a', 3).length, 3);
});

test('excerptAround keeps a readable window with ellipses', () => {
  const text = 'one two three four five six seven eight nine ten';
  const index = text.indexOf('five');
  const excerpt = excerptAround(text, index, 'five'.length, 8);
  assert.ok(excerpt.includes('five'));
  assert.ok(excerpt.startsWith('…'));
  assert.ok(excerpt.endsWith('…'));
});

test('excerptAround handles edges and bad indices', () => {
  const excerpt = excerptAround('short text', 0, 5, 40);
  assert.equal(excerpt, 'short text');
  assert.equal(excerptAround('short text', 99, 5), '');
});
