import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {join, relative} from 'node:path';
import {test} from 'node:test';

const SRC = import.meta.dirname;
const ROOT = join(SRC, '..');

/**
 * Every file under dir, as paths relative to dir.
 * @param {string} dir
 * @returns {string[]}
 */
function walk(dir) {
    return readdirSync(dir, {withFileTypes: true}).flatMap((entry) => {
        const path = join(dir, entry.name);
        return entry.isDirectory() ? walk(path).map((p) => relative(dir, join(dir, entry.name, p))) : [relative(dir, path)];
    });
}

/** Source files (not tests) under a layer, with comments stripped. */
function layer(/** @type {string} */ prefix) {
    return walk(SRC)
        .filter((p) => p.startsWith(prefix) && p.endsWith('.js') && !p.endsWith('.test.js'))
        .map((p) => ({path: p, code: stripComments(readFileSync(join(SRC, p), 'utf8'))}));
}

/** @param {string} code */
function stripComments(code) {
    return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

/**
 * Code with the text of its string literals taken out, so words in messages (a launch "window") are not taken for
 * globals; a template literal keeps its \${…} expressions, which are code.
 * @param {string} code
 */
function stripStrings(code) {
    return code
        .replace(/`(?:\\.|\$\{[^}]*\}|[^`\\])*`/g, (t) => [...t.matchAll(/\$\{([^}]*)\}/g)].map((m) => m[1]).join(';'))
        .replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g, "''");
}

/**
 * @param {{path: string, code: string}[]} files
 * @param {RegExp} pattern
 * @param {string} rule
 */
function assertNone(files, pattern, rule) {
    const offenders = files.filter((f) => pattern.test(f.code)).map((f) => f.path);
    assert.deepEqual(offenders, [], `${rule}: ${offenders.join(', ')}`);
}

test('core imports nothing from ui or platform', () => {
    assertNone(layer('core/'), /from\s+['"][^'"]*\/(ui|platform)\//, 'core must stay pure');
});

test('core uses no browser globals, clock or Math.random', () => {
    assertNone(
        layer('core/').map((f) => ({...f, code: stripStrings(f.code)})),
        /(?<![.\w])(window|document|navigator|localStorage|sessionStorage|fetch|requestAnimationFrame|performance)\b(?!\s*:)|Date\.now|new Date\(|Math\.random/,
        'core must take time, randomness and the outside world as parameters',
    );
});

test('ui imports nothing from platform', () => {
    assertNone(layer('ui/'), /from\s+['"][^'"]*\/platform\//, 'ui renders what it is handed');
});

test('platform imports nothing from core or ui', () => {
    assertNone(layer('platform/'), /from\s+['"][^'"]*\/(core|ui)\//, 'platform wraps the browser only');
});

test('WGSL lives only in ui/shaders', () => {
    const outside = [...layer('core/'), ...layer('platform/'), ...layer('ui/').filter((f) => !f.path.startsWith('ui/shaders/'))];
    assertNone(outside, /@(vertex|fragment|compute)\b/, 'shaders belong in ui/shaders');
});

test('there are no image assets: everything is procedural', () => {
    // README screenshots in docs/screenshots document the game; the game never loads them and the build leaves them out.
    const images = walk(ROOT).filter(
        (p) =>
            !p.startsWith('node_modules') &&
            !p.startsWith('.git') &&
            !p.startsWith('dist') &&
            !p.startsWith('.direnv') &&
            !p.startsWith('docs/screenshots/') &&
            /\.(png|jpe?g|gif|webp|avif|ktx2?|dds|hdr|exr)$/i.test(p),
    );
    assert.deepEqual(images, []);
    const sources = walk(join(ROOT, 'src')).filter((p) => p.endsWith('.js') && !p.endsWith('.test.js'));
    for (const file of sources) {
        assert.ok(!/screenshots\//.test(readFileSync(join(ROOT, 'src', file), 'utf8')), `${file} must not load screenshots`);
    }
});
