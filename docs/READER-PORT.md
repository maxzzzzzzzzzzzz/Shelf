# Reader port: mobile <-> desktop

There are two EPUB reader implementations:

- **Mobile/web**: `src/lib/readerHtml.ts` (the injected document) +
  `src/components/EpubReader.tsx` / `EpubReader.web.tsx` (the bridge).
- **Desktop**: `desktop/renderer/app.js` (plain browser JS in the Electron
  renderer).

The desktop side is a **port** of the mobile reader, not a shared package. They
render the same book with the same engine but have separate state storage and
chrome. A change to reading behavior should be made on both sides, or this
checklist should be updated to say why not.

## Compatibility checklist

| Behavior | Mobile/web | Desktop |
| --- | --- | --- |
| EPUB engine | epub.js in WebView/iframe | epub.js in renderer |
| Book bytes | base64 passed into the document | base64 over IPC |
| Paginated flow, single spread | yes | yes |
| Tap left/right page zones | yes | yes |
| Font size controls | `A-`/`A+`, persisted | yes |
| Theme | `Palette` paper/ink (light + dark) | renderer theme |
| Table of contents | side panel | side panel |
| Bookmarks | yes, stored in `ReaderBookState` | yes |
| Highlights | yes | yes |
| Saved words | yes | yes |
| Dictionary lookup | `src/lib/dictionary.ts`, used by native + web readers | `dict:lookup` IPC in `desktop/main.js` |
| Reader state storage | AsyncStorage (`shelf:reader:<id>`) | JSON files in `%APPDATA%\\Shelf` |
| Page-flip animation | yes | yes |
| Read aloud | `narration.ts` + `useNarration.ts` | same core, `renderer/narration.js` |
| PDF | pdf.js in WebView (`pdfHtml.ts`) | PDF frame |
| TXT/Markdown | `TextReader.tsx` | renderer text view |
| Accessibility labels | nav arrows, panel buttons, app chrome | app chrome (partial) |

## Known duplication

- The dictionary request/response shape exists three times: native reader,
  web reader (now both use `src/lib/dictionary.ts`) and the desktop IPC
  handler. Keep the result shape (`word`, `phonetic`, `meanings`,
  `error`) identical.
- Panel chrome (tabs, rows, empty states) is implemented twice: in the
  template string in `readerHtml.ts` and in `app.js`.
- Bookmark/vocabulary panels already differ in layout between the two.

A shared "reader core" package would remove this duplication, but it requires
the desktop renderer to adopt a bundler and the mobile reader to consume a
package instead of a template string. Until then, this document is the contract.
