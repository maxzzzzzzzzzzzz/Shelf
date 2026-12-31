import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  Narrator,
  VoicePreview,
  blocksFromPlainText,
  chunkText,
  createRemoteSource,
  encodeText,
  encodeWav,
  lineParts,
  normalizeNarrationSettings,
  planChunks,
  renderChunk,
  splitSentences,
  timeWords,
  toSpoken,
  type Clip,
  type Mark,
  type NarrationBlock,
  type Passage,
  type SleepTimer,
  type SpokenText,
} from '../src/lib/narration.ts';

const sentences = (text: string) => splitSentences(text).map((s) => text.slice(s.start, s.end));

test('sentences end at full stops, not at titles, initials or numbers', () => {
  assert.deepEqual(sentences('Mr. Darcy bowed. He left.'), ['Mr. Darcy bowed.', 'He left.']);
  assert.deepEqual(sentences('It cost 3.50 today. Cheap!'), ['It cost 3.50 today.', 'Cheap!']);
});

test('closing quotes stay with their sentence', () => {
  assert.deepEqual(sentences('"Go!" He ran.'), ['"Go!"', 'He ran.']);
});

test('every word of the text is planned exactly once, at its place in the text', () => {
  const text =
    'It was late. "Are you awake?" she asked, and he nodded.\n\n' +
    `${'A very long sentence, with many parts, '.repeat(20)}ends here.\n\nThe end.`;
  const blocks = blocksFromPlainText(text);
  const words = planChunks(blocks).flatMap((chunk) => chunk.words);
  const printed = words.map((word) => text.slice(word.start, word.end)).join(' ');
  assert.equal(printed.replace(/\W+/g, ' ').trim(), text.replace(/\W+/g, ' ').trim());
  for (let i = 1; i < words.length; i += 1) assert.ok(words[i].start >= words[i - 1].end);
});

test('planning from the middle skips what was read, starting at a sentence', () => {
  const text =
    'The first sentence is about the rain that fell all night long. ' +
    'Two dogs slept by the door until the morning finally came around. ' +
    'Three birds sat on the wall and watched them for a good while.';
  const [first] = planChunks(blocksFromPlainText(text), text.indexOf('Two'));
  assert.ok(text.slice(first.start).startsWith('Two'));
});

test('every chunk is followed by a pause', () => {
  const text = 'The rain had stopped before dawn, and the street was quiet again at last. '.repeat(20);
  const chunks = planChunks(blocksFromPlainText(text));
  assert.ok(chunks.every((chunk) => chunk.pause > 0));
});

test('spoken text drops characters the voice does not know how to say', () => {
  assert.ok(!/[_*\n]/.test(toSpoken('a _quiet_\nplace')));
  assert.deepEqual(encodeText('\u{1F600}', [], 'en'), []);
});

test('word times rise, stay inside the speech and wait at real silences', () => {
  const quiet = 40;
  const levels = Array.from({ length: 100 }, (_, i) => (i >= quiet && i < quiet + 20 ? -80 : -20));
  const times = timeWords(
    [
      { text: 'Hello', gapAfter: 3 },
      { text: 'world', gapAfter: 0 },
    ],
    levels,
    0,
    99
  );
  assert.equal(times.length, 2);
  assert.ok(times[0].until <= times[1].at);
  const total = times[1].until;
  // The second word starts after the silence, not in the middle of it.
  assert.ok(times[1].at / total > 0.5, JSON.stringify(times));
});

test('a rendered chunk is speech plus its pause, with nothing in front', () => {
  const rate = 44100;
  const text = 'The quiet house slept.';
  const [planned] = planChunks(blocksFromPlainText(text));
  const audio = Float32Array.from({ length: rate }, (_, i) => 0.3 * Math.sin(i / 20));
  const plain = renderChunk(audio, planned, text, rate);
  assert.ok(plain.words[0].at < 0.1);
  assert.equal(plain.words.length, 4);
  assert.ok(plain.duration >= planned.pause + 0.9);
  assert.ok(plain.samples.every(Number.isFinite));
});

test('writes a valid WAV header', () => {
  const wav = encodeWav(Float32Array.of(0, 1, -1, 2), 44100);
  const view = new DataView(wav.buffer);
  assert.equal(String.fromCharCode(...wav.subarray(0, 4)), 'RIFF');
  assert.equal(view.getUint32(24, true), 44100);
  assert.equal(view.getUint32(40, true), 8);
  assert.equal(wav.length, 52);
  assert.equal(view.getInt16(50, true), view.getInt16(46, true)); // clipped, not wrapped
});

test('damaged settings fall back to defaults', () => {
  const defaults = normalizeNarrationSettings(null);
  assert.deepEqual(normalizeNarrationSettings({ voice: 'nope', rate: 99 }), defaults);
  assert.equal(normalizeNarrationSettings({ rate: 1.5 }).rate, 1.5);
});

// ----------------------------------------------------------------- Narrator

const block = (text: string): NarrationBlock[] => [{ start: 0, text }];

function setup(passages: Passage[], options: { fail?: boolean; seconds?: number } = {}) {
  const spoken: string[] = [];
  const marks: (Mark | null)[] = [];
  const released: string[] = [];
  const states: string[] = [];
  const texts: (SpokenText | null)[] = [];
  const sleeps: (SleepTimer | null)[] = [];
  const volumes: number[] = [];
  let finish: (() => void) | null = null;
  let error: string | null = null;
  const narrator = new Narrator({
    source: {
      quiet: true,
      load: async (where, after) =>
        where === 'here'
          ? passages[0]
          : (passages[passages.findIndex((p) => p.key === after) + 1] ?? null),
      mark: (mark) => marks.push(mark),
    },
    output: {
      play: (clip, _rate, onTime) =>
        new Promise((resolve) => {
          spoken.push(clip.uri);
          onTime(100);
          finish = resolve;
        }),
      pause() {},
      resume() {},
      setRate() {},
      setVolume: (volume) => volumes.push(volume),
      stop: () => finish?.(),
    },
    makeClip: async (chunk, passage): Promise<Clip> => {
      if (options.fail) throw new Error('no voice');
      const uri = chunkText(passage, chunk);
      return {
        uri,
        duration: options.seconds ?? 1,
        words: chunk.words.map((word) => ({ ...word, at: 0, until: 1 })),
        release: () => released.push(uri),
      };
    },
    onState: (state) => {
      states.push(state.status);
      error = state.error;
    },
    onText: (text) => texts.push(text),
    onSleep: (timer) => sleeps.push(timer),
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
  const next = async () => {
    finish?.();
    await settle();
  };
  return { narrator, spoken, marks, released, states, texts, sleeps, volumes, settle, next, error: () => error };
}

test('reads passage after passage, marks words and stops at the end', async () => {
  const t = setup([
    { key: 'a', from: 0, blocks: block('First page.') },
    { key: 'empty', from: 0, blocks: [] },
    { key: 'b', from: 0, blocks: block('Second page.') },
  ]);
  t.narrator.start();
  await t.settle();
  await t.next();
  assert.deepEqual(t.spoken, ['First page.', 'Second page.']);
  assert.equal(t.marks[0]?.key, 'a');
  await t.next();
  assert.equal(t.narrator.state.status, 'idle');
  assert.equal(t.marks.at(-1), null);
  assert.deepEqual(t.released, t.spoken);
});

test('pause holds, resume continues, stop clears', async () => {
  const t = setup([{ key: 'a', from: 0, blocks: block('Only page.') }]);
  t.narrator.start();
  await t.settle();
  t.narrator.pause();
  assert.equal(t.narrator.state.status, 'paused');
  t.narrator.resume();
  assert.equal(t.narrator.state.status, 'playing');
  t.narrator.stop();
  await t.settle();
  assert.equal(t.narrator.state.status, 'idle');
  assert.equal(t.spoken.length, 1);
});

test('a synthesis error is shown instead of looping', async () => {
  const t = setup([{ key: 'a', from: 0, blocks: block('Only page.') }], { fail: true });
  t.narrator.start();
  await t.settle();
  assert.equal(t.narrator.state.status, 'idle');
  assert.equal(t.error(), 'no voice');
});

test('the remote source pairs answers with requests', async () => {
  const sent: { type?: string; requestId?: number }[] = [];
  const remote = createRemoteSource((message) => sent.push(message), false);
  const loading = remote.source.load('here', null);
  remote.receive({ type: 'location' });
  remote.receive({ type: 'narration:passage', requestId: 999, passage: null });
  const passage = { key: '3', from: 0, blocks: [] };
  remote.receive({ type: 'narration:passage', requestId: sent[0].requestId, passage });
  assert.deepEqual(await loading, passage);
  const failing = remote.source.load('next', '3');
  remote.receive({ type: 'narration:passage', requestId: sent[1].requestId, error: 'closed' });
  await assert.rejects(failing, /closed/);
});

test('tells which line and word is spoken, with the lines around it', async () => {
  const text = 'The first sentence is long enough to stand alone here.\nThe second   sentence is long enough to stand alone too.';
  const t = setup([{ key: 'a', from: 0, blocks: block(text) }]);
  t.narrator.start();
  await t.settle();
  await t.next();
  const spoken = t.texts.at(-1);
  assert.ok(spoken);
  assert.equal(spoken.lines.length, 2);
  assert.equal(spoken.current, 1);
  const [before, word, after] = lineParts(spoken.lines[1], spoken.wordStart, spoken.wordEnd);
  assert.equal(before + word + after, 'The second sentence is long enough to stand alone too.');
  assert.match(word, /^too/);
  t.narrator.stop();
  assert.equal(t.texts.at(-1), null);
});

const longText = 'This sentence is just long enough to be read alone. '.repeat(8).trim();

test('the sleep timer fades, waits for the sentence to end, and can be resumed', async () => {
  const t = setup([{ key: 'a', from: 0, blocks: block(longText) }], { seconds: 25 });
  t.narrator.setRate(1);
  t.narrator.start();
  t.narrator.setSleep(1);
  assert.deepEqual(t.sleeps.at(-1), { choice: 1, left: 1 });
  await t.settle();
  await t.next();
  assert.equal(t.narrator.state.status, 'playing');
  await t.next();
  assert.ok(Math.min(...t.volumes) < 1);
  await t.next();
  assert.equal(t.spoken.length, 3);
  assert.equal(t.narrator.state.status, 'paused');
  assert.equal(t.sleeps.at(-1), null);
  assert.equal(t.volumes.at(-1), 1);
  t.narrator.resume();
  await t.settle();
  assert.equal(t.spoken.length, 4);
  assert.equal(t.narrator.state.status, 'playing');
});

test('sleeping at the end of the chapter stops before the next one', async () => {
  const t = setup([
    { key: 'a', from: 0, blocks: block('First chapter.') },
    { key: 'b', from: 0, blocks: block('Second chapter.') },
  ]);
  t.narrator.start();
  t.narrator.setSleep('chapter');
  await t.settle();
  await t.next();
  assert.deepEqual(t.spoken, ['First chapter.']);
  assert.equal(t.narrator.state.status, 'paused');
  t.narrator.skip(-1);
  await t.settle();
  assert.equal(t.spoken.at(-1), 'First chapter.');
});

test('a voice preview plays, and a second one replaces it', async () => {
  let finish: (() => void) | null = null;
  const heard: string[] = [];
  const changes: (string | null)[] = [];
  let released = 0;
  const preview = new VoicePreview({
    output: {
      play: () => new Promise((resolve) => { finish = resolve; }),
      pause() {}, resume() {}, setRate() {}, setVolume() {},
      stop: () => finish?.(),
    },
    makeClip: async (chunk, _passage, voice) => {
      heard.push(`${voice}: ${chunk.spoken}`);
      return { uri: '', duration: 1, words: [], release: () => { released += 1; } };
    },
    onChange: (voice) => changes.push(voice),
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
  preview.play('F5');
  await settle();
  preview.play('M5');
  await settle();
  assert.equal(preview.voice, 'M5');
  assert.equal(heard.length, 2);
  assert.match(heard[1], /Edmund/);
  finish!();
  await settle();
  assert.deepEqual(changes, ['F5', null, 'M5', null]);
  assert.equal(released, 2);
});

test('changing the voice while paused stays quiet until resumed', async () => {
  const t = setup([{ key: 'a', from: 0, blocks: block('Only page.') }]);
  t.narrator.start();
  await t.settle();
  t.narrator.pause();
  t.narrator.refresh();
  await t.settle();
  assert.equal(t.spoken.length, 1);
  assert.equal(t.narrator.state.status, 'paused');
  t.narrator.resume();
  await t.settle();
  assert.equal(t.spoken.length, 2);
});

test('skipping again before the next sentence is ready keeps reading', async () => {
  const t = setup([{ key: 'a', from: 0, blocks: block(longText) }]);
  t.narrator.start();
  await t.settle();
  for (let i = 0; i < 4; i += 1) t.narrator.skip(1);
  await t.settle();
  assert.equal(t.error(), null);
  assert.equal(t.narrator.state.status, 'playing');
  assert.equal(t.spoken.length, 2);
});
