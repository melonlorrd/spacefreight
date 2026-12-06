import assert from 'node:assert/strict';
import {test} from 'node:test';

import {declutter} from './hud.js';

/**
 * @param {number} x
 * @param {number} y
 * @param {string} label
 * @param {'body' | 'ship'} [kind]
 * @returns {import('../types.js').Marker}
 */
function marker(x, y, label, kind = 'body') {
    return {x, y, label, detail: '1.0 AU', kind};
}

test('overlapping marker labels are thinned, the ship and target first', async (t) => {
    const cases = [
        ['apart', [marker(0, 0, 'MARS'), marker(0, 100, 'EARTH')], ['MARS', 'EARTH']],
        ['the later one yields', [marker(0, 0, 'MARS'), marker(5, 5, 'PHOBOS')], ['MARS', '']],
        ['the ship wins', [marker(0, 0, 'MARS'), marker(5, 5, 'SHIP', 'ship')], ['', 'SHIP']],
        ['side by side clear', [marker(0, 0, 'MARS'), marker(200, 0, 'DEIMOS')], ['MARS', 'DEIMOS']],
    ];
    for (const [name, input, want] of cases) {
        await t.test(String(name), () => {
            const out = declutter(/** @type {any} */ (input));
            assert.deepEqual(
                out.map((m) => m.label),
                want,
            );
            assert.equal(out.length, /** @type {any} */ (input).length, 'brackets are kept');
        });
    }
});
