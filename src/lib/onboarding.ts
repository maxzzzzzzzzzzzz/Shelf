/** The guided tour shown after every install and every update. */

export type TourStep = { kicker: string; title: string; body: string };

export const TOUR_STEPS: TourStep[] = [
  {
    kicker: 'YOUR SHELF',
    title: 'Tap a cover',
    body: 'The book you are reading waits at the top. Tap any cover to open it, or hold it for more. Classics come bundled, and your own EPUBs, PDFs and text files sit right beside them. Your place in each book is saved automatically.',
  },
  {
    kicker: 'FOCUS SESSIONS',
    title: 'Tap Focus, choose a length',
    body: 'A session opens with one breath, then shows only the page. Tap the line at the top for the controls. Leaving the app pauses it and counts as a break - the stats remember.',
  },
  {
    kicker: 'THE LOCK',
    title: 'Other apps get closed',
    body: 'With the lock on, distracting apps are shut while a session runs. On Android enable the Shelf focus lock once; on iPhone use Guided Access.',
  },
  {
    kicker: 'LISTEN',
    title: 'Let Shelf read to you',
    body: 'Tap Listen in any book for a natural voice that pauses where a reader would, with each word highlighted as it is spoken. Set a sleep timer and drift off. The voice downloads once and works offline.',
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
