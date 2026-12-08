import assert from 'node:assert/strict';
import {test} from 'node:test';

import {noControls} from '../testing.js';
import {createGame, stepGame} from './game.js';
import {screenOf} from './hudscreens.js';
import {STATIONS} from './stations.js';

/**
 * A career at a home in a class, docked, with the comms board open and its windows worked out.
 * @param {'earth' | 'mars'} home
 * @param {import('../types.js').ShipClassId} classId
 */
function boardAt(home, classId) {
    const game = createGame();
    for (let i = 0; i < 5 && game.shipClass !== classId; i++) {
        stepGame(game, noControls({cycleClass: true}), 1 / 60);
    }
    stepGame(game, noControls({start: home}), 1 / 60);
    game.combat.next = Infinity;
    game.overlay = 'comms';
    for (let i = 0; i < 2000; i++) {
        const rows = screenOf(game)?.rows ?? [];
        if (
            rows.some((r) => 'section' in r && r.section.startsWith('WINDOWS')) &&
            !rows.some((r) => 'detail' in r && r.detail === 'working out')
        ) {
            break;
        }
        stepGame(game, noControls(), 1 / 60);
    }
    return /** @type {import('../types.js').ScreenRow[]} */ (screenOf(game)?.rows ?? []);
}

/**
 * @param {import('../types.js').ScreenRow[]} rows
 * @param {string} name
 */
const windowOf = (rows, name) => {
    const row = rows.find((r) => 'text' in r && r.text === name && 'detail' in r);
    return row && 'detail' in row ? row.detail : undefined;
};

test('the comms board says when each other station opens for the ship flown now', async (t) => {
    // [name, home, class, station, want]: want matches the station's window, or undefined when it is not listed.
    const rows = [
        ['a clipper at the Yard waits for Hall Dock', 'earth', 'clipper', 'Hall Dock', /^in \d+ days · 2210-/],
        ['a torch can go anywhere now', 'earth', 'torch', 'Hall Dock', /^open now$/],
        ['a torch can reach Huygens Landing now', 'earth', 'torch', 'Huygens Landing', /^open now$/],
        ['a ship at Mars lists no window to Mars', 'mars', 'clipper', 'Hall Dock', undefined],
        ['nor to the Yard from the Yard', 'earth', 'clipper', 'Tsiolkovsky Yard', undefined],
    ];
    for (const [name, home, classId, station, want] of rows) {
        await t.test(/** @type {string} */ (name), () => {
            const board = boardAt(/** @type {'earth' | 'mars'} */ (home), /** @type {import('../types.js').ShipClassId} */ (classId));
            assert.ok(STATIONS.some((s) => s.name === station));
            const found = windowOf(board, /** @type {string} */ (station));
            if (want === undefined) {
                assert.equal(found, undefined, found);
            } else {
                assert.match(found ?? '', /** @type {RegExp} */ (want));
            }
        });
    }
});
