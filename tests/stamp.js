// Writes the current version into index.html, so browsers never mix files from two versions.
// Browsers cache each file separately; a new address (?v=...) makes them fetch the matching one.
// Runs by itself before `npm test` and `npm start`.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const read = (file) => readFileSync(join(root, file), 'utf8').replaceAll('\r\n', '\n'); // same result on every system

const modules = readdirSync(join(root, 'js')).filter((f) => f.endsWith('.js')).sort().map((f) => `js/${f}`);
const hash = createHash('sha256');
for (const file of ['style.css', 'themes.css', ...modules]) hash.update(`${file}\n${read(file)}`);
const version = hash.digest('hex').slice(0, 10);

// The import map redirects the plain `import './dom.js'` lines inside the modules.
const imports = modules.map((f) => `    "./${f}": "./${f}?v=${version}"`).join(',\n');
const before = read('index.html');
const after = before
  .replace(/<script type="importmap">[^]*?<\/script>/, `<script type="importmap">\n  { "imports": {\n${imports}\n  } }\n  </script>`)
  .replace(/"((?:style|themes)\.css|js\/app\.js)(?:\?v=\w*)?"(?!:)/g, `"$1?v=${version}"`);

if (!after.includes(`js/app.js?v=${version}" type="module"`)) throw new Error('index.html no longer has the expected tags');
if (after !== before) {
  writeFileSync(join(root, 'index.html'), after);
  console.log(`index.html is now at version ${version}`);
}
