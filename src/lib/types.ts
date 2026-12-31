export type BookSource =
  | { kind: 'bundled'; asset: number }
  | { kind: 'url'; url: string }
  | { kind: 'imported'; uri: string };

export type BookFormat = 'epub' | 'pdf' | 'txt';

export type Book = {
  id: string;
  title: string;
  author: string;
  format?: BookFormat;
  source: BookSource;
};

export type Progress = {
  location: string | null;
  percent: number;
  updatedAt: number;
  /** Words from here to the end of the chapter, when the book's contents allow it. */
  chapterWords?: number | null;
};

export type ReaderLocation = {
  /** False when the same page was only laid out anew. */
  turned?: boolean;
  /** The reader turned the page, not the voice. */
  byHand?: boolean;
  cfi: string;
  /** Null until the book has been measured, moments after it opens. */
  percent: number | null;
  chapterWords?: number | null;
};

export type ActiveSession = {
  bookId: string;
  plannedMinutes: number;
  endsAt: number;
};

export type SessionRecord = {
  id: string;
  bookId: string;
  plannedMinutes: number;
  secondsRead: number;
  interruptions: number;
  completed: boolean;
  endedAt: number;
  /** Words covered and the speed they imply - only for books with word counts. */
  wordsRead?: number;
  wpm?: number;
};

export type ReminderSettings = {
  enabled: boolean;
  identifier: string | null;
  hour: number;
  minute: number;
};
