import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AccessibilityInfo, Animated, Easing, Image, StyleSheet, View } from 'react-native';

import { Text } from '@/components/Type';
import { BookCover, SERIF } from '@/components/BookCover';
import { flightPath, type Rect } from '@/lib/shelfCore';
import { useTheme } from '@/lib/theme';

/**
 * The book-opening moment: a cover lifts off the shelf, the room dims to its
 * colours, and it opens onto the page. Closing plays it backwards. It draws
 * above the navigator, so it can bridge the two screens. The desktop twin is
 * desktop/renderer/flight.js.
 */
export type FlyingBook = {
  id: string;
  title: string;
  author: string;
  color: string;
  uri?: string;
};

type Landing = { key: string; rect: Rect } | null;

type Flight = {
  /** The shelf cover that is in the air, and so missing from its place. */
  airborne: string | null;
  open: (book: FlyingBook, key: string, rect: Rect | null, navigate: () => void) => void;
  close: (bookId: string, leave: () => void) => void;
  /** The reader has something to show. */
  ready: () => void;
  /** Id of the book looking for its place on the shelf. */
  waiting: () => string | null;
  land: (landing: Landing) => void;
};

const FlightContext = createContext<Flight>({
  airborne: null,
  open: (_book, _key, _rect, navigate) => navigate(),
  close: (_id, leave) => leave(),
  ready: () => {},
  waiting: () => null,
  land: () => {},
});

export const useBookFlight = () => useContext(FlightContext);

const LIFT = Easing.bezier(0.3, 0, 0.2, 1);
const OPEN = Easing.bezier(0.5, 0, 0.15, 1);
const STOPS = [0, 1, 2]; // on the shelf, in hand, open
const SLOW_BOOK_MS = 6000;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

const animate = (value: Animated.Value, toValue: number, duration: number, easing = LIFT) =>
  new Promise<void>((resolve) => {
    Animated.timing(value, { toValue, duration, easing, useNativeDriver: true }).start(() =>
      resolve()
    );
  });

export function BookFlightProvider({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const [scene, setScene] = useState<{ book: FlyingBook; path: ReturnType<typeof flightPath> } | null>(
    null
  );
  const [sheetVisible, setSheetVisible] = useState(false);
  const [airborne, setAirborne] = useState<string | null>(null);
  const [stage] = useState(() => new Animated.Value(0));
  const [veil] = useState(() => new Animated.Value(1));
  const [sheet] = useState(() => new Animated.Value(0));
  const [words] = useState(() => new Animated.Value(0));

  const size = useRef({ width: 0, height: 0 });
  const calm = useRef(false);
  const busy = useRef(false);
  const opened = useRef<FlyingBook | null>(null);
  const awaiting = useRef<string | null>(null);
  const onReady = useRef<(() => void) | null>(null);
  const onLand = useRef<((landing: Landing) => void) | null>(null);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      calm.current = enabled;
    });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      calm.current = enabled;
    });
    return () => subscription.remove();
  }, []);

  const open = useCallback(
    async (book: FlyingBook, key: string, rect: Rect | null, navigate: () => void) => {
      if (busy.current) return;
      if (calm.current || !rect?.width || !size.current.width) {
        opened.current = null;
        navigate();
        return;
      }
      busy.current = true;
      opened.current = book;
      stage.setValue(0);
      veil.setValue(1);
      words.setValue(0);
      setScene({ book, path: flightPath(rect, size.current) });
      await nextFrame();
      setAirborne(key);
      await animate(stage, 1, 400);
      const ready = new Promise<void>((resolve) => {
        onReady.current = resolve;
      });
      navigate();
      await animate(stage, 2, 560, OPEN);
      // Slow books show their title page meanwhile.
      Animated.timing(words, {
        toValue: 1,
        delay: 250,
        duration: 400,
        useNativeDriver: true,
      }).start();
      await Promise.race([ready, pause(SLOW_BOOK_MS)]);
      onReady.current = null;
      await animate(veil, 0, 240);
      setScene(null);
      setAirborne(null);
      busy.current = false;
    },
    [stage, veil, words]
  );

  const close = useCallback(
    async (bookId: string, leave: () => void) => {
      if (busy.current) return;
      const book = opened.current;
      if (calm.current || book?.id !== bookId) {
        leave();
        return;
      }
      busy.current = true;
      sheet.setValue(0);
      setSheetVisible(true);
      await animate(sheet, 1, 130);
      const landing = new Promise<Landing>((resolve) => {
        onLand.current = resolve;
      });
      awaiting.current = bookId;
      leave();
      const place = await Promise.race([landing, pause(900).then(() => null)]);
      awaiting.current = null;
      onLand.current = null;
      if (place) {
        stage.setValue(2);
        veil.setValue(1);
        words.setValue(0);
        setScene({ book, path: flightPath(place.rect, size.current) });
        setAirborne(place.key);
        await nextFrame();
        setSheetVisible(false);
        await animate(stage, 1, 400, OPEN);
        await animate(stage, 0, 380);
        setAirborne(null);
        await nextFrame();
        setScene(null);
      } else {
        await animate(sheet, 0, 260);
        setSheetVisible(false);
      }
      busy.current = false;
    },
    [sheet, stage, veil, words]
  );

  const ready = useCallback(() => onReady.current?.(), []);
  const waiting = useCallback(() => awaiting.current, []);
  const land = useCallback((landing: Landing) => onLand.current?.(landing), []);

  const value = useMemo(
    () => ({ airborne, open, close, ready, waiting, land }),
    [airborne, open, close, ready, waiting, land]
  );

  const at = (outputRange: number[]) => stage.interpolate({ inputRange: STOPS, outputRange });

  return (
    <FlightContext.Provider value={value}>
      <View
        style={styles.fill}
        onLayout={(event) => {
          size.current = event.nativeEvent.layout;
        }}
      >
        {children}
        {scene ? (
          <Animated.View
            style={[StyleSheet.absoluteFill, styles.clip, { opacity: veil }]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: scene.book.color, opacity: at([0, 1, 1]) },
              ]}
            >
              {scene.book.uri ? (
                <Image
                  source={{ uri: scene.book.uri }}
                  style={styles.glow}
                  blurRadius={40}
                  resizeMode="cover"
                />
              ) : null}
              <View style={[StyleSheet.absoluteFill, styles.dusk]} />
            </Animated.View>
            <Animated.View
              style={[
                styles.hinged,
                {
                  width: scene.path.width,
                  height: scene.path.height,
                  backgroundColor: colors.paper,
                  // Its square corners must not show behind the closed cover.
                  opacity: stage.interpolate({
                    inputRange: [0, 1, 1.02, 2],
                    outputRange: [0, 0, 1, 1],
                  }),
                  transform: [
                    { translateX: at([scene.path.shelf.x, scene.path.centre.x, 0]) },
                    { translateY: at([scene.path.shelf.y, scene.path.centre.y, scene.path.open.y]) },
                    { scaleX: at([scene.path.shelf.scale, 1, scene.path.open.pageScaleX]) },
                    { scaleY: at([scene.path.shelf.scale, 1, scene.path.open.pageScaleY]) },
                  ],
                },
              ]}
            />
            <Animated.View style={[StyleSheet.absoluteFill, styles.words, { opacity: words }]}>
              <Text style={[styles.title, { color: colors.ink }]}>{scene.book.title}</Text>
              <Text style={{ color: colors.muted }}>{scene.book.author}</Text>
            </Animated.View>
            <Animated.View
              style={[
                styles.hinged,
                styles.shadow,
                {
                  // Past edge-on there is nothing left to see.
                  opacity: stage.interpolate({
                    inputRange: [0, 1.8, 1.87, 2],
                    outputRange: [1, 1, 0, 0],
                  }),
                  transform: [
                    { translateX: at([scene.path.shelf.x, scene.path.centre.x, 0]) },
                    { translateY: at([scene.path.shelf.y, scene.path.centre.y, scene.path.open.y]) },
                    { perspective: 2000 },
                    { scale: at([scene.path.shelf.scale, 1, scene.path.open.scale]) },
                    {
                      rotateY: stage.interpolate({
                        inputRange: STOPS,
                        outputRange: ['0deg', '0deg', '-104deg'],
                      }),
                    },
                  ],
                },
              ]}
            >
              <BookCover
                title={scene.book.title}
                author={scene.book.author}
                color={scene.book.color}
                uri={scene.book.uri}
                width={scene.path.width}
                height={scene.path.height}
              />
            </Animated.View>
          </Animated.View>
        ) : null}
        {sheetVisible ? (
          <Animated.View
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.paper, opacity: sheet }]}
          />
        ) : null}
      </View>
    </FlightContext.Provider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  clip: { overflow: 'hidden' },
  glow: { position: 'absolute', top: '-12%', left: '-12%', width: '124%', height: '124%' },
  dusk: { backgroundColor: 'rgba(12, 9, 6, 0.62)' },
  hinged: { position: 'absolute', left: 0, top: 0, transformOrigin: 'left center' },
  shadow: { boxShadow: '0 24px 60px rgba(0, 0, 0, 0.45)' },
  words: { alignItems: 'center', justifyContent: 'center', padding: 40, gap: 12 },
  title: { fontFamily: SERIF, fontSize: 30, lineHeight: 38, textAlign: 'center' },
});
