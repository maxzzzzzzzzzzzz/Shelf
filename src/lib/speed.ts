import type { SessionRecord } from './types';

/**
 * Reading-speed math. Word counts for EPUBs come from epub.js locations
 * (1024 characters each), so speeds are labelled as estimates - but the same
 * book always uses the same estimate, so trends within a book are honest.
 */

export const LOCATION_CHARS = 1024;
export const CHARS_PER_WORD = 6;

const average = (values: number[]): number =>
  values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;

export function estimateWords(totalLocations: number): number {
  if (!Number.isFinite(totalLocations) || totalLocations <= 0) return 0;
  return Math.round((totalLocations * LOCATION_CHARS) / CHARS_PER_WORD);
}

/** Words covered and the speed they imply, or null when the data can't support it. */
export function sessionSpeed(
  startPercent: number,
  endPercent: number,
  totalWords: number,
  seconds: number
): { wordsRead: number; wpm: number } | null {
  if (!(totalWords > 0) || !(seconds > 0)) return null;
  const covered = Math.min(1, Math.max(0, endPercent - startPercent));
  const wordsRead = Math.round(covered * totalWords);
  if (wordsRead <= 0) return null;
  return { wordsRead, wpm: Math.round(wordsRead / (seconds / 60)) };
}

/** Average speed across sessions, weighted by words and time. */
export function averageWpm(sessions: SessionRecord[]): number | null {
  const timed = sessions.filter(
    (session) =>
      (session.wpm ?? 0) > 0 &&
      (session.wordsRead ?? 0) > 0 &&
      session.secondsRead > 0
  );
  if (timed.length === 0) return null;
  const words = timed.reduce((sum, session) => sum + (session.wordsRead ?? 0), 0);
  const minutes = timed.reduce((sum, session) => sum + session.secondsRead / 60, 0);
  if (minutes <= 0) return null;
  return Math.round(words / minutes);
}

/**
 * Speed change between the older and the newer half of the measured
 * sessions, in percent. Null until there is enough history to mean anything.
 */
export function speedImprovement(sessions: SessionRecord[]): number | null {
  const speeds = sessions
    .filter((session) => (session.wpm ?? 0) > 0)
    .sort((a, b) => a.endedAt - b.endedAt)
    .map((session) => session.wpm as number);
  if (speeds.length < 4) return null;
  const half = Math.floor(speeds.length / 2);
  const older = average(speeds.slice(0, half));
  const newer = average(speeds.slice(half));
  if (older <= 0 || newer <= 0) return null;
  return Math.round(((newer - older) / older) * 100);
}

/** Average minutes read per day over the last `days` days. */
export function dailyAverageMinutes(
  sessions: SessionRecord[],
  days = 7,
  now: Date = new Date()
): number {
  const window = Math.max(1, days);
  const start = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - (window - 1)
  ).getTime();
  const seconds = sessions
    .filter((session) => session.endedAt >= start && session.endedAt <= now.getTime())
    .reduce((sum, session) => sum + session.secondsRead, 0);
  return seconds / 60 / window;
}

/** Minutes needed to finish the rest of a book at the given speed. */
export function minutesToFinish(
  remainingPercent: number,
  totalWords: number,
  wpm: number
): number | null {
  if (!(totalWords > 0) || !(wpm > 0)) return null;
  const wordsLeft = Math.min(1, Math.max(0, remainingPercent)) * totalWords;
  if (wordsLeft <= 0) return 0;
  return Math.ceil(wordsLeft / wpm);
}

/** Whole days to finish at a daily reading pace (never zero). */
export function daysToFinish(minutesNeeded: number, dailyMinutes: number): number {
  const pace = Math.max(1, dailyMinutes);
  return Math.max(1, Math.ceil(minutesNeeded / pace));
}

/**
 * Minutes to read today to keep the projected finish date: the larger of
 * your daily share of the remaining book and your goal, minus what you have
 * already read today.
 */
export function todayTargetMinutes(
  minutesNeeded: number,
  daysLeft: number,
  todayMinutes: number,
  goalMinutes: number
): number {
  const share = Math.ceil(minutesNeeded / Math.max(1, daysLeft));
  return Math.max(0, Math.max(share, goalMinutes) - todayMinutes);
}

/** The book most recently read but not finished - what predictions are for. */
export function currentBookProgress(
  progress: Record<string, { percent: number; updatedAt: number }>
): { bookId: string; percent: number; updatedAt: number } | null {
  const entries = Object.entries(progress)
    .filter(([, entry]) => entry.percent > 0 && entry.percent < 0.99)
    .sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  const entry = entries[0];
  return entry
    ? { bookId: entry[0], percent: entry[1].percent, updatedAt: entry[1].updatedAt }
    : null;
}

/** "95 min" / "2 h 5 min" - compact durations for stat cards. */
export function formatMinutes(total: number): string {
  const minutes = Math.max(0, Math.round(total));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  if (rest === 0) return `${hours} h`;
  return `${hours} h ${rest} min`;
}

/** Measured speeds of the most recent sessions, oldest first. */
export function speedTrend(sessions: SessionRecord[], limit = 10): number[] {
  return sessions
    .filter((session) => (session.wpm ?? 0) > 0)
    .sort((a, b) => a.endedAt - b.endedAt)
    .slice(-Math.max(1, limit))
    .map((session) => session.wpm as number);
}
