/**
 * Pure focus-session math, kept out of the reader screen so it can be tested
 * without React Native around.
 */

export const MAX_SESSION_MINUTES = 180;

/**
 * A route can ask for a session length, but it is only a hint: the countdown
 * itself is re-derived from the persisted session. Clamp the hint so a deep
 * link can't create an absurd or negative timer.
 */
export function parsePlannedMinutes(raw?: string): number {
  const value = Math.floor(Number(raw));
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(MAX_SESSION_MINUTES, value);
}

export function formatClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, '0');
  const seconds = Math.floor(totalSeconds % 60)
    .toString()
    .padStart(2, '0');
  return `${minutes}:${seconds}`;
}

/**
 * Time left on a persisted session, clamped to the length it was started
 * with. Returns 0 once the deadline has passed, so an expired session is
 * never resumed.
 */
export function remainingSeconds(
  endsAt: number,
  plannedMinutes: number,
  now: number = Date.now()
): number {
  const left = Math.round((endsAt - now) / 1000);
  if (!Number.isFinite(left) || left <= 0) return 0;
  return Math.min(left, plannedMinutes * 60);
}

/** Seconds actually spent reading, from what is left of the session. */
export function secondsRead(plannedMinutes: number, remaining: number): number {
  return Math.max(0, Math.round(plannedMinutes * 60 - remaining));
}

/** Whole (rounded-up) minutes left, for the resume card on the shelf. */
export function minutesUntil(endsAt: number, now: number = Date.now()): number {
  return Math.max(1, Math.ceil((endsAt - now) / 60000));
}
