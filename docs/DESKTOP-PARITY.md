# Desktop parity: keeping the two apps in step

Shelf ships as **two separate apps** that implement the same product:

- **Mobile** - the Expo / React Native app in `src/` (Android, iOS, web preview).
- **Desktop** - the Electron app in `desktop/` (Windows).

They share no UI code: the mobile app is React Native, the desktop app is plain
HTML/CSS/JS in `desktop/renderer/` on top of an Electron main process. That
means every feature has to be built twice, and it is easy for one to get a
feature (or a bug fix) that the other never receives. That is exactly what
happened here before this document existed: the desktop app had fallen behind
on collections, notes, search, speed stats, backup and the guided tour.

## The rule

**A behaviour change is not done until both apps agree, or this table says
why not.**

- When you add or change a feature in one app, either port it to the other in
  the same change, or add/update a row here marking it as missing.
- Bug fixes count: a fix that only lands on one platform is half a fix.
- If both apps share a data format (backup JSON, session records), keep the
  shapes documented and compatible - or say explicitly that they are not.
- Pure logic should live in a module both sides can test: on mobile
  `src/lib/*.ts` with `tests/*.test.ts`; on desktop, `desktop/smoke.js` runs the
  Electron smoke checks in CI.

## Current parity

✅ = present, ⚠️ = partial, ❌ = missing.

| Feature | Mobile | Desktop |
| --- | --- | --- |
| Shelf with bundled + imported books | ✅ | ✅ |
| Cover art from EPUBs | ✅ | ✅ |
| Home screen around the current book, with time left | ✅ | ✅ |
| Book-opening animation (off with reduced motion) | ⚠️ built, checked in a browser only | ✅ |
| Catalog search / Find books | ✅ | ✅ |
| In-app catalog browser | ✅ | ✅ |
| Shelf search | ✅ | ✅ |
| Collections / tags + filter | ✅ | ✅ |
| Rename / delete imported books | ✅ | ✅ |
| EPUB reader | ✅ | ✅ |
| Page-turn animation (off with reduced motion) | ⚠️ built, checked in a browser only | ✅ |
| Chapters start on a new page | ⚠️ built, checked in a browser only | ✅ |
| PDF and TXT readers | ✅ | ✅ |
| Read aloud with word highlighting | ⚠️ built, not yet run on a phone; no web | ✅ |
| Listening screen: moving text, sleep timer, voice previews | ⚠️ built, checked in a browser with a stand-in voice; no chapter name | ✅ |
| Lock screen / media keys | ⚠️ play and pause only, not yet run on a phone | ✅ play, pause, previous and next sentence |
| Reading aloud with the screen off | ⚠️ built, not yet run on a phone; an EPUB may wait at the end of a chapter | ✅ (minimised window) |
| Text size, typeface, spacing, margins, paper | ✅ (only the size is in backups) | ✅ (not in backups) |
| Vibration on page turns and finished sessions | ✅ | ➖ (no motor) |
| In-book search | ✅ EPUB, PDF, TXT | ✅ EPUB, PDF, TXT |
| Position tracking / resume | ✅ EPUB, PDF, TXT | ✅ EPUB, PDF, TXT |
| Highlights (+ undo, highlights tab) | ✅ | ✅ |
| Bookmarks | ✅ | ✅ |
| Saved words + dictionary | ✅ | ✅ |
| Notes library across books | ✅ | ✅ |
| Focus sessions | ✅ | ✅ |
| Focus ritual: opening breath, bare page, closing summary | ✅ (tap the line above the page for the controls; always shown with a screen reader) | ✅ (move the mouse to the top or bottom edge; Tab also works) |
| Breaks in the closing summary | ✅ | ➖ (desktop does not pause sessions, so there are none) |
| Custom session length | ✅ | ✅ |
| Session survives a restart | ✅ | ✅ |
| Hard app lock | ✅ Android only (accessibility) | ✅ (process killer) |
| Lock message | ✅ incl. native toast on Android | ✅ end dialog + kill toast |
| Commitment passcode | ✅ | ✅ |
| Daily goal | ✅ | ✅ |
| Daily reminder | ✅ OS-scheduled | ⚠️ only while the app runs |
| Stats dashboard (streak, week, per book) | ✅ | ✅ |
| Reading speed / WPM / time to finish | ✅ EPUB, PDF, TXT | ✅ EPUB, PDF, TXT |
| Backup / restore | ✅ | ✅ (shared format) |
| Onboarding tour (per app version) | ✅ | ✅ |

## Known structural differences

These are gaps that need real work, not a small port:

1. **Reminders**: the mobile app schedules them with the OS, so they fire with
   the app closed. The desktop app can only notify while it is running (or it
   would need a background service / scheduled task).
2. **Book files are not part of any backup**: both apps back up metadata,
   positions, history and notes only. A restored imported book needs its file
   re-imported.
3. **Different implementations of the same reader**: the two apps share the
   epub.js and pdf.js engines but not the wrapper code. A fix in one wrapper
   (e.g. page-turn serialization) has to be mirrored by hand in the other.
   Read aloud is the exception: its logic is written once and copied by
   `npm run sync:narration` (see `READ-ALOUD.md`). So are page turns and chapter
   starts (`desktop/renderer/pageTurn.js`), the home screen's
   rules and the flight geometry (`src/lib/shelfCore.ts`); the animation
   itself is written twice (`src/components/BookFlight.tsx` and
   `desktop/renderer/flight.js`), so keep its timings equal.

## Shared backup format

Both apps read and write the same envelope:

```json
{
  "app": "shelf",
  "version": 1,
  "exportedAt": 0,
  "fontScale": 100,
  "imported": [ { "id": "...", "title": "...", "author": "...", "format": "epub", "source": {} } ],
  "progress": { "<bookId>": { "location": "...", "percent": 0.5, "updatedAt": 0, "chapterWords": null } },
  "sessions": [ { "id": "...", "bookId": "...", "plannedMinutes": 25, "secondsRead": 600, "interruptions": 1, "completed": true, "endedAt": 0 } ],
  "readerStates": { "<bookId>": { "bookmarks": [], "highlights": [], "vocab": [] } },
  "desktop": { "settings": {} }
}
```

`desktop` is optional and ignored by the mobile app. The desktop app also
still accepts its older `app: "shelf-desktop"` files.
