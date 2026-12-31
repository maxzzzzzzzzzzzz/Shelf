import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';

import {
  cleanReading,
  DEFAULT_READING,
  readingLook,
  createPageCounter,
  sessionHighlight,
  sessionSummary,
  currentBookId, flightPath, formatMinutes, timeLeft } from '../src/lib/shelfCore.ts';

const ShelfReading = createRequire(import.meta.url)('../desktop/renderer/readingPage.js');

test('the current book is the unfinished one read last', () => {
  const progress = {
    old: { percent: 0.4, updatedAt: 100 },
    recent: { percent: 0.7, updatedAt: 300 },
    done: { percent: 1, updatedAt: 400 },
    deleted: { percent: 0.5, updatedAt: 500 },
  };
  assert.equal(currentBookId(progress, ['old', 'recent', 'done', 'untouched']), 'recent');
  assert.equal(currentBookId(progress, ['done', 'untouched']), null);
  // Opened but still on the first page.
  assert.equal(currentBookId({ a: { percent: 0, updatedAt: 9 } }, ['a']), 'a');
  // Positions saved before they carried a time.
  assert.equal(currentBookId({ a: { percent: 0 }, b: { percent: 0.2 } }, ['a', 'b']), 'b');
});

test('time left prefers the chapter, then the book, then the percentage', () => {
  assert.equal(timeLeft({ percent: 0.5, chapterWords: 2400 }, 10000, 200), 'About 12 min left in this chapter');
  assert.equal(timeLeft({ percent: 0.5, chapterWords: null }, 60000, 250), 'About 2 h left in the book');
  assert.equal(timeLeft({ percent: 0.5, chapterWords: 10 }, 0, 200), 'About 1 min left in this chapter');
  assert.equal(timeLeft({ percent: 0.414 }, 0, 200), '41% read');
  assert.equal(timeLeft({ percent: 0, chapterWords: 2300 }, 0, null), 'About 10 min left in this chapter');
});

test('a flight starts exactly on the cover and ends filling the screen', () => {
  const from = { x: 40, y: 500, width: 100, height: 150 };
  const view = { width: 400, height: 800 };
  const path = flightPath(from, view);
  assert.ok(Math.abs(path.width * path.shelf.scale - from.width) < 1e-9);
  // Scaling happens around the middle of the left edge.
  assert.ok(Math.abs(path.shelf.y + path.height / 2 - (from.y + from.height / 2)) < 1e-9);
  assert.equal(path.shelf.x, from.x);
  assert.ok(path.width <= view.width && path.height <= view.height);
  assert.ok(Math.abs(path.width * path.open.pageScaleX - view.width) < 1e-9);
  assert.ok(Math.abs(path.height * path.open.pageScaleY - view.height) < 1e-9);
});

test('formatMinutes shows compact durations', () => {
  assert.equal(formatMinutes(45), '45 min');
  assert.equal(formatMinutes(120), '2 h');
  assert.equal(formatMinutes(125), '2 h 5 min');
  assert.equal(formatMinutes(-5), '0 min');
});

test('pages are counted once, however often they are passed', () => {
  const pages = createPageCounter();
  assert.equal(pages.turned(), 0);
  for (const place of ['a', 'a', 'b', 'a', 'b', 'c']) pages.visit(place);
  assert.equal(pages.turned(), 2);
});

test('the summary quotes the last line kept in this session', () => {
  const kept = [
    { text: 'older, without a time' },
    { text: 'before', at: 50 },
    { text: 'first', at: 100 },
    { text: 'last\n  one', at: 200 },
  ];
  assert.equal(sessionHighlight(kept, 100), 'last one');
  assert.equal(sessionHighlight(kept, 300), null);
  const long = sessionHighlight([{ text: 'word '.repeat(60).slice(0, 199), at: 1 }], 0);
  assert.match(long ?? '', /word…$/);
});

test('the summary mentions only what is known', () => {
  assert.deepEqual(sessionSummary({ seconds: 1500, pages: 14, words: 3200, breaks: 0 }), {
    title: '25 quiet minutes',
    facts: ['14 pages turned', '3,200 words', 'no breaks'],
    quote: null,
  });
  assert.deepEqual(sessionSummary({ seconds: 61, pages: 0, blocked: 1, highlight: 'x' }), {
    title: 'One quiet minute',
    facts: ['1 distraction kept away'],
    quote: 'x',
  });
});

test('laying the page out anew is not turning it', () => {
  const pages = createPageCounter();
  pages.visit('a');
  pages.visit('a2', false);
  pages.visit('b');
  assert.equal(pages.turned(), 1);
});

test('stored reading settings are repaired, never trusted', () => {
  assert.deepEqual(cleanReading(null), DEFAULT_READING);
  assert.deepEqual(cleanReading({ size: 999, font: 'x', paper: 'sepia', margins: 3 }), {
    ...DEFAULT_READING,
    size: 160,
    paper: 'sepia',
  });
});

test('the page follows the app until a paper is chosen', () => {
  assert.equal(readingLook(DEFAULT_READING, false).dark, false);
  assert.equal(readingLook(DEFAULT_READING, true).dark, true);
  assert.equal(readingLook({ ...DEFAULT_READING, paper: 'sepia' }, true).dark, false);
  assert.doesNotMatch(readingLook({ ...DEFAULT_READING, font: 'book' }, false).css, /font-family[^}]*important/);
});

test('every paper keeps its text easy to read', () => {
  const light = (hex: string) =>
    [1, 3, 5]
      .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  for (const paper of ['paper', 'sepia', 'night'] as const) {
    const look = readingLook({ ...DEFAULT_READING, paper }, false);
    assert.ok(contrast(look.ink, look.paper) >= 7, paper);
    assert.ok(contrast(look.ink, look.sentence) >= 7, `${paper} while listening`);
    assert.ok(contrast(look.link, look.paper) >= 4.5, `${paper} links`);
  }
});

test('lines never grow too long, and margins never vanish', () => {
  const normal = readingLook(DEFAULT_READING, false);
  assert.equal(ShelfReading.gapFor(1500, normal), 800);
  assert.equal(ShelfReading.gapFor(400, normal), 40);
  assert.ok(ShelfReading.gapFor(1500, { ...normal, size: 160 }) < 400);
});
