import { useKeepAwake } from 'expo-keep-awake';
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EpubReader } from '@/components/EpubReader';
import { NarrationBar } from '@/components/NarrationBar';
import { PdfReader } from '@/components/PdfReader';
import { TextReader } from '@/components/TextReader';
import {
  endNativeBlock,
  getBlockedCount,
  isAccessibilityEnabled,
  isNativeBlockAvailable,
  openAccessibilitySettings,
  startNativeBlock,
} from '@/lib/blocker';
import { ensureBookFile, getBook, getBookWordCount, makeId } from '@/lib/library';
import { loadLockMode, hashPasscode } from '@/lib/lock';
import { renderLockMessage } from '@/lib/lockMessage';
import { clampFontScale } from '@/lib/reading';
import { formatClock, parsePlannedMinutes, remainingSeconds, secondsRead } from '@/lib/session';
import { sessionSpeed } from '@/lib/speed';
import { storage } from '@/lib/storage';
import { useTheme } from '@/lib/theme';
import type { Book, ReaderLocation, SessionRecord } from '@/lib/types';
import type { Palette } from '@/lib/theme';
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
  const [fontScale, setFontScale] = useState(100);

  // Font size is a reading preference, not per-book state: remember it across
  // books and launches instead of resetting to 100% every time.
  useEffect(() => {
    storage.loadFontScale().then((saved) => {
      setFontScale(clampFontScale(saved));
    });
  }, []);

  const changeFontScale = (delta: number) => {
    const next = clampFontScale(fontScale + delta);
    setFontScale(next);
    storage.saveFontScale(next);
  };

  // Time left always comes from the persisted session below, never from a
  // route param - a deep link must not be able to shorten a session.
  const [remaining, setRemaining] = useState(() => hintMinutes * 60);
  // The persisted session has been consulted. Until then the route hint is
  // all we know, and writing it back would overwrite a real session deadline.
  const [sessionReady, setSessionReady] = useState(hintMinutes === 0);
  const [paused, setPaused] = useState(false);
  const [interruptions, setInterruptions] = useState(0);
  const [finished, setFinished] = useState(false);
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
  const lastLocation = useRef<ReaderLocation | null>(null);
  const remainingRef = useRef(remaining);
  const finishedRef = useRef(false);
  const repeatRef = useRef<(() => void) | null>(null);
  // Speed sampling: where the session started and how long the book is.
  const startPercentRef = useRef<number | null>(null);
  const totalWordsRef = useRef(0);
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
    // A resumed session may already have a location before the first turn.
    if (lockedIn && startPercentRef.current === null && lastLocation.current) {
      startPercentRef.current = lastLocation.current.percent;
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
      setInitialLocation(progress && progress.percent > 0 ? progress.location : null);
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
    };
    await storage.saveProgress(all);
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      persistProgress();
    }, 20000);
    return () => {
      clearInterval(interval);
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
    },
    [interruptions, sessionMinutes]
  );

  // Completing the session is an event fired by the clock, not something
  // derived from render state - and it can only be claimed once, so a late
  // tick and "end session" can't both write a record.
  const finishSession = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setFinished(true);
    endNativeBlock();
    saveSession(sessionMinutes * 60, true);
    persistProgress();
    storage.saveActiveSession(null);
  }, [sessionMinutes, saveSession, persistProgress]);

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
    await saveSession(secondsRead(sessionMinutes, remaining), false);
    await persistProgress();
    await storage.saveActiveSession(null);
    setEndModalVisible(false);
    setAllowLeave(true);
  }, [cooldown, endPasscode, sessionMinutes, remaining, saveSession, persistProgress]);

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
  const { state: speech, settings: speechSettings, host, controls, attached } = useNarration();
  const [listening, setListening] = useState(false);
  const covered = finished || endModalVisible || (isSession && (paused || !lockedIn));
  useEffect(() => {
    if (covered) controls.pause();
  }, [covered, controls]);
  const toggleListening = () => {
    if (listening) controls.stop();
    setListening(!listening);
  };

  const handleBack = useCallback(() => {
    router.back();
  }, [router]);

  const handleLocation = useCallback((location: ReaderLocation) => {
    lastLocation.current = location;
    // The first location after the session starts marks its starting point.
    if (lockedInRef.current && startPercentRef.current === null) {
      startPercentRef.current = location.percent;
    }
  }, []);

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

  return (
    <View style={styles.container}>
      {(isSession && !finished) || speech.status === 'playing' ? <KeepAwake /> : null}
      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
        <Pressable
          onPress={handleBack}
          hitSlop={12}
          style={styles.backButton}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Text style={styles.backIcon}>‹</Text>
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
        <View style={styles.fontControls}>
          <Pressable
            onPress={() => changeFontScale(-10)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Decrease font size"
          >
            <Text style={styles.fontButton}>A−</Text>
          </Pressable>
          <Pressable
            onPress={() => changeFontScale(10)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Increase font size"
          >
            <Text style={styles.fontButton}>A+</Text>
          </Pressable>
        </View>
        {isSession ? (
          <Text style={[styles.timer, paused && styles.timerPaused]}>
            {blockedCount > 0 ? `${blockedCount} blocked · ` : ''}
            {formatClock(remaining)}
          </Text>
        ) : null}
      </View>

      {listening ? (
        <NarrationBar
          state={speech}
          settings={speechSettings}
          controls={controls}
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
          />
        ) : (book?.format ?? 'epub') === 'txt' ? (
          <TextReader
            fileUri={fileUri}
            fontScale={fontScale}
            initialPercent={initialPercent}
            onLocation={handleLocation}
            narration={host}
          />
        ) : (
          <EpubReader
            bookId={id}
            fileUri={fileUri}
            initialLocation={initialLocation}
            fontScale={fontScale}
            onLocation={handleLocation}
            narration={host}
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
            onPress={() => setLockedIn(true)}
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

      {finished ? (
        <View style={styles.overlay}>
          <Text style={styles.overlayKicker}>SESSION COMPLETE</Text>
          <Text style={styles.overlayTitle}>{sessionMinutes} minutes of reading</Text>
          <Text style={styles.overlayBody}>
            {interruptions === 0
              ? 'Zero interruptions. Beautiful.'
              : `${interruptions} interruption${interruptions === 1 ? '' : 's'} - still finished.`}
          </Text>
          <Pressable style={styles.primaryButton} onPress={handleBack}>
            <Text style={styles.primaryButtonText}>Back to shelf</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 10,
    backgroundColor: colors.bg,
    gap: 12,
  },
  backButton: { width: 28 },
  backIcon: { color: colors.text, fontSize: 30, lineHeight: 32, marginTop: -4 },
  title: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  timer: { color: colors.accent, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  timerPaused: { color: colors.danger },
  fontControls: { flexDirection: 'row', gap: 14 },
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
  loadingText: { color: colors.muted, fontSize: 13 },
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
  overlayTitle: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 10,
  },
  overlayBody: {
    color: colors.muted,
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
