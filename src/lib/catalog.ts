export type Catalog = {
  id: string;
  name: string;
  url: string;
};

export const CATALOGS: Catalog[] = [
  { id: 'openlibrary', name: 'Open Library', url: 'https://openlibrary.org' },
  { id: 'standardebooks', name: 'Standard Ebooks', url: 'https://standardebooks.org/ebooks' },
  { id: 'archive', name: 'Internet Archive', url: 'https://archive.org/details/books' },
  { id: 'gutenberg', name: 'Gutenberg', url: 'https://www.gutenberg.org/ebooks/' },
];

/** Hostname of a URL, without relying on the URL global of a given runtime. */
export function hostFromUrl(url: string): string {
  const withoutScheme = url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  return withoutScheme.split(/[/?#]/)[0] || url;
}

/** Pathname of a URL (query and hash stripped). */
export function pathFromUrl(url: string): string {
  const withoutScheme = url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  const slash = withoutScheme.indexOf('/');
  if (slash === -1) return '';
  return withoutScheme.slice(slash).split(/[?#]/)[0];
}

// .epub, .epub3.images, .epub.noimages, .pdf, .txt, .acsm, ...
const BOOK_FILE = /\.(epub\d?|pdf|txt|md|markdown|acsm)(\.[a-z0-9]+)*$/i;

/** True when a URL points at a downloadable book file rather than a page. */
export function isBookFileUrl(url: string): boolean {
  return BOOK_FILE.test(pathFromUrl(url));
}

/** Human-readable title guessed from a book file URL. */
export function titleFromBookUrl(url: string): string {
  const gutenberg = url.match(/gutenberg\.org\/ebooks\/(\d+)/);
  if (gutenberg) return `Project Gutenberg #${gutenberg[1]}`;

  let last = pathFromUrl(url).split('/').filter(Boolean).pop() ?? '';
  try {
    last = decodeURIComponent(last);
  } catch {
    // keep the raw segment when it is not valid percent-encoding
  }
  const title = last
    .replace(/\.(epub\d?|pdf|txt|md|markdown|acsm)(\.[a-z0-9]+)*$/i, '')
    .replace(/[-_+]+/g, ' ')
    .trim();
  return title || 'Untitled';
}

/** Stable id for a book added from a URL, so the same link is only added once. */
export function bookIdFromUrl(url: string): string {
  let hash = 0;
  for (let i = 0; i < url.length; i++) hash = (hash * 31 + url.charCodeAt(i)) >>> 0;
  return `web-${hash.toString(36)}`;
}
