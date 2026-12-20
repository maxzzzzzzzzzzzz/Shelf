import {
  mergeImported,
  mergeProgress,
  mergeReaderStates,
  mergeSessions,
  parseBackup,
  type Backup,
} from './backupFormat';
import { loadAllReaderStates, loadReaderStates, saveReaderState } from './readerState';
import { storage } from './storage';
import type { ReaderBookState } from './readerHtml';

export type { Backup } from './backupFormat';
export {
  mergeImported,
  mergeProgress,
  mergeReaderState,
  mergeReaderStates,
  mergeSessions,
  parseBackup,
} from './backupFormat';

export type RestoreSummary = {
  booksAdded: number;
  sessionsAdded: number;
  progressUpdated: number;
  notesAdded: number;
};

export async function createBackup(): Promise<Backup> {
  const [imported, progress, sessions, readerStates, fontScale] = await Promise.all([
    storage.loadImported(),
    storage.loadProgress(),
    storage.loadSessions(),
    loadAllReaderStates(),
    storage.loadFontScale(),
  ]);
  return {
    app: 'shelf',
    version: 1,
    exportedAt: Date.now(),
    imported,
    progress,
    sessions,
    readerStates,
    fontScale,
  };
}

const itemCount = (state?: ReaderBookState) =>
  state ? state.bookmarks.length + state.highlights.length + state.vocab.length : 0;

/** Merges a parsed backup into what is already on the device. */
export async function restoreBackup(raw: unknown): Promise<RestoreSummary> {
  const backup = parseBackup(raw);
  const [imported, progress, sessions, readerStates] = await Promise.all([
    storage.loadImported(),
    storage.loadProgress(),
    storage.loadSessions(),
    loadReaderStates(Object.keys(backup.readerStates)),
  ]);

  const nextImported = mergeImported(imported, backup.imported);
  const nextProgress = mergeProgress(progress, backup.progress);
  const nextSessions = mergeSessions(sessions, backup.sessions);
  const nextReaderStates = mergeReaderStates(readerStates, backup.readerStates);

  let notesAdded = 0;
  for (const [bookId, state] of Object.entries(nextReaderStates)) {
    notesAdded += itemCount(state) - itemCount(readerStates[bookId]);
  }

  await Promise.all([
    storage.saveImported(nextImported),
    storage.saveProgress(nextProgress),
    storage.saveSessions(nextSessions),
    storage.saveFontScale(backup.fontScale),
    ...Object.entries(nextReaderStates).map(([bookId, state]) => saveReaderState(bookId, state)),
  ]);

  return {
    booksAdded: nextImported.length - imported.length,
    sessionsAdded: nextSessions.length - sessions.length,
    progressUpdated: Object.keys(backup.progress).length,
    notesAdded,
  };
}
