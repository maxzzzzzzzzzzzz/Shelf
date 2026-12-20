import { Platform } from 'react-native';

import type { LockMode } from './lock';

export type InstalledApp = { packageName: string; name: string };

type BlockerNative = {
  isAccessibilityEnabled: () => boolean;
  getInstalledApps: () => InstalledApp[];
  startSession: (
    blocked: string[],
    allowed: string[],
    strict: boolean,
    seconds: number,
    message: string
  ) => boolean;
  endSession: () => boolean;
  openAccessibilitySettings: () => boolean;
  getBlockedCount: () => number;
};

/**
 * Bridge to the Android blocker native module (modules/blocker).
 * In Expo Go the module does not exist and every call is a no-op.
 */
function loadBlocker(): BlockerNative | null {
  if (Platform.OS !== 'android') return null;
  try {
    // Expo Go does not include this module - keep the require optional.
    const core = require('expo-modules-core');
    return core.requireOptionalNativeModule('Blocker') as BlockerNative | null;
  } catch {
    return null;
  }
}

const blocker = loadBlocker();

export function isNativeBlockAvailable(): boolean {
  return Boolean(blocker);
}

export function isAccessibilityEnabled(): boolean {
  return blocker?.isAccessibilityEnabled() ?? false;
}

export function openAccessibilitySettings(): void {
  blocker?.openAccessibilitySettings();
}

export function getInstalledApps(): InstalledApp[] {
  return blocker?.getInstalledApps() ?? [];
}

/**
 * Arms the Android accessibility service for the time actually left in the
 * session, so a paused-and-resumed session does not end with the OS lock
 * already expired.
 */
export function startNativeBlock(
  remainingSeconds: number,
  mode: LockMode,
  message = ''
): boolean {
  return (
    blocker?.startSession(
      mode.blocked,
      mode.allowed,
      mode.strict,
      Math.max(1, Math.round(remainingSeconds)),
      message
    ) ?? false
  );
}

export function endNativeBlock(): void {
  blocker?.endSession();
}

export function getBlockedCount(): number {
  return blocker?.getBlockedCount() ?? 0;
}
