import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  DEFAULT_FONT_SCALE,
  MAX_FONT_SCALE,
  MIN_FONT_SCALE,
  clampFontScale,
} from '../src/lib/reading.ts';

test('clampFontScale keeps a value inside the readable range', () => {
  assert.equal(clampFontScale(120), 120);
  assert.equal(clampFontScale(MIN_FONT_SCALE - 40), MIN_FONT_SCALE);
  assert.equal(clampFontScale(MAX_FONT_SCALE + 40), MAX_FONT_SCALE);
});

test('clampFontScale falls back to the default for garbage', () => {
  assert.equal(clampFontScale(Number.NaN), DEFAULT_FONT_SCALE);
  assert.equal(clampFontScale(Number.POSITIVE_INFINITY), DEFAULT_FONT_SCALE);
});
