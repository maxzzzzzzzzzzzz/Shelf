import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildCopies, readCopy } from '../tools/sync-narration.mjs';

// Mobile and desktop share the read-aloud code through generated copies.
for (const [path, content] of Object.entries(buildCopies())) {
  test(`${path} is up to date (npm run sync:narration)`, () => {
    assert.ok(readCopy(path) === content, 'stale copy: run npm run sync:narration');
  });
}
