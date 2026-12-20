/** In-book search helpers for the text reader. Pure, so they can be tested. */

/** Case-insensitive match offsets, capped so a one-letter query can't flood. */
export function findMatches(text: string, query: string, limit = 500): number[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const haystack = text.toLowerCase();
  const matches: number[] = [];
  let from = 0;
  while (matches.length < limit) {
    const index = haystack.indexOf(needle, from);
    if (index === -1) break;
    matches.push(index);
    from = index + needle.length;
  }
  return matches;
}

/** A short readable window around a match, with ellipses where it was cut. */
export function excerptAround(
  text: string,
  index: number,
  queryLength: number,
  radius = 40
): string {
  if (index < 0 || index >= text.length) return '';
  const start = Math.max(0, index - radius);
  const end = Math.min(text.length, index + queryLength + radius);
  const slice = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${slice}${end < text.length ? '…' : ''}`;
}
