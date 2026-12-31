/**
 * Type, spacing, margins and paper of the page. The choices and colours come
 * from src/lib/shelfCore.ts; the mobile twin is src/components/ReadingPanel.tsx.
 */
const READING_KEY = 'shelf:reading';
const FONT_FILES = [
  { family: 'Literata', weight: 400, file: 'Literata_400Regular' },
  { family: 'Literata', weight: 400, style: 'italic', file: 'Literata_400Regular_Italic' },
  { family: 'Literata', weight: 700, file: 'Literata_700Bold' },
  { family: 'Figtree', weight: 400, file: 'Figtree_400Regular' },
  { family: 'Figtree', weight: 700, file: 'Figtree_700Bold' },
].map((font) => ({ ...font, url: new URL(`fonts/${font.file}.ttf`, location.href).href }));

const reading = {
  style: loadReading(),
  look: null,
  page: null, // the open EPUB, see readingPage.js
};

function loadReading() {
  try {
    return ShelfCore.cleanReading(JSON.parse(localStorage.getItem(READING_KEY) || 'null'));
  } catch {
    return ShelfCore.cleanReading(null);
  }
}

const icon = (name) => ShelfCore.iconSvg(name);

/** Draws the icons named in the markup, in front of any words. */
function drawIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    el.querySelector(':scope > .icon')?.remove();
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
  }
}

function setIcon(el, name) {
  if (el.dataset.icon === name && el.querySelector('.icon')) return;
  el.dataset.icon = name;
  el.innerHTML = icon(name);
}

/** Works the settings out and shows them on whatever is open. */
function applyReading() {
  const before = reading.look;
  const look = ShelfCore.readingLook(reading.style, document.body.dataset.theme === 'dark');
  reading.look = look;
  const vars = {
    '--paper': look.paper,
    '--ink': look.ink,
    '--read-font': look.family ? `${look.family}, Georgia, serif` : 'Georgia, serif',
    '--read-size': `${(17 * look.size) / 100}px`,
    '--read-line': look.line,
    '--read-share': look.share,
    '--read-measure': `${(look.measure * look.size) / 100}px`,
  };
  // Text files scroll: keep the share that has been read.
  const doc = $('readerHost').querySelector('.textDoc');
  const room = () => Math.max(1, doc.scrollHeight - doc.clientHeight);
  const share = doc ? doc.scrollTop / room() : 0;
  for (const [name, value] of Object.entries(vars)) document.body.style.setProperty(name, value);
  if (doc) doc.scrollTop = share * room();

  // Spoken words are lit for the paper they lie on.
  NARRATION_COLORS.sentence = look.sentence;
  document.getElementById('shelf-narration-style')?.remove();

  if (!reading.page || !before || JSON.stringify(before) === JSON.stringify(look)) return;
  if (before.paper !== look.paper) {
    makePageTurner();
    for (const highlight of bookState.highlights) {
      try {
        rendition.annotations.remove(highlight.cfi, 'highlight');
      } catch {}
      addHighlight(highlight);
    }
  }
  reading.page.apply(look).then(() => pageTurner?.refresh());
}

function changeReading(change) {
  reading.style = ShelfCore.cleanReading({ ...reading.style, ...change });
  localStorage.setItem(READING_KEY, JSON.stringify(reading.style));
  applyReading();
  renderReadingPanel();
}

function renderReadingPanel() {
  const panel = $('readingPanel');
  if (panel.classList.contains('hidden')) return;
  const focused = panel.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  const { style } = reading;
  const papers = ShelfCore.PAPERS;
  const auto = document.body.dataset.theme === 'dark' ? papers.night : papers.paper;
  const row = (key, label) =>
    `<div class="readingRow" role="group" aria-label="${label}"><p class="readingLabel">${label}</p><div class="readingChoices">${ShelfCore.READING_CHOICES[
      key
    ]
      .map(([id, name]) => {
        const paper = key === 'paper' ? papers[id] ?? auto : null;
        const look = paper
          ? `background:${paper.paper};color:${paper.ink}`
          : key === 'font'
            ? `font-family:${{ literata: 'Literata', figtree: 'Figtree', book: 'Georgia' }[id]}`
            : '';
        return `<button class="readingChoice" data-key="${key}:${id}" aria-pressed="${style[key] === id}" style="${look}">${name}</button>`;
      })
      .join('')}</div></div>`;
  panel.innerHTML = `
    <div class="readingRow" role="group" aria-label="Text size">
      <p class="readingLabel">Text size</p>
      <div class="readingChoices">
        <button class="readingChoice" data-key="size:-10" aria-label="Smaller text" ${style.size <= 80 ? 'disabled' : ''}>${icon('minus')}</button>
        <span class="readingSize" role="status">${style.size}%</span>
        <button class="readingChoice" data-key="size:10" aria-label="Larger text" ${style.size >= 160 ? 'disabled' : ''}>${icon('plus')}</button>
      </div>
    </div>
    ${row('font', 'Typeface')}${row('spacing', 'Line spacing')}${row('margins', 'Margins')}${row('paper', 'Page')}`;
  if (focused) panel.querySelector(`[data-key="${focused}"]`)?.focus();
}

function toggleReadingPanel(open) {
  $('readingPanel').classList.toggle('hidden', !open);
  $('readingBtn').setAttribute('aria-expanded', String(open));
  renderReadingPanel();
}

function bindReading() {
  const isOpen = () => !$('readingPanel').classList.contains('hidden');
  $('readingBtn').addEventListener('click', () => toggleReadingPanel(!isOpen()));
  $('readingPanel').addEventListener('click', (event) => {
    const key = event.target.closest('[data-key]')?.dataset.key;
    if (!key) return;
    const [name, value] = key.split(':');
    changeReading({ [name]: name === 'size' ? reading.style.size + Number(value) : value });
  });
  const close = () => isOpen() && toggleReadingPanel(false);
  document.addEventListener('pointerdown', (event) => {
    if (!event.target.closest('#readingPanel, #readingBtn')) close();
  });
  // A click in the book lands in its own frame.
  window.addEventListener('blur', () => {
    if (document.activeElement?.tagName === 'IFRAME') close();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isOpen()) return;
    close();
    $('readingBtn').focus();
  });
}
