import { useFocusEffect, useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { Text, TextInput } from '@/components/Type';
import { BookCover, coverColor, SERIF } from '@/components/BookCover';
import { useBookFlight } from '@/components/BookFlight';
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
import { currentBookId, isFinished, timeLeft, type Rect } from '@/lib/shelfCore';
import { averageWpm } from '@/lib/speed';
import { todayMinutes } from '@/lib/stats';
import { collectTags, filterBooksByTag, normalizeTag, toggleTag } from '@/lib/tags';
import { useTheme } from '@/lib/theme';
import type { ActiveSession, Book, Progress, SessionRecord } from '@/lib/types';
import type { Palette } from '@/lib/theme';

const GAP = 18;
const DURATIONS = [15, 25, 45, 60] as const;
const CURATED_IDS = new Set(CURATED_BOOKS.map((book) => book.id));

type Node = ComponentRef<typeof View>;

/** Where a cover is on screen, or null when it is out of sight. */
function measure(node: Node | undefined): Promise<Rect | null> {
  if (!node) return Promise.resolve(null);
  return new Promise((resolve) =>
    node.measureInWindow((x, y, width, height) => resolve({ x, y, width, height }))
  );
}

const heroKey = (id: string) => `hero:${id}`;
const shelfKey = (id: string) => `shelf:${id}`;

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
  const [focusBook, setFocusBook] = useState<Book | null>(null);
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
  // Counts arrivals on this screen whose reading positions are loaded.
  const [visit, setVisit] = useState(0);
  const autoResumed = useRef(false);
  const coverNodes = useRef(new Map<string, Node>());
  const { airborne, open: fly, waiting, land } = useBookFlight();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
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
        setVisit((count) => count + 1);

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

  // A book on its way back from the reader is told where it stands now.
  useEffect(() => {
    const id = waiting();
    if (!id) return;
    const frame = requestAnimationFrame(async () => {
      for (const key of [heroKey(id), shelfKey(id)]) {
        const rect = await measure(coverNodes.current.get(key));
        if (rect?.width && rect.y + rect.height > 120 && rect.y < screenHeight - 160) {
          land({ key, rect });
          return;
        }
      }
      land(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [visit, waiting, land, screenHeight]);

  const openBook = async (book: Book, key: string, minutes?: number) => {
    const params = minutes ? { id: book.id, minutes: String(minutes) } : { id: book.id };
    const rect = await measure(coverNodes.current.get(key));
    fly(
      {
        id: book.id,
        title: book.title,
        author: book.author,
        color: coverColor(book.id),
        uri: covers[book.id],
      },
      key,
      rect,
      () => router.push({ pathname: '/reader/[id]', params })
    );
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

  const openFocus = (book: Book) => {
    setMenuBook(null);
    setCustomVisible(false);
    setFocusBook(book);
  };

  const startFocus = () => {
    if (!focusBook) return;
    let minutes = duration;
    if (customVisible) {
      const value = Math.floor(Number(customText));
      if (!Number.isFinite(value) || value <= 0) return;
      minutes = Math.min(180, Math.max(1, value));
      setDuration(minutes);
    }
    const key = heroKey(focusBook.id);
    setFocusBook(null);
    openBook(focusBook, coverNodes.current.has(key) ? key : shelfKey(focusBook.id), minutes);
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

  const place = useCallback((key: string, node: Node | null) => {
    if (node) coverNodes.current.set(key, node);
    else coverNodes.current.delete(key);
  }, []);

  const pageWidth = Math.min(screenWidth, 960) - 40;
  const columns = Math.max(3, Math.floor(pageWidth / 150));
  const cellWidth = (pageWidth - GAP * (columns - 1)) / columns;

  const renderRow = (row: Book[]) => (
    <View style={styles.shelfRow}>
      <View style={styles.cells}>
        {row.map((book) => {
          const here = available[book.id] !== false;
          const percent = Math.round((progress[book.id]?.percent ?? 0) * 100);
          const finished = isFinished(progress[book.id]);
          const download = downloads[book.id];
          const state = !here
            ? ', not downloaded'
            : finished
              ? ', finished'
              : percent > 0
                ? `, ${percent}% read`
                : '';
          return (
            <Pressable
              key={book.id}
              ref={(node) => place(shelfKey(book.id), node)}
              onPress={() => {
                if (here) openBook(book, shelfKey(book.id));
                else if (download === undefined) startDownload(book);
              }}
              onLongPress={() => openBookMenu(book)}
              accessibilityRole="button"
              accessibilityLabel={`${here ? 'Read' : 'Download'} ${book.title} by ${book.author}${state}`}
              accessibilityActions={[{ name: 'longpress', label: 'More options' }]}
              onAccessibilityAction={() => openBookMenu(book)}
              style={({ pressed }) => [
                styles.lift,
                pressed && styles.pressed,
                airborne === shelfKey(book.id) && styles.away,
              ]}
            >
              <BookCover
                title={book.title}
                author={book.author}
                color={coverColor(book.id)}
                uri={covers[book.id]}
                width={cellWidth}
                height={cellWidth * 1.5}
                dimmed={!here}
              >
                {here && percent > 0 && !finished ? (
                  <View style={styles.coverTrack}>
                    <View style={[styles.coverFill, { width: `${percent}%` }]} />
                  </View>
                ) : null}
                {!here ? (
                  <View style={styles.coverBadge}>
                    {download === undefined ? (
                      <Icon name="download" color="#fff" size={18} />
                    ) : (
                      <DownloadRing
                        progress={download}
                        strokeColor="#e0a458"
                        trackColor="rgba(255,255,255,0.2)"
                        textColor="#fff"
                      />
                    )}
                  </View>
                ) : null}
              </BookCover>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.ledge} />
      <View
        style={styles.cells}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {row.map((book) => (
          <View key={book.id} style={{ width: cellWidth }}>
            <Text style={styles.bookTitle} numberOfLines={1}>
              {book.title}
            </Text>
            <Text style={styles.bookAuthor} numberOfLines={1}>
              {book.author}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );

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
  const rows: Book[][] = [];
  for (let i = 0; i < visibleBooks.length; i += columns) {
    rows.push(visibleBooks.slice(i, i + columns));
  }

  // The one book in hand; before the first one, a suggestion.
  const readable = books.filter((book) => available[book.id] !== false);
  const currentId = currentBookId(progress, readable.map((book) => book.id));
  const hero = readable.find((book) =>
    currentId ? book.id === currentId : !isFinished(progress[book.id])
  );
  const heroPlace = hero && currentId ? progress[hero.id] : undefined;
  const filtering = Boolean(normalizedQuery || effectiveTag);
  const wide = pageWidth >= 620;
  const heroWidth = wide ? 200 : 164;
  const customLength = customVisible || !(DURATIONS as readonly number[]).includes(duration);
  const goalMet = todayMin >= goalMinutes;

  return (
    <View style={styles.container}>
    <FlatList
      style={styles.container}
      data={rows}
      key={columns}
      keyExtractor={(row) => row[0].id}
      renderItem={({ item }) => renderRow(item)}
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
              {goalMinutes > 0 ? (
                <Pressable
                  onPress={() => router.push('/settings')}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={`Daily goal: ${todayMin} of ${goalMinutes} minutes read today`}
                >
                  <Text style={styles.goalText}>
                    {goalMet ? `${todayMin} min today, goal met` : `${todayMin} of ${goalMinutes} min today`}
                  </Text>
                </Pressable>
              ) : null}
            </View>
            <View style={styles.headerButtons}>
              <Pressable
                style={styles.iconButton}
                onPress={() => router.push('/settings')}
                accessibilityRole="button"
                accessibilityLabel="Open settings"
              >
                <Icon name="settings" color={colors.text} />
              </Pressable>
              <Pressable
                style={styles.iconButton}
                onPress={toggle}
                accessibilityRole="button"
                accessibilityLabel={
                  mode === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
                }
              >
                <Icon name={mode === 'dark' ? 'sun' : 'moon'} color={colors.text} />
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
              <Icon name="right" color={colors.accent} size={22} />
            </Pressable>
          ) : null}

          {hero && !filtering ? (
            <View style={[styles.hero, wide && styles.heroWide]}>
              <Pressable
                ref={(node) => place(heroKey(hero.id), node)}
                onPress={() => openBook(hero, heroKey(hero.id))}
                onLongPress={() => openBookMenu(hero)}
                // The Continue button says the same to a screen reader.
                accessible={false}
                importantForAccessibility="no-hide-descendants"
                accessibilityElementsHidden
                style={({ pressed }) => [
                  styles.lift,
                  pressed && styles.pressed,
                  airborne === heroKey(hero.id) && styles.away,
                ]}
              >
                <BookCover
                  title={hero.title}
                  author={hero.author}
                  color={coverColor(hero.id)}
                  uri={covers[hero.id]}
                  width={heroWidth}
                  height={heroWidth * 1.5}
                />
              </Pressable>
              <View style={[styles.heroInfo, wide && styles.heroInfoWide]}>
                <Text style={styles.heroKicker}>{heroPlace ? 'Continue reading' : 'Begin with'}</Text>
                <Text
                  style={[styles.heroTitle, wide && styles.heroTextWide]}
                  numberOfLines={3}
                  accessibilityRole="header"
                >
                  {hero.title}
                </Text>
                <Text style={styles.heroAuthor} numberOfLines={1}>
                  {hero.author}
                </Text>
                {heroPlace ? (
                  <>
                    <Text style={styles.heroLeft}>
                      {timeLeft(heroPlace, wordCounts[hero.id] ?? 0, averageWpm(sessions))}
                    </Text>
                    <View style={styles.progressTrack}>
                      <View style={[styles.progressFill, { width: `${heroPlace.percent * 100}%` }]} />
                    </View>
                  </>
                ) : null}
                <View style={styles.heroActions}>
                  <Pressable
                    style={styles.continueButton}
                    onPress={() => openBook(hero, heroKey(hero.id))}
                    accessibilityRole="button"
                    accessibilityLabel={`${heroPlace ? 'Continue' : 'Start reading'} ${hero.title}`}
                  >
                    <Text style={styles.continueText}>
                      {heroPlace ? 'Continue' : 'Start reading'}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={styles.focusButton}
                    onPress={() => openFocus(hero)}
                    accessibilityRole="button"
                    accessibilityLabel={`Focus session with ${hero.title}`}
                  >
                    <Text style={styles.focusButtonText}>Focus</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          ) : null}

          <View style={styles.shelfHead}>
            <Text style={styles.shelfTitle} accessibilityRole="header">
              Your shelf
            </Text>
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search"
            placeholderTextColor={colors.muted}
            autoCorrect={false}
            accessibilityLabel="Search your shelf"
          />
          </View>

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

        </>
      }
      ListFooterComponent={<View style={{ height: insets.bottom + 48 }} />}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 16 }]}
    />

    {tourVisible ? <OnboardingTour onDone={finishTour} /> : null}

    <Modal
      visible={focusBook !== null}
      transparent
      animationType="fade"
      onRequestClose={() => setFocusBook(null)}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <View style={styles.sessionHeaderRow}>
            <Text style={styles.modalTitle}>Focus session</Text>
            <Pressable
              style={styles.lockChip}
              onPress={() => {
                setFocusBook(null);
                router.push('/lock-settings');
              }}
              accessibilityRole="button"
              accessibilityLabel="Open lock settings"
            >
              <Text style={styles.lockChipText} numberOfLines={1}>
                {lockMode === null
                  ? 'Lock'
                  : lockMode.strict
                    ? 'Strict lock'
                    : `${lockMode.blocked.length} apps`}
              </Text>
              <Icon name="right" color={colors.accent} size={14} />
            </Pressable>
          </View>
          <Text style={styles.modalBody}>
            {focusBook?.title}. Leaving the app pauses the session and counts as a break.
          </Text>
          <View style={styles.durationRow}>
              {DURATIONS.map((minutes) => (
                <Pressable
                  key={minutes}
                  onPress={() => {
                    setDuration(minutes);
                    setCustomVisible(false);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: !customVisible && duration === minutes }}
                  accessibilityLabel={`Focus for ${minutes} minutes`}
                  style={[styles.durationChip, !customVisible && duration === minutes && styles.durationChipActive]}
                >
                  <Text
                    style={[styles.durationText, !customVisible && duration === minutes && styles.durationTextActive]}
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
                  selected: customLength,
                }}
                accessibilityLabel="Custom focus length"
                style={[
                  styles.durationChip,
                  customLength &&
                    styles.durationChipActive,
                ]}
              >
                <Text
                  style={[
                    styles.durationText,
                    customLength &&
                      styles.durationTextActive,
                  ]}
                >
                  {customLength && !customVisible ? `${duration}m` : 'Custom'}
                </Text>
              </Pressable>
          </View>
          {customVisible ? (
            <TextInput
              style={styles.modalInput}
              value={customText}
              onChangeText={setCustomText}
              keyboardType="number-pad"
              maxLength={3}
              autoFocus
              onSubmitEditing={startFocus}
              placeholder="25"
              placeholderTextColor={colors.muted}
              accessibilityLabel="Session length in minutes"
            />
          ) : null}
          <Pressable style={styles.modalPrimary} onPress={startFocus} accessibilityRole="button">
            <Text style={styles.modalPrimaryText}>
              {customVisible ? 'Start' : `Start ${duration} minutes`}
            </Text>
          </Pressable>
          <Pressable
            style={styles.modalGhost}
            onPress={() => setFocusBook(null)}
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
          <Text style={styles.modalBody}>{menuBook?.author ?? ''}</Text>
          {menuBook && available[menuBook.id] !== false ? (
            <Pressable
              style={styles.modalPrimary}
              onPress={() => openFocus(menuBook)}
              accessibilityRole="button"
            >
              <Text style={styles.modalPrimaryText}>Focus session</Text>
            </Pressable>
          ) : null}
          <Pressable
            style={styles.menuAction}
            onPress={openTags}
            accessibilityRole="button"
            accessibilityLabel="Edit collections"
          >
            <Text style={styles.menuActionText}>Collections</Text>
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
    content: { width: '100%', maxWidth: 960, alignSelf: 'center', paddingHorizontal: 20 },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 24,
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
    goalText: { color: colors.muted, fontSize: 12, fontVariant: ['tabular-nums'] },
    iconButton: {
      width: 44,
      height: 44,
      borderRadius: 12,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    importButton: {
      backgroundColor: colors.accent,
      paddingHorizontal: 14,
      height: 44,
      justifyContent: 'center',
      borderRadius: 12,
    },
    importButtonText: { color: colors.bg, fontWeight: '700', fontSize: 13 },
    searchInput: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 8,
      width: 140,
      color: colors.text,
      fontSize: 14,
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
    sessionHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 6,
    },
    lockChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: colors.accentSoft,
      borderRadius: 9,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    lockChipText: { color: colors.accent, fontSize: 12, fontWeight: '700' },
    durationRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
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
    hero: { alignItems: 'center', marginBottom: 36 },
    heroWide: { flexDirection: 'row', gap: 40, marginBottom: 44 },
    heroInfo: { alignItems: 'center', alignSelf: 'stretch', marginTop: 22 },
    heroInfoWide: { flex: 1, alignItems: 'flex-start', alignSelf: 'center', marginTop: 0 },
    heroKicker: { color: colors.accent, fontSize: 12, fontWeight: '600', marginBottom: 8 },
    heroTitle: {
      color: colors.text,
      fontFamily: SERIF,
      fontSize: 28,
      lineHeight: 40,
      textAlign: 'center',
      marginBottom: 6,
    },
    heroTextWide: { fontSize: 38, lineHeight: 54, textAlign: 'left' },
    heroAuthor: { color: colors.muted, fontSize: 14, marginBottom: 16 },
    heroLeft: { color: colors.text, fontSize: 13, marginBottom: 10 },
    progressTrack: {
      width: 220,
      height: 3,
      borderRadius: 2,
      backgroundColor: colors.border,
      overflow: 'hidden',
      marginBottom: 22,
    },
    progressFill: { height: 3, borderRadius: 2, backgroundColor: colors.accent },
    heroActions: { flexDirection: 'row', gap: 10 },
    continueButton: {
      minWidth: 160,
      alignItems: 'center',
      paddingHorizontal: 24,
      paddingVertical: 14,
      borderRadius: 14,
      backgroundColor: colors.accent,
    },
    continueText: { color: colors.bg, fontSize: 15, fontWeight: '700' },
    focusButton: {
      paddingHorizontal: 22,
      paddingVertical: 13,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
    },
    focusButtonText: { color: colors.text, fontSize: 15, fontWeight: '600' },
    shelfHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 20,
    },
    shelfTitle: { color: colors.text, fontFamily: SERIF, fontSize: 20 },
    shelfRow: { marginBottom: 26 },
    cells: { flexDirection: 'row', gap: GAP },
    lift: {
      borderRadius: 5,
      boxShadow: '0 1px 2px rgba(20, 12, 4, 0.3), 0 8px 18px rgba(20, 12, 4, 0.22)',
    },
    pressed: { transform: [{ scale: 0.97 }] },
    away: { opacity: 0 },
    ledge: {
      height: 6,
      marginHorizontal: -10,
      marginBottom: 10,
      backgroundColor: colors.ledge,
      boxShadow: '0 4px 8px -3px rgba(20, 12, 4, 0.35)',
    },
    bookTitle: { color: colors.text, fontSize: 12, fontWeight: '600' },
    bookAuthor: { color: colors.muted, fontSize: 11, marginTop: 2 },
    coverTrack: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      height: 4,
      backgroundColor: 'rgba(0,0,0,0.45)',
    },
    coverFill: { height: 4, backgroundColor: '#e0a458' },
    coverBadge: {
      position: 'absolute',
      right: 6,
      bottom: 6,
      minWidth: 32,
      minHeight: 32,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(20, 15, 8, 0.72)',
    },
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
  });
