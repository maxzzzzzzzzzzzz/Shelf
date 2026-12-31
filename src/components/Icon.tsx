import type { ColorValue } from 'react-native';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Text } from '@/components/Type';
import { ICONS, iconStroke, type IconName } from '@/lib/shelfCore';
import { useTheme } from '@/lib/theme';

type Props = { name: IconName; color: ColorValue; size?: number };

/** The one icon set; the desktop app draws the same shapes. */
export function Icon({ name, color, size = 20 }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d={ICONS[name]}
        fill={name === 'play' ? color : 'none'}
        stroke={color}
        strokeWidth={iconStroke(name)}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** What a back button at the top of a screen shows. */
export function BackLabel() {
  const { colors } = useTheme();
  return (
    <View style={styles.back}>
      <Icon name="left" color={colors.muted} size={20} />
      <Text style={[styles.backText, { color: colors.muted }]}>Back</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  back: { flexDirection: 'row', alignItems: 'center', gap: 2, marginLeft: -5 },
  backText: { fontSize: 15, fontWeight: '600' },
});
