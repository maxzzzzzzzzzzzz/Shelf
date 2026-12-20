import type { SessionRecord } from './types';

/** Local-calendar day key (not UTC), so a streak matches what the user sees. */
export function dayKey(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

/**
 * Consecutive days with at least one completed session, ending today or
 * yesterday. `now` is injectable so the result is testable.
 */
export function computeStreak(sessions: SessionRecord[], now: Date = new Date()): number {
  const days = new Set(sessions.filter((s) => s.completed).map((s) => dayKey(s.endedAt)));
  const cursor = new Date(now.getTime());
  if (!days.has(dayKey(cursor.getTime()))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  let streak = 0;
  while (days.has(dayKey(cursor.getTime()))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export type DayTotal = { key: string; label: string; minutes: number };

/** Minutes read on the current local calendar day. */
export function todayMinutes(sessions: SessionRecord[], now: Date = new Date()): number {
  const key = dayKey(now.getTime());
  return Math.round(
    sessions
      .filter((session) => dayKey(session.endedAt) === key)
      .reduce((sum, session) => sum + session.secondsRead, 0) / 60
  );
}

/** Minutes read per local day for the last `days` days, oldest first. */
export function minutesByDay(
  sessions: SessionRecord[],
  days = 7,
  now: Date = new Date()
): DayTotal[] {
  const seconds = new Map<string, number>();
  for (const session of sessions) {
    const key = dayKey(session.endedAt);
    seconds.set(key, (seconds.get(key) ?? 0) + session.secondsRead);
  }
  const totals: DayTotal[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    const key = dayKey(date.getTime());
    totals.push({
      key,
      label: date.toLocaleDateString(undefined, { weekday: 'short' }),
      minutes: Math.round((seconds.get(key) ?? 0) / 60),
    });
  }
  return totals;
}

export type BookTotal = { bookId: string; seconds: number; count: number };

/** Reading time grouped by book, largest first. */
export function totalsByBook(sessions: SessionRecord[]): BookTotal[] {
  const totals = new Map<string, BookTotal>();
  for (const session of sessions) {
    const entry = totals.get(session.bookId) ?? { bookId: session.bookId, seconds: 0, count: 0 };
    entry.seconds += session.secondsRead;
    entry.count += 1;
    totals.set(session.bookId, entry);
  }
  return [...totals.values()].sort((a, b) => b.seconds - a.seconds);
}
