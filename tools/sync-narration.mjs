/**
 * Copies the read-aloud code between the two apps, so it is written once:
 *   src/lib/narration.ts               -> desktop/narration/core.js
 *   desktop/renderer/narrationPage.js  -> src/lib/narrationPageSource.ts
 *
 * `npm run sync:narration` writes the copies; tests/narrationSync.test.ts
 * fails when they are stale.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8').replace(/\r\n/g, '\n');

export function buildCopies() {
  const names = [];
  const core = stripTypeScriptTypes(read('src/lib/narration.ts'))
    .replace(/^export (const|function|async function|class) (\w+)/gm, (_, kind, name) => {
      names.push(name);
      return `${kind} ${name}`;
    })
    // Stripping leaves the types' whitespace behind.
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n');
  return {
    'desktop/narration/core.js':
      '// GENERATED from src/lib/narration.ts by `npm run sync:narration`. Do not edit.\n' +
      `(function (root) {\n${core}\nconst api = { ${names.join(', ')} };\n` +
      "if (typeof module === 'object' && module.exports) module.exports = api;\nelse root.NarrationCore = api;\n" +
      '})(globalThis);\n',
    'src/lib/narrationPageSource.ts':
      '// GENERATED from desktop/renderer/narrationPage.js by `npm run sync:narration`. Do not edit.\n' +
      `export const NARRATION_PAGE_SOURCE =\n  ${JSON.stringify(read('desktop/renderer/narrationPage.js'))};\n`,
  };
}

export const readCopy = read;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [path, content] of Object.entries(buildCopies())) {
    writeFileSync(new URL(path, root), content);
    console.log(`wrote ${path}`);
  }
}
