import { File } from 'expo-file-system';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
} from 'react-native';

import { blocksFromPlainText, type Mark, type NarrationSource } from '@/lib/narration';
import { excerptAround, findMatches } from '@/lib/search';
import { TextLayout, splitSegments, type TextSegment } from '@/lib/textSegments';
import { useTheme, type Palette } from '@/lib/theme';
import type { ReaderLocation } from '@/lib/types';
import { NARRATION_WORD, type NarrationHost } from '@/lib/useNarration';

type Props = {
  fileUri: string;
  fontScale: number;
  initialPercent?: number | null;
  onLocation?: (location: ReaderLocation) => void;
  narration?: NarrationHost;
};

const HANDS_OFF_MS = 4000;

type SegmentProps = {
  segment: TextSegment;
  index: number;
  fontSize: number;
  mark: Mark | null;
  styles: ReturnType<typeof makeStyles>;
  layout: TextLayout;
};

/** One piece of the book. Only the piece being read aloud redraws. */
const Segment = memo(function Segment({
  segment,
  index,
  fontSize,
  mark,
  styles,
  layout,
}: SegmentProps) {
  const { start, text } = segment;
  const cut = (from: number, to: number) =>
    text.slice(Math.max(0, from - start), Math.max(0, to - start));
  return (
    <Text
      style={[styles.text, { fontSize, lineHeight: (fontSize * 27) / 17 }]}
      onLayout={({ nativeEvent }) =>
        layout.setBox(index, nativeEvent.layout.y, nativeEvent.layout.height)
      }
      onTextLayout={(event) => layout.setLines(index, event.nativeEvent.lines)}
    >
      {mark ? (
        <>
          {cut(start, mark.start)}
          <Text style={styles.sentence}>
            {cut(mark.start, mark.wordStart)}
            <Text style={styles.word}>{cut(mark.wordStart, mark.wordEnd)}</Text>
            {cut(mark.wordEnd, mark.end)}
          </Text>
          {cut(mark.end, start + text.length)}
        </>
      ) : (
        text
      )}
    </Text>
  );
});

export function TextReader({ fileUri, fontScale, initialPercent, onLocation, narration }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [matches, setMatches] = useState<number[]>([]);
  const [matchCursor, setMatchCursor] = useState(0);

  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const onLocationRef = useRef(onLocation);
  const contentHeight = useRef(0);
  const viewportHeight = useRef(0);
  const restored = useRef(false);
  const initialPercentRef = useRef(initialPercent ?? 0);
  const scrollY = useRef(0);
  const draggedAt = useRef(0);
  const [mark, setMark] = useState<Mark | null>(null);
  const segments = useMemo(() => splitSegments(content ?? ''), [content]);
  const layout = useMemo(() => new TextLayout(segments), [segments]);

  useEffect(() => {
    onLocationRef.current = onLocation;
  }, [onLocation]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const text =
          Platform.OS === 'web'
            ? await (await fetch(fileUri)).text()
            : await new File(fileUri).text();
        if (!cancelled) setContent(text);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Could not open this document.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fileUri]);

  const maxScroll = () => Math.max(1, contentHeight.current - viewportHeight.current);

  const reportLocation = (offsetY: number) => {
    const percent = Math.min(1, Math.max(0, offsetY / maxScroll()));
    onLocationRef.current?.({ cfi: String(Math.round(offsetY)), percent });
  };

  // The saved position can only be applied once both heights are known.
  const maybeRestore = () => {
    if (restored.current || contentHeight.current <= 0 || viewportHeight.current <= 0) return;
    restored.current = true;
    const offset = initialPercentRef.current * maxScroll();
    if (offset > 0) scrollRef.current?.scrollTo({ y: offset, animated: false });
    reportLocation(offset);
  };

  const jumpToMatch = (list: number[], cursor: number) => {
    if (cursor < 0 || cursor >= list.length) return;
    scrollRef.current?.scrollTo({ y: offsetForCharacter(list[cursor]), animated: true });
  };

  // Leave a little context above.
  const offsetForCharacter = (charIndex: number) => Math.max(0, layout.topOf(charIndex) - 40);

  useEffect(() => {
    if (!narration || content === null) return;
    const source: NarrationSource = {
      quiet: true,
      load: async (where) =>
        where === 'next'
          ? null
          : { key: 'text', from: layout.characterAt(scrollY.current), blocks: blocksFromPlainText(content) },
      mark(next) {
        setMark(next);
        if (!next || Date.now() - draggedAt.current < HANDS_OFF_MS) return;
        const top = layout.topOf(next.wordStart);
        const view = viewportHeight.current;
        if (top < scrollY.current || top > scrollY.current + view * 0.75) {
          const target = Math.max(0, top - view * 0.25);
          scrollY.current = target;
          scrollRef.current?.scrollTo({ y: target, animated: true });
        }
      },
    };
    return narration.attach(source);
  }, [narration, content, layout]);

  const runSearch = (value: string) => {
    setSearchText(value);
    const found = findMatches(content ?? '', value);
    setMatches(found);
    setMatchCursor(0);
    if (found.length > 0) jumpToMatch(found, 0);
  };

  const stepMatch = (delta: number) => {
    if (matches.length === 0) return;
    const next = (matchCursor + delta + matches.length) % matches.length;
    setMatchCursor(next);
    jumpToMatch(matches, next);
  };

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>{error}</Text>
      </View>
    );
  }

  if (content === null) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  const fontSize = (17 * fontScale) / 100;
  const markFor = ({ start, text }: TextSegment) =>
    mark && mark.start < start + text.length && mark.end > start ? mark : null;

  return (
    <View style={styles.container}>
      {searchOpen ? (
        <>
          <View style={styles.searchRow}>
            <TextInput
              style={styles.searchInput}
              value={searchText}
              onChangeText={runSearch}
              placeholder="Search this book"
              placeholderTextColor={colors.muted}
              autoFocus
              autoCorrect={false}
              accessibilityLabel="Search this book"
            />
            <Text style={styles.searchCount}>
              {matches.length > 0
                ? `${matchCursor + 1}/${matches.length}`
                : searchText.trim()
                  ? '0'
                  : ''}
            </Text>
            <Pressable
              onPress={() => stepMatch(-1)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Previous match"
            >
              <Text style={styles.searchStep}>‹</Text>
            </Pressable>
            <Pressable
              onPress={() => stepMatch(1)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Next match"
            >
              <Text style={styles.searchStep}>›</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setSearchOpen(false);
                setSearchText('');
                setMatches([]);
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close search"
            >
              <Text style={styles.searchClose}>✕</Text>
            </Pressable>
          </View>
          {matches.length > 0 ? (
            <Text style={styles.searchExcerpt} numberOfLines={1}>
              {excerptAround(
                content ?? '',
                matches[matchCursor] ?? 0,
                searchText.trim().length
              )}
            </Text>
          ) : null}
        </>
      ) : (
        <Pressable
          style={styles.searchToggle}
          onPress={() => setSearchOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Search this book"
        >
          <Text style={styles.searchToggleText}>⌕ Search</Text>
        </Pressable>
      )}
      <ScrollView
      ref={scrollRef}
      style={styles.scroll}
      contentContainerStyle={styles.content}
      scrollEventThrottle={250}
      onScroll={(event) => {
        scrollY.current = event.nativeEvent.contentOffset.y;
        reportLocation(scrollY.current);
      }}
      onScrollBeginDrag={() => {
        draggedAt.current = Date.now();
      }}
      onScrollEndDrag={() => {
        draggedAt.current = Date.now();
      }}
      onContentSizeChange={(_, height) => {
        contentHeight.current = height;
        maybeRestore();
      }}
      onLayout={(event) => {
        viewportHeight.current = event.nativeEvent.layout.height;
        maybeRestore();
      }}
    >
      {segments.map((segment, index) => (
        <Segment
          key={segment.start}
          segment={segment}
          index={index}
          fontSize={fontSize}
          mark={markFor(segment)}
          styles={styles}
          layout={layout}
        />
      ))}
      </ScrollView>
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.paper },
    scroll: { flex: 1, backgroundColor: colors.paper },
    content: { padding: 22, paddingBottom: 80 },
    text: {
      color: colors.ink,
      fontFamily: Platform.OS === 'ios' ? 'Georgia' : 'serif',
    },
    sentence: { backgroundColor: colors.accentSoft },
    word: { backgroundColor: NARRATION_WORD.background, color: NARRATION_WORD.text },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.paper,
      padding: 24,
    },
    errorText: { color: colors.danger, textAlign: 'center', fontSize: 14 },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 8,
      backgroundColor: colors.card,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    searchInput: {
      flex: 1,
      backgroundColor: colors.cardAlt,
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 7,
      color: colors.text,
      fontSize: 13,
    },
    searchCount: {
      color: colors.muted,
      fontSize: 11,
      minWidth: 34,
      textAlign: 'center',
      fontVariant: ['tabular-nums'],
    },
    searchStep: { color: colors.text, fontSize: 20, paddingHorizontal: 4 },
    searchClose: { color: colors.muted, fontSize: 14, paddingHorizontal: 4 },
    searchExcerpt: {
      color: colors.muted,
      fontSize: 11,
      lineHeight: 15,
      paddingHorizontal: 12,
      paddingBottom: 6,
      backgroundColor: colors.card,
    },
    searchToggle: { alignSelf: 'flex-end', paddingHorizontal: 12, paddingVertical: 6 },
    searchToggleText: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  });
