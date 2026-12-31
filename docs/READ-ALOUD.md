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
- **Breaths** come at a pause after about 26 words, or 16 before a long sentence
  (`planChunks`). They are generated: the model's own `<breath>` tag was
  unreliable in tests (silent, or a loud "uh"). `makeBreath` shapes noise with
  filters measured from the clean breaths of each voice.

## Highlighting

The sentence is exact. The model gives no word times, so `timeWords` estimates
them from word length and the silences in the audio. Against the Windows speech
recogniser (488 words, 4 voices) the median error was 63 ms, 90% were within
157 ms, and the worst was 0.38 s, after removing each clip's constant offset.

## Where the code is

| Part | Mobile | Desktop |
| --- | --- | --- |
| Text planning, breaths, timing, player | `src/lib/narration.ts` (**source**) | `desktop/narration/core.js` (generated) |
| Finding and highlighting text in a page | `src/lib/narrationPageSource.ts` (generated) | `desktop/renderer/narrationPage.js` (**source**) |
| Voice download and synthesis | `src/lib/voice.ts` | `desktop/narration/voice.js`, `worker.js` |
| Player UI | `NarrationBar.tsx`, `useNarration.ts` | `desktop/renderer/narration.js` |

After editing a **source** file run `npm run sync:narration`.
`tests/narrationSync.test.ts` fails when a copy is stale.
