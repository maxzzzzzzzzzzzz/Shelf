/** An EPUB with several chapters in one file, the way many imports are made. */
const AdmZip = require('adm-zip');

const line = 'The rain had stopped before dawn. "Are you awake?" she asked, and he nodded at the window. ';
const prose = (count) => Array.from({ length: count }, () => `<p>${line.repeat(3)}</p>`).join('\n');
const page = (body) =>
  `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Test</title><style>h2 { page-break-before: always } .end { page-break-after: always }</style></head><body>${body}</body></html>`;

function chapterBook() {
  const zip = new AdmZip();
  const add = (name, text) => zip.addFile(name, Buffer.from(text));
  add('mimetype', 'application/epub+zip');
  add('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  add('content.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Chapters</dc:title><dc:language>en</dc:language><dc:identifier id="id">chapters</dc:identifier></metadata><manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="b" href="b.xhtml" media-type="application/xhtml+xml"/></manifest><spine toc="ncx"><itemref idref="a"/><itemref idref="b"/></spine></package>');
  const points = [['The Arrival', 'a.xhtml#one'], ['A Quiet House', 'a.xhtml#two'], ['The Letter', 'a.xhtml#three'], ['V', 'a.xhtml#block'], ['Departure', 'b.xhtml']]
    .map(([label, src], i) => `<navPoint id="n${i}" playOrder="${i + 1}"><navLabel><text>${label}</text></navLabel><content src="${src}"/></navPoint>`);
  add('toc.ncx', `<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head/><docTitle><text>Chapters</text></docTitle><navMap>${points.join('')}</navMap></ncx>`);
  add('a.xhtml', page(
    `<h1>Chapters</h1><h2 id="one" class="start">The Arrival</h2>${prose(9)}` +
    `<a id="two"></a><h2 class="start">A Quiet House</h2>${prose(10)}<h3>A scene, not a chapter</h3>${prose(2)}` +
    `<div><h2 class="start"><a id="three"></a>The Letter</h2>${prose(7)}<p class="end">${line}</p></div>` +
    // As Project Gutenberg does it: the id on the block, a print rule on the heading.
    `<div id="block"><h2 class="start">V</h2>${prose(7)}</div>` +
    `<p class="start">Chapter Four</p>${prose(8)}`));
  add('b.xhtml', page(`<h2>Departure</h2>${prose(9)}`));
  return zip.toBuffer();
}

module.exports = { chapterBook };
