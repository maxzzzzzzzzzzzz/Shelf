# Read aloud

## The voice

Supertonic 3 by Supertone, run on the device with ONNX Runtime. Both apps
download the same 16 files (401 MB) from a pinned revision of
`supertone-oss-archive/supertonic-3` on Hugging Face and check each SHA-256.
The list lives in `src/lib/narration.ts`. The maker has archived the model:
expect no updates, and mirror the files if the download must keep working.

**Licence.** The weights are under the BigScience Open RAIL-M licence, linked
from the download panel. It has two duties for Shelf:

- Users must be held to its use restrictions (Attachment A). The download panel
  says that downloading accepts them. Keep that line, and repeat it in any terms
  you publish.
- Generated speech must be recognisable as such. The player says "AI voice".
  Keep that too.

This is a summary, not legal advice. Read the licence before a store release.

## Sounding human

- **Pauses** follow the punctuation, with a little variation
  (`pauseAfter`).

## Highlighting

The sentence is exact. The model gives no word times, so `timeWords` estimates
them from word length and the silences in the audio. Against the Windows speech
recogniser (488 words, 4 voices) the median error was 63 ms, 90% were within
157 ms, and the worst was 0.38 s, after removing each clip's constant offset.

## The listening screen

It lies over the reader, which keeps highlighting and turning pages underneath.
`Narrator` reports the spoken word with the lines around it (`onText`). It also
runs the sleep timer, which counts listening time only, fades the last 20
seconds and stops between two sentences. The voice names are Shelf's own.

## In the background (mobile)

- One player speaks all clips, because the lock screen belongs to one player.
  `expo-audio` offers a single player only play and pause there.
- `enableBackgroundPlayback` in `app.json` adds Android's media playback
  foreground service, which must be declared in the Play Console (text in
  `PLAY-PERMISSIONS-JUSTIFICATION.md`), and iOS background audio.
- During a focus session the voice still stops when the app is left.
- **Untested on a phone.** An EPUB's next chapter is laid out by the WebView,
  which Android slows down with the screen off, so the voice may wait there
  until the phone is unlocked.

## Where the code is

| Part | Mobile | Desktop |
| --- | --- | --- |
| Text planning, timing, player | `src/lib/narration.ts` (**source**) | `desktop/narration/core.js` (generated) |
| Finding and highlighting text in a page | `src/lib/narrationPageSource.ts` (generated) | `desktop/renderer/narrationPage.js` (**source**) |
| Voice download and synthesis | `src/lib/voice.ts` | `desktop/narration/voice.js`, `worker.js` |
| Player bar, audio, lock screen | `NarrationBar.tsx`, `useNarration.ts` | `desktop/renderer/narration.js` |
| Listening screen | `ListenScreen.tsx`, `PlayerIcons.tsx` | `desktop/renderer/listen.js` |

After editing a **source** file run `npm run sync:narration`.
`tests/narrationSync.test.ts` fails when a copy is stale.
