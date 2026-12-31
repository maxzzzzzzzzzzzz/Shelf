/**
 * Read-aloud, page side: finds the text on screen and paints the highlight.
 *
 * One file for every reader. The desktop renderer loads it as a script; the
 * mobile EPUB and PDF documents get it injected as text (`npm run
 * sync:narration` copies it to src/lib/narrationPageSource.ts). It runs in
 * old WebViews, so: ES5 syntax, no dependencies.
 */
var ShelfNarration = (function () {
  var BLOCK = /^(ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|BODY|CAPTION|CENTER|DD|DIV|DL|DT|FIGCAPTION|FIGURE|FOOTER|H[1-6]|HEADER|HR|LI|MAIN|NAV|OL|P|PRE|SECTION|TABLE|TBODY|TD|TH|TR|UL)$/;
  var SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|MATH|RT|RP|IFRAME|HEAD|TITLE)$/i;
  // Project Gutenberg's licence is not part of the book.
  var BOILERPLATE = '#pg-header, #pg-footer, #pg-machine-header, .pg-boilerplate, .pagenum, .pageno';

  /**
   * Flattens an element into one string plus the text nodes behind it, and
   * splits that string into paragraphs. Offsets into it are what the rest of
   * the app uses to talk about positions in the page.
   */
  function collect(root) {
    var nodes = [];
    var blocks = [];
    var text = '';
    var open = null;

    function close() {
      if (open && /\S/.test(text.slice(open.start))) {
        blocks.push({ start: open.start, text: text.slice(open.start), heading: open.heading });
      }
      open = null;
      // Keeps paragraphs apart, so a range can never bridge two of them.
      text += '\n';
    }
    function walk(node, heading) {
      if (node.nodeType === 3) {
        if (!node.nodeValue) return;
        if (!open) open = { start: text.length, heading: heading };
        nodes.push({ node: node, start: text.length, length: node.nodeValue.length });
        text += node.nodeValue;
        return;
      }
      if (node.nodeType !== 1 || SKIP.test(node.nodeName)) return;
      if (node.matches && node.matches(BOILERPLATE)) return;
      var name = node.nodeName.toUpperCase();
      if (name === 'BR') { text += '\n'; return; }
      // Footnote markers ("word[12]", superscript numbers) are not read.
      if (name === 'SUP' && /^\W*\w{1,3}\W*$/.test(node.textContent || '')) return;
      var isBlock = BLOCK.test(name);
      if (isBlock) close();
      var isHeading = heading || /^H[1-6]$/.test(name);
      for (var child = node.firstChild; child; child = child.nextSibling) walk(child, isHeading);
      if (isBlock) close();
    }
    walk(root, false);
    close();
    return { nodes: nodes, blocks: blocks, text: text };
  }

  function nodeAt(nodes, position) {
    var low = 0;
    var high = nodes.length - 1;
    while (low < high) {
      var mid = (low + high + 1) >> 1;
      if (nodes[mid].start <= position) low = mid;
      else high = mid - 1;
    }
    return nodes[low];
  }

  function toRange(doc, nodes, start, end) {
    if (!nodes.length) return null;
    var from = nodeAt(nodes, start);
    var to = nodeAt(nodes, Math.max(start, end - 1));
    var range = doc.createRange();
    try {
      range.setStart(from.node, Math.min(from.length, Math.max(0, start - from.start)));
      range.setEnd(to.node, Math.min(to.length, Math.max(0, end - to.start)));
      return range;
    } catch (e) {
      return null;
    }
  }

  /** Paints ranges without touching the book's markup. */
  function createPainter(colors) {
    var painted = null;
    function clear() {
      if (!painted) return;
      try {
        if (painted.registry) {
          painted.registry.delete('shelf-sentence');
          painted.registry.delete('shelf-word');
        }
        if (painted.layer) painted.layer.remove();
      } catch (e) {}
      painted = null;
    }
    function paint(doc, sentence, word) {
      var view = doc.defaultView;
      if (!view) return;
      if (painted && painted.doc !== doc) clear();
      if (view.CSS && view.CSS.highlights && view.Highlight) {
        if (!doc.getElementById('shelf-narration-style')) {
          var style = doc.createElement('style');
          style.id = 'shelf-narration-style';
          style.textContent =
            '::highlight(shelf-sentence){background-color:' + colors.sentence + '}' +
            '::highlight(shelf-word){background-color:' + colors.word +
            (colors.wordText ? ';color:' + colors.wordText : '') + '}';
          (doc.head || doc.documentElement).appendChild(style);
        }
        var over = new view.Highlight(word);
        over.priority = 1;
        view.CSS.highlights.set('shelf-sentence', new view.Highlight(sentence));
        view.CSS.highlights.set('shelf-word', over);
        painted = { doc: doc, registry: view.CSS.highlights };
        return;
      }
      // Older WebViews: tinted boxes laid over the lines.
      if (painted && painted.layer) painted.layer.remove();
      var layer = doc.createElement('div');
      layer.setAttribute('aria-hidden', 'true');
      layer.style.cssText = 'position:absolute;top:0;left:0;width:0;height:0;pointer-events:none;opacity:0.45';
      [[sentence, colors.sentence], [word, colors.word]].forEach(function (pair) {
        var rects = pair[0].getClientRects();
        for (var i = 0; i < rects.length; i++) {
          var box = doc.createElement('div');
          box.style.cssText = 'position:absolute;border-radius:3px;background:' + pair[1] +
            ';left:' + (rects[i].left + view.pageXOffset) + 'px;top:' + (rects[i].top + view.pageYOffset) +
            'px;width:' + rects[i].width + 'px;height:' + rects[i].height + 'px';
          layer.appendChild(box);
        }
      });
      doc.documentElement.appendChild(layer);
      painted = { doc: doc, layer: layer };
    }
    return { paint: paint, clear: clear };
  }

  // -------------------------------------------------------------------- EPUB
  /** Narration source for an epub.js rendition; a passage is one section. */
  function epubSource(options) {
    var book = options.book;
    var rendition = options.rendition;
    var painter = createPainter(options.colors);
    var page = null; // { key, contents, nodes }
    var lastSpot = null;
    var lastRange = null;
    var turning = false;
    var movedTimer = null;

    function sectionIndex() {
      var location = rendition.location;
      return location && location.start ? location.start.index : -1;
    }

    function isVisible(range) {
      try {
        var rect = range.getClientRects()[0];
        var frame = range.startContainer.ownerDocument.defaultView.frameElement;
        if (!rect || !frame || !frame.isConnected) return false;
        var area = rendition.manager.container.getBoundingClientRect();
        var left = frame.getBoundingClientRect().left + rect.left;
        return left >= area.left - 2 && left < area.right - 2;
      } catch (e) {
        return false;
      }
    }

    function contentsOf(index) {
      return rendition.getContents().filter(function (entry) {
        return (entry.sectionIndex === undefined || entry.sectionIndex === index) &&
          entry.document && entry.document.body;
      })[0];
    }

    /** epub.js rebuilds the page on every resize: wait for the new one. */
    function whenReady(index, tries) {
      if (contentsOf(index) || tries <= 0) return Promise.resolve();
      return new Promise(function (resolve) { setTimeout(resolve, 100); }).then(function () {
        return whenReady(index, tries - 1);
      });
    }

    /** Points `page` at the rebuilt document. False while there is none. */
    function reconnect() {
      if (!page) return false;
      var view = page.contents.document && page.contents.document.defaultView;
      if (view && view.frameElement && view.frameElement.isConnected) return true;
      var contents = contentsOf(Number(page.key));
      if (!contents) return false;
      page = { key: page.key, contents: contents, nodes: collect(contents.document.body).nodes };
      lastRange = lastSpot && toRange(contents.document, page.nodes, lastSpot.wordStart, lastSpot.wordEnd);
      return true;
    }

    function read(index, from) {
      var contents = contentsOf(index);
      if (!contents) return null;
      var found = collect(contents.document.body);
      page = { key: String(index), contents: contents, nodes: found.nodes };
      lastRange = null;
      var lang = '';
      try { lang = book.packaging.metadata.language || ''; } catch (e) {}
      return { key: page.key, from: from ? from(found.nodes, contents) : 0, blocks: found.blocks, lang: lang };
    }

    /** Offset of the first character on the page being looked at. */
    function pageStart(nodes, contents) {
      try {
        var range = contents.range(rendition.location.start.cfi);
        var target = range.startContainer;
        var offset = range.startOffset;
        if (target.nodeType === 1) {
          target = target.childNodes[offset] || target;
          offset = 0;
        }
        for (var i = 0; i < nodes.length; i++) {
          if (nodes[i].node === target) return nodes[i].start + offset;
          if (target.compareDocumentPosition(nodes[i].node) & 4) return nodes[i].start;
        }
      } catch (e) {}
      return 0;
    }

    function load(where, after) {
      clearTimeout(movedTimer);
      if (where === 'here') {
        var index = sectionIndex();
        if (index < 0) return Promise.reject(new Error('The book is still opening.'));
        return whenReady(index, 40).then(function () {
          var passage = read(index, pageStart);
          if (!passage) throw new Error('The book is still opening.');
          return passage;
        });
      }
      function next(at) {
        var item = book.spine.get(at);
        if (!item) return Promise.resolve(null);
        if (item.linear === false || item.linear === 'no') return next(at + 1);
        turning = true;
        return Promise.resolve(rendition.display(item.href)).then(
          function () {
            return whenReady(at, 20).then(function () {
              turning = false;
              return read(at, null) || next(at + 1);
            });
          },
          function () { turning = false; return next(at + 1); }
        );
      }
      return next(Number(after) + 1);
    }

    function mark(spot) {
      if (!spot) {
        clearTimeout(movedTimer);
        lastRange = null;
        lastSpot = null;
        painter.clear();
        return;
      }
      if (!page || page.key !== spot.key) return;
      lastSpot = spot;
      if (!reconnect()) return;
      var doc = page.contents.document;
      var sentence = toRange(doc, page.nodes, spot.start, spot.end);
      var word = toRange(doc, page.nodes, spot.wordStart, spot.wordEnd);
      if (!sentence || !word) return;
      var wasVisible = !lastRange || isVisible(lastRange);
      lastRange = word;
      painter.paint(doc, sentence, word);
      // Follow the voice onto the next page - unless the reader just left.
      if (wasVisible && !turning && !isVisible(word)) {
        turning = true;
        var done = function () { turning = false; };
        Promise.resolve(rendition.display(page.contents.cfiFromRange(word))).then(done, done);
      }
    }

    /** Call on every 'relocated': tells our own page turns from the reader's. */
    function relocated() {
      clearTimeout(movedTimer);
      if (!lastRange) return;
      movedTimer = setTimeout(function () {
        // Same section after a resize or font change: find our place again.
        if (page && Number(page.key) === sectionIndex()) reconnect();
        if (lastRange && !turning && !isVisible(lastRange)) options.onMoved();
      }, 400);
    }

    return { quiet: false, load: load, mark: mark, relocated: relocated };
  }

  /**
   * Words from the page on screen to the end of its chapter, for "minutes left
   * in this chapter". Null when the contents list cannot place the chapter.
   */
  function chapterWordsLeft(book, contents, cfi, toc) {
    try {
      var doc = contents.document;
      var here = contents.range(cfi);
      var started = false;
      var end = null;
      for (var i = 0; i < toc.length; i++) {
        var section = book.spine.get(toc[i].href);
        if (!section) continue;
        if (section.index < contents.sectionIndex) started = true;
        if (section.index !== contents.sectionIndex) continue;
        var anchor = toc[i].href.split('#')[1];
        var target = anchor ? doc.getElementById(decodeURIComponent(anchor)) : doc.body;
        if (!target) continue;
        if (target === doc.body || here.comparePoint(target, 0) <= 0) started = true;
        else if (!end || target.compareDocumentPosition(end) & 4) end = target;
      }
      if (!started) return null;
      var rest = doc.createRange();
      rest.selectNodeContents(doc.body);
      rest.setStart(here.startContainer, here.startOffset);
      var footer = doc.getElementById('pg-footer');
      if (end) rest.setEndBefore(end);
      else if (footer && here.comparePoint(footer, 0) > 0) rest.setEndBefore(footer);
      var words = rest.toString().match(/\S+/g);
      return words ? words.length : null;
    } catch (e) {
      return null;
    }
  }

  // --------------------------------------------------------------------- PDF
  /** Narration source for a pdf.js document; a passage is one page. */
  function pdfSource(options) {
    var pages = {}; // page number -> { items: [{ start, length, x, y, w, h }] }
    var layer = null;
    var ruler = null;
    var userScrolledAt = 0;
    ['wheel', 'touchmove', 'pointerdown'].forEach(function (name) {
      window.addEventListener(name, function () { userScrolledAt = Date.now(); }, { passive: true });
    });

    function readPage(number) {
      return options.pdf().getPage(number).then(function (page) {
        var viewport = page.getViewport({ scale: options.width() / page.getViewport({ scale: 1 }).width });
        return page.getTextContent().then(function (content) {
          var items = [];
          var blocks = [];
          var text = '';
          var blockStart = 0;
          var line = null;
          function endBlock() {
            if (/\S/.test(text.slice(blockStart))) blocks.push({ start: blockStart, text: text.slice(blockStart) });
            text += '\n';
            blockStart = text.length;
          }
          (content.items || []).forEach(function (item) {
            if (typeof item.str !== 'string') return;
            if (item.str) {
              var m = options.transform(viewport.transform, item.transform);
              var height = Math.sqrt(m[2] * m[2] + m[3] * m[3]) || 10;
              var box = { x: m[4], y: m[5] - height, w: item.width * viewport.scale, h: height * 1.2 };
              if (line && Math.abs(box.y - line.y) > line.h * 0.5) {
                // A gap taller than the line spacing starts a new paragraph.
                if (box.y < line.y || box.y - line.y > line.h * 1.75) endBlock();
                else if (!/\s$/.test(text)) text += '\n';
              } else if (line && box.x - (line.x + line.w) > height * 0.15 && !/\s$/.test(text)) {
                text += ' ';
              }
              line = box;
              items.push({ start: text.length, length: item.str.length, str: item.str, font: ((content.styles || {})[item.fontName] || {}).fontFamily, x: box.x, y: box.y, w: box.w, h: box.h });
              text += item.str;
            }
          });
          endBlock();
          // A lone number at the top or bottom is the page number.
          blocks = blocks.filter(function (block, i) {
            return !((i === 0 || i === blocks.length - 1) && /^\s*[\divxlc.\-\u2013 ]{1,8}\s*$/i.test(block.text));
          });
          pages[number] = { items: items };
          return { key: String(number), from: 0, blocks: blocks };
        });
      });
    }

    function load(where, after) {
      if (!options.pdf()) return Promise.reject(new Error('The document is still opening.'));
      if (where === 'next') {
        var number = Number(after) + 1;
        return number > options.pdf().numPages ? Promise.resolve(null) : readPage(number);
      }
      var current = 1;
      var top = 0;
      for (var n = 1; n <= options.pdf().numPages; n++) {
        var rect = options.pageElement(n).getBoundingClientRect();
        if (rect.bottom > 60) { current = n; top = -rect.top; break; }
      }
      return readPage(current).then(function (passage) {
        var items = pages[current].items;
        for (var i = 0; i < items.length; i++) {
          if (items[i].y >= top) { passage.from = items[i].start; break; }
        }
        return passage;
      });
    }

    /** How far into an item its nth character starts, 0..1. */
    function share(item, count) {
      if (count <= 0) return 0;
      if (count >= item.length) return 1;
      // The real glyph widths are inside pdf.js; a similar font comes close.
      ruler = ruler || document.createElement('canvas').getContext('2d');
      ruler.font = '20px ' + (item.font || 'serif');
      return ruler.measureText(item.str.slice(0, count)).width / (ruler.measureText(item.str).width || 1);
    }

    function boxes(number, start, end) {
      return ((pages[number] || {}).items || []).filter(function (item) {
        return item.start < end && item.start + item.length > start;
      }).map(function (item) {
        var a = share(item, start - item.start);
        var b = share(item, end - item.start);
        return { x: item.x + a * item.w, y: item.y, w: (b - a) * item.w, h: item.h };
      });
    }

    function mark(spot) {
      if (layer) { layer.remove(); layer = null; }
      if (!spot) return;
      var host = options.pageElement(Number(spot.key));
      if (!host) return;
      layer = document.createElement('div');
      layer.setAttribute('aria-hidden', 'true');
      layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;mix-blend-mode:multiply';
      function add(box, color) {
        var el = document.createElement('div');
        el.style.cssText = 'position:absolute;border-radius:2px;background:' + color + ';left:' + box.x +
          'px;top:' + box.y + 'px;width:' + box.w + 'px;height:' + box.h + 'px';
        layer.appendChild(el);
        return el;
      }
      boxes(spot.key, spot.start, spot.end).forEach(function (box) { add(box, options.colors.sentence); });
      var words = boxes(spot.key, spot.wordStart, spot.wordEnd).map(function (box) { return add(box, options.colors.word); });
      host.appendChild(layer);
      if (words[0] && Date.now() - userScrolledAt > 4000) {
        var rect = words[0].getBoundingClientRect();
        if (rect.top < 50 || rect.bottom > window.innerHeight * 0.8) {
          window.scrollBy({ top: rect.top - window.innerHeight * 0.3, behavior: 'smooth' });
        }
      }
    }

    return { quiet: true, load: load, mark: mark };
  }

  // -------------------------------------------------------------- plain text
  /** Narration source for a scrolling element holding one text node. */
  function textSource(options) {
    var root = options.root;
    var painter = createPainter(options.colors);
    var userScrolledAt = 0;
    ['wheel', 'touchmove', 'pointerdown'].forEach(function (name) {
      root.addEventListener(name, function () { userScrolledAt = Date.now(); }, { passive: true });
    });
    return {
      quiet: true,
      load: function (where) {
        if (where === 'next') return Promise.resolve(null);
        var text = root.firstChild ? root.firstChild.nodeValue : '';
        var area = root.getBoundingClientRect();
        var from = 0;
        // Offset of the first line below the top edge.
        var low = 0;
        var high = text.length;
        while (root.scrollTop > 2 && low < high) {
          var mid = (low + high) >> 1;
          var probe = toRange(document, [{ node: root.firstChild, start: 0, length: text.length }], mid, mid + 1);
          if (probe.getBoundingClientRect().top < area.top) low = mid + 1;
          else high = mid;
          from = low;
        }
        return Promise.resolve({ key: 'text', from: from, blocks: options.split(text) });
      },
      mark: function (spot) {
        if (!spot) { painter.clear(); return; }
        if (!root.firstChild) return;
        var nodes = [{ node: root.firstChild, start: 0, length: root.firstChild.nodeValue.length }];
        var word = toRange(document, nodes, spot.wordStart, spot.wordEnd);
        painter.paint(document, toRange(document, nodes, spot.start, spot.end), word);
        var rect = word.getBoundingClientRect();
        var area = root.getBoundingClientRect();
        if (Date.now() - userScrolledAt > 4000 && (rect.top < area.top || rect.bottom > area.top + area.height * 0.8)) {
          root.scrollTo({ top: root.scrollTop + rect.top - area.top - area.height * 0.25, behavior: 'smooth' });
        }
      }
    };
  }

  // ------------------------------------------------------------------ bridge
  /** Answers createRemoteSource() in narration.ts over a message channel. */
  function serve(source, post) {
    return function (message) {
      if (!message) return;
      if (message.type === 'narration:mark') source.mark(message.mark);
      if (message.type !== 'narration:load') return;
      Promise.resolve()
        .then(function () { return source.load(message.where, message.after); })
        .then(function (passage) {
          post({ type: 'narration:passage', requestId: message.requestId, passage: passage });
        })
        .catch(function (error) {
          post({ type: 'narration:passage', requestId: message.requestId, error: String((error && error.message) || error) });
        });
    };
  }

  return { collect: collect, toRange: toRange, createPainter: createPainter, epubSource: epubSource, pdfSource: pdfSource, textSource: textSource, serve: serve, chapterWordsLeft: chapterWordsLeft };
})();
