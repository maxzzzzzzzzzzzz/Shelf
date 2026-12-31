import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { Text } from '@/components/Type';
import { getAllBooks } from '@/lib/library';
import type { ReaderBookState } from '@/lib/readerHtml';
import { loadReaderStates, saveReaderState } from '@/lib/readerState';
import { useTheme, type Palette } from '@/lib/theme';
import type { Book } from '@/lib/types';

type Kind = 'highlights' | 'words';

const SEGMENTS: { value: Kind; label: string }[] = [
  { value: 'highlights', label: 'Highlights' },
  { value: 'words', label: 'Words' },
];

export default function NotesScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const [books, setBooks] = useState<Book[]>([]);
  const [states, setStates] = useState<Record<string, ReaderBookState>>({});
  const [kind, setKind] = useState<Kind>('highlights');

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        const allBooks = await getAllBooks();
        const allStates = await loadReaderStates(allBooks.map((book) => book.id));
        if (!active) return;
        setBooks(allBooks);
        setStates(allStates);
      })();
      return () => {
        active = false;
      };
    }, [])
  );

  const groups = books
    .map((book) => ({
      book,
      highlights: states[book.id]?.highlights ?? [],
      words: states[book.id]?.vocab ?? [],
    }))
    .filter((group) =>
      kind === 'highlights' ? group.highlights.length > 0 : group.words.length > 0
    );
  const total = groups.reduce(
    (sum, group) => sum + (kind === 'highlights' ? group.highlights.length : group.words.length),
    0
  );

  const updateState = async (bookId: string, next: ReaderBookState) => {
    setStates((current) => ({ ...current, [bookId]: next }));
    await saveReaderState(bookId, next);
  };

  const removeHighlight = (bookId: string, cfi: string) => {
    const state = states[bookId];
    if (!state) return;
    updateState(bookId, {
      ...state,
      highlights: state.highlights.filter((entry) => entry.cfi !== cfi),
    });
  };

  const removeWord = (bookId: string, word: string) => {
    const state = states[bookId];
    if (!state) return;
    updateState(bookId, {
      ...state,
      vocab: state.vocab.filter((entry) => entry.word !== word),
    });
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 48 },
      ]}
    >
      <Text style={styles.kicker}>NOTES</Text>
      <Text style={styles.heading}>Words worth keeping.</Text>

      <View style={styles.segmentRow}>
        {SEGMENTS.map((segment) => (
          <Pressable
            key={segment.value}
            onPress={() => setKind(segment.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: kind === segment.value }}
            style={[styles.segment, kind === segment.value && styles.segmentActive]}
          >
            <Text
              style={[styles.segmentText, kind === segment.value && styles.segmentTextActive]}
            >
              {segment.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {total === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>
            {kind === 'highlights' ? 'No highlights yet.' : 'No saved words yet.'}
          </Text>
          <Text style={styles.emptyBody}>
            While reading, select a passage and tap Highlight - or select a word and tap Define
            or Save word. Everything you keep shows up here.
          </Text>
        </View>
      ) : (
        groups.map(({ book, highlights, words }) => (
          <View key={book.id} style={styles.bookCard}>
            <Text style={styles.bookTitle} numberOfLines={1}>
              {book.title}
            </Text>
            {kind === 'highlights'
              ? highlights.map((entry) => (
                  <View key={entry.cfi} style={styles.itemRow}>
                    <Text style={styles.itemText} numberOfLines={3}>
                      {entry.text}
                    </Text>
                    <Pressable
                      onPress={() => removeHighlight(book.id, entry.cfi)}
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel="Remove highlight"
                    >
                      <Icon name="close" color={colors.muted} size={18} />
                    </Pressable>
                  </View>
                ))
              : words.map((entry, index) => (
                  <View key={`${entry.word}-${index}`} style={styles.itemRow}>
                    <View style={styles.itemTextWrap}>
                      <Text style={styles.wordTitle}>{entry.word}</Text>
                      {entry.definition ? (
                        <Text style={styles.itemText} numberOfLines={2}>
                          {entry.definition}
                        </Text>
                      ) : null}
                    </View>
                    <Pressable
                      onPress={() => removeWord(book.id, entry.word)}
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${entry.word}`}
                    >
                      <Icon name="close" color={colors.muted} size={18} />
                    </Pressable>
                  </View>
                ))}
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
    segmentRow: { flexDirection: 'row', gap: 8, marginBottom: 20 },
    segment: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 10,
      borderRadius: 10,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
    },
    segmentActive: { backgroundColor: colors.accent, borderColor: colors.accent },
    segmentText: { color: colors.muted, fontSize: 13, fontWeight: '600' },
    segmentTextActive: { color: colors.bg },
    emptyCard: {
      backgroundColor: colors.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 20,
    },
    emptyTitle: { color: colors.text, fontSize: 16, fontWeight: '700', marginBottom: 6 },
    emptyBody: { color: colors.muted, fontSize: 13, lineHeight: 19 },
    bookCard: {
      backgroundColor: colors.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      marginBottom: 12,
      gap: 12,
    },
    bookTitle: {
      color: colors.accent,
      fontSize: 12,
      fontWeight: '700',
      letterSpacing: 1,
      textTransform: 'uppercase',
    },
    itemRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
    itemTextWrap: { flex: 1 },
    itemText: { flex: 1, color: colors.text, fontSize: 13, lineHeight: 19 },
    wordTitle: { color: colors.text, fontSize: 14, fontWeight: '700', marginBottom: 2 },
  });
