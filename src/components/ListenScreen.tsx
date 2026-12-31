import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Easing,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { Text } from '@/components/Type';
import { BookCover, coverColor, SERIF } from '@/components/BookCover';
import { Icon } from '@/components/Icon';
import {
  RATES,
  SLEEP_MINUTES,
  VOICES,
  lineParts,
  sleepLabel,
  voiceCharacter,
  voiceName,
  type Line,
  type NarrationSettings,
  type NarrationState,
  type SleepChoice,
  type SleepTimer,
} from '@/lib/narration';
import type { NarrationControls, Preview, SpokenStore } from '@/lib/useNarration';

type Props = {
  book: { id: string; title: string; author: string };
  coverUri?: string;
  state: NarrationState;
  settings: NarrationSettings;
  sleep: SleepTimer | null;
  preview: Preview;
  spoken: SpokenStore;
  controls: NarrationControls;
  /** The book tells us where chapters end. */
  chapters: boolean;
  /** Time left in the focus session. */
  clock?: string;
  onClose: () => void;
};

// Always a dim room, in both themes: the light comes from the cover.
const CREAM = '#f7efe0';
const LAMP = '#e9b768';
const DARK = '#17110b';
const GLIDE = Easing.bezier(0.3, 0, 0.2, 1);

/**
 * The listening screen: the cover in its own light, the words moving with the
 * voice, and the player. It lies over the reader, which keeps highlighting and
 * turning pages underneath. The desktop twin is desktop/renderer/listen.js.
 */
export function ListenScreen(props: Props) {
  const { book, coverUri, state, settings, sleep, preview, spoken, controls, chapters, clock, onClose } =
    props;
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [sheet, setSheet] = useState<'voice' | 'rate' | 'sleep' | null>(null);
  const [calm, setCalm] = useState(true);
  const [arrival] = useState(() => new Animated.Value(0));
  const [drift] = useState(() => new Animated.Value(0));

  const speaking = state.status === 'playing';
  const busy = speaking || state.status === 'loading';
  const color = coverColor(book.id);
  const wide = width >= 720;
  const coverHeight = wide ? Math.min(height * 0.42, 420) : Math.min(height * 0.25, 230);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduced) => {
        if (!active) return;
        setCalm(reduced);
        if (reduced) arrival.setValue(1);
        else {
          Animated.timing(arrival, {
            toValue: 1,
            duration: 460,
            easing: GLIDE,
            useNativeDriver: true,
          }).start();
        }
      });
    return () => {
      active = false;
    };
  }, [arrival]);

  // The light wanders slowly while the voice is speaking.
  useEffect(() => {
    if (calm || !speaking) return;
    const leg = (toValue: number) =>
      Animated.timing(drift, {
        toValue,
        duration: 24000,
        easing: Easing.inOut(Easing.sin),
        useNativeDriver: true,
      });
    const loop = Animated.loop(Animated.sequence([leg(1), leg(0)]));
    loop.start();
    return () => loop.stop();
  }, [calm, speaking, drift]);

  const closeSheet = useCallback(() => {
    controls.stopPreview();
    setSheet(null);
  }, [controls]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (sheet) closeSheet();
      else onClose();
      return true;
    });
    return () => subscription.remove();
  }, [sheet, closeSheet, onClose]);

  const toggle = () => {
    if (busy) controls.pause();
    else if (state.status === 'paused') controls.resume();
    else controls.start();
  };

  const status = preview.error ?? state.error ?? (state.status === 'loading' ? 'Preparing voice…' : ' ');

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.screen, { opacity: arrival }]} accessibilityViewIsModal>
      <StatusBar style="light" />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: color }]}>
        {coverUri ? (
          <Animated.View
            style={[
              styles.glow,
              {
                transform: [
                  { translateX: drift.interpolate({ inputRange: [0, 1], outputRange: [-14, 18] }) },
                  { scale: drift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.16] }) },
                ],
              },
            ]}
          >
            <Image source={{ uri: coverUri }} style={StyleSheet.absoluteFill} blurRadius={40} resizeMode="cover" />
          </Animated.View>
        ) : null}
        <View style={[StyleSheet.absoluteFill, styles.dusk]} />
      </View>

      <Animated.View
        style={[
          styles.fill,
          {
            paddingTop: insets.top + 10,
            paddingBottom: insets.bottom + 14,
            transform: [{ translateY: arrival.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }],
          },
        ]}
      >
        <View style={styles.top}>
          <Pill label="Back to the page" icon="down" onPress={onClose} />
          {clock ? <Text style={styles.clock}>{clock}</Text> : null}
        </View>

        <View style={[styles.fill, wide && styles.wide]}>
          <View style={[styles.book, wide && styles.bookWide]}>
            <View style={styles.shadow}>
              <BookCover
                title={book.title}
                author={book.author}
                color={color}
                uri={coverUri}
                width={(coverHeight * 2) / 3}
                height={coverHeight}
              />
            </View>
            <Text style={styles.title} numberOfLines={2} accessibilityRole="header">
              {book.title}
            </Text>
            <Text style={styles.author} numberOfLines={1}>
              {book.author}
            </Text>
          </View>
          <MovingText spoken={spoken} calm={calm} size={wide ? 27 : 23} />
          <Shade />
        </View>

        <View style={[styles.deck, { marginBottom: -insets.bottom - 14, paddingBottom: insets.bottom + 14 }]}>
          <Text style={styles.status} accessibilityLiveRegion="polite" numberOfLines={2}>
            {status}
          </Text>
          <View style={styles.main}>
            <Pressable
              style={styles.step}
              onPress={() => controls.skip(-1)}
              accessibilityRole="button"
              accessibilityLabel="Previous sentence"
            >
              <Icon name="back" color={CREAM} size={28} />
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.play, pressed && styles.pressed]}
              onPress={toggle}
              accessibilityRole="button"
              accessibilityLabel={busy ? 'Pause' : 'Play'}
            >
              <Icon name={busy ? 'pause' : 'play'} color="#2b2118" size={34} />
            </Pressable>
            <Pressable
              style={styles.step}
              onPress={() => controls.skip(1)}
              accessibilityRole="button"
              accessibilityLabel="Next sentence"
            >
              <Icon name="forward" color={CREAM} size={28} />
            </Pressable>
          </View>
          <View style={styles.options}>
            <Pill
              icon="voice"
              label={`AI voice · ${voiceName(settings.voice)}`}
              onPress={() => setSheet('voice')}
            />
            <Pill label={`${settings.rate}×`} hint="Speed" onPress={() => setSheet('rate')} />
            <Pill
              icon="moon"
              lit={Boolean(sleep)}
              label={sleep ? sleepLabel(sleep) : 'Sleep'}
              hint="Sleep timer"
              onPress={() => setSheet('sleep')}
            />
          </View>
        </View>
      </Animated.View>

      {sheet ? (
        <View style={StyleSheet.absoluteFill}>
          <Pressable
            style={[StyleSheet.absoluteFill, styles.backdrop]}
            onPress={closeSheet}
            accessibilityRole="button"
            accessibilityLabel="Close"
          />
          <View style={[styles.sheet, { paddingBottom: insets.bottom + 14, maxHeight: height * 0.75 }]}>
            <Text style={styles.sheetTitle} accessibilityRole="header">
              {{ voice: 'AI voices', rate: 'Speed', sleep: 'Sleep timer' }[sheet]}
            </Text>
            <ScrollView>
              {sheet === 'voice'
                ? VOICES.map((id) => (
                    <Choice
                      key={id}
                      label={voiceName(id)}
                      note={voiceCharacter(id)}
                      chosen={id === settings.voice}
                      onPress={() => {
                        closeSheet();
                        controls.change({ voice: id });
                      }}
                    >
                      <Pressable
                        style={[styles.hear, preview.voice === id && styles.hearOn]}
                        onPress={() => controls.preview(id)}
                        accessibilityRole="button"
                        accessibilityLabel={
                          preview.voice === id ? `Stop ${voiceName(id)}` : `Hear ${voiceName(id)}`
                        }
                      >
                        <Icon
                          name={preview.voice === id ? 'pause' : 'play'}
                          color={preview.voice === id ? LAMP : CREAM}
                          size={18}
                        />
                      </Pressable>
                    </Choice>
                  ))
                : sheet === 'rate'
                  ? RATES.map((rate) => (
                      <Choice
                        key={rate}
                        label={`${rate}×`}
                        note={rate === 1 ? 'Natural' : ''}
                        chosen={rate === settings.rate}
                        onPress={() => {
                          controls.change({ rate });
                          closeSheet();
                        }}
                      />
                    ))
                  : ([null, ...SLEEP_MINUTES, ...(chapters ? ['chapter' as const] : [])] as (
                      | SleepChoice
                      | null
                    )[]).map((choice) => (
                      <Choice
                        key={String(choice)}
                        label={
                          choice === null
                            ? 'Off'
                            : choice === 'chapter'
                              ? 'End of chapter'
                              : `${choice} minutes`
                        }
                        note=""
                        chosen={choice === (sleep?.choice ?? null)}
                        onPress={() => {
                          controls.setSleep(choice);
                          closeSheet();
                        }}
                      />
                    ))}
            </ScrollView>
          </View>
        </View>
      ) : null}
    </Animated.View>
  );
}

/** The text sinks into the dark of the player instead of being cut off. */
function Shade() {
  return (
    <View style={styles.shade} pointerEvents="none">
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={DARK} stopOpacity={0} />
            <Stop offset="1" stopColor={DARK} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#shade)" />
      </Svg>
    </View>
  );
}

function Pill(props: {
  label: string;
  hint?: string;
  icon?: 'down' | 'voice' | 'moon';
  lit?: boolean;
  onPress: () => void;
}) {
  const color = props.lit ? LAMP : CREAM;
  return (
    <Pressable
      style={({ pressed }) => [styles.pill, pressed && styles.pillPressed]}
      onPress={props.onPress}
      accessibilityRole="button"
      accessibilityLabel={props.hint ? `${props.hint}: ${props.label}` : props.label}
    >
      {props.icon ? <Icon name={props.icon} color={color} size={18} /> : null}
      <Text style={[styles.pillText, { color }]} numberOfLines={1}>
        {props.label}
      </Text>
    </Pressable>
  );
}

function Choice(props: {
  label: string;
  note: string;
  chosen: boolean;
  onPress: () => void;
  children?: ReactNode;
}) {
  return (
    <View style={styles.choiceRow}>
      {props.children}
      <Pressable
        style={({ pressed }) => [styles.choice, pressed && styles.pillPressed]}
        onPress={props.onPress}
        accessibilityRole="button"
        accessibilityState={{ selected: props.chosen }}
      >
        <Text style={[styles.choiceText, props.chosen && styles.lit]}>{props.label}</Text>
        <Text style={styles.choiceNote}>{props.note}</Text>
        {props.chosen ? <Icon name="check" color={LAMP} /> : null}
      </Pressable>
    </View>
  );
}

// ---------------------------------------------------------------- moving text

const KEEP_LINES = 60;

/**
 * Lines already read stay in the list, so nothing above the spoken line ever
 * changes height and the text can simply slide up.
 */
function mergeLines(shown: Line[], next: Line[]): Line[] {
  const at = shown.findIndex((line) => line.id === next[0].id);
  return at < 0 || at > KEEP_LINES ? next : [...shown.slice(0, at), ...next];
}

function MovingText({ spoken, calm, size }: { spoken: SpokenStore; calm: boolean; size: number }) {
  const text = useSyncExternalStore(spoken.subscribe, spoken.get, spoken.get);
  const [source, setSource] = useState<Line[] | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  if (text && text.lines !== source) {
    setSource(text.lines);
    setLines(mergeLines(lines, text.lines));
  }
  const currentId = text?.lines[text.current].id;
  const current = lines.findIndex((line) => line.id === currentId);

  const [slide] = useState(() => new Animated.Value(0));
  const places = useRef(new Map<string, { y: number; height: number }>());
  const room = useRef(0);
  const placed = useRef(false);

  const follow = useCallback(
    (id: string | undefined) => {
      const place = id ? places.current.get(id) : undefined;
      if (!place || !room.current) return;
      // A long line still has to fit under the anchor.
      const anchor = Math.max(8, Math.min(room.current * 0.26, room.current - place.height - 12));
      const toValue = anchor - place.y;
      if (calm || !placed.current) {
        slide.setValue(toValue);
        placed.current = true;
        return;
      }
      Animated.timing(slide, { toValue, duration: 620, easing: GLIDE, useNativeDriver: true }).start();
    },
    [calm, slide]
  );

  useEffect(() => follow(currentId), [follow, currentId]);

  return (
    // Hidden from screen readers: they would talk over the voice.
    <View
      style={styles.text}
      onLayout={(event) => {
        room.current = event.nativeEvent.layout.height;
        follow(currentId);
      }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
    >
      <Animated.View style={[styles.lines, { transform: [{ translateY: slide }] }]}>
        {text
          ? lines.map((line, i) => (
              <MovingLine
                key={line.id}
                line={line}
                distance={i - current}
                size={size}
                calm={calm}
                wordStart={i === current ? text.wordStart : 0}
                wordEnd={i === current ? text.wordEnd : 0}
                onPlace={(place) => {
                  places.current.set(line.id, place);
                  if (line.id === currentId) follow(line.id);
                }}
              />
            ))
          : null}
      </Animated.View>
    </View>
  );
}

function MovingLine(props: {
  line: Line;
  /** 0 is being spoken, 1 comes next, -1 was just said. */
  distance: number;
  size: number;
  calm: boolean;
  wordStart: number;
  wordEnd: number;
  onPlace: (place: { y: number; height: number }) => void;
}) {
  const { line, distance, size, calm, wordStart, wordEnd, onPlace } = props;
  const target = distance === 0 ? 1 : distance === -1 ? 0.22 : distance > 0 ? 0.38 : 0;
  const [opacity] = useState(() => new Animated.Value(target));
  useEffect(() => {
    if (calm) opacity.setValue(target);
    else Animated.timing(opacity, { toValue: target, duration: 520, useNativeDriver: true }).start();
  }, [calm, opacity, target]);

  const [said, word, coming] = lineParts(line, wordStart, wordEnd);
  return (
    <Animated.View style={[styles.line, { opacity }]} onLayout={(event) => onPlace(event.nativeEvent.layout)}>
      <Text style={[styles.lineText, { fontSize: size, lineHeight: size * 1.4 }]}>
        {said}
        <Text style={styles.lit}>{word}</Text>
        <Text style={distance === 0 ? styles.coming : styles.later}>{coming}</Text>
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  screen: { overflow: 'hidden' },
  glow: { position: 'absolute', top: '-15%', left: '-15%', width: '130%', height: '130%' },
  dusk: { backgroundColor: 'rgba(12, 9, 6, 0.6)' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  clock: { color: LAMP, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  wide: { flexDirection: 'row', paddingHorizontal: 32 },
  book: { alignItems: 'center', paddingHorizontal: 28, paddingTop: 18 },
  bookWide: { width: '42%', justifyContent: 'center' },
  shadow: { boxShadow: '0 24px 56px rgba(0, 0, 0, 0.5)', borderRadius: 6 },
  title: {
    color: CREAM,
    fontFamily: SERIF,
    fontSize: 20,
    lineHeight: 26,
    textAlign: 'center',
    marginTop: 18,
  },
  author: { color: CREAM, opacity: 0.75, fontSize: 14, marginTop: 4 },
  text: { flex: 1, overflow: 'hidden', marginHorizontal: 26, marginTop: 18 },
  lines: { position: 'absolute', left: 0, right: 0, top: 0 },
  line: { paddingBottom: 18 },
  lineText: { color: CREAM, fontFamily: SERIF },
  lit: { color: LAMP, fontFamily: SERIF },
  later: { fontFamily: SERIF },
  coming: { color: 'rgba(247, 239, 224, 0.7)', fontFamily: SERIF },
  status: { color: CREAM, opacity: 0.8, fontSize: 13, textAlign: 'center', marginVertical: 8, paddingHorizontal: 24 },
  shade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 72 },
  deck: { backgroundColor: DARK },
  main: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 26 },
  step: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  play: {
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: CREAM,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { transform: [{ scale: 0.95 }] },
  options: {
    flexDirection: 'row',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 20,
    paddingHorizontal: 12,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    paddingHorizontal: 15,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 246, 230, 0.12)',
  },
  pillPressed: { backgroundColor: 'rgba(255, 246, 230, 0.22)' },
  pillText: { fontSize: 14 },
  backdrop: { backgroundColor: 'rgba(0, 0, 0, 0.45)' },
  sheet: {
    position: 'absolute',
    bottom: 0,
    alignSelf: 'center',
    width: '100%',
    maxWidth: 520,
    backgroundColor: '#2a221a',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 20,
    paddingHorizontal: 12,
  },
  sheetTitle: { color: CREAM, fontFamily: SERIF, fontSize: 20, marginLeft: 12, marginBottom: 8 },
  choiceRow: { flexDirection: 'row', alignItems: 'center' },
  choice: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  choiceText: { color: CREAM, fontSize: 16 },
  choiceNote: { flex: 1, color: CREAM, opacity: 0.65, fontSize: 14 },
  hear: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  hearOn: { backgroundColor: 'rgba(255, 246, 230, 0.12)' },
});
