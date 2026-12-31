import { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { Text } from '@/components/Type';
import {
  RATES,
  VOICES,
  VOICE_LICENSE_URL,
  VOICE_PACK_BYTES,
  voiceCharacter,
  voiceName,
  type NarrationSettings,
  type NarrationState,
} from '@/lib/narration';
import { useTheme, type Palette } from '@/lib/theme';
import type { NarrationControls } from '@/lib/useNarration';
import {
  cancelVoiceDownload,
  downloadVoice,
  isVoiceReady,
  voiceDownloadRatio,
  voiceSupported,
} from '@/lib/voice';

type Props = {
  state: NarrationState;
  settings: NarrationSettings;
  controls: NarrationControls;
  /** The voice is installed and has started. Must not change between renders. */
  onStart: () => void;
  onExpand: () => void;
  onClose: () => void;
};

const STATUS = {
  idle: 'Ready',
  loading: 'Preparing voice…',
  playing: 'Reading aloud',
  paused: 'Paused',
};

const after = <T,>(list: T[], value: T) => list[(list.indexOf(value) + 1) % list.length];

export function NarrationBar({ state, settings, controls, onStart, onExpand, onClose }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [ready, setReady] = useState(isVoiceReady);
  const [ratio, setRatio] = useState(voiceDownloadRatio);
  const [error, setError] = useState<string | null>(null);

  // Opening the bar with the voice in place starts reading right away.
  useEffect(() => {
    if (!ready) return;
    controls.start();
    onStart();
  }, [ready, controls, onStart]);

  const startDownload = async () => {
    setError(null);
    setRatio(voiceDownloadRatio() ?? 0);
    let cancelled = false;
    try {
      await downloadVoice(setRatio);
    } catch (e) {
      cancelled = /cancel|abort/i.test(String(e));
      if (!cancelled) setError(e instanceof Error ? e.message : 'The download failed.');
    }
    setRatio(null);
    setReady(isVoiceReady());
  };

  const closeButton = (
    <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Stop listening">
      <Icon name="close" color={colors.muted} size={18} />
    </Pressable>
  );

  if (!ready) {
    return (
      <View style={styles.bar}>
        <View style={styles.row}>
          <Text style={[styles.info, styles.grow]}>
            {voiceSupported
              ? `Shelf can read to you in a natural AI voice. It needs one ${Math.round(VOICE_PACK_BYTES / 1e6)} MB download (Wi-Fi recommended); after that it works offline and your books stay on this device.`
              : 'Reading aloud needs the installed Shelf app. It is not available in Expo Go or on the web.'}
          </Text>
          {closeButton}
        </View>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {voiceSupported ? (
          <View style={styles.row}>
            <Pressable
              style={styles.primary}
              onPress={ratio === null ? startDownload : cancelVoiceDownload}
              accessibilityRole="button"
            >
              <Text style={styles.primaryText}>
                {ratio === null ? 'Download voice' : `${Math.round(ratio * 100)}% · Cancel`}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => Linking.openURL(VOICE_LICENSE_URL)}
              hitSlop={8}
              accessibilityRole="link"
              style={styles.grow}
            >
              <Text style={styles.link}>By downloading you accept the voice licence and its use limits</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    );
  }

  const busy = state.status === 'playing' || state.status === 'loading';
  const toggle = () => {
    if (busy) controls.pause();
    else if (state.status === 'paused') controls.resume();
    else controls.start();
  };
  const voice = `${voiceName(settings.voice)} · ${voiceCharacter(settings.voice)}`;

  return (
    <View style={styles.bar}>
      <View style={styles.row}>
        <Pressable
          style={styles.step}
          onPress={() => controls.skip(-1)}
          accessibilityRole="button"
          accessibilityLabel="Back a sentence"
        >
          <Text style={styles.stepText}>«</Text>
        </Pressable>
        <Pressable
          style={styles.play}
          onPress={toggle}
          accessibilityRole="button"
          accessibilityLabel={busy ? 'Pause reading aloud' : 'Read aloud'}
        >
          <Text style={styles.primaryText}>{busy ? 'Pause' : 'Play'}</Text>
        </Pressable>
        <Pressable
          style={styles.step}
          onPress={() => controls.skip(1)}
          accessibilityRole="button"
          accessibilityLabel="Forward a sentence"
        >
          <Text style={styles.stepText}>»</Text>
        </Pressable>
        <Text style={[state.error ? styles.error : styles.info, styles.grow]} numberOfLines={2}>
          {state.error ?? STATUS[state.status]}
        </Text>
        {closeButton}
      </View>
      <View style={styles.row}>
        <Pressable
          style={[styles.option, styles.grow]}
          onPress={() => controls.change({ voice: after(VOICES, settings.voice) })}
          accessibilityRole="button"
          accessibilityLabel={`AI voice: ${voice}. Tap for the next voice`}
        >
          <Text style={styles.optionText}>AI voice: {voice}</Text>
        </Pressable>
        <Pressable
          style={styles.option}
          onPress={() => controls.change({ rate: after(RATES, settings.rate) })}
          accessibilityRole="button"
          accessibilityLabel={`Speed ${settings.rate} times. Tap to change`}
        >
          <Text style={styles.optionText}>{settings.rate}×</Text>
        </Pressable>
        <Pressable
          style={styles.option}
          onPress={onExpand}
          accessibilityRole="button"
          accessibilityLabel="Open the listening screen"
        >
          <Text style={styles.optionText}>Full screen</Text>
        </Pressable>
      </View>
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    bar: {
      backgroundColor: colors.card,
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 14,
      paddingVertical: 10,
      gap: 10,
    },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    grow: { flex: 1 },
    info: { color: colors.muted, fontSize: 12, lineHeight: 17 },
    error: { color: colors.danger, fontSize: 12, lineHeight: 17 },
    primary: {
      backgroundColor: colors.accent,
      borderRadius: 11,
      paddingHorizontal: 18,
      paddingVertical: 12,
    },
    play: {
      backgroundColor: colors.accent,
      borderRadius: 11,
      minWidth: 74,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryText: { color: colors.bg, fontSize: 14, fontWeight: '700' },
    link: { color: colors.accent, fontSize: 12, fontWeight: '600' },
    step: {
      width: 44,
      height: 44,
      borderRadius: 11,
      backgroundColor: colors.cardAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepText: { color: colors.text, fontSize: 20, fontWeight: '700' },
    option: {
      backgroundColor: colors.cardAlt,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 11,
      alignItems: 'center',
    },
    optionText: { color: colors.text, fontSize: 13, fontWeight: '600' },
  });
