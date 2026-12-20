import type { BookFormat } from './types';

/** Detects a book format from a file name and/or MIME type. */
export function detectFormat(name: string, mimeType?: string): BookFormat {
  const lower = name.toLowerCase();
  if (lower.endsWith('.pdf') || mimeType === 'application/pdf') return 'pdf';
  if (
    lower.endsWith('.txt') ||
    lower.endsWith('.md') ||
    lower.endsWith('.markdown') ||
    mimeType?.startsWith('text/')
  ) {
    return 'txt';
  }
  return 'epub';
}
