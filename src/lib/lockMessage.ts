/**
 * The commitment message shown when someone tries to leave a running session.
 * Pure, so the placeholder handling can be tested.
 */

export const DEFAULT_LOCK_MESSAGE = 'You chose this. Stay with the book.';
export const MAX_LOCK_MESSAGE_LENGTH = 140;

/**
 * Renders the user's message for a session length: `{minutes}` becomes the
 * planned minutes. Empty input falls back to the default message.
 */
export function renderLockMessage(
  template: string | null | undefined,
  minutes: number
): string {
  const text = (template ?? '').trim() || DEFAULT_LOCK_MESSAGE;
  return text
    .replace(/\{minutes\}/gi, String(Math.max(1, Math.round(minutes))))
    .slice(0, MAX_LOCK_MESSAGE_LENGTH);
}
