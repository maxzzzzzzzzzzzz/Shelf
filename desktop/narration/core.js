// GENERATED from src/lib/narration.ts by `npm run sync:narration`. Do not edit.
(function (root) {
/**
 * Read-aloud core: everything about narration that is not UI or IO.
 *
 * Both apps run this file. The mobile app imports it; the desktop app loads
 * `desktop/narration/core.js`, generated from it by `npm run sync:narration`
 * (a test fails when the copy is stale). Keep the syntax erasable and free of
 * imports so that stays a plain type-strip.
 */

// ---------------------------------------------------------------------------
// Voice model
// ---------------------------------------------------------------------------

/** Pinned to one revision so a changed upload can never reach a reader. */
const VOICE_PACK_URL =
  'https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/aafc6e32416a594460b32413efc49d7fe4ce6d46/';

const VOICE_LICENSE_URL =
  'https://huggingface.co/supertone-oss-archive/supertonic-3/blob/aafc6e32416a594460b32413efc49d7fe4ce6d46/LICENSE';

const VOICE_FILES              = [
  { path: 'onnx/tts.json', bytes: 8253, sha256: '42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09' },
  { path: 'onnx/unicode_indexer.json', bytes: 277676, sha256: '9bf7346e43883a81f8645c81224f786d43c5b57f3641f6e7671a7d6c493cb24f' },
  { path: 'onnx/duration_predictor.onnx', bytes: 3700147, sha256: 'c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db' },
  { path: 'onnx/text_encoder.onnx', bytes: 36416150, sha256: 'c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff' },
  { path: 'onnx/vector_estimator.onnx', bytes: 256534781, sha256: '883ac868ea0275ef0e991524dc64f16b3c0376efd7c320af6b53f5b780d7c61c' },
  { path: 'onnx/vocoder.onnx', bytes: 101424195, sha256: '085de76dd8e8d5836d6ca66826601f615939218f90e519f70ee8a36ed2a4c4ba' },
  { path: 'voice_styles/F1.json', bytes: 292046, sha256: 'bbdec6ee00231c2c742ad05483df5334cab3b52fda3ba38e6a07059c4563dbc2' },
  { path: 'voice_styles/F2.json', bytes: 292423, sha256: '7c722c6a72707b1a77f035d67f0d1351ba187738e06f7683e8c72b1df3477fc6' },
  { path: 'voice_styles/F3.json', bytes: 290794, sha256: '12f6ef2573baa2defa1128069cb59f203e3ab67c92af77b42df8a0e3a2f7c6ab' },
  { path: 'voice_styles/F4.json', bytes: 291808, sha256: 'c2fa764c1225a76dfc3e2c73e8aa4f70d9ee48793860eb34c295fff01c2e032b' },
  { path: 'voice_styles/F5.json', bytes: 291479, sha256: '45966e73316415626cf41a7d1c6f3b4c70dbc1ba2bee5c1978ef0ce33244fc8d' },
  { path: 'voice_styles/M1.json', bytes: 291748, sha256: 'e35604687f5d23694b8e91593a93eec0e4eca6c0b02bb8ed69139ab2ea6b0a5b' },
  { path: 'voice_styles/M2.json', bytes: 292055, sha256: 'b76cbf62bac707c710cf0ae5aba5e31eea1a6339a9734bfae33ab98499534a50' },
  { path: 'voice_styles/M3.json', bytes: 290198, sha256: 'ea1ac35ccb91b0d7ecad533a2fbd0eec10c91513d8951e3b25fbba99954e159b' },
  { path: 'voice_styles/M4.json', bytes: 291522, sha256: 'ca8eefad4fcd989c9379032ff3e50738adc547eeb5e221b82593a6d7b3bac303' },
  { path: 'voice_styles/M5.json', bytes: 291469, sha256: 'dd22b92740314321f8ae11c5e87f8dd60d060f15dd3a632b5adf77f471f77af2' },
];

const VOICE_PACK_BYTES = VOICE_FILES.reduce((sum, file) => sum + file.bytes, 0);

/** The names are Shelf's own; the characters are the model authors'. */
const VOICE_CAST                                                    = {
  F5: ['Clara', 'Gentle'],
  M5: ['Edmund', 'Storyteller'],
  F1: ['Iris', 'Calm'],
  M4: ['Theo', 'Soft'],
  F2: ['Poppy', 'Bright'],
  M2: ['Magnus', 'Deep'],
  F3: ['Vivian', 'Announcer'],
  M3: ['Victor', 'Authoritative'],
  F4: ['Ada', 'Crisp'],
  M1: ['Felix', 'Lively'],
};
const VOICES = Object.keys(VOICE_CAST);
const voiceName = (id        )         => VOICE_CAST[id][0];
const voiceCharacter = (id        )         => VOICE_CAST[id][1];
const DEFAULT_VOICE = 'F5';
const RATES = [0.8, 0.9, 1, 1.15, 1.3, 1.5];

/** `page`: listen on the book's page instead of the full listening screen. */

/** Saved settings may be missing, old or hand-edited: never trust them. */
function normalizeNarrationSettings(value         )                    {
  const saved = (value ?? {})                              ;
  return {
    voice: VOICES.includes(String(saved.voice)) ? String(saved.voice) : DEFAULT_VOICE,
    rate: RATES.includes(Number(saved.rate)) ? Number(saved.rate) : 1,
    page: saved.page === true,
  };
}

// ---------------------------------------------------------------------------
// Text -> chunks
// ---------------------------------------------------------------------------

/** A paragraph or heading; `start` is its offset in the passage's text. */

/** What a reader hands over: one EPUB section, one PDF page or a text file. */

/** What is spoken in one go: usually a sentence. Offsets are passage-wide. */

const ABBREVIATIONS = new Set(
  'mr mrs ms dr prof sr jr st vs etc no vol fig pp ch capt col gen lt sgt rev hon messrs mme mlle inc ltd co viz cf'.split(' ')
);
const MAX_CHUNK = 220;
const MERGE_BELOW = 45;

/** Sentence spans inside one block of text. */
function splitSentences(text        )         {
  const spans         = [];
  const enders = /[.!?\u2026]+["'\u201d\u2019)\]]*(?=\s|$)/g;
  let start = 0;
  const push = (end        ) => {
    let from = start;
    while (from < end && /\s/.test(text[from])) from += 1;
    let to = end;
    while (to > from && /\s/.test(text[to - 1])) to -= 1;
    if (to > from) spans.push({ start: from, end: to });
    start = end;
  };
  for (let match = enders.exec(text); match; match = enders.exec(text)) {
    const end = match.index + match[0].length;
    const next = /\S/.exec(text.slice(end, end + 12));
    // `"Really?" he said` and `wait... no` carry on in the same sentence.
    if (next && /\p{Ll}/u.test(next[0])) continue;
    if (match[0] === '.') {
      const word = /([\p{L}]+)$/u.exec(text.slice(Math.max(0, match.index - 12), match.index))?.[1];
      if (word && next) {
        if (ABBREVIATIONS.has(word.toLowerCase()) && word.toLowerCase() !== 'no') continue;
        if (word.toLowerCase() === 'no' && /\d/.test(next[0])) continue;
        // Initials: "H. G. Wells". The pronoun "I." does end sentences.
        if (/^\p{Lu}$/u.test(word) && word !== 'I') continue;
      }
    }
    push(end);
  }
  push(text.length);
  return spans;
}

/** Breaks an over-long sentence where a reader would: ; : dash, then comma. */
function splitLong(text        , span      )         {
  const parts         = [];
  let { start } = span;
  while (span.end - start > MAX_CHUNK) {
    const slice = text.slice(start, start + MAX_CHUNK);
    let cut = -1;
    for (const pattern of [/[;:\u2014](?=\s|\S)|--/g, /,(?=\s)/g, /\s/g]) {
      for (const match of slice.matchAll(pattern)) {
        const at = (match.index ?? 0) + match[0].length;
        // Never leave a stump on either side of the cut.
        if (at >= 60 && span.end - start - at >= 25) cut = at;
      }
      if (cut > 0) break;
    }
    if (cut < 0) cut = MAX_CHUNK;
    parts.push({ start, end: start + cut });
    start += cut;
    while (start < span.end && /\s/.test(text[start])) start += 1;
  }
  if (start < span.end) parts.push({ start, end: span.end });
  return parts;
}

/** The text handed to the voice: same words, print artefacts removed. */
function toSpoken(raw        )         {
  return raw
    .normalize('NFKC')
    .replace(/\u00ad/g, '')
    .replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, '$1$2')
    .replace(/[\u201c\u201d\u00ab\u00bb]/g, '"')
    .replace(/[\u2018\u2019\u00b4`]/g, "'")
    // A dash is a beat, not a hyphen glued between two words.
    .replace(/\s*(?:\u2014|--+)\s*/g, ', ')
    .replace(/[\u2010-\u2013]/g, '-')
    .replace(/\[(?:\d+|\*|[a-z])\]/g, '')
    .replace(/[_*#|\\/<>{}~^=[\]\u2022]/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/,(?:\s*,)+/g, ',')
    .replace(/,\s*([.;:!?])/g, '$1')
    .replace(/^[,;:.\s]+/, '')
    .trim();
}

function wordSpans(text        , span      , base        )         {
  const words         = [];
  // Words joined by a dash ("night--and") are separate words to the ear.
  const pattern = /(?:(?!\u2014|--)\S)+/g;
  const slice = text.slice(span.start, span.end);
  for (const match of slice.matchAll(pattern)) {
    if (!/[\p{L}\p{N}]/u.test(match[0])) continue;
    const start = base + span.start + (match.index ?? 0);
    words.push({ start, end: start + match[0].length });
  }
  return words;
}

/** Repeatable "randomness", so pauses vary but a replay sounds the same. */
function jitter(seed        )         {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Silence a storyteller leaves after a chunk ending like this. */
function pauseAfter(text        , endsBlock         , heading         , seed        )         {
  const tail = text.replace(/["'\u201d\u2019)\]\s]+$/, '');
  const last = tail.slice(-1);
  let seconds        ;
  if (heading) seconds = 1.1;
  else if (endsBlock) seconds = /["\u201d]\s*$/.test(text) ? 0.6 : 0.8;
  else if (last === '\u2026' || tail.endsWith('...')) seconds = 0.65;
  else if (last === '?' || last === '!') seconds = 0.48;
  else if (last === '.') seconds = 0.42;
  else if (/[;:\u2014-]/.test(last)) seconds = 0.28;
  else if (last === ',') seconds = 0.16;
  else seconds = 0.08;
  return seconds * (0.85 + 0.3 * jitter(seed));
}

/** Splits a passage into chunks and decides how each one is delivered. */
function planChunks(blocks                  , from = 0)          {
  const chunks          = [];
  for (const block of blocks) {
    const groups                                      = [];
    for (const sentence of splitSentences(block.text)) {
      const last = groups[groups.length - 1];
      const lastLength = last ? last.span.end - last.span.start : 0;
      const length = sentence.end - sentence.start;
      // "No. No!" - very short sentences sound clipped on their own.
      if (last && Math.min(lastLength, length) < MERGE_BELOW && lastLength + length < 140) {
        last.span.end = sentence.end;
        last.sentences.push(sentence);
      } else if (length > MAX_CHUNK) {
        for (const part of splitLong(block.text, sentence)) {
          groups.push({ span: part, sentences: [sentence] });
        }
      } else {
        groups.push({ span: { ...sentence }, sentences: [sentence] });
      }
    }
    groups.forEach(({ span, sentences }, index) => {
      const raw = block.text.slice(span.start, span.end);
      const words = wordSpans(block.text, span, block.start);
      const spoken = toSpoken(raw);
      if (!words.length || !/[\p{L}\p{N}]/u.test(spoken)) return;
      chunks.push({
        start: block.start + span.start,
        end: block.start + span.end,
        spoken,
        sentences: sentences.map((s) => ({ start: block.start + s.start, end: block.start + s.end })),
        words,
        pause: pauseAfter(raw, index === groups.length - 1, Boolean(block.heading), block.start + span.end),
      });
    });
  }

  return startAt(chunks, from);
}

/** Drops what lies before `from`, preferring a sentence that starts there. */
function startAt(chunks         , from        )          {
  if (from <= 0) return chunks;
  const starts = chunks.findIndex((chunk) => chunk.start >= from);
  const covers = chunks.findIndex((chunk) => chunk.end > from);
  if (starts < 0) return covers < 0 ? [] : chunks.slice(covers);
  // One huge sentence can fill a page: do not skip far ahead of the reader.
  return chunks.slice(covers >= 0 && chunks[starts].start - from > 600 ? covers : starts);
}

/** Paragraphs of a plain text file. A single newline is just line wrapping. */
function blocksFromPlainText(text        )                   {
  const blocks                   = [];
  for (const match of text.matchAll(/\S[^\n]*(?:\r?\n(?![ \t]*\r?\n)[^\n]*)*/g)) {
    const body = match[0].trimEnd();
    if (!/[\p{L}\p{N}]/u.test(body)) continue;
    const heading = body.startsWith('#') || (body.length < 70 && !body.includes('\n') && !/[.!?,;:"'\u201d\u2019\u2026]$/.test(body));
    blocks.push({ start: match.index ?? 0, text: body, heading });
  }
  return blocks;
}

// ---------------------------------------------------------------------------
// Synthesis (ONNX Runtime: onnxruntime-node and onnxruntime-react-native
// share this API)
// ---------------------------------------------------------------------------

function describeModel(config             ) {
  return {
    sampleRate: config.ae.sample_rate,
    frame: config.ae.base_chunk_size * config.ttl.chunk_compress_factor,
    channels: config.ttl.latent_dim * config.ttl.chunk_compress_factor,
  };
}

function parseVoiceStyle(json           , Tensor                   )             {
  const tensor = (part                                     ) =>
    new Tensor('float32', Float32Array.from(part.data.flat(Infinity)            ), part.dims);
  return { ttl: tensor(json.style_ttl), dp: tensor(json.style_dp) };
}

/** Denoising passes: more is cleaner, each one costs the same time again. */
const STEPS = 8;

const LANGUAGES =
  'en ar bg cs da de el es et fi fr hi hr hu id it ko lt lv nl pl pt ro ru sk sl sv tr uk vi'.split(' ');

/** The voice's language tag for a book: "en-GB" -> en, unknown -> neutral. */
function voiceLanguage(code                    )         {
  if (!code) return 'en';
  const short = code.toLowerCase().split(/[-_]/)[0];
  return LANGUAGES.includes(short) ? short : 'na';
}

/** Characters the voice has no symbol for are dropped, not guessed at. */
function encodeText(text        , indexer          , lang        )           {
  const closed = /[.!?;:,'")]$/.test(text) ? text : `${text}.`;
  const tagged = `<${lang}>${closed.normalize('NFKD')}</${lang}>`;
  const ids           = [];
  for (let i = 0; i < tagged.length; i += 1) {
    const id = indexer[tagged.charCodeAt(i)];
    if (id !== undefined && id >= 0) ids.push(id);
  }
  return ids;
}

async function synthesize(
  model            ,
  style            ,
  spoken        ,
  lang        ,
  random               = Math.random
)                        {
  const { Tensor } = model;
  const ids = encodeText(spoken, model.indexer, lang);
  const textIds = new Tensor('int64', BigInt64Array.from(ids, (id) => BigInt(id)), [1, ids.length]);
  const textMask = new Tensor('float32', new Float32Array(ids.length).fill(1), [1, 1, ids.length]);

  const predicted = await model.duration.run({ text_ids: textIds, style_dp: style.dp, text_mask: textMask });
  const seconds = Number((predicted.duration.data                )[0]);
  const samples = Math.floor(seconds * model.sampleRate);
  const frames = Math.max(1, Math.ceil(samples / model.frame));
  const encoded = await model.encoder.run({ text_ids: textIds, style_ttl: style.ttl, text_mask: textMask });

  let latent = new Float32Array(model.channels * frames);
  for (let i = 0; i < latent.length; i += 1) {
    latent[i] = Math.sqrt(-2 * Math.log(Math.max(1e-10, random()))) * Math.cos(2 * Math.PI * random());
  }
  const shape = [1, model.channels, frames];
  const latentMask = new Tensor('float32', new Float32Array(frames).fill(1), [1, 1, frames]);
  const totalStep = new Tensor('float32', Float32Array.of(STEPS), [1]);
  for (let step = 0; step < STEPS; step += 1) {
    const result = await model.estimator.run({
      noisy_latent: new Tensor('float32', latent, shape),
      text_emb: encoded.text_emb,
      style_ttl: style.ttl,
      text_mask: textMask,
      latent_mask: latentMask,
      total_step: totalStep,
      current_step: new Tensor('float32', Float32Array.of(step), [1]),
    });
    latent = result.denoised_latent.data                             ;
  }
  const result = await model.vocoder.run({ latent: new Tensor('float32', latent, shape) });
  return (result.wav_tts.data                ).slice(0, samples);
}

// ---------------------------------------------------------------------------
// Audio -> clip with word timings
// ---------------------------------------------------------------------------

const HOP = 0.01;

/** Loudness per 10 ms, in dB. */
function loudness(audio              , sampleRate        )           {
  const hop = Math.round(sampleRate * HOP);
  const levels           = [];
  for (let i = 0; i < audio.length; i += hop) {
    const end = Math.min(audio.length, i + hop);
    let sum = 0;
    for (let k = i; k < end; k += 1) sum += audio[k] * audio[k];
    levels.push(10 * Math.log10(sum / (end - i) + 1e-12));
  }
  return levels;
}

/** Rough speaking time of a word, in syllable-like units. */
function wordWeight(word        )         {
  const plain = word.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '');
  const digits = plain.replace(/\D/g, '').length;
  const letters = plain.length - digits;
  const syllables = Math.max(letters ? 1 : 0, (plain.replace(/e$/, '').match(/[aeiouy]+/g) ?? []).length);
  return 0.35 + syllables * 0.75 + letters * 0.17 + digits * 1.4;
}

/**
 * When each word is spoken. The model reports no timings, so words get time
 * by their length, then the pauses actually heard in the audio are matched to
 * the punctuation that caused them. That pins every phrase in place and
 * leaves only small errors inside one.
 */
function timeWords(
  words                                      ,
  levels          ,
  from        ,
  to
)                                  {
  if (!words.length) return [];
  const peak = Math.max(...levels.slice(from, to + 1));
  const gaps                                   = [];
  for (let i = from; i <= to; i += 1) {
    if (levels[i] > peak - 28) continue;
    let end = i;
    while (end <= to && levels[end] <= peak - 28) end += 1;
    if (end - i >= 7 && end <= to) gaps.push({ start: i, end });
    i = end;
  }

  const weights = words.map((word) => wordWeight(word.text));
  const total = words.reduce((sum, word, i) => sum + weights[i] + (i < words.length - 1 ? word.gapAfter : 0), 0);
  const scale = (to + 1 - from) / total;
  const breaks                                       = [];
  let clock = 0;
  words.forEach((word, i) => {
    clock += weights[i];
    if (word.gapAfter > 0 && i < words.length - 1) {
      breaks.push({ word: i, expected: from + (clock + word.gapAfter / 2) * scale });
      clock += word.gapAfter;
    }
  });

  // Cheapest in-order pairing of punctuation with silences; either may stay
  // unmatched (a comma read straight through, a stop consonant's closure).
  const rows = breaks.length;
  const cols = gaps.length;
  const cost = Array.from({ length: rows + 1 }, () => new Array        (cols + 1).fill(0));
  const pairCost = (r        , c        ) =>
    Math.abs(breaks[r].expected - (gaps[c].start + gaps[c].end) / 2) - (gaps[c].end - gaps[c].start) * 0.5;
  const skipGap = (c        ) => (gaps[c].end - gaps[c].start) * 0.8;
  for (let r = 0; r <= rows; r += 1) {
    for (let c = 0; c <= cols; c += 1) {
      if (!r && !c) continue;
      cost[r][c] = Math.min(
        r ? cost[r - 1][c] + 35 : Infinity,
        c ? cost[r][c - 1] + skipGap(c - 1) : Infinity,
        r && c ? cost[r - 1][c - 1] + pairCost(r - 1, c - 1) : Infinity
      );
    }
  }
  const anchors                                                 = [];
  for (let r = rows, c = cols; r > 0 && c > 0; ) {
    if (cost[r][c] === cost[r - 1][c - 1] + pairCost(r - 1, c - 1)) {
      anchors.unshift({ word: breaks[r - 1].word, start: gaps[c - 1].start, end: gaps[c - 1].end });
      r -= 1;
      c -= 1;
    } else if (cost[r][c] === cost[r - 1][c] + 35) r -= 1;
    else c -= 1;
  }
  anchors.push({ word: words.length - 1, start: to + 1, end: to + 1 });

  const times                                  = [];
  let first = 0;
  let begin = from;
  for (const anchor of anchors) {
    const phrase = weights.slice(first, anchor.word + 1);
    // A phrase's last word is drawn out before the pause.
    phrase[phrase.length - 1] *= 1.2;
    const sum = phrase.reduce((a, b) => a + b, 0);
    let at = begin;
    for (const weight of phrase) {
      const until = at + (weight / sum) * (anchor.start - begin);
      times.push({ at: at * HOP, until: until * HOP });
      at = until;
    }
    first = anchor.word + 1;
    begin = anchor.end;
  }
  return times;
}

function gapWeight(between        )         {
  if (/[.!?\u2026]/.test(between)) return 2.4;
  if (/[;:\u2014]|--/.test(between)) return 1.8;
  if (/[,()]/.test(between)) return 1;
  return 0;
}

/** Trims the model's silence, adds the pause, and times the words. */
function renderChunk(
  audio              ,
  chunk       ,
  /** The chunk's own text, as printed. */
  raw        ,
  sampleRate
)           {
  const levels = loudness(audio, sampleRate);
  const peak = Math.max(...levels);
  let from = levels.findIndex((level, i) => level > peak - 30 && (levels[i + 1] ?? 0) > peak - 30);
  if (from < 0) from = 0;
  let to = levels.length - 1;
  while (to > from && levels[to] < peak - 34) to -= 1;

  const slice = (start        , end        ) => raw.slice(start - chunk.start, end - chunk.start);
  const words = chunk.words.map((word, i) => ({
    text: slice(word.start, word.end),
    gapAfter: gapWeight(
      slice(word.start, chunk.words[i + 1]?.start ?? chunk.end).replace(/^[\p{L}\p{N}]+/u, '')
    ),
  }));
  const times = timeWords(words, levels, from, to);

  const hop = Math.round(sampleRate * HOP);
  const speechStart = Math.max(0, (from - 5) * hop);
  const speechEnd = Math.min(audio.length, (to + 10) * hop);
  const speech = audio.slice(speechStart, speechEnd);
  const fade = Math.min(speech.length >> 1, Math.round(sampleRate * 0.02));
  for (let i = 0; i < fade; i += 1) {
    speech[i] *= i / fade;
    speech[speech.length - 1 - i] *= i / fade;
  }
  const samples = new Float32Array(speech.length + Math.round(chunk.pause * sampleRate));
  samples.set(speech, 0);
  const shift = -speechStart / sampleRate;
  return {
    samples,
    duration: samples.length / sampleRate,
    words: chunk.words.map((word, i) => ({ ...word, at: times[i].at + shift, until: times[i].until + shift })),
  };
}

/** 16-bit mono WAV, which every audio player on both platforms accepts. */
function encodeWav(samples              , sampleRate        )                          {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (at        , text        ) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(at + i, text.charCodeAt(i));
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  ascii(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i += 1) {
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  }
  return bytes;
}

// ---------------------------------------------------------------------------
// Playback
// ---------------------------------------------------------------------------

/** What to paint: the current sentence, and the word inside it. */

/** Where text comes from and where highlights go: one per reader type. */

/** One line of the moving text: a sentence, or part of a very long one. */

/** What is being said: lines around the voice, and the word inside `current`. */

const LINES_BEFORE = 2;
const LINES_AFTER = 4;

/** A line split at the spoken word, without the book's own line breaks. */
function lineParts(line      , wordStart        , wordEnd        )                           {
  const tidy = (text        ) => text.replace(/\s+/g, ' ');
  return [
    tidy(line.text.slice(0, wordStart)),
    tidy(line.text.slice(wordStart, wordEnd)),
    tidy(line.text.slice(wordEnd)),
  ];
}

const SLEEP_MINUTES = [10, 20, 30, 45, 60];
/** Stop after so many minutes of listening, or when the chapter ends. */

/** `left`: whole minutes still to go; null for the end of the chapter. */

/** The voice sinks over the timer's last seconds instead of breaking off. */
const FADE_SECONDS = 20;
const FADED = 0.2;

function sleepLabel(timer                   )         {
  if (!timer) return 'Sleep timer';
  return timer.left === null ? 'End of chapter' : `${timer.left} min left`;
}

/** `wanted`: the last run that asked for the clip. */

const AHEAD = 2;

/** The printed text of a chunk. */
function chunkText(passage         , chunk       )         {
  const block = passage.blocks.find((b) => chunk.start >= b.start && chunk.end <= b.start + b.text.length);
  return block ? block.text.slice(chunk.start - block.start, chunk.end - block.start) : chunk.spoken;
}

function linesOf({ passage, chunk }       )         {
  const block = passage.blocks.find((b) => chunk.start >= b.start && chunk.end <= b.start + b.text.length);
  if (!block) return [{ id: `${passage.key}:${chunk.start}`, text: chunk.spoken, start: chunk.start }];
  const spans = chunk.sentences.some((s) => s.end - s.start > MAX_CHUNK) ? [chunk] : chunk.sentences;
  return spans.map(({ start, end }) => ({
    id: `${passage.key}:${start}`,
    text: block.text.slice(start - block.start, end - block.start),
    start,
  }));
}

/**
 * Reads a source aloud chunk by chunk, preparing the next ones while the
 * current one plays. Every start or stop takes a new token; work belonging to
 * an older token notices and quietly gives up.
 */
class Narrator {
  state                 = { status: 'idle', error: null };
          token = 0;
          entries          = [];
          index = 0;
          ended = false;
          rate = 1;
          paused = false;
  /** Paused between two chunks: nothing is loaded that could resume. */
          held = false;
          sleep                                                  = null;
          spoken                    = null;
          loading                       = null;
          queue                   = Promise.resolve();
          source                 ;
          output                 ;
          makeClip                                                   ;
          onState                                 ;
          onText                                   ;
          onSleep                                    ;

  constructor(options

   ) {
    this.source = options.source;
    this.output = options.output;
    this.makeClip = options.makeClip;
    this.onState = options.onState;
    this.onText = options.onText ?? (() => {});
    this.onSleep = options.onSleep ?? (() => {});
  }

  /** Starts, or starts over, from what is on screen. */
  start()       {
    this.reset();
    this.run(this.token);
  }

  stop()       {
    this.reset();
    this.silence();
    this.set('idle');
  }

  pause()       {
    if (this.state.status !== 'playing' && this.state.status !== 'loading') return;
    this.paused = true;
    this.output.pause();
    this.set('paused');
  }

  resume()       {
    if (!this.paused) return;
    this.paused = false;
    if (this.held) {
      this.held = false;
      this.run(this.token);
      return;
    }
    this.set('playing');
    this.output.resume();
  }

  /** Counts listening time, so a pause does not use it up. */
  setSleep(choice                    )       {
    this.sleep = choice === null ? null : { choice, seconds: choice === 'chapter' ? 0 : choice * 60 };
    this.output.setVolume(1);
    this.tellSleep();
  }

  /** The page was turned by hand: carry on from there. */
  moved()       {
    if (this.state.status === 'idle') return;
    const wasPaused = this.paused;
    this.reset();
    if (wasPaused) this.stop();
    else this.run(this.token);
  }

  skip(delta        )       {
    if (this.state.status === 'idle' || !this.entries.length) return;
    const target = Math.max(0, Math.min(this.entries.length, this.index + delta));
    this.token += 1;
    this.paused = false;
    this.held = false;
    this.output.stop();
    this.index = target;
    this.run(this.token);
  }

  setRate(rate        )       {
    this.rate = rate;
    this.output.setRate(rate);
  }

  /** The voice changed: prepared clips are in the old one. */
  refresh()       {
    if (this.state.status === 'idle') return;
    this.token += 1;
    this.held = this.paused;
    this.output.stop();
    this.entries.forEach((entry) => this.drop(entry));
    if (!this.held) this.run(this.token);
  }

          reset()       {
    this.token += 1;
    this.output.stop();
    this.entries.forEach((entry) => this.drop(entry));
    this.entries = [];
    this.index = 0;
    this.ended = false;
    this.paused = false;
    this.held = false;
    this.loading = null;
  }

  /** Nothing is being read any more. */
          silence()       {
    this.source.mark(null);
    this.spoken = null;
    this.onText(null);
    if (this.sleep) this.setSleep(null);
  }

          tellSleep()       {
    const { sleep } = this;
    this.onSleep(
      sleep && {
        choice: sleep.choice,
        left: sleep.choice === 'chapter' ? null : Math.max(1, Math.ceil(sleep.seconds / 60)),
      }
    );
  }

  /** `seconds` more have been heard. */
          countDown(seconds        )       {
    const { sleep } = this;
    if (!sleep || sleep.choice === 'chapter' || sleep.seconds <= 0) return;
    const before = Math.ceil(sleep.seconds / 60);
    sleep.seconds -= seconds;
    if (sleep.seconds < FADE_SECONDS) {
      this.output.setVolume(Math.max(FADED, sleep.seconds / FADE_SECONDS));
    }
    if (sleep.seconds > 0 && Math.ceil(sleep.seconds / 60) !== before) this.tellSleep();
  }

  /** Between two chunks: is it time to sleep? Never in mid-sentence. */
          asleep(finished       )          {
    const { sleep } = this;
    if (!sleep) return false;
    if (sleep.choice !== 'chapter') return sleep.seconds <= 0;
    return this.entries[this.index]?.passage !== finished.passage;
  }

  /** Reports the spoken word, with the lines around it. */
          tell(entry       , word      )       {
    const lines = linesOf(entry);
    const line = lines.find((l) => word.start >= l.start && word.start < l.start + l.text.length) ?? lines[0];
    let { spoken } = this;
    if (spoken?.lines[spoken.current].id !== line.id) {
      const near = this.entries
        .slice(Math.max(0, this.index - LINES_BEFORE), this.index + LINES_AFTER + 1)
        .flatMap(linesOf);
      const at = near.findIndex((l) => l.id === line.id);
      const first = Math.max(0, at - LINES_BEFORE);
      spoken = {
        lines: near.slice(first, at + LINES_AFTER + 1),
        current: at - first,
        wordStart: 0,
        wordEnd: 0,
      };
    }
    this.spoken = {
      ...spoken,
      wordStart: Math.max(0, word.start - line.start),
      wordEnd: Math.max(0, word.end - line.start),
    };
    this.onText(this.spoken);
  }

          drop(entry       )       {
    entry.clip?.then((clip) => clip.release()).catch(() => {});
    entry.clip = null;
  }

          set(status                 , error                = null)       {
    if (this.state.status === status && this.state.error === error) return;
    this.state = { status, error };
    this.onState(this.state);
  }

  /** Appends the next passage. Passages without words are stepped over. */
          extend(token        )                {
    if (this.ended) return Promise.resolve();
    if (this.loading) return this.loading;
    const work = (async () => {
      let after = this.entries[this.entries.length - 1]?.passage.key ?? null;
      let where                  = after === null ? 'here' : 'next';
      for (;;) {
        const passage = await this.source.load(where, after);
        if (token !== this.token) return;
        if (!passage) {
          this.ended = true;
          return;
        }
        const chunks = planChunks(passage.blocks, passage.from);
        if (chunks.length) {
          this.entries.push(...chunks.map((chunk) => ({ passage, chunk, clip: null, wanted: 0 })));
          return;
        }
        after = passage.key;
        where = 'next';
      }
    })();
    this.loading = work;
    const clear = () => {
      if (this.loading === work) this.loading = null;
    };
    work.then(clear, clear);
    return work;
  }

  /** One synthesis at a time; requests that went stale are never started. */
          prepare(entry       , token        )                {
    // Skipping quickly asks again for a clip that is still queued: it stays wanted.
    entry.wanted = token;
    if (!entry.clip) {
      const clip                = this.queue.then(() => {
        if (entry.clip !== clip) throw new Error('cancelled');
        if (entry.wanted !== this.token) {
          entry.clip = null;
          throw new Error('cancelled');
        }
        return this.makeClip(entry.chunk, entry.passage);
      });
      this.queue = clip.catch(() => {});
      clip.catch(() => {
        if (entry.clip === clip) entry.clip = null;
      });
      entry.clip = clip;
    }
    return entry.clip;
  }

          async run(token        )                {
    try {
      while (token === this.token) {
        if (this.index >= this.entries.length) {
          if (!this.paused) this.set('loading');
          await this.extend(token);
          if (token !== this.token) return;
          if (this.index >= this.entries.length) {
            this.stop();
            return;
          }
        }
        const entry = this.entries[this.index];
        if (!this.paused && !entry.clip) this.set('loading');
        this.tell(entry, { start: entry.chunk.start, end: entry.chunk.start });
        const ready = this.prepare(entry, token);
        for (let i = 1; i <= AHEAD; i += 1) {
          const next = this.entries[this.index + i];
          if (next) this.prepare(next, token).catch(() => {});
        }
        if (this.source.quiet && this.index + AHEAD >= this.entries.length) {
          this.extend(token).catch(() => {});
        }
        const clip = await ready;
        if (token !== this.token) return;
        if (!this.paused) this.set('playing');
        let current = -1;
        let heard = 0;
        const hear = (seconds        ) => {
          const now = Math.min(seconds, clip.duration);
          if (now > heard) this.countDown((now - heard) / this.rate);
          heard = Math.max(heard, now);
        };
        const played = this.output.play(clip, this.rate, (seconds) => {
          if (token !== this.token) return;
          hear(seconds);
          let at = current;
          while (at + 1 < clip.words.length && clip.words[at + 1].at <= seconds) at += 1;
          if (at === current || at < 0) return;
          current = at;
          const word = clip.words[at];
          const { chunk, passage } = entry;
          const sentence = chunk.sentences.find((s) => word.start >= s.start && word.start < s.end) ?? chunk;
          this.source.mark({
            key: passage.key,
            start: sentence.start,
            end: sentence.end,
            wordStart: word.start,
            wordEnd: word.end,
          });
          this.tell(entry, word);
        });
        // Pressing pause while the clip was still being prepared.
        if (this.paused) this.output.pause();
        await played;
        if (token !== this.token) return;
        hear(clip.duration);
        this.drop(entry);
        this.index += 1;
        if (this.asleep(entry)) {
          this.setSleep(null);
          this.held = true;
          this.paused = true;
          this.output.pause();
          this.set('paused');
          return;
        }
      }
    } catch (error) {
      if (token !== this.token) return;
      this.reset();
      this.silence();
      this.set('idle', error instanceof Error ? error.message : String(error));
    }
  }
}

/** Lets a voice introduce itself, without touching the book being read. */
class VoicePreview {
  /** The voice being prepared or heard. */
  voice                = null;
          token = 0;
          output                 ;
          makeClip                                                                  ;
          onChange                                                      ;

  constructor(options

   ) {
    this.output = options.output;
    this.makeClip = options.makeClip;
    this.onChange = options.onChange;
  }

  async play(voice        )                {
    this.stop();
    const token = this.token;
    this.set(voice);
    const text = `I'm ${voiceName(voice)}. Settle in, and I'll read to you.`;
    const passage          = { key: 'preview', from: 0, blocks: [{ start: 0, text }], lang: 'en' };
    let error                = null;
    try {
      for (const chunk of planChunks(passage.blocks)) {
        const clip = await this.makeClip(chunk, passage, voice);
        try {
          if (token !== this.token) return;
          await this.output.play(clip, 1, () => {});
        } finally {
          clip.release();
        }
        if (token !== this.token) return;
      }
    } catch (e) {
      if (token !== this.token) return;
      error = e instanceof Error ? e.message : String(e);
    }
    this.set(null, error);
  }

  stop()       {
    this.token += 1;
    this.output.stop();
    if (this.voice) this.set(null);
  }

          set(voice               , error                = null)       {
    this.voice = voice;
    this.onChange(voice, error);
  }
}

// ---------------------------------------------------------------------------
// Readers living in another document (WebView / iframe)
// ---------------------------------------------------------------------------

/**
 * A source whose text sits behind a message channel. `send` posts to the page
 * script (narrationPage.js); feed everything the page posts back to `receive`.
 */
function createRemoteSource(send                           , quiet         ) {
  const waiting = new Map                                                           ();
  let counter = 0;
  return {
    source: {
      quiet,
      load(where, after) {
        return new Promise((resolve, reject) => {
          counter += 1;
          const requestId = counter;
          const timer = setTimeout(() => {
            waiting.delete(requestId);
            reject(new Error('The page did not answer. Try again once the book has opened.'));
          }, 15000);
          waiting.set(requestId, (passage, error) => {
            clearTimeout(timer);
            if (error) reject(new Error(error));
            else resolve(passage);
          });
          send({ type: 'narration:load', requestId, where, after });
        });
      },
      mark(mark) {
        send({ type: 'narration:mark', mark });
      },
    }                   ,
    receive(message

     )       {
      if (message.type !== 'narration:passage') return;
      const requestId = Number(message.requestId);
      waiting.get(requestId)?.(message.passage ?? null, message.error);
      waiting.delete(requestId);
    },
  };
}


const api = { VOICE_PACK_URL, VOICE_LICENSE_URL, VOICE_FILES, VOICE_PACK_BYTES, VOICES, voiceName, voiceCharacter, DEFAULT_VOICE, RATES, normalizeNarrationSettings, splitSentences, toSpoken, pauseAfter, planChunks, blocksFromPlainText, describeModel, parseVoiceStyle, voiceLanguage, encodeText, synthesize, timeWords, renderChunk, encodeWav, lineParts, SLEEP_MINUTES, sleepLabel, chunkText, Narrator, VoicePreview, createRemoteSource };
if (typeof module === 'object' && module.exports) module.exports = api;
else root.NarrationCore = api;
})(globalThis);
