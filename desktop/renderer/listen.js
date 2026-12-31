/**
 * The listening screen: the cover in its own light, the words moving with the
 * voice, and the player. It lies over the reader, which keeps highlighting and
 * turning pages underneath. The mobile twin is src/components/ListenScreen.tsx.
 */
const listenScreen = {
  lines: new Map(), // line id -> element
  lineId: null,
  bookId: null,
  preview: null,
  /** The book was playing when a preview interrupted it. */
  resumeAfter: false,
};

const listenOpen = () => !$('listenView').classList.contains('hidden');

function openListenScreen() {
  const item = catalog.find((entry) => entry.id === currentId);
  if (!item || !narration.narrator) return;
  const view = $('listenView');
  if (listenScreen.bookId !== item.id) {
    listenScreen.bookId = item.id;
    const cover = coverButton(item, 'listenCover');
    cover.tabIndex = -1;
    cover.disabled = true;
    cover.setAttribute('aria-hidden', 'true');
    $('listenCoverPlace').replaceChildren(cover);
    $('listenTitle').textContent = item.title;
    $('listenAuthor').textContent = item.author;
    $('listenRoom').style.backgroundColor = coverColor(item.id);
    const url = coverCache.get(item.id);
    $('listenGlow').style.backgroundImage = url ? `url("${url}")` : '';
  }
  view.classList.remove('hidden');
  $('readerView').inert = true;
  $('topbar').inert = true;
  showSpoken(narration.text, true);
  renderListenScreen();
  $('listenPlay').focus();
  if (!calmMotion()) {
    view.animate({ opacity: [0, 1] }, { duration: 420, easing: 'ease' });
    for (const [id, delay] of [['listenBook', 60], ['listenText', 140], ['listenDeck', 220]]) {
      $(id).animate(
        { opacity: [0, 1], transform: ['translateY(18px)', 'none'] },
        { duration: 520, delay, easing: LIFT_EASE, fill: 'backwards' }
      );
    }
  }
}

function closeListenScreen() {
  if (!listenOpen()) return;
  listenScreen.preview?.stop();
  closeListenMenu();
  const view = $('listenView');
  $('readerView').inert = false;
  $('topbar').inert = false;
  $('narrationExpand').focus();
  view.classList.add('hidden');
}

/** Status, chapter and settings. The words come through showSpoken. */
function renderListenScreen() {
  if (!listenOpen()) return;
  const state = narration.narrator?.state ?? { status: 'idle', error: null };
  const busy = state.status === 'playing' || state.status === 'loading';
  $('listenView').classList.toggle('speaking', state.status === 'playing');
  $('listenPlay').innerHTML = icon(busy ? 'pause' : 'play');
  $('listenPlay').setAttribute('aria-label', busy ? 'Pause' : 'Play');
  $('listenPlay').classList.toggle('waiting', state.status === 'loading');
  $('listenStatus').textContent =
    listenScreen.error || state.error || (state.status === 'loading' ? 'Preparing voice…' : '');
  $('listenChapter').textContent = listenChapterLabel();
  $('listenVoice').innerHTML =
    `${icon('voice')}<span>AI voice · ${NarrationCore.voiceName(narration.settings.voice)}</span>`;
  $('listenRate').textContent = `${narration.settings.rate}×`;
  $('listenRate').setAttribute('aria-label', `Speed: ${narration.settings.rate} times`);
  $('listenSleep').innerHTML =
    `${icon('moon')}<span>${NarrationCore.sleepLabel(narration.sleep)}</span>`;
  $('listenSleep').classList.toggle('on', Boolean(narration.sleep));
}

/** Short books name their only chapter after themselves. */
function listenChapterLabel() {
  const label = currentChapterLabel().trim();
  return label === $('listenTitle').textContent ? '' : label;
}

function paintLine(el, line, wordStart, wordEnd) {
  const [said, word, coming] = NarrationCore.lineParts(line, wordStart, wordEnd);
  el.replaceChildren(
    ...[['said', said], ['word', word], ['coming', coming]].map(([className, text]) => {
      const span = document.createElement('span');
      span.className = className;
      span.textContent = text;
      return span;
    })
  );
}

/** Moves the text so that the spoken line stays in the same place. */
function showSpoken(text, atOnce = false) {
  if (!listenOpen()) return;
  const column = $('listenLines');
  if (!text) {
    column.replaceChildren();
    listenScreen.lines.clear();
    listenScreen.lineId = null;
    return;
  }
  const line = text.lines[text.current];
  if (line.id === listenScreen.lineId && !atOnce) {
    paintLine(listenScreen.lines.get(line.id), line, text.wordStart, text.wordEnd);
    return;
  }
  const waiting = listenScreen.lines.get(line.id);
  const before = waiting?.getBoundingClientRect().top;
  const next = new Map();
  text.lines.forEach((entry, i) => {
    const el = listenScreen.lines.get(entry.id) ?? document.createElement('p');
    el.className = `listenLine ${i < text.current ? 'past' : i === text.current ? 'now' : 'next'}`;
    if (i === text.current) paintLine(el, entry, text.wordStart, text.wordEnd);
    else el.textContent = NarrationCore.lineParts(entry, 0, 0)[2];
    next.set(entry.id, el);
  });
  column.replaceChildren(...next.values());
  listenScreen.lines = next;
  listenScreen.lineId = line.id;
  placeLines();
  $('listenChapter').textContent = listenChapterLabel();
  if (atOnce || calmMotion()) return;
  if (before === undefined) {
    column.animate({ opacity: [0, 1] }, { duration: 300 });
    return;
  }
  const shift = before - next.get(line.id).getBoundingClientRect().top;
  column.animate(
    { transform: [`translateY(${listenScreen.offset + shift}px)`, `translateY(${listenScreen.offset}px)`] },
    { duration: 620, easing: LIFT_EASE }
  );
}

function placeLines() {
  const el = listenScreen.lines.get(listenScreen.lineId);
  if (!el) return;
  const room = $('listenText').clientHeight;
  // A long line still has to fit under the anchor.
  const anchor = Math.max(24, Math.min(room * 0.32, room - el.offsetHeight - 40));
  listenScreen.offset = anchor - el.offsetTop;
  for (const running of $('listenLines').getAnimations()) running.cancel();
  $('listenLines').style.transform = `translateY(${listenScreen.offset}px)`;
}

// ---------------------------------------------------------------------- menus

function closeListenMenu() {
  const menu = $('listenMenu');
  if (menu.classList.contains('hidden')) return false;
  menu.classList.add('hidden');
  listenScreen.preview?.stop();
  const opener = $(menu.dataset.opener);
  opener.setAttribute('aria-expanded', 'false');
  opener.focus();
  return true;
}

function openListenMenu(openerId, title, rows) {
  const menu = $('listenMenu');
  const same = menu.dataset.opener === openerId;
  if (closeListenMenu() && same) return;
  menu.dataset.opener = openerId;
  const heading = document.createElement('h2');
  heading.textContent = title;
  menu.setAttribute('aria-label', title);
  menu.replaceChildren(heading, ...rows);
  menu.classList.remove('hidden');
  $(openerId).setAttribute('aria-expanded', 'true');
  const box = $(openerId).getBoundingClientRect();
  const left = box.left + box.width / 2 - menu.offsetWidth / 2;
  menu.style.left = `${Math.max(16, Math.min(innerWidth - menu.offsetWidth - 16, left))}px`;
  menu.style.bottom = `${innerHeight - box.top + 12}px`;
  (menu.querySelector('[aria-pressed="true"]') ?? menu.querySelector('button')).focus();
}

function menuChoice(label, note, chosen, onChoose) {
  const button = document.createElement('button');
  button.className = 'listenChoice';
  button.setAttribute('aria-pressed', String(chosen));
  button.innerHTML = `<span>${escapeHtml(label)}</span><small>${escapeHtml(note)}</small>${chosen ? icon('check') : ''}`;
  button.addEventListener('click', () => {
    closeListenMenu();
    onChoose();
  });
  return button;
}

function openVoiceMenu() {
  const rows = NarrationCore.VOICES.map((id) => {
    const name = NarrationCore.voiceName(id);
    const row = document.createElement('div');
    row.className = 'listenVoiceRow';
    const hear = document.createElement('button');
    hear.className = 'listenHear';
    hear.dataset.voice = id;
    hear.innerHTML = icon('play');
    hear.setAttribute('aria-label', `Hear ${name}`);
    hear.addEventListener('click', () => togglePreview(id));
    row.append(
      hear,
      menuChoice(name, NarrationCore.voiceCharacter(id), id === narration.settings.voice, () => changeVoice(id))
    );
    return row;
  });
  openListenMenu('listenVoice', 'AI voices', rows);
}

function openRateMenu() {
  openListenMenu(
    'listenRate',
    'Speed',
    NarrationCore.RATES.map((rate) =>
      menuChoice(`${rate}×`, rate === 1 ? 'Natural' : '', rate === narration.settings.rate, () => changeRate(rate))
    )
  );
}

function openSleepMenu() {
  const choice = narration.sleep?.choice ?? null;
  const pick = (label, note, value) =>
    menuChoice(label, note, choice === value, () => narration.narrator?.setSleep(value));
  openListenMenu('listenSleep', 'Sleep timer', [
    pick('Off', '', null),
    ...NarrationCore.SLEEP_MINUTES.map((minutes) => pick(`${minutes} minutes`, '', minutes)),
    ...(narration.chapters ? [pick('End of chapter', '', 'chapter')] : []),
  ]);
}

/** The book waits while a voice introduces itself. */
function togglePreview(voice) {
  const { preview } = listenScreen;
  if (preview.voice === voice) {
    preview.stop();
    return;
  }
  const { narrator } = narration;
  const speaking = narrator && ['playing', 'loading'].includes(narrator.state.status);
  const resume = listenScreen.resumeAfter || speaking;
  narrator?.pause();
  listenScreen.resumeAfter = false; // stopping the previous preview must not resume
  preview.stop();
  listenScreen.resumeAfter = resume;
  preview.play(voice);
}

function onPreview(voice, error) {
  listenScreen.error = error;
  for (const el of document.querySelectorAll('.listenHear')) {
    el.classList.toggle('on', el.dataset.voice === voice);
    el.innerHTML = icon(el.dataset.voice === voice ? 'pause' : 'play');
  }
  if (!voice && listenScreen.resumeAfter) {
    listenScreen.resumeAfter = false;
    narration.narrator?.resume();
  }
  renderListenScreen();
}

// ------------------------------------------------------------------- controls

function bindListenScreen() {
  listenScreen.preview = new NarrationCore.VoicePreview({
    output: createAudioOutput(),
    makeClip: (chunk, passage, voice) => makeNarrationClip(chunk, passage, voice),
    onChange: onPreview,
  });
  $('listenDown').innerHTML = `${icon('down')}<span>Back to the page</span>`;
  $('listenBack').innerHTML = icon('back');
  $('listenForward').innerHTML = icon('forward');

  $('listenDown').addEventListener('click', () => showPage());
  $('listenPlay').addEventListener('click', toggleNarration);
  $('listenBack').addEventListener('click', () => narration.narrator?.skip(-1));
  $('listenForward').addEventListener('click', () => narration.narrator?.skip(1));
  $('listenVoice').addEventListener('click', openVoiceMenu);
  $('listenRate').addEventListener('click', openRateMenu);
  $('listenSleep').addEventListener('click', openSleepMenu);

  $('listenView').addEventListener('pointerdown', (event) => {
    if (!event.target.closest('#listenMenu, [aria-expanded="true"]')) closeListenMenu();
  });
  window.addEventListener('resize', () => {
    if (!listenOpen()) return;
    closeListenMenu();
    placeLines();
  });
  document.addEventListener('keydown', (event) => {
    if (!listenOpen() || ritualOpen() || !$('endModal').classList.contains('hidden')) return;
    const { key } = event;
    if (key === 'Escape') {
      if (!closeListenMenu()) showPage();
    } else if (!$('listenMenu').classList.contains('hidden')) {
      const step = { ArrowDown: 1, ArrowUp: -1 }[key];
      if (!step) return;
      const choices = [...$('listenMenu').querySelectorAll('.listenChoice')];
      const at = choices.indexOf(document.activeElement);
      choices[Math.max(0, Math.min(choices.length - 1, at + step))].focus();
    } else if (key === ' ' && !(event.target instanceof HTMLButtonElement)) toggleNarration();
    else if (key === 'ArrowLeft') narration.narrator?.skip(-1);
    else if (key === 'ArrowRight') narration.narrator?.skip(1);
    else return;
    event.preventDefault();
  });
}

/** Back to the highlighted page, and stay there next time. */
function showPage() {
  saveNarrationSettings({ page: true });
  closeListenScreen();
}
