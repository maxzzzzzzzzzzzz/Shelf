import assert from 'node:assert/strict';
import { test } from 'node:test';

import { TOUR_STEPS, shouldShowTour } from '../src/lib/onboarding.ts';

test('a fresh install sees the tour', () => {
  assert.equal(shouldShowTour(null, '1.0.0'), true);
});

test('an update shows the tour again', () => {
  assert.equal(shouldShowTour('1.0.0', '1.1.0'), true);
});

test('the same version does not nag', () => {
  assert.equal(shouldShowTour('1.1.0', '1.1.0'), false);
});

test('the tour has a handful of complete steps', () => {
  assert.ok(TOUR_STEPS.length >= 3 && TOUR_STEPS.length <= 6);
  for (const step of TOUR_STEPS) {
    assert.ok(step.kicker.length > 0);
    assert.ok(step.title.length > 0);
    assert.ok(step.body.length > 20);
  }
});
