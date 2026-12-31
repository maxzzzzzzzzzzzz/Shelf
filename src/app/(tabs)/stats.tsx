import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/Type';
import { getAllBooks } from '@/lib/library';
import {
  averageWpm,
  dailyAverageMinutes,
  daysToFinish,
  minutesToFinish,
  speedImprovement,
  speedTrend,
  todayTargetMinutes,
} from '@/lib/speed';
import { currentBookId, formatMinutes } from '@/lib/shelfCore';
import { computeStreak, minutesByDay, todayMinutes, totalsByBook } from '@/lib/stats';
import { storage } from '@/lib/storage';
import { useTheme, type Palette } from '@/lib/theme';
import type { Book, Progress, SessionRecord } from '@/lib/types';

export default function StatsScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [books, setBooks] = useState<Book[]>([]);
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  const [wordCounts, setWordCounts] = useState<Record<string, number>>({});
  // Computed after the async load, not during render: the streak depends on
  // "today", which is an impure clock read.
  const [streak, setStreak] = useState(0);
  const [today, setToday] = useState(0);
  const [goalMinutes, setGoalMinutes] = useState(0);
  const insets = useSafeAreaInsets();

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        const [allSessions, allBooks, allProgress, allWordCounts, goal] = await Promise.all([
          storage.loadSessions(),
          getAllBooks(),
          storage.loadProgress(),
          storage.loadWordCounts(),
          storage.loadGoalMinutes(),
        ]);
        if (active) {
          setSessions(allSessions);
          setBooks(allBooks);
          setProgress(allProgress);
          setWordCounts(allWordCounts);
          setStreak(computeStreak(allSessions));
          setToday(todayMinutes(allSessions));
          setGoalMinutes(goal);
        }
      })();
      return () => {
        active = false;
      };
    }, [])
  );

  const totalMinutes = Math.round(sessions.reduce((sum, s) => sum + s.secondsRead, 0) / 60);
  const completedCount = sessions.filter((s) => s.completed).length;
  const totalInterruptions = sessions.reduce((sum, s) => sum + s.interruptions, 0);
  const week = minutesByDay(sessions);
  const weekMax = Math.max(1, ...week.map((day) => day.minutes));
  const trend = speedTrend(sessions);
  const trendMax = Math.max(1, ...trend);
  const byBook = totalsByBook(sessions).slice(0, 5);
  const bookMax = Math.max(1, ...byBook.map((entry) => entry.seconds));
  const bookTitle = (bookId: string) =>
    books.find((b) => b.id === bookId)?.title ?? 'A book no longer on your shelf';

  const speed = averageWpm(sessions);
  const improvement = speedImprovement(sessions);
  const currentId = currentBookId(progress, books.map((book) => book.id));
  const currentBook = books.find((book) => book.id === currentId);
  const finishMinutes =
    currentBook && speed
      ? minutesToFinish(1 - progress[currentBook.id].percent, wordCounts[currentBook.id] ?? 0, speed)
      : null;
  const finishDays =
    finishMinutes !== null
      ? daysToFinish(finishMinutes, Math.max(dailyAverageMinutes(sessions), goalMinutes))
      : null;
  const todayTarget =
    finishMinutes !== null && finishDays !== null
      ? todayTargetMinutes(finishMinutes, finishDays, today, goalMinutes)
      : 0;

  const exportHistory = async () => {
    const payload = sessions.map((session) => ({ ...session, book: bookTitle(session.bookId) }));
    try {
      await Share.share({
        title: 'Shelf reading history',
        message: JSON.stringify({ exportedAt: new Date().toISOString(), sessions: payload }, null, 2),
      });
    } catch {
      // Sharing was dismissed or is unavailable - nothing to do.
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
          onPress: async () => {
            await storage.saveSessions([]);
            setSessions([]);
            setStreak(0);
          },
        },
      ]
    );
  };

  const statCards = [
    { label: 'Minutes read', value: String(totalMinutes) },
    { label: 'Day streak', value: String(streak), hint: streak > 0 ? 'Keep it alive' : 'Start today' },
    { label: 'Sessions finished', value: String(completedCount) },
    {
      label: 'Breaks taken',
      value: String(totalInterruptions),
      hint: sessions.length > 0 ? 'Leaving the app mid-session' : undefined,
    },
    {
      label: 'Reading speed',
      value: speed ? `~${speed} wpm` : '–',
      hint:
        improvement !== null
          ? `${improvement >= 0 ? '+' : ''}${improvement}% vs earlier sessions`
          : speed
            ? 'Keep reading to see a trend'
            : 'Read an EPUB to measure',
    },
  ];

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 48 },
      ]}
    >
      <Text style={styles.kicker}>STATS</Text>
      <Text style={styles.heading}>Your reading life.</Text>

      <View style={styles.statGrid}>
        {statCards.map((card) => (
          <View key={card.label} style={styles.statCard}>
            <Text style={styles.statValue}>{card.value}</Text>
            <Text style={styles.statLabel}>{card.label}</Text>
            {card.hint ? <Text style={styles.statHint}>{card.hint}</Text> : null}
          </View>
        ))}
      </View>

      {week.some((day) => day.minutes > 0) ? (
        <>
      <Text style={styles.sectionLabel}>Last 7 days</Text>
      <View style={styles.weekCard}>
        {week.map((day) => (
          <View key={day.key} style={styles.weekColumn}>
            <Text style={styles.weekValue}>{day.minutes > 0 ? day.minutes : ''}</Text>
            <View style={styles.weekTrack}>
              <View
                style={[
                  styles.weekBar,
                  { height: Math.max(3, Math.round((day.minutes / weekMax) * 56)) },
                ]}
              />
            </View>
            <Text style={styles.weekLabel}>{day.label}</Text>
          </View>
        ))}
      </View>
        </>
      ) : null}

      {trend.length >= 2 ? (
        <>
          <Text style={styles.sectionLabel}>Speed trend</Text>
          <View style={styles.weekCard}>
            {trend.map((value, index) => (
              <View key={index} style={styles.weekColumn}>
                <Text style={styles.weekValue}>
                  {index === trend.length - 1 ? `${value}` : ''}
                </Text>
                <View style={styles.weekTrack}>
                  <View
                    style={[
                      styles.weekBar,
                      { height: Math.max(3, Math.round((value / trendMax) * 56)) },
                    ]}
                  />
                </View>
                <Text style={styles.weekLabel}>
                  {index === trend.length - 1 ? 'now' : index === 0 ? 'old' : ' '}
                </Text>
              </View>
            ))}
          </View>
        </>
      ) : null}

      {currentBook && finishMinutes !== null ? (
        <>
          <Text style={styles.sectionLabel}>Time to finish</Text>
          <View style={styles.finishCard}>
            <Text style={styles.finishTitle} numberOfLines={1}>
              {currentBook.title}
            </Text>
            <Text style={styles.finishBody}>
              ~{formatMinutes(finishMinutes)} left at your speed
              {finishDays !== null
                ? ` · about ${finishDays} day${finishDays === 1 ? '' : 's'} at your daily pace`
                : ''}
              {todayTarget > 0 ? ` · read ${todayTarget} min today to stay on track` : ' · on track'}
            </Text>
          </View>
        </>
      ) : null}

      {byBook.length > 0 ? (
        <>
          <Text style={styles.sectionLabel}>By book</Text>
          <View style={styles.byBookCard}>
            {byBook.map((entry) => (
              <View key={entry.bookId} style={styles.byBookRow}>
                <View style={styles.byBookHeader}>
                  <Text style={styles.byBookTitle} numberOfLines={1}>
                    {bookTitle(entry.bookId)}
                  </Text>
                  <Text style={styles.byBookMeta}>
                    {Math.round(entry.seconds / 60)} min · {entry.count} session
                    {entry.count === 1 ? '' : 's'}
                  </Text>
                </View>
                <View style={styles.byBookTrack}>
                  <View
                    style={[
                      styles.byBookBar,
                      { width: `${Math.max(4, Math.round((entry.seconds / bookMax) * 100))}%` },
                    ]}
                  />
                </View>
              </View>
            ))}
          </View>
        </>
      ) : null}

      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionLabel}>Recent sessions</Text>
        {sessions.length > 0 && Platform.OS !== 'web' ? (
          <View style={styles.historyActions}>
            <Pressable
              style={styles.historyButton}
              onPress={exportHistory}
              accessibilityRole="button"
              accessibilityLabel="Export reading history"
            >
              <Text style={styles.historyButtonText}>Export</Text>
            </Pressable>
            <Pressable
              style={styles.historyButton}
              onPress={clearHistory}
              accessibilityRole="button"
              accessibilityLabel="Clear reading history"
            >
              <Text style={[styles.historyButtonText, styles.historyButtonDanger]}>
                Clear history
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
      {sessions.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No sessions yet.</Text>
          <Text style={styles.emptyBody}>
            Start a focus session from the shelf and your reading time will show up here.
          </Text>
        </View>
      ) : (
        sessions.slice(0, 30).map((session) => (
          <View key={session.id} style={styles.sessionRow}>
            <View style={styles.sessionInfo}>
              <Text style={styles.sessionBook} numberOfLines={1}>
                {bookTitle(session.bookId)}
              </Text>
              <Text style={styles.sessionMeta}>
                {new Date(session.endedAt).toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                })}
                {'  ·  '}
                {Math.round(session.secondsRead / 60)} min
                {session.interruptions > 0
                  ? `  ·  ${session.interruptions} break${session.interruptions === 1 ? '' : 's'}`
                  : ''}
              </Text>
            </View>
            <View style={[styles.badge, session.completed ? styles.badgeDone : styles.badgePartial]}>
              <Text
                style={[
                  styles.badgeText,
                  session.completed ? styles.badgeTextDone : styles.badgeTextPartial,
                ]}
              >
                {session.completed ? 'Done' : 'Ended early'}
              </Text>
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    content: { paddingHorizontal: 20 },
    kicker: {
      color: colors.accent,
      fontSize: 12,
      letterSpacing: 2,
      fontWeight: '700',
      marginBottom: 4,
    },
    heading: {
      color: colors.text,
      fontSize: 30,
      fontWeight: '700',
      letterSpacing: -0.5,
      marginBottom: 20,
    },
    statGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
      marginBottom: 28,
    },
    statCard: {
      flexBasis: '47%',
      flexGrow: 1,
      backgroundColor: colors.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
    },
    statValue: { color: colors.text, fontSize: 28, fontWeight: '700' },
    statLabel: { color: colors.muted, fontSize: 12, marginTop: 2, letterSpacing: 0.5 },
    statHint: { color: colors.accent, fontSize: 11, marginTop: 6 },
    sectionLabel: {
      color: colors.muted,
      fontSize: 12,
      letterSpacing: 2,
      fontWeight: '700',
      marginBottom: 12,
    },
    sectionHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 12,
    },
    historyActions: { flexDirection: 'row', gap: 8, marginBottom: 12, marginTop: -4 },
    historyButton: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 7,
    },
    historyButtonText: { color: colors.muted, fontSize: 12, fontWeight: '600' },
    historyButtonDanger: { color: colors.danger },
    weekCard: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      justifyContent: 'space-between',
      backgroundColor: colors.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 14,
      paddingVertical: 16,
      marginBottom: 28,
    },
    weekColumn: { flex: 1, alignItems: 'center', gap: 6 },
    weekValue: { color: colors.muted, fontSize: 10, fontVariant: ['tabular-nums'] },
    weekTrack: {
      width: '70%',
      height: 56,
      justifyContent: 'flex-end',
      backgroundColor: colors.cardAlt,
      borderRadius: 6,
      overflow: 'hidden',
    },
    weekBar: { backgroundColor: colors.accent, borderRadius: 6 },
    weekLabel: { color: colors.muted, fontSize: 10 },
    byBookCard: {
      backgroundColor: colors.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      marginBottom: 28,
      gap: 14,
    },
    byBookRow: { gap: 6 },
    byBookHeader: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
    byBookTitle: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '600' },
    byBookMeta: { color: colors.muted, fontSize: 11 },
    byBookTrack: {
      height: 6,
      borderRadius: 3,
      backgroundColor: colors.cardAlt,
      overflow: 'hidden',
    },
    byBookBar: { height: 6, borderRadius: 3, backgroundColor: colors.accent },
    finishCard: {
      backgroundColor: colors.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      marginBottom: 28,
    },
    finishTitle: { color: colors.text, fontSize: 14, fontWeight: '700', marginBottom: 4 },
    finishBody: { color: colors.muted, fontSize: 12, lineHeight: 17 },
    emptyCard: {
      backgroundColor: colors.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 20,
    },
    emptyTitle: { color: colors.text, fontSize: 16, fontWeight: '700', marginBottom: 6 },
    emptyBody: { color: colors.muted, fontSize: 13, lineHeight: 19 },
    sessionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.card,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 14,
      marginBottom: 8,
      gap: 12,
    },
    sessionInfo: { flex: 1 },
    sessionBook: { color: colors.text, fontSize: 14, fontWeight: '600', marginBottom: 2 },
    sessionMeta: { color: colors.muted, fontSize: 12 },
    badge: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
    badgeDone: { backgroundColor: 'rgba(127, 176, 105, 0.15)' },
    badgePartial: { backgroundColor: 'rgba(224, 108, 91, 0.12)' },
    badgeText: { fontSize: 11, fontWeight: '700' },
    badgeTextDone: { color: colors.success },
    badgeTextPartial: { color: colors.danger },
  });
