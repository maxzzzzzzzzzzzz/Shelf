import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';

import { sanitizeAllowedPackages } from './lockRules';

export { isSettingsPackage } from './lockRules';

export type LockMode = {
  strict: boolean;
  blocked: string[];
  allowed: string[];
  passcodeHash: string | null;
};

export const DEFAULT_BLOCKED_PACKAGES = [
  'com.android.chrome',
  'com.google.android.youtube',
  'com.instagram.android',
  'com.zhiliaoapp.musically',
  'com.twitter.android',
  'com.facebook.katana',
  'com.snapchat.android',
  'com.reddit.frontpage',
  'com.netflix.mediaclient',
  'com.spotify.music',
  'com.discord',
  'com.whatsapp',
  'org.telegram.messenger',
];

export const DEFAULT_KEEP_PACKAGES = [
  'com.android.dialer',
  'com.google.android.dialer',
  'com.android.messaging',
  'com.google.android.apps.messaging',
  'com.android.contacts',
];

const KEY = 'shelf.lock.v1';

export const defaultLockMode: LockMode = {
  strict: true,
  blocked: DEFAULT_BLOCKED_PACKAGES,
  allowed: DEFAULT_KEEP_PACKAGES,
  passcodeHash: null,
};

export async function hashPasscode(code: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, code);
}

export async function verifyPasscode(code: string, hash: string | null): Promise<boolean> {
  if (!hash) return true;
  return (await hashPasscode(code)) === hash;
}

export async function loadLockMode(): Promise<LockMode> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return defaultLockMode;
    const saved = { ...defaultLockMode, ...(JSON.parse(raw) as Partial<LockMode>) };
    return {
      ...saved,
      allowed: sanitizeAllowedPackages(saved.allowed),
    };
  } catch {
    return defaultLockMode;
  }
}

export async function saveLockMode(mode: LockMode): Promise<void> {
  const sanitized: LockMode = {
    ...mode,
    allowed: sanitizeAllowedPackages(mode.allowed),
  };
  await AsyncStorage.setItem(KEY, JSON.stringify(sanitized));
}
