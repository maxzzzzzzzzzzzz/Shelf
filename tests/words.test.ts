import assert from 'node:assert/strict';
import { test } from 'node:test';

import { countWords, htmlToText } from '../src/lib/words.ts';

test('htmlToText strips markup, scripts and styles', () => {
  const text = htmlToText(
    '<h1>Chapter 1</h1><p>Hello <em>world</em>.</p><script>var x = 1;</script><style>p{color:red}</style>'
  );
  // Tokens: Chapter, 1, Hello, world, .
  assert.equal(countWords(text), 5);
  assert.ok(!text.includes('var x'));
  assert.ok(!text.includes('color:red'));
});

test('htmlToText decodes named and numeric entities', () => {
  assert.equal(htmlToText('A&nbsp;B &amp; C &#65; &#x42;').trim(), 'A B & C A B');
});

test('countWords handles empty and whitespace-only text', () => {
  assert.equal(countWords(''), 0);
  assert.equal(countWords('  \n\t '), 0);
  assert.equal(countWords('one two\nthree'), 3);
});
