/**
 * Copies the code both apps share, so it is written once:
 *   src/lib/narration.ts               -> desktop/narration/core.js
 *   src/lib/shelfCore.ts               -> desktop/renderer/shelfCore.js
 *   desktop/renderer/narrationPage.js  -> src/lib/narrationPageSource.ts
 *   desktop/renderer/pageTurn.js       -> src/lib/pageTurnSource.ts
 *   desktop/renderer/readingPage.js    -> src/lib/readingPageSource.ts
 *
 * `npm run sync:narration` writes the copies; tests/narrationSync.test.ts
 * fails when they are stale.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8').replace(/\r\n/g, '\n');

/** A TypeScript module without imports, as a script that also works in Node. */
function asScript(source, globalName) {
  const names = [];
  const code = stripTypeScriptTypes(read(source))
    .replace(/^export (const|function|async function|class) (\w+)/gm, (_, kind, name) => {
      names.push(name);
      return `${kind} ${name}`;
    })
    // Stripping leaves the types' whitespace behind.
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n');
  return (
    `// GENERATED from ${source} by \`npm run sync:narration\`. Do not edit.\n` +
    `(function (root) {\n${code}\nconst api = { ${names.join(', ')} };\n` +
    `if (typeof module === 'object' && module.exports) module.exports = api;\nelse root.${globalName} = api;\n` +
    '})(globalThis);\n'
  );
}

/** A page script as a string, for the documents the mobile app builds. */
function asText(source, name) {
  return (
    `// GENERATED from ${source} by \`npm run sync:narration\`. Do not edit.\n` +
    `export const ${name} =\n  ${JSON.stringify(read(source))};\n`
  );
}

export function buildCopies() {
  return {
    'desktop/narration/core.js': asScript('src/lib/narration.ts', 'NarrationCore'),
    'desktop/renderer/shelfCore.js': asScript('src/lib/shelfCore.ts', 'ShelfCore'),
    'src/lib/narrationPageSource.ts': asText('desktop/renderer/narrationPage.js', 'NARRATION_PAGE_SOURCE'),
    'src/lib/pageTurnSource.ts': asText('desktop/renderer/pageTurn.js', 'PAGE_TURN_SOURCE'),
    'src/lib/readingPageSource.ts': asText('desktop/renderer/readingPage.js', 'READING_PAGE_SOURCE'),
  };
}

export const readCopy = read;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [path, content] of Object.entries(buildCopies())) {
    writeFileSync(new URL(path, root), content);
    console.log(`wrote ${path}`);
  }
}
