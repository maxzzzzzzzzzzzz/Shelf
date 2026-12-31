/**
 * What the home screen shows and how a book flies open: the parts both apps
 * must agree on. Copied to desktop/renderer/shelfCore.js by `npm run sync:narration`;
 * keep it free of imports.
 */

/** Used until the reader's own speed has been measured. */
export const TYPICAL_WPM = 230;
const FINISHED = 0.99;

export type ReadingProgress = {
  percent: number;
  updatedAt?: number;
  /** Words from the reading position to the end of the chapter. */
  chapterWords?: number | null;
};

type ProgressById = Record<string, ReadingProgress | null | undefined>;

export const isFinished = (progress: ReadingProgress | null | undefined): boolean =>
  (progress?.percent ?? 0) >= FINISHED;

/** The book in hand: the one read last that is not finished. */
export function currentBookId(progress: ProgressById, ids: string[]): string | null {
  let best: string | null = null;
  let bestTime = -1;
  for (const id of ids) {
    const entry = progress[id];
    // The very first page has 0 percent but does have a time.
    if (!entry || isFinished(entry) || (!(entry.percent > 0) && !entry.updatedAt)) continue;
    const time = entry.updatedAt ?? 0;
    if (time > bestTime) {
      best = id;
      bestTime = time;
    }
  }
  return best;
}

/** "95 min" / "2 h 5 min" */
export function formatMinutes(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (!hours) return `${total} min`;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** The one line under the title of the book in hand. */
export function timeLeft(
  progress: ReadingProgress,
  totalWords: number,
  wpm: number | null
): string {
  const speed = wpm && wpm > 0 ? wpm : TYPICAL_WPM;
  const about = (words: number) => `About ${formatMinutes(Math.max(1, words / speed))}`;
  if (progress.chapterWords && progress.chapterWords > 0) {
    return `${about(progress.chapterWords)} left in this chapter`;
  }
  if (totalWords > 0) {
    return `${about((1 - progress.percent) * totalWords)} left in the book`;
  }
  return `${Math.round(progress.percent * 100)}% read`;
}

export type Rect = { x: number; y: number; width: number; height: number };

/**
 * Stops of the opening animation. The book is laid out at its size in the
 * middle of the screen (sharp where it is seen best) and hinged on its left
 * edge: every stop places that edge and scales from it.
 */
export function flightPath(from: Rect, view: { width: number; height: number }) {
  const lift = Math.min((0.72 * view.height) / from.height, (0.6 * view.width) / from.width);
  const width = from.width * lift;
  const height = from.height * lift;
  const top = (view.height - height) / 2;
  return {
    width,
    height,
    shelf: { x: from.x, y: from.y + from.height / 2 - height / 2, scale: 1 / lift },
    centre: { x: (view.width - width) / 2, y: top, scale: 1 },
    open: {
      x: 0,
      y: top,
      scale: view.height / height,
      pageScaleX: view.width / width,
      pageScaleY: view.height / height,
    },
  };
}

// ---------------------------------------------------------------------------
// The focus ritual
// ---------------------------------------------------------------------------

/** One breath as the lights dim, in milliseconds. */
export const BREATH = { dim: 900, inhale: 4000, exhale: 4500, lift: 900 };
/** A session ended sooner than this has nothing to look back on. */
export const SUMMARY_SECONDS = 60;

/** Counts the pages turned to: going back over the same ones adds nothing. */
export function createPageCounter() {
  const seen = new Set<string>();
  let redrawn = 0;
  return {
    /** `turned` is false when the same page was only laid out anew. */
    visit(place: string, turned = true): void {
      if (!turned && seen.size && !seen.has(place)) redrawn += 1;
      seen.add(place);
    },
    turned: (): number => Math.max(0, seen.size - 1 - redrawn),
  };
}

/** What the page shows around the text during a session: nothing, or the controls. */
export type FocusRoom = 'quiet' | 'controls';

type TimedHighlight = { text: string; at?: number };

/** The line kept last during the session, if any. */
export function sessionHighlight(highlights: TimedHighlight[], since: number): string | null {
  const kept = highlights.filter((entry) => entry.text.trim() && (entry.at ?? 0) >= since);
  if (!kept.length) return null;
  const text = kept[kept.length - 1].text.replace(/\s+/g, ' ').trim();
  // Highlights are stored up to 200 characters: do not end inside a word.
  return text.length < 195 ? text : `${text.slice(0, text.lastIndexOf(' '))}…`;
}

const counted = (count: number, one: string, many: string) =>
  `${count.toLocaleString('en')} ${count === 1 ? one : many}`;

/** What the end of a session says. Only what is known is mentioned. */
export function sessionSummary(session: {
  seconds: number;
  pages?: number;
  words?: number;
  /** Times the reader left the app (mobile only). */
  breaks?: number;
  /** Times another app was closed. */
  blocked?: number;
  highlight?: string | null;
}): { title: string; facts: string[]; quote: string | null } {
  const minutes = Math.max(1, Math.round(session.seconds / 60));
  const facts: string[] = [];
  if (session.pages) facts.push(counted(session.pages, 'page turned', 'pages turned'));
  if (session.words) facts.push(counted(session.words, 'word', 'words'));
  if (session.breaks === 0) facts.push('no breaks');
  else if (session.breaks) facts.push(counted(session.breaks, 'break', 'breaks'));
  if (session.blocked) facts.push(counted(session.blocked, 'distraction kept away', 'distractions kept away'));
  return {
    title: minutes === 1 ? 'One quiet minute' : `${minutes} quiet minutes`,
    facts,
    quote: session.highlight ?? null,
  };
}

// ---------------------------------------------------------------------------
// The page: type, spacing, margins and paper
// ---------------------------------------------------------------------------

export type ReadingStyle = {
  /** Percent, see reading.ts. */
  size: number;
  font: 'literata' | 'figtree' | 'book';
  spacing: 'close' | 'normal' | 'airy';
  margins: 'narrow' | 'normal' | 'wide';
  paper: 'auto' | 'paper' | 'sepia' | 'night';
};

export const DEFAULT_READING: ReadingStyle = {
  size: 100,
  font: 'literata',
  spacing: 'normal',
  margins: 'normal',
  paper: 'auto',
};

/** Every choice, in the order and words both apps show. */
export const READING_CHOICES = {
  font: [
    ['literata', 'Literata'],
    ['figtree', 'Figtree'],
    ['book', 'Book’s own'],
  ],
  spacing: [
    ['close', 'Close'],
    ['normal', 'Normal'],
    ['airy', 'Airy'],
  ],
  margins: [
    ['narrow', 'Narrow'],
    ['normal', 'Normal'],
    ['wide', 'Wide'],
  ],
  paper: [
    ['auto', 'Auto'],
    ['paper', 'Paper'],
    ['sepia', 'Sepia'],
    ['night', 'Night'],
  ],
} as const;

export const PAPERS = {
  paper: { paper: '#faf6ee', ink: '#2b2118', link: '#8a5a2b', sentence: '#f3e3c9' },
  sepia: { paper: '#f0e0c0', ink: '#40301b', link: '#80501c', sentence: '#e2c892' },
  night: { paper: '#14110d', ink: '#e4dac6', link: '#e0a458', sentence: '#4a3a22' },
};

const LINE = { close: 1.45, normal: 1.65, airy: 1.95 };
// The least share of the page left empty, and the longest line at 100%.
const MARGIN = {
  narrow: { share: 0.06, measure: 920 },
  normal: { share: 0.1, measure: 700 },
  wide: { share: 0.2, measure: 540 },
};

/** Settings from storage, with anything unknown replaced by the default. */
export function cleanReading(value: unknown): ReadingStyle {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const pick = <K extends keyof typeof READING_CHOICES>(key: K) =>
    (READING_CHOICES[key].some(([id]) => id === raw[key])
      ? raw[key]
      : DEFAULT_READING[key]) as ReadingStyle[K];
  const size = typeof raw.size === 'number' && Number.isFinite(raw.size) ? raw.size : 100;
  return {
    size: Math.min(160, Math.max(80, size)),
    font: pick('font'),
    spacing: pick('spacing'),
    margins: pick('margins'),
    paper: pick('paper'),
  };
}

/** Everything a page needs to show the reader's settings. */
export function readingLook(style: ReadingStyle, darkApp: boolean) {
  const paperId = style.paper === 'auto' ? (darkApp ? 'night' : 'paper') : style.paper;
  const page = PAPERS[paperId];
  const dark = paperId === 'night';
  const family = { literata: 'Literata', figtree: 'Figtree', book: null }[style.font];
  const line = LINE[style.spacing];
  const css = [
    `html,body{background:${page.paper} !important;color:${page.ink} !important}`,
    `body,body p,body li,body blockquote,body div{line-height:${line} !important}`,
    `a,a *{color:${page.link} !important}`,
    family
      ? `body,body *:not(pre):not(code):not(kbd):not(samp){font-family:"${family}",Georgia,serif !important}`
      : 'body{font-family:Georgia,serif}',
    // Books are printed black on white; at night their colours would vanish.
    dark
      ? 'body *:not(a):not(a *){color:inherit !important;background-color:transparent !important}'
      : '',
  ].join('\n');
  return { ...page, ...MARGIN[style.margins], dark, family, line, size: style.size, css };
}

export type ReadingLook = ReturnType<typeof readingLook>;

/** How highlights lie on the page: like ink on paper, like light at night. */
export const highlightStyle = (dark: boolean) => ({
  fill: '#e8c877',
  'fill-opacity': dark ? '0.32' : '0.5',
  'mix-blend-mode': dark ? 'screen' : 'multiply',
});

// ---------------------------------------------------------------------------
// Icons
// ---------------------------------------------------------------------------

/** One set for both apps: 24 x 24, drawn with a round 1.7 stroke. */
export const ICONS = {
  back: 'M18 6.5v11L10 12zM6.5 6.5v11',
  forward: 'M6 6.5v11l8-5.5zM17.5 6.5v11',
  play: 'M8 5.5v13l11-6.5z',
  pause: 'M8.5 6v12M15.5 6v12',
  left: 'M14.5 6l-6 6 6 6',
  right: 'M9.5 6l6 6-6 6',
  down: 'M6 9.5l6 6 6-6',
  close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  check: 'M5.5 12.5l4 4 9-9.5',
  plus: 'M12 5.5v13M5.5 12h13',
  minus: 'M5.5 12h13',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
  list: 'M5 7h.01M9 7h10M5 12h.01M9 12h10M5 17h.01M9 17h10',
  search: 'M10.5 5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM14.5 14.5L19 19',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 3v1.8M12 19.2V21M3 12h1.8M19.2 12H21M5.6 5.6l1.3 1.3M17.1 17.1l1.3 1.3M18.4 5.6l-1.3 1.3M6.9 17.1l-1.3 1.3',
  moon: 'M19 14.5A7.5 7.5 0 0 1 9.5 5 7.5 7.5 0 1 0 19 14.5z',
  settings: 'M4.5 8h7M16.5 8h3M14 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM4.5 16h3M12.5 16h7M10 13.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  voice: 'M5 10v4M9 7v10M13 4.5v15M17 8v8M21 10.5v3',
  reload: 'M18.5 12a6.5 6.5 0 1 1-2-4.7M18.5 4.5v4h-4',
  external: 'M9 6H6.5v11.5H18V15M12.5 5.5h6v6M18.5 5.5l-8 8',
  download: 'M12 5v10M7.5 11l4.5 4.5 4.5-4.5M6 19h12',
  page: 'M7 4.5h6.5L17.5 8.5v11H7zM13.5 4.5v4h4',
  globe: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM4 12h16M12 4c5 5 5 11 0 16M12 4c-5 5-5 11 0 16',
};

export type IconName = keyof typeof ICONS;

export const iconStroke = (name: IconName) => (name === 'pause' ? 3 : name === 'more' ? 2.6 : 1.7);

/** An icon as markup; it takes the size and colour of the text around it. */
export function iconSvg(name: IconName): string {
  const fill = name === 'play' ? 'currentColor' : 'none';
  // On the path, where a page's own svg rules do not reach.
  return (
    `<svg class="icon" viewBox="0 0 24 24" width="1.35em" height="1.35em" stroke="currentColor" ` +
    `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<path d="${ICONS[name]}" fill="${fill}" stroke-width="${iconStroke(name)}"/></svg>`
  );
}
