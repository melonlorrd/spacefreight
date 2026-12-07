import assert from 'node:assert/strict';
import {test} from 'node:test';

import {noControls} from '../testing.js';
import {createGame, stepGame} from './game.js';
import {buildHud} from './hud.js';
import {declutter} from './hudmarkers.js';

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

test('the autopilot panel shows the acceleration the drive can give: the limit for a torch, milli-g for the hauler', async (t) => {
    const cases = [
        ['torch', 'torch', /^0\.3 g \/ FASTEST$/],
        ['hauler', 'hauler', /^0\.08 milli-g \/ FASTEST$/],
        ['runner', 'runner', /^0\.08 g \/ FASTEST$/],
    ];
    for (const [name, shipClass, want] of cases) {
        await t.test(String(name), () => {
            const game = createGame();
            for (let i = 0; i < 8 && game.shipClass !== shipClass; i++) {
                stepGame(game, noControls({cycleClass: true}), 1 / 60);
            }
            stepGame(game, noControls({start: 'earth'}), 1 / 60);
            game.overlay = null;
            const rows = buildHud(game).right.flatMap((p) => p.rows);
            const row = rows.find((r) => 'label' in r && r.label === 'ACCEL / PLAN');
            assert.match(row && 'value' in row ? row.value : '', /** @type {RegExp} */ (want));
        });
    }
});
