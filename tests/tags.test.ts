import assert from 'node:assert/strict';
import { test } from 'node:test';

import { collectTags, filterBooksByTag, normalizeTag, toggleTag } from '../src/lib/tags.ts';

test('normalizeTag trims and collapses whitespace', () => {
  assert.equal(normalizeTag('  Summer   Reading '), 'Summer Reading');
  assert.equal(normalizeTag('   '), '');
});

test('toggleTag adds, removes and ignores empty input', () => {
  assert.deepEqual(toggleTag([], 'Classics'), ['Classics']);
  assert.deepEqual(toggleTag(['Classics'], 'Classics'), []);
  assert.deepEqual(toggleTag(['Classics'], '  '), ['Classics']);
  assert.deepEqual(toggleTag(['Classics'], ' Philosophy '), ['Classics', 'Philosophy']);
});

test('collectTags counts books per tag, alphabetically', () => {
  const tags = collectTags({
    a: ['Philosophy', 'Classics'],
    b: ['Classics'],
    c: [],
  });
  assert.deepEqual(tags, [
    { tag: 'Classics', count: 2 },
    { tag: 'Philosophy', count: 1 },
  ]);
});

test('filterBooksByTag selects matching books, or all when no tag', () => {
  const books = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const tagsByBook = { a: ['Classics'], b: ['Summer Reading'] };
  assert.deepEqual(
    filterBooksByTag(books, tagsByBook, 'Classics').map((book) => book.id),
    ['a']
  );
  assert.equal(filterBooksByTag(books, tagsByBook, 'Nope').length, 0);
  assert.equal(filterBooksByTag(books, tagsByBook, null).length, 3);
});
