import assert from 'node:assert/strict';
import { test } from 'node:test';

import { collectMeanings, type DictionaryEntry } from '../src/lib/dictionary.ts';

test('keeps every part of speech, not just the first entry', () => {
  // The shape of the real "mere" response: the archaic noun comes first.
  const entries: DictionaryEntry[] = [
    {
      word: 'mere',
      meanings: [
        {
          partOfSpeech: 'noun',
          definitions: [{ definition: 'A lake or pond.' }],
        },
      ],
    },
    {
      word: 'mere',
      phonetic: '/mɪə/',
      meanings: [
        {
          partOfSpeech: 'adjective',
          definitions: [
            { definition: 'Just, only; no more than.' },
            { definition: 'Small, insignificant.' },
          ],
        },
      ],
    },
  ];
  const meanings = collectMeanings(entries);
  assert.deepEqual(
    meanings.map((meaning) => meaning.partOfSpeech),
    ['noun', 'adjective']
  );
  assert.deepEqual(meanings[1].definitions, ['Just, only; no more than.', 'Small, insignificant.']);
});

test('merges senses of the same part of speech and dedupes them', () => {
  const meanings = collectMeanings([
    { meanings: [{ partOfSpeech: 'noun', definitions: [{ definition: 'A thing.' }] }] },
    {
      meanings: [
        {
          partOfSpeech: 'noun',
          definitions: [{ definition: 'A thing.' }, { definition: 'Another sense.' }],
        },
      ],
    },
  ]);
  assert.equal(meanings.length, 1);
  assert.deepEqual(meanings[0].definitions, ['A thing.', 'Another sense.']);
});

test('caps meanings and definitions, and drops empty ones', () => {
  const entries: DictionaryEntry[] = [1, 2, 3, 4, 5].map((n) => ({
    meanings: [
      {
        partOfSpeech: `pos${n}`,
        definitions: [1, 2, 3, 4].map((d) => ({ definition: `def ${n}.${d}` })),
      },
    ],
  }));
  const meanings = collectMeanings(entries, 3, 2);
  assert.equal(meanings.length, 3);
  assert.equal(meanings[0].definitions.length, 2);
  assert.deepEqual(collectMeanings([{ meanings: [{ partOfSpeech: 'noun', definitions: [] }] }]), []);
  assert.deepEqual(collectMeanings([]), []);
});
