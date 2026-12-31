import {
  createAudioPlayer,
  setAudioModeAsync,
  type AudioMetadata,
  type AudioPlayer,
} from 'expo-audio';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import {
  Narrator,
  VoicePreview,
  normalizeNarrationSettings,
  type Clip,
  type NarrationOutput,
  type NarrationSettings,
  type NarrationSource,
  type NarrationState,
  type SleepChoice,
  type SleepTimer,
  type SpokenText,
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

/** Some status reports of the last clip can still arrive after a switch. */
const STALE_MS = 1500;

type AudioOutput = NarrationOutput & { release(): void };

/**
 * Plays clips one after the other on a single player, because the lock screen
 * belongs to one player. `onOutside`: something other than the app paused or
 * resumed it - the lock screen, a call, unplugged headphones.
 */
function createAudioOutput(
  onOutside: (event: 'paused' | 'resumed') => void = () => {},
  lockScreen: () => AudioMetadata | null = () => null
): AudioOutput {
  let player: AudioPlayer | null = null;
  let clip: Clip | null = null;
  let settle: ((error?: Error) => void) | null = null;
  let onTime: (seconds: number) => void = () => {};
  let wanted = false;
  let started = false;
  let since = 0;
  let volume = 1;
  let check: ReturnType<typeof setTimeout> | undefined;

  const clearCheck = () => {
    clearTimeout(check);
    check = undefined;
  };
  const finish = (error?: Error) => {
    const done = settle;
    settle = null;
    clip = null;
    clearCheck();
    done?.(error);
  };
  // Players report short gaps while buffering; only a lasting change counts.
  const later = () => {
    check ??= setTimeout(() => {
      check = undefined;
      if (!player || player.playing === wanted) return;
      if (!wanted) onOutside('resumed');
      else if (!clip) return;
      else if (player.currentTime > clip.duration - 0.2) finish();
      else onOutside('paused');
    }, SILENCE_MS);
  };

  const listen = (current: AudioPlayer) =>
    current.addListener('playbackStatusUpdate', (status) => {
      if (player !== current) return;
      if (status.error) {
        finish(new Error('Could not play the audio.'));
        return;
      }
      if (!wanted) {
        if (status.playing) later();
        else clearCheck();
        return;
      }
      if (!clip) return;
      if (!started) {
        const stale = status.currentTime > 1 && Date.now() - since < STALE_MS;
        if (!status.playing || stale) return;
        started = true;
      }
      if (status.didJustFinish) {
        finish();
        return;
      }
      onTime(status.currentTime);
      if (status.playing) clearCheck();
      else later();
    });

  return {
    play(next, rate, report) {
      return new Promise((resolve, reject) => {
        settle = (error) => (error ? reject(error) : resolve());
        clip = next;
        onTime = report;
        wanted = true;
        started = false;
        since = Date.now();
        clearCheck();
        if (player) player.replace({ uri: next.uri });
        else {
          player = createAudioPlayer(
            { uri: next.uri },
            { updateInterval: 50, keepAudioSessionActive: true }
          );
          listen(player);
          const metadata = lockScreen();
          // A clip is one sentence: its length would mean nothing up there.
          if (metadata) player.setActiveForLockScreen(true, metadata, { isLiveStream: true });
        }
        player.volume = volume;
        player.shouldCorrectPitch = true;
        player.setPlaybackRate(rate, 'high');
        player.play();
      });
    },
    pause() {
      wanted = false;
      clearCheck();
      player?.pause();
    },
    resume() {
      wanted = true;
      clearCheck();
      player?.play();
    },
    setRate(rate) {
      player?.setPlaybackRate(rate, 'high');
    },
    setVolume(next) {
      volume = next;
      if (player) player.volume = next;
    },
    stop() {
      wanted = false;
      player?.pause();
      finish();
    },
    release() {
      const current = player;
      player = null;
      wanted = false;
      finish();
      if (!current) return;
      current.clearLockScreenControls();
      current.remove();
    },
  };
}

/** What is being said. A store, so that a new word redraws only the text. */
function createSpokenStore() {
  let text: SpokenText | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => text,
    set(next: SpokenText | null) {
      text = next;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type SpokenStore = ReturnType<typeof createSpokenStore>;
export type Preview = { voice: string | null; error: string | null };

type Options = {
  /** Shown on the lock screen. */
  nowPlaying: AudioMetadata;
  /** Fall silent when the app is left, as a focus session wants. */
  onlyInApp: boolean;
};

/** Read-aloud state for one reader screen. */
export function useNarration({ nowPlaying, onlyInApp }: Options) {
  const [state, setState] = useState<NarrationState>({ status: 'idle', error: null });
  const [settings, setSettings] = useState<NarrationSettings>(() => normalizeNarrationSettings(null));
  const [attached, setAttached] = useState(false);
  const [sleep, setSleep] = useState<SleepTimer | null>(null);
  const [preview, setPreview] = useState<Preview>({ voice: null, error: null });
  const [spoken] = useState(createSpokenStore);
  const nowPlayingRef = useRef(nowPlaying);
  const onlyInAppRef = useRef(onlyInApp);
  const previewRef = useRef<VoicePreview | null>(null);
  /** The book was playing when a preview interrupted it. */
  const resumeAfter = useRef(false);
  const settingsRef = useRef(settings);
  const narratorRef = useRef<Narrator | null>(null);

  useEffect(() => {
    nowPlayingRef.current = nowPlaying;
    onlyInAppRef.current = onlyInApp;
  }, [nowPlaying, onlyInApp]);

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
        const output = createAudioOutput(
          (event) => (event === 'paused' ? narrator.pause() : narrator.resume()),
          () => nowPlayingRef.current
        );
        const narrator = new Narrator({
          source,
          output,
          makeClip: (chunk, passage) => speak(chunk, passage, settingsRef.current.voice),
          onState: (next) => {
            // Nothing left to control from the lock screen.
            if (next.status === 'idle') output.release();
            setState(next);
          },
          onText: spoken.set,
          onSleep: setSleep,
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
    [spoken]
  );

  // The voice reads on with the screen off, except during a focus session. The
  // model's memory is given back on the way out.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'background' && onlyInAppRef.current) narratorRef.current?.pause();
    });
    return () => {
      subscription.remove();
      previewRef.current?.stop();
      releaseVoice().catch(() => {});
    };
  }, []);

  // Lets a voice introduce itself while the book waits.
  const togglePreview = useCallback((voice: string) => {
    const player = (previewRef.current ??= createPreview((next, error) => {
      setPreview({ voice: next, error });
      if (next || !resumeAfter.current) return;
      resumeAfter.current = false;
      narratorRef.current?.resume();
    }));
    if (player.voice === voice) {
      player.stop();
      return;
    }
    const narrator = narratorRef.current;
    const speaking = narrator?.state.status === 'playing' || narrator?.state.status === 'loading';
    const resume = resumeAfter.current || speaking;
    narrator?.pause();
    resumeAfter.current = false; // stopping the previous preview must not resume
    player.stop();
    resumeAfter.current = resume;
    player.play(voice);
  }, []);

  const controls = useMemo(
    () => ({
      preview: togglePreview,
      stopPreview: () => previewRef.current?.stop(),
      setSleep: (choice: SleepChoice | null) => narratorRef.current?.setSleep(choice),
      start() {
        setAudioModeAsync({
          playsInSilentMode: true,
          interruptionMode: 'doNotMix',
          shouldPlayInBackground: true,
        }).catch(() => {});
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
    [applySettings, togglePreview]
  );

  return { state, settings, sleep, preview, spoken, attached, host, controls };
}

function createPreview(onChange: (voice: string | null, error: string | null) => void) {
  const output = createAudioOutput();
  return new VoicePreview({
    output,
    makeClip: speak,
    onChange: (voice, error) => {
      if (!voice) output.release();
      onChange(voice, error);
    },
  });
}

export type NarrationControls = ReturnType<typeof useNarration>['controls'];
