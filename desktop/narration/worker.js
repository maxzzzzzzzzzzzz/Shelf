/** Voice process: text chunk in, WAV and word timings out. One at a time. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const ort = require('onnxruntime-node');
const core = require('./core');

const directory = process.argv[2];
const readJson = (...parts) => JSON.parse(fs.readFileSync(path.join(directory, ...parts), 'utf8'));
const styles = new Map();
let modelPromise = null;
let queue = Promise.resolve();

async function loadModel() {
  // Leave cores for the reader: narration only has to outpace speech.
  const options = { intraOpNumThreads: Math.max(1, Math.min(4, os.cpus().length >> 1)) };
  const session = (name) =>
    ort.InferenceSession.create(path.join(directory, 'onnx', `${name}.onnx`), options);
  const [duration, encoder, estimator, vocoder] = await Promise.all(
    ['duration_predictor', 'text_encoder', 'vector_estimator', 'vocoder'].map(session)
  );
  return {
    Tensor: ort.Tensor,
    duration,
    encoder,
    estimator,
    vocoder,
    indexer: readJson('onnx', 'unicode_indexer.json'),
    ...core.describeModel(readJson('onnx', 'tts.json')),
  };
}

async function speak({ chunk, raw, voice, lang }) {
  modelPromise ??= loadModel();
  const model = await modelPromise;
  const name = core.VOICES.includes(voice) ? voice : core.DEFAULT_VOICE;
  if (!styles.has(name)) {
    styles.set(name, core.parseVoiceStyle(readJson('voice_styles', `${name}.json`), ort.Tensor));
  }
  const audio = await core.synthesize(model, styles.get(name), chunk.spoken, core.voiceLanguage(lang));
  const { samples, duration, words } = core.renderChunk(audio, chunk, raw, name, model.sampleRate);
  return { wav: core.encodeWav(samples, model.sampleRate), duration, words };
}

process.parentPort.on('message', ({ data: { id, request } }) => {
  queue = queue.then(async () => {
    try {
      process.parentPort.postMessage({ id, result: await speak(request) });
    } catch (error) {
      modelPromise = null;
      process.parentPort.postMessage({ id, error: String(error.message ?? error) });
    }
  });
});
