import { useKeepAwake } from 'expo-keep-awake';
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  AppState,
  BackHandler,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/Type';
import { SERIF } from '@/components/BookCover';
import { useBookFlight } from '@/components/BookFlight';
import { EpubReader } from '@/components/EpubReader';
import { Breath, SessionEnd } from '@/components/FocusRitual';
import { Icon } from '@/components/Icon';
import { ListenScreen } from '@/components/ListenScreen';
import { NarrationBar } from '@/components/NarrationBar';
import { PdfReader } from '@/components/PdfReader';
import { ReadingSheet } from '@/components/ReadingPanel';
import { TextReader } from '@/components/TextReader';
import {
  endNativeBlock,
  getBlockedCount,
  isAccessibilityEnabled,
  isNativeBlockAvailable,
  openAccessibilitySettings,
  startNativeBlock,
} from '@/lib/blocker';
import { ensureBookFile, getBook, getBookWordCount, getCoverUri, makeId } from '@/lib/library';
import { loadLockMode, hashPasscode } from '@/lib/lock';
import { renderLockMessage } from '@/lib/lockMessage';
import { formatClock, parsePlannedMinutes, remainingSeconds, secondsRead } from '@/lib/session';
import {
  createPageCounter,
  sessionHighlight,
  sessionSummary,
  SUMMARY_SECONDS,
} from '@/lib/shelfCore';
import { loadReaderState } from '@/lib/readerState';
import { sessionSpeed } from '@/lib/speed';
import { storage } from '@/lib/storage';
import { useTheme } from '@/lib/theme';
import type { Book, ReaderLocation, SessionRecord } from '@/lib/types';
import type { Palette } from '@/lib/theme';
import { feelPageTurn, feelSessionEnd } from '@/lib/touch';
import { useNarration } from '@/lib/useNarration';

function KeepAwake() {
  useKeepAwake();
  return null;
}

export default function ReaderScreen() {
  const params = useLocalSearchParams<{ id: string; minutes?: string }>();
  const id = params.id;
  const hintMinutes = parsePlannedMinutes(params.minutes);
  // The stored session outranks the route hint (see the load effect): a
  // resumed session may be a different length than the link that opened it,
  // or the user may have opened the book with no hint at all.
  const [sessionMinutes, setSessionMinutes] = useState(hintMinutes);
  const isSession = sessionMinutes > 0;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [book, setBook] = useState<Book | null>(null);
  const [fileUri, setFileUri] = useState<string | null>(null);
  const [initialLocation, setInitialLocation] = useState<string | null>(null);
  const [initialPercent, setInitialPercent] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [readingOpen, setReadingOpen] = useState(false);
  const closeReading = useCallback(() => setReadingOpen(false), []);

  // Time left always comes from the persisted session below, never from a
  // route param - a deep link must not be able to shorten a session.
  const [remaining, setRemaining] = useState(() => hintMinutes * 60);
  // The persisted session has been consulted. Until then the route hint is
  // all we know, and writing it back would overwrite a real session deadline.
  const [sessionReady, setSessionReady] = useState(hintMinutes === 0);
  const [paused, setPaused] = useState(false);
  const [interruptions, setInterruptions] = useState(0);
  const [finished, setFinished] = useState(false);
  // The ritual: a breath before the first page, a look back after the last.
  const [breathing, setBreathing] = useState(false);
  const [summary, setSummary] = useState<ReturnType<typeof sessionSummary> | null>(null);
  const [lookedBack, setLookedBack] = useState(false);
  const [allowLeave, setAllowLeave] = useState(false);
  const [lockedIn, setLockedIn] = useState(hintMinutes === 0);
  const [accessibilityOn, setAccessibilityOn] = useState(() => isAccessibilityEnabled());
  const [endModalVisible, setEndModalVisible] = useState(false);
  const [endPasscode, setEndPasscode] = useState('');
  const [endError, setEndError] = useState('');
  const [passRequired, setPassRequired] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [blockedCount, setBlockedCount] = useState(0);
  const [lockMessage, setLockMessage] = useState('');

  const bookRef = useRef<Book | null>(null);
  const lastLocation = useRef<(ReaderLocation & { percent: number }) | null>(null);
  const remainingRef = useRef(remaining);
  const finishedRef = useRef(false);
  const repeatRef = useRef<(() => void) | null>(null);
  // Speed sampling: where the session started and how long the book is.
  const startPercentRef = useRef<number | null>(null);
  const totalWordsRef = useRef(0);
  const pagesRef = useRef(createPageCounter());
  const sessionStartRef = useRef(0);
  const lockedInRef = useRef(lockedIn);

  useEffect(() => {
    remainingRef.current = remaining;
  }, [remaining]);

  useEffect(() => {
    storage.loadLockMessage().then(setLockMessage);
  }, []);

  // What the user wrote for themselves, with {minutes} filled in.
  const commitmentMessage = renderLockMessage(lockMessage, sessionMinutes);

  useEffect(() => {
    lockedInRef.current = lockedIn;
    if (lockedIn && !sessionStartRef.current) sessionStartRef.current = Date.now();
    // A resumed session may already have a location before the first turn.
    if (lockedIn && startPercentRef.current === null && lastLocation.current) {
      startPercentRef.current = lastLocation.current.percent;
      pagesRef.current.visit(lastLocation.current.cfi);
    }
  }, [lockedIn]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const loaded = await getBook(id);
      if (cancelled) return;
      setBook(loaded);
      bookRef.current = loaded;
      if (!loaded) {
        setLoadError('This book is no longer on your shelf.');
        return;
      }
      const progress = (await storage.loadProgress())[loaded.id];
      setInitialLocation(progress?.location || null);
      setInitialPercent(progress?.percent ?? 0);

      // Pick up a session that survived an app restart instead of trusting
      // the caller: the stored session is authoritative even when the route
      // hint is missing or says a different length. An expired one is cleared.
      const active = await storage.loadActiveSession();
      if (!cancelled && active && active.bookId === loaded.id) {
        const left = remainingSeconds(active.endsAt, active.plannedMinutes);
        if (left > 0) {
          remainingRef.current = left;
          setSessionMinutes(active.plannedMinutes);
          setRemaining(left);
          setLockedIn(true);
        } else {
          await storage.saveActiveSession(null);
        }
      }
      if (!cancelled) setSessionReady(true);

      const uri = await ensureBookFile(loaded);
      if (!cancelled) setFileUri(uri);

      // Exact word count for speed stats: computed once per book and cached.
      // Deliberately detached and delayed - it runs on the single JS thread,
      // so starting it while the book is still settling would stutter taps.
      (async () => {
        try {
          const counts = await storage.loadWordCounts();
          if (counts[loaded.id]) {
            totalWordsRef.current = counts[loaded.id];
            return;
          }
          await new Promise((resolve) => setTimeout(resolve, 1500));
          const words = await getBookWordCount(loaded);
          if (words && words > 0) {
            totalWordsRef.current = words;
            counts[loaded.id] = words;
            await storage.saveWordCounts(counts);
          }
        } catch {
          // Speed stats simply stay unavailable for this book.
        }
      })();
    })().catch((e) => {
      if (!cancelled) {
        setLoadError(e instanceof Error ? e.message : 'Could not open this book.');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const persistProgress = useCallback(async () => {
    const currentBook = bookRef.current;
    const location = lastLocation.current;
    if (!currentBook || !location) return;
    const all = await storage.loadProgress();
    all[currentBook.id] = {
      location: location.cfi,
      percent: location.percent,
      updatedAt: Date.now(),
      chapterWords: location.chapterWords ?? null,
    };
    await storage.saveProgress(all);
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      persistProgress();
    }, 20000);
    // Android may close a background app without warning.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') persistProgress();
    });
    return () => {
      clearInterval(interval);
      subscription.remove();
      persistProgress();
    };
  }, [persistProgress]);

  const saveSession = useCallback(
    async (secondsRead: number, completed: boolean) => {
      const currentBook = bookRef.current;
      if (!currentBook) return;
      const readSeconds = Math.max(0, Math.round(secondsRead));
      const start = startPercentRef.current;
      const end = lastLocation.current?.percent;
      const speed =
        start !== null && end !== undefined
          ? sessionSpeed(start, end, totalWordsRef.current, readSeconds)
          : null;
      const record: SessionRecord = {
        id: makeId(),
        bookId: currentBook.id,
        plannedMinutes: sessionMinutes,
        secondsRead: readSeconds,
        interruptions,
        completed,
        endedAt: Date.now(),
        wordsRead: speed?.wordsRead,
        wpm: speed?.wpm,
      };
      const sessions = await storage.loadSessions();
      await storage.saveSessions([record, ...sessions]);
      return record;
    },
    [interruptions, sessionMinutes]
  );

  const lookBack = useCallback(
    async (seconds: number, words: number | undefined, blocked: number) => {
      const { highlights } = await loadReaderState(id);
      setSummary(
        sessionSummary({
          seconds,
          words,
          blocked,
          breaks: interruptions,
          // Text files and PDFs scroll: there are no pages to count.
          pages: (bookRef.current?.format ?? 'epub') === 'epub' ? pagesRef.current.turned() : 0,
          highlight: sessionHighlight(highlights, sessionStartRef.current),
        })
      );
    },
    [id, interruptions]
  );

  // Completing the session is an event fired by the clock, not something
  // derived from render state - and it can only be claimed once, so a late
  // tick and "end session" can't both write a record.
  const finishSession = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setFinished(true);
    feelSessionEnd();
    setReadingOpen(false);
    setEndModalVisible(false);
    const blocked = getBlockedCount();
    endNativeBlock();
    saveSession(sessionMinutes * 60, true)
      .catch(() => undefined)
      .then((record) => lookBack(sessionMinutes * 60, record?.wordsRead, blocked));
    persistProgress();
    storage.saveActiveSession(null);
  }, [sessionMinutes, saveSession, persistProgress, lookBack]);

  // Countdown driven by a wall-clock deadline so throttled timers can't drift.
  useEffect(() => {
    if (!isSession || finished || paused || !lockedIn) return;
    const deadline = Date.now() + remainingRef.current * 1000;
    const interval = setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setRemaining(left);
      if (left === 0) finishSession();
    }, 500);
    return () => clearInterval(interval);
  }, [isSession, finished, paused, lockedIn, finishSession]);

  // On Android (dev build), hand the lock to the accessibility service so
  // other apps are actually closed, not just tracked. The deadline is re-armed
  // with the time actually left whenever the clock resumes, so a paused
  // session cannot end with the OS lock already expired.
  useEffect(() => {
    if (!isSession || !lockedIn || finished || paused) return;
    let active = true;
    loadLockMode().then((mode) => {
      if (active) startNativeBlock(remainingRef.current, mode, commitmentMessage);
    });
    return () => {
      active = false;
    };
  }, [isSession, lockedIn, finished, paused, commitmentMessage]);

  // ...and it is always released when the session ends or the screen goes away.
  useEffect(() => {
    if (!isSession) return;
    return () => endNativeBlock();
  }, [isSession]);

  // Refresh the accessibility state when coming back from the settings screen.
  useEffect(() => {
    if (!isSession || lockedIn) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setAccessibilityOn(isAccessibilityEnabled());
    });
    return () => subscription.remove();
  }, [isSession, lockedIn]);

  // Poll how many apps the accessibility service has bounced during the session.
  useEffect(() => {
    if (!isSession || !lockedIn || finished) return;
    const interval = setInterval(() => setBlockedCount(getBlockedCount()), 2000);
    return () => clearInterval(interval);
  }, [isSession, lockedIn, finished]);

  // Remember the running session so it survives an app restart. Waiting for
  // `sessionReady` matters: saving before the stored session is read would
  // overwrite its deadline with the route hint and hand back free minutes.
  useEffect(() => {
    if (!sessionReady || !isSession || !lockedIn || finished) return;
    storage.saveActiveSession({
      bookId: id,
      plannedMinutes: sessionMinutes,
      endsAt: Date.now() + remaining * 1000,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionReady, isSession, lockedIn, finished, paused]);

  // Leaving the app mid-session counts as a break and pauses the clock.
  // iOS reports `inactive` for Control Centre, the app switcher and incoming
  // calls, so counting only `background` would make those free distractions.
  // One away period counts once, no matter how many transitions it takes.
  useEffect(() => {
    if (!isSession || finished || !lockedIn) return;
    let away = false;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        away = false;
        return;
      }
      if (away) return;
      away = true;
      setInterruptions((n) => n + 1);
      setPaused(true);
      persistProgress();
    });
    return () => subscription.remove();
  }, [isSession, finished, lockedIn, persistProgress]);

  // Any attempt to leave the screen mid-session (back button, Android back
  // gesture) goes through the passcode/cooldown gate instead of dropping it.
  const openEndModal = useCallback(async () => {
    const mode = await loadLockMode();
    const required = Boolean(mode.passcodeHash);
    setPassRequired(required);
    setEndPasscode('');
    setEndError('');
    setCooldown(required ? 0 : 30);
    setEndModalVisible(true);
  }, []);

  usePreventRemove(isSession && !finished && !allowLeave, ({ repeat }) => {
    repeatRef.current = repeat;
    openEndModal();
  });

  useEffect(() => {
    if (!endModalVisible || passRequired) return;
    const interval = setInterval(() => {
      setCooldown((value) => Math.max(0, value - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [endModalVisible, passRequired]);

  const confirmEnd = useCallback(async () => {
    const mode = await loadLockMode();
    if (mode.passcodeHash) {
      const hash = await hashPasscode(endPasscode);
      if (hash !== mode.passcodeHash) {
        setEndError('Wrong passcode');
        return;
      }
    } else if (cooldown > 0) {
      return;
    }
    if (finishedRef.current) return;
    finishedRef.current = true;
    const seconds = secondsRead(sessionMinutes, remaining);
    const blocked = getBlockedCount();
    const record = await saveSession(seconds, false);
    await persistProgress();
    await storage.saveActiveSession(null);
    setEndModalVisible(false);
    if (seconds < SUMMARY_SECONDS) {
      setAllowLeave(true);
      return;
    }
    // The summary's own button leaves from here.
    repeatRef.current = null;
    setFinished(true);
    endNativeBlock();
    await lookBack(seconds, record?.wordsRead, blocked);
  }, [cooldown, endPasscode, sessionMinutes, remaining, saveSession, persistProgress, lookBack]);

  useEffect(() => {
    if (!allowLeave) return;
    const repeat = repeatRef.current;
    repeatRef.current = null;
    // A back gesture is replayed; an end requested from an overlay has no
    // pending navigation, so leave the reader explicitly.
    if (repeat) repeat();
    else router.back();
  }, [allowLeave, router]);

  // Read aloud. The voice falls silent whenever something covers the page.
  const [coverUri, setCoverUri] = useState<string>();
  useEffect(() => {
    if (!book) return;
    let active = true;
    getCoverUri(book).then((uri) => {
      if (active) setCoverUri(uri ?? undefined);
    });
    return () => {
      active = false;
    };
  }, [book]);
  const nowPlaying = useMemo(
    () => ({
      title: book?.title ?? 'Shelf',
      artist: book?.author,
      albumTitle: 'Read by an AI voice',
      artworkUrl: coverUri,
    }),
    [book, coverUri]
  );
  const {
    state: speech,
    settings: speechSettings,
    sleep,
    preview,
    spoken,
    host,
    controls,
    attached,
  } = useNarration({ nowPlaying, onlyInApp: isSession && !finished });
  const [listening, setListening] = useState(false);
  const [voiceStarted, setVoiceStarted] = useState(false);
  const onVoiceStart = useCallback(() => setVoiceStarted(true), []);
  const onListenScreen = listening && voiceStarted && !speechSettings.page && Boolean(book);
  const showPage = useCallback(() => controls.change({ page: true }), [controls]);
  const covered =
    breathing ||
    (finished && !lookedBack) ||
    endModalVisible ||
    (isSession && (paused || !lockedIn));
  useEffect(() => {
    if (!covered) return;
    controls.stopPreview();
    controls.pause();
  }, [covered, controls]);
  const toggleListening = () => {
    if (listening) controls.stop();
    setVoiceStarted(false);
    setListening(!listening);
  };

  // During a session there is nothing but the page. The controls wait above
  // it; with a player on screen or a screen reader they simply stay.
  const [screenReader, setScreenReader] = useState(false);
  useEffect(() => {
    // Browsers cannot tell, and always answer yes.
    if (Platform.OS === 'web') return;
    let active = true;
    AccessibilityInfo.isScreenReaderEnabled()
      .then((on) => active && setScreenReader(on))
      .catch(() => {});
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', setScreenReader);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  const inRoom = isSession && !finished && !listening && !screenReader && !loadError;
  const [controlsShown, setControlsShown] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showControls = useCallback((ms = 4000) => {
    setControlsShown(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setControlsShown(false), ms);
  }, []);
  useEffect(
    () => () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    },
    []
  );
  // Show where they are before they step back.
  const settledIn = inRoom && lockedIn && !breathing;
  useEffect(() => {
    if (!settledIn) return;
    const timer = setTimeout(() => setControlsShown(false), 3200);
    return () => clearTimeout(timer);
  }, [settledIn]);
  const barHidden = inRoom && !controlsShown;
  const [barShift] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(barShift, {
      toValue: barHidden ? 1 : 0,
      duration: 420,
      useNativeDriver: true,
    }).start();
  }, [barHidden, barShift]);
  const room = inRoom ? (barHidden ? ('quiet' as const) : ('controls' as const)) : undefined;
  const pageColor = book?.format === 'pdf' ? '#3a352d' : colors.paper;

  // The book flies back to the shelf - unless a session still holds it here.
  const { ready, close } = useBookFlight();
  const held = isSession && !finished && !allowLeave;
  const handleBack = useCallback(async () => {
    if (held) {
      router.back();
      return;
    }
    // The shelf reads this the moment it appears.
    await persistProgress().catch(() => {});
    close(id, () => router.back());
  }, [held, router, persistProgress, close, id]);

  useEffect(() => {
    if (held || Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      handleBack();
      return true;
    });
    return () => subscription.remove();
  }, [held, handleBack]);

  // An error or the lock-in card is also something to show.
  const settled = Boolean(loadError) || (isSession && sessionReady && !lockedIn);
  useEffect(() => {
    if (settled) ready();
  }, [settled, ready]);

  const handleLocation = useCallback((reported: ReaderLocation) => {
    // Until the book is measured, how far through it was last time stands.
    const location = {
      ...reported,
      percent: reported.percent ?? lastLocation.current?.percent ?? initialPercent,
    };
    lastLocation.current = location;
    ready();
    if (lockedInRef.current && !finishedRef.current) {
      pagesRef.current.visit(location.cfi, location.turned !== false);
    }
    if (location.byHand) feelPageTurn();
    // The first location after the session starts marks its starting point.
    if (lockedInRef.current && startPercentRef.current === null) {
      startPercentRef.current = location.percent;
    }
  }, [ready, initialPercent]);

  const handleWordCount = useCallback(
    (words: number) => {
      totalWordsRef.current = words;
      // Cache it so the shelf can predict finishes without opening the book.
      storage.loadWordCounts().then((counts) => {
        if (counts[id] === words) return;
        counts[id] = words;
        return storage.saveWordCounts(counts);
      });
    },
    [id]
  );

  const endBreath = useCallback(() => setBreathing(false), []);

  return (
    <View style={styles.container}>
      {(isSession && !finished) || (speech.status === 'playing' && !sleep) ? <KeepAwake /> : null}
      <View
        style={[styles.page, inRoom && { paddingTop: insets.top + EDGE, backgroundColor: pageColor }]}
        accessibilityElementsHidden={onListenScreen}
        importantForAccessibility={onListenScreen ? 'no-hide-descendants' : 'auto'}
      >
        {barHidden ? (
          <Pressable
            style={[styles.edge, { height: insets.top + EDGE + 6 }]}
            onPress={() => showControls()}
            accessibilityRole="button"
            accessibilityLabel="Show the controls"
          >
            <View style={styles.edgeMark} />
          </Pressable>
        ) : null}
        <Animated.View
          style={[
            styles.topBar,
            { paddingTop: insets.top + 8 },
            inRoom && styles.topBarFloating,
            {
              opacity: barShift.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
              transform: [
                {
                  translateY: barShift.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, -(insets.top + 60)],
                  }),
                },
              ],
            },
          ]}
          pointerEvents={barHidden ? 'none' : 'auto'}
          onTouchStart={inRoom ? () => showControls(5000) : undefined}
        >
          <Pressable
            onPress={handleBack}
            hitSlop={12}
            style={styles.backButton}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Icon name="left" color={colors.text} size={26} />
          </Pressable>
          <Text style={styles.title} numberOfLines={1}>
            {book?.title ?? 'Reading'}
          </Text>
          {attached || Platform.OS === 'web' ? (
            <Pressable
              onPress={toggleListening}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityState={{ expanded: listening }}
              accessibilityLabel="Listen to this book"
            >
              <Text style={[styles.fontButton, listening && styles.listenActive]}>Listen</Text>
            </Pressable>
          ) : null}
          {book && book.format !== 'pdf' ? (
            <Pressable
              onPress={() => setReadingOpen(true)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Text and page"
            >
              <Text style={styles.typeButton}>Aa</Text>
            </Pressable>
          ) : null}
          {isSession && !finished ? (
            <Text style={[styles.timer, paused && styles.timerPaused]}>
              {blockedCount > 0 ? `${blockedCount} blocked · ` : ''}
              {formatClock(remaining)}
            </Text>
          ) : null}
        </Animated.View>

        {listening ? (
          <NarrationBar
            state={speech}
            settings={speechSettings}
            controls={controls}
            onStart={onVoiceStart}
            onExpand={() => controls.change({ page: false })}
            onClose={toggleListening}
          />
        ) : null}

        {fileUri ? (
          (book?.format ?? 'epub') === 'pdf' ? (
            <PdfReader
              fileUri={fileUri}
              initialPercent={initialPercent}
              onLocation={handleLocation}
              onWordCount={handleWordCount}
              narration={host}
              room={room}
            />
          ) : (book?.format ?? 'epub') === 'txt' ? (
            <TextReader
              fileUri={fileUri}
              initialPercent={initialPercent}
              onLocation={handleLocation}
              narration={host}
              room={room}
            />
          ) : (
            <EpubReader
              bookId={id}
              fileUri={fileUri}
              initialLocation={initialLocation}
              onLocation={handleLocation}
              narration={host}
              room={room}
            />
          )
        ) : loadError ? (
          <View style={styles.center}>
            <Text style={styles.errorText}>{loadError}</Text>
          </View>
        ) : (
          <View style={styles.center}>
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.loadingText}>Opening {book?.title ?? 'book'}…</Text>
          </View>
        )}

      </View>

      {readingOpen ? <ReadingSheet onClose={closeReading} /> : null}

      {onListenScreen && book ? (
        <ListenScreen
          book={book}
          coverUri={coverUri}
          state={speech}
          settings={speechSettings}
          sleep={sleep}
          preview={preview}
          spoken={spoken}
          controls={controls}
          chapters={(book.format ?? 'epub') === 'epub'}
          clock={isSession && !finished ? formatClock(remaining) : undefined}
          onClose={showPage}
        />
      ) : null}

      {isSession && !lockedIn && !finished ? (
        <View style={styles.overlay}>
          <Text style={styles.overlayKicker}>LOCK IN</Text>
          <Text style={styles.overlayTitle}>{sessionMinutes} minutes ahead</Text>

          {Platform.OS === 'android' && isNativeBlockAvailable() ? (
            <View style={styles.stepCard}>
              <Text style={styles.stepTitle}>1 · Enable the focus lock</Text>
              <Text style={styles.stepBody}>
                Android needs the Accessibility permission so Shelf can close other apps during
                your session.
              </Text>
              <View style={styles.stepStatusRow}>
                <View
                  style={[
                    styles.statusDot,
                    accessibilityOn ? styles.statusDotOn : styles.statusDotOff,
                  ]}
                />
                <Text style={styles.stepStatus}>
                  {accessibilityOn ? 'Focus lock enabled' : 'Not enabled yet'}
                </Text>
              </View>
              {!accessibilityOn ? (
                <Pressable style={styles.stepButton} onPress={openAccessibilitySettings}>
                  <Text style={styles.stepButtonText}>Open Accessibility settings</Text>
                </Pressable>
              ) : null}
            </View>
          ) : Platform.OS === 'ios' ? (
            <View style={styles.stepCard}>
              <Text style={styles.stepTitle}>Keep yourself here</Text>
              <Text style={styles.stepBody}>
                Triple-click the side button to start Guided Access. Enable it once in Settings →
                Accessibility → Guided Access.
              </Text>
            </View>
          ) : (
            <View style={styles.stepCard}>
              <Text style={styles.stepTitle}>Soft lock only</Text>
              <Text style={styles.stepBody}>
                In Expo Go Shelf can only pause the session when you leave. Install the Android
                build to close other apps for real.
              </Text>
            </View>
          )}

          <Pressable
            style={[
              styles.primaryButton,
              Platform.OS === 'android' &&
                isNativeBlockAvailable() &&
                !accessibilityOn &&
                styles.primaryButtonDisabled,
            ]}
            onPress={() => {
              setLockedIn(true);
              setBreathing(true);
            }}
            disabled={
              Platform.OS === 'android' && isNativeBlockAvailable() && !accessibilityOn
            }
          >
            <Text style={styles.primaryButtonText}>Start reading</Text>
          </Pressable>
          <Pressable style={styles.ghostButton} onPress={handleBack}>
            <Text style={styles.ghostButtonText}>Not now</Text>
          </Pressable>
        </View>
      ) : null}

      {breathing && !paused && !finished ? (
        <Breath message={commitmentMessage} onDone={endBreath} />
      ) : null}

      {isSession && paused && !finished ? (
        <View style={styles.overlay}>
          <Text style={styles.overlayKicker}>SESSION PAUSED</Text>
          <Text style={styles.overlayTitle}>You left the app.</Text>
          <Text style={styles.commitment}>{commitmentMessage}</Text>
          <Text style={styles.overlayBody}>
            That counts as a break ({interruptions} so far). Back to the page?
          </Text>
          <Pressable style={styles.primaryButton} onPress={() => setPaused(false)}>
            <Text style={styles.primaryButtonText}>Resume reading</Text>
          </Pressable>
          <Pressable style={styles.ghostButton} onPress={openEndModal}>
            <Text style={styles.ghostButtonText}>End session</Text>
          </Pressable>
        </View>
      ) : null}

      {endModalVisible ? (
        <View style={styles.overlay}>
          <Text style={styles.overlayKicker}>END SESSION</Text>
          <Text style={styles.overlayTitle}>Leave the book?</Text>
          <Text style={styles.commitment}>{commitmentMessage}</Text>
          {passRequired ? (
            <>
              <Text style={styles.overlayBody}>
                Enter your commitment passcode to end early.
              </Text>
              <TextInput
                style={styles.passcodeInput}
                value={endPasscode}
                onChangeText={setEndPasscode}
                placeholder="Passcode"
                placeholderTextColor={colors.muted}
                secureTextEntry
                autoFocus
                onSubmitEditing={confirmEnd}
              />
              {endError ? <Text style={styles.endError}>{endError}</Text> : null}
            </>
          ) : (
            <Text style={styles.overlayBody}>
              {cooldown > 0
                ? `No passcode set - you can end this session in ${cooldown}s.`
                : 'Ready to end.'}
            </Text>
          )}
          <Pressable
            style={[
              styles.primaryButton,
              !passRequired && cooldown > 0 && styles.primaryButtonDisabled,
            ]}
            onPress={confirmEnd}
            disabled={!passRequired && cooldown > 0}
          >
            <Text style={styles.primaryButtonText}>End session</Text>
          </Pressable>
          <Pressable style={styles.ghostButton} onPress={() => setEndModalVisible(false)}>
            <Text style={styles.ghostButtonText}>Keep reading</Text>
          </Pressable>
        </View>
      ) : null}

      {finished && summary && !lookedBack && book ? (
        <SessionEnd
          book={book}
          coverUri={coverUri}
          summary={summary}
          onLeave={handleBack}
          onKeepReading={() => setLookedBack(true)}
        />
      ) : null}
    </View>
  );
}

/** Room above the page in a session: tap it for the controls. */
const EDGE = 26;

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  page: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 10,
    backgroundColor: colors.bg,
    gap: 12,
  },
  topBarFloating: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 3, elevation: 6 },
  edge: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 2,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 13,
  },
  edgeMark: { width: 34, height: 3, borderRadius: 2, backgroundColor: colors.muted, opacity: 0.35 },
  backButton: { width: 28 },
  title: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  timer: { color: colors.accent, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  timerPaused: { color: colors.danger },
  typeButton: { color: colors.muted, fontFamily: SERIF, fontSize: 18, lineHeight: 26 },
  fontButton: { color: colors.muted, fontSize: 15, fontWeight: '700' },
  listenActive: { color: colors.accent },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.paper,
    padding: 24,
    gap: 12,
  },
  loadingText: { color: colors.ink, opacity: 0.7, fontSize: 13 },
  errorText: { color: colors.danger, fontSize: 14, textAlign: 'center' },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(20, 17, 13, 0.96)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  overlayKicker: {
    color: colors.accent,
    fontSize: 12,
    letterSpacing: 3,
    fontWeight: '700',
    marginBottom: 12,
  },
  // The overlay is dark in both themes, so its text is always light.
  overlayTitle: {
    color: '#f3ead9',
    fontSize: 28,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 10,
  },
  overlayBody: {
    color: '#b8ab97',
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: 28,
  },
  commitment: {
    color: colors.accent,
    fontSize: 14,
    fontStyle: 'italic',
    lineHeight: 21,
    textAlign: 'center',
    marginBottom: 18,
  },
  primaryButton: {
    backgroundColor: colors.accent,
    borderRadius: 14,
    paddingHorizontal: 28,
    paddingVertical: 14,
    minWidth: 220,
    alignItems: 'center',
    marginBottom: 10,
  },
  primaryButtonText: { color: colors.bg, fontWeight: '700', fontSize: 16 },
  ghostButton: { paddingVertical: 12, paddingHorizontal: 24 },
  ghostButtonText: { color: colors.muted, fontSize: 14 },
  primaryButtonDisabled: { opacity: 0.45 },
  stepCard: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    padding: 16,
    width: '100%',
    maxWidth: 340,
    marginBottom: 20,
  },
  stepTitle: { color: colors.text, fontSize: 14, fontWeight: '700', marginBottom: 6 },
  stepBody: { color: colors.muted, fontSize: 12, lineHeight: 17, marginBottom: 10 },
  stepStatusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusDotOn: { backgroundColor: colors.success },
  statusDotOff: { backgroundColor: colors.danger },
  stepStatus: { color: colors.text, fontSize: 12, fontWeight: '600' },
  stepButton: {
    backgroundColor: colors.accent,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  stepButtonText: { color: colors.bg, fontWeight: '700', fontSize: 13 },
  passcodeInput: {
    width: '100%',
    maxWidth: 280,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: colors.text,
    fontSize: 15,
    marginBottom: 8,
    textAlign: 'center',
  },
  endError: { color: colors.danger, fontSize: 12, marginBottom: 8 },
});
