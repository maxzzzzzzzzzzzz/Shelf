# Shelf

A focus reader: lock yourself into a book for a set time and keep score of every
distraction.

Shelf runs as a **mobile app** (Expo / React Native, Android + iOS, web preview)
and as a **Windows desktop app** (Electron). Both share the same idea: pick a
book, start a focus session, and the app keeps you there while it counts the
times you left.

[![Watch the Shelf film](docs/screenshots/hero.jpg)](https://github.com/maxzzzzzzzzzzzz/Shelf/releases/download/v0.5.0/Shelf-film.mp4)

**[Watch the film](https://github.com/maxzzzzzzzzzzzz/Shelf/releases/download/v0.5.0/Shelf-film.mp4)** (54 seconds, with sound) ·
**[Download for Windows and Android](https://github.com/maxzzzzzzzzzzzz/Shelf/releases/latest)**

![The home screen: the current book on top, a shelf of covers below](docs/screenshots/home.jpg)

![The listening screen on a computer and a phone](docs/screenshots/listening.jpg)

![Text and page settings, with sepia and night pages](docs/screenshots/reading.jpg)

![A focus session: one breath at the start, a quiet summary at the end](docs/screenshots/focus.jpg)

![Reading stats, shown with sample data](docs/screenshots/stats.jpg)

## What it does

### Shelf and library

- A curated starter shelf of public-domain classics, bundled offline.
- Import your own books: **EPUB**, **PDF**, **TXT** and **Markdown**.
- Discover more: search **Project Gutenberg** or the **Internet Archive** and
  download straight onto the shelf (PDF editions open in the built-in reader).
- Cover art extracted from EPUBs, per-book progress, a search field and
  rename/delete for imported books (deleting also removes the book file, cover,
  progress and saved notes).
- **Collections**: tag any book - curated or imported - with labels like
  "Classics", "Philosophy" or your own "Summer Reading List", and filter the
  shelf by tag. A collection exists while at least one book carries its tag.

### Reader

- EPUB rendering with epub.js inside a WebView, PDF with pdf.js (lazy pages),
  plain text natively.
- Tap left/right to turn pages, and an **Aa** button for text size, typeface
  (Literata, Figtree or the book's own), line spacing, margins and paper (paper,
  sepia, night, or following the app). Changes keep your place and apply to every
  book; PDFs keep their own layout.
- **Search within a book** - full-text search for EPUB (Search tab in the reader panel), PDF (search overlay) and TXT (search bar), and jump straight to the match.
- Select a passage to **highlight** it (with instant undo), **define** a word, or
  **save** it to your words list. A panel keeps Contents, Bookmarks, Highlights
  and Words per book.
- Reading position and percentage are saved per book; highlights and words are
  gathered across all books in the **Notes** tab.
- The dictionary merges every sense Wiktionary returns, labelled by part of
  speech - the common meaning is not hidden behind an archaic one.

### Read aloud

- **Listen** in any EPUB, PDF or text file: a natural AI voice reads from the
  page you are on, highlights the sentence and the word being spoken, and turns
  the pages. Turn a page yourself and it carries on from there.
- It pauses at commas, sentences and paragraphs. Ten voices you can try first, six speeds.
- The **listening screen** shows the cover in its own light and moves the text
  with the voice. **Back to the page** returns to the highlighted book; Shelf
  remembers which of the two you prefer.
- A **sleep timer** (10 to 60 minutes, or the end of the chapter) lets the voice
  sink and stops at the end of a sentence. Media keys work on desktop; on phones
  the lock screen shows play and pause, except during a focus session, when
  leaving the app pauses the voice.
- Runs on the device. The voice is one 401 MB download, then works offline; book
  text is never sent anywhere. Needs a development or store build on mobile (not
  Expo Go, not the web preview). How it works: `docs/READ-ALOUD.md`.

### Focus sessions

- **A quiet beginning**: one slow breath while the lights dim (you can skip it).
- **Only the page**: every control steps out of sight. On desktop, move the
  mouse to the top or bottom edge to call them back; on a phone, tap the small
  line above the page.
- **A look back**: minutes read, pages turned (EPUB), and the last line you
  highlighted. Also when you end early, after at least a minute.
- 15/25/45/60 minute presets or any custom length (1-180 minutes).
- Leaving the app pauses the clock and counts as one interruption; coming back
  resumes exactly where you were.
- A running session survives being backgrounded, killed or restarted: the app
  reopens straight into the session with the time that is actually left.
- A **daily reading goal** counter at the top of the shelf, plus an optional daily
  reminder notification at 8 pm.

### The lock

- **Android** (dev build): an Accessibility service closes distracting apps
  while a session runs. Two modes: **strict hardcore** (everything blocked except
  Shelf, the launcher, system essentials and your keep-list) or **blocklist**.
  The system Settings app can never be kept - it is where the service is turned
  off. A commitment passcode protects ending a session early and changing the
  lock, and your own **lock message** is shown when you try to leave a session
  (and echoed as a toast when the lock closes an app). See
  `docs/ANDROID-SETUP.md`.
- **iOS**: Guided Access guidance for now; a real Screen Time lock needs the
  Family Controls entitlement. See `docs/APPLE-SETUP.md`.
- **Windows desktop**: blocked apps are force-closed during a session, in
  strict mode every windowed app that isn't allowlisted.

### Stats

- Minutes read, day streak, sessions finished, breaks taken.
- **Reading speed**: average words per minute from exact word counts (EPUB spine text, PDF text layer, text files), a speed trend chart, improvement versus earlier sessions, and the estimated time left in the book you are currently reading.
- Last-7-days chart, per-book reading time, recent session history.
- Export the history as JSON or clear it.

### Predictions

- The shelf shows **"~N days to finish <book>"** at your speed and daily pace.
- **Today's target adjusts to stay on track**: falling behind raises the suggested minutes ("read 45 min today"), meeting it lowers them.
- All of it is plain math in `src/lib/speed.ts`, unit-tested.

### Settings, backup and onboarding

- Theme preference (System / Light / Dark), text and page settings, gentle
  vibration on phones, daily goal,
  reminder toggle.
- **Back up / restore reading data**: shelf metadata, reading positions,
  session history and every highlight, word and bookmark - restored by merging,
  never overwriting newer data. Book files themselves stay in the library.
- A guided tour that appears on first install **and after every update**
  (keyed by app version), replayable from Settings.

## Run it

```bash
npm install
npx expo start
```

Scan the QR code with **Expo Go** on your phone, or press `w` for the browser
preview. Some things (the Android hard lock, notifications in a dev client)
need a development build - see `docs/ANDROID-SETUP.md`.

## Desktop app (Windows)

`desktop/` is a real Electron app with an NSIS installer - no browser involved.

```bash
cd desktop
npm install
npm start                 # run in development
npm run smoke             # headless-ish smoke test (exit code 1 on a broken window)
npx electron . --test-profile --smoke-narration   # read-aloud test (needs the voice)
npx electron . --test-profile --smoke-listen      # listening screen test (needs the voice)
npx electron-builder --win nsis   # build "Shelf Setup <version>.exe"
```

The installer lands in `desktop/dist/`. Settings live in `%APPDATA%\Shelf\`.
A running focus session is persisted to disk and re-armed if the app restarts,
and strict mode never kills its own process tree. The desktop app mirrors the
mobile feature set (shelf search, collections, notes library, weekly and
per-book stats, reading speed, backup/restore, in-book search and the guided
tour); the remaining gaps are tracked in `docs/DESKTOP-PARITY.md`.

## Quality

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # expo lint
npm test            # node --test on tests/*.test.ts (137 tests)
npm run check       # all three
npx expo-doctor     # dependency/config health
```

The tests cover the pure logic - streak and stats math, session timing,
backup parsing/merging, dictionary sense collection, OPDS parsing, format
detection, concurrency, HTML escaping, read-aloud planning and timing, and
reader defaults - so they run in plain
Node with no emulator.

CI (`.github/workflows/ci.yml`) runs typecheck, lint and tests on Ubuntu, and
the desktop smoke test on Windows.

## Project layout

```
src/
  app/                     # Expo Router routes
    _layout.tsx            # root stack
    (tabs)/_layout.tsx     # bottom tabs: Shelf / Notes / Stats
    (tabs)/index.tsx       # current book, shelf, focus session setup, book menu
    (tabs)/notes.tsx       # highlights and saved words across all books
    (tabs)/stats.tsx       # streak, charts, per-book totals, history actions
    reader/[id].tsx        # reader + focus-session engine (timer, lock, passcode)
    discover.tsx           # catalog search
    browse.tsx             # in-app catalog browser
    lock-settings.tsx      # lock mode, keep/block lists, passcode
    settings.tsx           # theme, font, goal, reminder, backup, tour
  components/              # reader views (EPUB/PDF/text, native + web),
                           # download ring, tab icons, onboarding tour
  content/catalog.ts       # curated starter catalog
  lib/
    library.ts             # book files, imports, downloads, covers, delete/rename
    storage.ts             # AsyncStorage keys and persistence
    readerState.ts         # per-book highlights/bookmarks/words storage
    readerHtml.ts          # EPUB bridge page (epub.js, panels, annotations)
    pdfHtml.ts             # PDF bridge page (pdf.js)
    session.ts             # pure session math (hint parsing, countdown, clock)
    stats.ts               # pure stats helpers (streak, per-day, per-book)
    backup.ts              # create/restore backups (IO)
    backupFormat.ts        # pure backup parsing and item-level merging
    lock.ts / lockRules.ts # lock settings + pure keep-list rules
    blocker.ts             # bridge to the Android focus-lock module
    reminders.ts(.web)     # daily local notification
    dictionary.ts          # Wiktionary lookup + sense collection
    narration.ts           # read-aloud core: sentences, timing, player
    narrationPageSource.ts # generated: finds and highlights text in the page
    voice.ts(.web)         # voice download + on-device speech
    useNarration.ts        # read-aloud state for the reader screen
    onboarding.ts          # tour steps, version-keyed show rule
    reading.ts             # shared font-scale clamp
    shelfCore.ts           # logic both apps share: shelf, focus ritual, page look, icons
    theme.tsx              # light/dark palettes + preference
    opds.ts / gutenberg.ts / archive.ts / catalog.ts  # catalog sources
    format.ts / async.ts / types.ts                    # small shared helpers
modules/
  blocker/                 # local Expo module (Android Accessibility service)
desktop/                   # Electron app: main process, renderer, smoke tests
assets/                    # icons, bundled books, vendored reader engines
docs/                      # setup, store, privacy, reader-engine and signing docs
tests/                     # node --test suite for the pure logic
tools/                     # icon generation, read-aloud code sync
```

## Docs

- `docs/ANDROID-SETUP.md` - dev build, enabling the focus lock, lock modes.
- `docs/APPLE-SETUP.md` - Apple account, builds, the Screen Time entitlement.
- `docs/PLAY-STORE-LISTING.md` / `docs/PRIVACY-POLICY.md` /
  `docs/PLAY-PERMISSIONS-JUSTIFICATION.md` - Play Store material.
- `docs/WINDOWS-SIGNING.md` - signing the desktop installer.
- `docs/DESKTOP-PARITY.md` - feature parity between the mobile and desktop apps
  (and the rule that keeps them from drifting).
- Typefaces: [Literata](https://github.com/googlefonts/literata) and
  [Figtree](https://github.com/erikdkennedy/figtree), both under the SIL Open Font
  License; the licence texts ship next to the files in `assets/fonts` and
  `desktop/renderer/fonts`.
- `docs/READ-ALOUD.md` - the voice, its licence, and how highlighting works.
- `docs/READER-ENGINES.md` / `docs/READER-PORT.md` - vendored reader engines and
  the mobile/desktop port checklist.

## Team

- **Skyline Rapido** ([@ozonerepublic74d77777](https://github.com/ozonerepublic74d77777)) — Co-founder & contributor

## Roadmap

1. **iOS lock** - Screen Time APIs (`FamilyControls`, `ManagedSettings`,
   `DeviceActivity`) once the Family Controls entitlement is approved.
2. **Release pipeline** - `expo-updates` wired to `runtimeVersion`, signed
   desktop installer, store submissions.
3. **More polish** - per-book session detail, reading reminders at a time you
   choose, and full-file backups (including the book binaries).
