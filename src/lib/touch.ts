import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

import { storage } from './storage';

/** Gentle vibration: a page turned by hand, a finished session. Phones only. */
let enabled = true;
storage.loadTouch().then((on) => {
  enabled = on;
});

export const touchEnabled = () => enabled;

export function setTouchEnabled(on: boolean): void {
  enabled = on;
  storage.saveTouch(on);
  if (on) feelPageTurn();
}

function feel(android: Haptics.AndroidHaptics, ios: () => Promise<void>): void {
  if (!enabled || Platform.OS === 'web') return;
  const felt = Platform.OS === 'android' ? Haptics.performAndroidHapticsAsync(android) : ios();
  // Some devices have no motor. That is fine.
  felt.catch(() => {});
}

export const feelPageTurn = () =>
  feel(Haptics.AndroidHaptics.Segment_Tick, () => Haptics.selectionAsync());

export const feelSessionEnd = () =>
  feel(Haptics.AndroidHaptics.Confirm, () =>
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
  );
