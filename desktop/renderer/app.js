const api = window.shelf;

const BLOCKABLE = [
  ['Chrome', 'chrome.exe'],
  ['Edge', 'msedge.exe'],
  ['Firefox', 'firefox.exe'],
  ['Brave', 'brave.exe'],
  ['Opera', 'opera.exe'],
  ['Discord', 'discord.exe'],
  ['Spotify', 'spotify.exe'],
  ['Steam', 'steam.exe'],
  ['VLC', 'vlc.exe'],
  ['MPV', 'mpv.exe'],
  ['WhatsApp', 'whatsapp.exe'],
  ['Telegram', 'telegram.exe'],
];

const COVER_COLORS = ['#5b4636', '#3f5b52', '#5b3f4b', '#4b4f5b', '#6b5a2e', '#3f4b5b'];
const THEME_KEY = 'shelf:theme';
const END_COOLDOWN_SECONDS = 30;

let catalog = [];
let settings = { blockedApps: [], duration: 25, hasPasscode: false, updateUrl: '' };
let stats = { sessions: [] };
let book = null;
let rendition = null;
let pageTurner = null;
let currentId = null;
let sessionTimer = null;
let sessionEndsAt = null;
let kills = 0;
let toastTimer = null;
let cooldownTimer = null;
let endModalMode = 'end';

// Reader state
let toc = [];
let currentLocation = null;
let selection = null;
let currentContents = null;
let lastLookup = null;
let bookState = { bookmarks: [], highlights: [], vocab: [] };
let activePanelTab = 'contents';

// Shelf filters, collections and per-book speed
let shelfQuery = '';
let activeTag = null;
let menuBookId = null;
let tagTargetId = null;
let tagDraft = [];
let notesKind = 'highlights';
let currentWordCount = 0;
let sessionStartSent = false;
let undoHighlight = null;
let undoTimer = null;

// In-book search
let searchState = { query: '', needle: '', results: [], running: false, done: false };
let searchResultsEl = null;
let searchStatusEl = null;

const $ = (id) => document.getElementById(id);

function escapeAttr(value) {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function escapeHtml(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function coverColor(id) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return COVER_COLORS[hash % COVER_COLORS.length];
}

function initials(title) {
  const words = title.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? '?';
  const second = words.length > 1 ? words[words.length - 1][0] : '';
  return (first + second).toUpperCase();
}

function base64ToArrayBuffer(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function progressFor(id) {
  try {
    return JSON.parse(localStorage.getItem('progress:' + id) || 'null');
  } catch {
    return null;
  }
}

function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------

function applyTheme(theme) {
  document.body.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
  setIcon($('themeBtn'), theme === 'dark' ? 'sun' : 'moon');
  applyReading();
}

// ---------------------------------------------------------------------------
// Shelf
// ---------------------------------------------------------------------------

function allTags() {
  const counts = new Map();
  for (const tags of Object.values(settings.tags || {})) {
    for (const tag of tags) counts.set(tag, (counts.get(tag) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => a.tag.localeCompare(b.tag));
}

function visibleCatalog() {
  const query = shelfQuery.trim().toLowerCase();
  const tags = settings.tags || {};
  return catalog.filter((item) => {
    if (activeTag && !(tags[item.id] || []).includes(activeTag)) return false;
    if (!query) return true;
    return `${item.title} ${item.author}`.toLowerCase().includes(query);
  });
}

function renderTagFilter() {
  const row = $('tagFilterRow');
  const tags = allTags();
  row.innerHTML = '';
  row.classList.toggle('hidden', tags.length === 0);
  if (!tags.length) {
    activeTag = null;
    return;
  }
  // A tag can disappear while selected - fall back to All.
  if (activeTag && !tags.some((entry) => entry.tag === activeTag)) activeTag = null;
  const makeChip = (label, value) => {
    const chip = document.createElement('button');
    chip.className = 'tagChip' + (activeTag === value ? ' active' : '');
    chip.textContent = label;
    chip.addEventListener('click', () => {
      activeTag = activeTag === value ? null : value;
      renderShelf();
    });
    return chip;
  };
  row.appendChild(makeChip('All', null));
  for (const { tag, count } of tags) row.appendChild(makeChip(`${tag} · ${count}`, tag));
}

function todayMinutes() {
  const now = new Date();
  const key = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  const seconds = stats.sessions
    .filter((session) => {
      const date = new Date(session.endedAt);
      return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}` === key;
    })
    .reduce((sum, session) => sum + (session.endedAt - session.startedAt) / 1000, 0);
  return Math.round(seconds / 60);
}

/** Today's reading, as a small ring in the top bar. */
function renderGoal() {
  const button = $('goalBtn');
  const goal = settings.goalMinutes ?? 20;
  button.classList.toggle('hidden', !goal);
  if (!goal) return;
  const today = todayMinutes();
  const met = today >= goal;
  const dash = 50.27;
  button.title = met ? 'Goal met for today' : `Daily goal: ${goal} minutes`;
  button.innerHTML = `
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="8" class="goalRing"/>
      <circle cx="10" cy="10" r="8" class="goalRing goalDone" stroke-dasharray="${dash}" stroke-dashoffset="${dash * (1 - Math.min(1, today / goal))}" transform="rotate(-90 10 10)"/>
    </svg>${met ? `${today} min today` : `${today} of ${goal} min today`}`;
}

const coverCache = new Map(); // id -> data URL, so covers never flicker in again
const downloading = new Map(); // id -> ratio, or null while the size is unknown

/** A cover button: the picture, or the title set on cloth when there is none. */
function coverButton(item, className) {
  const el = document.createElement('button');
  el.className = `cover ${className}`;
  el.style.backgroundColor = coverColor(item.id);
  el.innerHTML = `<span class="coverCloth"><span class="coverName">${escapeHtml(item.title)}</span><span class="coverBy">${escapeHtml(item.author)}</span></span>`;
  const paint = (url) => {
    const img = new Image();
    img.className = 'coverImg';
    img.alt = '';
    img.src = url;
    el.querySelector('.coverCloth').replaceWith(img);
  };
  if (coverCache.has(item.id)) paint(coverCache.get(item.id));
  else {
    api
      .getCover(item.id)
      .then((cover) => {
        if (!cover?.dataUrl) return;
        coverCache.set(item.id, cover.dataUrl);
        if (el.isConnected) paint(cover.dataUrl);
      })
      .catch(() => {});
  }
  return el;
}

const progressById = () => Object.fromEntries(catalog.map((item) => [item.id, progressFor(item.id)]));

function flightLook(item, el) {
  return {
    el,
    rect: el?.getBoundingClientRect(),
    cover: coverCache.get(item.id),
    color: coverColor(item.id),
    title: item.title,
    author: item.author,
  };
}

/** Opens a book from the cover the reader touched. */
function openFromCover(item, el, focusMinutes = 0) {
  if (flight.active) return;
  flyOpen(flightLook(item, el), () => openBook(item.id, focusMinutes));
}

/** Back to the shelf: the book returns to where it stands now. */
function leaveBook() {
  const item = catalog.find((entry) => entry.id === currentId);
  if (!item) {
    closeBook();
    return;
  }
  flyClosed(flightLook(item, null), () => {
    closeBook();
    const view = $('shelfView').getBoundingClientRect();
    const target = [...document.querySelectorAll('#shelfView .cover')].find((el) => {
      const rect = el.getBoundingClientRect();
      return el.dataset.bookId === item.id && rect.top < view.bottom - 60 && rect.bottom > view.top + 60;
    });
    target?.focus({ preventScroll: true });
    return target ?? null;
  });
}

/** The one book in hand, large, with a single thing to do. */
function renderCurrentBook() {
  const box = $('currentBook');
  box.innerHTML = '';
  const progress = progressById();
  const readable = catalog.filter((item) => item.downloaded);
  const id = ShelfCore.currentBookId(progress, readable.map((item) => item.id));
  const item = id
    ? readable.find((entry) => entry.id === id)
    : readable.find((entry) => !ShelfCore.isFinished(progress[entry.id]));
  box.classList.toggle('hidden', !item);
  if (!item) return;

  const cover = coverButton(item, 'currentCover');
  cover.dataset.bookId = item.id;
  // The Continue button beside it says the same to keyboards and screen readers.
  cover.tabIndex = -1;
  cover.setAttribute('aria-hidden', 'true');
  cover.addEventListener('click', () => openFromCover(item, cover));
  const words = Number(localStorage.getItem('shelf:words:' + item.id)) || 0;
  const place = progress[item.id];
  const info = document.createElement('div');
  info.className = 'currentInfo';
  info.innerHTML = `
    <div class="kicker">${id ? 'Continue reading' : 'Begin with'}</div>
    <h1 class="currentTitle">${escapeHtml(item.title)}</h1>
    <div class="currentAuthor">${escapeHtml(item.author)}</div>
    ${
      id
        ? `<div class="currentLeft">${ShelfCore.timeLeft(place, words, averageWpm())}</div>
           <div class="progressTrack" role="progressbar" aria-label="Read so far" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(place.percent * 100)}"><div class="progressFill" style="width:${place.percent * 100}%"></div></div>`
        : ''
    }
    <div class="currentActions">
      <button class="btn primary continueBtn">${id ? 'Continue' : 'Start reading'}</button>
      <button class="btn ghost focusBtn">Focus for ${settings.duration} min</button>
    </div>`;
  info.querySelector('.continueBtn').addEventListener('click', () => openFromCover(item, cover));
  info
    .querySelector('.focusBtn')
    .addEventListener('click', () => openFromCover(item, cover, settings.duration));
  box.append(cover, info);
}

function renderShelf() {
  renderTagFilter();
  renderGoal();
  const grid = $('shelfGrid');
  grid.innerHTML = '';
  const items = visibleCatalog();
  const filtering = Boolean(shelfQuery.trim() || activeTag);
  if (filtering) $('currentBook').classList.add('hidden');
  else renderCurrentBook();
  $('shelfEmpty').classList.toggle('hidden', items.length > 0 || !filtering);
  $('shelfEmpty').textContent = shelfQuery.trim()
    ? `No books match "${shelfQuery.trim()}".`
    : `No books in "${activeTag}".`;

  for (const item of items) {
    const progress = progressFor(item.id);
    const percent = Math.round((progress?.percent ?? 0) * 100);
    const cell = document.createElement('div');
    cell.className = 'book';
    cell.dataset.bookId = item.id;

    const cover = coverButton(item, 'shelfCover');
    cover.dataset.bookId = item.id;
    cover.classList.toggle('remote', !item.downloaded);
    const state = !item.downloaded
      ? 'not downloaded'
      : ShelfCore.isFinished(progress)
        ? 'finished'
        : percent > 0
          ? `${percent}% read`
          : '';
    cover.setAttribute(
      'aria-label',
      `${item.downloaded ? 'Read' : 'Download'} ${item.title} by ${item.author}${state ? `, ${state}` : ''}`
    );
    if (item.downloaded && percent > 0 && !ShelfCore.isFinished(progress)) {
      cover.insertAdjacentHTML('beforeend', `<span class="coverProgress"><span style="width:${percent}%"></span></span>`);
    }
    if (!item.downloaded) {
      cover.insertAdjacentHTML('beforeend', `<span class="coverBadge">
        <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
          <circle class="ringFill" cx="17" cy="17" r="14" stroke-dasharray="87.96" stroke-dashoffset="87.96" transform="rotate(-90 17 17)"/>
          <path d="M17 10v12m-5-5 5 5 5-5"/>
        </svg></span>`);
    }
    cover.addEventListener('click', () => {
      if (item.downloaded) openFromCover(item, cover);
      else startDownload(item);
    });

    const menu = document.createElement('button');
    menu.className = 'bookMenuBtn';
    menu.innerHTML = icon('more');
    menu.title = 'More options';
    menu.setAttribute('aria-label', `More options for ${item.title}`);
    menu.addEventListener('click', () => openBookMenu(item.id));
    cell.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      openBookMenu(item.id);
    });

    const caption = document.createElement('div');
    caption.className = 'bookCaption';
    caption.innerHTML = `<div class="bookTitle" title="${escapeAttr(item.title)}">${escapeHtml(item.title)}</div>
      <div class="bookAuthor">${escapeHtml(item.author)}</div>`;
    cell.append(cover, menu, caption);
    grid.appendChild(cell);
    if (downloading.has(item.id)) showDownload(item.id);
  }
}

function showDownload(id) {
  const cell = [...document.querySelectorAll('.book')].find((el) => el.dataset.bookId === id);
  const ring = cell?.querySelector('.ringFill');
  if (!ring) return;
  const ratio = downloading.get(id);
  cell.classList.toggle('downloading', downloading.has(id));
  ring.style.strokeDashoffset = String(87.96 * (1 - (ratio ?? 0.08)));
}

// ---------------------------------------------------------------------------
// Book menu, rename, collections
// ---------------------------------------------------------------------------

function openBookMenu(id) {
  const item = catalog.find((entry) => entry.id === id);
  if (!item) return;
  menuBookId = id;
  $('bookMenuTitle').textContent = item.title;
  $('bookMenuFocus').textContent = `Focus for ${settings.duration} min`;
  $('bookMenuFocus').classList.toggle('hidden', !item.downloaded);
  $('bookMenuRename').classList.toggle('hidden', !item.imported);
  $('bookMenuDelete').classList.toggle('hidden', !item.imported);
  $('bookMenuModal').classList.remove('hidden');
}

function openTagModal(id) {
  tagTargetId = id;
  tagDraft = [...((settings.tags || {})[id] || [])];
  $('tagModalBook').textContent = catalog.find((entry) => entry.id === id)?.title || '';
  $('tagInput').value = '';
  renderTagDraft();
  $('tagModal').classList.remove('hidden');
}

function renderTagDraft() {
  const row = $('tagDraftRow');
  row.innerHTML = '';
  const tags = allTags();
  if (!tags.length) {
    row.innerHTML = '<span class="muted">No collections yet - type a name below.</span>';
    return;
  }
  for (const { tag } of tags) {
    const chip = document.createElement('button');
    chip.className = 'tagChip' + (tagDraft.includes(tag) ? ' active' : '');
    chip.textContent = tag;
    chip.addEventListener('click', () => {
      tagDraft = tagDraft.includes(tag)
        ? tagDraft.filter((entry) => entry !== tag)
        : [...tagDraft, tag];
      renderTagDraft();
    });
    row.appendChild(chip);
  }
}

async function saveTags() {
  if (!tagTargetId) return;
  const tags = { ...(settings.tags || {}) };
  if (tagDraft.length) tags[tagTargetId] = tagDraft;
  else delete tags[tagTargetId];
  const result = await api.saveSettings({ tags });
  if (result && result.ok === false) {
    toast(result.error || 'Could not save collections');
    return;
  }
  settings = await api.getSettings();
  $('tagModal').classList.add('hidden');
  renderShelf();
}

async function saveRename() {
  const title = $('renameInput').value.trim();
  if (!menuBookId || !title) return;
  const result = await api.renameBook(menuBookId, title);
  if (!result.ok) {
    toast(result.error || 'Could not rename');
    return;
  }
  catalog = await api.catalog();
  $('renameModal').classList.add('hidden');
  renderShelf();
}

async function deleteShelfBook(id) {
  const item = catalog.find((entry) => entry.id === id);
  if (!item) return;
  if (!window.confirm(`Delete "${item.title}"? Its file and progress are removed.`)) return;
  const result = await api.deleteBook(id);
  if (!result.ok) {
    toast(result.error || 'Could not delete');
    return;
  }
  catalog = await api.catalog();
  localStorage.removeItem('progress:' + id);
  localStorage.removeItem('shelf:state:' + id);
  localStorage.removeItem('shelf:words:' + id);
  coverCache.delete(id);
  renderShelf();
}

async function startDownload(item) {
  if (downloading.has(item.id)) return;
  downloading.set(item.id, null);
  showDownload(item.id);
  const result = await api.downloadBook(item.id).catch((error) => ({ ok: false, error: error.message }));
  downloading.delete(item.id);
  if (!result.ok) {
    showDownload(item.id);
    toast(result.error || 'Download failed');
    return;
  }
  catalog = await api.catalog();
  renderShelf();
  toast(`Downloaded "${item.title}"`);
}

// ---------------------------------------------------------------------------
// Reader: helpers
// ---------------------------------------------------------------------------

function flattenToc(items, depth = 0, out = []) {
  for (const item of items || []) {
    if (item.label && item.href) out.push({ label: item.label.trim(), href: item.href, depth });
    if (item.subitems?.length) flattenToc(item.subitems, depth + 1, out);
  }
  return out;
}

function loadBookState(id) {
  try {
    return (
      JSON.parse(localStorage.getItem('shelf:state:' + id) || 'null') || {
        bookmarks: [],
        highlights: [],
        vocab: [],
      }
    );
  } catch {
    return { bookmarks: [], highlights: [], vocab: [] };
  }
}

function saveBookState() {
  if (!currentId) return;
  localStorage.setItem('shelf:state:' + currentId, JSON.stringify(bookState));
}

function turnPage(direction) {
  pageTurner?.turn(direction);
}

// Exact word count of the book's spine, cached per book. Mirrors the mobile
// getBookWordCount: the same EPUB, the same rule.
async function wordCountFor(id, base64) {
  const cached = Number(localStorage.getItem('shelf:words:' + id));
  if (cached > 0) return cached;
  try {
    const zip = await JSZip.loadAsync(base64, { base64: true });
    const container = await zip.file('META-INF/container.xml')?.async('string');
    const opfPath = container?.match(/full-path="([^"]+)"/)?.[1];
    const opf = opfPath ? await zip.file(opfPath)?.async('string') : null;
    let words = 0;
    if (opf && opfPath) {
      const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';
      const manifest = new Map();
      for (const tag of opf.match(/<item\b[^>]+>/g) || []) {
        const itemId = tag.match(/id="([^"]+)"/)?.[1];
        const href = tag.match(/href="([^"]+)"/)?.[1];
        if (itemId && href) manifest.set(itemId, href);
      }
      for (const itemref of opf.match(/<itemref\b[^>]+>/g) || []) {
        const idref = itemref.match(/idref="([^"]+)"/)?.[1];
        const href = idref ? manifest.get(idref) : null;
        if (!href) continue;
        const target = href.split('#')[0];
        const doc = await zip.file(base ? `${base}/${target}` : target)?.async('string');
        if (doc) words += countWordsInHtml(doc);
      }
    }
    if (words > 0) localStorage.setItem('shelf:words:' + id, String(words));
    return words;
  } catch {
    return 0;
  }
}

function countWordsInHtml(html) {
  const text = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  const matches = text.match(/\S+/g);
  return matches ? matches.length : 0;
}

function addHighlight(annotation) {
  rendition.annotations.highlight(
    annotation.cfi,
    {},
    () => {},
    'shelf-hl',
    ShelfCore.highlightStyle(reading.look.dark)
  );
}

function makePageTurner() {
  pageTurner?.destroy();
  pageTurner = ShelfPages.createTurner({
    rendition,
    host: $('readerHost'),
    parent: $('readerWrap'),
    paper: reading.look.paper,
    zIndex: 4,
  });
}

function removeHighlight(annotation) {
  try {
    rendition.annotations.remove(annotation.cfi, 'highlight');
  } catch {}
  bookState.highlights = bookState.highlights.filter((entry) => entry.cfi !== annotation.cfi);
  saveBookState();
}

// A highlight made by mistake must be undoable right away.
function showUndo(annotation) {
  undoHighlight = annotation;
  $('selectionBar').classList.add('hidden');
  $('undoBar').classList.remove('hidden');
  clearTimeout(undoTimer);
  undoTimer = setTimeout(hideUndo, 5000);
}

function hideUndo() {
  clearTimeout(undoTimer);
  undoHighlight = null;
  $('undoBar').classList.add('hidden');
}

function firstWord(text) {
  const match = text.match(/[A-Za-z][A-Za-z'-]*/);
  return match ? match[0] : text.trim().split(/\s+/)[0] || '';
}

function clearSelection() {
  try {
    currentContents?.window.getSelection()?.removeAllRanges();
  } catch {}
  selection = null;
  $('selectionBar').classList.add('hidden');
}

// ---------------------------------------------------------------------------
// Reader: open/close
// ---------------------------------------------------------------------------

function findFirstTextHref(book) {
  const items = book.spine?.spineItems ?? [];
  let index = 0;
  const next = () => {
    if (index >= items.length) return Promise.resolve(null);
    const item = items[index++];
    if (!item.linear) return next();
    return Promise.resolve(item.load(book.load.bind(book)))
      .then((contents) => {
        const root = contents && (contents.body || contents);
        const text = ((root && root.textContent) || '').trim();
        item.unload();
        return text.length > 40 ? item.href : next();
      })
      .catch(() => next());
  };
  return next();
}

async function openBook(id, focusMinutes) {
  const item = catalog.find((entry) => entry.id === id);
  if (!item) return;
  currentId = id;
  bookState = loadBookState(id);
  toc = [];
  currentLocation = null;
  selection = null;
  lastLookup = null;
  $('docFindBtn').classList.add('hidden');
  $('docFindRow').classList.add('hidden');
  $('selectionBar').classList.add('hidden');
  $('definitionCard').classList.add('hidden');
  $('readerPanel').classList.add('hidden');
  $('readerTitle').textContent = item.title;
  // Before the book is laid out, so that it fits the emptier room.
  ritual.pending = focusMinutes > 0;
  showView('readerView');

  let payload;
  try {
    payload = await api.getBook(id);
  } catch (error) {
    toast('Could not load book: ' + error.message);
    closeBook();
    return;
  }

  if ((payload.format ?? 'epub') !== 'epub') {
    await openDocument(item, payload);
    if (focusMinutes > 0) await startFocus(focusMinutes);
    return;
  }

  showReaderControls();
  currentWordCount = await wordCountFor(id, payload.base64);
  book = ePub(base64ToArrayBuffer(payload.base64));
  ShelfPages.startChaptersOnNewPage(book);
  rendition = book.renderTo('readerHost', {
    width: '100%',
    height: '100%',
    flow: 'paginated',
    spread: 'none',
  });
  makePageTurner();
  window.__rendition = rendition;
  window.__book = book;

  reading.page = ShelfReading.attach({
    rendition,
    host: $('readerHost'),
    look: reading.look,
    fonts: FONT_FILES,
  });

  for (const highlight of bookState.highlights) addHighlight(highlight);

  rendition.hooks.content.register((contents) => {
    currentContents = contents;
    const doc = contents.document;
    doc.addEventListener('click', (event) => {
      const across = pageTurner.across(event);
      if (across < 0.3) turnPage('prev');
      else if (across > 0.7) turnPage('next');
    });
  });

  rendition.on('selected', (cfiRange, contents) => {
    const text = (contents.window.getSelection()?.toString() || '').trim();
    if (!text) return;
    selection = { cfi: cfiRange, text };
    currentContents = contents;
    $('selectionBar').classList.remove('hidden');
  });

  const saved = progressFor(id);
  let percent = saved?.percent ?? 0;
  rendition.on('relocated', (location) => {
    if (!currentId) return;
    $('selectionBar').classList.add('hidden');
    // Until the book is measured, how far through it was last time stands.
    // Saving 0 instead would lose the reader's place.
    percent = measuredPercent(location.start.cfi) ?? percent;
    currentLocation = { cfi: location.start.cfi, percent, href: location.start.href };
    saveEpubPlace();
    const turned = !reading.page.settled();
    if (sessionEndsAt) {
      ritual.pages?.visit(location.start.cfi, turned);
      if (!sessionStartSent) {
        sessionStartSent = true;
        api.reportSessionSpeed({ startPercent: percent, totalWords: currentWordCount });
      }
      api.reportSessionPosition({ percent });
    }
  });

  book.loaded.navigation
    .then((navigation) => {
      toc = flattenToc(navigation.toc);
      if (currentLocation) saveEpubPlace();
    })
    .catch(() => {});

  const afterDisplay =
    saved?.cfi
      ? reading.page.open(saved.cfi)
      : book.loaded
          .spine
          .then(() => findFirstTextHref(book))
          .then((href) => rendition.display(href || undefined));
  const opened = rendition;
  Promise.resolve(afterDisplay)
    .catch(() => {})
    .then(() => {
      // The book may have been closed while its first page was loading.
      if (rendition !== opened) return;
      attachEpubNarration(book, rendition);
      book.ready
        .then(() => book.locations.generate(1024))
        .then(() => {
          if (rendition !== opened || !currentLocation) return;
          percent = measuredPercent(currentLocation.cfi) ?? percent;
          currentLocation.percent = percent;
          saveEpubPlace();
        })
        .catch(() => {});
    });

  if (focusMinutes > 0) {
    await startFocus(focusMinutes);
  }
  await Promise.resolve(afterDisplay).catch(() => {});
}

/** How far through the book a place is; null until the book is measured. */
function measuredPercent(cfi) {
  try {
    return book.locations.length() ? book.locations.percentageFromCfi(cfi) : null;
  } catch {
    return null;
  }
}

function saveEpubPlace() {
  const [contents] = rendition.getContents();
  localStorage.setItem(
    'progress:' + currentId,
    JSON.stringify({
      cfi: currentLocation.cfi,
      percent: currentLocation.percent,
      updatedAt: Date.now(),
      chapterWords: contents
        ? ShelfNarration.chapterWordsLeft(book, contents, currentLocation.cfi, toc)
        : null,
    })
  );
}

async function openDocument(item, payload) {
  const host = $('readerHost');
  host.innerHTML = '';
  $('prevPage').classList.add('hidden');
  $('nextPage').classList.add('hidden');
  // A PDF is a picture of its pages: there is no text to set anew.
  $('readingBtn').classList.toggle('hidden', payload.format === 'pdf');
  $('tocBtn').classList.add('hidden');
  $('docFindBtn').classList.add('hidden');
  $('docFindRow').classList.add('hidden');
  docFind = { matches: [], cursor: 0, query: '', textNode: null };
  $('docFindInput').value = '';
  $('docFindCount').textContent = '';

  if (payload.format === 'pdf') {
    const { engine, worker, narration: pageScript } = await api.getPdfAssets();
    const saved = progressFor(item.id);
    const frame = document.createElement('iframe');
    frame.className = 'pdfFrame';
    frame.srcdoc = buildPdfDocument(engine, worker, payload.base64, saved?.percent ?? 0, pageScript);
    host.appendChild(frame);
    attachPdfNarration(frame);
  } else {
    $('docFindBtn').classList.remove('hidden');
    const bytes = Uint8Array.from(atob(payload.base64), (c) => c.charCodeAt(0));
    const text = new TextDecoder('utf-8').decode(bytes);
    const doc = document.createElement('div');
    doc.className = 'textDoc';
    doc.textContent = text;
    host.appendChild(doc);

    currentWordCount = (text.match(/\S+/g) || []).length;
    localStorage.setItem('shelf:words:' + item.id, String(currentWordCount));

    // Same progress key as the EPUB reader, so resume works for text too.
    const saved = progressFor(item.id);
    const maxScroll = () => Math.max(1, doc.scrollHeight - doc.clientHeight);
    if (saved?.percent > 0) doc.scrollTop = saved.percent * maxScroll();
    reportDocumentLocation(saved?.percent > 0 ? saved.percent : 0);
    doc.addEventListener('scroll', () => {
      reportDocumentLocation(Math.min(1, doc.scrollTop / maxScroll()));
    });
    attachTextNarration(doc);
  }
}

// Documents have no rendition - feed the same progress/speed pipeline directly.
function reportDocumentLocation(percent) {
  if (!currentId) return;
  localStorage.setItem('progress:' + currentId, JSON.stringify({ cfi: String(percent), percent, updatedAt: Date.now() }));
  if (!sessionEndsAt) return;
  if (!sessionStartSent) {
    sessionStartSent = true;
    api.reportSessionSpeed({ startPercent: percent, totalWords: currentWordCount });
  }
  api.reportSessionPosition({ percent });
}

// --- Find in a text document ------------------------------------------------

let docFind = { matches: [], cursor: 0, query: '', textNode: null };

function runDocFind(query) {
  const doc = $('readerHost').querySelector('.textDoc');
  const textNode = doc?.firstChild;
  const needle = (query || '').trim().toLowerCase();
  docFind = { matches: [], cursor: 0, query: needle, textNode: textNode || null };
  if (textNode && needle) {
    const haystack = (textNode.nodeValue || '').toLowerCase();
    let from = 0;
    while (docFind.matches.length < 500) {
      const at = haystack.indexOf(needle, from);
      if (at === -1) break;
      docFind.matches.push(at);
      from = at + needle.length;
    }
  }
  updateDocFindCount();
  if (docFind.matches.length) jumpDocMatch(0);
}

function updateDocFindCount() {
  $('docFindCount').textContent = docFind.matches.length
    ? `${docFind.cursor + 1}/${docFind.matches.length}`
    : docFind.query
      ? '0'
      : '';
}

function jumpDocMatch(cursor) {
  if (!docFind.matches.length || !docFind.textNode) return;
  docFind.cursor = (cursor + docFind.matches.length) % docFind.matches.length;
  const doc = $('readerHost').querySelector('.textDoc');
  const at = docFind.matches[docFind.cursor];
  const range = document.createRange();
  range.setStart(docFind.textNode, at);
  range.setEnd(docFind.textNode, Math.min(docFind.textNode.nodeValue.length, at + docFind.query.length));
  // Exact jump: the match's own rectangle tells us where it is.
  const rect = range.getBoundingClientRect();
  const hostRect = doc.getBoundingClientRect();
  doc.scrollTo({
    top: doc.scrollTop + (rect.top - hostRect.top) - doc.clientHeight / 3,
    behavior: 'smooth',
  });
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  updateDocFindCount();
}

function showReaderControls() {
  $('prevPage').classList.remove('hidden');
  $('nextPage').classList.remove('hidden');
  $('readingBtn').classList.remove('hidden');
  $('tocBtn').classList.remove('hidden');
}

function closeBook() {
  detachNarration();
  pageTurner?.destroy();
  pageTurner = null;
  try {
    book?.destroy();
  } catch {}
  book = null;
  rendition = null;
  reading.page = null;
  toggleReadingPanel(false);
  currentId = null;
  currentLocation = null;
  ritual.pending = false;
  $('readerHost').innerHTML = '';
  $('readerPanel').classList.add('hidden');
  $('selectionBar').classList.add('hidden');
  $('definitionCard').classList.add('hidden');
  showView('shelfView');
  renderShelf();
}

/** Exactly one screen shows at a time. */
function showView(id) {
  for (const view of ['shelfView', 'readerView', 'notesView', 'statsView']) {
    $(view).classList.toggle('hidden', view !== id);
  }
  updateFocusRoom();
}

/** Back from Stats or Notes: to the open book, or else the shelf. */
function leaveSideView() {
  if (currentId) {
    showView('readerView');
    return;
  }
  showView('shelfView');
  renderShelf();
}

// ---------------------------------------------------------------------------
// Reader: panel (contents / bookmarks / words)
// ---------------------------------------------------------------------------

function openPanel(tab = 'contents') {
  activePanelTab = tab;
  $('readerPanel').classList.remove('hidden');
  renderPanel();
}

function closePanel() {
  $('readerPanel').classList.add('hidden');
}

function emptyState(text) {
  const el = document.createElement('div');
  el.className = 'panelEmpty';
  el.textContent = text;
  return el;
}

function panelRow(title, meta, onOpen, onRemove) {
  const row = document.createElement('div');
  row.className = 'panelRow';
  row.innerHTML = `<div class="rowText"><div class="rowTitle"></div><div class="rowMeta"></div></div>`;
  row.querySelector('.rowTitle').textContent = title;
  row.querySelector('.rowMeta').textContent = meta || '';
  row.querySelector('.rowText').addEventListener('click', onOpen);
  if (onRemove) {
    const remove = document.createElement('button');
    remove.className = 'rowBtn';
    remove.innerHTML = icon('close');
    remove.setAttribute('aria-label', 'Remove');
    remove.addEventListener('click', (event) => {
      event.stopPropagation();
      onRemove();
    });
    row.appendChild(remove);
  }
  return row;
}

function currentChapterLabel() {
  if (!currentLocation?.href) return '';
  const href = currentLocation.href.split('#')[0];
  let label = '';
  for (const item of toc) {
    if (item.href.split('#')[0] === href) label = item.label;
  }
  return label;
}

function addBookmark() {
  if (!currentLocation) return;
  const label =
    currentChapterLabel() || `Page at ${Math.round((currentLocation.percent || 0) * 100)}%`;
  bookState.bookmarks.unshift({
    cfi: currentLocation.cfi,
    percent: currentLocation.percent || 0,
    label,
    addedAt: Date.now(),
  });
  saveBookState();
  toast('Bookmarked');
  renderPanel();
}

function renderPanel() {
  document.querySelectorAll('.panelTab').forEach((node) => {
    node.classList.toggle('active', node.dataset.tab === activePanelTab);
  });
  const body = $('panelBody');
  body.innerHTML = '';

  if (activePanelTab === 'contents') {
    const bookmarkBtn = document.createElement('button');
    bookmarkBtn.className = 'btn panelAction';
    bookmarkBtn.textContent = '+ Bookmark this page';
    bookmarkBtn.addEventListener('click', addBookmark);
    body.appendChild(bookmarkBtn);

    if (!toc.length) {
      body.appendChild(emptyState('No table of contents in this book.'));
    }
    for (const item of toc) {
      const btn = document.createElement('button');
      btn.className = `tocItem depth${Math.min(item.depth, 2)}`;
      btn.textContent = item.label;
      btn.addEventListener('click', () => {
        rendition.display(item.href);
        closePanel();
      });
      body.appendChild(btn);
    }
  } else if (activePanelTab === 'bookmarks') {
    if (!bookState.bookmarks.length) body.appendChild(emptyState('No bookmarks yet.'));
    bookState.bookmarks.forEach((mark, index) => {
      body.appendChild(
        panelRow(
          mark.label,
          `${Math.round((mark.percent || 0) * 100)}% · ${new Date(mark.addedAt).toLocaleDateString()}`,
          () => {
            rendition.display(mark.cfi);
            closePanel();
          },
          () => {
            bookState.bookmarks.splice(index, 1);
            saveBookState();
            renderPanel();
          }
        )
      );
    });
  } else if (activePanelTab === 'highlights') {
    if (!bookState.highlights.length) body.appendChild(emptyState('No highlights yet.'));
    for (const entry of bookState.highlights) {
      body.appendChild(
        panelRow(
          entry.text.length > 90 ? entry.text.slice(0, 90) + '…' : entry.text,
          'Highlight',
          () => {
            rendition.display(entry.cfi);
            closePanel();
          },
          () => {
            removeHighlight(entry);
            renderPanel();
          }
        )
      );
    }
  } else if (activePanelTab === 'search') {
    renderSearchPanel();
  } else {
    if (!bookState.vocab.length) body.appendChild(emptyState('Words you save appear here.'));
    bookState.vocab.forEach((entry, index) => {
      body.appendChild(
        panelRow(
          entry.word,
          entry.definition,
          () => {
            if (entry.cfi) {
              rendition.display(entry.cfi);
              closePanel();
            }
          },
          () => {
            bookState.vocab.splice(index, 1);
            saveBookState();
            renderPanel();
          }
        )
      );
    });
  }
}

// ---------------------------------------------------------------------------
// Reader: in-book search
// ---------------------------------------------------------------------------

const MAX_SEARCH_RESULTS = 60;

function makeExcerpt(text, at, length, radius = 42) {
  const start = Math.max(0, at - radius);
  const end = Math.min(text.length, at + length + radius);
  const slice = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return (start > 0 ? '…' : '') + slice + (end < text.length ? '…' : '');
}

function labelForHref(href) {
  const clean = (href || '').split('#')[0];
  let label = '';
  for (const item of toc) if (item.href.split('#')[0] === clean) label = item.label;
  return label;
}

function renderSearchPanel() {
  const body = $('panelBody');
  const input = document.createElement('input');
  input.className = 'searchInput';
  input.type = 'search';
  input.placeholder = 'Search this book';
  input.value = searchState.query;
  input.addEventListener('input', () => {
    searchState.query = input.value;
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') runSearch(input.value);
  });
  body.appendChild(input);

  searchStatusEl = document.createElement('div');
  searchStatusEl.className = 'panelEmpty';
  body.appendChild(searchStatusEl);

  searchResultsEl = document.createElement('div');
  body.appendChild(searchResultsEl);

  updateSearchStatus();
  searchState.results.forEach(appendSearchResult);
}

function updateSearchStatus() {
  if (!searchStatusEl) return;
  if (searchState.running) {
    searchStatusEl.textContent = `Searching… (${searchState.results.length})`;
  } else if (searchState.done) {
    searchStatusEl.textContent = searchState.results.length
      ? `${searchState.results.length} ${searchState.results.length === 1 ? 'match' : 'matches'}`
      : 'No matches.';
  } else {
    searchStatusEl.textContent = 'Type a word or phrase and press Enter.';
  }
}

function appendSearchResult(result) {
  if (!searchResultsEl) return;
  searchResultsEl.appendChild(
    panelRow(result.chapter || 'Match', result.excerpt, () => jumpToResult(result))
  );
}

function runSearch(rawQuery) {
  const query = (rawQuery || '').trim();
  if (!query) return;
  searchState.query = query;
  searchState.needle = query.toLowerCase();
  searchState.results = [];
  searchState.running = true;
  searchState.done = false;
  if (searchResultsEl) searchResultsEl.innerHTML = '';

  const currentHref = currentLocation?.href ? currentLocation.href.split('#')[0] : null;

  const addMatches = (href, text) => {
    const lower = text.toLowerCase();
    let from = 0;
    while (searchState.results.length < MAX_SEARCH_RESULTS) {
      const at = lower.indexOf(searchState.needle, from);
      if (at === -1) break;
      const result = {
        href,
        chapter: labelForHref(href),
        excerpt: makeExcerpt(text, at, searchState.needle.length),
      };
      searchState.results.push(result);
      appendSearchResult(result);
      from = at + searchState.needle.length;
    }
  };

  // The section on screen is already loaded - read it instead of reloading.
  if (currentHref) {
    for (const contents of rendition.getContents()) {
      const doc = contents.document;
      if (doc && doc.body) addMatches(currentHref, doc.body.textContent || '');
    }
  }

  const items = (book?.spine?.spineItems) || [];
  let index = 0;
  const next = () => {
    if (searchState.query !== query) return; // a newer search took over
    updateSearchStatus();
    if (index >= items.length || searchState.results.length >= MAX_SEARCH_RESULTS) {
      searchState.running = false;
      searchState.done = true;
      updateSearchStatus();
      return;
    }
    const item = items[index++];
    const href = item.href.split('#')[0];
    if (!item.linear || href === currentHref) return next();
    Promise.resolve(item.load(book.load.bind(book)))
      .then((contents) => {
        const root = contents && (contents.body || contents);
        addMatches(item.href, (root && root.textContent) || '');
        item.unload();
        next();
      })
      .catch(() => next());
  };
  next();
}

function jumpToResult(result) {
  closePanel();
  rendition
    .display(result.href)
    .then(() => setTimeout(revealMatch, 300))
    .catch(() => {});
}

// Selects the first visible match (so it is highlighted) and scrolls to it.
// A match can span inline markup, so the range is built across text nodes.
function revealMatch() {
  const needle = searchState.needle;
  if (!needle) return;
  for (const contents of rendition.getContents()) {
    const doc = contents.document;
    if (!doc || !doc.body) continue;
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let full = '';
    let node;
    while ((node = walker.nextNode())) {
      nodes.push({ node, start: full.length });
      full += node.nodeValue || '';
    }
    const at = full.toLowerCase().indexOf(needle);
    if (at === -1) continue;
    const range = buildRange(doc, nodes, at, at + needle.length);
    if (!range) continue;
    const selection = doc.defaultView.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    const el = range.startContainer.parentElement;
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' });
    return;
  }
}

function buildRange(doc, nodes, start, end) {
  const locate = (position) => {
    for (const entry of nodes) {
      const length = (entry.node.nodeValue || '').length;
      if (position <= entry.start + length) {
        return { node: entry.node, offset: Math.max(0, position - entry.start) };
      }
    }
    return null;
  };
  const from = locate(start);
  const to = locate(end);
  if (!from || !to) return null;
  const range = doc.createRange();
  try {
    range.setStart(from.node, from.offset);
    range.setEnd(to.node, to.offset);
    return range;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Reader: dictionary + vocabulary
// ---------------------------------------------------------------------------

function getCachedDefinition(word) {
  try {
    return JSON.parse(localStorage.getItem('shelf:dict:' + word.toLowerCase()) || 'null');
  } catch {
    return null;
  }
}

function cacheDefinition(word, result) {
  if (!word || result?.error) return;
  localStorage.setItem('shelf:dict:' + word.toLowerCase(), JSON.stringify(result));
}

function renderDefinition(word, result) {
  $('definitionWord').textContent = word;
  const body = $('definitionBody');
  body.innerHTML = '';
  if (result.error) {
    body.textContent = result.error;
    return;
  }
  if (result.phonetic) {
    const phonetic = document.createElement('div');
    phonetic.className = 'defPhonetic';
    phonetic.textContent = result.phonetic;
    body.appendChild(phonetic);
  }
  for (const meaning of result.meanings || []) {
    const block = document.createElement('div');
    block.className = 'defMeaning';
    block.innerHTML =
      `<div class="defPos">${escapeHtml(meaning.partOfSpeech || '')}</div>` +
      (meaning.definitions || []).map((definition) => `<div class="defText">• ${escapeHtml(definition)}</div>`).join('');
    body.appendChild(block);
  }
}

async function showDefinition(word) {
  $('definitionCard').classList.remove('hidden');
  $('definitionWord').textContent = word;
  $('definitionBody').textContent = 'Looking up…';
  const cached = getCachedDefinition(word);
  const result = cached || (await api.lookupWord(word));
  if (!cached) cacheDefinition(word, result);
  lastLookup = { word, result };
  renderDefinition(word, result);
}

async function saveSelectedWord() {
  if (!selection) return;
  const word = firstWord(selection.text).toLowerCase();
  let definition = '';
  const matchingLookup =
    lastLookup && lastLookup.word.toLowerCase() === word ? lastLookup.result : null;
  if (matchingLookup && !matchingLookup.error) {
    definition = matchingLookup.meanings?.[0]?.definitions?.[0] || '';
  } else {
    const cached = getCachedDefinition(word);
    const result = cached || (await api.lookupWord(word));
    if (!cached) cacheDefinition(word, result);
    if (!result.error) definition = result.meanings?.[0]?.definitions?.[0] || '';
  }

  if (bookState.vocab.some((entry) => entry.word.toLowerCase() === word)) {
    toast(`"${word}" is already saved`);
  } else {
    bookState.vocab.unshift({ word, definition, cfi: selection.cfi });
    saveBookState();
    toast(`Saved "${word}"`);
  }
  clearSelection();
}

// ---------------------------------------------------------------------------
// Focus session
// ---------------------------------------------------------------------------

async function startFocus(minutes) {
  const { endsAt } = await api.startSession({
    minutes,
    bookId: currentId,
    blockedApps: settings.blockedApps,
    strictMode: settings.strictMode,
  });
  sessionEndsAt = endsAt;
  ritual.pending = false;
  ritual.pages = ShelfCore.createPageCounter();
  if (currentLocation) ritual.pages.visit(currentLocation.cfi);
  kills = 0;
  sessionStartSent = false;
  if (currentLocation) {
    sessionStartSent = true;
    api.reportSessionSpeed({
      startPercent: currentLocation.percent,
      totalWords: currentWordCount,
    });
  }
  updateKillBadge();
  $('sessionBar').classList.remove('hidden');
  $('sessionClock').classList.remove('hidden');
  clearInterval(sessionTimer);
  sessionTimer = setInterval(tickSession, 500);
  tickSession();
  updateFocusRoom();
  breathe(minutes);
}

function tickSession() {
  if (!sessionEndsAt) return;
  const remaining = Math.max(0, Math.ceil((sessionEndsAt - Date.now()) / 1000));
  const clock = `${Math.floor(remaining / 60)
    .toString()
    .padStart(2, '0')}:${(remaining % 60).toString().padStart(2, '0')}`;
  $('sessionClock').textContent = clock;
  $('sessionTime').textContent = clock;
}

function updateKillBadge() {
  $('killBadge').textContent = kills > 0 ? `${kills} blocked` : '';
}

function renderLockMessage(minutes) {
  const template = (settings.lockMessage || '').trim() || 'You chose this. Stay with the book.';
  return template.replace(/\{minutes\}/gi, String(Math.max(1, Math.round(minutes)))).slice(0, 140);
}

function endSessionUi() {
  sessionEndsAt = null;
  clearInterval(sessionTimer);
  sessionTimer = null;
  $('sessionBar').classList.add('hidden');
  $('sessionClock').classList.add('hidden');
  $('sessionClock').textContent = '';
}

async function requestEndSession(mode = 'end') {
  ritual.finishBreath?.();
  endModalMode = mode;
  const status = await api.sessionStatus();
  if (!status) {
    endSessionUi();
    updateFocusRoom();
    if (mode === 'quit') api.quitApp();
    return;
  }
  const passRequired = status.passcodeRequired;
  $('endLockMessage').textContent = renderLockMessage(status.plannedMinutes);
  $('endModalTitle').textContent = mode === 'quit' ? 'Quit Shelf?' : 'End focus session?';
  $('passcodeInput').classList.toggle('hidden', !passRequired);
  $('passcodeInput').value = '';
  $('endModalHint').textContent = passRequired
    ? 'This session is passcode-protected. Enter it to end early.'
    : `No passcode set - you can end this session in ${END_COOLDOWN_SECONDS}s.`;

  const confirm = $('confirmEndBtn');
  clearInterval(cooldownTimer);
  if (passRequired) {
    confirm.disabled = false;
    confirm.textContent = 'End session';
    setTimeout(() => $('passcodeInput').focus(), 50);
  } else {
    let left = END_COOLDOWN_SECONDS;
    confirm.disabled = true;
    confirm.textContent = `End session (${left}s)`;
    cooldownTimer = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(cooldownTimer);
        confirm.disabled = false;
        confirm.textContent = 'End session';
        $('endModalHint').textContent = 'Ready.';
      } else {
        confirm.textContent = `End session (${left}s)`;
      }
    }, 1000);
  }
  $('endModal').classList.remove('hidden');
}

function closeEndModal() {
  clearInterval(cooldownTimer);
  $('endModal').classList.add('hidden');
}

async function confirmEnd() {
  const result = await api.endSession({ passcode: $('passcodeInput').value });
  if (!result.ok) {
    $('endModalHint').textContent = result.error || 'Could not end session';
    return;
  }
  closeEndModal();
  endSessionUi();
  if (endModalMode === 'quit') {
    api.quitApp();
    return;
  }
  const { summary } = result;
  if (summary && summary.endedAt - summary.startedAt >= ShelfCore.SUMMARY_SECONDS * 1000) {
    await showSessionSummary(summary);
  }
  ritual.pages = null;
  updateFocusRoom();
  await refreshStats();
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

function openSettings() {
  const panel = $('settingsPanel');
  panel.classList.remove('hidden');

  const list = $('blockList');
  list.innerHTML = '';
  for (const [label, exe] of BLOCKABLE) {
    const row = document.createElement('label');
    row.className = 'blockRow';
    row.innerHTML = `<input type="checkbox" value="${exe}" ${
      settings.blockedApps.includes(exe) ? 'checked' : ''
    } /> <span>${label}</span> <span class="exe">${exe}</span>`;
    list.appendChild(row);
  }

  const durations = $('durationRow');
  durations.innerHTML = '';
  for (const minutes of [15, 25, 45, 60]) {
    const chip = document.createElement('div');
    chip.className = 'durationChip' + (settings.duration === minutes ? ' active' : '');
    chip.textContent = minutes + 'm';
    chip.addEventListener('click', () => {
      settings.duration = minutes;
      $('customDurationField').value = minutes;
      for (const node of durations.children) node.classList.remove('active');
      chip.classList.add('active');
    });
    durations.appendChild(chip);
  }
  $('customDurationField').value = settings.duration;
  $('goalMinutesField').value = settings.goalMinutes ?? 20;
  $('lockMessageField').value = settings.lockMessage || '';
  $('reminderCheck').checked = Boolean(settings.reminderEnabled);

  $('strictModeCheck').checked = settings.strictMode;
  const known = new Set(BLOCKABLE.map(([, exe]) => exe));
  $('customBlockedField').value = settings.blockedApps
    .filter((exe) => !known.has(exe))
    .join(', ');
  $('passcodeField').value = '';
  $('currentPasscodeField').value = '';
  $('currentPasscodeField').classList.toggle('hidden', !settings.hasPasscode);
  $('clearPass').checked = false;
  $('updateUrlField').value = settings.updateUrl;
  $('updateResult').textContent = '';
  api.getVersion().then((version) => {
    $('versionLabel').textContent = `Shelf v${version}`;
  });
}

async function saveSettings() {
  const checked = [...document.querySelectorAll('#blockList input:checked')].map((i) => i.value);
  const custom = $('customBlockedField')
    .value.split(/[,\s]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
    .map((entry) => (entry.includes('.') ? entry : `${entry}.exe`));
  const customDuration = Math.floor(Number($('customDurationField').value));
  const goalValue = $('goalMinutesField').value.trim();
  const payload = {
    blockedApps: [...new Set([...checked, ...custom])],
    duration:
      Number.isFinite(customDuration) && customDuration > 0
        ? Math.min(180, customDuration)
        : settings.duration,
    updateUrl: $('updateUrlField').value.trim(),
    strictMode: $('strictModeCheck').checked,
    goalMinutes:
      goalValue === '' ? settings.goalMinutes : Math.max(0, Math.floor(Number(goalValue)) || 0),
    lockMessage: $('lockMessageField').value.trim().slice(0, 140),
    reminderEnabled: $('reminderCheck').checked,
    currentPasscode: $('currentPasscodeField').value,
  };
  if ($('clearPass').checked) payload.passcode = null;
  else if ($('passcodeField').value) payload.passcode = $('passcodeField').value;

  const result = await api.saveSettings(payload);
  if (result && result.ok === false) {
    toast(result.error || 'Could not save settings');
    return;
  }
  settings = await api.getSettings();
  $('settingsPanel').classList.add('hidden');
  renderShelf();
  toast('Settings saved');
}

async function checkUpdate() {
  $('updateResult').textContent = 'Checking…';
  const result = await api.checkUpdate();
  if (result.error) {
    $('updateResult').textContent = result.error;
    return;
  }
  if (result.latest === result.current) {
    $('updateResult').textContent = `You're up to date (v${result.current}).`;
    return;
  }
  $('updateResult').textContent = `Update available: v${result.latest} (you have v${result.current}). ${result.notes}`;
  if (result.url) {
    const link = document.createElement('a');
    link.href = '#';
    link.textContent = ' Get it';
    link.addEventListener('click', (event) => {
      event.preventDefault();
      api.openUpdate(result.url);
    });
    $('updateResult').appendChild(link);
  }
}

async function importBook() {
  const entry = await api.importBook();
  if (!entry) return;
  catalog = await api.catalog();
  renderShelf();
  toast(`Imported "${entry.title}"`);
}

// ---------------------------------------------------------------------------
// Stats view
// ---------------------------------------------------------------------------

function computeStreak() {
  const days = new Set(
    stats.sessions
      .filter((s) => s.completed)
      .map((s) => {
        const d = new Date(s.endedAt);
        return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
      })
  );
  const cursor = new Date();
  const key = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  if (!days.has(key(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (days.has(key(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function showStats() {
  showView('statsView');
  renderStatsView();
}

function renderStatsView() {
  const totalMinutes = Math.round(
    stats.sessions.reduce((sum, s) => sum + (s.endedAt - s.startedAt) / 60000, 0)
  );
  const completed = stats.sessions.filter((s) => s.completed).length;
  const breaks = stats.sessions.reduce((sum, s) => sum + (s.kills || 0), 0);
  const wpm = averageWpm();
  const improvement = speedImprovement();
  const cards = [
    { label: 'Minutes read', value: String(totalMinutes) },
    { label: 'Day streak', value: String(computeStreak()), hint: computeStreak() > 0 ? 'Keep it alive' : 'Start today' },
    { label: 'Sessions finished', value: String(completed) },
    { label: 'Apps blocked', value: String(breaks) },
    {
      label: 'Reading speed',
      value: wpm ? `~${wpm} wpm` : '–',
      hint:
        improvement !== null
          ? `${improvement >= 0 ? '+' : ''}${improvement}% vs earlier sessions`
          : wpm
            ? 'Keep reading to see a trend'
            : 'Read an EPUB to measure',
    },
  ];
  $('statGrid').innerHTML = cards
    .map(
      (card) =>
        `<div class="statCard"><div class="statValue">${card.value}</div><div class="statLabel">${card.label}</div>${
          card.hint ? `<div class="statHint">${card.hint}</div>` : ''
        }</div>`
    )
    .join('');

  renderWeekChart();
  renderSpeedChart();
  renderBookTotals();
  renderFinishCard();

  $('statsDetail').classList.toggle('hidden', !stats.sessions.length);
  $('statsEmpty').classList.toggle('hidden', stats.sessions.length > 0);
  $('sessionList').innerHTML = stats.sessions
    .slice(0, 30)
    .map((session) => {
      const title = sessionTitle(session.bookId);
      const minutes = Math.round((session.endedAt - session.startedAt) / 60000);
      const date = new Date(session.endedAt).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      });
      return `<div class="sessionRow">
        <div class="sessionInfo">
          <div class="sessionBook">${escapeHtml(title)}</div>
          <div class="sessionMeta">${date} · ${minutes} min${session.wpm ? ` · ${session.wpm} wpm` : ''} · ${session.kills || 0} blocked</div>
        </div>
        <span class="badge ${session.completed ? 'done' : 'early'}">${session.completed ? 'Done' : 'Ended early'}</span>
      </div>`;
    })
    .join('');
}

// ---------------------------------------------------------------------------
// Stats: speed, week and per-book helpers
// ---------------------------------------------------------------------------

const sessionTitle = (bookId) =>
  catalog.find((entry) => entry.id === bookId)?.title ?? 'A book no longer on your shelf';

/** Hides a chart and its heading until there is something to draw. */
function showChart(id, visible) {
  $(id).classList.toggle('hidden', !visible);
  $(id).previousElementSibling.classList.toggle('hidden', !visible);
}

function sessionMinutes(session) {
  return (session.endedAt - session.startedAt) / 60000;
}

function averageWpm() {
  const timed = stats.sessions.filter((s) => s.wpm > 0 && s.wordsRead > 0);
  if (!timed.length) return null;
  const words = timed.reduce((sum, s) => sum + s.wordsRead, 0);
  const minutes = timed.reduce((sum, s) => sum + sessionMinutes(s), 0);
  return minutes > 0 ? Math.round(words / minutes) : null;
}

function speedImprovement() {
  const speeds = stats.sessions
    .filter((s) => s.wpm > 0)
    .sort((a, b) => a.endedAt - b.endedAt)
    .map((s) => s.wpm);
  if (speeds.length < 4) return null;
  const half = Math.floor(speeds.length / 2);
  const avg = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;
  const older = avg(speeds.slice(0, half));
  const newer = avg(speeds.slice(half));
  return older > 0 ? Math.round(((newer - older) / older) * 100) : null;
}

function dayKeyOf(timestamp) {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function last7Days() {
  const buckets = new Map();
  for (const session of stats.sessions) {
    const key = dayKeyOf(session.endedAt);
    buckets.set(key, (buckets.get(key) || 0) + sessionMinutes(session));
  }
  const now = new Date();
  const days = [];
  for (let offset = 6; offset >= 0; offset--) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    days.push({
      label: date.toLocaleDateString(undefined, { weekday: 'short' }),
      minutes: Math.round(buckets.get(dayKeyOf(date.getTime())) || 0),
    });
  }
  return days;
}

function renderWeekChart() {
  const days = last7Days();
  showChart('weekChart', days.some((day) => day.minutes > 0));
  const max = Math.max(1, ...days.map((day) => day.minutes));
  $('weekChart').innerHTML = days
    .map(
      (day) => `<div class="chartCol">
        <div class="chartValue">${day.minutes || ''}</div>
        <div class="chartTrack"><div class="chartBar" style="height:${Math.max(3, Math.round((day.minutes / max) * 56))}px"></div></div>
        <div class="chartLabel">${day.label}</div>
      </div>`
    )
    .join('');
}

function renderSpeedChart() {
  const speeds = stats.sessions
    .filter((s) => s.wpm > 0)
    .sort((a, b) => a.endedAt - b.endedAt)
    .slice(-10);
  showChart('speedChart', speeds.length >= 2);
  if (speeds.length < 2) return;
  const max = Math.max(1, ...speeds.map((s) => s.wpm));
  $('speedChart').innerHTML = speeds
    .map(
      (s, index) => `<div class="chartCol">
        <div class="chartValue">${index === speeds.length - 1 ? s.wpm : ''}</div>
        <div class="chartTrack"><div class="chartBar" style="height:${Math.max(3, Math.round((s.wpm / max) * 56))}px"></div></div>
        <div class="chartLabel">${index === speeds.length - 1 ? 'now' : index === 0 ? 'old' : ' '}</div>
      </div>`
    )
    .join('');
}

function renderBookTotals() {
  const totals = new Map();
  for (const session of stats.sessions) {
    const key = session.bookId || 'unknown';
    const entry = totals.get(key) || { minutes: 0, count: 0 };
    entry.minutes += sessionMinutes(session);
    entry.count += 1;
    totals.set(key, entry);
  }
  const rows = [...totals.entries()].sort((a, b) => b[1].minutes - a[1].minutes).slice(0, 5);
  showChart('bookTotals', rows.length > 0);
  const max = Math.max(1, ...rows.map(([, entry]) => entry.minutes));
  $('bookTotals').innerHTML = rows
    .map(([bookId, entry]) => {
      const title = sessionTitle(bookId);
      return `<div class="bookTotalRow">
        <div class="bookTotalHeader"><span class="bookTotalTitle">${escapeHtml(title)}</span><span class="muted">${Math.round(entry.minutes)} min · ${entry.count} session${entry.count === 1 ? '' : 's'}</span></div>
        <div class="bookTotalTrack"><div class="bookTotalFill" style="width:${Math.round((entry.minutes / max) * 100)}%"></div></div>
      </div>`;
    })
    .join('');
}

function currentBookProgress() {
  const progress = progressById();
  const bookId = ShelfCore.currentBookId(progress, catalog.map((item) => item.id));
  return bookId ? { ...progress[bookId], bookId } : null;
}

function renderFinishCard() {
  const el = $('finishCard');
  const current = currentBookProgress();
  const wpm = averageWpm();
  const words = current ? Number(localStorage.getItem('shelf:words:' + current.bookId)) : 0;
  if (!current || !wpm || !words) {
    el.innerHTML = '';
    return;
  }
  const minutesLeft = Math.ceil(((1 - current.percent) * words) / wpm);
  const dailyAvg = Math.max(
    1,
    Math.round(last7Days().reduce((sum, day) => sum + day.minutes, 0) / 7)
  );
  const days = Math.max(1, Math.ceil(minutesLeft / dailyAvg));
  const title = catalog.find((b) => b.id === current.bookId)?.title ?? 'this book';
  const duration =
    minutesLeft >= 60 ? `${Math.floor(minutesLeft / 60)} h ${minutesLeft % 60} min` : `${minutesLeft} min`;
  el.innerHTML = `<div class="finishCard">
    <div class="finishTitle">${escapeHtml(title)}</div>
    <div class="muted">~${duration} left at your speed · about ${days} day${days === 1 ? '' : 's'} at your daily pace</div>
  </div>`;
}

function exportStats() {
  const blob = new Blob([JSON.stringify(stats, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'shelf-stats.json';
  link.click();
  URL.revokeObjectURL(url);
}

async function clearStats() {
  if (!window.confirm('Clear your whole reading history? This cannot be undone.')) return;
  const result = await api.clearStats();
  if (result && result.ok === false) {
    toast(result.error || 'Could not clear history');
    return;
  }
  stats = await api.getStats();
  renderGoal();
  renderStatsView();
}

function collectLocalData() {
  const pick = (prefix) => {
    const out = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(prefix)) out[key] = localStorage.getItem(key);
    }
    return out;
  };
  return {
    progress: pick('progress:'),
    bookStates: pick('shelf:state:'),
    wordCounts: pick('shelf:words:'),
  };
}

function restoreLocalData(data = {}) {
  let restored = 0;
  for (const group of ['progress', 'bookStates', 'wordCounts']) {
    for (const [key, value] of Object.entries(data[group] || {})) {
      if (typeof value === 'string') {
        localStorage.setItem(key, value);
        restored += 1;
      }
    }
  }
  return restored;
}

// ---------------------------------------------------------------------------
// Notes library
// ---------------------------------------------------------------------------

function showNotes() {
  showView('notesView');
  renderNotes();
}

function renderNotes() {
  $('notesHighlightsTab').classList.toggle('active', notesKind === 'highlights');
  $('notesWordsTab').classList.toggle('active', notesKind === 'words');
  const list = $('notesList');
  list.innerHTML = '';

  const groups = [];
  for (const item of catalog) {
    const state = loadBookState(item.id);
    const entries = notesKind === 'highlights' ? state.highlights : state.vocab;
    if (entries && entries.length) groups.push({ item, state, entries });
  }

  if (!groups.length) {
    list.innerHTML = `<div class="emptyCard">No ${notesKind === 'highlights' ? 'highlights' : 'saved words'} yet. Select a passage while reading and keep it.</div>`;
    return;
  }

  for (const { item, state, entries } of groups) {
    const card = document.createElement('div');
    card.className = 'notesCard';
    const title = document.createElement('div');
    title.className = 'notesBook';
    title.textContent = item.title;
    card.appendChild(title);
    entries.forEach((entry, index) => {
      const row = document.createElement('div');
      row.className = 'notesRow';
      const text = document.createElement('div');
      text.className = 'notesText';
      text.textContent =
        notesKind === 'highlights' ? entry.text : `${entry.word} - ${entry.definition || ''}`;
      const remove = document.createElement('button');
      remove.className = 'rowBtn';
      remove.innerHTML = icon('close');
    remove.setAttribute('aria-label', 'Remove');
      remove.addEventListener('click', () => {
        const key = notesKind === 'highlights' ? 'highlights' : 'vocab';
        state[key].splice(index, 1);
        localStorage.setItem('shelf:state:' + item.id, JSON.stringify(state));
        renderNotes();
      });
      row.appendChild(text);
      row.appendChild(remove);
      card.appendChild(row);
    });
    list.appendChild(card);
  }
}

// ---------------------------------------------------------------------------
// Find books
// ---------------------------------------------------------------------------

function openFind() {
  $('findPanel').classList.remove('hidden');
}

let findSearchState = { query: '', nextStart: null, ids: new Set() };

async function fetchFindPage(reset) {
  const resultsEl = $('findResults');
  if (reset) {
    const query = $('findQuery').value.trim();
    if (!query) return;
    findSearchState = { query, nextStart: null, ids: new Set() };
    resultsEl.textContent = 'Searching…';
  }
  const response = await api.searchGutenberg(
    findSearchState.query,
    findSearchState.nextStart ?? undefined
  );
  if (reset) resultsEl.innerHTML = '';
  resultsEl.querySelector('.loadMoreRow')?.remove();
  if (response.error) {
    resultsEl.textContent = response.error;
    return;
  }
  const shelfIds = new Set(catalog.map((book) => book.id));
  for (const result of response.results) {
    const bookId = `g-${result.gutenbergId}`;
    if (findSearchState.ids.has(bookId)) continue;
    findSearchState.ids.add(bookId);
    const row = document.createElement('div');
    row.className = 'findResult';
    row.innerHTML = `
      <img class="findCover" alt="" src="https://www.gutenberg.org/cache/epub/${result.gutenbergId}/pg${result.gutenbergId}.cover.medium.jpg" />
      <div class="findInfo"><div class="findTitle"></div><div class="findAuthor"></div></div>
      <button class="btn"></button>`;
    row.querySelector('.findTitle').textContent = result.title;
    row.querySelector('.findAuthor').textContent = result.author;
    const addBtn = row.querySelector('button');
    if (shelfIds.has(bookId)) {
      addBtn.textContent = 'On shelf';
      addBtn.disabled = true;
    } else {
      addBtn.textContent = 'Add';
      addBtn.addEventListener('click', async () => {
        catalog = await api.addCatalogBook(result);
        addBtn.textContent = 'On shelf';
        addBtn.disabled = true;
        renderShelf();
      });
    }
    resultsEl.appendChild(row);
  }
  findSearchState.nextStart = response.nextStart;
  if (response.nextStart) {
    const row = document.createElement('div');
    row.className = 'loadMoreRow';
    const button = document.createElement('button');
    button.className = 'btn';
    button.textContent = 'Load more results';
    button.addEventListener('click', () => fetchFindPage(false));
    row.appendChild(button);
    resultsEl.appendChild(row);
  }
  if (!resultsEl.children.length) {
    resultsEl.textContent = 'No matches. Try another title or author.';
  }
}

// ---------------------------------------------------------------------------
// Catalog browser
// ---------------------------------------------------------------------------

let catalogView = null;

function hostFromUrl(url) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function updateBrowserBar() {
  if (!catalogView) return;
  const url = catalogView.getURL();
  $('browserHost').textContent = hostFromUrl(url);
  $('browserBack').disabled = !catalogView.canGoBack();
  $('browserForward').disabled = !catalogView.canGoForward();
}

function closeCatalogBrowser() {
  $('browserOverlay').classList.add('hidden');
  $('browserSurface').innerHTML = '';
  catalogView = null;
}

function openCatalogBrowser(url) {
  closeCatalogBrowser();
  $('findPanel').classList.add('hidden');
  $('browserOverlay').classList.remove('hidden');

  const view = document.createElement('webview');
  view.setAttribute('src', url);
  view.addEventListener('did-navigate', updateBrowserBar);
  view.addEventListener('did-navigate-in-page', updateBrowserBar);
  view.addEventListener('did-start-loading', () => {
    $('browserHost').textContent = 'Loading…';
  });
  view.addEventListener('did-stop-loading', updateBrowserBar);
  $('browserSurface').appendChild(view);

  catalogView = view;
  $('browserHost').textContent = hostFromUrl(url);
  $('browserBack').disabled = true;
  $('browserForward').disabled = true;
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Guided tour (shown once per app version)
// ---------------------------------------------------------------------------

const TOUR_STEPS = [
  {
    kicker: 'YOUR SHELF',
    title: 'Pick a cover',
    body: 'The book you are reading waits at the top. Click any cover to open it, or right-click for more. Classics come bundled, and your own EPUBs, PDFs and text files sit right beside them. Your place in each book is saved automatically.',
  },
  {
    kicker: 'FOCUS SESSIONS',
    title: 'Tap Focus and settle in',
    body: 'A session opens with one breath, then shows only the page. Move the mouse to the top or bottom edge for the controls. Your own lock message appears whenever you try to leave.',
  },
  {
    kicker: 'THE LOCK',
    title: 'Other apps get closed',
    body: 'With the lock on, distracting apps are force-closed while a session runs. Strict mode closes everything except Shelf.',
  },
  {
    kicker: 'LISTEN',
    title: 'Let Shelf read to you',
    body: 'Tap Listen in any book for a natural voice that pauses where a reader would, with each word highlighted as it is spoken. Set a sleep timer and drift off. The voice downloads once and works offline.',
  },
  {
    kicker: 'NOTES',
    title: 'Keep what matters',
    body: 'Highlight a passage or save a word while reading - everything you keep is gathered in the Notes tab.',
  },
  {
    kicker: 'STATS & BACKUP',
    title: 'Watch the habit grow',
    body: 'Streaks, weekly charts, reading speed and per-book time live in Stats. Back up your data from Settings.',
  },
];

let tourStep = 0;
let tourVersion = '';

async function maybeShowTour() {
  tourVersion = await api.getVersion();
  if (localStorage.getItem('shelf:tourSeen') === tourVersion) return;
  tourStep = 0;
  renderTourStep();
  $('tourOverlay').classList.remove('hidden');
}

function renderTourStep() {
  const step = TOUR_STEPS[tourStep];
  $('tourKicker').textContent = step.kicker;
  $('tourTitle').textContent = step.title;
  $('tourBody').textContent = step.body;
  $('tourNextBtn').textContent =
    tourStep === TOUR_STEPS.length - 1 ? 'Start reading' : 'Next';
  $('tourDots').innerHTML = TOUR_STEPS.map(
    (_, index) => `<span class="tourDot${index === tourStep ? ' active' : ''}"></span>`
  ).join('');
}

function finishTour() {
  localStorage.setItem('shelf:tourSeen', tourVersion);
  $('tourOverlay').classList.add('hidden');
}

function bindEvents() {
  bindNarration();
  $('backBtn').addEventListener('click', leaveBook);
  $('prevPage').addEventListener('click', () => turnPage('prev'));
  $('nextPage').addEventListener('click', () => turnPage('next'));
  $('themeBtn').addEventListener('click', () => {
    applyTheme(document.body.dataset.theme === 'dark' ? 'light' : 'dark');
  });
  $('settingsBtn').addEventListener('click', openSettings);
  $('statsBtn').addEventListener('click', showStats);
  $('statsBackBtn').addEventListener('click', leaveSideView);
  $('saveSettingsBtn').addEventListener('click', saveSettings);
  $('checkUpdateBtn').addEventListener('click', checkUpdate);
  $('findBtn').addEventListener('click', openFind);
  $('findSearchBtn').addEventListener('click', () => fetchFindPage(true));
  $('findQuery').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') fetchFindPage(true);
  });
  $('findImportBtn').addEventListener('click', importBook);
  document.querySelectorAll('.catalogChip').forEach((chip) => {
    chip.addEventListener('click', () => openCatalogBrowser(chip.dataset.url));
  });
  $('browserBack').addEventListener('click', () => catalogView?.canGoBack() && catalogView.goBack());
  $('browserForward').addEventListener('click', () => catalogView?.canGoForward() && catalogView.goForward());
  $('browserReload').addEventListener('click', () => catalogView?.reload());
  $('browserClose').addEventListener('click', closeCatalogBrowser);
  api.onCatalogChanged(async (entry) => {
    catalog = await api.catalog();
    renderShelf();
    if (entry) toast(`Added “${entry.title}” to your shelf`);
  });

  // Click away or press Escape to dismiss overlay panels.
  document.addEventListener('pointerdown', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const settingsPanel = $('settingsPanel');
    if (
      !settingsPanel.classList.contains('hidden') &&
      !settingsPanel.contains(target) &&
      !target.closest('#settingsBtn, #goalBtn')
    ) {
      settingsPanel.classList.add('hidden');
    }
    const findPanel = $('findPanel');
    if (
      !findPanel.classList.contains('hidden') &&
      !findPanel.contains(target) &&
      !target.closest('#findBtn')
    ) {
      findPanel.classList.add('hidden');
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    $('settingsPanel').classList.add('hidden');
    $('findPanel').classList.add('hidden');
    $('bookMenuModal').classList.add('hidden');
    $('readerPanel').classList.add('hidden');
    $('definitionCard').classList.add('hidden');
    closeCatalogBrowser();
  });

  api.onDownloadProgress(({ id, ratio }) => {
    if (!downloading.has(id)) return;
    downloading.set(id, ratio);
    showDownload(id);
  });
  $('endSessionBtn').addEventListener('click', () => requestEndSession('end'));
  $('cancelEndBtn').addEventListener('click', closeEndModal);
  $('confirmEndBtn').addEventListener('click', confirmEnd);
  $('passcodeInput').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') confirmEnd();
  });
  bindReading();

  $('tocBtn').addEventListener('click', () => {
    const panel = $('readerPanel');
    if (panel.classList.contains('hidden')) openPanel('contents');
    else closePanel();
  });
  $('panelClose').addEventListener('click', closePanel);
  document.querySelectorAll('.panelTab').forEach((node) => {
    node.addEventListener('click', () => {
      activePanelTab = node.dataset.tab;
      renderPanel();
    });
  });
  $('selHighlight').addEventListener('click', () => {
    if (!selection) return;
    if (!bookState.highlights.some((entry) => entry.cfi === selection.cfi)) {
      const annotation = { cfi: selection.cfi, text: selection.text.slice(0, 200), at: Date.now() };
      bookState.highlights.push(annotation);
      addHighlight(annotation);
      saveBookState();
      showUndo(annotation);
    }
    clearSelection();
  });
  $('selDefine').addEventListener('click', () => {
    if (selection) showDefinition(firstWord(selection.text));
  });
  $('selSave').addEventListener('click', saveSelectedWord);
  $('definitionClose').addEventListener('click', () => $('definitionCard').classList.add('hidden'));

  // Shelf filters
  $('shelfSearch').addEventListener('input', () => {
    shelfQuery = $('shelfSearch').value;
    renderShelf();
  });

  // Book menu
  $('bookMenuCancel').addEventListener('click', () => $('bookMenuModal').classList.add('hidden'));
  $('bookMenuFocus').addEventListener('click', () => {
    $('bookMenuModal').classList.add('hidden');
    const item = catalog.find((entry) => entry.id === menuBookId);
    const cover = [...document.querySelectorAll('.shelfCover')].find(
      (el) => el.dataset.bookId === menuBookId
    );
    if (item && cover) openFromCover(item, cover, settings.duration);
  });
  $('bookMenuTags').addEventListener('click', () => {
    $('bookMenuModal').classList.add('hidden');
    if (menuBookId) openTagModal(menuBookId);
  });
  $('bookMenuRename').addEventListener('click', () => {
    $('bookMenuModal').classList.add('hidden');
    const item = catalog.find((entry) => entry.id === menuBookId);
    $('renameInput').value = item?.title || '';
    $('renameModal').classList.remove('hidden');
  });
  $('bookMenuDelete').addEventListener('click', () => {
    $('bookMenuModal').classList.add('hidden');
    if (menuBookId) deleteShelfBook(menuBookId);
  });
  $('renameCancelBtn').addEventListener('click', () => $('renameModal').classList.add('hidden'));
  $('renameSaveBtn').addEventListener('click', saveRename);

  // Collections
  $('tagAddBtn').addEventListener('click', () => {
    const tag = $('tagInput').value.trim().replace(/\s+/g, ' ');
    if (!tag) return;
    if (!tagDraft.includes(tag)) tagDraft.push(tag);
    $('tagInput').value = '';
    renderTagDraft();
  });
  $('tagCancelBtn').addEventListener('click', () => $('tagModal').classList.add('hidden'));
  $('tagSaveBtn').addEventListener('click', saveTags);

  // Highlight undo
  $('undoBtn').addEventListener('click', () => {
    if (undoHighlight) removeHighlight(undoHighlight);
    hideUndo();
  });

  // Find in a text document
  $('docFindBtn').addEventListener('click', () => $('docFindRow').classList.toggle('hidden'));
  $('docFindInput').addEventListener('input', () => runDocFind($('docFindInput').value));
  $('docFindInput').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    if (docFind.matches.length) jumpDocMatch(docFind.cursor + (event.shiftKey ? -1 : 1));
    else runDocFind($('docFindInput').value);
  });
  $('docFindPrev').addEventListener('click', () => jumpDocMatch(docFind.cursor - 1));
  $('docFindNext').addEventListener('click', () => jumpDocMatch(docFind.cursor + 1));
  $('docFindClose').addEventListener('click', () => $('docFindRow').classList.add('hidden'));

  // The PDF viewer posts its scroll position and word count.
  window.addEventListener('message', (event) => {
    try {
      const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      if (!data) return;
      if (data.type === 'location' && typeof data.percent === 'number') {
        reportDocumentLocation(data.percent);
      } else if (data.type === 'wordcount' && typeof data.words === 'number') {
        currentWordCount = data.words;
        if (currentId) localStorage.setItem('shelf:words:' + currentId, String(data.words));
      }
    } catch {}
  });

  // Notes library
  $('notesBtn').addEventListener('click', showNotes);
  $('notesBackBtn').addEventListener('click', leaveSideView);
  $('notesHighlightsTab').addEventListener('click', () => {
    notesKind = 'highlights';
    renderNotes();
  });
  $('notesWordsTab').addEventListener('click', () => {
    notesKind = 'words';
    renderNotes();
  });

  // Stats extras
  $('exportStatsBtn').addEventListener('click', exportStats);
  $('clearStatsBtn').addEventListener('click', clearStats);

  // Backup and restore
  $('backupExportBtn').addEventListener('click', async () => {
    const result = await api.exportBackup(collectLocalData());
    if (result.ok) toast('Backup saved');
    else if (!result.canceled) toast(result.error || 'Backup failed');
  });
  $('backupImportBtn').addEventListener('click', async () => {
    const result = await api.importBackup();
    if (!result.ok) {
      if (!result.canceled) toast(result.error || 'Restore failed');
      return;
    }
    catalog = await api.catalog();
    settings = await api.getSettings();
    stats = await api.getStats();
    const restored = restoreLocalData(result.localData);
    renderShelf();
    toast(
      `Restored ${result.booksAdded} book(s), ${result.sessionsAdded} session(s), ${restored} reading record(s)`
    );
  });

  // Guided tour
  $('tourNextBtn').addEventListener('click', () => {
    if (tourStep >= TOUR_STEPS.length - 1) {
      finishTour();
      return;
    }
    tourStep += 1;
    renderTourStep();
  });
  $('tourSkipBtn').addEventListener('click', finishTour);

  api.onSessionKill((name, message) => {
    kills += 1;
    updateKillBadge();
    toast(message ? `${message} (${name} closed)` : 'Blocked ' + name);
  });

  api.onEndRequested(() => requestEndSession('quit'));

  api.onSessionDone((summary) => {
    endSessionUi();
    showSessionSummary(summary).then(updateFocusRoom);
    refreshStats();
  });
  bindRitual();
}

async function refreshStats() {
  stats = await api.getStats();
  renderGoal();
  if (!$('statsView').classList.contains('hidden')) renderStatsView();
}

async function init() {
  drawIcons();
  applyTheme(localStorage.getItem(THEME_KEY) || 'light');
  [catalog, settings, stats] = await Promise.all([
    api.catalog(),
    api.getSettings(),
    api.getStats(),
  ]);
  renderShelf();
  bindEvents();
  $('goalBtn').addEventListener('click', openSettings);

  // A session restored after a crash or restart keeps its bar and clock.
  const status = await api.sessionStatus();
  if (status) {
    sessionEndsAt = status.endsAt;
    kills = status.killCount || 0;
    updateKillBadge();
    $('sessionBar').classList.remove('hidden');
    $('sessionClock').classList.remove('hidden');
    clearInterval(sessionTimer);
    sessionTimer = setInterval(tickSession, 500);
    tickSession();
  }

  maybeShowTour();
  // Proves the whole startup path ran - the smoke test checks this.
  window.__shelfReady = true;
}

init();
