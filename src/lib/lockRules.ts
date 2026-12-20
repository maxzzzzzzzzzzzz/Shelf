/**
 * Pure rules for the lock settings, kept out of lock.ts so they can be tested
 * without AsyncStorage or Expo native modules.
 */

/**
 * The system Settings app is never kept during a session: it is where the
 * Accessibility service gets switched off, so allowing it would defeat the
 * lock. Emergency access comes from the keep-list apps and from the session
 * timer, which always expires.
 */
export function isSettingsPackage(packageName: string): boolean {
  return /(^|\.)settings$/i.test(packageName);
}

/** Drops anything from a keep-list that would let the lock be dismantled. */
export function sanitizeAllowedPackages(allowed: string[]): string[] {
  return allowed.filter((packageName) => !isSettingsPackage(packageName));
}
