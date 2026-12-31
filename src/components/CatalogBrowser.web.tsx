import { useMemo, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { Text } from '@/components/Type';
import { hostFromUrl } from '@/lib/catalog';
import { useTheme } from '@/lib/theme';
import type { Palette } from '@/lib/theme';

type Props = {
  url: string;
  onFileLink: (url: string) => void;
};

export function CatalogBrowser({ url }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [reloadKey, setReloadKey] = useState(0);

  return (
    <View style={styles.container}>
      <View style={styles.toolbar}>
        <Text style={styles.host} numberOfLines={1}>
          {hostFromUrl(url)}
        </Text>
        <Pressable onPress={() => setReloadKey((key) => key + 1)} hitSlop={8}>
          <Icon name="reload" color={colors.accent} size={22} />
        </Pressable>
        <Pressable onPress={() => Linking.openURL(url).catch(() => {})} hitSlop={8}>
          <Icon name="external" color={colors.accent} size={22} />
        </Pressable>
      </View>
      <iframe
        key={reloadKey}
        src={url}
        title="Catalog"
        style={{ border: 'none', flex: 1, width: '100%' }}
      />
      <Text style={styles.note}>
        Some catalogs refuse to load inside other sites. If the page stays blank, use the arrow button to open it
        in your browser.
      </Text>
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    toolbar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 16,
      paddingHorizontal: 16,
      paddingVertical: 10,
      backgroundColor: colors.card,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    host: { flex: 1, color: colors.muted, fontSize: 13, textAlign: 'right' },
    note: {
      color: colors.muted,
      fontSize: 12,
      paddingHorizontal: 16,
      paddingVertical: 8,
      backgroundColor: colors.card,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
  });
