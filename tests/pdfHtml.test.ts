import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildPdfHtml } from '../src/lib/pdfHtml.ts';

test('renders pages lazily instead of eagerly', () => {
  const html = buildPdfHtml('engine', 'worker', 'AAAA');
  assert.ok(html.includes('IntersectionObserver'));
  assert.ok(html.includes('createPlaceholder'));
  assert.ok(!html.includes('renderNext'));
});

test('keeps the worker source out of executable JS and escapes script tags', () => {
  const html = buildPdfHtml('engine', 'worker</script><script>alert(1)</script>', 'AAAA');
  assert.ok(html.includes('type="application/json"'));
  assert.ok(!html.includes('worker</script><script>alert(1)'));
  assert.ok(html.includes('\\u003c/script>'));
});

test('caps device pixel ratio and retained canvases', () => {
  const html = buildPdfHtml('engine', 'worker', 'AAAA');
  assert.ok(html.includes('Math.min(window.devicePixelRatio || 1, 2)'));
  assert.ok(html.includes('MAX_RETAINED = 4'));
});

test('can be read aloud', () => {
  const html = buildPdfHtml('engine', 'worker', 'AAAA');
  assert.ok(html.includes('ShelfNarration.pdfSource'));
  assert.ok(!html.includes('__NARRATION_JS__'));
});
