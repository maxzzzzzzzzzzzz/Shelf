import assert from 'node:assert/strict';
import { test } from 'node:test';

import { decodeEntities, findPdfUrl, parseOpdsSearch } from '../src/lib/opds.ts';

const FEED = `<?xml version="1.0"?>
<feed>
  <entry>
    <title>Pride &amp; Prejudice</title>
    <author><name>Jane Austen</name></author>
    <link rel="alternate" type="text/html" href="/ebooks/1342"/>
    <link rel="http://opds-spec.org/acquisition" href="/ebooks/1342.epub.noimages"/>
    <link href="/ebooks/1342.opds"/>
  </entry>
  <entry>
    <title>Authors: Austen, Jane</title>
    <link href="/ebooks/search.opds/?query=author%3AAusten"/>
  </entry>
  <entry>
    <title>Frankenstein; or, The Modern Prometheus</title>
    <content type="text">Mary Shelley</content>
    <link href="/ebooks/84.epub.noimages"/>
    <link href="/ebooks/84.opds"/>
  </entry>
  <link rel="next" href="/ebooks/search.opds/?query=shelley&amp;start_index=25"/>
</feed>`;

test('parses book entries and skips non-book entries', () => {
  const page = parseOpdsSearch(FEED);
  assert.equal(page.results.length, 2);
  assert.deepEqual(page.results[0], {
    gutenbergId: 1342,
    title: 'Pride & Prejudice',
    author: 'Jane Austen',
  });
});

test('falls back to content text for the author', () => {
  const page = parseOpdsSearch(FEED);
  assert.equal(page.results[1].gutenbergId, 84);
  assert.equal(page.results[1].author, 'Mary Shelley');
});

test('reads the next page index', () => {
  assert.equal(parseOpdsSearch(FEED).nextStart, 25);
});

test('returns null next page when there is no next link', () => {
  assert.equal(parseOpdsSearch('<feed></feed>').nextStart, null);
});

test('decodes named and numeric entities', () => {
  assert.equal(decodeEntities('A &amp; B &lt;tag&gt; &#39;x&#39; &#x2014;'), "A & B <tag> 'x' —");
});

test('resolves the PDF acquisition link to an absolute URL', () => {
  const xml = `<entry>
    <link rel="http://opds-spec.org/acquisition" type="application/epub+zip" href="/ebooks/84.epub.noimages"/>
    <link rel="http://opds-spec.org/acquisition" type="application/pdf" href="/files/84/84-pdf.pdf"/>
  </entry>`;
  assert.equal(findPdfUrl(xml), 'https://www.gutenberg.org/files/84/84-pdf.pdf');
});

test('returns undefined when the entry has no PDF', () => {
  assert.equal(findPdfUrl('<entry><link type="application/epub+zip" href="/x.epub"/></entry>'), undefined);
});
