/**
 * Dresses an open EPUB in the reader's own type, margins and paper, and
 * changes them without losing the place. Shared: the mobile app injects this
 * file into its reader page (npm run sync:narration).
 *
 * A look comes from readingLook() in src/lib/shelfCore.ts.
 */
var ShelfReading = (function () {
  'use strict';

  /** Margins: never thinner than a share of the page, never lines too long to follow. */
  function gapFor(width, look) {
    var room = Math.max(width * look.share, width - (look.measure * look.size) / 100);
    return 2 * Math.round(room / 2);
  }

  function fontCss(fonts) {
    return (fonts || []).map(function (font) {
      return '@font-face{font-family:"' + font.family + '";font-weight:' + font.weight +
        ';font-style:' + (font.style || 'normal') + ';src:url("' + font.url + '")}';
    }).join('');
  }

  /** options: { rendition, host, look, fonts: [{family, weight, style, url}] } */
  function attach(options) {
    var rendition = options.rendition;
    var look = options.look;
    var faces = fontCss(options.fonts);
    var settling = false; // the next place is the same page, laid out anew
    var opening = false; // placing the book, which takes two tries
    // Where the reader really turned to. Laying out from here every time keeps
    // the page from creeping back with each change.
    var anchor = null;

    function paint(doc) {
      var style = doc.getElementById('shelf-reading');
      if (!style) {
        style = doc.createElement('style');
        style.id = 'shelf-reading';
        (doc.head || doc.documentElement).appendChild(style);
      }
      style.textContent = faces + look.css;
    }

    // Pages are measured with the real letters, so wait for them - briefly.
    function lettersReady(doc) {
      if (!look.family || !doc.fonts) return Promise.resolve();
      var name = '"' + look.family + '"';
      return Promise.race([
        Promise.all(['16px ', 'italic 16px ', 'bold 16px '].map(function (font) {
          return doc.fonts.load(font + name);
        })).catch(function () {}),
        new Promise(function (resolve) { setTimeout(resolve, 1500); })
      ]);
    }

    rendition.hooks.content.register(function (contents) {
      paint(contents.document);
      return lettersReady(contents.document);
    });
    rendition.themes.fontSize(look.size + '%');
    rendition.on('resized', function () { settling = true; });
    rendition.on('relocated', function (location) {
      if (!settling || !anchor) anchor = location.start.cfi;
    });

    /**
     * The same place, moved off a space. When a page starts with one, epub.js
     * takes the place for the end of the line before: the previous page.
     */
    function steady(place) {
      try {
        var contents = rendition.getContents()[0];
        var range = contents.range(place);
        var node = range.startContainer;
        if (node.nodeType !== 3) return place;
        var skip = node.nodeValue.slice(range.startOffset).search(/\S/);
        if (skip <= 0) return place;
        range.setStart(node, range.startOffset + skip);
        range.collapse(true);
        return contents.cfiFromRange(range);
      } catch (e) {
        return place;
      }
    }

    function fit() {
      var manager = rendition.manager;
      if (!manager || manager.shelfFit) return;
      var update = manager.updateLayout;
      manager.shelfFit = true;
      manager.updateLayout = function () {
        this.settings.gap = gapFor(options.host.clientWidth, look);
        return update.apply(this, arguments);
      };
    }
    rendition.started.then(fit);

    return {
      /**
       * Opens the book at a place. epub.js looks the place up before the letters
       * have loaded; they then move the text, often by a page. So look again.
       */
      open: function (place) {
        opening = true;
        // Places are reported a moment after the page shows.
        var opened = function () { setTimeout(function () { opening = false; }, 250); };
        var placed = rendition.display(place).then(function () {
          var contents = rendition.getContents()[0];
          return contents && lettersReady(contents.document);
        }).then(function () {
          if (!rendition.manager) return;
          anchor = place;
          settling = true;
          return rendition.display(steady(place));
        });
        placed.then(opened, opened);
        return placed;
      },
      /** Shows the book in another look, on the same page. */
      apply: function (next) {
        look = next;
        rendition.themes.fontSize(look.size + '%');
        if (!anchor || !rendition.manager) return Promise.resolve();
        var place = steady(anchor);
        fit();
        settling = true;
        rendition.manager.clear();
        rendition.manager.updateLayout();
        return rendition.display(place);
      },
      /** True once after the page was laid out anew: nobody turned it. */
      settled: function () {
        var was = settling || opening;
        settling = false;
        return was;
      }
    };
  }

  return { attach: attach, gapFor: gapFor, fontCss: fontCss };
})();
if (typeof module === 'object' && module.exports) module.exports = ShelfReading;
