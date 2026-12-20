import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CatalogBrowser } from '@/components/CatalogBrowser';
import {
  bookIdFromUrl,
  CATALOGS,
  pathFromUrl,
  titleFromBookUrl,
} from '@/lib/catalog';
import { addStoredBook, detectFormat } from '@/lib/library';
import { useTheme } from '@/lib/theme';
import type { Palette } from '@/lib/theme';

export default function BrowseScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [catalog, setCatalog] = useState(CATALOGS[0]);

  const handleFileLink = async (url: string) => {
    try {
      if (/\.acsm$/i.test(pathFromUrl(url))) {
        Alert.alert(
          'DRM-protected book',
          'This link needs Adobe Digital Editions, so it cannot be added to Shelf.'
        );
        return;
      }
      const title = titleFromBookUrl(url);
      await addStoredBook({
        id: bookIdFromUrl(url),
        title,
        author: 'From catalog',
        format: detectFormat(pathFromUrl(url)),
        source: { kind: 'url', url },
      });
      Alert.alert('Added to shelf', `“${title}” is now on your shelf.`);
    } catch (e) {
      Alert.alert('Could not add book', e instanceof Error ? e.message : 'Unknown error.');
    }
  };

  return (
    <View
      style={[
        styles.container,
        { paddingTop: insets.top + 12, paddingBottom: insets.bottom },
      ]}
    >
      <View style={styles.headerRow}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Text style={styles.back}>‹ Back</Text>
        </Pressable>
        <Text style={styles.heading}>Browse catalogs</Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipsScroll}
        contentContainerStyle={styles.chips}
      >
        {CATALOGS.map((entry) => {
          const active = entry.id === catalog.id;
          return (
            <Pressable
              key={entry.id}
              onPress={() => setCatalog(entry)}
              style={[styles.chip, active && styles.chipActive]}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {entry.name}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <CatalogBrowser
        key={catalog.id}
        url={catalog.url}
        onFileLink={handleFileLink}
      />
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      marginBottom: 14,
      paddingHorizontal: 20,
    },
    back: { color: colors.muted, fontSize: 15, fontWeight: '600' },
    heading: { color: colors.text, fontSize: 24, fontWeight: '700', letterSpacing: -0.5 },
    chipsScroll: { flexGrow: 0, marginBottom: 10 },
    chips: { paddingHorizontal: 20, gap: 8 },
    chip: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 999,
      paddingHorizontal: 14,
      paddingVertical: 7,
    },
    chipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
    chipText: { color: colors.muted, fontSize: 13, fontWeight: '600' },
    chipTextActive: { color: colors.bg },
  });
