import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseArchiveSearch, pickArchivePdf } from '../src/lib/archive.ts';

test('parses archive search docs and skips entries without an identifier', () => {
  const parsed = parseArchiveSearch(
    {
      response: {
        numFound: 45,
        docs: [
          {
            identifier: 'peterpan00barr',
            title: 'Peter Pan',
            creator: ['Barrie, J. M.', 'Rackham, Arthur'],
            year: 1911,
          },
          { title: 'Broken entry' },
          { identifier: 'peterpan02barr', title: 'Peter Pan (second scan)' },
        ],
      },
    },
    20
  );
  assert.equal(parsed.results.length, 2);
  assert.deepEqual(parsed.results[0], {
    identifier: 'peterpan00barr',
    title: 'Peter Pan',
    author: 'Barrie, J. M.',
    year: '1911',
  });
  assert.equal(parsed.results[1].author, 'Unknown');
  assert.equal(parsed.totalPages, 3);
});

test('handles an empty or malformed response', () => {
  assert.deepEqual(parseArchiveSearch(null), { results: [], totalPages: 1 });
  assert.deepEqual(parseArchiveSearch({ response: {} }), { results: [], totalPages: 1 });
});

test('picks the Text PDF derivative', () => {
  const picked = pickArchivePdf(
    {},
    [
      { name: 'book_encrypted.pdf', format: 'ACS Encrypted PDF' },
      { name: 'book.pdf', format: 'Text PDF', size: '5990592' },
      { name: 'book.txt', format: 'DjVuTXT' },
    ]
  );
  assert.deepEqual(picked, { name: 'book.pdf', size: 5990592 });
});

test('refuses restricted items and private files', () => {
  assert.equal(
    pickArchivePdf(
      { 'access-restricted-item': 'true' },
      [{ name: 'book.pdf', format: 'Text PDF' }]
    ),
    null
  );
  assert.equal(
    pickArchivePdf({}, [{ name: 'book.pdf', format: 'Text PDF', private: 'true' }]),
    null
  );
});

test('returns null when there is no PDF', () => {
  assert.equal(pickArchivePdf({}, [{ name: 'book.epub', format: 'EPUB' }]), null);
  assert.equal(pickArchivePdf(undefined, undefined), null);
});
