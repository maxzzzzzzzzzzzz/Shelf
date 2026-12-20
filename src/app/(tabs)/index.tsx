import { useFocusEffect, useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DownloadRing } from '@/components/DownloadRing';
import { OnboardingTour } from '@/components/OnboardingTour';
import { CURATED_BOOKS } from '@/content/catalog';
import { mapLimit } from '@/lib/async';
import {
  deleteBook,
  downloadBook,
  getAllBooks,
  getCoverUri,
  isBookAvailable,
  renameBook,
} from '@/lib/library';
import { storage } from '@/lib/storage';
import { loadLockMode, type LockMode } from '@/lib/lock';
import { shouldShowTour } from '@/lib/onboarding';
import { minutesUntil } from '@/lib/session';
import {
  averageWpm,
  currentBookProgress,
  dailyAverageMinutes,
  daysToFinish,
  minutesToFinish,
  todayTargetMinutes,
} from '@/lib/speed';
import { todayMinutes } from '@/lib/stats';
import { collectTags, filterBooksByTag, normalizeTag, toggleTag } from '@/lib/tags';
import { useTheme } from '@/lib/theme';
import type { ActiveSession, Book, Progress, SessionRecord } from '@/lib/types';
import type { Palette } from '@/lib/theme';

const DURATIONS = [15, 25, 45, 60] as const;
const COVER_COLORS = ['#5b4636', '#3f5b52', '#5b3f4b', '#4b4f5b', '#6b5a2e', '#3f4b5b'];
const CURATED_IDS = new Set(CURATED_BOOKS.map((book) => book.id));

function coverColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return COVER_COLORS[hash % COVER_COLORS.length];
}

function initials(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? '?';
  const second = words.length > 1 ? words[words.length - 1][0] : '';
  return (first + second).toUpperCase();
}

export default function ShelfScreen() {
  const { colors, mode, toggle } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [books, setBooks] = useState<Book[]>([]);
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [available, setAvailable] = useState<Record<string, boolean>>({});
  const [downloads, setDownloads] = useState<Record<string, number | null>>({});
  const [lockMode, setLockMode] = useState<LockMode | null>(null);
  const [resumeSession, setResumeSession] = useState<ActiveSession | null>(null);
  const [resumeMinutes, setResumeMinutes] = useState<number | null>(null);
  const [tourVisible, setTourVisible] = useState(false);
  const [duration, setDuration] = useState(25);
  const [query, setQuery] = useState('');
  const [goalMinutes, setGoalMinutes] = useState(0);
  const [todayMin, setTodayMin] = useState(0);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [wordCounts, setWordCounts] = useState<Record<string, number>>({});
  const [customVisible, setCustomVisible] = useState(false);
  const [customText, setCustomText] = useState('35');
  const [renameTarget, setRenameTarget] = useState<Book | null>(null);
  const [renameText, setRenameText] = useState('');
  const [tagsByBook, setTagsByBook] = useState<Record<string, string[]>>({});
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [menuBook, setMenuBook] = useState<Book | null>(null);
  const [tagTarget, setTagTarget] = useState<Book | null>(null);
  const [tagDraft, setTagDraft] = useState<string[]>([]);
  const [tagText, setTagText] = useState('');
  const autoResumed = useRef(false);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const appVersion = Constants.expoConfig?.version ?? '1.0.0';

  // The tour is keyed by version: new installs see it, and so does everyone
  // after an update (the stored flag remembers the last version that saw it).
  useEffect(() => {
    let active = true;
    storage.loadOnboardingVersion().then((seen) => {
      if (active && shouldShowTour(seen, appVersion)) setTourVisible(true);
    });
    return () => {
      active = false;
    };
  }, [appVersion]);

  const finishTour = () => {
    storage.saveOnboardingVersion(appVersion);
    setTourVisible(false);
  };

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        const [allBooks, allProgress] = await Promise.all([
          getAllBooks(),
          storage.loadProgress(),
        ]);
        if (!active) return;
        setBooks(allBooks);
        setProgress(allProgress);

        // Cover extraction can unzip a book and hit the network, so keep a
        // bounded number of books in flight instead of awaiting one by one.
        const entries = await mapLimit(allBooks, 3, async (book) => {
          const [isAvailable, cover] = await Promise.all([
            isBookAvailable(book),
            getCoverUri(book),
          ]);
          return { id: book.id, isAvailable, cover };
        });
        if (!active) return;
        const availability: Record<string, boolean> = {};
        const nextCovers: Record<string, string> = {};
        for (const entry of entries) {
          availability[entry.id] = entry.isAvailable;
          if (entry.cover) nextCovers[entry.id] = entry.cover;
        }
        setAvailable(availability);
        setCovers(nextCovers);

        const [mode, activeSession, allSessions, goal, savedTags, counts] = await Promise.all([
          loadLockMode(),
          storage.loadActiveSession(),
          storage.loadSessions(),
          storage.loadGoalMinutes(),
          storage.loadTags(),
          storage.loadWordCounts(),
        ]);
        if (!active) return;
        setLockMode(mode);
        setGoalMinutes(goal);
        setSessions(allSessions);
        setTodayMin(todayMinutes(allSessions));
        setTagsByBook(savedTags);
        setWordCounts(counts);

        if (activeSession && activeSession.endsAt > Date.now()) {
          setResumeSession(activeSession);
          setResumeMinutes(minutesUntil(activeSession.endsAt));
          // Process death during a session relaunches on the shelf: jump
          // straight back into the reader instead of asking the user to tap.
          if (!autoResumed.current) {
            autoResumed.current = true;
            router.push({
              pathname: '/reader/[id]',
              params: {
                id: activeSession.bookId,
                minutes: String(activeSession.plannedMinutes),
              },
            });
          }
        } else {
          setResumeSession(null);
          setResumeMinutes(null);
          if (activeSession) storage.saveActiveSession(null);
        }
      })();
      return () => {
        active = false;
      };
    }, [router])
  );

  // While the shelf stays open the card keeps counting down, and disappears
  // once the session is over instead of offering a dead resume link.
  useEffect(() => {
    if (!resumeSession) return;
    const interval = setInterval(() => {
      if (Date.now() >= resumeSession.endsAt) {
        setResumeSession(null);
        setResumeMinutes(null);
        storage.saveActiveSession(null);
        return;
      }
      setResumeMinutes(minutesUntil(resumeSession.endsAt));
    }, 30000);
    return () => clearInterval(interval);
  }, [resumeSession]);

  const openBook = (book: Book, minutes?: number) => {
    if (minutes) {
      router.push({ pathname: '/reader/[id]', params: { id: book.id, minutes: String(minutes) } });
    } else {
      router.push({ pathname: '/reader/[id]', params: { id: book.id } });
    }
  };

  // The reader re-derives the time left from the stored session, so the route
  // only needs to say which book and how long it was planned for.
  const resumeActiveSession = () => {
    if (!resumeSession) return;
    router.push({
      pathname: '/reader/[id]',
      params: {
        id: resumeSession.bookId,
        minutes: String(resumeSession.plannedMinutes),
      },
    });
  };

  const startDownload = async (book: Book) => {
    setDownloads((current) => ({ ...current, [book.id]: null }));
    try {
      await downloadBook(book, (ratio) =>
        setDownloads((current) => ({ ...current, [book.id]: ratio }))
      );
      setAvailable((current) => ({ ...current, [book.id]: true }));
      const cover = await getCoverUri(book);
      if (cover) setCovers((current) => ({ ...current, [book.id]: cover }));
    } catch (e) {
      Alert.alert(
        'Download failed',
        e instanceof Error ? e.message : 'Check your connection and try again.'
      );
    } finally {
      setDownloads((current) => {
        const next = { ...current };
        delete next[book.id];
        return next;
      });
    }
  };

  const saveCustomDuration = () => {
    const value = Math.floor(Number(customText));
    if (!Number.isFinite(value) || value <= 0) return;
    setDuration(Math.min(180, Math.max(1, value)));
    setCustomVisible(false);
  };

  const openBookMenu = (book: Book) => setMenuBook(book);

  const openRename = () => {
    if (!menuBook) return;
    setRenameTarget(menuBook);
    setRenameText(menuBook.title);
    setMenuBook(null);
  };

  const openTags = () => {
    if (!menuBook) return;
    setTagTarget(menuBook);
    setTagDraft(tagsByBook[menuBook.id] ?? []);
    setTagText('');
    setMenuBook(null);
  };

  const openDelete = () => {
    if (!menuBook) return;
    const book = menuBook;
    setMenuBook(null);
    confirmDelete(book);
  };

  const addTag = () => {
    const tag = normalizeTag(tagText);
    if (!tag) return;
    setTagDraft((current) => (current.includes(tag) ? current : [...current, tag]));
    setTagText('');
  };

  const saveTags = async () => {
    if (!tagTarget) return;
    const next = { ...tagsByBook };
    if (tagDraft.length > 0) next[tagTarget.id] = tagDraft;
    else delete next[tagTarget.id];
    setTagsByBook(next);
    setTagTarget(null);
    await storage.saveTags(next);
  };

  const confirmDelete = (book: Book) => {
    Alert.alert(
      'Delete this book?',
      `"${book.title}", its reading progress and saved highlights will be removed. This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await deleteBook(book);
            if (tagsByBook[book.id]) {
              const nextTags = { ...tagsByBook };
              delete nextTags[book.id];
              setTagsByBook(nextTags);
              await storage.saveTags(nextTags);
            }
            setBooks((current) => current.filter((entry) => entry.id !== book.id));
            setResumeSession((current) => (current?.bookId === book.id ? null : current));
          },
        },
      ]
    );
  };

  const saveRename = async () => {
    if (!renameTarget) return;
    const title = renameText.trim();
    if (!title) return;
    await renameBook(renameTarget.id, title);
    setBooks((current) =>
      current.map((entry) => (entry.id === renameTarget.id ? { ...entry, title } : entry))
    );
    setRenameTarget(null);
  };

  const renderBook = (book: Book) => {
    const percent = Math.round((progress[book.id]?.percent ?? 0) * 100);
    const isAvailable = available[book.id] !== false;
    const downloadState = downloads[book.id];
    const isDownloading = downloadState !== undefined;

    return (
      <View key={book.id} style={styles.bookCard}>
        <View style={[styles.cover, { backgroundColor: coverColor(book.id) }]}>
          {covers[book.id] ? (
            <Image source={{ uri: covers[book.id] }} style={styles.coverImage} />
          ) : (
            <Text style={styles.coverInitials}>{initials(book.title)}</Text>
          )}
        </View>
        <View style={styles.bookInfo}>
          <Text style={styles.bookTitle} numberOfLines={2}>
            {book.title}
          </Text>
          <Text style={styles.bookAuthor} numberOfLines={1}>
            {book.author}
          </Text>
          {tagsByBook[book.id]?.length ? (
            <View style={styles.bookTagRow}>
              {tagsByBook[book.id].slice(0, 3).map((tag) => (
                <Text key={tag} style={styles.bookTag}>
                  {tag}
                </Text>
              ))}
            </View>
          ) : null}
          {isAvailable ? (
            <>
              <View style={styles.progressRow}>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${percent}%` }]} />
                </View>
                <Text style={styles.progressLabel}>{percent}%</Text>
              </View>
              <View style={styles.bookActions}>
                <Pressable
                  style={styles.readButton}
                  onPress={() => openBook(book)}
                  accessibilityRole="button"
                  accessibilityLabel={`${percent > 0 ? 'Resume' : 'Read'} ${book.title}`}
                >
                  <Text style={styles.readButtonText}>{percent > 0 ? 'Resume' : 'Read'}</Text>
                </Pressable>
                <Pressable
                  style={styles.focusButton}
                  onPress={() => openBook(book, duration)}
                  accessibilityRole="button"
                  accessibilityLabel={`Start a ${duration} minute focus session with ${book.title}`}
                >
                  <Text style={styles.focusButtonText}>Focus {duration}m</Text>
                </Pressable>
                <Pressable
                  style={styles.menuButton}
                  onPress={() => openBookMenu(book)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`More options for ${book.title}`}
                >
                  <Text style={styles.menuButtonText}>⋯</Text>
                </Pressable>
              </View>
            </>
          ) : (
            <View style={styles.downloadRow}>
              {isDownloading ? (
                <>
                  <DownloadRing
                    progress={downloadState}
                    strokeColor={colors.accent}
                    trackColor={colors.cardAlt}
                    textColor={colors.muted}
                  />
                  <Text style={styles.downloadLabel}>
                    {downloadState === null
                      ? 'Downloading…'
                      : `Downloading ${Math.round(downloadState * 100)}%`}
                  </Text>
                </>
              ) : (
                <Pressable
                  style={styles.downloadButton}
                  onPress={() => startDownload(book)}
                  accessibilityRole="button"
                  accessibilityLabel={`Download ${book.title}`}
                >
                  <Text style={styles.downloadButtonText}>⬇  Download</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
      </View>
    );
  };

  const tagList = collectTags(tagsByBook);
  // A tag can disappear while selected (its last book was untagged) - fall back to All.
  const effectiveTag =
    activeTag && tagList.some((entry) => entry.tag === activeTag) ? activeTag : null;
  const normalizedQuery = query.trim().toLowerCase();
  const visibleBooks = filterBooksByTag(
    normalizedQuery
      ? books.filter((book) =>
          `${book.title} ${book.author}`.toLowerCase().includes(normalizedQuery)
        )
      : books,
    tagsByBook,
    effectiveTag
  );
  const starter = visibleBooks.filter((book) => CURATED_IDS.has(book.id));
  const yours = visibleBooks.filter((book) => !CURATED_IDS.has(book.id));
  const sections = [
    ...(starter.length > 0 ? [{ title: 'Starter shelf', data: starter }] : []),
    ...(yours.length > 0 ? [{ title: 'Your books', data: yours }] : []),
  ];

  // What the numbers say about the book in hand right now.
  const wpm = averageWpm(sessions);
  const current = currentBookProgress(progress);
  const currentBook = current ? books.find((book) => book.id === current.bookId) : undefined;
  const minutesNeeded =
    current && wpm
      ? minutesToFinish(1 - current.percent, wordCounts[current.bookId] ?? 0, wpm)
      : null;
  const dailyPace = Math.max(dailyAverageMinutes(sessions), goalMinutes);
  const finishDays = minutesNeeded !== null ? daysToFinish(minutesNeeded, dailyPace) : null;
  const todayTarget =
    minutesNeeded !== null && finishDays !== null
      ? todayTargetMinutes(minutesNeeded, finishDays, todayMin, goalMinutes)
      : Math.max(0, goalMinutes - todayMin);

  return (
    <View style={styles.container}>
    <SectionList
      style={styles.container}
      sections={sections}
      keyExtractor={(book) => book.id}
      renderItem={({ item }) => renderBook(item)}
      renderSectionHeader={({ section }) => (
        <Text style={styles.sectionLabel}>{section.title}</Text>
      )}
      stickySectionHeadersEnabled={false}
      ListEmptyComponent={
        normalizedQuery ? (
          <Text style={styles.searchEmpty}>No books match “{query.trim()}”.</Text>
        ) : effectiveTag ? (
          <Text style={styles.searchEmpty}>No books in “{effectiveTag}” yet.</Text>
        ) : undefined
      }
      ListHeaderComponent={
        <>
          <View style={styles.headerRow}>
            <View style={styles.headerText}>
              <Text style={styles.kicker}>SHELF</Text>
              <Text style={styles.heading}>Read instead.</Text>
            </View>
            <View style={styles.headerButtons}>
              <Pressable
                style={styles.iconButton}
                onPress={() => router.push('/settings')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Open settings"
              >
                <Text style={styles.iconButtonText}>⚙</Text>
              </Pressable>
              <Pressable
                style={styles.iconButton}
                onPress={toggle}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={
                  mode === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
                }
              >
                <Text style={styles.iconButtonText}>{mode === 'dark' ? '☀' : '☾'}</Text>
              </Pressable>
              <Pressable
                style={styles.importButton}
                onPress={() => router.push('/discover')}
                accessibilityRole="button"
              >
                <Text style={styles.importButtonText}>Find books</Text>
              </Pressable>
            </View>
          </View>

          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search your shelf"
            placeholderTextColor={colors.muted}
            autoCorrect={false}
            accessibilityLabel="Search your shelf"
          />

          {tagList.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.tagRow}
              contentContainerStyle={styles.tagRowContent}
            >
              <Pressable
                onPress={() => setActiveTag(null)}
                accessibilityRole="button"
                accessibilityState={{ selected: !effectiveTag }}
                accessibilityLabel="Show every book"
                style={[styles.tagChip, !effectiveTag && styles.tagChipActive]}
              >
                <Text style={[styles.tagChipText, !effectiveTag && styles.tagChipTextActive]}>
                  All
                </Text>
              </Pressable>
              {tagList.map(({ tag, count }) => (
                <Pressable
                  key={tag}
                  onPress={() => setActiveTag(effectiveTag === tag ? null : tag)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: effectiveTag === tag }}
                  accessibilityLabel={`Filter by ${tag}, ${count} book${count === 1 ? '' : 's'}`}
                  style={[styles.tagChip, effectiveTag === tag && styles.tagChipActive]}
                >
                  <Text
                    style={[styles.tagChipText, effectiveTag === tag && styles.tagChipTextActive]}
                  >
                    {tag} · {count}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}

          {goalMinutes > 0 || finishDays !== null ? (
            <Pressable
              style={styles.goalCard}
              onPress={() => router.push('/settings')}
              accessibilityRole="button"
              accessibilityLabel={
                finishDays !== null && currentBook
                  ? goalMinutes > 0
                    ? `Daily goal: ${todayMin} of ${goalMinutes} minutes today. About ${finishDays} days to finish ${currentBook.title}. Read ${todayTarget} minutes today to stay on track.`
                    : `About ${finishDays} days to finish ${currentBook.title}. Read ${todayTarget} minutes today to stay on track.`
                  : `Daily goal: ${todayMin} of ${goalMinutes} minutes read today`
              }
            >
              {goalMinutes > 0 ? (
                <>
                  <View style={styles.goalHeader}>
                    <Text style={styles.goalTitle}>Today</Text>
                    <Text style={styles.goalValue}>
                      {todayMin} / {goalMinutes} min{todayMin >= goalMinutes ? '  ✓' : ''}
                    </Text>
                  </View>
                  <View style={styles.goalTrack}>
                    <View
                      style={[
                        styles.goalFill,
                        {
                          width: `${Math.min(
                            100,
                            Math.round((todayMin / goalMinutes) * 100)
                          )}%`,
                        },
                      ]}
                    />
                  </View>
                </>
              ) : null}
              {finishDays !== null && currentBook ? (
                <Text style={styles.goalHint}>
                  ~{finishDays} day{finishDays === 1 ? '' : 's'} to finish {currentBook.title}
                  {todayTarget > 0
                    ? ` · read ${todayTarget} min today to stay on track`
                    : ' · on track'}
                </Text>
              ) : goalMinutes > 0 && todayMin < goalMinutes ? (
                <Text style={styles.goalHint}>
                  Read {goalMinutes - todayMin} min today to hit your goal.
                </Text>
              ) : goalMinutes > 0 ? (
                <Text style={styles.goalHint}>Goal met for today. ✓</Text>
              ) : null}
            </Pressable>
          ) : null}

          {resumeSession ? (
            <Pressable
              style={styles.resumeCard}
              onPress={resumeActiveSession}
              accessibilityRole="button"
              accessibilityLabel={`Resume session, ${
                resumeMinutes ? `${resumeMinutes} minutes left` : 'in progress'
              }`}
            >
              <View style={styles.resumeTextWrap}>
                <Text style={styles.resumeTitle}>Session in progress</Text>
                <Text style={styles.resumeBody}>
                  {resumeMinutes ? `${resumeMinutes} min left · ` : ''}tap to jump back in
                </Text>
              </View>
              <Text style={styles.resumeArrow}>›</Text>
            </Pressable>
          ) : null}

          <View style={styles.sessionCard}>
            <View style={styles.sessionHeaderRow}>
              <Text style={styles.sessionTitle}>Focus session</Text>
              <Pressable
                style={styles.lockChip}
                onPress={() => router.push('/lock-settings')}
                accessibilityRole="button"
                accessibilityLabel="Open lock settings"
              >
                <Text style={styles.lockChipText}>
                  {lockMode === null
                    ? 'Lock ›'
                    : lockMode.strict
                      ? 'Strict lock ›'
                      : `${lockMode.blocked.length} apps ›`}
                </Text>
              </Pressable>
            </View>
            <Text style={styles.sessionBody}>
              Pick a length, then tap Focus on a book. Leaving the app pauses the session and counts
              as a break.
            </Text>
            <View style={styles.durationRow}>
              {DURATIONS.map((minutes) => (
                <Pressable
                  key={minutes}
                  onPress={() => setDuration(minutes)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: duration === minutes }}
                  accessibilityLabel={`Focus for ${minutes} minutes`}
                  style={[styles.durationChip, duration === minutes && styles.durationChipActive]}
                >
                  <Text
                    style={[styles.durationText, duration === minutes && styles.durationTextActive]}
                  >
                    {minutes}m
                  </Text>
                </Pressable>
              ))}
              <Pressable
                onPress={() => {
                  setCustomText(String(duration));
                  setCustomVisible(true);
                }}
                accessibilityRole="button"
                accessibilityState={{
                  selected: !(DURATIONS as readonly number[]).includes(duration),
                }}
                accessibilityLabel="Custom focus length"
                style={[
                  styles.durationChip,
                  !(DURATIONS as readonly number[]).includes(duration) &&
                    styles.durationChipActive,
                ]}
              >
                <Text
                  style={[
                    styles.durationText,
                    !(DURATIONS as readonly number[]).includes(duration) &&
                      styles.durationTextActive,
                  ]}
                >
                  {!(DURATIONS as readonly number[]).includes(duration) ? `${duration}m` : 'Custom'}
                </Text>
              </Pressable>
            </View>
          </View>
        </>
      }
      ListFooterComponent={<View style={{ height: insets.bottom + 48 }} />}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 16 }]}
    />

    {tourVisible ? <OnboardingTour onDone={finishTour} /> : null}

    <Modal
      visible={customVisible}
      transparent
      animationType="fade"
      onRequestClose={() => setCustomVisible(false)}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>Session length</Text>
          <Text style={styles.modalBody}>How many minutes do you want to focus for?</Text>
          <TextInput
            style={styles.modalInput}
            value={customText}
            onChangeText={setCustomText}
            keyboardType="number-pad"
            maxLength={3}
            autoFocus
            onSubmitEditing={saveCustomDuration}
            placeholder="25"
            placeholderTextColor={colors.muted}
            accessibilityLabel="Session length in minutes"
          />
          <Pressable
            style={styles.modalPrimary}
            onPress={saveCustomDuration}
            accessibilityRole="button"
            accessibilityLabel="Use this session length"
          >
            <Text style={styles.modalPrimaryText}>Use it</Text>
          </Pressable>
          <Pressable
            style={styles.modalGhost}
            onPress={() => setCustomVisible(false)}
            accessibilityRole="button"
          >
            <Text style={styles.modalGhostText}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>

    <Modal
      visible={renameTarget !== null}
      transparent
      animationType="fade"
      onRequestClose={() => setRenameTarget(null)}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>Rename book</Text>
          <Text style={styles.modalBody}>This is the title shown on your shelf.</Text>
          <TextInput
            style={styles.modalInput}
            value={renameText}
            onChangeText={setRenameText}
            autoFocus
            onSubmitEditing={saveRename}
            placeholder="Book title"
            placeholderTextColor={colors.muted}
            accessibilityLabel="Book title"
          />
          <Pressable
            style={styles.modalPrimary}
            onPress={saveRename}
            accessibilityRole="button"
            accessibilityLabel="Save book title"
          >
            <Text style={styles.modalPrimaryText}>Save</Text>
          </Pressable>
          <Pressable
            style={styles.modalGhost}
            onPress={() => setRenameTarget(null)}
            accessibilityRole="button"
          >
            <Text style={styles.modalGhostText}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>

    <Modal
      visible={menuBook !== null}
      transparent
      animationType="fade"
      onRequestClose={() => setMenuBook(null)}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle} numberOfLines={2}>
            {menuBook?.title ?? ''}
          </Text>
          <Text style={styles.modalBody}>What do you want to do?</Text>
          <Pressable
            style={styles.modalPrimary}
            onPress={openTags}
            accessibilityRole="button"
            accessibilityLabel="Edit collections"
          >
            <Text style={styles.modalPrimaryText}>Collections</Text>
          </Pressable>
          {menuBook && !CURATED_IDS.has(menuBook.id) ? (
            <>
              <Pressable
                style={styles.menuAction}
                onPress={openRename}
                accessibilityRole="button"
                accessibilityLabel="Rename book"
              >
                <Text style={styles.menuActionText}>Rename</Text>
              </Pressable>
              <Pressable
                style={styles.menuAction}
                onPress={openDelete}
                accessibilityRole="button"
                accessibilityLabel="Delete book"
              >
                <Text style={[styles.menuActionText, styles.dangerText]}>Delete</Text>
              </Pressable>
            </>
          ) : null}
          <Pressable
            style={styles.modalGhost}
            onPress={() => setMenuBook(null)}
            accessibilityRole="button"
          >
            <Text style={styles.modalGhostText}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>

    <Modal
      visible={tagTarget !== null}
      transparent
      animationType="fade"
      onRequestClose={() => setTagTarget(null)}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>Collections</Text>
          <Text style={styles.modalBody} numberOfLines={2}>
            {tagTarget?.title ?? ''}
          </Text>
          {tagList.length > 0 ? (
            <View style={styles.tagPickerRow}>
              {tagList.map(({ tag }) => {
                const selected = tagDraft.includes(tag);
                return (
                  <Pressable
                    key={tag}
                    onPress={() => setTagDraft((current) => toggleTag(current, tag))}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`${selected ? 'Remove from' : 'Add to'} ${tag}`}
                    style={[styles.tagChip, selected && styles.tagChipActive]}
                  >
                    <Text style={[styles.tagChipText, selected && styles.tagChipTextActive]}>
                      {tag}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <Text style={styles.rowHint}>
              No collections yet - type a name below to make one.
            </Text>
          )}
          <View style={styles.tagInputRow}>
            <TextInput
              style={styles.tagInput}
              value={tagText}
              onChangeText={setTagText}
              onSubmitEditing={addTag}
              placeholder="New collection"
              placeholderTextColor={colors.muted}
              accessibilityLabel="New collection name"
            />
            <Pressable
              style={styles.tagAddButton}
              onPress={addTag}
              accessibilityRole="button"
              accessibilityLabel="Add collection"
            >
              <Text style={styles.tagAddText}>Add</Text>
            </Pressable>
          </View>
          <Pressable
            style={styles.modalPrimary}
            onPress={saveTags}
            accessibilityRole="button"
            accessibilityLabel="Save collections"
          >
            <Text style={styles.modalPrimaryText}>Done</Text>
          </Pressable>
          <Pressable
            style={styles.modalGhost}
            onPress={() => setTagTarget(null)}
            accessibilityRole="button"
          >
            <Text style={styles.modalGhostText}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    content: { paddingHorizontal: 20 },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      justifyContent: 'space-between',
      marginBottom: 20,
    },
    headerText: { flex: 1, paddingRight: 12 },
    headerButtons: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    kicker: {
      color: colors.accent,
      fontSize: 12,
      letterSpacing: 2,
      fontWeight: '700',
      marginBottom: 4,
    },
    heading: { color: colors.text, fontSize: 30, fontWeight: '700', letterSpacing: -0.5 },
    iconButton: {
      width: 40,
      height: 40,
      borderRadius: 12,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    iconButtonText: { fontSize: 16, color: colors.text },
    importButton: {
      backgroundColor: colors.accent,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 12,
    },
    importButtonText: { color: colors.bg, fontWeight: '700', fontSize: 13 },
    searchInput: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 11,
      color: colors.text,
      fontSize: 14,
      marginBottom: 20,
    },
    searchEmpty: {
      color: colors.muted,
      fontSize: 14,
      textAlign: 'center',
      paddingVertical: 32,
    },
    tagRow: { marginHorizontal: -20, marginBottom: 16 },
    tagRowContent: { paddingHorizontal: 20, gap: 8 },
    tagChip: {
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    tagChipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
    tagChipText: { color: colors.muted, fontSize: 12, fontWeight: '600' },
    tagChipTextActive: { color: colors.bg },
    bookTagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
    bookTag: {
      color: colors.accent,
      backgroundColor: colors.accentSoft,
      borderRadius: 6,
      paddingHorizontal: 7,
      paddingVertical: 2,
      fontSize: 10,
      fontWeight: '600',
      overflow: 'hidden',
    },
    tagPickerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
    tagInputRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
    tagInput: {
      flex: 1,
      backgroundColor: colors.cardAlt,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: colors.text,
      fontSize: 14,
    },
    tagAddButton: {
      backgroundColor: colors.accentSoft,
      borderRadius: 10,
      paddingHorizontal: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    tagAddText: { color: colors.accent, fontWeight: '700', fontSize: 13 },
    menuAction: {
      paddingVertical: 12,
      borderRadius: 11,
      alignItems: 'center',
      backgroundColor: colors.cardAlt,
      marginBottom: 8,
    },
    menuActionText: { color: colors.text, fontSize: 14, fontWeight: '600' },
    dangerText: { color: colors.danger },
    rowHint: { color: colors.muted, fontSize: 12, lineHeight: 17, marginBottom: 12 },
    goalCard: {
      backgroundColor: colors.card,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 14,
      marginBottom: 20,
    },
    goalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 8,
    },
    goalTitle: { color: colors.text, fontSize: 13, fontWeight: '700' },
    goalValue: { color: colors.muted, fontSize: 12, fontVariant: ['tabular-nums'] },
    goalTrack: {
      height: 6,
      borderRadius: 3,
      backgroundColor: colors.cardAlt,
      overflow: 'hidden',
    },
    goalFill: { height: 6, borderRadius: 3, backgroundColor: colors.accent },
    goalHint: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 8 },
    menuButton: {
      width: 38,
      height: 38,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    menuButtonText: { color: colors.muted, fontSize: 16, lineHeight: 18 },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(20, 17, 13, 0.6)',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24,
    },
    modalCard: {
      width: '100%',
      maxWidth: 360,
      backgroundColor: colors.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 20,
    },
    modalTitle: { color: colors.text, fontSize: 20, fontWeight: '700', marginBottom: 6 },
    modalBody: { color: colors.muted, fontSize: 13, lineHeight: 19, marginBottom: 14 },
    modalInput: {
      backgroundColor: colors.cardAlt,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 11,
      color: colors.text,
      fontSize: 16,
      marginBottom: 14,
    },
    modalPrimary: {
      backgroundColor: colors.accent,
      borderRadius: 12,
      paddingVertical: 13,
      alignItems: 'center',
      marginBottom: 8,
    },
    modalPrimaryText: { color: colors.bg, fontWeight: '700', fontSize: 15 },
    modalGhost: { paddingVertical: 10, alignItems: 'center' },
    modalGhostText: { color: colors.muted, fontSize: 14 },
    sessionCard: {
      backgroundColor: colors.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 18,
      marginBottom: 28,
    },
    sessionHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 6,
    },
    sessionTitle: { color: colors.text, fontSize: 18, fontWeight: '700' },
    lockChip: {
      backgroundColor: colors.accentSoft,
      borderRadius: 9,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    lockChipText: { color: colors.accent, fontSize: 12, fontWeight: '700' },
    sessionBody: { color: colors.muted, fontSize: 13, lineHeight: 19, marginBottom: 14 },
    durationRow: { flexDirection: 'row', gap: 8 },
    durationChip: {
      flex: 1,
      paddingVertical: 10,
      borderRadius: 10,
      backgroundColor: colors.cardAlt,
      alignItems: 'center',
    },
    durationChipActive: { backgroundColor: colors.accent },
    durationText: { color: colors.muted, fontWeight: '600', fontSize: 14 },
    durationTextActive: { color: colors.bg },
    sectionLabel: {
      color: colors.muted,
      fontSize: 12,
      letterSpacing: 2,
      fontWeight: '700',
      marginBottom: 12,
      marginTop: 4,
    },
    bookCard: {
      flexDirection: 'row',
      backgroundColor: colors.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 14,
      marginBottom: 12,
    },
    cover: {
      width: 72,
      height: 104,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 14,
      overflow: 'hidden',
    },
    coverImage: { width: '100%', height: '100%' },
    coverInitials: { color: 'rgba(255,255,255,0.85)', fontSize: 20, fontWeight: '700' },
    bookInfo: { flex: 1, justifyContent: 'center' },
    bookTitle: { color: colors.text, fontSize: 16, fontWeight: '700', marginBottom: 2 },
    bookAuthor: { color: colors.muted, fontSize: 13, marginBottom: 8 },
    progressRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
    progressTrack: {
      flex: 1,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.cardAlt,
      overflow: 'hidden',
    },
    progressFill: { height: 4, borderRadius: 2, backgroundColor: colors.accent },
    progressLabel: { color: colors.muted, fontSize: 11, width: 34, textAlign: 'right' },
    bookActions: { flexDirection: 'row', gap: 8 },
    readButton: {
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: 8,
      backgroundColor: colors.cardAlt,
    },
    readButtonText: { color: colors.text, fontWeight: '600', fontSize: 13 },
    focusButton: {
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: 8,
      backgroundColor: colors.accentSoft,
    },
    focusButtonText: { color: colors.accent, fontWeight: '700', fontSize: 13 },
    downloadRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    downloadLabel: { color: colors.muted, fontSize: 13 },
    downloadButton: {
      paddingHorizontal: 16,
      paddingVertical: 9,
      borderRadius: 8,
      backgroundColor: colors.accentSoft,
    },
    downloadButtonText: { color: colors.accent, fontWeight: '700', fontSize: 13 },
    resumeCard: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.accentSoft,
      borderRadius: 14,
      paddingHorizontal: 16,
      paddingVertical: 14,
      marginBottom: 14,
    },
    resumeTextWrap: { flex: 1 },
    resumeTitle: { color: colors.accent, fontWeight: '700', fontSize: 14, marginBottom: 1 },
    resumeBody: { color: colors.text, fontSize: 12 },
    resumeArrow: { color: colors.accent, fontSize: 22 },
  });
