import assert from 'node:assert/strict';
import {test} from 'node:test';

import {noControls, orbiting} from '../testing.js';
import {createGame, stepGame} from './game.js';
import {between} from './math/quat.js';
import {allCharted} from './populations.js';
import {shapeModel} from './shapes.js';
import {selectTarget} from './targets.js';

/**
 * A ship of a class near a body: hovering 5 km over it, still against its centre (so the ground turns under it), or
 * on a circular orbit at 1.3 radii, as an arrival leaves it. Then the autoland is engaged and flown out.
 * @param {import('../types.js').ShipClassId} classId
 * @param {(game: import('../types.js').Game) => number} find the body's index
 * @param {'hover' | 'orbit'} start
 */
function landFrom(classId, find, start) {
    const game = createGame();
    for (let i = 0; i < 5 && game.shipClass !== classId; i++) {
        stepGame(game, noControls({cycleClass: true}), 1 / 60);
    }
    stepGame(game, noControls({start: 'earth'}), 1 / 60);
    game.combat.next = Infinity;
    orbiting(game);
    const index = find(game);
    const def = game.bodies[index];
    const state = game.states[index];
    const up = [state.axes[0], state.axes[1], state.axes[2]];
    const r = shapeModel(/** @type {import('../types.js').Shape} */ (def.look.shape)).radiusAt([1, 0, 0]);
    if (start === 'hover') {
        game.ship.position = state.position.map((p, k) => p + up[k] * (r + 5000));
        game.ship.velocity = [...state.velocity];
    } else {
        const radius = 1.3 * Math.max(r, def.radius);
        const side = [-up[1], up[0], 0];
        const length = Math.hypot(side[0], side[1], side[2]);
        const speed = Math.sqrt(def.mu / radius);
        game.ship.position = state.position.map((p, k) => p + up[k] * radius);
        game.ship.velocity = state.velocity.map((v, k) => v + (side[k] / length) * speed);
    }
    game.ship.attitude = between([0, 0, 1], up);
    stepGame(game, noControls({land: true}), 1 / 60);
    if (game.autopilot.mode !== 'landing') {
        return {game, refused: game.autopilot.status};
    }
    for (let i = 0; i < 120_000 && game.autopilot.mode === 'landing' && !game.ship.crashed; i++) {
        stepGame(game, noControls({warpUp: i % 30 === 0}), 0.1);
    }
    return {game, refused: null};
}

/** @param {string} name */
const named = (name) => (/** @type {import('../types.js').Game} */ game) => game.bodies.findIndex((b) => b.name === name);

/** A charted rubble pile about 1 km across, loaded as the target. */
const rubble = (/** @type {import('../types.js').Game} */ game) => {
    const body = allCharted().find((b) => b.form === 'rubble' && b.diameter > 0.8 && b.diameter < 1.5);
    selectTarget(game, {kind: 'charted', index: allCharted().indexOf(/** @type {object} */ (body))});
    return /** @type {import('../types.js').TargetRef} */ (game.target).index;
};

test('the autoland sets every class down where it can land, and declines where it cannot, with the reason', async (t) => {
    // [name, class, body, start, want]: want is 'landed', or a pattern the refusal matches.
    const rows = [
        ['tug on Ceres from orbit, standing on its drive', 'tug', named('Ceres'), 'orbit', 'landed'],
        ['clipper on Vesta from orbit', 'clipper', named('Vesta'), 'orbit', 'landed'],
        ['pulse freighter on Pallas from a hover the ground turns under', 'pulse', named('Pallas'), 'hover', 'landed'],
        ['clipper on Eros from orbit', 'clipper', named('Eros'), 'orbit', 'landed'],
        ['fusion freighter on Chiron from orbit', 'freighter', named('Chiron'), 'orbit', 'landed'],
        ['tug on Deimos from orbit', 'tug', named('Deimos'), 'orbit', 'landed'],
        ['tug on Psyche from orbit, by way of a flat site', 'tug', named('Psyche'), 'orbit', 'landed'],
        ['torch on Chiron from orbit, on RCS alone', 'torch', named('Chiron'), 'orbit', 'landed'],
        ['fusion freighter on a 1 km rubble pile from orbit', 'freighter', rubble, 'orbit', 'landed'],
        ['torch on a 1 km rubble pile from orbit, on RCS', 'torch', rubble, 'orbit', 'landed'],
        [
            'fusion freighter declines Ceres',
            'freighter',
            named('Ceres'),
            'orbit',
            /cannot land on Ceres: its drive, loaded, cannot hold it/,
        ],
        ['torch declines Vesta', 'torch', named('Vesta'), 'orbit', /The torch cannot land on Vesta/],
    ];
    for (const [name, classId, find, start, want] of rows) {
        await t.test(/** @type {string} */ (name), () => {
            const {game, refused} = landFrom(
                /** @type {import('../types.js').ShipClassId} */ (classId),
                /** @type {(game: import('../types.js').Game) => number} */ (find),
                /** @type {'hover' | 'orbit'} */ (start),
            );
            if (want === 'landed') {
                assert.equal(refused, null, refused ?? '');
                assert.equal(game.ship.crashed, null, game.ship.crashed ?? '');
                assert.ok(game.ship.landed, game.autopilot.status);
            } else {
                assert.match(refused ?? game.autopilot.status, /** @type {RegExp} */ (want));
            }
        });
    }
});
