/**
 * The focus ritual: one breath while the lights dim, then nothing but the
 * page, and a quiet look back at the end. The mobile twin is
 * src/components/FocusRitual.tsx.
 */
const ritual = {
  overlay: null,
  finishBreath: null,
  pages: null, // counts pages of the running session
  pending: false, // a book is opening for a session
  revealTimer: null,
};

const ritualOpen = () => Boolean(ritual.overlay);

// ------------------------------------------------------------- only the page

/** Hides everything but the page while a session runs over an open book. */
function updateFocusRoom() {
  const on =
    Boolean(sessionEndsAt || ritual.pending) && !$('readerView').classList.contains('hidden');
  if (document.body.classList.contains('focusRoom') === on) return;
  document.body.classList.toggle('focusRoom', on);
  // The page has more or less room now: re-flow the book.
  if (rendition) window.dispatchEvent(new Event('resize'));
}

/** Shows the controls for a moment. Hovering or tabbing keeps them. */
function revealControls(ms = 2600) {
  document.body.classList.add('focusReveal');
  clearTimeout(ritual.revealTimer);
  ritual.revealTimer = setTimeout(() => document.body.classList.remove('focusReveal'), ms);
}

// ------------------------------------------------------------------- overlay

function openRitual(className, label) {
  ritual.overlay?.remove();
  const overlay = document.createElement('div');
  overlay.className = `ritual ${className}`;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', label);
  document.body.appendChild(overlay);
  ritual.overlay = overlay;
  setBehindInert(true);
  return overlay;
}

function setBehindInert(on) {
  for (const el of [document.querySelector('main'), $('listenView'), $('sessionBar')]) el.inert = on;
  // The listening screen, when open, keeps the bar behind it out of reach.
  $('topbar').inert = on || listenOpen();
}

async function closeRitual(overlay, duration) {
  if (overlay !== ritual.overlay) return;
  ritual.overlay = null;
  setBehindInert(false);
  await move(overlay, { opacity: [getComputedStyle(overlay).opacity, 0] }, duration);
  overlay.remove();
}

function ritualPart(tag, className, parent, text = '') {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  parent.appendChild(el);
  return el;
}

// -------------------------------------------------------------------- breath

async function breathe(minutes) {
  const { BREATH } = ShelfCore;
  // The book finishes opening first.
  while (flight.active) await new Promise((resolve) => setTimeout(resolve, 40));
  if (!sessionEndsAt || ritualOpen()) return;

  const overlay = openRitual('ritualBreath', 'Take a breath');
  const light = ritualPart('div', 'ritualLight', overlay);
  light.setAttribute('aria-hidden', 'true');
  const word = ritualPart('p', 'ritualWord', overlay);
  word.setAttribute('role', 'status');
  ritualPart('p', 'ritualPromise', overlay, renderLockMessage(minutes));
  const skip = ritualPart('button', 'ritualSkip', overlay, 'Skip');
  const skipped = new Promise((resolve) => {
    ritual.finishBreath = () => resolve(true);
  });
  skip.addEventListener('click', ritual.finishBreath);
  skip.focus({ focusVisible: false });

  const step = async (text, duration, scale, easing) => {
    if (text) {
      word.textContent = text;
      word.animate({ opacity: [0, 1] }, { duration: 700, easing: 'ease' });
    }
    if (!calmMotion() && scale) move(light, { transform: scale.map((s) => `scale(${s})`) }, duration, easing);
    return Promise.race([
      skipped,
      new Promise((resolve) => setTimeout(() => resolve(false), duration)),
    ]);
  };
  const slow = 'cubic-bezier(0.45, 0, 0.55, 1)';
  move(overlay, { opacity: [0, 1] }, calmMotion() ? 1 : BREATH.dim);
  const done =
    (await step('', BREATH.dim, null)) ||
    (await step('Breathe in', BREATH.inhale, [0.5, 1], slow)) ||
    (await step('Breathe out', BREATH.exhale, [1, 0.5], slow));
  ritual.finishBreath = null;
  // Where the controls are, before they step back.
  revealControls(3200);
  await closeRitual(overlay, done ? 300 : BREATH.lift);
}

// ------------------------------------------------------------------- summary

/** Resolves once the room is dark; the page may change behind it then. */
async function showSessionSummary(entry) {
  ritual.finishBreath?.();
  narration.narrator?.pause();
  listenScreen.preview?.stop();
  closeEndModal();
  const item = catalog.find((one) => one.id === entry.bookId);
  const highlights = !entry.bookId
    ? []
    : entry.bookId === currentId
      ? bookState.highlights
      : loadBookState(entry.bookId).highlights;
  const summary = ShelfCore.sessionSummary({
    seconds: (entry.endedAt - entry.startedAt) / 1000,
    pages: ritual.pages?.turned() ?? 0,
    words: entry.wordsRead ?? 0,
    blocked: entry.kills,
    highlight: ShelfCore.sessionHighlight(highlights, entry.startedAt),
  });
  ritual.pages = null;

  const overlay = openRitual('ritualEnd', 'Session summary');
  const room = ritualPart('div', 'ritualRoom', overlay);
  room.setAttribute('aria-hidden', 'true');
  if (item) {
    room.style.backgroundColor = coverColor(item.id);
    const cover = coverCache.get(item.id);
    if (cover) ritualPart('div', 'ritualGlow', room).style.backgroundImage = `url("${cover}")`;
  }
  const card = ritualPart('div', 'ritualCard', overlay);
  ritualPart('h1', 'ritualTitle', card, summary.title);
  if (item) ritualPart('p', 'ritualBook', card, item.title);
  if (summary.facts.length) ritualPart('p', 'ritualFacts', card, summary.facts.join('  ·  '));
  if (summary.quote) ritualPart('blockquote', 'ritualQuote', card, `“${summary.quote}”`);
  const actions = ritualPart('div', 'ritualActions', card);
  const shelf = ritualPart('button', 'ritualPrimary', actions, currentId ? 'Back to the shelf' : 'Done');
  shelf.addEventListener('click', async () => {
    await closeRitual(overlay, 260);
    if (currentId) leaveBook();
  });
  if (currentId) {
    ritualPart('button', 'ritualSkip', actions, 'Keep reading').addEventListener('click', () =>
      closeRitual(overlay, 420)
    );
  }
  shelf.focus({ focusVisible: false });
  if (!calmMotion()) {
    [...card.children].forEach((el, i) => {
      el.animate(
        { opacity: [0, 1], transform: ['translateY(14px)', 'none'] },
        { duration: 900, delay: 500 + i * 260, easing: LIFT_EASE, fill: 'backwards' }
      );
    });
  }
  await move(overlay, { opacity: [0, 1] }, calmMotion() ? 1 : 800);
}

function bindRitual() {
  for (const id of ['focusTop', 'focusBottom']) {
    $(id).addEventListener('pointerenter', () => revealControls());
    $(id).addEventListener('pointerdown', () => revealControls(5000));
  }
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && ritual.finishBreath) ritual.finishBreath();
  });
}
