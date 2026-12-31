/** The web preview has no on-device voice; the Listen panel says so. */
import type { Chunk, Clip, Passage } from './narration';

export const voiceSupported = false;
export const isVoiceReady = () => false;
export const voiceDownloadRatio = (): number | null => null;
export const downloadVoice = (_onProgress: (ratio: number) => void): Promise<void> => unavailable();
export const cancelVoiceDownload = () => {};
export const deleteVoice = async () => {};
export const releaseVoice = async () => {};
export const speak = (_chunk: Chunk, _passage: Passage, _voice: string): Promise<Clip> =>
  unavailable();

function unavailable(): Promise<never> {
  return Promise.reject(new Error('Reading aloud is not available on the web.'));
}
