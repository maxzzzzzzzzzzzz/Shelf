import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/Type';
import { TOUR_STEPS } from '@/lib/onboarding';
import { useTheme, type Palette } from '@/lib/theme';

type Props = { onDone: () => void };

/** Full-screen guided tour. The caller decides when it is shown. */
export function OnboardingTour({ onDone }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [step, setStep] = useState(0);
  const isLast = step === TOUR_STEPS.length - 1;
  const current = TOUR_STEPS[step];

  return (
    <View style={styles.overlay}>
      <Text style={styles.kicker}>{current.kicker}</Text>
      <Text style={styles.title}>{current.title}</Text>
      <Text style={styles.body}>{current.body}</Text>
      <View style={styles.dotsRow}>
        {TOUR_STEPS.map((_, index) => (
          <View key={index} style={[styles.dot, index === step && styles.dotActive]} />
        ))}
      </View>
      <Pressable
        style={styles.button}
        onPress={() => (isLast ? onDone() : setStep(step + 1))}
        accessibilityRole="button"
        accessibilityLabel={isLast ? 'Start reading' : 'Next tour step'}
      >
        <Text style={styles.buttonText}>{isLast ? 'Start reading' : 'Next'}</Text>
      </Pressable>
      <Pressable onPress={onDone} accessibilityRole="button" accessibilityLabel="Skip the tour">
        <Text style={styles.skip}>Skip</Text>
      </Pressable>
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    overlay: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: colors.bg,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 36,
      zIndex: 50,
    },
    kicker: {
      color: colors.accent,
      fontSize: 12,
      letterSpacing: 3,
      fontWeight: '700',
      marginBottom: 14,
    },
    title: {
      color: colors.text,
      fontSize: 28,
      fontWeight: '700',
      textAlign: 'center',
      marginBottom: 12,
      letterSpacing: -0.5,
    },
    body: {
      color: colors.muted,
      fontSize: 15,
      lineHeight: 23,
      textAlign: 'center',
      marginBottom: 26,
    },
    dotsRow: { flexDirection: 'row', gap: 8, marginBottom: 28 },
    dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.cardAlt },
    dotActive: { backgroundColor: colors.accent },
    button: {
      backgroundColor: colors.accent,
      borderRadius: 14,
      paddingHorizontal: 32,
      paddingVertical: 14,
      minWidth: 220,
      alignItems: 'center',
      marginBottom: 10,
    },
    buttonText: { color: colors.bg, fontWeight: '700', fontSize: 16 },
    skip: { color: colors.muted, fontSize: 13, padding: 8 },
  });
