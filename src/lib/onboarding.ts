/** The guided tour shown after every install and every update. */

export type TourStep = { kicker: string; title: string; body: string };

export const TOUR_STEPS: TourStep[] = [
  {
    kicker: 'YOUR SHELF',
    title: 'Pick a book',
    body: 'Classics come bundled, and your own EPUBs, PDFs and text files sit right beside them. Your place in each book is saved automatically.',
  },
  {
    kicker: 'FOCUS SESSIONS',
    title: 'Choose a length, tap Focus',
    body: 'A session keeps you in the book until the timer ends. Leaving the app pauses it and counts as a break - the stats remember.',
  },
  {
    kicker: 'THE LOCK',
    title: 'Other apps get closed',
    body: 'With the lock on, distracting apps are shut while a session runs. On Android enable the Shelf focus lock once; on iPhone use Guided Access.',
  },
  {
    kicker: 'LISTEN',
    title: 'Let Shelf read to you',
    body: 'Tap Listen in any book for a natural voice that breathes and pauses, with each word highlighted as it is spoken. The voice downloads once and works offline.',
  },
  {
    kicker: 'NOTES',
    title: 'Keep what matters',
    body: 'Highlight a passage or save a word while reading - everything you keep is gathered in the Notes tab, ready to revisit or remove.',
  },
  {
    kicker: 'STATS & BACKUP',
    title: 'Watch the habit grow',
    body: 'Streaks, weekly charts and per-book time live in Stats. Back up your shelf, positions and notes any time from Settings.',
  },
];

/**
 * The tour is keyed by app version rather than a one-time flag: a new user
 * gets it on install, and an existing user gets it again after an update
 * that may have changed how the app works.
 */
export function shouldShowTour(seenVersion: string | null, currentVersion: string): boolean {
  return seenVersion !== currentVersion;
}
