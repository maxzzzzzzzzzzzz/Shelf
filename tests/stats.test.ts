import assert from 'node:assert/strict';
import { test } from 'node:test';

import { computeStreak, dayKey, minutesByDay, todayMinutes, totalsByBook } from '../src/lib/stats.ts';
import type { SessionRecord } from '../src/lib/types.ts';

function session(endedAt: Date, completed = true): SessionRecord {
  return {
    id: String(endedAt.getTime()),
    bookId: 'book',
    plannedMinutes: 25,
    secondsRead: 1500,
    interruptions: 0,
    completed,
    endedAt: endedAt.getTime(),
  };
}

const now = new Date(2026, 11, 18, 12, 0, 0); // Dec 18 2026, local time

test('dayKey uses the local calendar day', () => {
  assert.equal(dayKey(new Date(2026, 11, 18, 0, 5).getTime()), '2026-12-18');
  assert.equal(dayKey(new Date(2026, 11, 18, 23, 55).getTime()), '2026-12-18');
});

test('counts consecutive completed days ending today', () => {
  const sessions = [
    session(new Date(2026, 11, 18, 9)),
    session(new Date(2026, 11, 17, 9)),
    session(new Date(2026, 11, 16, 9)),
  ];
  assert.equal(computeStreak(sessions, now), 3);
});

test('starts from yesterday when today has no session yet', () => {
  const sessions = [session(new Date(2026, 11, 17, 9)), session(new Date(2026, 11, 16, 9))];
  assert.equal(computeStreak(sessions, now), 2);
});

test('a gap breaks the streak', () => {
  const sessions = [
    session(new Date(2026, 11, 18, 9)),
    session(new Date(2026, 11, 15, 9)),
  ];
  assert.equal(computeStreak(sessions, now), 1);
});

test('unfinished sessions do not count', () => {
  const sessions = [
    session(new Date(2026, 11, 18, 9), false),
    session(new Date(2026, 11, 17, 9)),
  ];
  assert.equal(computeStreak(sessions, now), 1);
});

test('no sessions means no streak', () => {
  assert.equal(computeStreak([], now), 0);
});

test('minutesByDay buckets reading into the last seven local days', () => {
  const sessions = [
    session(new Date(2026, 11, 18, 9)),
    session(new Date(2026, 11, 18, 10)),
    session(new Date(2026, 11, 17, 9), false),
    session(new Date(2026, 11, 10, 9)), // outside the window
  ];
  const days = minutesByDay(sessions, 7, now);
  assert.equal(days.length, 7);
  assert.equal(days[6].minutes, 50); // today: two 25 minute sessions
  assert.equal(days[5].minutes, 25); // yesterday
  assert.equal(days.reduce((sum, day) => sum + day.minutes, 0), 75);
});

test('todayMinutes only counts sessions from today', () => {
  const sessions = [
    session(new Date(2026, 11, 18, 9)),
    session(new Date(2026, 11, 18, 10), false),
    session(new Date(2026, 11, 17, 23)),
  ];
  // Two 25 minute sessions today, one yesterday.
  assert.equal(todayMinutes(sessions, now), 50);
  assert.equal(todayMinutes([], now), 0);
});

test('totalsByBook groups by book and sorts by time read', () => {
  const sessions = [
    { ...session(new Date(2026, 11, 18, 9)), bookId: 'a', secondsRead: 600 },
    { ...session(new Date(2026, 11, 18, 10)), bookId: 'b', secondsRead: 1200 },
    { ...session(new Date(2026, 11, 17, 10)), bookId: 'a', secondsRead: 900 },
  ];
  const totals = totalsByBook(sessions);
  assert.deepEqual(
    totals.map((entry) => entry.bookId),
    ['a', 'b']
  );
  assert.equal(totals[0].seconds, 1500);
  assert.equal(totals[0].count, 2);
});
