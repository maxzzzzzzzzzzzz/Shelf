import { useEffect, useMemo } from 'react';
import { BackHandler, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SERIF } from '@/components/BookCover';
import { Icon } from '@/components/Icon';
import { SANS, Text } from '@/components/Type';
import { MAX_FONT_SCALE, MIN_FONT_SCALE } from '@/lib/reading';
import { PAPERS, READING_CHOICES } from '@/lib/shelfCore';
import { useTheme, type Palette } from '@/lib/theme';

const ROWS = [
  ['font', 'Typeface'],
  ['spacing', 'Line spacing'],
  ['margins', 'Margins'],
  ['paper', 'Page'],
] as const;

const TYPEFACE = {
  literata: 'Literata',
  figtree: SANS,
  book: Platform.OS === 'android' ? 'serif' : 'Georgia',
};

/** Text size, typeface, spacing, margins and paper. Desktop twin: reading.js. */
export function ReadingPanel() {
  const { colors, mode, reading, changeReading } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const step = (delta: number) => changeReading({ size: reading.size + delta });

  return (
    <View style={styles.rows}>
      <View>
        <Text style={styles.label}>Text size</Text>
        <View style={styles.choices}>
          <Pressable
            style={[styles.choice, reading.size <= MIN_FONT_SCALE && styles.disabled]}
            onPress={() => step(-10)}
            disabled={reading.size <= MIN_FONT_SCALE}
            accessibilityRole="button"
            accessibilityLabel="Smaller text"
          >
            <Icon name="minus" color={colors.text} />
          </Pressable>
          <Text style={styles.size} accessibilityLiveRegion="polite">
            {reading.size}%
          </Text>
          <Pressable
            style={[styles.choice, reading.size >= MAX_FONT_SCALE && styles.disabled]}
            onPress={() => step(10)}
            disabled={reading.size >= MAX_FONT_SCALE}
            accessibilityRole="button"
            accessibilityLabel="Larger text"
          >
            <Icon name="plus" color={colors.text} />
          </Pressable>
        </View>
      </View>
      {ROWS.map(([key, label]) => (
        <View key={key}>
          <Text style={styles.label}>{label}</Text>
          <View style={styles.choices}>
            {READING_CHOICES[key].map(([id, name]) => {
              const chosen = reading[key] === id;
              const paper =
                key !== 'paper'
                  ? null
                  : id === 'auto'
                    ? PAPERS[mode === 'dark' ? 'night' : 'paper']
                    : PAPERS[id as keyof typeof PAPERS];
              return (
                <Pressable
                  key={id}
                  style={[
                    styles.choice,
                    paper && { backgroundColor: paper.paper },
                    chosen && styles.chosen,
                  ]}
                  onPress={() => changeReading({ [key]: id })}
                  accessibilityRole="button"
                  accessibilityState={{ selected: chosen }}
                  accessibilityLabel={`${label}: ${name}`}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.choiceText,
                      key === 'font' && { fontFamily: TYPEFACE[id as keyof typeof TYPEFACE] },
                      paper && { color: paper.ink },
                    ]}
                  >
                    {name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}

/** The same settings over the open book, so that every change shows at once. */
export function ReadingSheet({ onClose }: { onClose: () => void }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  }, [onClose]);

  return (
    <View style={[StyleSheet.absoluteFill, styles.over]} accessibilityViewIsModal>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close text and page settings"
      />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]}>
        <View style={styles.head}>
          <Text style={styles.title} accessibilityRole="header">
            Text and page
          </Text>
          <Pressable
            onPress={onClose}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Done"
          >
            <Icon name="close" color={colors.muted} />
          </Pressable>
        </View>
        <ReadingPanel />
      </View>
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    rows: { gap: 14 },
    label: { color: colors.muted, fontSize: 12, marginBottom: 6 },
    choices: { flexDirection: 'row', gap: 6 },
    choice: {
      flex: 1,
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 4,
      borderRadius: 11,
      borderWidth: 1,
      borderColor: colors.border,
    },
    chosen: { borderColor: colors.accent, borderWidth: 2 },
    disabled: { opacity: 0.4 },
    choiceText: { color: colors.text, fontSize: 14 },
    size: {
      flex: 1,
      alignSelf: 'center',
      textAlign: 'center',
      color: colors.text,
      fontSize: 15,
      fontVariant: ['tabular-nums'],
    },
    over: { justifyContent: 'flex-end', zIndex: 5 },
    sheet: {
      padding: 20,
      width: '100%',
      maxWidth: 560,
      alignSelf: 'center',
      borderTopLeftRadius: 22,
      borderTopRightRadius: 22,
      backgroundColor: colors.card,
      boxShadow: '0 -12px 40px rgba(20, 12, 4, 0.22)',
    },
    head: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14 },
    title: { color: colors.text, fontFamily: SERIF, fontSize: 19 },
  });
