const { app, BrowserWindow, ipcMain, dialog, net, Notification, session: electronSession, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { exec } = require('child_process');
const AdmZip = require('adm-zip');
const { createVoice } = require('./narration/voice');

// ---------------------------------------------------------------------------
// Data helpers
// ---------------------------------------------------------------------------

const dataPath = (...parts) => path.join(app.getPath('userData'), ...parts);

function readJson(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(dataPath(name), 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(name, value) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(dataPath(name), JSON.stringify(value, null, 2));
}

const hashPasscode = (code) => crypto.createHash('sha256').update(String(code)).digest('hex');

// Test runs use an isolated profile so a running Shelf instance can't interfere.
if (process.argv.includes('--test-profile')) {
  app.setPath('userData', path.join(__dirname, 'dist', 'test-profile'));
}

// ---------------------------------------------------------------------------
// Catalog (curated Gutenberg shelf + bundled books + imports)
// ---------------------------------------------------------------------------

const gutenberg = (id) => `https://www.gutenberg.org/ebooks/${id}.epub.noimages`;

const CATALOG = [
  { id: 'yellow-wallpaper', title: 'The Yellow Wallpaper', author: 'Charlotte Perkins Gilman', bundled: 'yellow-wallpaper.epub' },
  { id: 'metamorphosis', title: 'The Metamorphosis', author: 'Franz Kafka', bundled: 'metamorphosis.epub' },
  { id: 'art-of-war', title: 'The Art of War', author: 'Sun Tzu', bundled: 'art-of-war.epub' },
  { id: 'alice-wonderland', title: "Alice's Adventures in Wonderland", author: 'Lewis Carroll', url: gutenberg(11) },
  { id: 'meditations', title: 'Meditations', author: 'Marcus Aurelius', url: gutenberg(2680) },
  { id: 'pride-and-prejudice', title: 'Pride and Prejudice', author: 'Jane Austen', url: gutenberg(1342) },
  { id: 'frankenstein', title: 'Frankenstein', author: 'Mary Shelley', url: gutenberg(84) },
  { id: 'sherlock-holmes', title: 'The Adventures of Sherlock Holmes', author: 'Arthur Conan Doyle', url: gutenberg(1661) },
  { id: 'dracula', title: 'Dracula', author: 'Bram Stoker', url: gutenberg(345) },
  { id: 'dorian-gray', title: 'The Picture of Dorian Gray', author: 'Oscar Wilde', url: gutenberg(174) },
  { id: 'time-machine', title: 'The Time Machine', author: 'H. G. Wells', url: gutenberg(35) },
  { id: 'walden', title: 'Walden', author: 'Henry David Thoreau', url: gutenberg(205) },
  { id: 'moby-dick', title: 'Moby Dick', author: 'Herman Melville', url: gutenberg(2701) },
  { id: 'great-gatsby', title: 'The Great Gatsby', author: 'F. Scott Fitzgerald', url: gutenberg(64317) },
  { id: 'leaves-of-grass', title: 'Leaves of Grass', author: 'Walt Whitman', url: gutenberg(1322) },
];

function getCatalog() {
  const imported = readJson('imported.json', []).map((item) => ({ ...item, imported: true }));
  return [...CATALOG, ...imported].map((item) => ({
    ...item,
    downloaded: Boolean(localBookPath(item)),
  }));
}

function localBookPath(item) {
  if (item.bundled) return path.join(__dirname, 'assets', 'books', item.bundled);
  const extension = item.format ?? 'epub';
  const cached = dataPath('books', `${item.id}.${extension}`);
  return fs.existsSync(cached) ? cached : null;
}

async function getBook(id) {
  const item = getCatalog().find((entry) => entry.id === id);
  if (!item) throw new Error('Unknown book');
  const format = item.format ?? 'epub';

  const local = localBookPath(item);
  if (local) return { base64: fs.readFileSync(local).toString('base64'), format };

  if (item.url) {
    const cachedPath = dataPath('books', `${item.id}.epub`);
    fs.mkdirSync(path.dirname(cachedPath), { recursive: true });
    const response = await net.fetch(item.url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Shelf/0.2' },
    });
    if (!response.ok) throw new Error(`Download failed (HTTP ${response.status})`);
    const buffer = Buffer.from(await response.arrayBuffer());
    fs.writeFileSync(cachedPath, buffer);
    return { base64: buffer.toString('base64'), format: 'epub' };
  }
  throw new Error('This book is not available');
}

async function importBook() {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Import a book',
    filters: [{ name: 'Books & documents', extensions: ['epub', 'pdf', 'txt', 'md'] }],
    properties: ['openFile'],
  });
  if (result.canceled || result.filePaths.length === 0) return null;

  const source = result.filePaths[0];
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const extension = path.extname(source).slice(1).toLowerCase();
  const format = extension === 'pdf' ? 'pdf' : ['txt', 'md'].includes(extension) ? 'txt' : 'epub';
  fs.mkdirSync(dataPath('books'), { recursive: true });
  fs.copyFileSync(source, dataPath('books', `${id}.${format}`));

  const title = path
    .basename(source, path.extname(source))
    .replace(/[_-]+/g, ' ')
    .trim();
  const imported = readJson('imported.json', []);
  const entry = { id, title: title || 'Untitled', author: 'Imported', format };
  writeJson('imported.json', [entry, ...imported]);
  return entry;
}

function renameShelfBook(id, title) {
  const trimmed = String(title || '').trim();
  if (!trimmed) return { ok: false, error: 'Title is empty' };
  const imported = readJson('imported.json', []);
  if (!imported.some((entry) => entry.id === id)) {
    return { ok: false, error: 'Only imported books can be renamed' };
  }
  writeJson(
    'imported.json',
    imported.map((entry) => (entry.id === id ? { ...entry, title: trimmed } : entry))
  );
  return { ok: true };
}

function deleteShelfBook(id) {
  const imported = readJson('imported.json', []);
  const book = imported.find((entry) => entry.id === id);
  if (!book) return { ok: false, error: 'Only imported books can be deleted' };
  writeJson('imported.json', imported.filter((entry) => entry.id !== id));
  try {
    const file = localBookPath(book);
    if (file) fs.rmSync(file, { force: true });
    fs.rmSync(dataPath('covers', `${id}.json`), { force: true });
  } catch {}
  return { ok: true };
}

async function exportBackup(localData = {}) {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Back up Shelf data',
    defaultPath: `shelf-backup-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: 'Shelf backup', extensions: ['json'] }],
  });
  if (result.canceled || !result.filePath) return { ok: false, canceled: true };
  const { passcodeHash, ...safeSettings } = getSettings();

  // The shared format is the mobile app's backup shape (app: "shelf"), which
  // it can already read back. Reading positions, notes and word counts live in
  // the renderer's localStorage, so it hands them over.
  const progress = {};
  for (const [key, value] of Object.entries(localData.progress || {})) {
    try {
      const entry = JSON.parse(value);
      progress[key.replace('progress:', '')] = {
        location: entry.cfi ?? null,
        percent: Number(entry.percent) || 0,
        updatedAt: Number(entry.updatedAt) || Date.now(),
        chapterWords: entry.chapterWords ?? null,
      };
    } catch {}
  }
  const readerStates = {};
  for (const [key, value] of Object.entries(localData.bookStates || {})) {
    try {
      readerStates[key.replace('shelf:state:', '')] = JSON.parse(value);
    } catch {}
  }
  const sessions = readJson('stats.json', { sessions: [] }).sessions.map((entry) => ({
    id: `${entry.startedAt}-${entry.endedAt}`,
    bookId: entry.bookId ?? '',
    plannedMinutes: entry.plannedMinutes ?? 0,
    secondsRead: Math.max(0, Math.round((entry.endedAt - entry.startedAt) / 1000)),
    interruptions: entry.kills ?? 0,
    completed: Boolean(entry.completed),
    endedAt: entry.endedAt,
    wordsRead: entry.wordsRead,
    wpm: entry.wpm,
  }));
  const payload = {
    app: 'shelf',
    version: 1,
    exportedAt: Date.now(),
    fontScale: 100,
    imported: readJson('imported.json', []).map((entry) => ({
      ...entry,
      source: entry.source ?? { kind: 'imported', uri: '' },
    })),
    progress,
    sessions,
    readerStates,
    // Desktop-only extras ride along so a PC restore keeps its settings.
    desktop: { settings: safeSettings },
  };
  fs.writeFileSync(result.filePath, JSON.stringify(payload, null, 2));
  return { ok: true, path: result.filePath };
}

function mergeTags(current, incoming) {
  const merged = { ...current };
  for (const [bookId, tags] of Object.entries(incoming || {})) {
    if (!Array.isArray(tags)) continue;
    merged[bookId] = [...new Set([...(merged[bookId] || []), ...tags])];
  }
  return merged;
}

async function importBackup() {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Restore a Shelf backup',
    properties: ['openFile'],
    filters: [{ name: 'Shelf backup', extensions: ['json'] }],
  });
  if (result.canceled || !result.filePaths[0]) return { ok: false, canceled: true };
  try {
    const payload = JSON.parse(fs.readFileSync(result.filePaths[0], 'utf8'));
    if (!payload || (payload.app !== 'shelf' && payload.app !== 'shelf-desktop')) {
      return { ok: false, error: 'This file is not a Shelf backup.' };
    }

    if (payload.app === 'shelf') {
      // Shared format (written by the mobile app or an earlier desktop export).
      const imported = readJson('imported.json', []);
      const seenBooks = new Set(imported.map((entry) => entry.id));
      const incomingBooks = (Array.isArray(payload.imported) ? payload.imported : [])
        .filter((entry) => entry && typeof entry.id === 'string' && !seenBooks.has(entry.id))
        .map((entry) => ({
          id: entry.id,
          title: entry.title ?? 'Untitled',
          author: entry.author ?? 'Imported',
          format: entry.format ?? 'epub',
        }));
      writeJson('imported.json', [...imported, ...incomingBooks]);

      const stats = readJson('stats.json', { sessions: [] });
      const sessionKey = (entry) => `${entry.startedAt}-${entry.endedAt}`;
      const seenSessions = new Set(stats.sessions.map(sessionKey));
      const incomingSessions = (Array.isArray(payload.sessions) ? payload.sessions : [])
        .filter((entry) => entry && typeof entry.endedAt === 'number')
        .map((entry) => ({
          startedAt: entry.endedAt - Math.max(0, Number(entry.secondsRead) || 0) * 1000,
          endedAt: entry.endedAt,
          plannedMinutes: Number(entry.plannedMinutes) || 0,
          bookId: entry.bookId || null,
          kills: Number(entry.interruptions) || 0,
          completed: Boolean(entry.completed),
          wordsRead: entry.wordsRead,
          wpm: entry.wpm,
        }))
        .filter((entry) => !seenSessions.has(sessionKey(entry)));
      writeJson('stats.json', {
        sessions: [...stats.sessions, ...incomingSessions].sort((a, b) => b.endedAt - a.endedAt),
      });

      const desktopSettings = payload.desktop?.settings;
      if (desktopSettings && typeof desktopSettings === 'object') {
        const current = getSettings();
        writeJson('settings.json', {
          ...desktopSettings,
          updateUrl: current.updateUrl,
          tags: mergeTags(current.tags, desktopSettings.tags),
          passcodeHash: current.passcodeHash,
        });
      }

      const localData = {
        progress: Object.fromEntries(
          Object.entries(payload.progress || {}).map(([bookId, entry]) => [
            `progress:${bookId}`,
            JSON.stringify({
              cfi: entry?.location ?? null,
              percent: entry?.percent ?? 0,
              updatedAt: entry?.updatedAt,
              chapterWords: entry?.chapterWords,
            }),
          ])
        ),
        bookStates: Object.fromEntries(
          Object.entries(payload.readerStates || {}).map(([bookId, state]) => [
            `shelf:state:${bookId}`,
            JSON.stringify(state),
          ])
        ),
        wordCounts: {},
      };
      return {
        ok: true,
        booksAdded: incomingBooks.length,
        sessionsAdded: incomingSessions.length,
        localData,
      };
    }

    // Legacy desktop-only format.
    const imported = readJson('imported.json', []);
    const seenBooks = new Set(imported.map((entry) => entry.id));
    const incomingBooks = Array.isArray(payload.imported)
      ? payload.imported.filter(
          (entry) => entry && typeof entry.id === 'string' && !seenBooks.has(entry.id)
        )
      : [];
    writeJson('imported.json', [...imported, ...incomingBooks]);

    const stats = readJson('stats.json', { sessions: [] });
    const sessionKey = (entry) => `${entry.startedAt}-${entry.endedAt}`;
    const seenSessions = new Set(stats.sessions.map(sessionKey));
    const incomingSessions = Array.isArray(payload.stats?.sessions)
      ? payload.stats.sessions.filter(
          (entry) =>
            entry && typeof entry.endedAt === 'number' && !seenSessions.has(sessionKey(entry))
        )
      : [];
    writeJson('stats.json', {
      sessions: [...stats.sessions, ...incomingSessions].sort((a, b) => b.endedAt - a.endedAt),
    });

    // Preferences merge in, except the passcode - it stays with this machine.
    const current = getSettings();
    const saved = payload.settings && typeof payload.settings === 'object' ? payload.settings : {};
    writeJson('settings.json', {
      ...saved,
      updateUrl: current.updateUrl,
      tags: mergeTags(current.tags, saved.tags),
      passcodeHash: current.passcodeHash,
    });
    return {
      ok: true,
      booksAdded: incomingBooks.length,
      sessionsAdded: incomingSessions.length,
      localData: payload.localData ?? {},
    };
  } catch (error) {
    return { ok: false, error: String(error.message ?? error) };
  }
}

// ---------------------------------------------------------------------------
// Catalog browser: books picked in the embedded catalog view land on the shelf
// ---------------------------------------------------------------------------

const BOOK_FILE = /\.(epub\d?|pdf|txt|md|markdown|acsm)(\.[a-z0-9]+)*$/i;

function pathFromUrl(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
}

function isBookFileUrl(url) {
  return BOOK_FILE.test(pathFromUrl(url));
}

function titleFromBookUrl(url) {
  const gutenberg = url.match(/gutenberg\.org\/ebooks\/(\d+)/);
  if (gutenberg) return `Project Gutenberg #${gutenberg[1]}`;
  const segment = decodeURIComponent(pathFromUrl(url).split('/').filter(Boolean).pop() || '');
  const title = segment
    .replace(/\.(epub\d?|pdf|txt|md|markdown|acsm)(\.[a-z0-9]+)*$/i, '')
    .replace(/[-_+]+/g, ' ')
    .trim();
  return title || 'Untitled';
}

function formatFromUrl(url) {
  const bookPath = pathFromUrl(url).toLowerCase();
  if (bookPath.endsWith('.pdf')) return 'pdf';
  if (/\.(txt|md|markdown)$/.test(bookPath)) return 'txt';
  return 'epub';
}

const addingBooks = new Map();

/** Downloads a book file picked in the catalog browser and adds it to the shelf. */
async function addBookFromUrl(url) {
  if (/\.acsm$/i.test(pathFromUrl(url))) {
    return { ok: false, error: 'This is a DRM-protected book and cannot be added to Shelf.' };
  }
  const id = `web-${crypto.createHash('sha1').update(url).digest('hex').slice(0, 12)}`;
  const imported = readJson('imported.json', []);
  if (imported.some((entry) => entry.id === id)) return { ok: true, duplicate: true };
  if (addingBooks.has(url)) return addingBooks.get(url);

  const task = (async () => {
    try {
      const response = await net.fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Shelf/0.4' },
      });
      if (!response.ok) return { ok: false, error: `Download failed (HTTP ${response.status})` };
      const buffer = Buffer.from(await response.arrayBuffer());
      const format = formatFromUrl(url);
      fs.mkdirSync(dataPath('books'), { recursive: true });
      fs.writeFileSync(dataPath('books', `${id}.${format}`), buffer);
      const entry = { id, title: titleFromBookUrl(url), author: 'From catalog', format };
      writeJson('imported.json', [entry, ...readJson('imported.json', [])]);
      mainWindow?.webContents.send('catalog:changed', entry);
      return { ok: true, entry };
    } catch (error) {
      return { ok: false, error: String(error.message ?? error) };
    } finally {
      addingBooks.delete(url);
    }
  })();
  addingBooks.set(url, task);
  return task;
}

/** Intercepts book links inside a catalog webview instead of letting it download raw files. */
function guardCatalogView(contents) {
  contents.on('will-navigate', (event, url) => {
    if (!isBookFileUrl(url)) return;
    event.preventDefault();
    addBookFromUrl(url);
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (isBookFileUrl(url)) addBookFromUrl(url);
    else if (/^https?:/i.test(url)) contents.loadURL(url);
    return { action: 'deny' };
  });
}

// ---------------------------------------------------------------------------
// Covers: peel the cover image out of the EPUB
// ---------------------------------------------------------------------------

function findMetaCoverId(opf) {
  const metas = opf.match(/<meta[^>]+>/g) ?? [];
  for (const tag of metas) {
    if (/name=["']cover["']/.test(tag)) {
      const content = tag.match(/content=["']([^"']+)["']/);
      if (content) return content[1];
    }
  }
  return null;
}

function findManifestHref(opf, id) {
  const items = opf.match(/<item[^>]+>/g) ?? [];
  for (const tag of items) {
    if (new RegExp(`id=["']${id}["']`).test(tag)) {
      const href = tag.match(/href=["']([^"']+)["']/);
      if (href) return href[1];
    }
  }
  return null;
}

async function getCover(id) {
  const item = getCatalog().find((entry) => entry.id === id);
  if (!item) return null;
  if ((item.format ?? 'epub') !== 'epub') return null;

  const cached = dataPath('covers', `${id}.json`);
  if (fs.existsSync(cached)) return readJson(path.join('covers', `${id}.json`), null);

  const filePath = localBookPath(item);
  if (!filePath) {
    if (!item.url) return null;
    const gutenbergId = Number(item.url.match(/ebooks\/(\d+)\.epub/)?.[1] || 0);
    if (!gutenbergId) return null;
    try {
      const response = await net.fetch(
        `https://www.gutenberg.org/cache/epub/${gutenbergId}/pg${gutenbergId}.cover.medium.jpg`,
        { headers: { 'User-Agent': 'Mozilla/5.0' } }
      );
      if (!response.ok) return null;
      const buffer = Buffer.from(await response.arrayBuffer());
      const result = { dataUrl: `data:image/jpeg;base64,${buffer.toString('base64')}` };
      fs.mkdirSync(dataPath('covers'), { recursive: true });
      writeJson(path.join('covers', `${id}.json`), result);
      return result;
    } catch {
      return null;
    }
  }

  try {
    const zip = new AdmZip(filePath);
    const container = zip.readAsText('META-INF/container.xml');
    const opfPath = container.match(/full-path=["']([^"']+)["']/)?.[1];
    if (!opfPath) return null;
    const opf = zip.readAsText(opfPath);
    const opfDir = path.posix.dirname(opfPath);

    let href = null;
    const coverId = findMetaCoverId(opf);
    if (coverId) href = findManifestHref(opf, coverId);
    if (!href) {
      const coverImageTag = (opf.match(/<item[^>]+>/g) ?? []).find((tag) =>
        /properties=["'][^"']*cover-image/.test(tag)
      );
      if (coverImageTag) href = coverImageTag.match(/href=["']([^"']+)["']/)?.[1] ?? null;
    }
    if (!href) {
      const entry = zip
        .getEntries()
        .find((e) => !e.isDirectory && /cover[^/]*\.(jpe?g|png|gif|webp)$/i.test(e.entryName));
      if (entry) href = entry.entryName;
    }
    if (!href) return null;

    const entryPath = opfDir === '.' ? href : path.posix.join(opfDir, href);
    const entry = zip.getEntry(entryPath) ?? zip.getEntry(href);
    if (!entry) return null;

    const ext = path.extname(entryPath).slice(1).toLowerCase();
    const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
    const result = { dataUrl: `data:${mime};base64,${entry.getData().toString('base64')}` };

    fs.mkdirSync(dataPath('covers'), { recursive: true });
    writeJson(path.join('covers', `${id}.json`), result);
    return result;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Focus sessions: blocked apps are killed on sight while a session runs.
// ---------------------------------------------------------------------------

const DEFAULT_BLOCKED = [
  'chrome.exe',
  'msedge.exe',
  'firefox.exe',
  'brave.exe',
  'opera.exe',
  'discord.exe',
  'spotify.exe',
  'steam.exe',
  'epicgameslauncher.exe',
  'battle.net.exe',
  'riotclientservices.exe',
  'leagueclient.exe',
  'ubisoftconnect.exe',
  'eadesktop.exe',
  'goggalaxy.exe',
  'xboxpcapp.exe',
  'robloxplayerbeta.exe',
  'minecraft.exe',
  'javaw.exe',
  'vlc.exe',
  'mpv.exe',
  'wmplayer.exe',
  'video.ui.exe',
  'microsoft.media.player.exe',
  'mpc-hc64.exe',
  'mpc-be64.exe',
  'potplayermini64.exe',
  'whatsapp.exe',
  'telegram.exe',
];

// In hardcore mode, everything with a visible window is closed during a
// session except these - the shell and Shelf itself must survive.
const STRICT_ALLOWLIST = new Set([
  'shelf.exe',
  'electron.exe',
  'explorer.exe',
  'dwm.exe',
  'searchhost.exe',
  'startmenuexperiencehost.exe',
  'shellexperiencehost.exe',
  'textinputhost.exe',
  'ctfmon.exe',
]);

let mainWindow = null;
let session = null;
let forceQuit = false;

// ---------------------------------------------------------------------------
// Session persistence: a crash or restart must not silently end the lock.
// ---------------------------------------------------------------------------

function persistSession() {
  if (!session) return;
  writeJson('session.json', {
    startedAt: session.startedAt,
    endsAt: session.endsAt,
    plannedMinutes: session.plannedMinutes,
    bookId: session.bookId,
    blockedApps: session.blockedApps,
    strictMode: session.strictMode,
    killCount: session.killCount,
    startPercent: session.startPercent,
    lastPercent: session.lastPercent,
    totalWords: session.totalWords,
  });
}

function clearPersistedSession() {
  fs.rmSync(dataPath('session.json'), { force: true });
}

function restoreSession() {
  // Smoke runs drive sessions themselves; a leftover file from an earlier
  // run must not re-arm a lock in the middle of them.
  if (process.argv.some((arg) => arg.startsWith('--smoke'))) return;
  const saved = readJson('session.json', null);
  if (!saved || !Number.isFinite(saved.endsAt)) return;
  if (saved.endsAt <= Date.now()) {
    clearPersistedSession();
    return;
  }
  session = {
    startedAt: Number(saved.startedAt) || Date.now(),
    endsAt: saved.endsAt,
    plannedMinutes: Number(saved.plannedMinutes) || getSettings().duration,
    bookId: typeof saved.bookId === 'string' ? saved.bookId : null,
    blockedApps: Array.isArray(saved.blockedApps) ? saved.blockedApps : [],
    strictMode: Boolean(saved.strictMode),
    dryRun: false,
    wouldKill: [],
    killCount: Number(saved.killCount) || 0,
    startPercent: Number.isFinite(saved.startPercent) ? saved.startPercent : null,
    lastPercent: Number.isFinite(saved.lastPercent) ? saved.lastPercent : null,
    totalWords: Number(saved.totalWords) || 0,
    busy: false,
    tick: 0,
    timer: null,
  };
  mainWindow?.setAlwaysOnTop(true, 'floating');
  enforceBlocking();
  session.timer = setInterval(enforceBlocking, ENFORCE_INTERVAL_MS);
}

// ---------------------------------------------------------------------------
// Own process tree: strict mode must never kill the app that enforces it.
// ---------------------------------------------------------------------------

let protectedPidsPromise = null;

function getProtectedPids() {
  if (!protectedPidsPromise) {
    protectedPidsPromise = new Promise((resolve) => {
      const script = `$ProgressPreference='SilentlyContinue'; (Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)|$($_.ParentProcessId)" }) -join ','`;
      const encoded = Buffer.from(script, 'utf16le').toString('base64');
      exec(
        `powershell -NoProfile -NonInteractive -EncodedCommand ${encoded}`,
        { windowsHide: true, timeout: 8000, maxBuffer: 1024 * 1024 },
        (error, stdout) => {
          const parents = new Map();
          for (const pair of (stdout || '').trim().split(',')) {
            const [pid, parent] = pair.split('|');
            if (pid && parent) parents.set(pid.trim(), parent.trim());
          }
          // Walk up from this process: killing any ancestor kills us too.
          const pids = new Set();
          let current = String(process.pid);
          while (current && current !== '0' && !pids.has(current)) {
            pids.add(current);
            current = parents.get(current);
          }
          resolve(pids);
        }
      );
    });
  }
  return protectedPidsPromise;
}

function getSettings() {
  const saved = readJson('settings.json', {});
  return {
    blockedApps: saved.blockedApps ?? DEFAULT_BLOCKED,
    duration: saved.duration ?? 25,
    passcodeHash: saved.passcodeHash ?? null,
    updateUrl: saved.updateUrl ?? '',
    strictMode: saved.strictMode ?? true,
    tags: saved.tags ?? {},
    goalMinutes: saved.goalMinutes ?? 20,
    lockMessage: saved.lockMessage ?? '',
    reminderEnabled: saved.reminderEnabled ?? false,
  };
}

function listProcesses() {
  return new Promise((resolve) => {
    exec(
      'tasklist /FO CSV /NH',
      { windowsHide: true, timeout: 5000, maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        if (error && !stdout) return resolve([]);
        const rows = [];
        for (const line of (stdout || '').split(/\r?\n/)) {
          const fields = line.match(/"([^"]*)"/g);
          if (!fields || fields.length < 2) continue;
          rows.push({
            name: fields[0].slice(1, -1).toLowerCase(),
            pid: fields[1].slice(1, -1),
          });
        }
        resolve(rows);
      }
    );
  });
}

function listWindowedApps() {
  return new Promise((resolve) => {
    const script = `$ProgressPreference='SilentlyContinue'; Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { '{0}|{1}' -f $_.Id, $_.ProcessName }`;
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    exec(
      `powershell -NoProfile -NonInteractive -EncodedCommand ${encoded}`,
      { windowsHide: true, timeout: 8000, maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        if (error && !stdout) return resolve([]);
        const rows = [];
        for (const line of (stdout || '').split(/\r?\n/)) {
          const [pid, name] = line.trim().split('|');
          if (pid && name) rows.push({ pid, name: `${name}.exe`.toLowerCase() });
        }
        resolve(rows);
      }
    );
  });
}

function runningProcesses() {
  return listProcesses().then((rows) => new Set(rows.map((row) => row.name)));
}

// One process scan every two seconds is plenty for a lock: spawning tasklist
// (and PowerShell in strict mode) every second was constant churn.
const ENFORCE_INTERVAL_MS = 2000;

async function enforceBlocking() {
  if (!session || session.busy) return;
  const current = session;
  if (Date.now() >= current.endsAt) {
    stopSession(true);
    return;
  }
  current.busy = true;
  try {
    const rows = await listProcesses();
    if (session !== current) return;
    const protectedPids = await getProtectedPids();
    // The windowed-app scan (PowerShell) is the expensive half; in strict
    // mode every other tick is enough to catch a newly opened app.
    const scanWindows = current.strictMode && current.tick++ % 2 === 0;
    const windowed = scanWindows ? await listWindowedApps() : [];
    if (session !== current) return;

    const killed = new Set();
    const kill = (pid, name, force) => {
      if (!pid || !/^\d+$/.test(String(pid)) || killed.has(pid)) return;
      // Killing any ancestor (terminal, npm, explorer) takes Shelf with it.
      if (protectedPids.has(String(pid))) return;
      killed.add(pid);
      if (current.dryRun) {
        current.wouldKill.push(name);
        return;
      }
      // Strict mode closes apps without /F, so an editor with unsaved work
      // gets its normal "save before closing?" prompt instead of being
      // destroyed. Explicitly blocked distractions can be forced.
      const command = force
        ? `taskkill /PID ${pid} /T /F`
        : `taskkill /PID ${pid} /T`;
      exec(command, { windowsHide: true, timeout: 5000 }, () => {
        if (session === current) {
          current.killCount += 1;
          persistSession();
          mainWindow?.webContents.send('session:kill', name, getSettings().lockMessage);
        }
      });
    };

    for (const row of rows) {
      if (current.blockedApps.includes(row.name)) kill(row.pid, row.name, true);
    }
    for (const row of windowed) {
      if (!STRICT_ALLOWLIST.has(row.name)) kill(row.pid, row.name, false);
    }
  } finally {
    current.busy = false;
  }
}

function startSession(options = {}) {
  // Replacing a running session must not write a phantom zero-minute record.
  stopSession(false, { record: false });
  const { blockedApps, strictMode, dryRun } = options;

  // Math.round(undefined) is NaN, and a NaN deadline never expires - that is
  // an unending session. Fall back to the configured duration and clamp.
  const requested = Math.round(Number(options.minutes));
  const fallback = Math.round(Number(getSettings().duration)) || 25;
  const plannedMinutes = Number.isFinite(requested) && requested > 0
    ? Math.min(24 * 60, Math.max(1, requested))
    : Math.min(24 * 60, Math.max(1, fallback));

  session = {
    startedAt: Date.now(),
    endsAt: Date.now() + plannedMinutes * 60 * 1000,
    plannedMinutes,
    bookId: typeof options.bookId === 'string' ? options.bookId : null,
    // Speed sampling, fed by the renderer as pages turn.
    startPercent: null,
    lastPercent: null,
    totalWords: 0,
    blockedApps: (Array.isArray(blockedApps) ? blockedApps : []).filter(
      (name) => typeof name === 'string'
    ),
    strictMode: Boolean(strictMode),
    dryRun: Boolean(dryRun),
    wouldKill: [],
    killCount: 0,
    busy: false,
    tick: 0,
    timer: null,
  };
  mainWindow?.setAlwaysOnTop(true, 'floating');
  persistSession();
  enforceBlocking();
  session.timer = setInterval(enforceBlocking, ENFORCE_INTERVAL_MS);
  return { endsAt: session.endsAt };
}

function stopSession(notify, { record = true } = {}) {
  if (!session) return;
  clearInterval(session.timer);
  mainWindow?.setAlwaysOnTop(false);
  const elapsedMs = Date.now() - session.startedAt;
  const elapsedMinutes = elapsedMs / 60000;
  let wordsRead;
  let wpm;
  if (
    session.startPercent !== null &&
    session.lastPercent !== null &&
    session.totalWords > 0 &&
    elapsedMinutes > 0
  ) {
    const covered = Math.min(1, Math.max(0, session.lastPercent - session.startPercent));
    wordsRead = Math.round(covered * session.totalWords);
    if (wordsRead > 0) wpm = Math.round(wordsRead / elapsedMinutes);
  }
  const entry = {
    startedAt: session.startedAt,
    endedAt: Date.now(),
    plannedMinutes: session.plannedMinutes,
    bookId: session.bookId,
    kills: session.killCount,
    completed: Boolean(notify),
    wordsRead,
    wpm,
  };
  // A session that was replaced immediately, or ended in the same second
  // with nothing blocked, is noise - don't pollute the stats with it.
  if (record && (notify || session.killCount > 0 || elapsedMs >= 10_000)) {
    const stats = readJson('stats.json', { sessions: [] });
    stats.sessions.unshift(entry);
    writeJson('stats.json', stats);
  }
  session = null;
  clearPersistedSession();
  if (notify) mainWindow?.webContents.send('session:done', entry);
  return entry;
}

function checkReminder() {
  const settings = getSettings();
  if (!settings.reminderEnabled) return;
  const now = new Date();
  if (now.getHours() < 20) return;
  const today = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  const state = readJson('reminder.json', {});
  if (state.lastShown === today) return;
  writeJson('reminder.json', { lastShown: today });
  if (!Notification.isSupported()) return;
  new Notification({
    title: 'Time to read',
    body: settings.lockMessage || 'A few quiet pages now beats a scroll later.',
  }).show();
}

// ---------------------------------------------------------------------------
// Window + IPC
// ---------------------------------------------------------------------------

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    backgroundColor: '#f6f1e7',
    title: 'Shelf',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      plugins: true,
      webviewTag: true,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // The catalog browser is a <webview>: keep its guest locked down.
  mainWindow.webContents.on('will-attach-webview', (_event, webPreferences) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
  });

  mainWindow.on('close', (event) => {
    if (!session || forceQuit) return;
    event.preventDefault();
    if (getSettings().passcodeHash) {
      mainWindow.webContents.send('session:end-requested');
      return;
    }
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'warning',
      buttons: ['Keep reading', 'End session and quit'],
      defaultId: 0,
      cancelId: 0,
      title: 'Focus session running',
      message: 'A focus session is running. Quitting ends it.',
    });
    if (choice === 1) {
      stopSession(false);
      forceQuit = true;
      mainWindow.close();
    }
  });
}

app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() === 'webview') guardCatalogView(contents);
});

app.whenReady().then(() => {
  // Downloads started from the catalog view are imported onto the shelf.
  electronSession.defaultSession.on('will-download', (_event, item) => {
    const url = item.getURL();
    if (!isBookFileUrl(url)) return;
    item.cancel();
    addBookFromUrl(url);
  });

  ipcMain.handle('catalog:list', () => getCatalog());
  ipcMain.handle('book:get', (_event, id) => getBook(id));
  ipcMain.handle('book:path', (_event, id) => {
    const item = getCatalog().find((entry) => entry.id === id);
    const local = item && localBookPath(item);
    return local ? pathToFileURL(local).href : null;
  });

  // The renderer's PDF viewer is built at runtime from the vendored engine.
  ipcMain.handle('pdf:assets', () => ({
    engine: fs.readFileSync(path.join(__dirname, 'assets', 'pdf.min.js'), 'utf8'),
    worker: fs.readFileSync(path.join(__dirname, 'assets', 'pdf.worker.min.js'), 'utf8'),
    narration: fs.readFileSync(path.join(__dirname, 'renderer', 'narrationPage.js'), 'utf8'),
  }));

  // Read aloud: the voice runs in its own process so it can never stall the
  // window or the focus lock.
  const voice = createVoice({
    directory: dataPath('voice'),
    fetch: (url, options) => net.fetch(url, options),
    onProgress: (ratio) => mainWindow?.webContents.send('voice:progress', ratio),
  });
  ipcMain.handle('voice:status', () => voice.status());
  ipcMain.handle('voice:download', () => voice.download());
  ipcMain.handle('voice:cancel', () => voice.cancel());
  ipcMain.handle('voice:remove', () => voice.remove());
  ipcMain.handle('voice:speak', (_event, request) => voice.speak(request));
  ipcMain.handle('voice:release', () => voice.release());

  ipcMain.handle('book:import', () => importBook());
  ipcMain.handle('book:rename', (_event, { id, title }) => renameShelfBook(id, title));
  ipcMain.handle('book:delete', (_event, id) => deleteShelfBook(id));
  ipcMain.handle('backup:export', (_event, localData) => exportBackup(localData));
  ipcMain.handle('backup:import', () => importBackup());

  ipcMain.handle('book:download', async (event, id) => {
    const item = getCatalog().find((entry) => entry.id === id);
    if (!item || !item.url) return { ok: false, error: 'This book is not downloadable' };
    const destination = dataPath('books', `${id}.epub`);
    if (fs.existsSync(destination)) return { ok: true };
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    try {
      const response = await net.fetch(item.url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Shelf/0.2' },
      });
      if (!response.ok || !response.body) {
        return { ok: false, error: `Download failed (HTTP ${response.status})` };
      }
      const total = Number(response.headers.get('content-length') || 0);
      const reader = response.body.getReader();
      const chunks = [];
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(Buffer.from(value));
        received += value.length;
        event.sender.send('book:download-progress', {
          id,
          ratio: total > 0 ? received / total : null,
        });
      }
      fs.writeFileSync(destination, Buffer.concat(chunks));
      return { ok: true };
    } catch (error) {
      return { ok: false, error: String(error.message ?? error) };
    }
  });

  ipcMain.handle('gutenberg:search', async (_event, query, startIndex) => {
    try {
      const page = startIndex ? `&start_index=${startIndex}` : '';
      const response = await net.fetch(
        `https://www.gutenberg.org/ebooks/search.opds/?query=${encodeURIComponent(query)}${page}`,
        { headers: { 'User-Agent': 'Mozilla/5.0' } }
      );
      if (!response.ok) return { error: `Catalog search failed (HTTP ${response.status})` };
      const xml = await response.text();
      const results = [];
      for (const entry of xml.split('<entry>').slice(1)) {
        const idMatch = entry.match(/\/ebooks\/(\d+)\.opds/);
        if (!idMatch) continue;
        const titleMatch = entry.match(/<title>([^<]+)<\/title>/);
        const authorMatch = entry.match(/<author>\s*<name>([^<]+)<\/name>/);
        const decode = (value) =>
          value
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'");
        results.push({
          gutenbergId: Number(idMatch[1]),
          title: titleMatch ? decode(titleMatch[1]) : 'Untitled',
          author: authorMatch ? decode(authorMatch[1]) : 'Unknown',
        });
      }
      let nextStart = null;
      const nextMatch = xml.match(/<link rel="next"[^>]*href="([^"]+)"/);
      const startMatch = nextMatch?.[1].match(/start_index=(\d+)/);
      if (startMatch) nextStart = Number(startMatch[1]);
      return { results, nextStart };
    } catch (error) {
      return { error: String(error.message ?? error) };
    }
  });

  ipcMain.handle('catalog:add', (_event, result) => {
    const id = `g-${result.gutenbergId}`;
    const imported = readJson('imported.json', []);
    if (!imported.some((entry) => entry.id === id)) {
      imported.unshift({
        id,
        title: result.title,
        author: result.author,
        url: `https://www.gutenberg.org/ebooks/${result.gutenbergId}.epub.noimages`,
      });
      writeJson('imported.json', imported);
    }
    return getCatalog();
  });

  ipcMain.handle('cover:get', (_event, id) => getCover(id));

  ipcMain.handle('session:start', (_event, options) => startSession(options));
  ipcMain.handle('session:end', (_event, { passcode } = {}) => {
    if (!session) return { ok: true };
    const { passcodeHash } = getSettings();
    if (passcodeHash && hashPasscode(passcode ?? '') !== passcodeHash) {
      return { ok: false, error: 'Wrong passcode' };
    }
    return { ok: true, summary: stopSession(false) };
  });
  ipcMain.handle('session:status', () =>
    session
      ? {
          endsAt: session.endsAt,
          killCount: session.killCount,
          plannedMinutes: session.plannedMinutes,
          passcodeRequired: Boolean(getSettings().passcodeHash),
        }
      : null
  );

  // The renderer reports where the session started and how fast pages turn;
  // the speed is computed when the session ends, wherever that happens.
  ipcMain.handle('session:speed', (_event, payload = {}) => {
    if (!session) return false;
    if (session.startPercent === null && Number.isFinite(payload.startPercent)) {
      session.startPercent = payload.startPercent;
    }
    if (Number.isFinite(payload.totalWords)) session.totalWords = payload.totalWords;
    return true;
  });
  ipcMain.handle('session:position', (_event, payload = {}) => {
    if (session && Number.isFinite(payload.percent)) session.lastPercent = payload.percent;
    return true;
  });

  ipcMain.handle('settings:get', () => {
    const settings = getSettings();
    return {
      blockedApps: settings.blockedApps,
      duration: settings.duration,
      hasPasscode: Boolean(settings.passcodeHash),
      updateUrl: settings.updateUrl,
      strictMode: settings.strictMode,
      tags: settings.tags,
      goalMinutes: settings.goalMinutes,
      lockMessage: settings.lockMessage,
      reminderEnabled: settings.reminderEnabled,
    };
  });
  ipcMain.handle('settings:set', (_event, incoming) => {
    const current = getSettings();
    const next = {
      blockedApps: incoming.blockedApps ?? current.blockedApps,
      duration: incoming.duration ?? current.duration,
      updateUrl: incoming.updateUrl ?? current.updateUrl,
      strictMode: incoming.strictMode ?? current.strictMode,
      tags: incoming.tags ?? current.tags,
      goalMinutes: incoming.goalMinutes ?? current.goalMinutes,
      lockMessage: incoming.lockMessage ?? current.lockMessage,
      reminderEnabled: incoming.reminderEnabled ?? current.reminderEnabled,
      passcodeHash: current.passcodeHash,
    };

    // The passcode protects the lock, so changing or clearing it needs the
    // current one - otherwise it can be removed mid-session in one click.
    const changingPasscode =
      incoming.passcode === null ||
      (typeof incoming.passcode === 'string' && incoming.passcode.length > 0);
    if (changingPasscode && current.passcodeHash) {
      const supplied = String(incoming.currentPasscode ?? '');
      if (hashPasscode(supplied) !== current.passcodeHash) {
        return { ok: false, error: 'Enter your current passcode to change it' };
      }
    }

    if (incoming.passcode === null) next.passcodeHash = null;
    else if (typeof incoming.passcode === 'string' && incoming.passcode.length > 0) {
      next.passcodeHash = hashPasscode(incoming.passcode);
    }
    writeJson('settings.json', next);
    return { ok: true };
  });

  ipcMain.handle('dict:lookup', async (_event, word) => {
    const term = String(word || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z'-]/g, '');
    if (!term) return { error: 'No word selected' };
    try {
      const response = await net.fetch(
        `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(term)}`
      );
      if (!response.ok) return { error: `No definition found for "${term}"` };
      const entries = await response.json();
      const entry = entries[0];
      return {
        word: entry.word || term,
        phonetic: entry.phonetic || '',
        meanings: (entry.meanings || []).slice(0, 3).map((meaning) => ({
          partOfSpeech: meaning.partOfSpeech,
          definitions: (meaning.definitions || [])
            .slice(0, 2)
            .map((definition) => definition.definition),
        })),
      };
    } catch (error) {
      return { error: String(error.message ?? error) };
    }
  });

  ipcMain.handle('stats:get', () => readJson('stats.json', { sessions: [] }));
  ipcMain.handle('stats:clear', () => {
    writeJson('stats.json', { sessions: [] });
    return { ok: true };
  });
  ipcMain.handle('app:version', () => app.getVersion());
  ipcMain.handle('update:check', async () => {
    const { updateUrl } = getSettings();
    if (!updateUrl) return { error: 'No update feed configured in Settings' };
    try {
      const response = await net.fetch(updateUrl);
      if (!response.ok) return { error: `Update feed returned HTTP ${response.status}` };
      const feed = await response.json();
      return {
        current: app.getVersion(),
        latest: feed.version ?? 'unknown',
        url: feed.url ?? '',
        notes: feed.notes ?? '',
      };
    } catch (error) {
      return { error: String(error.message ?? error) };
    }
  });
  ipcMain.handle('update:open', (_event, url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url);
  });

  ipcMain.handle('window:quit', () => {
    forceQuit = true;
    stopSession(false);
    mainWindow?.close();
  });

  createWindow();

  // Re-arm a session that survived a crash or restart, and warm up the
  // own-process-tree lookup used by strict mode.
  getProtectedPids();
  restoreSession();

  // A daily nudge while Shelf runs (the mobile app schedules it with the OS).
  setInterval(checkReminder, 60_000);
  checkReminder();

  // Opt-in test automation lives in smoke.js so the shipped main process
  // does not carry hundreds of lines of test scripts.
  if (process.argv.some((arg) => arg.startsWith('--smoke'))) {
    require('./smoke').attachSmokeRuns({
      app,
      mainWindow,
      dataPath,
      writeJson,
      getBook,
      runningProcesses,
      startSession,
      stopSession,
      getSession: () => session,
    });
  }
});

app.on('window-all-closed', () => app.quit());
