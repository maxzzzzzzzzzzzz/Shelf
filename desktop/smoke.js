/**
 * Test automation for the desktop app. These runs are only attached when one
 * of the --smoke flags is passed on the command line; keeping them out of
 * main.js means the shipped main process stays readable.
 */
const fs = require('fs');
const path = require('path');
const { exec, spawn } = require('child_process');

function writeResult(app, result) {
  fs.writeFileSync(
    path.join(app.getPath('userData'), 'smoke-result.json'),
    JSON.stringify(result, null, 2)
  );
}

function attachSmokeRuns(context) {
  const {
    app,
    mainWindow,
    dataPath,
    writeJson,
    getBook,
    runningProcesses,
    startSession,
    stopSession,
    getSession,
  } = context;

  if (process.argv.includes('--smoke-docs')) {
    mainWindow.webContents.on('did-finish-load', async () => {
      const result = {};
      try {
        const booksDir = dataPath('books');
        fs.mkdirSync(booksDir, { recursive: true });
        fs.writeFileSync(
          path.join(booksDir, 'test-txt.txt'),
          'Hello from a text document.\nSecond line.'
        );
        fs.copyFileSync(
          path.join(__dirname, 'test-fixtures', 'dummy.pdf'),
          path.join(booksDir, 'test-pdf.pdf')
        );
        writeJson('imported.json', [
          { id: 'test-txt', title: 'Test Note', author: 'Imported', format: 'txt' },
          { id: 'test-pdf', title: 'Test PDF', author: 'Imported', format: 'pdf' },
        ]);

        const txt = await getBook('test-txt');
        result.txtFormat = txt.format;
        result.txtText = Buffer.from(txt.base64, 'base64').toString('utf8').slice(0, 40);
        const pdf = await getBook('test-pdf');
        result.pdfFormat = pdf.format;

        result.txtUi = await mainWindow.webContents.executeJavaScript(
          `(async () => {
            catalog = await window.shelf.catalog();
            await window.openBook('test-txt', 0);
            await new Promise((resolve) => setTimeout(resolve, 1200));
            const el = document.querySelector('.textDoc');
            return el ? el.textContent.slice(0, 40) : 'NO TEXT DOC';
          })()`
        );
        result.pdfUi = await mainWindow.webContents.executeJavaScript(
          `(async () => {
            window.closeBook();
            await window.openBook('test-pdf', 0);
            await new Promise((resolve) => setTimeout(resolve, 2500));
            const frame = document.querySelector('.pdfFrame');
            if (!frame) return 'NO PDF FRAME';
            try {
              const doc = frame.contentDocument;
              return {
                pages: doc ? doc.querySelectorAll('.page').length : 0,
                status: doc ? doc.getElementById('status').textContent : '',
              };
            } catch (e) { return 'ERR ' + e; }
          })()`
        );
      } catch (error) {
        result.error = String(error);
      }
      writeResult(app, result);
      app.exit(0);
    });
  }

  if (process.argv.includes('--smoke-block')) {
    mainWindow.webContents.on('did-finish-load', async () => {
      const result = {};
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const mark = (label) => {
        try {
          fs.appendFileSync(path.join(__dirname, 'dist', 'block-debug.log'), label + '\n');
        } catch {}
      };
      mark('handler started');
      try {
        spawn('notepad.exe', [], { detached: false });
        await wait(3000);
        result.notepadRunningBefore = (await runningProcesses()).has('notepad.exe');
        mark('before-check done: ' + result.notepadRunningBefore);
        startSession({ minutes: 1, blockedApps: ['notepad.exe'], strictMode: false });
        mark('session started');
        await wait(4500);
        result.notepadRunningAfter = (await runningProcesses()).has('notepad.exe');
        mark('after-check done: ' + result.notepadRunningAfter);
        result.killCount = getSession() ? getSession().killCount : 'session ended';
        stopSession(false);

        spawn('notepad.exe', [], { detached: false });
        await wait(3000);
        startSession({ minutes: 1, blockedApps: [], strictMode: true, dryRun: true });
        await wait(6000);
        result.strictWouldKill = getSession()
          ? [...new Set(getSession().wouldKill)]
          : 'session ended';
        stopSession(false);
        exec('taskkill /F /IM notepad.exe', { windowsHide: true }, () => {});
        mark('strict check done');
      } catch (error) {
        result.error = String(error);
        mark('error: ' + result.error);
      }
      writeResult(app, result);
      mark('result written');
      app.exit(0);
    });
  }

  if (process.argv.includes('--smoke-reader')) {
    mainWindow.webContents.on('did-finish-load', async () => {
      const result = {};
      try {
        result.cards = await mainWindow.webContents.executeJavaScript(
          `new Promise((resolve) => setTimeout(() => resolve(document.querySelectorAll('.book').length), 1500))`
        );
        await mainWindow.webContents.executeJavaScript(
          `window.__errors = [];
           window.__msgs = [];
           window.addEventListener('message', (e) => window.__msgs.push(String(e.data)));
           window.addEventListener('error', (e) => window.__errors.push(String(e.message || e)));
           window.addEventListener('unhandledrejection', (e) => window.__errors.push(String(e.reason)));
           window.__debug = (async () => {
             try {
               const b64 = await window.shelf.getBook('yellow-wallpaper');
               const bin = atob(b64);
               const bytes = new Uint8Array(bin.length);
               for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
               const b = ePub(bytes.buffer);
               await b.ready;
               const items = b.spine.spineItems.map((s) => s.href);
               let firstText = null;
               let loadError = null;
               if (b.spine.spineItems.length) {
                 try {
                   const doc = await b.spine.spineItems[0].load(b.load.bind(b));
                   firstText = (doc.body ? doc.body.textContent : '').trim().length;
                   b.spine.spineItems[0].unload();
                 } catch (e) { loadError = String(e); }
               }
               return { items, firstText, loadError };
             } catch (e) { return 'ERR ' + e; }
           })();
           document.querySelector('.shelfCover:not(.remote)').click(); true;`
        );
        result.inspect = await mainWindow.webContents.executeJavaScript(
          `new Promise((resolve) => setTimeout(async () => {
            const iframe = document.querySelector('#readerHost iframe');
            let text = '';
            let color = null;
            let bg = null;
            try {
              const doc = iframe && iframe.contentDocument;
              if (doc && doc.body) {
                text = (doc.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 160);
                const style = getComputedStyle(doc.body);
                color = style.color;
                bg = style.backgroundColor;
              }
            } catch (e) { text = 'ERR ' + e; }
            let debug = null;
            try { debug = await window.__debug; } catch (e) { debug = 'ERR ' + e; }
            let renditionDebug = null;
            try {
              const r = window.__rendition;
              renditionDebug = {
                exists: !!r,
                location: r && r.location && r.location.start ? r.location.start.href : null,
              };
              if (r) {
                try {
                  await r.display('8878401390937179042_1952-h-0.htm.html');
                  renditionDebug.displayResolved = true;
                } catch (e) {
                  renditionDebug.displayError = String(e);
                }
                await new Promise((res) => setTimeout(res, 2000));
                const contents = r.getContents();
                renditionDebug.contentsCount = contents.length;
                const doc = contents[0] && contents[0].document;
                renditionDebug.docHtmlLength = doc && doc.body ? doc.body.innerHTML.length : null;
                renditionDebug.docText =
                  doc && doc.body ? (doc.body.textContent || '').slice(0, 80) : null;
                renditionDebug.docColor = doc && doc.body ? getComputedStyle(doc.body).color : null;
                renditionDebug.locationAfter =
                  r.location && r.location.start ? r.location.start.href : null;
                const before = r.location && r.location.start ? r.location.start.cfi : null;
                document.getElementById('nextPage').click();
                await new Promise((res) => setTimeout(res, 1500));
                const after = r.location && r.location.start ? r.location.start.cfi : null;
                renditionDebug.pageTurned = Boolean(before && after && before !== after);
                renditionDebug.cfiAfter = after;
              }
            } catch (e) {
              renditionDebug = { error: String(e) };
            }
            resolve({
              hasIframe: !!iframe,
              htmlLength: iframe && iframe.contentDocument ? iframe.contentDocument.body.innerHTML.length : 0,
              text,
              color,
              bg,
              viewerChildren: document.getElementById('readerHost').children.length,
              readerHidden: document.getElementById('readerView').classList.contains('hidden'),
              errors: window.__errors || [],
              msgs: (window.__msgs || []).slice(0, 6),
              debug,
              scan: window.__scan,
              renditionDebug,
              ePubGlobal: typeof window.ePub,
            });
          }, 10000))`
        );
      } catch (error) {
        result.error = String(error);
      }
      writeResult(app, result);
      app.exit(0);
    });
  }

  // The home screen, side views and book-opening animation, with screenshots.
  if (process.argv.includes('--smoke-shelf')) {
    mainWindow.webContents.on('did-finish-load', async () => {
      const result = {};
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const run = (code) => mainWindow.webContents.executeJavaScript(`(async () => { ${code} })()`);
      const shot = async (name) =>
        fs.writeFileSync(
          path.join(app.getPath('userData'), `shelf-${name}.png`),
          (await mainWindow.webContents.capturePage()).toPNG()
        );
      try {
        await run(`
          window.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          window.settled = async () => {
            const end = Date.now() + 9000;
            await sleep(60);
            while (flight.active && Date.now() < end) await sleep(30);
          };
          window.shown = () => ['shelfView', 'readerView', 'notesView', 'statsView'].filter((id) => !$(id).classList.contains('hidden')).join();
          await sleep(1200);
          finishTour();
          for (const key of Object.keys(localStorage)) if (key.startsWith('progress:')) localStorage.removeItem(key);
          applyTheme('light');
          renderShelf();`);
        await wait(700);
        result.fresh = await run("return $('currentBook').innerText.replace(/\\s+/g, ' ')");
        await shot('fresh');

        // Open from the shelf, freezing the animation to look at it.
        await run(`
          window.target = [...document.querySelectorAll('.shelfCover')].find((el) => el.dataset.bookId === 'yellow-wallpaper');
          target.click();`);
        await wait(300);
        await shot('flight-1');
        await wait(170);
        await shot('flight-2');
        result.opened = await run(`
          const began = Date.now();
          await settled();
          // A resize empties the page for a moment while epub.js lays it out again.
          const words = () => rendition.getContents()[0]?.document.body.innerText.trim().length;
          for (let i = 0; i < 30 && !words(); i++) await sleep(100);
          return { view: shown(), overlayGone: !document.querySelector('.flight'), text: words() > 0, extraMs: Date.now() - began };`);
        await shot('reader');
        result.sideViews = await run(`
          showStats();
          const stats = shown();
          showNotes();
          const notes = shown();
          leaveSideView();
          return { stats, notes, back: shown() };`);
        result.place = await run(`
          for (let i = 0; i < 6; i++) { await rendition.next(); await sleep(120); }
          await sleep(300);
          return JSON.parse(localStorage.getItem('progress:yellow-wallpaper'));`);
        await run("$('backBtn').click()");
        await wait(300);
        await shot('flight-back');
        result.closed = await run(`
          await settled();
          return {
            view: shown(),
            overlayGone: !document.querySelector('.flight'),
            allVisible: [...document.querySelectorAll('.cover')].every((el) => !el.style.visibility),
            current: $('currentBook').innerText.replace(/\\s+/g, ' '),
          };`);
        await shot('light');
        // A book that cannot be read must hand the shelf back.
        result.failedOpen = await run(`
          catalog.push({ id: 'missing-book', title: 'Missing', author: 'Nobody', downloaded: true });
          renderShelf();
          [...document.querySelectorAll('.shelfCover')].at(-1).click();
          await settled();
          const out = { view: shown(), overlayGone: !document.querySelector('.flight'), toast: $('toast').textContent };
          catalog.pop();
          renderShelf();
          return out;`);
        const cdp = mainWindow.webContents.debugger;
        cdp.attach();
        await cdp.sendCommand('Emulation.setEmulatedMedia', {
          features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
        });
        result.reducedMotion = await run(`
          document.querySelector('.continueBtn').click();
          const flew = Boolean(document.querySelector('.flight'));
          await sleep(1500);
          const view = shown();
          $('backBtn').click();
          return { flew, view, back: shown() };`);
        cdp.detach();
        await run("applyTheme('dark')");
        await wait(400);
        await shot('dark');
        result.search = await run(`
          shelfQuery = 'the';
          renderShelf();
          const out = { found: document.querySelectorAll('.book').length, currentHidden: $('currentBook').classList.contains('hidden') };
          shelfQuery = '';
          renderShelf();
          return out;`);
        await run('showStats()');
        await wait(300);
        await shot('stats');
        await run('showNotes()');
        await wait(300);
        await shot('notes');
        await run('leaveSideView()');
        mainWindow.setSize(760, 700);
        await wait(500);
        await shot('narrow');
        await run("$('shelfView').scrollTop = 9999");
        await wait(200);
        await shot('end');
        result.overflow = await run("return $('shelfView').scrollWidth - $('shelfView').clientWidth");
      } catch (error) {
        result.error = String(error.stack ?? error);
      }
      const ok =
        !result.error &&
        result.opened.view === 'readerView' &&
        result.opened.text &&
        result.opened.overlayGone &&
        result.sideViews.stats === 'statsView' &&
        result.sideViews.notes === 'notesView' &&
        result.sideViews.back === 'readerView' &&
        result.closed.view === 'shelfView' &&
        result.closed.overlayGone &&
        result.closed.allVisible &&
        result.closed.current.startsWith('Continue reading') &&
        result.failedOpen.view === 'shelfView' &&
        result.failedOpen.overlayGone &&
        !result.reducedMotion.flew &&
        result.reducedMotion.back === 'shelfView' &&
        result.overflow === 0;
      writeResult(app, result);
      app.exit(ok ? 0 : 1);
    });
  }

  // Needs the voice pack in the test profile (dist/test-profile/voice), so it
  // is run by hand rather than in CI.
  if (process.argv.includes('--smoke-narration')) {
    mainWindow.webContents.setAudioMuted(true);
    mainWindow.webContents.on('did-finish-load', async () => {
      const result = {};
      const run = (code) => mainWindow.webContents.executeJavaScript(`(async () => { ${code} })()`);
      const shot = async (name) =>
        fs.writeFileSync(
          path.join(app.getPath('userData'), `narration-${name}.png`),
          (await mainWindow.webContents.capturePage()).toPNG()
        );
      try {
        const booksDir = dataPath('books');
        fs.mkdirSync(booksDir, { recursive: true });
        const paragraph = 'The rain had stopped before dawn. "Are you awake?" she asked, and he nodded. ';
        fs.writeFileSync(
          path.join(booksDir, 'test-txt.txt'),
          `CHAPTER ONE\n\n${Array.from({ length: 40 }, () => paragraph.repeat(3)).join('\n\n')}`
        );
        fs.copyFileSync(
          path.join(__dirname, 'test-fixtures', 'dummy.pdf'),
          path.join(booksDir, 'test-pdf.pdf')
        );
        writeJson('imported.json', [
          { id: 'test-txt', title: 'Test Note', author: 'Imported', format: 'txt' },
          { id: 'test-pdf', title: 'Test PDF', author: 'Imported', format: 'pdf' },
        ]);
        await run(`
          await new Promise((r) => setTimeout(r, 1200));
          finishTour();
          catalog = await api.catalog();
          window.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          window.until = async (test, ms) => {
            const end = Date.now() + ms;
            while (Date.now() < end) { if (test()) return true; await sleep(50); }
            return false;
          };
          // Records every spoken word next to the word actually painted.
          window.spy = (paintedWord) => {
            window.marks = [];
            const original = narration.source.mark;
            narration.source.mark = (mark) => {
              original(mark);
              if (mark) marks.push({ ...mark, t: Date.now(), painted: paintedWord ? paintedWord() : null });
            };
          };
          window.playing = () => narration.narrator.state.status;
          saveNarrationSettings({ page: true });`);

        result.epub = await run(`
          await openBook('yellow-wallpaper', 0);
          await until(() => narration.narrator, 8000);
          await sleep(800);
          const painted = () => {
            for (const c of rendition.getContents()) {
              const h = c.window.CSS.highlights.get('shelf-word');
              if (h) return [...h][0].toString();
            }
            return null;
          };
          spy(painted);
          const began = Date.now();
          $('listenBtn').click();
          const out = { started: await until(() => marks.length > 0, 20000), firstWordMs: Date.now() - began };
          await sleep(6000);
          out.words = marks.map((m) => m.painted).join(' ');
          return out;`);
        await shot('epub');
        result.controls = await run(`
          const out = {};
          $('narrationPlay').click();
          await sleep(300);
          const frozen = marks.length;
          await sleep(1200);
          out.pauseHolds = playing() === 'paused' && marks.length === frozen;
          $('narrationPlay').click();
          out.resumes = await until(() => marks.length > frozen, 3000);
          const sentence = marks.at(-1).start;
          $('narrationForward').click();
          out.skips = await until(() => marks.at(-1).start > sentence, 8000);
          const cfi = rendition.location.start.cfi;
          out.pageBefore = cfi;
          const at = marks.length;
          turnPage('next');
          await sleep(900);
          out.turnedTo = rendition.location.start.cfi;
          await until(() => marks.length > at && marks.at(-1).start !== marks[at - 1].start, 8000);
          await sleep(1500);
          out.staysOnNewPage = rendition.location.start.cfi === out.turnedTo;
          out.readsNewPage = marks.at(-1).painted;
          // Skip well past this page: the book has to follow the voice.
          const page = rendition.location.start.cfi;
          const spoken = marks.length;
          narration.narrator.skip(30);
          await until(() => marks.length > spoken + 2, 12000);
          await sleep(1000);
          out.followsPage = rendition.location.start.cfi !== page && playing() !== 'idle';
          $('narrationClose').click();
          await sleep(200);
          out.clears = painted === undefined || !rendition.getContents().some((c) => c.window.CSS.highlights.has('shelf-word'));
          return out;`.replace('painted === undefined || ', ''));
        result.txt = await run(`
          closeBook();
          await openBook('test-txt', 0);
          const root = document.querySelector('.textDoc');
          root.scrollTop = root.scrollHeight / 2;
          await sleep(200);
          spy(() => [...CSS.highlights.get('shelf-word')][0].toString());
          $('listenBtn').click();
          await until(() => marks.length > 9, 15000);
          return { offset: marks[0].start, words: marks.map((m) => m.painted).join(' ') };`);
        await shot('txt');
        result.pdf = await run(`
          closeBook();
          await openBook('test-pdf', 0);
          await sleep(1800);
          spy();
          $('listenBtn').click();
          await until(() => marks.length > 1, 12000);
          return { marks: marks.length, status: playing(), error: narration.narrator.state.error };`);
        await shot('pdf');
      } catch (error) {
        result.error = String(error.stack ?? error);
      }
      writeResult(app, result);
      app.exit(0);
    });
  }

  // The listening screen. Needs the voice pack too.
  if (process.argv.includes('--smoke-listen')) {
    mainWindow.webContents.setAudioMuted(true);
    mainWindow.webContents.on('did-finish-load', async () => {
      let result = {};
      const run = (code) => mainWindow.webContents.executeJavaScript(`(async () => { ${code} })()`);
      const shot = async (name) =>
        fs.writeFileSync(
          path.join(app.getPath('userData'), `listen-${name}.png`),
          (await mainWindow.webContents.capturePage()).toPNG()
        );
      const check = async (code) => Object.assign(result, await run(code));
      try {
        await run(`
          await new Promise((r) => setTimeout(r, 1200));
          finishTour();
          saveNarrationSettings({ page: false, rate: 1, voice: 'F5' });
          window.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          window.until = async (test, ms) => {
            const end = Date.now() + ms;
            while (Date.now() < end) { if (test()) return true; await sleep(40); }
            return false;
          };
          window.playing = () => narration.narrator.state.status;
          window.lineTop = () => listenScreen.lines.get(listenScreen.lineId).getBoundingClientRect().top;
          window.press = (key) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
          await openBook('yellow-wallpaper', 0);
          await until(() => narration.narrator, 8000);
          await sleep(1500);
          $('listenBtn').click();`);
        await check(`
          const out = { opens: await until(listenOpen, 4000) };
          out.speaks = await until(() => playing() === 'playing', 20000);
          await sleep(2500);
          out.wordShown = Boolean(document.querySelector('.listenLine.now .word').textContent.trim());
          out.pageHighlighted = rendition.getContents().some((c) => c.window.CSS.highlights.has('shelf-word'));
          out.mediaTitle = Boolean(navigator.mediaSession.metadata?.title);
          return out;`);
        await shot('wide');
        await check(`
          const out = {};
          const first = listenScreen.lineId;
          $('listenForward').click();
          out.skipMovesText = await until(() => listenScreen.lineId !== first, 1000);
          await sleep(200);
          await until(() => playing() === 'playing', 9000);
          const second = listenScreen.lineId;
          out.movesByItself = await until(() => listenScreen.lineId !== second, 25000);
          await sleep(800);
          out.staysInPlace = lineTop() > 40 && lineTop() < innerHeight * 0.6;
          press(' ');
          out.spacePauses = playing() === 'paused';
          press(' ');
          out.spaceResumes = playing() === 'playing';
          $('listenVoice').click();
          await sleep(200);
          return out;`);
        await shot('voices');
        await check(`
          const out = {};
          document.querySelector('.listenHear[data-voice="M5"]').click();
          out.previewPausesBook = playing() === 'paused' && listenScreen.preview.voice === 'M5';
          out.previewEnds = await until(() => !listenScreen.preview.voice, 25000);
          out.previewError = listenScreen.error ?? null;
          out.bookResumes = await until(() => playing() === 'playing', 9000);
          [...document.querySelectorAll('.listenChoice')][1].click();
          out.voiceChanged = narration.settings.voice === 'M5' && $('listenVoice').textContent.includes('Edmund');
          out.keepsReading = await until(() => playing() === 'playing', 12000);
          $('listenSleep').click();
          await sleep(200);
          return out;`);
        await shot('sleep');
        await check(`
          const out = {};
          [...document.querySelectorAll('.listenChoice')][1].click();
          out.sleepShown = $('listenSleep').textContent.includes('10 min left');
          narration.narrator.sleep.seconds = 2;
          out.sleeps = await until(() => playing() === 'paused', 30000);
          out.timerCleared = narration.sleep === null;
          $('listenPlay').click();
          out.wakes = await until(() => playing() === 'playing', 12000);
          press('Escape');
          out.escapeShowsPage = !listenOpen() && playing() === 'playing' && !$('readerView').inert;
          out.remembersPage = narration.settings.page === true;
          $('narrationExpand').click();
          out.reopens = listenOpen() && listenScreen.lines.size > 0;
          document.body.dataset.theme = 'dark';
          await sleep(700);
          return out;`);
        const [width, height] = mainWindow.getSize();
        mainWindow.setSize(780, 720);
        await run('await sleep(1200);');
        await shot('narrow');
        await check(`
          const out = { noOverflow: document.documentElement.scrollWidth <= innerWidth };
          const deck = $('listenDeck').getBoundingClientRect();
          out.deckFits = deck.right <= innerWidth + 1 && deck.bottom <= innerHeight + 1;
          closeBook();
          out.closesWithBook = !listenOpen() && navigator.mediaSession.metadata === null;
          return out;`);
        mainWindow.setSize(width, height);
      } catch (error) {
        result.error = String(error.stack ?? error);
      }
      writeResult(app, result);
      const failed = result.error || Object.entries(result).some(([key, value]) => (key === 'previewError' ? value : value !== true));
      app.exit(failed ? 1 : 0);
    });
  }

  // A focus session from its first breath to its summary. Blocks nothing.
  if (process.argv.includes('--smoke-ritual')) {
    mainWindow.webContents.on('did-finish-load', async () => {
      const result = {};
      const run = (code) => mainWindow.webContents.executeJavaScript(`(async () => { ${code} })()`);
      const shot = async (name) =>
        fs.writeFileSync(
          path.join(app.getPath('userData'), `ritual-${name}.png`),
          (await mainWindow.webContents.capturePage()).toPNG()
        );
      const check = async (code) => Object.assign(result, await run(code));
      const hover = (x, y) => mainWindow.webContents.sendInputEvent({ type: 'mouseMove', x, y });
      try {
        await run(`
          await new Promise((r) => setTimeout(r, 1200));
          finishTour();
          settings.blockedApps = [];
          settings.strictMode = false;
          window.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          window.until = async (test, ms) => {
            const end = Date.now() + ms;
            while (Date.now() < end) { if (test()) return true; await sleep(40); }
            return false;
          };
          window.seen = (id) => Number(getComputedStyle($(id)).opacity) > 0.9;
          openBook('yellow-wallpaper', 25);`);
        await check(`
          const out = { breathOpens: await until(ritualOpen, 8000) };
          out.clockRuns = sessionEndsAt > Date.now();
          out.breathesIn = await until(() => document.querySelector('.ritualWord').textContent === 'Breathe in', 3000);
          await sleep(3400);
          return out;`);
        await shot('breath');
        await check(`
          const out = {};
          out.breathesOut = await until(() => document.querySelector('.ritualWord')?.textContent === 'Breathe out', 3000);
          out.breathEnds = await until(() => !document.querySelector('.ritual'), 8000);
          out.controlsShownFirst = seen('sessionBar') && seen('readerTopbar');
          out.topbarGone = getComputedStyle($('topbar')).display === 'none';
          return out;`);
        hover(600, 400);
        await check(`
          out = {};
          out.controlsLeave = await until(() => !seen('sessionBar') && !seen('readerTopbar'), 6000);
          await sleep(700);
          out.pageFillsRoom = $('readerHost').clientHeight >= innerHeight - 2;
          out.bookFits = Math.abs(rendition.manager.container.clientHeight - $('readerHost').clientHeight) < 4;
          return out;`.replace('out = {}', 'const out = {}'));
        await shot('page');
        hover(600, 4);
        await check(`return { edgeReveals: await until(() => seen('sessionBar') && seen('readerTopbar'), 2500) };`);
        await shot('controls');
        hover(600, 400);
        await check(`
          for (let i = 0; i < 3; i++) { turnPage('next'); await sleep(900); }
          turnPage('prev');
          await sleep(900);
          bookState.highlights = bookState.highlights.filter((h) => !h.at);
          bookState.highlights.push({ cfi: 'x', text: 'It is very seldom that mere ordinary people like John and myself secure ancestral halls for the summer.', at: Date.now() });
          return { countsPages: ritual.pages.turned() === 3 };`);
        // Pretend that the 25 minutes have passed.
        getSession().startedAt = Date.now() - 25 * 60000;
        getSession().endsAt = Date.now();
        await check(`
          bookState.highlights.at(-1).at = Date.now();
          const out = { ends: await until(() => document.querySelector('.ritualEnd'), 6000) };
          await sleep(3000);
          out.title = document.querySelector('.ritualTitle').textContent === '25 quiet minutes';
          out.facts = document.querySelector('.ritualFacts').textContent.includes('3 pages turned');
          out.quote = document.querySelector('.ritualQuote').textContent.includes('ancestral halls');
          out.roomRestored = !document.body.classList.contains('focusRoom');
          return out;`);
        await shot('end');
        await check(`
          const out = {};
          const keep = [...document.querySelectorAll('.ritualEnd button')].find((b) => b.textContent === 'Keep reading');
          keep.click();
          out.keepsReading = await until(() => !document.querySelector('.ritual'), 2000) && currentId === 'yellow-wallpaper' && !document.querySelector('main').inert;
          startFocus(10);
          await until(() => ritual.finishBreath, 3000);
          await sleep(300);
          document.querySelector('.ritualSkip').click();
          out.skips = await until(() => !document.querySelector('.ritual'), 1500);
          closeBook();
          out.shelfIsNormal = getComputedStyle($('topbar')).display !== 'none' && seen('sessionBar');
          return out;`);
        getSession().startedAt = Date.now() - 12 * 60000;
        await check(`
          const out = {};
          endModalMode = 'end';
          await confirmEnd();
          out.earlyEnd = document.querySelector('.ritualTitle')?.textContent === '12 quiet minutes';
          document.querySelector('.ritualPrimary').click();
          out.closes = await until(() => !document.querySelector('.ritual'), 2000);
          bookState = loadBookState('yellow-wallpaper');
          return out;`);
      } catch (error) {
        result.error = String(error.stack ?? error);
      }
      stopSession(false, { record: false });
      writeResult(app, result);
      const failed = Object.values(result).some((value) => value !== true);
      app.exit(failed ? 1 : 0);
    });
  }

  // Type, spacing, margins and paper change on an open book, in place.
  if (process.argv.includes('--smoke-reading')) {
    mainWindow.webContents.on('did-finish-load', async () => {
      const result = {};
      const run = (code) => mainWindow.webContents.executeJavaScript(`(async () => { ${code} })()`);
      const shot = async (name) =>
        fs.writeFileSync(
          path.join(app.getPath('userData'), `reading-${name}.png`),
          (await mainWindow.webContents.capturePage()).toPNG()
        );
      const check = async (code) => Object.assign(result, await run(code));
      try {
        await check(`
          window.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          await sleep(1200);
          finishTour();
          applyTheme('light');
          localStorage.removeItem(READING_KEY);
          reading.style = loadReading();
          applyReading();
          localStorage.removeItem('progress:yellow-wallpaper');
          await openBook('yellow-wallpaper', 0);
          await sleep(1500);
          window.doc = () => rendition.getContents()[0].document;
          window.para = () => [...doc().querySelectorAll('p')].find((p) => p.textContent.length > 200);
          window.words = async () => {
            const range = await rendition.getRange(rendition.location.start.cfi);
            return range.startContainer.textContent.slice(range.startOffset, range.startOffset + 60);
          };
          const out = {};
          const style = () => doc().defaultView.getComputedStyle(para());
          out.uiType = document.fonts.check('600 14px Figtree') && getComputedStyle(document.body).fontFamily.startsWith('Figtree');
          out.pageType = style().fontFamily.includes('Literata') && [...doc().fonts].some((f) => f.family.includes('Literata') && f.status === 'loaded');
          out.shortLines = para().getBoundingClientRect().width <= 720;
          out.iconsDrawn = [...document.querySelectorAll('[data-icon]')].every((el) => el.querySelector('.icon'));
          return out;`);
        await shot('paper');
        await check(`
          const out = {};
          for (let i = 0; i < 3; i++) { turnPage('next'); await sleep(900); }
          window.start = rendition.location.start;
          const line = await words();
          $('readingBtn').click();
          const tap = async (key) => { document.querySelector('[data-key="' + key + '"]').click(); await sleep(900); };
          window.tap = tap;
          const spot = new ePub.CFI();
          window.spotIn = (cfi) => spot.compare(rendition.location.start.cfi, cfi) <= 0 && spot.compare(rendition.location.end.cfi, cfi) >= 0;
          const holds = () => spot.compare(rendition.location.start.cfi, start.cfi) <= 0 && spot.compare(rendition.location.end.cfi, start.cfi) >= 0;
          for (const key of ['size:10', 'size:10', 'spacing:airy', 'margins:wide', 'font:figtree', 'paper:sepia']) {
            await tap(key);
            out['holdsPlace ' + key] = holds();
          }
          const style = doc().defaultView.getComputedStyle(para());
          out.typeChanged = style.fontFamily.includes('Figtree');
          out.sepia = doc().defaultView.getComputedStyle(doc().body).backgroundColor === 'rgb(240, 224, 192)';
          out.narrower = para().getBoundingClientRect().width <= 660;
          out.saved = JSON.parse(localStorage.getItem(READING_KEY)).margins === 'wide';
          return out;`);
        await shot('sepia');
        await check(`
          const out = {};
          for (const key of ['font:literata', 'margins:normal', 'spacing:normal', 'size:-10', 'size:-10', 'paper:night']) await tap(key);
          const mark = { cfi: 'x', text: 'x' };
          out.nightInk = doc().defaultView.getComputedStyle(para()).color === 'rgb(228, 218, 198)';
          out.oneTurner = document.querySelectorAll('.pageTurn').length <= 1;
          return out;`);
        await shot('night');
        await check(`
          const out = {};
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          out.escapeCloses = $('readingPanel').classList.contains('hidden');
          changeReading({ paper: 'auto' });
          applyTheme('dark');
          await sleep(900);
          out.followsApp = reading.look.dark && reading.style.paper === 'auto';
          const before = rendition.location.start.cfi;
          turnPage('next');
          await sleep(1000);
          out.stillTurns = rendition.location.start.cfi !== before;
          // Reopening without turning a page must not lose the place.
          const place = rendition.location.start.cfi;
          for (const round of [1, 2]) {
            closeBook();
            await sleep(300);
            await openBook('yellow-wallpaper', 0);
            await sleep(1500);
            out['keepsPlace ' + round] = spotIn(place);
          }
          out.measured = progressFor('yellow-wallpaper').percent > 0;
          closeBook();
          changeReading(ShelfCore.DEFAULT_READING);
          await sleep(500);
          return out;`);
        await shot('shelf-dark');
        await run("applyTheme('light'); await sleep(400);");
        await shot('shelf-light');
      } catch (error) {
        result.error = String(error.stack ?? error);
      }
      writeResult(app, result);
      app.exit(Object.values(result).some((value) => value !== true) ? 1 : 0);
    });
  }

  // Chapters start on a new page, and pages turn. With screenshots.
  if (process.argv.includes('--smoke-pages')) {
    mainWindow.webContents.on('did-finish-load', async () => {
      const result = {};
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const run = (code) => mainWindow.webContents.executeJavaScript(`(async () => { ${code} })()`);
      const shot = async (name) => {
        const image = await mainWindow.webContents.capturePage();
        fs.writeFileSync(path.join(app.getPath('userData'), `pages-${name}.png`), image.toPNG());
        return { width: image.getSize().width, bytes: image.toBitmap() };
      };
      // Share of 12px blocks that look different. Blocks, because text on a
      // moving layer is smoothed differently from text that stands still.
      const difference = (a, b) => {
        const stride = a.bytes.length / 4 / Math.round(a.bytes.length / 4 / a.width);
        const sums = new Map();
        for (let i = 0; i < a.bytes.length; i += 4) {
          const at = i / 4;
          const key = Math.floor(at / stride / 12) * 10000 + Math.floor((at % stride) / 12);
          sums.set(key, (sums.get(key) || 0) + a.bytes[i] - b.bytes[i]);
        }
        return [...sums.values()].filter((sum) => Math.abs(sum) / 144 > 20).length / sums.size;
      };
      try {
        fs.mkdirSync(dataPath('books'), { recursive: true });
        fs.writeFileSync(
          path.join(dataPath('books'), 'test-chapters.epub'),
          require('./test-fixtures/chapterBook').chapterBook()
        );
        writeJson('imported.json', [
          { id: 'test-chapters', title: 'Chapters', author: 'Imported', format: 'epub' },
        ]);
        await run(`
          window.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          window.place = () => rendition.location.start.index + ':' + rendition.location.start.displayed.page;
          window.stageShown = () => document.querySelector('.pageTurn').style.visibility !== 'hidden';
          window.settled = async () => {
            const end = Date.now() + 5000;
            await sleep(40);
            while (stageShown() && Date.now() < end) await sleep(20);
            await sleep(450);
          };
          window.freeze = async (direction, at) => {
            turnPage(direction);
            const end = Date.now() + 2000;
            const own = () => document.getAnimations().filter((a) => a.effect.target.closest?.('.pageTurn'));
            while (!own().length && Date.now() < end) await sleep(4);
            window.frozen = own();
            for (const a of frozen) { a.pause(); a.currentTime = at * a.effect.getTiming().duration; }
            await sleep(120);
            return frozen.length;
          };
          window.thaw = async () => { for (const a of frozen) a.play(); await settled(); };
          await sleep(1200);
          finishTour();
          localStorage.removeItem('progress:test-chapters');
          catalog = await api.catalog();
          await openBook('test-chapters', 0);
          await sleep(900);`);
        // Every chapter opener must be the first text in its column.
        result.chapters = await run(`
          const doc = rendition.getContents()[0].document;
          const step = rendition.manager.layout.delta;
          const top = {};
          const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            if (!walker.currentNode.nodeValue.trim()) continue;
            const range = doc.createRange();
            range.selectNodeContents(walker.currentNode);
            for (const rect of range.getClientRects()) top[Math.floor(rect.left / step)] ??= walker.currentNode.nodeValue;
          }
          return [...doc.querySelectorAll('.start, h3')].map((el) => {
            const page = Math.floor(el.getBoundingClientRect().left / step);
            return { text: el.textContent, page, first: top[page] };
          });`);
        result.start = await run('return place()');
        const before = await shot('before');
        await run("await freeze('next', 0)");
        result.copyDiffers = difference(before, await shot('next-0'));
        for (const share of [0.3, 0.5, 0.7]) {
          await run(`for (const a of frozen) a.currentTime = ${share} * a.effect.getTiming().duration;`);
          await wait(120);
          await shot(`next-${share * 100}`);
        }
        result.afterNext = await run('await thaw(); return place()');
        const second = await shot('after');
        await run("await freeze('prev', 0.5)");
        await shot('prev-half');
        await run('for (const a of frozen) a.currentTime = 0.9999 * a.effect.getTiming().duration;');
        await wait(120);
        result.backCopyDiffers = difference(before, await shot('prev-end'));
        result.afterPrev = await run('await thaw(); return place()');
        result.pageChanged = difference(before, second);
        // Clicks near the edges of the first page go the way they look.
        const [width, height] = mainWindow.getContentSize();
        const click = async (x) => {
          for (const type of ['mouseDown', 'mouseUp'])
            mainWindow.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(height * 0.6), button: 'left', clickCount: 1 });
          return run('await settled(); return place()');
        };
        result.clickRight = await click(width * 0.85);
        result.clickLeft = await click(width * 0.15);
        result.hurried = await run(`
          for (let i = 0; i < 4; i++) { turnPage('next'); await sleep(70); }
          await settled();
          return place();`);
        // Into the next file and back.
        result.across = await run(`
          const out = [];
          await rendition.display('b.xhtml');
          await settled();
          out.push(place());
          turnPage('prev'); await settled(); await sleep(400);
          out.push(place());
          turnPage('next'); await settled(); await sleep(400);
          out.push(place());
          return out;`);
        result.lastPage = await run(`
          for (let i = 0; i < 30 && !rendition.location.atEnd; i++) { await rendition.next(); await sleep(60); }
          turnPage('next');
          return { atEnd: rendition.location.atEnd, moved: stageShown() };`);
        // Closing the book in the middle of a turn must leave nothing behind.
        result.closed = await run(`
          turnPage('prev');
          await sleep(100);
          closeBook();
          await sleep(900);
          return { stages: document.querySelectorAll('.pageTurn').length, errors: window.__errors || [] };`);
        const cdp = mainWindow.webContents.debugger;
        cdp.attach();
        await cdp.sendCommand('Emulation.setEmulatedMedia', {
          features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
        });
        result.reducedMotion = await run(`
          localStorage.removeItem('progress:test-chapters');
          await openBook('test-chapters', 0);
          await sleep(700);
          turnPage('next');
          const moved = stageShown();
          await sleep(400);
          return { moved, place: place() };`);
        cdp.detach();
      } catch (error) {
        result.error = String(error.stack ?? error);
      }
      result.ok =
        !result.error &&
        result.chapters.every((c) => (c.text.startsWith('A scene') || c.page === 0 ? true : c.first === c.text)) &&
        result.copyDiffers < 0.01 &&
        result.backCopyDiffers < 0.01 &&
        result.pageChanged > 0.05 &&
        result.start === '0:1' &&
        result.afterNext === '0:2' &&
        result.afterPrev === '0:1' &&
        result.clickRight === '0:2' &&
        result.clickLeft === '0:1' &&
        result.hurried !== '0:1' &&
        result.across[0] === '1:1' &&
        result.across[1].startsWith('0:') &&
        result.across[2] === '1:1' &&
        result.lastPage.atEnd &&
        !result.lastPage.moved &&
        result.closed.stages === 0 &&
        !result.reducedMotion.moved &&
        result.reducedMotion.place === '0:2';
      writeResult(app, result);
      app.exit(result.ok ? 0 : 1);
    });
  }

  if (process.argv.includes('--smoke')) {
    mainWindow.webContents.on('did-finish-load', async () => {
      let failed = false;
      try {
        const result = await mainWindow.webContents.executeJavaScript(
          `new Promise((resolve) => setTimeout(() => resolve({
            cards: document.querySelectorAll('.book').length,
            hasShelf: !!document.getElementById('shelfGrid'),
            preloadApi: typeof window.shelf,
            ready: Boolean(window.__shelfReady),
            theme: document.body.dataset.theme || 'light',
          }), 1800))`
        );
        fs.writeFileSync(
          path.join(app.getPath('userData'), 'smoke-result.json'),
          JSON.stringify(result)
        );
        // A smoke run is only useful to CI if a broken window fails it.
        failed =
          !(result.cards > 0) ||
          !result.hasShelf ||
          result.preloadApi !== 'object' ||
          !result.ready;
      } catch (error) {
        fs.writeFileSync(
          path.join(app.getPath('userData'), 'smoke-result.json'),
          JSON.stringify({ error: String(error) })
        );
        failed = true;
      }
      app.exit(failed ? 1 : 0);
    });
  }
}

module.exports = { attachSmokeRuns };
