/**
 * Read aloud, desktop UI: the player bar under the reader's top bar. The
 * logic lives in NarrationCore (shared with mobile) and ShelfNarration
 * (finding and highlighting text); this file connects them to this window.
 */
const NARRATION_KEY = 'shelf:narration';
const NARRATION_COLORS = { sentence: '#f3e3c9', word: '#e9b768' };

const narration = {
  narrator: null,
  source: null,
  remote: null,
  settings: NarrationCore.normalizeNarrationSettings(null),
};

/** Plays WAV clips through one <audio> element. */
function createAudioOutput() {
  const audio = new Audio();
  let settle = null;
  let timer = null;
  const finish = (error) => {
    clearInterval(timer);
    const done = settle;
    settle = null;
    if (error) done?.reject(error);
    else done?.resolve();
  };
  audio.addEventListener('ended', () => finish());
  audio.addEventListener('error', () => {
    if (settle) finish(new Error('Could not play the audio.'));
  });
  const start = () =>
    audio.play().catch((error) => {
      // pause() or stop() right after play() rejects it; that is expected.
      if (error.name !== 'AbortError') finish(error);
    });
  return {
    play(clip, rate, onTime) {
      return new Promise((resolve, reject) => {
        settle = { resolve, reject };
        audio.src = clip.uri;
        audio.defaultPlaybackRate = rate;
        audio.playbackRate = rate;
        timer = setInterval(() => onTime(audio.currentTime + 0.03), 40);
        start();
      });
    },
    pause: () => audio.pause(),
    resume: () => {
      if (settle) start();
    },
    setRate(rate) {
      audio.defaultPlaybackRate = rate;
      audio.playbackRate = rate;
    },
    stop() {
      audio.pause();
      finish();
    },
  };
}

async function makeNarrationClip(chunk, passage) {
  const result = await api.speak({
    chunk,
    raw: NarrationCore.chunkText(passage, chunk),
    voice: narration.settings.voice,
    lang: passage.lang,
  });
  if (!result.ok) throw new Error(result.error);
  const uri = URL.createObjectURL(new Blob([result.wav], { type: 'audio/wav' }));
  return { uri, duration: result.duration, words: result.words, release: () => URL.revokeObjectURL(uri) };
}

/** Called by the reader once a book is on screen. */
function attachNarration(source, remote = null) {
  detachNarration();
  narration.source = source;
  narration.remote = remote;
  narration.narrator = new NarrationCore.Narrator({
    source,
    output: createAudioOutput(),
    makeClip: makeNarrationClip,
    onState: renderNarration,
  });
  narration.narrator.setRate(narration.settings.rate);
  $('listenBtn').classList.remove('hidden');
}

/** Called when the book closes: silence, and give the model's memory back. */
function detachNarration() {
  narration.narrator?.stop();
  if (narration.narrator) api.releaseVoice();
  narration.narrator = null;
  narration.source = null;
  narration.remote = null;
  $('listenBtn').classList.add('hidden');
  $('narrationBar').classList.add('hidden');
}

function attachEpubNarration(epubBook, epubRendition) {
  const source = ShelfNarration.epubSource({
    book: epubBook,
    rendition: epubRendition,
    colors: NARRATION_COLORS,
    onMoved: () => narration.narrator?.moved(),
  });
  epubRendition.on('relocated', source.relocated);
  attachNarration(source);
}

function attachTextNarration(root) {
  attachNarration(
    ShelfNarration.textSource({
      root,
      colors: NARRATION_COLORS,
      split: NarrationCore.blocksFromPlainText,
    })
  );
}

function attachPdfNarration(frame) {
  const remote = NarrationCore.createRemoteSource(
    (message) => frame.contentWindow?.postMessage(JSON.stringify(message), '*'),
    true
  );
  attachNarration(remote.source, remote);
}

/** Showing or hiding the bar changes the page's height: re-flow the book. */
function toggleNarrationBar(visible) {
  const bar = $('narrationBar');
  if (bar.classList.contains('hidden') !== visible) return;
  bar.classList.toggle('hidden', !visible);
  window.dispatchEvent(new Event('resize'));
}

function renderNarration() {
  const state = narration.narrator?.state ?? { status: 'idle', error: null };
  const busy = state.status === 'playing' || state.status === 'loading';
  $('narrationPlay').textContent = busy ? '❚❚' : '▶';
  $('narrationPlay').setAttribute('aria-label', busy ? 'Pause reading aloud' : 'Read aloud');
  $('narrationStatus').textContent =
    state.error ||
    { idle: 'Ready', loading: 'Preparing voice…', playing: 'Reading aloud', paused: 'Paused' }[state.status];
  $('narrationStatus').classList.toggle('dangerText', Boolean(state.error));
}

function renderVoiceDownload(ratio) {
  const active = ratio !== null;
  $('narrationProgress').classList.toggle('hidden', !active);
  $('narrationProgress').value = ratio ?? 0;
  $('narrationDownload').classList.toggle('hidden', active);
  $('narrationCancel').classList.toggle('hidden', !active);
}

function showVoiceSetup(status) {
  const megabytes = Math.round(status.bytes / 1e6);
  $('narrationSetup').classList.toggle('hidden', status.ready);
  $('narrationPlayer').classList.toggle('hidden', !status.ready);
  $('narrationSetupText').textContent =
    `Shelf can read to you in a natural AI voice. It needs one ${megabytes} MB download; after that it works offline and your books stay on this PC. By downloading you accept the voice licence and its use limits.`;
  renderVoiceDownload(status.downloading ? 0 : null);
}

async function openNarration() {
  if (!$('narrationBar').classList.contains('hidden')) {
    closeNarration();
    return;
  }
  const status = await api.voiceStatus();
  showVoiceSetup(status);
  toggleNarrationBar(true);
  renderNarration();
  if (status.ready) narration.narrator?.start();
}

function closeNarration() {
  narration.narrator?.stop();
  toggleNarrationBar(false);
}

async function downloadVoice() {
  renderVoiceDownload(0);
  const result = await api.downloadVoice();
  showVoiceSetup(await api.voiceStatus());
  if (result.ok) {
    renderNarration();
    if (!$('narrationBar').classList.contains('hidden')) narration.narrator?.start();
  } else if (!result.canceled) {
    $('narrationSetupText').textContent = result.error;
  }
}

function saveNarrationSettings(change) {
  narration.settings = NarrationCore.normalizeNarrationSettings({ ...narration.settings, ...change });
  localStorage.setItem(NARRATION_KEY, JSON.stringify(narration.settings));
}

function bindNarration() {
  try {
    saveNarrationSettings(JSON.parse(localStorage.getItem(NARRATION_KEY) || '{}'));
  } catch {
    saveNarrationSettings({});
  }
  const voices = $('narrationVoice');
  for (const id of NarrationCore.VOICES) voices.add(new Option(NarrationCore.VOICE_NAMES[id], id));
  voices.value = narration.settings.voice;
  voices.addEventListener('change', () => {
    saveNarrationSettings({ voice: voices.value });
    narration.narrator?.refresh();
  });
  const rates = $('narrationRate');
  for (const rate of NarrationCore.RATES) rates.add(new Option(`${rate}×`, String(rate)));
  rates.value = String(narration.settings.rate);
  rates.addEventListener('change', () => {
    saveNarrationSettings({ rate: Number(rates.value) });
    narration.narrator?.setRate(narration.settings.rate);
  });

  $('listenBtn').addEventListener('click', openNarration);
  $('narrationClose').addEventListener('click', closeNarration);
  $('narrationBack').addEventListener('click', () => narration.narrator?.skip(-1));
  $('narrationForward').addEventListener('click', () => narration.narrator?.skip(1));
  $('narrationPlay').addEventListener('click', () => {
    const { narrator } = narration;
    if (!narrator) return;
    if (narrator.state.status === 'idle') narrator.start();
    else if (narrator.state.status === 'paused') narrator.resume();
    else narrator.pause();
  });
  $('narrationDownload').addEventListener('click', downloadVoice);
  $('narrationCancel').addEventListener('click', () => api.cancelVoiceDownload());
  $('narrationLicense').addEventListener('click', () => api.openUpdate(NarrationCore.VOICE_LICENSE_URL));
  $('removeVoiceBtn').addEventListener('click', async () => {
    closeNarration();
    await api.removeVoice();
    toast('Voice deleted. You can download it again from Listen.');
  });
  api.onVoiceProgress((ratio) => renderVoiceDownload(ratio));
  window.addEventListener('message', (event) => {
    if (!narration.remote || typeof event.data !== 'string') return;
    try {
      narration.remote.receive(JSON.parse(event.data));
    } catch {}
  });
}
