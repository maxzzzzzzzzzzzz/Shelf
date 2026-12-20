import { storage } from './storage';
import type { ReminderSettings } from './types';

/**
 * Web preview: expo-notifications has no web implementation, so reminders are
 * a no-op there. The native version lives in reminders.ts.
 */

export type EnableResult = { ok: true } | { ok: false; error: string };

export function loadReminder(): Promise<ReminderSettings> {
  return storage.loadReminder();
}

export async function enableDailyReminder(): Promise<EnableResult> {
  return { ok: false, error: 'Reminders are only available in the mobile app.' };
}

export async function disableDailyReminder(): Promise<void> {
  const existing = await storage.loadReminder();
  await storage.saveReminder({
    enabled: false,
    identifier: null,
    hour: existing.hour,
    minute: existing.minute,
  });
}
