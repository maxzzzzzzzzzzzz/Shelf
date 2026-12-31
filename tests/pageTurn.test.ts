import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PAGE_TURN_SOURCE } from '../src/lib/pageTurnSource.ts';

type Entry = { label: string; href: string; subitems?: Entry[] };
const { chapterHrefs } = new Function(`${PAGE_TURN_SOURCE}; return ShelfPages;`)() as {
  chapterHrefs: (items: Entry[]) => string[];
};
const entry = (label: string, subitems?: Entry[]): Entry => ({ label, href: label, subitems });

test('every top-level contents entry starts a page', () => {
  assert.deepEqual(chapterHrefs([entry('Preface'), entry('The Arrival')]), ['Preface', 'The Arrival']);
});

test('sections inside a chapter do not', () => {
  const toc = [entry('I. A Scandal', [entry('II.'), entry('III.')]), entry('II. The League'), entry('III. Identity')];
  assert.deepEqual(chapterHrefs(toc), ['I. A Scandal', 'II. The League', 'III. Identity']);
});

test('chapters inside a part, or under the title of the book, do', () => {
  assert.deepEqual(chapterHrefs([entry('Part One', [entry('The Sea')]), entry('Part Two', [entry('The Shore')])]), [
    'Part One', 'The Sea', 'Part Two', 'The Shore',
  ]);
  assert.deepEqual(chapterHrefs([entry('My Book', [entry('The Sea', [entry('1.1')]), entry('The Shore')])]), [
    'My Book', 'The Sea', 'The Shore',
  ]);
});
