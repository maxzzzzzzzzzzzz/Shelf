import assert from 'node:assert/strict';
import { test } from 'node:test';

import { mapLimit } from '../src/lib/async.ts';

test('keeps results in input order', async () => {
  const result = await mapLimit([3, 1, 2], 2, async (value) => {
    await new Promise((resolve) => setTimeout(resolve, value * 5));
    return value * 10;
  });
  assert.deepEqual(result, [30, 10, 20]);
});

test('never exceeds the concurrency limit', async () => {
  let inFlight = 0;
  let peak = 0;
  await mapLimit(Array.from({ length: 12 }, (_, index) => index), 3, async () => {
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 2));
    inFlight -= 1;
  });
  assert.equal(peak, 3);
});

test('handles empty input and a limit larger than the input', async () => {
  assert.deepEqual(await mapLimit([], 4, async (value) => value), []);
  assert.deepEqual(await mapLimit([1, 2], 10, async (value) => value + 1), [2, 3]);
});

test('propagates failures', async () => {
  await assert.rejects(
    mapLimit([1, 2, 3], 2, async (value) => {
      if (value === 2) throw new Error('boom');
      return value;
    }),
    /boom/
  );
});
