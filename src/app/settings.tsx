import Constants from 'expo-constants';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { createBackup, restoreBackup } from '@/lib/backup';
import { OnboardingTour } from '@/components/OnboardingTour';
import {
  DEFAULT_LOCK_MESSAGE,
  MAX_LOCK_MESSAGE_LENGTH,
  renderLockMessage,
} from '@/lib/lockMessage';
import { MAX_FONT_SCALE, MIN_FONT_SCALE, clampFontScale } from '@/lib/reading';
import { disableDailyReminder, enableDailyReminder, loadReminder } from '@/lib/reminders';
import { storage } from '@/lib/storage';
import { useTheme, type Palette, type ThemePreference } from '@/lib/theme';
import { deleteVoice, isVoiceReady } from '@/lib/voice';

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, preference, setPreference } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [fontScale, setFontScale] = useState(100);
  const [goal, setGoal] = useState(20);
  const [messageDraft, setMessageDraft] = useState('');
  const [reminderOn, setReminderOn] = useState(false);
  const [reminderBusy, setReminderBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [voiceReady, setVoiceReady] = useState(isVoiceReady);
  const [tourVisible, setTourVisible] = useState(false);

  useEffect(() => {
    storage.loadFontScale().then((saved) => setFontScale(clampFontScale(saved)));
    storage.loadGoalMinutes().then((saved) => {
      if (Number.isFinite(saved)) setGoal(saved);
    });
    loadReminder().then((reminder) => setReminderOn(reminder.enabled));
    storage.loadLockMessage().then(setMessageDraft);
  }, []);

  const changeFontScale = (delta: number) => {
    const next = clampFontScale(fontScale + delta);
    setFontScale(next);
    storage.saveFontScale(next);
  };

  const changeGoal = (minutes: number) => {
    setGoal(minutes);
    storage.saveGoalMinutes(minutes);
  };

  const toggleReminder = async (value: boolean) => {    if (reminderBusy) return;
    setReminderBusy(true);
    try {
      if (value) {
        const result = await enableDailyReminder();
        if (result.ok) setReminderOn(true);
        else Alert.alert('Reminder not enabled', result.error);
      } else {
        await disableDailyReminder();
        setReminderOn(false);
      }
    } finally {
      setReminderBusy(false);
    }
  };

  const saveMessage = async () => {
    const message = messageDraft.trim().slice(0, MAX_LOCK_MESSAGE_LENGTH);
    await storage.saveLockMessage(message);
    setMessageDraft(message);
    Alert.alert(
      'Lock message saved',
      message
        ? 'It will appear when you try to leave a running session.'
        : 'The default message will be used.'
    );
  };

  const backUp = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const backup = await createBackup();
      const message = JSON.stringify(backup, null, 2);
      if (Platform.OS === 'web') {
        // Browser preview: download the file instead of a share sheet.
        const url = URL.createObjectURL(new Blob([message], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = `shelf-backup-${new Date().toISOString().slice(0, 10)}.json`;
        link.click();
        URL.revokeObjectURL(url);
      } else {
        await Share.share({ title: 'Shelf backup', message });
      }
    } catch (e) {
      Alert.alert(
        'Backup failed',
        e instanceof Error ? e.message : 'Could not create the backup.'
      );
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/plain', 'application/octet-stream'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || !picked.assets?.[0]) return;
      const uri = picked.assets[0].uri;
      const text =
        Platform.OS === 'web' ? await (await fetch(uri)).text() : await new File(uri).text();
      const summary = await restoreBackup(JSON.parse(text));
      Alert.alert(
        'Backup restored',
        `${summary.booksAdded} book(s) added · ${summary.sessionsAdded} session(s) added · ${summary.notesAdded} note(s) added · ${summary.progressUpdated} reading position(s) checked.`
      );
    } catch (e) {
      Alert.alert(
        'Restore failed',
        e instanceof Error ? e.message : 'That file could not be read.'
      );
    } finally {
      setBusy(false);
    }
  };

  const clearHistory = () => {
    Alert.alert(
      'Clear reading history?',
      'Every saved session, and your streak, will be removed. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: () => {
            storage.saveSessions([]);
          },
        },
      ]
    );
  };

  const version = Constants.expoConfig?.version ?? '1.0.0';

  return (
    <View style={styles.container}>
    <ScrollView
      style={styles.container}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 48 },
      ]}
    >
      <View style={styles.headerRow}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Text style={styles.back}>‹ Back</Text>
        </Pressable>
        <Text style={styles.heading}>Settings</Text>
      </View>

      <Text style={styles.sectionLabel}>Appearance</Text>
      <View style={styles.card}>
        <Text style={styles.rowTitle}>Theme</Text>
        <Text style={styles.rowBody}>System follows your phone’s light/dark mode.</Text>
        <View style={styles.chipRow}>
          {THEME_OPTIONS.map((option) => (
            <Pressable
              key={option.value}
              onPress={() => setPreference(option.value)}
              accessibilityRole="button"
              accessibilityState={{ selected: preference === option.value }}
              accessibilityLabel={`${option.label} theme`}
              style={[styles.chip, preference === option.value && styles.chipActive]}
            >
              <Text
                style={[styles.chipText, preference === option.value && styles.chipTextActive]}
              >
                {option.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <Text style={styles.sectionLabel}>Reading</Text>
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Font size</Text>
            <Text style={styles.rowBody}>Applies to every book you open.</Text>
          </View>
          <View style={styles.stepper}>
            <Pressable
              style={styles.stepButton}
              onPress={() => changeFontScale(-10)}
              disabled={fontScale <= MIN_FONT_SCALE}
              accessibilityRole="button"
              accessibilityLabel="Decrease font size"
            >
              <Text style={styles.stepButtonText}>A−</Text>
            </Pressable>
            <Text style={styles.stepValue}>{fontScale}%</Text>
            <Pressable
              style={styles.stepButton}
              onPress={() => changeFontScale(10)}
              disabled={fontScale >= MAX_FONT_SCALE}
              accessibilityRole="button"
              accessibilityLabel="Increase font size"
            >
              <Text style={styles.stepButtonText}>A+</Text>
            </Pressable>
          </View>
        </View>
      </View>

      <Text style={styles.sectionLabel}>Daily goal</Text>
      <View style={styles.card}>
        <Text style={styles.rowTitle}>Minutes per day</Text>
        <Text style={styles.rowBody}>Shown on the shelf. Pick Off to hide it.</Text>
        <View style={styles.chipRow}>
          {[0, 15, 20, 30, 45, 60].map((minutes) => (
            <Pressable
              key={minutes}
              onPress={() => changeGoal(minutes)}
              accessibilityRole="button"
              accessibilityState={{ selected: goal === minutes }}
              accessibilityLabel={minutes === 0 ? 'No daily goal' : `${minutes} minutes a day`}
              style={[styles.chip, goal === minutes && styles.chipActive]}
            >
              <Text style={[styles.chipText, goal === minutes && styles.chipTextActive]}>
                {minutes === 0 ? 'Off' : minutes}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <Text style={styles.sectionLabel}>Focus</Text>
      <View style={styles.card}>
        <Text style={styles.rowTitle}>Lock message</Text>
        <Text style={styles.rowBody}>
          Shown when you try to leave a running session. Use {'{minutes}'} for the session
          length.
        </Text>
        <TextInput
          style={styles.messageInput}
          value={messageDraft}
          onChangeText={setMessageDraft}
          placeholder={DEFAULT_LOCK_MESSAGE}
          placeholderTextColor={colors.muted}
          maxLength={MAX_LOCK_MESSAGE_LENGTH}
          multiline
          accessibilityLabel="Lock message"
        />
        <Text style={styles.messagePreview}>“{renderLockMessage(messageDraft, 25)}”</Text>
        <Pressable
          style={styles.actionButton}
          onPress={saveMessage}
          accessibilityRole="button"
          accessibilityLabel="Save lock message"
        >
          <Text style={styles.actionButtonText}>Save message</Text>
        </Pressable>
      </View>

      <Text style={styles.sectionLabel}>Reminders</Text>
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Daily reading nudge</Text>
            <Text style={styles.rowBody}>
              One notification at 8:00 pm to remind you to pick up a book.
            </Text>
          </View>
          <Switch
            value={reminderOn}
            onValueChange={toggleReminder}
            disabled={reminderBusy}
            trackColor={{ true: colors.accent, false: colors.cardAlt }}
            thumbColor={colors.card}
            accessibilityLabel="Daily reading reminder"
          />
        </View>
      </View>

      <Text style={styles.sectionLabel}>Your data</Text>
      <View style={styles.card}>
        <Pressable
          style={[styles.actionButton, busy && styles.actionButtonDisabled]}
          onPress={backUp}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="Back up reading data"
        >
          <Text style={styles.actionButtonText}>Back up reading data</Text>
        </Pressable>
        <Text style={styles.rowBody}>
          Saves your shelf, reading positions and session history as a JSON file. Book files
          themselves stay in your library.
        </Text>
        <Pressable
          style={[styles.actionButton, busy && styles.actionButtonDisabled]}
          onPress={restore}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="Restore from backup"
        >
          <Text style={styles.actionButtonText}>Restore from backup</Text>
        </Pressable>
        <Text style={styles.rowBody}>
          Merges a backup into what is already here: nothing is deleted or overwritten with older
          data.
        </Text>
        <Pressable
          style={styles.actionButton}
          onPress={clearHistory}
          accessibilityRole="button"
          accessibilityLabel="Clear reading history"
        >
          <Text style={[styles.actionButtonText, styles.dangerText]}>Clear reading history</Text>
        </Pressable>
      </View>

      {voiceReady ? (
        <>
          <Text style={styles.sectionLabel}>Read aloud</Text>
          <View style={styles.card}>
            <Pressable
              style={styles.actionButton}
              onPress={() => deleteVoice().finally(() => setVoiceReady(isVoiceReady()))}
              accessibilityRole="button"
              accessibilityLabel="Delete the downloaded voice"
            >
              <Text style={styles.actionButtonText}>Delete the downloaded voice</Text>
            </Pressable>
            <Text style={styles.rowBody}>
              Frees about 400 MB. You can download it again from Listen in any book.
            </Text>
          </View>
        </>
      ) : null}

      <Text style={styles.sectionLabel}>Help</Text>
      <View style={styles.card}>
        <Pressable
          style={styles.actionButton}
          onPress={() => setTourVisible(true)}
          accessibilityRole="button"
          accessibilityLabel="Show the tour again"
        >
          <Text style={styles.actionButtonText}>Show the tour again</Text>
        </Pressable>
      </View>

      <Text style={styles.sectionLabel}>About</Text>
      <View style={styles.card}>
        <Text style={styles.rowTitle}>Shelf {version}</Text>
        <Text style={styles.rowBody}>
          A focus reader: lock into a book, keep score of every distraction.
        </Text>
      </View>
    </ScrollView>

    {tourVisible ? <OnboardingTour onDone={() => setTourVisible(false)} /> : null}
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    content: { paddingHorizontal: 20 },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 14,
      marginBottom: 24,
      marginTop: 4,
    },
    back: { color: colors.muted, fontSize: 15 },
    heading: { color: colors.text, fontSize: 30, fontWeight: '700', letterSpacing: -0.5 },
    sectionLabel: {
      color: colors.muted,
      fontSize: 12,
      letterSpacing: 2,
      fontWeight: '700',
      marginBottom: 10,
    },
    card: {
      backgroundColor: colors.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      marginBottom: 24,
      gap: 10,
    },
    rowTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
    rowBody: { color: colors.muted, fontSize: 12, lineHeight: 17 },
    rowBetween: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    rowText: { flex: 1 },
    chipRow: { flexDirection: 'row', gap: 8 },
    chip: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 10,
      borderRadius: 10,
      backgroundColor: colors.cardAlt,
    },
    chipActive: { backgroundColor: colors.accent },
    chipText: { color: colors.muted, fontSize: 13, fontWeight: '600' },
    chipTextActive: { color: colors.bg },
    stepper: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    stepButton: {
      width: 40,
      height: 40,
      borderRadius: 10,
      backgroundColor: colors.cardAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepButtonText: { color: colors.text, fontSize: 13, fontWeight: '700' },
    stepValue: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '600',
      minWidth: 42,
      textAlign: 'center',
    },
    actionButton: {
      backgroundColor: colors.accentSoft,
      borderRadius: 11,
      paddingVertical: 12,
      alignItems: 'center',
    },
    actionButtonDisabled: { opacity: 0.45 },
    actionButtonText: { color: colors.accent, fontSize: 14, fontWeight: '700' },
    dangerText: { color: colors.danger },
    messageInput: {
      backgroundColor: colors.cardAlt,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: colors.text,
      fontSize: 14,
      minHeight: 64,
      textAlignVertical: 'top',
    },
    messagePreview: {
      color: colors.accent,
      fontSize: 13,
      fontStyle: 'italic',
      lineHeight: 19,
    },
  });
