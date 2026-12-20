export type GutenbergResult = {
  gutenbergId: number;
  title: string;
  author: string;
  pdfUrl?: string; // PDF download URL (if available)
};

export type GutenbergSearchPage = {
  results: GutenbergResult[];
  nextStart: number | null;
};

/** Decodes the XML entities Project Gutenberg actually emits. */
export function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)));
}

/**
 * Finds the PDF acquisition link in a book's OPDS entry and resolves it to an
 * absolute URL (OPDS hrefs are relative).
 */
export function findPdfUrl(
  xml: string,
  baseUrl = 'https://www.gutenberg.org/ebooks/'
): string | undefined {
  for (const link of xml.match(/<link\b[^>]*>/g) ?? []) {
    if (!/type="application\/pdf"/.test(link)) continue;
    const href = link.match(/href="([^"]+)"/)?.[1];
    if (href) return new URL(href, baseUrl).href;
  }
  return undefined;
}

/**
 * Parses one page of Project Gutenberg's OPDS search feed.
 *
 * The feed is small and predictable, so this deliberately avoids an XML
 * dependency: split on <entry>, pull the numeric ebook id and the fields we
 * show. Author/subject entries have no numeric book id and are skipped.
 */
export function parseOpdsSearch(xml: string): GutenbergSearchPage {
  const results: GutenbergResult[] = [];
  const entries = xml.split('<entry>').slice(1);
  for (const entry of entries) {
    const idMatch = entry.match(/\/ebooks\/(\d+)\.opds/);
    if (!idMatch) continue;
    const titleMatch = entry.match(/<title>([^<]+)<\/title>/);
    const authorMatch = entry.match(/<author>\s*<name>([^<]+)<\/name>/);
    const contentMatch = entry.match(/<content[^>]*>([^<]+)<\/content>/);
    const contentText = contentMatch ? decodeEntities(contentMatch[1]).trim() : '';
    // Search entries usually carry the author in <content>, sometimes just a download count.
    const author = authorMatch
      ? decodeEntities(authorMatch[1])
      : contentText && !/\bdownloads$/.test(contentText)
        ? contentText
        : 'Unknown';
    results.push({
      gutenbergId: Number(idMatch[1]),
      title: titleMatch ? decodeEntities(titleMatch[1]) : 'Untitled',
      author,
    });
  }

  let nextStart: number | null = null;
  const nextMatch = xml.match(/<link rel="next"[^>]*href="([^"]+)"/);
  const startMatch = nextMatch?.[1].match(/start_index=(\d+)/);
  if (startMatch) nextStart = Number(startMatch[1]);

  return { results, nextStart };
}
