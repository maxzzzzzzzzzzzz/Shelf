import AsyncStorage from '@react-native-async-storage/async-storage';

import type { NarrationSettings } from './narration';
import type { ReadingStyle } from './shelfCore';
import type {
  ActiveSession,
  Book,
  Progress,
  ReminderSettings,
  SessionRecord,
} from './types';

const KEYS = {
  imported: 'shelf.imported.v1',
  progress: 'shelf.progress.v1',
  sessions: 'shelf.sessions.v1',
  activeSession: 'shelf.activeSession.v1',
  onboardingVersion: 'shelf.onboarding.v2',
  coverIndex: 'shelf.coverIndex.v1',
  fontScale: 'shelf.fontScale.v1',
  goalMinutes: 'shelf.goal.v1',
  reminder: 'shelf.reminder.v1',
  tags: 'shelf.tags.v1',
  wordCounts: 'shelf.wordCounts.v1',
  lockMessage: 'shelf.lockMessage.v1',
  narration: 'shelf.narration.v1',
  reading: 'shelf.reading.v1',
  touch: 'shelf.touch.v1',
} as const;

async function load<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

async function save<T>(key: string, value: T): Promise<void> {
  await AsyncStorage.setItem(key, JSON.stringify(value));
}

export const storage = {
  loadImported: () => load<Book[]>(KEYS.imported, []),
  saveImported: (books: Book[]) => save(KEYS.imported, books),
  loadProgress: () => load<Record<string, Progress>>(KEYS.progress, {}),
  saveProgress: (progress: Record<string, Progress>) => save(KEYS.progress, progress),
  loadSessions: () => load<SessionRecord[]>(KEYS.sessions, []),
  saveSessions: (sessions: SessionRecord[]) => save(KEYS.sessions, sessions),
  loadActiveSession: () => load<ActiveSession | null>(KEYS.activeSession, null),
  saveActiveSession: (session: ActiveSession | null) => save(KEYS.activeSession, session),
  loadOnboardingVersion: () => load<string | null>(KEYS.onboardingVersion, null),
  saveOnboardingVersion: (version: string) => save(KEYS.onboardingVersion, version),
  loadCoverIndex: () => load<Record<string, string>>(KEYS.coverIndex, {}),
  saveCoverIndex: (index: Record<string, string>) => save(KEYS.coverIndex, index),
  loadFontScale: () => load<number>(KEYS.fontScale, 100),
  saveFontScale: (value: number) => save(KEYS.fontScale, value),
  // The size keeps its own key: backups carry it.
  loadReading: () => load<unknown>(KEYS.reading, null),
  saveReading: (style: ReadingStyle) => save(KEYS.reading, style),
  loadTouch: () => load<boolean>(KEYS.touch, true),
  saveTouch: (on: boolean) => save(KEYS.touch, on),
  loadGoalMinutes: () => load<number>(KEYS.goalMinutes, 20),
  saveGoalMinutes: (minutes: number) => save(KEYS.goalMinutes, minutes),
  loadReminder: () =>
    load<ReminderSettings>(KEYS.reminder, {
      enabled: false,
      identifier: null,
      hour: 20,
      minute: 0,
    }),
  saveReminder: (settings: ReminderSettings) => save(KEYS.reminder, settings),
  loadTags: () => load<Record<string, string[]>>(KEYS.tags, {}),
  saveTags: (tags: Record<string, string[]>) => save(KEYS.tags, tags),
  loadWordCounts: () => load<Record<string, number>>(KEYS.wordCounts, {}),
  saveWordCounts: (counts: Record<string, number>) => save(KEYS.wordCounts, counts),
  loadLockMessage: () => load<string>(KEYS.lockMessage, ''),
  saveLockMessage: (message: string) => save(KEYS.lockMessage, message),
  loadNarration: () => load<NarrationSettings | null>(KEYS.narration, null),
  saveNarration: (settings: NarrationSettings) => save(KEYS.narration, settings),
};
