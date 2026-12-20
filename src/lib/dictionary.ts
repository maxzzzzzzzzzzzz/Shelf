export type DictionaryMeaning = {
  partOfSpeech?: string;
  definitions: string[];
};

export type DictionaryResult = {
  word?: string;
  phonetic?: string;
  meanings?: DictionaryMeaning[];
  error?: string;
};

export type DictionaryEntry = {
  word?: string;
  phonetic?: string;
  meanings?: {
    partOfSpeech?: string;
    definitions?: { definition?: string }[];
  }[];
};

/**
 * Wiktionary returns one entry per part of speech, in page order - for
 * "mere" the first entry is the archaic noun "a lake", while the everyday
 * adjective "small, insignificant" sits in a later entry. Reading only the
 * first entry made the dictionary look plain wrong, so every entry is
 * collected here, with same-part-of-speech senses merged in order.
 */
export function collectMeanings(
  entries: DictionaryEntry[],
  maxMeanings = 4,
  maxDefinitions = 3
): DictionaryMeaning[] {
  const byPart = new Map<string, DictionaryMeaning>();
  for (const entry of entries) {
    for (const meaning of entry.meanings ?? []) {
      const key = (meaning.partOfSpeech ?? '').toLowerCase();
      const bucket = byPart.get(key) ?? {
        partOfSpeech: meaning.partOfSpeech,
        definitions: [],
      };
      for (const definition of meaning.definitions ?? []) {
        const text = (definition.definition ?? '').trim();
        if (
          text &&
          bucket.definitions.length < maxDefinitions &&
          !bucket.definitions.includes(text)
        ) {
          bucket.definitions.push(text);
        }
      }
      if (bucket.definitions.length > 0) byPart.set(key, bucket);
    }
  }
  return [...byPart.values()].slice(0, maxMeanings);
}

/**
 * Looks a word up in the free Dictionary API. Shared by the native and web
 * EPUB readers so the two can't drift apart.
 */
export async function lookupWord(word: string): Promise<DictionaryResult> {
  const term = word.trim();
  if (!term) return { error: 'No word selected' };
  try {
    const response = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(term)}`
    );
    if (!response.ok) return { error: `No definition found for "${term}"` };
    const entries = (await response.json()) as DictionaryEntry[];
    const meanings = collectMeanings(entries);
    if (meanings.length === 0) return { error: `No definition found for "${term}"` };
    const entry = entries.find((candidate) => candidate.phonetic) ?? entries[0];
    return {
      word: entry?.word ?? term,
      phonetic: entry?.phonetic ?? '',
      meanings,
    };
  } catch {
    return { error: 'Dictionary unavailable - check your connection' };
  }
}
