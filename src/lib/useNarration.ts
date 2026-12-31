import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import {
  Narrator,
  normalizeNarrationSettings,
  type NarrationOutput,
  type NarrationSettings,
  type NarrationSource,
  type NarrationState,
} from './narration';
import { storage } from './storage';
import { releaseVoice, speak } from './voice';

/** What a reader component needs to be read aloud. */
export type NarrationHost = {
  /** Announces the open book; the returned function takes it back. */
  attach(source: NarrationSource): () => void;
  /** The reader turned the page by hand. */
  moved(): void;
  /** The page is gone (its WebView died). */
  stop(): void;
};

export const NARRATION_WORD = { background: '#e9b768', text: '#2b2118' };

const SILENCE_MS = 800;

/** Plays clips one by one. `onInterrupted`: a call or unplugged headphones. */
function createAudioOutput(onInterrupted: () => void): NarrationOutput {
  let player: AudioPlayer | null = null;
  let settle: ((error?: Error) => void) | null = null;
  let wanted = false;
  return {
    play(clip, rate, onTime) {
      return new Promise((resolve, reject) => {
        const current = createAudioPlayer(
          { uri: clip.uri },
          { updateInterval: 50, keepAudioSessionActive: true }
        );
        player = current;
        wanted = true;
        let started = false;
        let silence: ReturnType<typeof setTimeout> | undefined;
        // Players report short gaps while buffering; only a lasting one counts.
        const checkSilence = () => {
          silence = undefined;
          if (player !== current || !wanted || current.playing) return;
          if (current.currentTime > clip.duration - 0.2) settle?.();
          else onInterrupted();
        };
        settle = (error) => {
          settle = null;
          player = null;
          clearTimeout(silence);
          subscription.remove();
          current.remove();
          if (error) reject(error);
          else resolve();
        };
        const subscription = current.addListener('playbackStatusUpdate', (status) => {
          if (player !== current) return;
          if (status.error) {
            settle?.(new Error('Could not play the audio.'));
            return;
          }
          if (status.didJustFinish) {
            settle?.();
            return;
          }
          onTime(status.currentTime);
          if (status.playing) {
            started = true;
            clearTimeout(silence);
            silence = undefined;
          } else if (started && wanted) {
            silence ??= setTimeout(checkSilence, SILENCE_MS);
          }
        });
        current.shouldCorrectPitch = true;
        current.setPlaybackRate(rate, 'high');
        current.play();
      });
    },
    pause() {
      wanted = false;
      player?.pause();
    },
    resume() {
      wanted = true;
      player?.play();
    },
    setRate(rate) {
      player?.setPlaybackRate(rate, 'high');
    },
    stop() {
      wanted = false;
      player?.pause();
      settle?.();
    },
  };
}

/** Read-aloud state for one reader screen. */
export function useNarration() {
  const [state, setState] = useState<NarrationState>({ status: 'idle', error: null });
  const [settings, setSettings] = useState<NarrationSettings>(() => normalizeNarrationSettings(null));
  const [attached, setAttached] = useState(false);
  const settingsRef = useRef(settings);
  const narratorRef = useRef<Narrator | null>(null);

  const applySettings = useCallback((next: NarrationSettings) => {
    settingsRef.current = next;
    setSettings(next);
    narratorRef.current?.setRate(next.rate);
  }, []);

  useEffect(() => {
    storage.loadNarration().then((saved) => applySettings(normalizeNarrationSettings(saved)));
  }, [applySettings]);

  const host = useMemo<NarrationHost>(
    () => ({
      attach(source) {
        const narrator = new Narrator({
          source,
          output: createAudioOutput(() => narrator.pause()),
          makeClip: (chunk, passage) => speak(chunk, passage, settingsRef.current.voice),
          onState: setState,
        });
        narrator.setRate(settingsRef.current.rate);
        narratorRef.current = narrator;
        setAttached(true);
        return () => {
          narrator.stop();
          if (narratorRef.current !== narrator) return;
          narratorRef.current = null;
          setAttached(false);
        };
      },
      moved: () => narratorRef.current?.moved(),
      stop: () => narratorRef.current?.stop(),
    }),
    []
  );

  // Silence in the background, and give the model's memory back on the way out.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'background') narratorRef.current?.pause();
    });
    return () => {
      subscription.remove();
      releaseVoice().catch(() => {});
    };
  }, []);

  const controls = useMemo(
    () => ({
      start() {
        setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'doNotMix' }).catch(() => {});
        narratorRef.current?.start();
      },
      stop: () => narratorRef.current?.stop(),
      pause: () => narratorRef.current?.pause(),
      resume: () => narratorRef.current?.resume(),
      skip: (delta: number) => narratorRef.current?.skip(delta),
      change(change: Partial<NarrationSettings>) {
        const next = normalizeNarrationSettings({ ...settingsRef.current, ...change });
        const newVoice = next.voice !== settingsRef.current.voice;
        applySettings(next);
        storage.saveNarration(next);
        if (newVoice) narratorRef.current?.refresh();
      },
    }),
    [applySettings]
  );

  return { state, settings, attached, host, controls };
}

export type NarrationControls = ReturnType<typeof useNarration>['controls'];
