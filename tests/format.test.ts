import assert from 'node:assert/strict';
import { test } from 'node:test';

import { detectFormat } from '../src/lib/format.ts';

test('detects PDF by extension and MIME type', () => {
  assert.equal(detectFormat('book.pdf'), 'pdf');
  assert.equal(detectFormat('BOOK.PDF'), 'pdf');
  assert.equal(detectFormat('scan', 'application/pdf'), 'pdf');
});

test('detects text documents', () => {
  assert.equal(detectFormat('notes.txt'), 'txt');
  assert.equal(detectFormat('readme.md'), 'txt');
  assert.equal(detectFormat('readme.markdown'), 'txt');
  assert.equal(detectFormat('chapter', 'text/plain'), 'txt');
});

test('falls back to EPUB', () => {
  assert.equal(detectFormat('book.epub'), 'epub');
  assert.equal(detectFormat('book'), 'epub');
  assert.equal(detectFormat('book.epub', 'application/octet-stream'), 'epub');
});
