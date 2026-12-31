import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildHtml, emptyBookState } from '../src/lib/readerHtml.ts';
import { DEFAULT_READING, readingLook } from '../src/lib/shelfCore.ts';

const look = readingLook(DEFAULT_READING, false);
import type { Palette } from '../src/lib/theme.tsx';

const colors: Palette = {
  bg: '#f6f1e7',
  card: '#fffdf8',
  cardAlt: '#f0e9da',
  text: '#2b2318',
  muted: '#83775f',
  accent: '#b4712c',
  accentSoft: '#f3e3c9',
  danger: '#b3402e',
  success: '#4e7a3f',
  border: '#e4dac7',
  ledge: '#dccfb6',
  paper: '#faf6ee',
  ink: '#2b2118',
};

test('builds a readable document with the given palette', () => {
  const html = buildHtml('jszip', 'epub', 'AAAA', null, emptyBookState, colors, look);
  assert.match(html, /<!DOCTYPE html>/);
  assert.ok(html.includes('var book = ePub(decode("AAAA"));'));
  assert.ok(html.includes(colors.paper));
  assert.ok(html.includes(colors.ink));
  assert.ok(!html.includes('__PAPER__'));
  assert.ok(!html.includes('__INITIAL_STATE__'));
});

test('escapes user-controlled state so it cannot close the script tag', () => {
  const html = buildHtml('jszip', 'epub', 'AAAA', null, {
    bookmarks: [{ cfi: 'epubcfi(1)', label: '</script><script>alert(1)</script>', percent: 0.5 }],
    highlights: [],
    vocab: [],
  }, colors, look);
  assert.ok(!html.includes('</script><script>alert(1)'));
  assert.ok(html.includes('\\u003c/script>'));
});

test('escapes the initial location as well', () => {
  const html = buildHtml('jszip', 'epub', 'AAAA', '</script><script>alert(2)</script>', emptyBookState, colors, look);
  assert.ok(!html.includes('</script><script>alert(2)'));
});

test('can be read aloud, in the colours of the page', () => {
  const html = buildHtml('jszip', 'epub', 'AAAA', null, emptyBookState, colors, look);
  assert.ok(html.includes('ShelfNarration.epubSource'));
  // The spoken sentence is lit for the paper it lies on.
  assert.ok(html.includes('sentence: look.sentence'));
  assert.ok(html.includes(`"sentence":"${look.sentence}"`));
  assert.ok(!html.includes('__NARRATION_JS__'));
});
