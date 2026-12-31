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
          `new Promise((resolve) => setTimeout(() => resolve(document.querySelectorAll('.card').length), 1500))`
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
           document.querySelector('.card .readBtn').click(); true;`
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
          window.playing = () => narration.narrator.state.status;`);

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

  if (process.argv.includes('--smoke')) {
    mainWindow.webContents.on('did-finish-load', async () => {
      let failed = false;
      try {
        const result = await mainWindow.webContents.executeJavaScript(
          `new Promise((resolve) => setTimeout(() => resolve({
            cards: document.querySelectorAll('.card').length,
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
