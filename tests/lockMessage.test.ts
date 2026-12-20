import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  DEFAULT_LOCK_MESSAGE,
  MAX_LOCK_MESSAGE_LENGTH,
  renderLockMessage,
} from '../src/lib/lockMessage.ts';

test('uses the default message when nothing is set', () => {
  assert.equal(renderLockMessage('', 25), DEFAULT_LOCK_MESSAGE);
  assert.equal(renderLockMessage(null, 25), DEFAULT_LOCK_MESSAGE);
  assert.equal(renderLockMessage('   ', 25), DEFAULT_LOCK_MESSAGE);
});

test('fills the {minutes} placeholder, case-insensitively', () => {
  assert.equal(
    renderLockMessage('You promised to read for {minutes} minutes. Stay focused.', 25),
    'You promised to read for 25 minutes. Stay focused.'
  );
  assert.equal(renderLockMessage('{MINUTES} min. Then you are free.', 45), '45 min. Then you are free.');
});

test('keeps a message without placeholders as written', () => {
  assert.equal(renderLockMessage('  Eyes on the page.  ', 15), 'Eyes on the page.');
});

test('never rounds down to zero minutes', () => {
  assert.match(renderLockMessage('{minutes} minutes', 0), /1 minutes/);
});

test('caps the message length', () => {
  const long = renderLockMessage('x'.repeat(500), 25);
  assert.equal(long.length, MAX_LOCK_MESSAGE_LENGTH);
});
