import assert from 'node:assert/strict';
import { test } from 'node:test';

import { TextLayout, segmentAt, splitSegments } from '../src/lib/textSegments.ts';

const book = Array.from({ length: 200 }, (_, i) => `Line ${i} of the book.${i % 5 ? '' : '\n'}`).join('\n');

test('segments join back into the whole text at their offsets', () => {
  const segments = splitSegments(book, 300);
  assert.ok(segments.length > 5);
  assert.equal(segments.map((segment) => segment.text).join('\n'), book);
  for (const { start, text } of segments) assert.equal(book.slice(start, start + text.length), text);
});

test('text without line breaks stays whole, and empty text is fine', () => {
  assert.equal(splitSegments('x'.repeat(5000), 300).length, 1);
  assert.deepEqual(splitSegments(''), [{ start: 0, text: '' }]);
});

test('finds the segment of a character', () => {
  const segments = splitSegments(book, 300);
  segments.forEach(({ start, text }, i) => {
    assert.equal(segmentAt(segments, start), i);
    assert.equal(segmentAt(segments, start + text.length), i);
  });
});

test('characters and scroll positions map onto each other', () => {
  const segments = splitSegments(book, 300);
  const layout = new TextLayout(segments);
  let y = 22;
  segments.forEach(({ text }, i) => {
    const lines = text.split('\n').map((line, n) => ({ text: line, y: n * 27 }));
    layout.setBox(i, y, lines.length * 27);
    layout.setLines(i, lines);
    y += lines.length * 27;
  });
  const offset = book.indexOf('Line 77 ');
  const top = layout.topOf(offset + 5);
  assert.equal((top - 22) % 27, 0);
  assert.ok(book.slice(layout.characterAt(top)).trimStart().startsWith('Line 77 '));
  assert.equal(layout.characterAt(0), 0);
});

test('without a line layout positions are estimated', () => {
  const layout = new TextLayout([{ start: 0, text: 'x'.repeat(100) }]);
  layout.setBox(0, 0, 1000);
  assert.equal(layout.topOf(50), 500);
  assert.equal(layout.characterAt(500), 50);
});
