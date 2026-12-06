import assert from 'node:assert/strict';
import {test} from 'node:test';

import {noControls, orbiting} from '../testing.js';
import {createGame, stepGame} from './game.js';
import {command, fastestTgo} from './guidance.js';
import {propagate} from './kepler.js';
import {lambert} from './lambert.js';
import {deltaV} from './ship.js';
import {AU, G0} from './units.js';

const MU_SUN = 1.32712440041e20;

test('Lambert matches a Hohmann-like transfer and reaches its target', async (t) => {
    const cases = [
        ['Earth to Mars, 179°', 1, 1.524, (179 * Math.PI) / 180],
        ['inner to outer, 90°', 1, 2.8, Math.PI / 2],
        ['retro geometry, 300°', 2.77, 1.3, (300 * Math.PI) / 180],
    ];
    for (const [name, r1Au, r2Au, angle] of cases) {
        await t.test(String(name), () => {
            const r1 = [Number(r1Au) * AU, 0, 0];
            const r2 = [Number(r2Au) * AU * Math.cos(Number(angle)), Number(r2Au) * AU * Math.sin(Number(angle)), 0];
            const a = ((Number(r1Au) + Number(r2Au)) * AU) / 2;
            const tof = Math.PI * Math.sqrt(a ** 3 / MU_SUN) * (Number(angle) / Math.PI);
            const solution = lambert(r1, r2, tof, MU_SUN);
            assert.ok(solution, 'a solution');
            const r = [...r1];
            const v = [...solution.v1];
            propagate(r, v, tof, MU_SUN, r, v);
            const miss = Math.hypot(...r.map((x, k) => x - r2[k]));
            assert.ok(miss < 1e-6 * AU, `missed by ${miss} m`);
            assert.ok(Math.hypot(...v.map((x, k) => x - solution.v2[k])) < 1e-3, 'v2 matches');
        });
    }
    assert.throws(() => lambert([AU, 0, 0], [0, AU, 0], -5, MU_SUN));
});

test('ZEM/ZEV in empty space: rest to rest takes sqrt(6 d / a) and reverses halfway', () => {
    // From rest, a(0) = 6d/T² and a(T) = -6d/T², so both fit when T = sqrt(6d/a).
    const d = 1e9;
    const accel = 3;
    const coast = (
        /** @type {number[]} */ r,
        /** @type {number[]} */ v,
        /** @type {number} */ _t,
        /** @type {number} */ dt,
        /** @type {number[]} */ outR,
        /** @type {number[]} */ outV,
    ) => {
        for (let k = 0; k < 3; k++) {
            outR[k] = r[k] + v[k] * dt;
            outV[k] = v[k];
        }
    };
    const arrival = (/** @type {number} */ _t, /** @type {number[]} */ outP, /** @type {number[]} */ outV) => {
        outP.splice(0, 3, d, 0, 0);
        outV.splice(0, 3, 0, 0, 0);
    };
    const tgo = fastestTgo(coast, arrival, [0, 0, 0], [0, 0, 0], 0, accel);
    assert.ok(Math.abs(tgo - Math.sqrt((6 * d) / accel)) / tgo < 1e-6, `${tgo}`);
    const start = command(coast, arrival, [0, 0, 0], [0, 0, 0], 0, tgo, [0, 0, 0]);
    assert.ok(Math.abs(start[0] - accel) < 1e-6 && start[0] > 0);
    // Halfway along the energy-optimal profile (x = d/2, v = 1.5 d / T) the command has fallen to zero.
    const half = command(coast, arrival, [d / 2, 0, 0], [(1.5 * d) / tgo, 0, 0], 0, tgo / 2, [0, 0, 0]);
    assert.ok(Math.abs(half[0]) < 1e-9, `${half[0]}`);
});

test('a torch ship flies itself from Mars orbit to a stop at Ceres', () => {
    const game = createGame();
    stepGame(game, noControls({start: 'mars'}), 1 / 60);
    orbiting(game);
    game.target = {kind: 'body', index: game.bodies.findIndex((b) => b.name === 'Ceres')};
    game.autopilot.accel = 0.3 * G0;
    const dv0 = deltaV(game.ship);
    stepGame(game, noControls({autopilot: true}), 1 / 60);
    assert.equal(game.autopilot.mode, 'transfer', game.autopilot.status);
    const t0 = game.time;
    let frames = 0;
    const phases = new Set();
    while (game.autopilot.mode === 'transfer' && frames < 20_000 && !game.ship.crashed) {
        stepGame(game, noControls({warpUp: true}), 0.1);
        frames++;
        phases.add(game.autopilot.status.split(' ·')[0]);
    }
    const days = (game.time - t0) / 86_400;
    // A real flip-and-burn: burning toward the target, a turn, then braking retrograde.
    for (const phase of ['Burning toward', 'Turning to', 'Braking for']) {
        assert.ok(phases.has(phase), `no "${phase}" phase in ${[...phases].join(', ')}`);
    }
    assert.equal(game.ship.crashed, null, game.ship.crashed ?? '');
    assert.equal(game.autopilot.mode, 'arrived', `${game.autopilot.status} after ${days.toFixed(2)} days, ${frames} frames`);
    // Mars to Ceres in 2210 at 0.3 g: a few days, as the brachistochrone formula suggests.
    assert.ok(days > 2 && days < 15, `${days} days`);
    const used = dv0 - deltaV(game.ship);
    assert.ok(used > 100_000 && used < 3_000_000, `used ${used} m/s`);
});
