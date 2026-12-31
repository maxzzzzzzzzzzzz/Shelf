import { NARRATION_PAGE_SOURCE } from './narrationPageSource.ts';
import { PAGE_TURN_SOURCE } from './pageTurnSource.ts';
import type { PageFont } from './pageFontList';
import { READING_PAGE_SOURCE } from './readingPageSource.ts';
import { iconSvg, type ReadingLook } from './shelfCore.ts';
import type { Palette } from './theme';

export type ReaderBookState = {
  bookmarks: { cfi: string; label: string; percent: number }[];
  /** `at`: when it was made; older highlights have no time. */
  highlights: { cfi: string; text: string; at?: number }[];
  vocab: { word: string; definition: string; cfi: string }[];
};

export const emptyBookState: ReaderBookState = {
  bookmarks: [],
  highlights: [],
  vocab: [],
};

const HTML_TEMPLATE = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
<style>
  :root {
    --paper: __PAPER__; --ink: __INK__; --muted: __MUTED__;
    --panel: __PANEL__; --panel-alt: __PANEL_ALT__; --border: __BORDER__;
    --accent: __ACCENT__; --accent-soft: __ACCENT_SOFT__;
  }
  html, body { margin: 0; padding: 0; height: 100%; overflow: hidden; background: var(--paper); color: var(--ink); }
  /* The controls have a strip of their own, so they never cover the text. */
  #viewer { height: calc(100vh - 54px); width: 100vw; }
  .hidden { display: none !important; }
  .icon { vertical-align: -0.3em; pointer-events: none; }

  .navArrow {
    position: fixed; bottom: 4px; width: 64px; height: 46px;
    display: flex; align-items: center; justify-content: center;
    font-size: 24px; color: var(--muted);
    z-index: 10; user-select: none; -webkit-user-select: none; font-family: Georgia, serif;
  }
  .navArrow.left { left: 6px; }
  .navArrow.right { right: 6px; }

  .tocToggle {
    position: fixed; bottom: 4px; left: calc(50% - 32px); width: 64px; height: 46px;
    display: flex; align-items: center; justify-content: center;
    font-size: 19px; color: var(--muted); z-index: 10;
  }

  .panel {
    position: fixed; top: 0; right: 0; bottom: 0; width: 78vw; max-width: 340px;
    background: var(--panel); z-index: 20; display: flex; flex-direction: column;
    box-shadow: -8px 0 30px rgba(0, 0, 0, 0.18);
    font-family: -apple-system, 'Segoe UI', sans-serif;
  }
  .panelTabs { display: flex; gap: 4px; padding: 10px; border-bottom: 1px solid var(--border); align-items: center; }
  .tab {
    background: transparent; border: none; color: var(--muted); font-size: 11px; font-weight: 700;
    text-transform: uppercase; letter-spacing: 0.5px; padding: 8px; border-radius: 8px;
  }
  .tab.active { color: var(--accent); background: var(--accent-soft); }
  .panelClose { margin-left: auto; background: transparent; border: none; color: var(--muted); font-size: 14px; padding: 6px; }
  .panelBody { flex: 1; overflow-y: auto; padding: 12px; }
  .tocItem { display: block; width: 100%; text-align: left; background: transparent; border: none; color: var(--ink); font-size: 13px; padding: 8px 6px; border-radius: 8px; }
  .tocItem.depth1 { padding-left: 20px; color: var(--muted); }
  .tocItem.depth2 { padding-left: 34px; color: var(--muted); font-size: 12px; }
  .panelRow { display: flex; gap: 8px; background: var(--panel-alt); border-radius: 10px; padding: 10px; margin-bottom: 8px; font-size: 12px; }
  .panelRow .rowText { flex: 1; min-width: 0; }
  .rowTitle { font-weight: 600; color: var(--ink); }
  .rowMeta { color: var(--muted); font-size: 11px; }
  .rowBtn { background: transparent; border: none; color: var(--muted); font-size: 13px; }
  .panelAction { width: 100%; margin-bottom: 10px; padding: 10px; border-radius: 10px; border: 1px solid var(--border); background: var(--panel); color: var(--ink); font-weight: 600; font-size: 12px; }
  .panelEmpty { color: var(--muted); font-size: 12px; text-align: center; padding: 18px 6px; }
  .searchInput {
    width: 100%; box-sizing: border-box; margin-bottom: 10px; padding: 10px 12px;
    border-radius: 10px; border: 1px solid var(--border);
    background: var(--panel-alt); color: var(--ink); font-size: 13px; outline: none;
    font-family: -apple-system, 'Segoe UI', sans-serif;
  }
  .searchResult .rowMeta { line-height: 15px; }

  .selectionBar {
    position: fixed; bottom: 74px; left: 50%; transform: translateX(-50%);
    display: flex; gap: 6px; background: var(--panel); border: 1px solid var(--border); border-radius: 12px;
    padding: 7px; z-index: 25; box-shadow: 0 6px 24px rgba(60, 42, 20, 0.15);
    font-family: -apple-system, 'Segoe UI', sans-serif;
  }
  .selBtn { background: var(--panel-alt); color: var(--ink); border: none; border-radius: 8px; padding: 8px 11px; font-size: 12px; font-weight: 600; }

  .definitionCard {
    position: fixed; bottom: 74px; left: 50%; transform: translateX(-50%); width: 88vw; max-width: 420px;
    background: var(--panel); border: 1px solid var(--border); border-radius: 14px; padding: 14px; z-index: 26;
    box-shadow: 0 6px 24px rgba(60, 42, 20, 0.15); font-family: -apple-system, 'Segoe UI', sans-serif;
  }
  .definitionHeader { display: flex; justify-content: space-between; align-items: center; font-weight: 700; color: var(--ink); margin-bottom: 6px; }
  .defPos { color: var(--accent); font-size: 10px; text-transform: uppercase; letter-spacing: 1px; font-weight: 700; }
  .defText { color: var(--ink); font-size: 12px; line-height: 17px; }
  .defPhonetic { color: var(--muted); font-size: 12px; margin-bottom: 6px; }
  #definitionBody { max-height: 40vh; overflow-y: auto; }

  /* Focus session: only the page, until the controls are called. The page
     edges keep turning pages while the arrows are out of sight. */
  .navArrow, .tocToggle { transition: opacity 0.5s ease; }
  body[data-room='quiet'] .navArrow, body[data-room='quiet'] .tocToggle { opacity: 0; }
  body[data-room='quiet'] .tocToggle { pointer-events: none; }

</style>
<script>__JSZIP_JS__</script>
<script>__EPUB_JS__</script>
<script>__NARRATION_JS__</script>
<script>__PAGE_TURN_JS__</script>
<script>__READING_JS__</script>
</head>
<body>
<div id="viewer"></div>
<div class="navArrow left" id="navPrev" role="button" tabindex="0" aria-label="Previous page">${iconSvg('left')}</div>
<div class="navArrow right" id="navNext" role="button" tabindex="0" aria-label="Next page">${iconSvg('right')}</div>
<div class="tocToggle" id="tocToggle" role="button" tabindex="0" aria-label="Contents and bookmarks">${iconSvg('list')}</div>

<div id="panel" class="panel hidden">
  <div class="panelTabs">
    <button class="tab active" data-tab="contents">Contents</button>
    <button class="tab" data-tab="bookmarks">Bookmarks</button>
    <button class="tab" data-tab="highlights">Highlights</button>
    <button class="tab" data-tab="search">Search</button>
    <button class="tab" data-tab="words">Words</button>
    <button id="panelClose" class="panelClose" aria-label="Close panel">${iconSvg('close')}</button>
  </div>
  <div id="panelBody" class="panelBody"></div>
</div>

<div id="selectionBar" class="selectionBar hidden">
  <button class="selBtn" data-action="highlight">Highlight</button>
  <button class="selBtn" data-action="define">Define</button>
  <button class="selBtn" data-action="save">Save word</button>
</div>

<div id="undoBar" class="selectionBar hidden">
  <button id="undoBtn" class="selBtn">${iconSvg('check')} Highlighted · Undo</button>
</div>

<div id="definitionCard" class="definitionCard hidden">
  <div class="definitionHeader"><span id="definitionWord"></span><button id="definitionClose" class="panelClose" aria-label="Close definition">${iconSvg('close')}</button></div>
  <div id="definitionBody"></div>
</div>

<script>
(function () {
  function decode(b64) {
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }
  function post(msg) {
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify(msg));
    } else if (window.parent !== window) {
      window.parent.postMessage(JSON.stringify(msg), '*');
    }
  }

  var bookState = __INITIAL_STATE__;
  if (!bookState.bookmarks) bookState.bookmarks = [];
  if (!bookState.highlights) bookState.highlights = [];
  if (!bookState.vocab) bookState.vocab = [];
  function saveState() { post({ type: 'state:save', state: bookState }); }

  var toc = [];
  var currentLocation = null;
  var currentContents = null;
  var selection = null;
  var lastLookup = null;
  var pendingLookups = {};
  var lookupCounter = 0;
  var activeTab = 'contents';

  var panel = document.getElementById('panel');
  var panelBody = document.getElementById('panelBody');
  var selectionBar = document.getElementById('selectionBar');
  var definitionCard = document.getElementById('definitionCard');
  var definitionWord = document.getElementById('definitionWord');
  var definitionBody = document.getElementById('definitionBody');

  var book = ePub(decode(__BOOK_B64_JSON_PLACEHOLDER__));
  ShelfPages.startChaptersOnNewPage(book);
  var rendition = book.renderTo('viewer', {
    width: '100%',
    height: '100%',
    flow: 'paginated',
    spread: 'none'
  });
  var look = __LOOK__;
  var fonts = __FONTS__.map(function (font) {
    if (!font.data) return font;
    var url = URL.createObjectURL(new Blob([decode(font.data)], { type: 'font/ttf' }));
    return { family: font.family, weight: font.weight, style: font.style, url: url };
  });
  var reading = ShelfReading.attach({
    rendition: rendition,
    host: document.getElementById('viewer'),
    look: look,
    fonts: fonts
  });
  var turner = null;
  function makeTurner() {
    if (turner) turner.destroy();
    turner = ShelfPages.createTurner({
      rendition: rendition,
      host: document.getElementById('viewer'),
      parent: document.body,
      paper: look.paper,
      zIndex: 6
    });
  }
  makeTurner();
  window.__rendition = rendition;

  // Turned by the reader, not by the voice: the app answers with a light touch.
  var byHand = false;
  function turnByHand(direction) {
    byHand = true;
    turner.turn(direction);
  }

  window.__setLook = function (next) {
    if (JSON.stringify(next) === JSON.stringify(look)) return;
    var before = look;
    look = next;
    var root = document.documentElement.style;
    root.setProperty('--paper', look.paper);
    root.setProperty('--ink', look.ink);
    narrationColors.sentence = look.sentence;
    if (before.paper !== look.paper) {
      makeTurner();
      bookState.highlights.forEach(function (entry) {
        try { rendition.annotations.remove(entry.cfi, 'highlight'); } catch (e) {}
        addHighlight(entry);
      });
    }
    reading.apply(look).then(function () { turner.refresh(); });
  };

  window.__setRoom = function (room) {
    if (room) document.body.dataset.room = room;
    else delete document.body.dataset.room;
  };

  window.__dictionary = function (requestId, result) {
    var resolve = pendingLookups[requestId];
    if (resolve) { delete pendingLookups[requestId]; resolve(result || { error: 'Lookup failed' }); }
  };

  window.addEventListener('message', function (event) {
    var data = null;
    try { data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data; } catch (e) { return; }
    if (!data) return;
    if (data.type === 'look') window.__setLook(data.value);
    if (data.type === 'room') window.__setRoom(data.value);
    if (data.type === 'dictionary') window.__dictionary(data.requestId, data.result);
  });

  // Read aloud: the app asks for text and says what to highlight.
  var narrationColors = { sentence: look.sentence, word: '#e9b768', wordText: '#2b2118' };
  var narration = ShelfNarration.epubSource({
    book: book,
    rendition: rendition,
    colors: narrationColors,
    onMoved: function () { post({ type: 'narration:moved' }); }
  });
  window.__narrate = ShelfNarration.serve(narration, post);
  rendition.on('relocated', narration.relocated);

  function lookup(word) {
    return new Promise(function (resolve) {
      var requestId = String(++lookupCounter);
      pendingLookups[requestId] = resolve;
      post({ type: 'lookup', requestId: requestId, word: word });
    });
  }

  function addHighlight(annotation) {
    rendition.annotations.highlight(annotation.cfi, {}, function () {}, 'shelf-hl', {
      fill: '#e8c877',
      'fill-opacity': look.dark ? '0.32' : '0.5',
      'mix-blend-mode': look.dark ? 'screen' : 'multiply'
    });
  }
  bookState.highlights.forEach(addHighlight);

  function removeHighlight(annotation) {
    try { rendition.annotations.remove(annotation.cfi, 'highlight'); } catch (e) {}
    bookState.highlights = bookState.highlights.filter(function (entry) {
      return entry.cfi !== annotation.cfi;
    });
    saveState();
  }

  // A highlight made by mistake must be undoable right away, not only from
  // the panel later.
  var undoBar = document.getElementById('undoBar');
  var undoBtn = document.getElementById('undoBtn');
  var lastHighlight = null;
  var undoTimer = null;
  function showUndo(annotation) {
    lastHighlight = annotation;
    selectionBar.classList.add('hidden');
    undoBar.classList.remove('hidden');
    clearTimeout(undoTimer);
    undoTimer = setTimeout(hideUndo, 5000);
  }
  function hideUndo() {
    clearTimeout(undoTimer);
    lastHighlight = null;
    undoBar.classList.add('hidden');
  }
  undoBtn.addEventListener('click', function () {
    if (lastHighlight) removeHighlight(lastHighlight);
    hideUndo();
  });

  rendition.hooks.content.register(function (contents) {
    currentContents = contents;
    var doc = contents.document;
    doc.addEventListener('click', function (event) {
      var across = turner.across(event);
      if (across < 0.3) turnByHand('prev');
      else if (across > 0.7) turnByHand('next');
    });
  });

  rendition.on('selected', function (cfiRange, contents) {
    var text = '';
    try { text = (contents.window.getSelection().toString() || '').trim(); } catch (e) {}
    if (!text) return;
    selection = { cfi: cfiRange, text: text };
    currentContents = contents;
    selectionBar.classList.remove('hidden');
  });

  rendition.on('relocated', function (loc) {
    selectionBar.classList.add('hidden');
    currentLocation = { cfi: loc.start.cfi, percent: null, href: loc.start.href };
    measure();
    postPlace(!reading.settled());
    byHand = false;
  });

  // Stays null until the book is measured; the app then keeps the last known
  // percentage. Reporting 0 instead would lose the reader's place.
  function measure() {
    try {
      if (book.locations.length()) {
        currentLocation.percent = book.locations.percentageFromCfi(currentLocation.cfi);
      }
    } catch (e) {}
  }

  function postPlace(turned) {
    var contents = rendition.getContents()[0];
    post({
      type: 'location',
      cfi: currentLocation.cfi,
      percent: currentLocation.percent,
      turned: turned,
      byHand: turned && byHand,
      chapterWords: contents
        ? ShelfNarration.chapterWordsLeft(book, contents, currentLocation.cfi, toc)
        : null
    });
  }

  document.getElementById('navPrev').addEventListener('click', function (e) { e.stopPropagation(); turnByHand('prev'); });
  document.getElementById('navNext').addEventListener('click', function (e) { e.stopPropagation(); turnByHand('next'); });
  document.getElementById('tocToggle').addEventListener('click', function () {
    if (panel.classList.contains('hidden')) openPanel('contents'); else closePanel();
  });
  document.getElementById('panelClose').addEventListener('click', closePanel);
  document.getElementById('definitionClose').addEventListener('click', function () { definitionCard.classList.add('hidden'); });

  var tabButtons = panel.querySelectorAll('.tab');
  for (var i = 0; i < tabButtons.length; i++) {
    tabButtons[i].addEventListener('click', function (event) {
      activeTab = event.currentTarget.getAttribute('data-tab');
      renderPanel();
    });
  }

  selectionBar.addEventListener('click', function (event) {
    var action = event.target.getAttribute('data-action');
    if (!action || !selection) return;
    if (action === 'highlight') {
      var exists = bookState.highlights.some(function (entry) { return entry.cfi === selection.cfi; });
      if (!exists) {
        var annotation = { cfi: selection.cfi, text: selection.text.slice(0, 200), at: Date.now() };
        bookState.highlights.push(annotation);
        addHighlight(annotation);
        saveState();
        showUndo(annotation);
      }
      clearSelection();
    } else if (action === 'define') {
      showDefinition(firstWord(selection.text));
    } else if (action === 'save') {
      saveWord();
    }
  });

  function firstWord(text) {
    var match = text.match(/[A-Za-z][A-Za-z'-]*/);
    return match ? match[0] : (text.trim().split(/\\s+/)[0] || '');
  }

  function clearSelection() {
    try { currentContents.window.getSelection().removeAllRanges(); } catch (e) {}
    selection = null;
    selectionBar.classList.add('hidden');
  }

  function showDefinition(word) {
    definitionCard.classList.remove('hidden');
    definitionWord.textContent = word;
    definitionBody.textContent = 'Looking up…';
    lookup(word).then(function (result) {
      lastLookup = { word: word, result: result };
      renderDefinition(word, result);
    });
  }

  function renderDefinition(word, result) {
    definitionWord.textContent = word;
    definitionBody.innerHTML = '';
    if (!result || result.error) {
      definitionBody.textContent = (result && result.error) || 'No definition found';
      return;
    }
    if (result.phonetic) {
      var phonetic = document.createElement('div');
      phonetic.className = 'defPhonetic';
      phonetic.textContent = result.phonetic;
      definitionBody.appendChild(phonetic);
    }
    (result.meanings || []).forEach(function (meaning) {
      var pos = document.createElement('div');
      pos.className = 'defPos';
      pos.textContent = meaning.partOfSpeech || '';
      definitionBody.appendChild(pos);
      (meaning.definitions || []).forEach(function (definition) {
        var line = document.createElement('div');
        line.className = 'defText';
        line.textContent = '• ' + definition;
        definitionBody.appendChild(line);
      });
    });
  }

  function saveWord() {
    var word = firstWord(selection.text).toLowerCase();
    var finish = function (definition) {
      var exists = bookState.vocab.some(function (entry) { return entry.word.toLowerCase() === word; });
      if (!exists) {
        bookState.vocab.unshift({ word: word, definition: definition || '', cfi: selection.cfi });
        saveState();
      }
      clearSelection();
    };
    if (lastLookup && lastLookup.word.toLowerCase() === word && !lastLookup.result.error) {
      var first = lastLookup.result.meanings && lastLookup.result.meanings[0];
      finish(first && first.definitions && first.definitions[0]);
    } else {
      lookup(word).then(function (result) {
        var first = !result.error && result.meanings && result.meanings[0];
        finish(first && first.definitions && first.definitions[0]);
      });
    }
  }

  function flattenToc(items, depth, out) {
    out = out || [];
    (items || []).forEach(function (item) {
      if (item.label && item.href) out.push({ label: item.label.trim(), href: item.href, depth: depth || 0 });
      if (item.subitems && item.subitems.length) flattenToc(item.subitems, (depth || 0) + 1, out);
    });
    return out;
  }

  book.loaded.navigation.then(function (navigation) {
    toc = flattenToc(navigation.toc, 0);
    if (currentLocation) postPlace();
  }).catch(function () {});

  function openPanel(tab) {
    activeTab = tab || activeTab;
    selectionBar.classList.add('hidden');
    panel.classList.remove('hidden');
    renderPanel();
  }
  function closePanel() { panel.classList.add('hidden'); }

  function emptyEl(text) {
    var el = document.createElement('div');
    el.className = 'panelEmpty';
    el.textContent = text;
    return el;
  }

  function panelRow(title, meta, onOpen, onRemove) {
    var row = document.createElement('div');
    row.className = 'panelRow';
    var textWrap = document.createElement('div');
    textWrap.className = 'rowText';
    var titleEl = document.createElement('div');
    titleEl.className = 'rowTitle';
    titleEl.textContent = title;
    var metaEl = document.createElement('div');
    metaEl.className = 'rowMeta';
    metaEl.textContent = meta || '';
    textWrap.appendChild(titleEl);
    textWrap.appendChild(metaEl);
    textWrap.addEventListener('click', onOpen);
    row.appendChild(textWrap);
    var remove = document.createElement('button');
    remove.className = 'rowBtn';
    remove.innerHTML = '${iconSvg('close')}';
    remove.addEventListener('click', function (event) { event.stopPropagation(); onRemove(); });
    row.appendChild(remove);
    return row;
  }

  function chapterLabel() {
    if (!currentLocation || !currentLocation.href) return '';
    var href = currentLocation.href.split('#')[0];
    var label = '';
    toc.forEach(function (item) { if (item.href.split('#')[0] === href) label = item.label; });
    return label;
  }

  function addBookmark() {
    if (!currentLocation) return;
    var label = chapterLabel() || 'Page at ' + Math.round((currentLocation.percent || 0) * 100) + '%';
    bookState.bookmarks.unshift({
      cfi: currentLocation.cfi,
      percent: currentLocation.percent || 0,
      label: label
    });
    saveState();
    renderPanel();
  }

  function renderPanel() {
    var tabs = panel.querySelectorAll('.tab');
    for (var t = 0; t < tabs.length; t++) {
      tabs[t].classList.toggle('active', tabs[t].getAttribute('data-tab') === activeTab);
    }
    panelBody.innerHTML = '';
    searchStatusEl = null;
    searchResultsEl = null;
    if (activeTab === 'contents') {
      var markBtn = document.createElement('button');
      markBtn.className = 'panelAction';
      markBtn.textContent = '+ Bookmark this page';
      markBtn.addEventListener('click', addBookmark);
      panelBody.appendChild(markBtn);
      if (!toc.length) panelBody.appendChild(emptyEl('No table of contents in this book.'));
      toc.forEach(function (item) {
        var btn = document.createElement('button');
        btn.className = 'tocItem' + (item.depth > 0 ? ' depth' + Math.min(item.depth, 2) : '');
        btn.textContent = item.label;
        btn.addEventListener('click', function () { rendition.display(item.href); closePanel(); });
        panelBody.appendChild(btn);
      });
    } else if (activeTab === 'bookmarks') {
      if (!bookState.bookmarks.length) panelBody.appendChild(emptyEl('No bookmarks yet.'));
      bookState.bookmarks.forEach(function (mark, index) {
        panelBody.appendChild(panelRow(
          mark.label,
          Math.round((mark.percent || 0) * 100) + '%',
          function () { rendition.display(mark.cfi); closePanel(); },
          function () { bookState.bookmarks.splice(index, 1); saveState(); renderPanel(); }
        ));
      });
    } else if (activeTab === 'highlights') {
      if (!bookState.highlights.length) panelBody.appendChild(emptyEl('No highlights yet.'));
      bookState.highlights.forEach(function (entry) {
        panelBody.appendChild(panelRow(
          entry.text.length > 90 ? entry.text.slice(0, 90) + '…' : entry.text,
          'Highlight',
          function () { rendition.display(entry.cfi); closePanel(); },
          function () { removeHighlight(entry); renderPanel(); }
        ));
      });
    } else if (activeTab === 'search') {
      renderSearchPanel();
    } else {
      if (!bookState.vocab.length) panelBody.appendChild(emptyEl('Words you save appear here.'));
      bookState.vocab.forEach(function (entry, index) {
        panelBody.appendChild(panelRow(
          entry.word,
          entry.definition || '',
          function () { if (entry.cfi) { rendition.display(entry.cfi); closePanel(); } },
          function () { bookState.vocab.splice(index, 1); saveState(); renderPanel(); }
        ));
      });
    }
  }

  // ------------------------------------------------------------------ search
  var MAX_SEARCH_RESULTS = 60;
  var searchState = { query: '', needle: '', results: [], running: false, done: false };
  var searchStatusEl = null;
  var searchResultsEl = null;

  function makeExcerpt(text, at, length, radius) {
    radius = radius || 42;
    var start = Math.max(0, at - radius);
    var end = Math.min(text.length, at + length + radius);
    var slice = text.slice(start, end).replace(/\\s+/g, ' ').trim();
    return (start > 0 ? '…' : '') + slice + (end < text.length ? '…' : '');
  }

  function labelForHref(href) {
    var clean = (href || '').split('#')[0];
    var label = '';
    toc.forEach(function (item) { if (item.href.split('#')[0] === clean) label = item.label; });
    return label;
  }

  function renderSearchPanel() {
    var input = document.createElement('input');
    input.className = 'searchInput';
    input.type = 'search';
    input.placeholder = 'Search this book';
    input.value = searchState.query;
    input.addEventListener('input', function () { searchState.query = input.value; });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') runSearch(input.value);
    });
    panelBody.appendChild(input);

    searchStatusEl = document.createElement('div');
    searchStatusEl.className = 'panelEmpty';
    panelBody.appendChild(searchStatusEl);

    searchResultsEl = document.createElement('div');
    panelBody.appendChild(searchResultsEl);

    updateSearchStatus();
    searchState.results.forEach(appendSearchResult);
  }

  function updateSearchStatus() {
    if (!searchStatusEl) return;
    if (searchState.running) {
      searchStatusEl.textContent = 'Searching… (' + searchState.results.length + ')';
    } else if (searchState.done) {
      searchStatusEl.textContent = searchState.results.length
        ? searchState.results.length + (searchState.results.length === 1 ? ' match' : ' matches')
        : 'No matches.';
    } else {
      searchStatusEl.textContent = 'Type a word or phrase and press Enter.';
    }
  }

  function appendSearchResult(result) {
    if (!searchResultsEl) return;
    var row = document.createElement('div');
    row.className = 'panelRow searchResult';
    var textWrap = document.createElement('div');
    textWrap.className = 'rowText';
    var title = document.createElement('div');
    title.className = 'rowTitle';
    title.textContent = result.chapter || 'Match';
    var meta = document.createElement('div');
    meta.className = 'rowMeta';
    meta.textContent = result.excerpt;
    textWrap.appendChild(title);
    textWrap.appendChild(meta);
    textWrap.addEventListener('click', function () { jumpToResult(result); });
    row.appendChild(textWrap);
    searchResultsEl.appendChild(row);
  }

  function runSearch(rawQuery) {
    var query = (rawQuery || '').trim();
    if (!query) return;
    searchState.query = query;
    searchState.needle = query.toLowerCase();
    searchState.results = [];
    searchState.running = true;
    searchState.done = false;
    if (searchResultsEl) searchResultsEl.innerHTML = '';

    var currentHref = currentLocation && currentLocation.href
      ? currentLocation.href.split('#')[0]
      : null;

    function addMatches(href, text) {
      var lower = text.toLowerCase();
      var from = 0;
      while (searchState.results.length < MAX_SEARCH_RESULTS) {
        var at = lower.indexOf(searchState.needle, from);
        if (at === -1) break;
        var result = {
          href: href,
          chapter: labelForHref(href),
          excerpt: makeExcerpt(text, at, searchState.needle.length)
        };
        searchState.results.push(result);
        appendSearchResult(result);
        from = at + searchState.needle.length;
      }
    }

    // The section on screen is already loaded - read it instead of reloading.
    if (currentHref) {
      rendition.getContents().forEach(function (contents) {
        var doc = contents.document;
        if (doc && doc.body) addMatches(currentHref, doc.body.textContent || '');
      });
    }

    var items = (book.spine && book.spine.spineItems) || [];
    var index = 0;
    function next() {
      if (searchState.query !== query) return; // a newer search took over
      updateSearchStatus();
      if (index >= items.length || searchState.results.length >= MAX_SEARCH_RESULTS) {
        searchState.running = false;
        searchState.done = true;
        updateSearchStatus();
        return;
      }
      var item = items[index++];
      if (!item.linear) return next();
      var href = item.href.split('#')[0];
      if (href === currentHref) return next();
      Promise.resolve(item.load(book.load.bind(book)))
        .then(function (contents) {
          var root = contents && (contents.body || contents);
          addMatches(item.href, (root && root.textContent) || '');
          item.unload();
          next();
        })
        .catch(function () { next(); });
    }
    next();
  }

  function jumpToResult(result) {
    closePanel();
    rendition.display(result.href).then(function () {
      setTimeout(function () { revealMatch(); }, 300);
    }).catch(function () {});
  }

  // Selects the first visible match (so it is highlighted) and scrolls to it.
  // Matches can span inline markup (<em>, <a>, ...), so the selection is built
  // from a range across text nodes, not from a single node.
  function revealMatch() {
    var needle = searchState.needle;
    if (!needle) return;
    var contents = rendition.getContents();
    for (var i = 0; i < contents.length; i++) {
      var doc = contents[i].document;
      if (!doc || !doc.body) continue;
      var walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
      var nodes = [];
      var full = '';
      var node;
      while ((node = walker.nextNode())) {
        nodes.push({ node: node, start: full.length });
        full += node.nodeValue || '';
      }
      var at = full.toLowerCase().indexOf(needle);
      if (at === -1) continue;
      var range = buildRange(doc, nodes, at, at + needle.length);
      if (!range) continue;
      var selection = doc.defaultView.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      var el = range.startContainer.parentElement;
      if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' });
      return;
    }
  }

  function buildRange(doc, nodes, start, end) {
    function locate(position) {
      for (var i = 0; i < nodes.length; i++) {
        var entry = nodes[i];
        var length = (entry.node.nodeValue || '').length;
        if (position <= entry.start + length) {
          return { node: entry.node, offset: Math.max(0, position - entry.start) };
        }
      }
      return null;
    }
    var from = locate(start);
    var to = locate(end);
    if (!from || !to) return null;
    var range = doc.createRange();
    try {
      range.setStart(from.node, from.offset);
      range.setEnd(to.node, to.offset);
      return range;
    } catch (e) {
      return null;
    }
  }

  function sectionHasText(root) {
    return Boolean(root && (root.textContent || '').trim().length > 40);
  }
  function findFirstTextHref(book) {
    var items = (book.spine && book.spine.spineItems) || [];
    var index = 0;
    function next() {
      if (index >= items.length) return Promise.resolve(null);
      var item = items[index++];
      if (!item.linear) return next();
      return Promise.resolve(item.load(book.load.bind(book)))
        .then(function (contents) {
          var root = contents && (contents.body || contents);
          var hasText = sectionHasText(root);
          item.unload();
          return hasText ? item.href : next();
        })
        .catch(function () { return next(); });
    }
    return next();
  }

  function startLocations() {
    book.ready
      .then(function () { return book.locations.generate(1024); })
      .then(function () {
        if (currentLocation) { measure(); postPlace(false); }
        post({ type: 'ready' });
      })
      .catch(function () {});
  }
  function display(target) {
    return (target ? reading.open(target) : rendition.display())
      .catch(function (err) { post({ type: 'error', message: String(err) }); })
      .then(startLocations);
  }

  var initial = __INITIAL__;
  if (initial) {
    display(initial);
  } else {
    book.loaded.spine
      .then(function () { return findFirstTextHref(book); })
      .then(function (href) { display(href); });
  }
})();
</script>
</body>
</html>`;

/**
 * Serializes a value for embedding inside a <script> block. Escaping `<`
 * (plus the two JS line separators) keeps user-controlled strings such as
 * bookmark labels from closing the script tag or breaking the parser.
 */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function buildHtml(
  jszipSource: string,
  epubJsSource: string,
  bookBase64: string,
  initialLocation: string | null,
  bookState: ReaderBookState,
  palette: Palette,
  look: ReadingLook,
  fonts: PageFont[] = []
): string {
  return HTML_TEMPLATE.replace('__JSZIP_JS__', () => jszipSource)
    .replace('__EPUB_JS__', () => epubJsSource)
    .replace('__NARRATION_JS__', () => NARRATION_PAGE_SOURCE)
    .replace('__PAGE_TURN_JS__', () => PAGE_TURN_SOURCE)
    .replace('__READING_JS__', () => READING_PAGE_SOURCE)
    .replace('__FONTS__', () => jsonForScript(fonts))
    .replace('__LOOK__', () => jsonForScript(look))
    .replace('__BOOK_B64_JSON_PLACEHOLDER__', () => jsonForScript(bookBase64))
    .replace('__INITIAL_STATE__', () => jsonForScript(bookState))
    .replace('__INITIAL__', () => jsonForScript(initialLocation))
    .replaceAll('__PAPER__', look.paper)
    .replaceAll('__INK__', look.ink)
    .replaceAll('__MUTED__', palette.muted)
    .replaceAll('__PANEL__', palette.card)
    .replaceAll('__PANEL_ALT__', palette.cardAlt)
    .replaceAll('__BORDER__', palette.border)
    .replaceAll('__ACCENT__', palette.accent)
    .replaceAll('__ACCENT_SOFT__', palette.accentSoft);
}
