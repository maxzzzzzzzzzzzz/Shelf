import {
  findPdfUrl,
  parseOpdsSearch,
  type GutenbergResult,
  type GutenbergSearchPage,
} from './opds';

export type { GutenbergResult, GutenbergSearchPage } from './opds';

const OPDS_SEARCH = 'https://www.gutenberg.org/ebooks/search.opds/?query=';
const OPDS_BOOK = 'https://www.gutenberg.org/ebooks/';

/** Searches Project Gutenberg's OPDS catalog, one page of 25 at a time. */
export async function searchGutenberg(
  query: string,
  startIndex?: number
): Promise<GutenbergSearchPage> {
  const page = startIndex ? `&start_index=${startIndex}` : '';
  const response = await fetch(OPDS_SEARCH + encodeURIComponent(query) + page);
  if (!response.ok) throw new Error(`Catalog search failed (HTTP ${response.status})`);
  return parseOpdsSearch(await response.text());
}

/**
 * Looks up the PDF download URL for one book.
 * The search feed does not include PDF links, so we read the book's own OPDS page.
 * Resolves to undefined when Gutenberg has no PDF for that book.
 */
export async function fetchGutenbergPdfUrl(
  gutenbergId: number
): Promise<string | undefined> {
  const response = await fetch(`${OPDS_BOOK}${gutenbergId}.opds`);
  if (!response.ok) return undefined;
  return findPdfUrl(await response.text(), OPDS_BOOK);
}

/**
 * Resolves PDF URLs for a page of results, a few requests at a time,
 * calling onResolved as each one finishes so the UI can update incrementally.
 */
export async function attachPdfUrls(
  results: GutenbergResult[],
  onResolved: (gutenbergId: number, pdfUrl: string | undefined) => void,
  concurrency = 4
): Promise<void> {
  const queue = [...results];
  const workers = Array.from(
    { length: Math.min(concurrency, queue.length) },
    async () => {
      for (let result = queue.shift(); result; result = queue.shift()) {
        try {
          onResolved(result.gutenbergId, await fetchGutenbergPdfUrl(result.gutenbergId));
        } catch {
          onResolved(result.gutenbergId, undefined);
        }
      }
    }
  );
  await Promise.all(workers);
}
