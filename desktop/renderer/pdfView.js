/**
 * Desktop PDF viewer: pdf.js inside an iframe (srcdoc). Pages render lazily,
 * scroll position and word counts are posted to the parent window so the
 * renderer can track progress and session speed, and the text layer powers
 * an in-document search.
 */
function buildPdfDocument(pdfJsSource, workerSource, bookBase64, initialPercent, narrationSource) {
  const workerJson = JSON.stringify(workerSource).replace(/</g, '\\u003c');
  const bookJson = JSON.stringify(bookBase64);
  const initial = Math.min(1, Math.max(0, Number(initialPercent) || 0));
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; background: #3a352d; }
  #pages { padding: 8px; }
  .page { position: relative; margin: 0 auto 8px; background: #fff; overflow: hidden; box-shadow: 0 2px 10px rgba(0,0,0,0.45); }
  .page canvas { display: block; width: 100%; height: 100%; }
  .pageNo { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #b9b0a0; font-family: 'Segoe UI', sans-serif; font-size: 12px; }
  #status { color: #cfc6b4; font-family: 'Segoe UI', sans-serif; font-size: 13px; text-align: center; padding: 16px; }
  #searchToggle { position: fixed; top: 10px; right: 10px; z-index: 30; width: 40px; height: 40px; border-radius: 20px; border: none; background: rgba(20,17,13,0.78); color: #f2ead9; font-size: 18px; cursor: pointer; }
  #searchPanel { position: fixed; inset: 0; z-index: 40; background: rgba(20,17,13,0.97); display: flex; flex-direction: column; padding: 14px; font-family: 'Segoe UI', sans-serif; }
  #searchPanel.hidden { display: none; }
  .searchHeader { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; }
  #searchInput { flex: 1; padding: 10px 12px; border-radius: 10px; border: 1px solid #4a4438; background: #26211a; color: #f2ead9; font-size: 14px; outline: none; }
  #searchClose { background: transparent; border: none; color: #cfc6b4; font-size: 16px; padding: 8px; cursor: pointer; }
  #searchStatus { color: #cfc6b4; font-size: 12px; padding: 6px 2px 10px; }
  #searchResults { flex: 1; overflow-y: auto; }
  .searchResult { background: #26211a; border-radius: 10px; padding: 10px; margin-bottom: 8px; color: #f2ead9; font-size: 12px; line-height: 16px; cursor: pointer; }
  .searchResult .resultPage { color: #e0a458; font-weight: 700; font-size: 11px; margin-bottom: 3px; }
</style>
<script>${pdfJsSource}</script>
<script>${narrationSource}</script>
</head>
<body>
<div id="pages"></div>
<div id="status">Opening document…</div>
<button id="searchToggle" aria-label="Search this PDF">${ShelfCore.iconSvg('search')}</button>
<div id="searchPanel" class="hidden">
  <div class="searchHeader">
    <input id="searchInput" type="search" placeholder="Search this PDF" />
    <button id="searchClose" aria-label="Close search">${ShelfCore.iconSvg('close')}</button>
  </div>
  <div id="searchStatus"></div>
  <div id="searchResults"></div>
</div>
<script id="pdf-worker" type="application/json">${workerJson}</script>
<script>
(function () {
  var INITIAL_PERCENT = ${initial};
  function post(msg) {
    if (window.parent !== window) window.parent.postMessage(JSON.stringify(msg), '*');
  }
  try {
    var workerSource = JSON.parse(document.getElementById('pdf-worker').textContent);
    pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(
      new Blob([workerSource], { type: 'text/javascript' })
    );

    var bin = atob(${bookJson});
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);

    var status = document.getElementById('status');
    var pagesEl = document.getElementById('pages');
    var width = Math.min(window.innerWidth - 16, 900);
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var MAX_CONCURRENT = 1;
    var MAX_RETAINED = 4;
    var RENDER_MARGIN = '500px 0px';
    var RETENTION_MARGIN = '1600px 0px';

    var pdf = null;
    var entries = {};
    var queue = [];
    var active = 0;
    var aspect = 1.4;
    var lastActivePage = 1;
    var retained = [];

    function placeholderHeight() { return Math.round(width * aspect); }

    function makeLabel(text) {
      var label = document.createElement('div');
      label.className = 'pageNo';
      label.textContent = text;
      return label;
    }

    function createPlaceholder(pageNumber) {
      var el = document.createElement('div');
      el.className = 'page';
      el.dataset.page = String(pageNumber);
      el.style.width = width + 'px';
      el.style.height = placeholderHeight() + 'px';
      el.appendChild(makeLabel(String(pageNumber)));
      pagesEl.appendChild(el);
      entries[pageNumber] = {
        el: el, pageNumber: pageNumber, canvas: null,
        rendering: false, rendered: false, queued: false, releaseWhenDone: false
      };
    }

    function enqueue(entry) {
      if (entry.rendered || entry.rendering || entry.queued) return;
      entry.queued = true;
      queue.push(entry);
      pump();
    }

    function pump() {
      if (active >= MAX_CONCURRENT || !queue.length) return;
      var entry = queue.shift();
      entry.queued = false;
      entry.rendering = true;
      active += 1;
      renderPage(entry)
        .catch(function (error) {
          var label = entry.el.querySelector('.pageNo');
          if (label) label.textContent = 'Page ' + entry.pageNumber + ': ' + error;
        })
        .then(function () {
          active -= 1;
          entry.rendering = false;
          if (entry.releaseWhenDone) {
            entry.releaseWhenDone = false;
            release(entry);
          }
          pump();
        });
    }

    function renderPage(entry) {
      return pdf.getPage(entry.pageNumber).then(function (page) {
        var base = page.getViewport({ scale: 1 });
        var scale = (width / base.width) * dpr;
        var viewport = page.getViewport({ scale: scale });
        var canvas = document.createElement('canvas');
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        var label = entry.el.querySelector('.pageNo');
        if (label) label.remove();
        entry.el.style.height = Math.round(viewport.height / dpr) + 'px';
        entry.el.appendChild(canvas);
        entry.canvas = canvas;
        return page
          .render({ canvasContext: canvas.getContext('2d'), viewport: viewport })
          .promise.then(function () {
            page.cleanup();
            entry.rendered = true;
            retained.push(entry);
            trimRetained();
          });
      });
    }

    function release(entry) {
      if (entry.rendering) { entry.releaseWhenDone = true; return; }
      if (!entry.canvas) return;
      var canvas = entry.canvas;
      canvas.width = 0;
      canvas.height = 0;
      canvas.remove();
      entry.canvas = null;
      entry.rendered = false;
      entry.el.appendChild(makeLabel(String(entry.pageNumber)));
      retained = retained.filter(function (item) { return item !== entry; });
    }

    function trimRetained() {
      while (retained.length > MAX_RETAINED) {
        var farthest = null;
        var distance = -1;
        retained.forEach(function (entry) {
          if (entry.pageNumber === lastActivePage) return;
          var d = Math.abs(entry.pageNumber - lastActivePage);
          if (d > distance) { distance = d; farthest = entry; }
        });
        if (!farthest) break;
        release(farthest);
      }
    }

    function observe(entriesToWatch) {
      var renderObserver = new IntersectionObserver(function (items) {
        items.forEach(function (item) {
          if (!item.isIntersecting) return;
          var entry = entries[Number(item.target.dataset.page)];
          if (!entry) return;
          lastActivePage = entry.pageNumber;
          enqueue(entry);
        });
      }, { rootMargin: RENDER_MARGIN });

      var retainObserver = new IntersectionObserver(function (items) {
        items.forEach(function (item) {
          if (item.isIntersecting) return;
          var entry = entries[Number(item.target.dataset.page)];
          if (entry) release(entry);
        });
      }, { rootMargin: RETENTION_MARGIN });

      entriesToWatch.forEach(function (entry) {
        renderObserver.observe(entry.el);
        retainObserver.observe(entry.el);
      });
    }

    // ------------------------------------------------------------- position
    function postLocation() {
      var max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      post({ type: 'location', percent: Math.min(1, Math.max(0, window.scrollY / max)) });
    }

    var locationTimer = null;
    window.addEventListener('scroll', function () {
      if (locationTimer) return;
      locationTimer = setTimeout(function () {
        locationTimer = null;
        postLocation();
      }, 400);
    }, { passive: true });

    // ----------------------------------------------------------- word count
    function countPdfWords() {
      var pageNo = 1;
      var words = 0;
      function next() {
        if (pageNo > pdf.numPages) {
          if (words > 0) post({ type: 'wordcount', words: words });
          return;
        }
        var n = pageNo++;
        pdf.getPage(n)
          .then(function (page) {
            return page.getTextContent().then(function (content) {
              (content.items || []).forEach(function (item) {
                if (item.str) words += (item.str.match(/\\S+/g) || []).length;
              });
              page.cleanup();
            });
          })
          .catch(function () {})
          .then(function () { setTimeout(next, 0); });
      }
      next();
    }

    // ----------------------------------------------------------- read aloud
    var narrate = ShelfNarration.serve(
      ShelfNarration.pdfSource({
        pdf: function () { return pdf; },
        pageElement: function (n) { return entries[n] && entries[n].el; },
        width: function () { return width; },
        transform: pdfjsLib.Util.transform,
        colors: { sentence: '#f8e6b8', word: '#f0b44c' }
      }),
      post
    );
    window.addEventListener('message', function (event) {
      try { narrate(JSON.parse(event.data)); } catch (e) {}
    });

    // --------------------------------------------------------------- search
    var searchToggle = document.getElementById('searchToggle');
    var searchPanel = document.getElementById('searchPanel');
    var searchInput = document.getElementById('searchInput');
    var searchClose = document.getElementById('searchClose');
    var searchStatus = document.getElementById('searchStatus');
    var searchResults = document.getElementById('searchResults');
    var searchToken = 0;

    searchToggle.addEventListener('click', function () {
      searchPanel.classList.toggle('hidden');
      if (!searchPanel.classList.contains('hidden')) searchInput.focus();
    });
    searchClose.addEventListener('click', function () { searchPanel.classList.add('hidden'); });
    searchInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') runPdfSearch(searchInput.value);
    });

    function addPdfResult(pageNumber, excerpt) {
      var row = document.createElement('div');
      row.className = 'searchResult';
      var label = document.createElement('div');
      label.className = 'resultPage';
      label.textContent = 'Page ' + pageNumber;
      var text = document.createElement('div');
      text.textContent = excerpt;
      row.appendChild(label);
      row.appendChild(text);
      row.addEventListener('click', function () {
        searchPanel.classList.add('hidden');
        var entry = entries[pageNumber];
        if (entry && entry.el) entry.el.scrollIntoView({ block: 'start' });
      });
      searchResults.appendChild(row);
    }

    function runPdfSearch(raw) {
      var query = (raw || '').trim().toLowerCase();
      if (!query || !pdf) return;
      var token = ++searchToken;
      searchResults.innerHTML = '';
      searchStatus.textContent = 'Searching…';
      var pageNo = 1;
      var found = 0;
      function next() {
        if (token !== searchToken) return;
        if (pageNo > pdf.numPages || found >= 80) {
          searchStatus.textContent = found ? found + ' matches' : 'No matches.';
          return;
        }
        var n = pageNo++;
        pdf.getPage(n)
          .then(function (page) {
            return page.getTextContent().then(function (content) {
              var pieces = [];
              (content.items || []).forEach(function (item) {
                if (item.str) pieces.push(item.str);
              });
              page.cleanup();
              var text = pieces.join(' ').replace(/\\s+/g, ' ');
              var lower = text.toLowerCase();
              var from = 0;
              while (found < 80) {
                var at = lower.indexOf(query, from);
                if (at === -1) break;
                found += 1;
                var start = Math.max(0, at - 40);
                var end = Math.min(text.length, at + query.length + 40);
                addPdfResult(
                  n,
                  (start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '')
                );
                from = at + query.length;
              }
            });
          })
          .catch(function () {})
          .then(function () { setTimeout(next, 0); });
      }
      next();
    }

    // ---------------------------------------------------------------- start
    pdfjsLib.getDocument({ data: bytes }).promise.then(function (doc) {
      pdf = doc;
      return doc.getPage(1).then(function (page) {
        var viewport = page.getViewport({ scale: 1 });
        aspect = viewport.height / viewport.width;
        var all = [];
        for (var n = 1; n <= doc.numPages; n++) {
          createPlaceholder(n);
          all.push(entries[n]);
        }
        status.textContent = doc.numPages + (doc.numPages === 1 ? ' page' : ' pages');
        if (typeof IntersectionObserver === 'function') {
          observe(all);
        } else {
          all.forEach(enqueue);
        }
        setTimeout(function () {
          if (INITIAL_PERCENT > 0) {
            var max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
            window.scrollTo(0, INITIAL_PERCENT * max);
          }
          postLocation();
        }, 50);
        countPdfWords();
        page.cleanup();
      });
    }).catch(function (error) {
      status.textContent = 'Could not open this PDF: ' + error;
      post({ type: 'error', message: String(error) });
    });
  } catch (e) {
    post({ type: 'error', message: String(e) });
  }
})();
</script>
</body>
</html>`;
}
