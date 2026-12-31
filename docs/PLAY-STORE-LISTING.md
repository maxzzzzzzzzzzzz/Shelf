# Google Play listing - preparation notes

## Store listing fields

- **App name**: Shelf - Focus Reader (check availability; "Shelf" alone is likely taken)
- **Short description** (max 80 chars):
  `Lock distracting apps, read books, keep your streak. Stay on the page.`
- **Full description** (draft):

  > Shelf is a focus reader for people who open a book and end up scrolling.
  >
  > Start a reading session and Shelf locks you in: on Android it closes the
  > apps you chose (or every app except the ones you keep) until the timer
  > ends. Leaving the app pauses the session and counts as a break.
  >
  > - Focus sessions from 15 to 60 minutes with a strict "hardcore" mode
  > - EPUB, PDF and TXT/Markdown reading with bookmarks, highlights and a
  >   vocabulary list
  > - Read aloud: a natural AI voice, on your device, with each word
  >   highlighted as it is spoken, a listening screen and a sleep timer
  > - Built-in dictionary - look words up without leaving the page
  > - Paper-flip page turns, table of contents, dark mode
  > - Find and download free public-domain classics from Project Gutenberg
  > - Reading stats: minutes, streak, sessions finished, breaks taken
  >
  > Your data never leaves your phone. No accounts. No ads. No tracking.

- **Category**: Books & Reference (or Health & Fitness - digital wellbeing)
- **Content rating**: Everyone (answer the questionnaire honestly)
- **Contact email**: yours
- **Privacy policy URL**: publish `docs/PRIVACY-POLICY.md` somewhere public

## Graphic assets

- App icon 512x512 PNG - already generated (`assets/icon.png` is 1024, downscale)
- Feature graphic 1024x500
- At least 2 phone screenshots (Shelf, Reader, Lock-in screen are good picks)

## Data safety form answers

- Data collected: **none**
- Data shared: **none**
- Data stored on device only: yes
- Security practices: data is not transmitted; no deletion request flow needed
  because nothing is collected

## Release checklist

1. `npx eas-cli build --profile production --platform android` (produces an AAB)
2. Create the app in Play Console, complete listing + declarations
3. Upload to the **internal testing** track first
4. New personal developer accounts must run a **closed test with at least 12
   testers for 14 days** before production access is granted - plan for this
5. Fix what testers report, then promote to production

## Permission declarations

See `docs/PLAY-PERMISSIONS-JUSTIFICATION.md` for the texts to paste into the
Accessibility, package-visibility and foreground-service declaration forms.
