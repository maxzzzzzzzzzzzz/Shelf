/* eslint-disable import/namespace -- expo-notifications re-exports these enums at
   runtime, but the resolver can't follow the re-export chain in the package index. */
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { storage } from './storage';
import type { ReminderSettings } from './types';

const CHANNEL_ID = 'reading-reminder';
const DEFAULT_HOUR = 20;
const DEFAULT_MINUTE = 0;

export type EnableResult = { ok: true } | { ok: false; error: string };

export function loadReminder(): Promise<ReminderSettings> {
  return storage.loadReminder();
}

/**
 * Schedules one daily local notification. Safe to call again: the previous
 * schedule is cancelled first, so there is never more than one reminder.
 */
export async function enableDailyReminder(
  hour: number = DEFAULT_HOUR,
  minute: number = DEFAULT_MINUTE
): Promise<EnableResult> {
  if (Platform.OS === 'android') {
    // Android 13 only shows the permission prompt once a channel exists.
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'Reading reminder',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }

  const current = await Notifications.getPermissionsAsync();
  let granted =
    current.granted ||
    current.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
  if (!granted) {
    const asked = await Notifications.requestPermissionsAsync();
    granted =
      asked.granted ||
      asked.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
  }
  if (!granted) {
    return {
      ok: false,
      error: 'Notifications are turned off for Shelf. Enable them in your phone settings.',
    };
  }

  const existing = await storage.loadReminder();
  if (existing.identifier) {
    await Notifications.cancelScheduledNotificationAsync(existing.identifier);
  }

  const identifier = await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Time to read',
      body: 'A few quiet pages now beats a scroll later.',
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour,
      minute,
      channelId: Platform.OS === 'android' ? CHANNEL_ID : undefined,
    },
  });

  await storage.saveReminder({ enabled: true, identifier, hour, minute });
  return { ok: true };
}

export async function disableDailyReminder(): Promise<void> {
  const existing = await storage.loadReminder();
  if (existing.identifier) {
    await Notifications.cancelScheduledNotificationAsync(existing.identifier);
  }
  await storage.saveReminder({
    enabled: false,
    identifier: null,
    hour: existing.hour,
    minute: existing.minute,
  });
}
