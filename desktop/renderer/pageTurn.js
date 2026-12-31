/**
 * The pages of an EPUB: chapters start on a new one, and turning one lifts
 * the page you were reading by its corner and folds it over.
 *
 * One file for both apps. The desktop renderer loads it as a script; the
 * mobile EPUB document gets it injected as text (`npm run sync:narration`
 * copies it to src/lib/pageTurnSource.ts). It runs in old WebViews, so: ES5
 * syntax, no dependencies.
 */
var ShelfPages = (function () {
  // ---------------------------------------------------------------- chapters
  var NUMBER = '(?:\\d+|[ivxlc]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|' +
    '(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif)ty\\S*)';
  var GROUP = new RegExp('^\\W*(?:part|book|volume)\\s+(?:the\\s+)?\\w+', 'i');
  var CHAPTER = new RegExp('^\\W*(?:chapter\\s+' + NUMBER + '\\b|(?:prologue|epilogue)\\b)', 'i');
  var BLOCK = /^(address|article|aside|blockquote|center|dd|div|dl|dt|figure|footer|h[1-6]|header|hr|li|main|ol|p|pre|section|table|ul)$/;
  var HEADING = /^h[1-6]$/;
  var LISTED = /^(a|li|nav|td|th)$/;
  var SKIP = /^(script|style|head|title|template)$/;

  function nameOf(node) { return (node.localName || node.nodeName || '').toLowerCase(); }
  function textOf(node) { return (node.textContent || '').replace(/\s+/g, ' ').trim(); }

  /**
   * The contents entries that are chapters, as hrefs. Nested entries are
   * chapters when they sit under a part or under the book's own title;
   * otherwise they are sections inside a chapter and stay where they are.
   */
  function chapterHrefs(items) {
    var out = [];
    function count(list) {
      return (list || []).reduce(function (sum, item) { return sum + 1 + count(item.subitems); }, 0);
    }
    var total = count(items);
    function walk(list, open) {
      (list || []).forEach(function (item) {
        var label = (item.label || '').trim();
        var isChapter = open || CHAPTER.test(label);
        if (isChapter && item.href) out.push(item.href);
        var holdsBook = open && count(item.subitems) > total / 2;
        walk(item.subitems, open && !CHAPTER.test(label) && (GROUP.test(label) || holdsBook));
      });
    }
    walk(items, true);
    return out;
  }

  /** The block an anchor stands for: the one around it, or the one after it. */
  function blockFor(doc, target) {
    var el = target;
    while (el && el !== doc.body && !BLOCK.test(nameOf(el))) el = el.parentNode;
    if (el && el !== doc.body && el.nodeType === 1) {
      if (el === target) return el;
      var before = doc.createRange();
      before.setStart(el, 0);
      before.setEndBefore(target);
      if (!/\S/.test(before.toString())) return el;
    }
    // A loose anchor between two paragraphs, or at the end of one.
    var next = target;
    while (next && next !== doc.body) {
      if (next.nextElementSibling) {
        next = next.nextElementSibling;
        return BLOCK.test(nameOf(next)) ? next : null;
      }
      next = next.parentNode;
    }
    return null;
  }

  function addStyle(el, css) {
    el.setAttribute('style', (el.getAttribute('style') || '').replace(/;?\s*$/, ';') + css);
  }

  /** The first (or last) element in `el`, when no text comes before (after) it. */
  function edgeChild(el, first) {
    var node = first ? el.firstChild : el.lastChild;
    while (node && node.nodeType !== 1) {
      if (node.nodeType === 3 && /\S/.test(node.nodeValue)) return null;
      node = first ? node.nextSibling : node.previousSibling;
    }
    return node;
  }

  /**
   * Breaks that meet at one spot are merged, and a book's own "break-before:
   * page" beats ours there while doing nothing on a screen. So everything that
   * starts here gets our break, and everything that ends here gives up its own.
   */
  function breakBefore(doc, el) {
    var top = el;
    while (top.parentNode !== doc.body && edgeChild(top.parentNode, true) === top) top = top.parentNode;
    for (var node = top; node; node = edgeChild(node, true)) {
      addStyle(node, '-webkit-column-break-before:always !important;break-before:column !important;');
    }
    for (var end = top.previousElementSibling; end; end = edgeChild(end, false)) {
      addStyle(end, 'break-after:auto !important;');
    }
  }

  /** Marks where a section's chapters begin, before it is laid out. */
  function markChapters(doc, anchors) {
    if (!doc || !doc.body) return 0;
    var starts = [];
    anchors.forEach(function (id) {
      var target = doc.getElementById(id) || doc.getElementsByName && doc.getElementsByName(id)[0];
      var block = target && blockFor(doc, target);
      if (block) starts.push(block);
    });
    var marked = 0;
    var since = 0; // characters of running text since the last new page

    function begins(el, name) {
      if (starts.indexOf(el) >= 0) return 1;
      if (el.id === 'pg-footer' || /(^|\s)chapter(\s|$)/i.test(el.getAttribute('class') || '')) {
        // On a paragraph the class is styling, not structure.
        return name === 'div' || name === 'section' || name === 'article' || HEADING.test(name) ? 1 : 0;
      }
      if (HEADING.test(name)) return CHAPTER.test(textOf(el)) ? 1 : 0;
      // "Chapter 2" set as a plain paragraph. Not in a printed contents list.
      if ((name === 'p' || name === 'div') && (el.textContent || '').length < 120) {
        return CHAPTER.test(textOf(el)) && !el.querySelector('a[href]') ? 200 : 0;
      }
      return 0;
    }
    function walk(node, title, listed) {
      if (node.nodeType === 3) {
        if (!title) since += node.nodeValue.replace(/\s+/g, '').length;
        return;
      }
      if (node.nodeType !== 1) return;
      var name = nameOf(node);
      if (SKIP.test(name)) return;
      if (name === 'img' || name === 'svg') { since += 200; return; }
      // The text needed before it keeps a title page, or a part's name and
      // its first chapter, together.
      var needs = listed ? 0 : begins(node, name);
      if (needs && since >= needs) {
        breakBefore(doc, node);
        since = 0;
        marked++;
      }
      // The licence at the end is one piece, whatever headings it has.
      title = title || node.id === 'pg-footer' || HEADING.test(name) || (needs > 0 && textOf(node).length < 120);
      listed = listed || LISTED.test(name);
      for (var child = node.firstChild; child; child = child.nextSibling) walk(child, title, listed);
    }
    walk(doc.body, false, false);
    return marked;
  }

  /** Call right after ePub(): every section then breaks before its chapters. */
  function startChaptersOnNewPage(book) {
    // A broken contents list never loads; do not hold the book up for it.
    var contents = Promise.race([
      book.loaded.navigation.then(function (navigation) { return chapterHrefs(navigation.toc); }),
      new Promise(function (resolve) { setTimeout(function () { resolve([]); }, 3000); })
    ]).catch(function () { return []; });
    book.spine.hooks.content.register(function (doc, section) {
      return contents.then(function (hrefs) {
        var anchors = [];
        hrefs.forEach(function (href) {
          var id = href.split('#')[1];
          var target = id && book.spine.get(href);
          if (!target || target.index !== section.index) return;
          try { id = decodeURIComponent(id); } catch (e) {}
          anchors.push(id);
        });
        markChapters(doc, anchors);
      }).catch(function () {});
    });
  }

  // ------------------------------------------------------------- page turning
  var TURN_MS = 760;
  var EASE = 'cubic-bezier(0.35, 0.15, 0.65, 0.85)';
  var STEPS = 48;
  // How far the corner rises on its way over, as a share of the page width.
  var LIFT = 0.3;

  /**
   * The part of a w by h page on one side of the fold, as a CSS polygon. The
   * fold runs through `at`; `out` points from it towards the lifted corner.
   * Always eight points, so that one polygon can be animated into the next.
   */
  function cutPage(w, h, at, out, lifted) {
    var corners = [[0, 0], [w, 0], [w, h], [0, h]];
    var sign = lifted ? 1 : -1;
    function side(q) { return sign * ((q[0] - at[0]) * out[0] + (q[1] - at[1]) * out[1]); }
    var points = [];
    corners.forEach(function (a, i) {
      var b = corners[(i + 1) % 4];
      var sa = side(a);
      var sb = side(b);
      var t = sa / (sa - sb);
      var crossing = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      points.push(sa >= 0 ? a : sb >= 0 ? crossing : null);
      points.push(sb >= 0 ? b : sa >= 0 ? crossing : null);
    });
    // An edge that is cut away collapses onto the end of the fold before it.
    var last = null;
    for (var i = 0; i < 16; i++) {
      if (points[i % 8]) last = points[i % 8];
      else if (last) points[i % 8] = last;
    }
    return points.map(function (q) { return q || at; });
  }

  function polygon(points) {
    return 'polygon(' + points.map(function (q) {
      return q[0].toFixed(2) + 'px ' + q[1].toFixed(2) + 'px';
    }).join(',') + ')';
  }

  /**
   * Keyframes of one page being turned. The bottom corner is carried across to
   * the far side of the spine; the paper folds halfway between where the
   * corner was and where it is now.
   */
  function foldFrames(w, h) {
    var frames = { page: [], flap: [], crease: [], shadow: [] };
    for (var k = 0; k <= STEPS; k++) {
      var angle = Math.max(0.02, Math.PI * k / STEPS);
      var rise = Math.sin(angle) * Math.sin(angle);
      var corner = [w * Math.cos(angle), h - LIFT * w * rise];
      var at = [(w + corner[0]) / 2, (h + corner[1]) / 2];
      var length = Math.sqrt(Math.pow(w - corner[0], 2) + Math.pow(h - corner[1], 2));
      var out = [(w - corner[0]) / length, (h - corner[1]) / length];
      var flap = cutPage(w, h, at, out, true).map(function (q) {
        var d = 2 * ((q[0] - at[0]) * out[0] + (q[1] - at[1]) * out[1]);
        return [q[0] - d * out[0], q[1] - d * out[1]];
      });
      var turn = 'translate(' + at[0].toFixed(2) + 'px,' + at[1].toFixed(2) + 'px) rotate(' +
        Math.atan2(out[1], out[0]).toFixed(4) + 'rad)';
      frames.page.push({ clipPath: polygon(cutPage(w, h, at, out, false)) });
      frames.flap.push({ clipPath: polygon(flap) });
      frames.crease.push({ transform: turn });
      frames.shadow.push({ transform: turn, opacity: Math.min(1, 2.5 * Math.sin(Math.PI * k / STEPS)) });
    }
    return frames;
  }

  // Past this a second copy of the section costs more than it is worth.
  var MAX_COPY = 900000;

  /**
   * Turns the pages of an epub.js rendition. The moving sheet shows the real
   * page: a still copy of the section is kept behind the scenes and slid to
   * the page being turned. Until that copy is ready the sheet is plain paper.
   */
  function createTurner(options) {
    var rendition = options.rendition;
    var host = options.host;
    var copy = null; // { frame, key, ready }
    var current = null; // the turn under way: { hurry }
    var queued = null;
    var timer = null;
    var dead = false;

    function box(css) {
      var el = document.createElement('div');
      el.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;' + css;
      return el;
    }
    var stage = box('overflow:hidden;pointer-events:none;visibility:hidden;z-index:' + options.zIndex);
    stage.className = 'pageTurn';
    stage.setAttribute('aria-hidden', 'true');
    // Dark paper: a softer shine, and a lighter back so that its edges show.
    var dark = /^#[0-7]/.test(options.paper);
    var sheet = box('overflow:hidden;background:' + options.paper);
    var marks = box('mix-blend-mode:multiply');
    // Lies on the page underneath, along the fold.
    var shadow = document.createElement('div');
    // The turned-over part: the back of the paper, rounded where it bends.
    var lifted = box('filter:drop-shadow(-3px 3px 9px rgba(' + (dark ? '0,0,0,0.8' : '20,12,4,0.38') + '))');
    var flap = box('overflow:visible;background:' + options.paper);
    var crease = document.createElement('div');
    sheet.appendChild(marks);
    flap.appendChild(crease);
    lifted.appendChild(flap);
    stage.appendChild(shadow);
    stage.appendChild(sheet);
    stage.appendChild(lifted);

    /** Sizes the shading to the page, and returns the moves of one turn. */
    function fold(w, h) {
      var tall = 2 * (w + h);
      var bend = Math.min(150, w * 0.24);
      var strip = 'position:absolute;left:0;top:' + -tall / 2 + 'px;height:' + tall + 'px;transform-origin:0 50%;';
      shadow.style.cssText = strip + 'width:' + bend * 1.1 + 'px;' +
        'background:linear-gradient(90deg,rgba(20,12,4,0.5),rgba(20,12,4,0.2) 30%,rgba(20,12,4,0))';
      // The back of the paper lies on the near side of the fold, right to left.
      crease.style.cssText = strip + 'margin-left:' + -tall + 'px;width:' + tall + 'px;transform-origin:100% 50%;' +
        'background:' + (dark ? 'linear-gradient(rgba(255,240,215,0.07),rgba(255,240,215,0.07)),' : '') +
        'linear-gradient(270deg,rgba(30,18,6,0.34),rgba(30,18,6,0.12) ' + bend * 0.14 + 'px,' +
        'rgba(255,255,255,' + (dark ? 0.09 : 0.3) + ') ' + bend * 0.4 + 'px,rgba(255,255,255,' + (dark ? 0.03 : 0.06) + ') ' + bend * 0.7 + 'px,' +
        'rgba(30,18,6,0.1) ' + bend * 1.3 + 'px,rgba(30,18,6,0.05))';
      return foldFrames(w, h);
    }
    options.parent.appendChild(stage);

    function calm() {
      return !sheet.animate ||
        Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }

    /** The page on screen: its frame, and where that sits in the window. */
    function live() {
      try {
        var doc = rendition.getContents()[0].document;
        var frame = doc.defaultView.frameElement;
        var area = rendition.manager.container.getBoundingClientRect();
        var rect = frame.getBoundingClientRect();
        return {
          doc: doc,
          frame: frame,
          left: rect.left - area.left,
          top: rect.top - area.top,
          width: rect.width,
          height: rect.height,
          page: rendition.manager.layout.delta,
          area: area,
          key: [rect.width, rect.height, doc.body.getAttribute('style'), doc.documentElement.getAttribute('style')].join('|')
        };
      } catch (e) {
        return null;
      }
    }

    function dropCopy() {
      if (copy) copy.frame.remove();
      copy = null;
    }

    function isCurrent(now) {
      return Boolean(copy && now && copy.doc === now.doc && copy.key === now.key);
    }

    function makeCopy() {
      if (dead) return;
      if (current) { refresh(); return; }
      var now = live();
      if (!now || calm() || isCurrent(now)) return;
      dropCopy();
      var root = now.doc.documentElement.cloneNode(true);
      // epub.js writes its rules straight into the sheets, not into the markup.
      var from = now.doc.querySelectorAll('style');
      var to = root.querySelectorAll('style');
      for (var i = 0; i < from.length && i < to.length; i++) {
        try {
          to[i].textContent = Array.prototype.map.call(from[i].sheet.cssRules, function (rule) {
            return rule.cssText;
          }).join('\n');
        } catch (e) {}
      }
      Array.prototype.forEach.call(root.querySelectorAll('script'), function (el) { el.remove(); });
      var html = root.outerHTML;
      if (html.length > MAX_COPY) return;
      var frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-same-origin');
      frame.setAttribute('scrolling', 'no');
      frame.setAttribute('tabindex', '-1');
      frame.style.cssText = 'position:absolute;border:0;width:' + now.width + 'px;height:' + now.height + 'px';
      var made = { frame: frame, doc: now.doc, key: now.key, ready: false };
      frame.onload = function () { made.ready = true; };
      frame.srcdoc = (now.doc.compatMode === 'BackCompat' ? '' : '<!DOCTYPE html>') + html;
      sheet.insertBefore(frame, marks);
      copy = made;
    }

    /** Call when the page may have changed; the copy is remade when idle. */
    function refresh() {
      clearTimeout(timer);
      if (!dead) timer = setTimeout(makeCopy, 180);
    }

    /** Dresses the sheet as the page `shift` pixels from the one on screen. */
    function dress(now, shift) {
      marks.textContent = '';
      var usable = shift !== null && isCurrent(now) && copy.ready;
      if (copy) copy.frame.style.visibility = usable ? '' : 'hidden';
      if (!usable) return false;
      copy.frame.style.left = now.left + shift + 'px';
      copy.frame.style.top = now.top + 'px';
      // Highlights are drawn over the page, outside its document.
      Array.prototype.forEach.call(now.frame.parentNode.querySelectorAll('svg'), function (svg) {
        var rect = svg.getBoundingClientRect();
        var still = svg.cloneNode(true);
        still.style.position = 'absolute';
        still.style.left = rect.left - now.area.left + shift + 'px';
        still.style.top = rect.top - now.area.top + 'px';
        marks.appendChild(still);
      });
      return true;
    }

    function animate(el, frames, ms, order, easing) {
      return el.animate(frames, { duration: ms, direction: order, easing: easing || EASE, fill: 'both' });
    }

    function move(direction) {
      return Promise.resolve()
        .then(function () { return direction === 'next' ? rendition.next() : rendition.prev(); })
        .catch(function () {});
    }

    function painted() {
      return new Promise(function (resolve) {
        var done = setTimeout(resolve, 120); // frames stop while hidden
        requestAnimationFrame(function () {
          requestAnimationFrame(function () { clearTimeout(done); resolve(); });
        });
      });
    }

    function turn(direction) {
      if (dead) return;
      if (current) {
        // Tapping ahead: finish this page at once, then take the next one.
        queued = direction;
        current.hurry();
        return;
      }
      var place = rendition.location || {};
      if (direction === 'next' ? place.atEnd : place.atStart) return;

      var state = { hurried: false, hurry: function () { state.hurried = true; if (state.stop) state.stop(); } };
      current = state;
      var running = [];

      function play(frames) {
        return new Promise(function (resolve) {
          running = frames();
          var fallback = setTimeout(resolve, TURN_MS * 2);
          state.stop = function () { clearTimeout(fallback); resolve(); };
          running[0].onfinish = state.stop;
          if (state.hurried) state.stop();
        });
      }
      function end() {
        running.forEach(function (animation) { animation.cancel(); });
        stage.style.visibility = 'hidden';
        current = null;
        if (dead) return;
        refresh();
        var again = queued;
        queued = null;
        if (again) turn(again);
      }

      var now = live();
      if (!now || calm()) { move(direction).then(end); return; }

      var around = options.parent.getBoundingClientRect();
      stage.style.left = now.area.left - around.left + 'px';
      stage.style.top = now.area.top - around.top + 'px';
      stage.style.width = now.area.width + 'px';
      stage.style.height = now.area.height + 'px';
      stage.style.colorScheme = getComputedStyle(host).colorScheme || '';
      var frames = fold(now.area.width, now.area.height);
      function turning(back) {
        var order = back ? 'reverse' : 'normal';
        return [
          animate(sheet, frames.page, TURN_MS, order),
          animate(flap, frames.flap, TURN_MS, order),
          animate(crease, frames.crease, TURN_MS, order),
          animate(shadow, frames.shadow, TURN_MS, order)
        ];
      }

      if (direction === 'next') {
        // The page being read folds away from the one after it.
        dress(now, 0);
        stage.style.visibility = 'visible';
        move('next').then(painted).then(function () {
          if (dead) return;
          return play(function () { return turning(false); });
        }).then(end, end);
        return;
      }

      // Back: the page before this one unfolds over it, then takes its place.
      var rtl = rendition.manager.settings.direction === 'rtl';
      var real = dress(now, !rtl && now.left <= 1 - now.page ? now.page : null);
      play(function () {
        var all = turning(true);
        stage.style.visibility = 'visible';
        return all;
      }).then(function () {
        if (dead) return;
        running.forEach(function (animation) { try { animation.finish(); } catch (e) {} });
        return move('prev').then(painted).then(function () {
          if (real || dead || state.hurried) return;
          // Plain paper: let the words come up through it.
          return play(function () {
            return running.concat(animate(sheet, [{ opacity: 1 }, { opacity: 0 }], 160, 'normal', 'linear')).reverse();
          });
        });
      }).then(end, end);
    }

    /**
     * How far across the visible page a click in the book was, 0 to 1. The
     * book's frame is as wide as the whole section, so clientX alone is not it.
     */
    function across(event) {
      var now = live();
      return now ? (now.left + event.clientX) / now.area.width : 0.5;
    }

    function destroy() {
      dead = true;
      clearTimeout(timer);
      stage.remove();
    }

    rendition.on('relocated', refresh);
    return { turn: turn, refresh: refresh, across: across, destroy: destroy };
  }

  return {
    chapterHrefs: chapterHrefs,
    markChapters: markChapters,
    startChaptersOnNewPage: startChaptersOnNewPage,
    createTurner: createTurner
  };
})();
