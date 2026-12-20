# Vendored reader engines

The EPUB and PDF readers run inside a WebView (mobile) or an iframe (web).
Those documents are plain classic scripts, not bundled modules, so the engines
are vendored as text assets instead of being imported from npm.

| Engine | Version | Mobile asset | Desktop asset |
| --- | --- | --- | --- |
| epub.js | 0.3.93 | `assets/reader/epub.min.js.txt` | `desktop/assets/epub.min.js` |
| JSZip | 3.10.2 | `assets/reader/jszip.min.js.txt` | `desktop/assets/jszip.min.js` |
| pdf.js | 3.11.174 | `assets/reader/pdf.min.js.txt` + `pdf.worker.min.js.txt` | n/a (desktop uses a `<webview>` PDF frame) |

The `.txt` extension is deliberate: Metro treats `.js` files as source, so the
engines are stored as assets and read as text before being injected into the
reader document.

## Dependency policy

`epubjs` and `pdfjs-dist` are **not** dependencies. Nothing imports them; adding
them back would create a second source of truth next to the vendored files.

`expo-constants` and `expo-linking` stay in `package.json` even though no app
code imports them directly: `expo-router` declares them as native peer
dependencies, and Expo requires those to be installed at the top level
(`npx expo-doctor` flags them otherwise).

## Upgrading an engine

1. Download the exact release of the engine (and, for pdf.js, the matching
   worker - engine and worker versions must match).
2. Keep the upstream license header intact.
3. Replace the asset(s) above and update the version table.
4. Run `npm run check` and open a real EPUB and PDF on a device or emulator.
   The reader bridge (`src/lib/readerHtml.ts`, `src/lib/pdfHtml.ts`) is written
   against these versions; check the engine's changelog for renamed APIs.
5. For the desktop reader, keep `desktop/renderer/app.js` in sync - see
   `READER-PORT.md`.
