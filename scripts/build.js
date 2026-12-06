// Copies the files the browser needs into dist/ for GitHub Pages, leaving out tests and test helpers.

import {cpSync, existsSync, rmSync, writeFileSync} from 'node:fs';
import {basename, join} from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const OUT = join(ROOT, 'dist');
const ENTRIES = ['index.html', 'style.css', 'fonts', 'src'];

rmSync(OUT, {recursive: true, force: true});
for (const entry of ENTRIES) {
    cpSync(join(ROOT, entry), join(OUT, entry), {recursive: true, filter: (path) => !isTestOnly(path)});
}
// Pages would otherwise run Jekyll, which skips some files and adds nothing here.
writeFileSync(join(OUT, '.nojekyll'), '');
if (!existsSync(join(OUT, 'src', 'main.js'))) {
    throw new Error(`build is missing "${join(OUT, 'src', 'main.js')}"`);
}
console.log(`built ${OUT}`);

/** @param {string} path */
function isTestOnly(path) {
    const name = basename(path);
    return name.endsWith('.test.js') || name === 'testing.js';
}
