import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  mergeImported,
  mergeProgress,
  mergeReaderState,
  mergeReaderStates,
  mergeSessions,
  parseBackup,
} from '../src/lib/backupFormat.ts';
import type { ReaderBookState } from '../src/lib/readerHtml.ts';
import type { Book } from '../src/lib/types.ts';

const book = (id: string): Book => ({
  id,
  title: `Book ${id}`,
  author: 'Author',
  source: { kind: 'url', url: `https://example.com/${id}.epub` },
});

const session = (id: string, endedAt: number, secondsRead = 600) => ({
  id,
  bookId: 'book',
  plannedMinutes: 25,
  secondsRead,
  interruptions: 0,
  completed: true,
  endedAt,
});

test('parseBackup rejects files that are not Shelf backups', () => {
  assert.throws(() => parseBackup(null), /not a Shelf backup/);
  assert.throws(() => parseBackup({ app: 'other' }), /not a Shelf backup/);
});

test('parseBackup keeps valid entries and drops malformed ones', () => {
  const backup = parseBackup({
    app: 'shelf',
    imported: [book('a'), { id: 42 }, null],
    progress: {
      a: { location: 'x', percent: 0.5, updatedAt: 100 },
      b: { percent: 'half' },
    },
    sessions: [session('s1', 1000), { id: 'broken' }],
    fontScale: 'big',
  });
  assert.deepEqual(backup.imported.map((entry) => entry.id), ['a']);
  assert.deepEqual(Object.keys(backup.progress), ['a']);
  assert.deepEqual(backup.sessions.map((entry) => entry.id), ['s1']);
  assert.equal(backup.fontScale, 100);
});

test('mergeImported adds only unknown books', () => {
  const merged = mergeImported([book('a')], [book('a'), book('b')]);
  assert.deepEqual(merged.map((entry) => entry.id), ['a', 'b']);
});

test('mergeProgress keeps the newer reading position', () => {
  const merged = mergeProgress(
    { a: { location: 'old', percent: 0.1, updatedAt: 100 } },
    {
      a: { location: 'new', percent: 0.9, updatedAt: 200 },
      b: { location: 'only', percent: 0.2, updatedAt: 50 },
    }
  );
  assert.equal(merged.a.location, 'new');
  assert.equal(merged.b.location, 'only');
});

test('mergeProgress ignores a stale backup position', () => {
  const merged = mergeProgress(
    { a: { location: 'current', percent: 0.5, updatedAt: 300 } },
    { a: { location: 'stale', percent: 0.1, updatedAt: 100 } }
  );
  assert.equal(merged.a.location, 'current');
});

test('mergeSessions dedupes by id and sorts newest first', () => {
  const merged = mergeSessions(
    [session('s1', 1000), session('s2', 2000)],
    [session('s2', 2000), session('s3', 3000)]
  );
  assert.deepEqual(merged.map((entry) => entry.id), ['s3', 's2', 's1']);
});

test('a backup never double-counts the same session', () => {
  const original = [session('s1', 1000)];
  const merged = mergeSessions(original, mergeSessions(original, [session('s1', 1000)]));
  assert.equal(merged.length, 1);
});

const readerState = (highlights: string[], words: string[] = []): ReaderBookState => ({
  bookmarks: [],
  highlights: highlights.map((cfi) => ({ cfi, text: `text ${cfi}` })),
  vocab: words.map((word) => ({ word, definition: 'def', cfi: 'x' })),
});

test('parseBackup keeps valid reader states and drops invalid items', () => {
  const backup = parseBackup({
    app: 'shelf',
    readerStates: {
      a: {
        bookmarks: [{ cfi: 'b1', label: 'x', percent: 0.1 }],
        highlights: [{ cfi: 'h1', text: 'kept' }, { cfi: 42 }],
        vocab: [{ word: 'mere', definition: 'only', cfi: 'c' }, null],
      },
      b: 'nope',
    },
  });
  assert.deepEqual(Object.keys(backup.readerStates), ['a']);
  assert.equal(backup.readerStates.a.highlights.length, 1);
  assert.equal(backup.readerStates.a.vocab.length, 1);
});

test('mergeReaderState adds new highlights and words without duplicating', () => {
  const merged = mergeReaderState(
    readerState(['h1'], ['mere']),
    readerState(['h1', 'h2'], ['Mere', 'lacuna'])
  );
  assert.deepEqual(
    merged.highlights.map((entry) => entry.cfi),
    ['h1', 'h2']
  );
  // Words are matched case-insensitively.
  assert.deepEqual(
    merged.vocab.map((entry) => entry.word),
    ['mere', 'lacuna']
  );
});

test('mergeReaderStates merges per book and keeps untouched books', () => {
  const merged = mergeReaderStates(
    { a: readerState(['h1']) },
    { a: readerState(['h1', 'h2']), b: readerState(['h3']) }
  );
  assert.equal(merged.a.highlights.length, 2);
  assert.equal(merged.b.highlights.length, 1);
});

test('parses a desktop-exported shared backup', () => {
  // Same envelope the Electron app writes - the two apps exchange backups.
  const backup = parseBackup({
    app: 'shelf',
    version: 1,
    exportedAt: 123,
    fontScale: 110,
    imported: [
      { id: 'a', title: 'Book A', author: 'Author', source: { kind: 'imported', uri: '' } },
    ],
    progress: { a: { location: 'cfi', percent: 0.4, updatedAt: 100 } },
    sessions: [
      {
        id: 's1',
        bookId: 'a',
        plannedMinutes: 25,
        secondsRead: 600,
        interruptions: 1,
        completed: true,
        endedAt: 200,
      },
    ],
    readerStates: { a: { bookmarks: [], highlights: [{ cfi: 'h', text: 't' }], vocab: [] } },
    desktop: { settings: { duration: 25 } },
  });
  assert.equal(backup.imported.length, 1);
  assert.equal(backup.sessions.length, 1);
  assert.equal(backup.readerStates.a.highlights.length, 1);
  assert.equal(backup.fontScale, 110);
});
