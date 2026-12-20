import type { ReaderBookState } from './readerHtml';
import type { Book, Progress, SessionRecord } from './types';

/**
 * Pure backup format: parsing an untrusted file and merging it into the
 * device's data. Kept apart from backup.ts (which touches storage) so it can
 * be tested without React Native around.
 */

export type Backup = {
  app: 'shelf';
  version: 1;
  exportedAt: number;
  imported: Book[];
  progress: Record<string, Progress>;
  sessions: SessionRecord[];
  readerStates: Record<string, ReaderBookState>;
  fontScale: number;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const isBook = (value: unknown): value is Book =>
  isRecord(value) && typeof value.id === 'string' && typeof value.title === 'string';

const isSession = (value: unknown): value is SessionRecord =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  typeof value.endedAt === 'number' &&
  typeof value.secondsRead === 'number';

const isProgress = (value: unknown): value is Progress =>
  isRecord(value) && typeof value.percent === 'number' && typeof value.updatedAt === 'number';

const isBookmark = (value: unknown) =>
  isRecord(value) && typeof value.cfi === 'string';

const isHighlight = (value: unknown) =>
  isRecord(value) && typeof value.cfi === 'string' && typeof value.text === 'string';

const isVocabEntry = (value: unknown) => isRecord(value) && typeof value.word === 'string';

const isReaderState = (value: unknown): value is ReaderBookState => isRecord(value);

/** Cleans one stored reader state, dropping entries that make no sense. */
export function normalizeReaderState(value: ReaderBookState): ReaderBookState {
  const bookmarks = (Array.isArray(value.bookmarks) ? value.bookmarks : []).filter(isBookmark);
  const highlights = (Array.isArray(value.highlights) ? value.highlights : []).filter(isHighlight);
  const vocab = (Array.isArray(value.vocab) ? value.vocab : []).filter(isVocabEntry);
  return {
    bookmarks: bookmarks as ReaderBookState['bookmarks'],
    highlights: highlights as ReaderBookState['highlights'],
    vocab: vocab as ReaderBookState['vocab'],
  };
}

/** Adds items the target doesn't have yet, identified by `key`. */
function mergeItems<T>(existing: T[], incoming: T[], key: (item: T) => string): T[] {
  const seen = new Set(existing.map(key));
  return [...existing, ...incoming.filter((item) => !seen.has(key(item)))];
}

/** Item-level merge: a restore adds new highlights/words but never duplicates. */
export function mergeReaderState(
  existing: ReaderBookState,
  incoming: ReaderBookState
): ReaderBookState {
  return {
    bookmarks: mergeItems(existing.bookmarks, incoming.bookmarks, (entry) => entry.cfi),
    highlights: mergeItems(existing.highlights, incoming.highlights, (entry) => entry.cfi),
    vocab: mergeItems(existing.vocab, incoming.vocab, (entry) => entry.word.toLowerCase()),
  };
}

export function mergeReaderStates(
  existing: Record<string, ReaderBookState>,
  incoming: Record<string, ReaderBookState>
): Record<string, ReaderBookState> {
  const merged = { ...existing };
  for (const [bookId, state] of Object.entries(incoming)) {
    merged[bookId] = merged[bookId] ? mergeReaderState(merged[bookId], state) : state;
  }
  return merged;
}

/**
 * Validates an untrusted backup file. Entries that do not look like books,
 * sessions or progress are dropped instead of failing the whole restore.
 */
export function parseBackup(raw: unknown): Backup {
  if (!isRecord(raw) || raw.app !== 'shelf') {
    throw new Error('This file is not a Shelf backup.');
  }
  const progress: Record<string, Progress> = {};
  if (isRecord(raw.progress)) {
    for (const [bookId, value] of Object.entries(raw.progress)) {
      if (isProgress(value)) progress[bookId] = value;
    }
  }
  const readerStates: Record<string, ReaderBookState> = {};
  if (isRecord(raw.readerStates)) {
    for (const [bookId, value] of Object.entries(raw.readerStates)) {
      if (isReaderState(value)) readerStates[bookId] = normalizeReaderState(value);
    }
  }
  return {
    app: 'shelf',
    version: 1,
    exportedAt: typeof raw.exportedAt === 'number' ? raw.exportedAt : Date.now(),
    imported: Array.isArray(raw.imported) ? raw.imported.filter(isBook) : [],
    progress,
    sessions: Array.isArray(raw.sessions) ? raw.sessions.filter(isSession) : [],
    readerStates,
    fontScale:
      typeof raw.fontScale === 'number' && Number.isFinite(raw.fontScale) ? raw.fontScale : 100,
  };
}

/** Adds books the shelf doesn't have yet; existing ids win. */
export function mergeImported(existing: Book[], incoming: Book[]): Book[] {
  const seen = new Set(existing.map((book) => book.id));
  return [...existing, ...incoming.filter((book) => !seen.has(book.id))];
}

/** Keeps the most recently updated reading position per book. */
export function mergeProgress(
  existing: Record<string, Progress>,
  incoming: Record<string, Progress>
): Record<string, Progress> {
  const merged = { ...existing };
  for (const [bookId, progress] of Object.entries(incoming)) {
    const current = merged[bookId];
    if (!current || progress.updatedAt > current.updatedAt) merged[bookId] = progress;
  }
  return merged;
}

/** Unions sessions by id, newest first, so a restore can't double-count. */
export function mergeSessions(
  existing: SessionRecord[],
  incoming: SessionRecord[]
): SessionRecord[] {
  const byId = new Map<string, SessionRecord>();
  for (const session of [...existing, ...incoming]) byId.set(session.id, session);
  return [...byId.values()].sort((a, b) => b.endedAt - a.endedAt);
}
