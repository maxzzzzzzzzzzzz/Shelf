import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isSettingsPackage, sanitizeAllowedPackages } from '../src/lib/lockRules.ts';

test('isSettingsPackage matches settings apps, not lookalikes', () => {
  assert.equal(isSettingsPackage('com.android.settings'), true);
  assert.equal(isSettingsPackage('com.samsung.android.settings'), true);
  assert.equal(isSettingsPackage('com.android.dialer'), false);
  // A package merely containing the word is not the Settings app.
  assert.equal(isSettingsPackage('com.example.settingsnotes'), false);
});

test('sanitizeAllowedPackages drops every Settings app from the keep-list', () => {
  assert.deepEqual(
    sanitizeAllowedPackages([
      'com.android.dialer',
      'com.android.settings',
      'com.google.android.apps.messaging',
      'com.samsung.android.settings',
    ]),
    ['com.android.dialer', 'com.google.android.apps.messaging']
  );
});
