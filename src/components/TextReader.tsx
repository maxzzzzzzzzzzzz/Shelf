import { File } from 'expo-file-system';
import { useEffect, useMemo, useRef, useState } from 'react';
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

import { excerptAround, findMatches } from '@/lib/search';
import { useTheme, type Palette } from '@/lib/theme';
import type { ReaderLocation } from '@/lib/types';

type Props = {
  fileUri: string;
  fontScale: number;
  initialPercent?: number | null;
  onLocation?: (location: ReaderLocation) => void;
};

export function TextReader({ fileUri, fontScale, initialPercent, onLocation }: Props) {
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
  const lineOffsets = useRef<number[]>([]);
  const linePositions = useRef<{ y: number }[]>([]);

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

  // The text layout gives every rendered line: map character offsets to lines
  // once, then a match can be scrolled to its actual line instead of a guess.
  const captureLines = (lines: { text?: string; y: number }[]) => {
    const source = content ?? '';
    const offsets: number[] = [];
    const positions: { y: number }[] = [];
    let cursor = 0;
    for (const line of lines) {
      offsets.push(cursor);
      positions.push({ y: line.y });
      const text = (line.text ?? '').trimEnd();
      if (!text) continue;
      const found = source.indexOf(text, cursor);
      cursor = found >= 0 ? found + text.length : cursor + (line.text ?? '').length;
    }
    lineOffsets.current = offsets;
    linePositions.current = positions;
  };

  const offsetForCharacter = (charIndex: number): number => {
    const offsets = lineOffsets.current;
    const positions = linePositions.current;
    if (offsets.length === 0 || positions.length === 0) {
      // No line layout (e.g. web): fall back to a proportional estimate.
      const total = (content ?? '').length;
      return total ? (charIndex / total) * maxScroll() : 0;
    }
    let low = 0;
    let high = offsets.length - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (offsets[mid] <= charIndex) low = mid;
      else high = mid - 1;
    }
    // 22 is the content padding above the text; leave a little context above.
    return Math.max(0, 22 + positions[low].y - 40);
  };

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

  const scale = fontScale / 100;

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
      onScroll={(event) => reportLocation(event.nativeEvent.contentOffset.y)}
      onContentSizeChange={(_, height) => {
        contentHeight.current = height;
        maybeRestore();
      }}
      onLayout={(event) => {
        viewportHeight.current = event.nativeEvent.layout.height;
        maybeRestore();
      }}
    >
      <Text
        style={[styles.text, { fontSize: 17 * scale, lineHeight: 27 * scale }]}
        onTextLayout={(event) => captureLines(event.nativeEvent.lines)}
      >
        {content}
      </Text>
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
