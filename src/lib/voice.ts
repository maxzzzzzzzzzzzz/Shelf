/**
 * The on-device voice: download, checks and synthesis. Book text never leaves
 * the phone. Needs a build with ONNX Runtime in it (not Expo Go, not web).
 */
import { Directory, File, Paths } from 'expo-file-system';
import type { InferenceSession } from 'onnxruntime-react-native';
import { NativeModules, Platform } from 'react-native';

import {
  DEFAULT_VOICE,
  VOICES,
  VOICE_FILES,
  VOICE_PACK_BYTES,
  VOICE_PACK_URL,
  chunkText,
  describeModel,
  encodeWav,
  parseVoiceStyle,
  renderChunk,
  synthesize,
  voiceLanguage,
  type Chunk,
  type Clip,
  type Passage,
  type VoiceFile,
  type VoiceModel,
  type VoiceStyle,
} from './narration';

type Loaded = { model: VoiceModel; sessions: InferenceSession[]; styles: Map<string, VoiceStyle> };

export const voiceSupported = Boolean(NativeModules.Onnxruntime);

// iOS backs the document folder up to iCloud, where 400 MB that can simply be
// downloaded again has no place.
const voiceFolder = () =>
  new Directory(Platform.OS === 'ios' ? Paths.cache : Paths.document, 'voice');
const clipFolder = () => new Directory(Paths.cache, 'narration');
const voiceFile = (file: VoiceFile) => new File(voiceFolder(), ...file.path.split('/'));

// A file only gets its final name after its checksum matched, so existing at
// the right size means it is good.
const isPresent = (file: VoiceFile) => {
  const target = voiceFile(file);
  return target.exists && target.size === file.bytes;
};

export function isVoiceReady(): boolean {
  return voiceSupported && VOICE_FILES.every(isPresent);
}

let download: { controller: AbortController; done: Promise<void>; ratio: number } | null = null;
let onRatio: ((ratio: number) => void) | null = null;

/** Progress 0..1 of the running download, or null when there is none. */
export const voiceDownloadRatio = () => download?.ratio ?? null;

/**
 * Downloads what is missing. Finished files are kept, so a broken download
 * carries on from there. Calling it again joins the download in progress.
 */
export function downloadVoice(onProgress: (ratio: number) => void): Promise<void> {
  onRatio = onProgress;
  if (download) return download.done;
  const controller = new AbortController();
  const current = { controller, ratio: 0, done: Promise.resolve() };
  current.done = fetchFiles(controller.signal, (bytes) => {
    current.ratio = bytes / VOICE_PACK_BYTES;
    onRatio?.(current.ratio);
  }).finally(() => {
    download = null;
  });
  download = current;
  return current.done;
}

export function cancelVoiceDownload(): void {
  download?.controller.abort();
}

async function fetchFiles(signal: AbortSignal, onBytes: (bytes: number) => void): Promise<void> {
  let finished = 0;
  for (const file of VOICE_FILES) {
    if (!isPresent(file)) {
      const target = voiceFile(file);
      target.parentDirectory.create({ intermediates: true, idempotent: true });
      const part = new File(`${target.uri}.part`);
      if (part.exists) part.delete();
      const before = finished;
      await File.createDownloadTask(VOICE_PACK_URL + file.path, part, {
        signal,
        onProgress: ({ bytesWritten }) => onBytes(before + bytesWritten),
      }).downloadAsync();
      if ((await part.digest('SHA-256')) !== file.sha256) {
        part.delete();
        throw new Error('The voice download was damaged. Please try again.');
      }
      if (signal.aborted) throw new Error('Download cancelled.');
      if (target.exists) target.delete();
      await part.move(target);
    }
    finished += file.bytes;
    onBytes(finished);
  }
}

export async function deleteVoice(): Promise<void> {
  cancelVoiceDownload();
  await download?.done.catch(() => {});
  await releaseVoice();
  const folder = voiceFolder();
  if (folder.exists) folder.delete();
}

// ---------------------------------------------------------------- synthesis

let loaded: Promise<Loaded> | null = null;
let clipCount = 0;

const readJson = async (path: string) =>
  JSON.parse(await new File(voiceFolder(), ...path.split('/')).text());

async function loadVoice(): Promise<Loaded> {
  // Loaded on demand: importing it without the native module throws.
  const ort = require('onnxruntime-react-native') as typeof import('onnxruntime-react-native');
  const sessions: InferenceSession[] = [];
  // One after the other: loading all four at once doubles the memory peak.
  for (const name of ['duration_predictor', 'text_encoder', 'vector_estimator', 'vocoder']) {
    const { uri } = new File(voiceFolder(), 'onnx', `${name}.onnx`);
    // ONNX Runtime takes a plain path, not a URI.
    const path = decodeURIComponent(uri.replace(/^file:\/\//, ''));
    sessions.push(await ort.InferenceSession.create(path, { intraOpNumThreads: 4 }));
  }
  const [duration, encoder, estimator, vocoder] = sessions as unknown as VoiceModel['duration'][];
  const model: VoiceModel = {
    Tensor: ort.Tensor as unknown as VoiceModel['Tensor'],
    duration,
    encoder,
    estimator,
    vocoder,
    indexer: await readJson('onnx/unicode_indexer.json'),
    ...describeModel(await readJson('onnx/tts.json')),
  };
  // Clips left behind by a crash.
  const clips = clipFolder();
  if (clips.exists) clips.delete();
  clips.create({ intermediates: true, idempotent: true });
  return { model, sessions, styles: new Map() };
}

/** Speaks one chunk into a temporary WAV file. */
export async function speak(chunk: Chunk, passage: Passage, voice: string): Promise<Clip> {
  loaded ??= loadVoice();
  let current: Loaded;
  try {
    current = await loaded;
  } catch (error) {
    loaded = null;
    throw error;
  }
  const { model, styles } = current;
  const name = VOICES.includes(voice) ? voice : DEFAULT_VOICE;
  let style = styles.get(name);
  if (!style) {
    style = parseVoiceStyle(await readJson(`voice_styles/${name}.json`), model.Tensor);
    styles.set(name, style);
  }
  const audio = await synthesize(model, style, chunk.spoken, voiceLanguage(passage.lang));
  const { samples, duration, words } = renderChunk(
    audio,
    chunk,
    chunkText(passage, chunk),
    name,
    model.sampleRate
  );
  clipCount += 1;
  const file = new File(clipFolder(), `${clipCount}.wav`);
  await file.write(encodeWav(samples, model.sampleRate));
  return {
    uri: file.uri,
    duration,
    words,
    release: () => {
      if (file.exists) file.delete();
    },
  };
}

/** Gives the model's memory back. It loads again when next needed. */
export async function releaseVoice(): Promise<void> {
  const current = loaded;
  loaded = null;
  const voice = await current?.catch(() => null);
  if (voice) await Promise.all(voice.sessions.map((session) => session.release()));
}

