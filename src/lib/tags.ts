/**
 * Collections are tags: a book can be in any number, and a collection exists
 * for as long as at least one book carries its tag. Pure helpers only, so the
 * shelf logic can be tested without React Native.
 */

export type TagCount = { tag: string; count: number };

/** Trims and collapses whitespace so "Summer  Reading" and "Summer Reading" match. */
export function normalizeTag(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

/** Adds the tag if missing, removes it if present. Empty input is ignored. */
export function toggleTag(tags: string[], raw: string): string[] {
  const tag = normalizeTag(raw);
  if (!tag) return tags;
  return tags.includes(tag) ? tags.filter((entry) => entry !== tag) : [...tags, tag];
}

/** Every tag in use, alphabetically, with how many books carry it. */
export function collectTags(tagsByBook: Record<string, string[]>): TagCount[] {
  const counts = new Map<string, number>();
  for (const tags of Object.values(tagsByBook)) {
    for (const tag of tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => a.tag.localeCompare(b.tag));
}

/** Books carrying the tag, or every book when no tag is selected. */
export function filterBooksByTag<T extends { id: string }>(
  books: T[],
  tagsByBook: Record<string, string[]>,
  tag: string | null
): T[] {
  if (!tag) return books;
  return books.filter((book) => tagsByBook[book.id]?.includes(tag));
}
