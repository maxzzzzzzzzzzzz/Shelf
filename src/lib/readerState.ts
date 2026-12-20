import AsyncStorage from '@react-native-async-storage/async-storage';

import type { ReaderBookState } from './readerHtml';

/**
 * Highlights, bookmarks and saved words live per book in AsyncStorage. This
 * module is the single owner of that key format, shared by the readers, the
 * notes library and book deletion.
 */

const readerKey = (bookId: string) => `shelf:reader:${bookId}`;

const empty = (): ReaderBookState => ({ bookmarks: [], highlights: [], vocab: [] });

function normalize(raw: string | null | undefined): ReaderBookState {
  if (!raw) return empty();
  try {
    const parsed = JSON.parse(raw) as Partial<ReaderBookState>;
    return {
      bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
      highlights: Array.isArray(parsed.highlights) ? parsed.highlights : [],
      vocab: Array.isArray(parsed.vocab) ? parsed.vocab : [],
    };
  } catch {
    return empty();
  }
}

export async function loadReaderState(bookId: string): Promise<ReaderBookState> {
  try {
    return normalize(await AsyncStorage.getItem(readerKey(bookId)));
  } catch {
    return empty();
  }
}

export async function saveReaderState(bookId: string, state: ReaderBookState): Promise<void> {
  await AsyncStorage.setItem(readerKey(bookId), JSON.stringify(state));
}

export async function removeReaderState(bookId: string): Promise<void> {
  await AsyncStorage.removeItem(readerKey(bookId));
}

/** Loads the saved state of many books at once (one storage round trip). */
export async function loadReaderStates(
  bookIds: string[]
): Promise<Record<string, ReaderBookState>> {
  const states: Record<string, ReaderBookState> = {};
  if (bookIds.length === 0) return states;
  const pairs = await AsyncStorage.multiGet(bookIds.map(readerKey));
  bookIds.forEach((bookId, index) => {
    states[bookId] = normalize(pairs[index]?.[1]);
  });
  return states;
}

/** Loads every book's reader state, for backups. */
export async function loadAllReaderStates(): Promise<Record<string, ReaderBookState>> {
  const prefix = 'shelf:reader:';
  const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(prefix));
  if (keys.length === 0) return {};
  const pairs = await AsyncStorage.multiGet(keys);
  const states: Record<string, ReaderBookState> = {};
  for (const [key, raw] of pairs) {
    states[key.slice(prefix.length)] = normalize(raw);
  }
  return states;
}
