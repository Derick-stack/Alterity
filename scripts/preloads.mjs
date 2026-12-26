// Every page names all the files it starts with, so they arrive together in one trip. Without this the browser finds them in
// rounds (a file, then what that file imports, then what those import), up to seven trips one after another on a phone.
// After adding or removing an import, run: node scripts/preloads.mjs   (a unit test says when it's needed)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const STATIC = /^\s*(?:import|export)\s[^'"()]*?from\s*['"](\.[^'"]+)['"]|^\s*import\s*['"](\.[^'"]+)['"]/gm;
const LINK = /<link rel="modulepreload" href="[^"]+">\n/g;
const importsOf = file => [...readFileSync(join(root, file), 'utf8').matchAll(STATIC)].map(match => join(dirname(file), match[1] || match[2]));

/** Everything a page's code imports, nearest first. */
export function filesFor(html) {
  const page = html.match(/<body[^>]* data-page="(\w+)"/)?.[1];
  const own = readFileSync(join(root, 'js/boot.js'), 'utf8').match(new RegExp(`\\b${page}: \\['(\\w+)'`))?.[1];
  // boot.js and extras.js start on every page.
  const files = ['js/boot.js', ...(own ? [`js/pages/${own}.js`] : []), 'js/extras.js'];
  for (const file of files) for (const next of importsOf(file)) if (!files.includes(next)) files.push(next);
  return files;
}

/** The page with its list of files up to date. */
export function withPreloads(html) {
  const links = filesFor(html).map(file => `<link rel="modulepreload" href="${file}">\n`).join('');
  const start = '<script type="module" src="js/app.js"></script>\n';
  return html.replace(LINK, '').replace(start, start + links);
}

export const pages = () => readdirSync(root).filter(name => name.endsWith('.html')).map(name => [name, readFileSync(join(root, name), 'utf8')]);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [name, html] of pages()) if (withPreloads(html) !== html) { writeFileSync(join(root, name), withPreloads(html)); console.log(`updated ${name}`); }
}
