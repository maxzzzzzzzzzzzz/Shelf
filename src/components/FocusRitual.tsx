import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';

import { SANS, Text } from '@/components/Type';
import { coverColor, SERIF } from '@/components/BookCover';
import { BREATH, type sessionSummary } from '@/lib/shelfCore';

/**
 * The focus ritual: one breath while the lights dim, and a quiet look back at
 * the end. The desktop twin is desktop/renderer/ritual.js.
 */

const CREAM = '#f7efe0';
const LAMP = '#e9b768';
const BREATHE = Easing.bezier(0.45, 0, 0.55, 1);
const RISE = Easing.bezier(0.3, 0, 0.2, 1);

const reducedMotion = () => AccessibilityInfo.isReduceMotionEnabled().catch(() => false);

export function Breath({ message, onDone }: { message: string; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const [word, setWord] = useState('');
  const [room] = useState(() => new Animated.Value(0));
  const [light] = useState(() => new Animated.Value(0.5));
  const [text] = useState(() => new Animated.Value(0));
  const onDoneRef = useRef(onDone);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms);
      });
    const to = (value: Animated.Value, toValue: number, duration: number, easing = RISE) =>
      Animated.timing(value, { toValue, duration, easing, useNativeDriver: true }).start();

    (async () => {
      const calm = await reducedMotion();
      if (!active) return;
      const say = (next: string) => {
        setWord(next);
        AccessibilityInfo.announceForAccessibility(next);
        text.setValue(calm ? 1 : 0);
        if (!calm) to(text, 1, 700);
      };
      if (calm) room.setValue(1);
      else to(room, 1, BREATH.dim);
      await wait(BREATH.dim);
      if (!active) return;
      say('Breathe in');
      if (!calm) to(light, 1, BREATH.inhale, BREATHE);
      await wait(BREATH.inhale);
      if (!active) return;
      say('Breathe out');
      if (!calm) to(light, 0.5, BREATH.exhale, BREATHE);
      await wait(BREATH.exhale);
      if (!active) return;
      if (!calm) {
        to(room, 0, BREATH.lift);
        await wait(BREATH.lift);
      }
      if (active) onDoneRef.current();
    })();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [room, light, text]);

  return (
    <Animated.View style={[styles.screen, styles.breath, { opacity: room }]} accessibilityViewIsModal>
      <StatusBar style="light" />
      <Animated.View style={{ transform: [{ scale: light }] }}>
        <Svg width={260} height={260}>
          <Defs>
            <RadialGradient id="lamp" cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={LAMP} stopOpacity={0.85} />
              <Stop offset="0.6" stopColor={LAMP} stopOpacity={0.28} />
              <Stop offset="1" stopColor={LAMP} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={130} cy={130} r={130} fill="url(#lamp)" />
        </Svg>
      </Animated.View>
      <Animated.Text style={[styles.word, { opacity: text }]}>{word || ' '}</Animated.Text>
      <Text style={styles.message}>{message}</Text>
      <Pressable
        style={[styles.quiet, styles.skip, { bottom: insets.bottom + 24 }]}
        onPress={onDone}
        accessibilityRole="button"
        accessibilityLabel="Skip the breath"
      >
        <Text style={styles.quietText}>Skip</Text>
      </Pressable>
    </Animated.View>
  );
}

type EndProps = {
  book: { id: string; title: string };
  coverUri?: string;
  summary: ReturnType<typeof sessionSummary>;
  onLeave: () => void;
  onKeepReading: () => void;
};

export function SessionEnd({ book, coverUri, summary, onLeave, onKeepReading }: EndProps) {
  const insets = useSafeAreaInsets();
  const [room] = useState(() => new Animated.Value(0));
  const [parts] = useState(() => [0, 1, 2, 3].map(() => new Animated.Value(0)));

  useEffect(() => {
    let active = true;
    reducedMotion().then((calm) => {
      if (!active) return;
      if (calm) {
        [room, ...parts].forEach((value) => value.setValue(1));
        return;
      }
      const show = (value: Animated.Value, duration: number, delay = 0) =>
        Animated.timing(value, { toValue: 1, duration, delay, easing: RISE, useNativeDriver: true });
      Animated.parallel([
        show(room, 800),
        ...parts.map((part, i) => show(part, 900, 500 + i * 260)),
      ]).start();
    });
    return () => {
      active = false;
    };
  }, [room, parts]);

  const rise = (i: number) => ({
    opacity: parts[i],
    transform: [{ translateY: parts[i].interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
  });

  return (
    <Animated.View style={[styles.screen, { opacity: room }]} accessibilityViewIsModal>
      <StatusBar style="light" />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: coverColor(book.id) }]}>
        {coverUri ? (
          <Image
            source={{ uri: coverUri }}
            style={StyleSheet.absoluteFill}
            blurRadius={40}
            resizeMode="cover"
          />
        ) : null}
        <View style={[StyleSheet.absoluteFill, styles.dusk]} />
      </View>
      <ScrollView
        style={StyleSheet.absoluteFill}
        contentContainerStyle={[
          styles.card,
          { paddingTop: insets.top + 32, paddingBottom: insets.bottom + 32 },
        ]}
      >
        <Animated.View style={rise(0)}>
          <Text style={styles.title} accessibilityRole="header">
            {summary.title}
          </Text>
          <Text style={styles.book}>{book.title}</Text>
        </Animated.View>
        {summary.facts.length ? (
          <Animated.Text style={[styles.facts, rise(1)]}>{summary.facts.join('  ·  ')}</Animated.Text>
        ) : null}
        {summary.quote ? (
          <Animated.Text style={[styles.quote, rise(2)]}>“{summary.quote}”</Animated.Text>
        ) : null}
        <Animated.View style={[styles.actions, rise(3)]}>
          <Pressable style={styles.primary} onPress={onLeave} accessibilityRole="button">
            <Text style={styles.primaryText}>Back to the shelf</Text>
          </Pressable>
          <Pressable style={styles.quiet} onPress={onKeepReading} accessibilityRole="button">
            <Text style={styles.quietText}>Keep reading</Text>
          </Pressable>
        </Animated.View>
      </ScrollView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  screen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  breath: { backgroundColor: 'rgba(14, 10, 6, 0.975)' },
  word: { marginTop: 34, color: CREAM, fontFamily: SERIF, fontSize: 26, lineHeight: 34 },
  message: {
    marginTop: 14,
    paddingHorizontal: 32,
    maxWidth: 440,
    color: CREAM,
    opacity: 0.65,
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
  },
  skip: { position: 'absolute' },
  quiet: { minHeight: 48, paddingHorizontal: 24, alignItems: 'center', justifyContent: 'center' },
  quietText: { color: CREAM, opacity: 0.75, fontSize: 15 },
  dusk: { backgroundColor: 'rgba(12, 9, 6, 0.8)' },
  card: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  title: { color: CREAM, fontFamily: SERIF, fontSize: 36, lineHeight: 44, textAlign: 'center' },
  book: { marginTop: 10, color: CREAM, opacity: 0.75, fontSize: 15, textAlign: 'center' },
  facts: { marginTop: 24, fontFamily: SANS, color: LAMP, fontSize: 15, lineHeight: 23, textAlign: 'center' },
  quote: {
    marginTop: 36,
    maxWidth: 520,
    color: CREAM,
    fontFamily: SERIF,
    fontStyle: 'italic',
    fontSize: 19,
    lineHeight: 30,
    textAlign: 'center',
  },
  actions: { marginTop: 48, alignItems: 'center', gap: 6 },
  primary: {
    minHeight: 50,
    paddingHorizontal: 30,
    borderRadius: 25,
    backgroundColor: CREAM,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { color: '#2b2118', fontSize: 16, fontWeight: '600' },
});
