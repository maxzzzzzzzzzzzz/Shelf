import { Asset } from 'expo-asset';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import JSZip from 'jszip';
import { Platform } from 'react-native';

import { CURATED_BOOKS } from '@/content/catalog';

import { detectFormat } from './format';
import { removeReaderState } from './readerState';
import { storage } from './storage';
import type { Book } from './types';
import { countWords, htmlToText } from './words';

export { detectFormat } from './format';

let booksDir: Directory | null = null;
let coversDir: Directory | null = null;

// Web preview has no filesystem - downloaded books live in memory for the session.
const webBookCache = new Map<string, string>();

function gutenbergIdFromUrl(url: string): number | null {
  const match = url.match(/ebooks\/(\d+)\.epub/);
  return match ? Number(match[1]) : null;
}

export function gutenbergCoverUrl(gutenbergId: number): string {
  return `https://www.gutenberg.org/cache/epub/${gutenbergId}/pg${gutenbergId}.cover.medium.jpg`;
}

function ensureBooksDir(): Directory {
  if (!booksDir) {
    booksDir = new Directory(Paths.document, 'books');
    if (!booksDir.exists) {
      booksDir.create({ intermediates: true, idempotent: true });
    }
  }
  return booksDir;
}

function ensureCoversDir(): Directory {
  if (!coversDir) {
    coversDir = new Directory(Paths.document, 'covers');
    if (!coversDir.exists) {
      coversDir.create({ intermediates: true, idempotent: true });
    }
  }
  return coversDir;
}

function bookFile(book: Book): File {
  const extension = book.format ?? 'epub';
  return new File(ensureBooksDir(), `${book.id}.${extension}`);
}

export function makeId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export async function getAllBooks(): Promise<Book[]> {
  const imported = await storage.loadImported();
  return [...CURATED_BOOKS, ...imported];
}

export async function getBook(id: string): Promise<Book | null> {
  const books = await getAllBooks();
  return books.find((book) => book.id === id) ?? null;
}

async function copyFromUri(uri: string, destination: File): Promise<void> {
  const source = new File(uri);
  if (destination.exists) {
    destination.delete();
  }
  await source.copy(destination);
}

/** Makes sure the EPUB bytes are reachable and returns a URI the reader can fetch. */
export async function ensureBookFile(book: Book): Promise<string> {
  if (Platform.OS === 'web') {
    const cached = webBookCache.get(book.id);
    if (cached) {
      const mime =
        book.format === 'pdf'
          ? 'application/pdf'
          : book.format === 'txt'
            ? 'text/plain'
            : 'application/epub+zip';
      return `data:${mime};base64,${cached}`;
    }
    switch (book.source.kind) {
      case 'bundled': {
        const asset = Asset.fromModule(book.source.asset);
        await asset.downloadAsync();
        return asset.uri;
      }
      case 'url':
        return book.source.url;
      case 'imported':
        return book.source.uri;
    }
  }

  const destination = bookFile(book);
  if (destination.exists) {
    return destination.uri;
  }

  switch (book.source.kind) {
    case 'imported':
      await copyFromUri(book.source.uri, destination);
      break;
    case 'url':
      await File.downloadFileAsync(book.source.url, destination);
      break;
    case 'bundled': {
      const asset = Asset.fromModule(book.source.asset);
      await asset.downloadAsync();
      await copyFromUri(asset.localUri ?? asset.uri, destination);
      break;
    }
  }

  return destination.uri;
}

/**
 * Exact word count of a book's text (EPUB spine documents or a text file),
 * or null when it cannot be measured - PDFs are counted in the viewer.
 * Cached by the caller: unzipping a book is not free.
 */
export async function getBookWordCount(book: Book): Promise<number | null> {
  try {
    const format = book.format ?? 'epub';
    if (format === 'pdf') return null;
    const file = bookFile(book);
    if (!file.exists) return null;
    if (format === 'txt') return countWords(await file.text());

    const zip = await JSZip.loadAsync(await file.base64(), { base64: true });
    const container = await zip.file('META-INF/container.xml')?.async('string');
    const opfPath = container?.match(/full-path="([^"]+)"/)?.[1];
    const opf = opfPath ? await zip.file(opfPath)?.async('string') : null;

    let words = 0;
    if (opf && opfPath) {
      const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';
      const manifest = new Map<string, string>();
      for (const tag of opf.match(/<item\b[^>]+>/g) ?? []) {
        const id = tag.match(/id="([^"]+)"/)?.[1];
        const href = tag.match(/href="([^"]+)"/)?.[1];
        if (id && href) manifest.set(id, href);
      }
      const spine = [...opf.matchAll(/<itemref\b[^>]+>/g)]
        .map((match) => match[0].match(/idref="([^"]+)"/)?.[1])
        .filter((id): id is string => Boolean(id))
        .map((id) => manifest.get(id))
        .filter((href): href is string => Boolean(href));
      for (const [index, href] of spine.entries()) {
        const target = href.split('#')[0];
        const path = base ? `${base}/${target}` : target;
        const doc = await zip.file(path)?.async('string');
        if (doc) words += countWords(htmlToText(doc));
        // Hand the JS thread back between documents so taps and the session
        // clock keep flowing while a large book is counted.
        if (index % 2 === 1) await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    if (words === 0) {
      // No usable spine - count every HTML document in the archive instead.
      for (const name of Object.keys(zip.files)) {
        if (zip.files[name].dir || !/\.(x?html?|htm)$/i.test(name)) continue;
        words += countWords(htmlToText(await zip.files[name].async('string')));
      }
    }
    return words > 0 ? words : null;
  } catch {
    return null;
  }
}

let coverIndex: Record<string, string> | null = null;const coverWork = new Map<string, Promise<string | null>>();

async function getCoverIndex(): Promise<Record<string, string>> {
  if (!coverIndex) coverIndex = await storage.loadCoverIndex();
  return coverIndex;
}

async function rememberCover(bookId: string, uri: string): Promise<void> {
  const index = await getCoverIndex();
  if (index[bookId] === uri) return;
  index[bookId] = uri;
  await storage.saveCoverIndex(index);
}

/**
 * Extracts (and caches) the cover image from a book's EPUB.
 * Returns a local image URI, or null when there is nothing to show yet.
 *
 * The persisted index makes this O(1) on later launches: without it every
 * shelf focus re-listed the covers directory (and possibly re-unzipped the
 * whole book) for each book. Concurrent callers share one extraction.
 */
export function getCoverUri(book: Book): Promise<string | null> {
  const inFlight = coverWork.get(book.id);
  if (inFlight) return inFlight;
  const work = extractCover(book)
    .catch(() => null)
    .finally(() => coverWork.delete(book.id));
  coverWork.set(book.id, work);
  return work;
}

async function extractCover(book: Book): Promise<string | null> {
  if ((book.format ?? 'epub') !== 'epub') return null;
  try {
    const index = await getCoverIndex();
    const cached = index[book.id];
    if (cached && new File(cached).exists) return cached;

    const dir = ensureCoversDir();
    const existing = dir
      .list()
      .find((entry): entry is File => entry instanceof File && entry.name.startsWith(`${book.id}.`));
    if (existing) {
      await rememberCover(book.id, existing.uri);
      return existing.uri;
    }

    // Never stage or download a whole book just to read its cover. Bundled
    // books can be read from the asset itself; url books fall back to the
    // Gutenberg cover image below.
    let file: File | null = null;
    const local = bookFile(book);
    if (local.exists) {
      file = local;
    } else if (book.source.kind === 'bundled') {
      const asset = Asset.fromModule(book.source.asset);
      await asset.downloadAsync();
      file = new File(asset.localUri ?? asset.uri);
    } else if (book.source.kind === 'url') {
      const gutenbergId = gutenbergIdFromUrl(book.source.url);
      if (gutenbergId) {
        try {
          const remoteCover = new File(dir, `${book.id}.remote.jpg`);
          if (!remoteCover.exists) {
            await File.downloadFileAsync(gutenbergCoverUrl(gutenbergId), remoteCover);
          }
          await rememberCover(book.id, remoteCover.uri);
          return remoteCover.uri;
        } catch {
          return null;
        }
      }
    }
    if (!file?.exists) return null;

    const zip = await JSZip.loadAsync(await file.base64(), { base64: true });
    const container = await zip.file('META-INF/container.xml')?.async('string');
    const opfPath = container?.match(/full-path="([^"]+)"/)?.[1];
    if (!opfPath) return null;
    const opf = await zip.file(opfPath)?.async('string');
    if (!opf) return null;
    const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';

    const items = opf.match(/<item[^>]+>/g) ?? [];
    let href: string | null = null;

    const coverId = opf.match(/<meta[^>]+name="cover"[^>]+content="([^"]+)"/)?.[1];
    if (coverId) {
      const tag = items.find((entry) => new RegExp(`id="${coverId}"`).test(entry));
      href = tag?.match(/href="([^"]+)"/)?.[1] ?? null;
    }
    if (!href) {
      const tag = items.find((entry) => /properties="[^"]*cover-image/.test(entry));
      href = tag?.match(/href="([^"]+)"/)?.[1] ?? null;
    }
    if (href) {
      if (opfDir) href = `${opfDir}/${href}`;
    } else {
      href =
        Object.keys(zip.files).find(
          (name) => /cover[^/]*\.(jpe?g|png|gif|webp)$/i.test(name) && !zip.files[name].dir
        ) ?? null;
    }
    if (!href) return null;

    const imageFile = zip.file(href);
    if (!imageFile) return null;

    const ext = href.split('.').pop()?.toLowerCase() ?? 'jpg';
    const destination = new File(dir, `${book.id}.${ext}`);
    if (destination.exists) destination.delete();
    await destination.write(await imageFile.async('uint8array'));
    await rememberCover(book.id, destination.uri);
    return destination.uri;
  } catch {
    return null;
  }
}

export async function importBook(): Promise<Book | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: [
      'application/epub+zip',
      'application/pdf',
      'text/plain',
      'text/markdown',
      'application/octet-stream',
    ],
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (result.canceled || !result.assets?.[0]) {
    return null;
  }

  const picked = result.assets[0];
  const id = makeId();
  const format = detectFormat(picked.name, picked.mimeType);
  const title =
    picked.name
      .replace(/\.(epub|pdf|txt|md|markdown)$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim() || 'Untitled';

  if (Platform.OS === 'web') {
    // The browser preview keeps the picked blob URI in memory.
    const webBook: Book = {
      id,
      title,
      author: 'Imported',
      format,
      source: { kind: 'imported', uri: picked.uri },
    };
    const importedBooks = await storage.loadImported();
    await storage.saveImported([webBook, ...importedBooks]);
    return webBook;
  }

  const book: Book = {
    id,
    title,
    author: 'Imported',
    format,
    source: { kind: 'imported', uri: '' },
  };
  const destination = bookFile(book);
  await copyFromUri(picked.uri, destination);
  book.source = { kind: 'imported', uri: destination.uri };

  const imported = await storage.loadImported();
  await storage.saveImported([book, ...imported]);
  return book;
}

export async function isBookAvailable(book: Book): Promise<boolean> {
  if (Platform.OS === 'web') {
    return webBookCache.has(book.id) || book.source.kind !== 'url';
  }
  if (book.source.kind === 'bundled') return true;
  return bookFile(book).exists;
}

/** Downloads a book, reporting progress 0..1 (or null when unknown). */
export async function downloadBook(
  book: Book,
  onProgress?: (ratio: number | null) => void
): Promise<void> {
  if (book.source.kind !== 'url') {
    await ensureBookFile(book);
    onProgress?.(1);
    return;
  }

  if (Platform.OS === 'web') {
    onProgress?.(null);
    const response = await fetch(book.source.url);
    if (!response.ok) throw new Error(`Download failed (HTTP ${response.status})`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    webBookCache.set(book.id, btoa(binary));
    onProgress?.(1);
    return;
  }

  const destination = bookFile(book);
  if (destination.exists) {
    onProgress?.(1);
    return;
  }
  const task = File.createDownloadTask(book.source.url, destination, {
    onProgress: ({ bytesWritten, totalBytes }) => {
      onProgress?.(totalBytes > 0 ? bytesWritten / totalBytes : null);
    },
  });
  await task.downloadAsync();
  onProgress?.(1);
}

/** Adds a book (e.g. from catalog search) to the user's shelf. */
export async function addStoredBook(book: Book): Promise<void> {
  const stored = await storage.loadImported();
  if (stored.some((entry) => entry.id === book.id)) return;
  await storage.saveImported([book, ...stored]);
}

export async function renameBook(bookId: string, title: string): Promise<void> {
  const trimmed = title.trim();
  if (!trimmed) return;
  const imported = await storage.loadImported();
  await storage.saveImported(
    imported.map((book) => (book.id === bookId ? { ...book, title: trimmed } : book))
  );
}

/**
 * Deletes an imported book and everything stored for it: the book file, its
 * cover, reading progress, reader state and any session pointing at it.
 */
export async function deleteBook(book: Book): Promise<void> {
  const imported = await storage.loadImported();
  await storage.saveImported(imported.filter((entry) => entry.id !== book.id));

  const file = bookFile(book);
  if (file.exists) file.delete();

  const covers = ensureCoversDir().list();
  for (const entry of covers) {
    if (entry instanceof File && entry.name.startsWith(`${book.id}.`)) entry.delete();
  }
  const coverIndex = await getCoverIndex();
  if (coverIndex[book.id]) {
    delete coverIndex[book.id];
    await storage.saveCoverIndex(coverIndex);
  }

  const progress = await storage.loadProgress();
  if (progress[book.id]) {
    delete progress[book.id];
    await storage.saveProgress(progress);
  }

  const active = await storage.loadActiveSession();
  if (active?.bookId === book.id) await storage.saveActiveSession(null);

  await removeReaderState(book.id);
}
