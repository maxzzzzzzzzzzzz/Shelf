/**
 * Internet Archive catalogue access.
 *
 * The advanced-search index can filter on `format:"Text PDF"`, so one request
 * returns only items that have a PDF derivative. The actual file name is not
 * in the search index; it is looked up in the item metadata when the user
 * downloads (or when a bulk fetch runs).
 */

export type ArchiveResult = {
  identifier: string;
  title: string;
  author: string;
  year?: string;
};

export type ArchiveSearchPage = {
  results: ArchiveResult[];
  page: number;
  totalPages: number;
};

export type ArchivePdf = { url: string; size?: number };

type ArchiveFile = {
  name?: string;
  format?: string;
  private?: boolean | string;
  size?: string;
};

const SEARCH_URL = 'https://archive.org/advancedsearch.php';
const METADATA_URL = 'https://archive.org/metadata';
const DOWNLOAD_URL = 'https://archive.org/download';
const ROWS_PER_PAGE = 20;

function first(value: unknown): string {
  if (Array.isArray(value)) return first(value[0]);
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return '';
}

export function archiveCoverUrl(identifier: string): string {
  return `https://archive.org/services/img/${encodeURIComponent(identifier)}`;
}

/** Parses an advancedsearch.php JSON response (pure, so it can be tested). */
export function parseArchiveSearch(
  payload: unknown,
  rows = ROWS_PER_PAGE
): { results: ArchiveResult[]; totalPages: number } {
  const response = (
    payload as { response?: { numFound?: number; docs?: Record<string, unknown>[] } } | null
  )?.response;
  const docs = response?.docs ?? [];
  const results = docs
    .filter((doc) => typeof doc.identifier === 'string' && doc.identifier.length > 0)
    .map((doc) => ({
      identifier: doc.identifier as string,
      title: first(doc.title) || 'Untitled',
      author: first(doc.creator) || 'Unknown',
      year: first(doc.year) || undefined,
    }));
  const numFound = Number(response?.numFound) || 0;
  return { results, totalPages: Math.max(1, Math.ceil(numFound / rows)) };
}

/** Quotes a user term for Solr, escaping backslashes and quotes. */
function phrase(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export async function searchArchive(query: string, page = 1): Promise<ArchiveSearchPage> {
  const term = query.trim();
  if (!term) return { results: [], page, totalPages: 1 };

  const params = new URLSearchParams();
  // Scope the words to title/creator: an unscoped query matches any document
  // that mentions the words, which buries the actual book under CIA reports.
  // Only public items with a PDF derivative: lending-library scans are dark or
  // access-restricted and their PDFs are not downloadable.
  const scoped = `(title:(${phrase(term)}) OR creator:(${phrase(term)}))`;
  params.set(
    'q',
    `${scoped} AND mediatype:texts AND format:"Text PDF" AND NOT access-restricted-item:true`
  );
  for (const field of ['identifier', 'title', 'creator', 'year']) {
    params.append('fl[]', field);
  }
  params.set('rows', String(ROWS_PER_PAGE));
  params.set('page', String(page));
  params.set('output', 'json');

  const response = await fetch(`${SEARCH_URL}?${params.toString()}`);
  if (!response.ok) throw new Error(`Archive search failed (HTTP ${response.status})`);
  return { ...parseArchiveSearch(await response.json()), page };
}

/**
 * Chooses a downloadable PDF from an item's metadata. Prefers the OCR
 * "Text PDF" derivative, refuses restricted items and private files.
 */
export function pickArchivePdf(
  metadata: Record<string, unknown> | undefined,
  files: ArchiveFile[] | undefined
): { name: string; size?: number } | null {
  if (String(metadata?.['access-restricted-item'] ?? '') === 'true') return null;

  const candidates = (files ?? []).filter((file) => {
    const isPrivate = file.private === true || file.private === 'true';
    return (
      Boolean(file.name) &&
      !isPrivate &&
      /\.pdf$/i.test(file.name ?? '') &&
      /pdf/i.test(file.format ?? '')
    );
  });
  const chosen = candidates.find((file) => file.format === 'Text PDF') ?? candidates[0];
  if (!chosen?.name) return null;

  const size = Number(chosen.size);
  return { name: chosen.name, size: Number.isFinite(size) && size > 0 ? size : undefined };
}

/** Resolves the direct PDF download URL for one Internet Archive item. */
export async function findArchivePdf(identifier: string): Promise<ArchivePdf | null> {
  const response = await fetch(`${METADATA_URL}/${encodeURIComponent(identifier)}`);
  if (!response.ok) return null;
  const payload = (await response.json()) as {
    metadata?: Record<string, unknown>;
    files?: ArchiveFile[];
  };
  const picked = pickArchivePdf(payload.metadata, payload.files);
  if (!picked) return null;

  const filePath = picked.name.split('/').map(encodeURIComponent).join('/');
  return {
    url: `${DOWNLOAD_URL}/${encodeURIComponent(identifier)}/${filePath}`,
    size: picked.size,
  };
}
