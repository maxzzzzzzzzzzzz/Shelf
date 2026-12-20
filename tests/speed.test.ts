import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  averageWpm,
  currentBookProgress,
  dailyAverageMinutes,
  daysToFinish,
  estimateWords,
  formatMinutes,
  minutesToFinish,
  sessionSpeed,
  speedImprovement,
  speedTrend,
  todayTargetMinutes,
} from '../src/lib/speed.ts';
import type { SessionRecord } from '../src/lib/types.ts';

const session = (wpm: number, endedAt: number, extra: Partial<SessionRecord> = {}): SessionRecord => ({
  id: String(endedAt),
  bookId: 'book',
  plannedMinutes: 25,
  secondsRead: 1500,
  interruptions: 0,
  completed: true,
  endedAt,
  wordsRead: wpm * 25,
  wpm,
  ...extra,
});

const now = new Date(2026, 11, 18, 12, 0, 0);

test('estimateWords converts epub locations to words', () => {
  assert.equal(estimateWords(600), Math.round((600 * 1024) / 6));
  assert.equal(estimateWords(0), 0);
  assert.equal(estimateWords(Number.NaN), 0);
});

test('sessionSpeed uses the percent covered', () => {
  // 1% of 50,000 words = 500 words in 5 minutes = 100 wpm.
  const speed = sessionSpeed(0.2, 0.21, 50_000, 300);
  assert.ok(speed);
  assert.equal(speed.wordsRead, 500);
  assert.equal(speed.wpm, 100);
});

test('sessionSpeed ignores no-progress and broken input', () => {
  assert.equal(sessionSpeed(0.5, 0.5, 50_000, 300), null);
  assert.equal(sessionSpeed(0.5, 0.4, 50_000, 300), null);
  assert.equal(sessionSpeed(0, 1, 0, 300), null);
  assert.equal(sessionSpeed(0, 1, 50_000, 0), null);
});

test('averageWpm weights by words and time', () => {
  // 200 wpm for 25 min (5000 words) + 100 wpm for 25 min (2500 words)
  const sessions = [session(200, 1000), session(100, 2000)];
  // 7500 words / 50 minutes = 150
  assert.equal(averageWpm(sessions), 150);
  assert.equal(averageWpm([]), null);
  assert.equal(averageWpm([session(0, 1000, { wpm: undefined, wordsRead: undefined })]), null);
});

test('speedImprovement compares the newer half with the older half', () => {
  const sessions = [
    session(100, 1000),
    session(100, 2000),
    session(150, 3000),
    session(150, 4000),
  ];
  assert.equal(speedImprovement(sessions), 50);
  // Not enough history to judge.
  assert.equal(speedImprovement([session(100, 1000)]), null);
});

test('dailyAverageMinutes spreads the week over every day', () => {
  const sessions = [
    session(200, new Date(2026, 11, 18, 9).getTime()),
    session(200, new Date(2026, 11, 16, 9).getTime()),
  ];
  // Two 25 minute sessions in a 7 day window.
  assert.equal(dailyAverageMinutes(sessions, 7, now), 50 / 7);
});

test('minutesToFinish is remaining words over speed', () => {
  // Half of 60,000 words left at 300 wpm = 100 minutes.
  assert.equal(minutesToFinish(0.5, 60_000, 300), 100);
  assert.equal(minutesToFinish(0, 60_000, 300), 0);
  assert.equal(minutesToFinish(0.5, 0, 300), null);
  assert.equal(minutesToFinish(0.5, 60_000, 0), null);
});

test('daysToFinish never drops below a day', () => {
  assert.equal(daysToFinish(100, 20), 5);
  assert.equal(daysToFinish(5, 0), 5); // zero pace still means "5 minutes left"
  assert.equal(daysToFinish(0, 20), 1);
});

test('todayTargetMinutes adjusts the goal to the remaining book', () => {
  // 100 minutes left in 4 days: share 25, goal 20 -> 25, minus 5 read = 20.
  assert.equal(todayTargetMinutes(100, 4, 5, 20), 20);
  // Falling behind raises it: 3 days left, same book, nothing read today.
  assert.equal(todayTargetMinutes(100, 3, 0, 20), 34);
  // Meeting the goal needs nothing more.
  assert.equal(todayTargetMinutes(10, 4, 20, 20), 0);
});

test('currentBookProgress picks the most recent unfinished book', () => {
  const current = currentBookProgress({
    old: { percent: 0.4, updatedAt: 100 },
    recent: { percent: 0.7, updatedAt: 300 },
    done: { percent: 1, updatedAt: 400 },
    unread: { percent: 0, updatedAt: 500 },
  });
  assert.equal(current?.bookId, 'recent');
  assert.equal(currentBookProgress({}), null);
  assert.equal(currentBookProgress({ done: { percent: 1, updatedAt: 1 } }), null);
});

test('formatMinutes shows compact durations', () => {
  assert.equal(formatMinutes(45), '45 min');
  assert.equal(formatMinutes(120), '2 h');
  assert.equal(formatMinutes(125), '2 h 5 min');
  assert.equal(formatMinutes(-5), '0 min');
});

test('speedTrend keeps the latest measured sessions in order', () => {
  const sessions = [
    session(300, 500),
    session(100, 100),
    session(0, 200, { wpm: undefined }),
    session(200, 300),
  ];
  assert.deepEqual(speedTrend(sessions, 3), [100, 200, 300]);
  assert.deepEqual(speedTrend(sessions, 10), [100, 200, 300]);
  assert.deepEqual(speedTrend([]), []);
});
