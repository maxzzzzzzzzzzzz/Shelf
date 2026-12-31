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
  text: null, // what is being said, for the listening screen
  sleep: null,
  chapters: false, // the book tells us where chapters end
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
    setVolume(volume) {
      audio.volume = volume;
    },
    stop() {
      audio.pause();
      finish();
    },
  };
}

async function makeNarrationClip(chunk, passage, voice = narration.settings.voice) {
  const result = await api.speak({
    chunk,
    raw: NarrationCore.chunkText(passage, chunk),
    voice,
    lang: passage.lang,
  });
  if (!result.ok) throw new Error(result.error);
  const uri = URL.createObjectURL(new Blob([result.wav], { type: 'audio/wav' }));
  return { uri, duration: result.duration, words: result.words, release: () => URL.revokeObjectURL(uri) };
}

/** Called by the reader once a book is on screen. */
function attachNarration(source, { remote = null, chapters = false } = {}) {
  detachNarration();
  narration.source = source;
  narration.remote = remote;
  narration.chapters = chapters;
  narration.narrator = new NarrationCore.Narrator({
    source,
    output: createAudioOutput(),
    makeClip: (chunk, passage) => makeNarrationClip(chunk, passage),
    onState: renderNarration,
    onText: (text) => {
      narration.text = text;
      showSpoken(text);
    },
    onSleep: (timer) => {
      narration.sleep = timer;
      renderListenScreen();
    },
  });
  narration.narrator.setRate(narration.settings.rate);
  $('listenBtn').classList.remove('hidden');
}

/** Called when the book closes: silence, and give the model's memory back. */
function detachNarration() {
  closeListenScreen();
  narration.narrator?.stop();
  setMediaControls(false);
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
  attachNarration(source, { chapters: true });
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
  attachNarration(remote.source, { remote });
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
  setIcon($('narrationPlay'), busy ? 'pause' : 'play');
  $('narrationPlay').setAttribute('aria-label', busy ? 'Pause reading aloud' : 'Read aloud');
  $('narrationStatus').textContent =
    state.error ||
    { idle: 'Ready', loading: 'Preparing voice…', playing: 'Reading aloud', paused: 'Paused' }[state.status];
  $('narrationStatus').classList.toggle('dangerText', Boolean(state.error));
  renderListenScreen();
  updateMediaState(state.status);
}

// Media keys and the Windows media overlay.
let mediaControls = false;

function setMediaControls(on) {
  mediaControls = on;
  const session = navigator.mediaSession;
  const { narrator } = narration;
  const actions = {
    play: () => (narrator.state.status === 'idle' ? narrator.start() : narrator.resume()),
    pause: () => narrator.pause(),
    previoustrack: () => narrator.skip(-1),
    nexttrack: () => narrator.skip(1),
  };
  for (const [name, action] of Object.entries(actions)) session.setActionHandler(name, on ? action : null);
  if (!on) {
    session.metadata = null;
    session.playbackState = 'none';
    return;
  }
  const item = catalog.find((entry) => entry.id === currentId);
  const cover = coverCache.get(currentId);
  session.metadata = new MediaMetadata({
    title: item?.title ?? 'Shelf',
    artist: item?.author ?? '',
    album: 'Read by an AI voice',
    artwork: cover ? [{ src: cover }] : [],
  });
}

function updateMediaState(status) {
  const speaking = status === 'playing' || status === 'loading';
  if (speaking && !mediaControls) setMediaControls(true);
  if (mediaControls) navigator.mediaSession.playbackState = speaking ? 'playing' : 'paused';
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
  if (status.ready) beginListening();
}

function beginListening() {
  narration.narrator?.start();
  if (!narration.settings.page) openListenScreen();
}

function toggleNarration() {
  const { narrator } = narration;
  if (!narrator) return;
  if (narrator.state.status === 'idle') narrator.start();
  else if (narrator.state.status === 'paused') narrator.resume();
  else narrator.pause();
}

function changeVoice(voice) {
  saveNarrationSettings({ voice });
  $('narrationVoice').value = voice;
  narration.narrator?.refresh();
  renderListenScreen();
}

function changeRate(rate) {
  saveNarrationSettings({ rate });
  $('narrationRate').value = String(rate);
  narration.narrator?.setRate(rate);
  renderListenScreen();
}

function closeNarration() {
  closeListenScreen();
  setMediaControls(false);
  narration.narrator?.stop();
  toggleNarrationBar(false);
}

async function downloadVoice() {
  renderVoiceDownload(0);
  const result = await api.downloadVoice();
  showVoiceSetup(await api.voiceStatus());
  if (result.ok) {
    renderNarration();
    if (!$('narrationBar').classList.contains('hidden')) beginListening();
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
  for (const id of NarrationCore.VOICES) {
    voices.add(new Option(`${NarrationCore.voiceName(id)} · ${NarrationCore.voiceCharacter(id)}`, id));
  }
  voices.value = narration.settings.voice;
  voices.addEventListener('change', () => changeVoice(voices.value));
  const rates = $('narrationRate');
  for (const rate of NarrationCore.RATES) rates.add(new Option(`${rate}×`, String(rate)));
  rates.value = String(narration.settings.rate);
  rates.addEventListener('change', () => changeRate(Number(rates.value)));
  bindListenScreen();

  $('listenBtn').addEventListener('click', openNarration);
  $('narrationClose').addEventListener('click', closeNarration);
  $('narrationBack').addEventListener('click', () => narration.narrator?.skip(-1));
  $('narrationForward').addEventListener('click', () => narration.narrator?.skip(1));
  $('narrationPlay').addEventListener('click', toggleNarration);
  $('narrationExpand').addEventListener('click', () => {
    saveNarrationSettings({ page: false });
    openListenScreen();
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
