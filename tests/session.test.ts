import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  MAX_SESSION_MINUTES,
  formatClock,
  minutesUntil,
  parsePlannedMinutes,
  remainingSeconds,
  secondsRead,
} from '../src/lib/session.ts';

test('parsePlannedMinutes accepts a normal hint', () => {
  assert.equal(parsePlannedMinutes('25'), 25);
  assert.equal(parsePlannedMinutes(' 45 '), 45);
});

test('parsePlannedMinutes rejects nonsense and clamps the maximum', () => {
  assert.equal(parsePlannedMinutes(undefined), 0);
  assert.equal(parsePlannedMinutes('0'), 0);
  assert.equal(parsePlannedMinutes('-15'), 0);
  assert.equal(parsePlannedMinutes('abc'), 0);
  assert.equal(parsePlannedMinutes('12.9'), 12);
  assert.equal(parsePlannedMinutes('9999'), MAX_SESSION_MINUTES);
});

test('formatClock pads minutes and seconds', () => {
  assert.equal(formatClock(0), '00:00');
  assert.equal(formatClock(65), '01:05');
  assert.equal(formatClock(25 * 60), '25:00');
});

test('remainingSeconds follows the deadline', () => {
  const now = 1_000_000;
  assert.equal(remainingSeconds(now + 90_000, 25, now), 90);
  assert.equal(remainingSeconds(now + 600, 25, now), 1);
  // Under half a second left counts as expired, not as a fresh second.
  assert.equal(remainingSeconds(now + 400, 25, now), 0);
});

test('remainingSeconds never resumes an expired session', () => {
  const now = 1_000_000;
  assert.equal(remainingSeconds(now - 1, 25, now), 0);
  assert.equal(remainingSeconds(now, 25, now), 0);
});

test('remainingSeconds is clamped to the planned length', () => {
  const now = 1_000_000;
  // A clock change or a rewritten deadline must not extend a 25 minute session.
  assert.equal(remainingSeconds(now + 10 * 60 * 60 * 1000, 25, now), 25 * 60);
});

test('secondsRead is what the session already used', () => {
  assert.equal(secondsRead(25, 25 * 60), 0);
  assert.equal(secondsRead(25, 10 * 60), 15 * 60);
  assert.equal(secondsRead(25, 0), 25 * 60);
  // Never negative, even if remaining somehow exceeds the plan.
  assert.equal(secondsRead(25, 26 * 60), 0);
});

test('minutesUntil rounds up and never shows zero', () => {
  const now = 1_000_000;
  assert.equal(minutesUntil(now + 61_000, now), 2);
  assert.equal(minutesUntil(now + 1_000, now), 1);
  assert.equal(minutesUntil(now - 5_000, now), 1);
});
