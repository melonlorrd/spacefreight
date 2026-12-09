import assert from 'node:assert/strict';
import {test} from 'node:test';

import {noControls, orbiting} from '../testing.js';
import {steerClear} from './cruise.js';
import {createGame, stepGame} from './game.js';
import {command, fastestTgo} from './guidance.js';
import {propagate} from './kepler.js';
import {lambert} from './lambert.js';
import {between} from './math/quat.js';
import {deltaV} from './ship.js';
import {STATIONS} from './stations.js';
import {nearestCharted, selectTarget, targetRadius, targetTrack} from './targets.js';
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
    game.shipClass = 'torch';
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
    // Warp follows the real frame (0.1 s here), so the trip takes a few tens of thousands of frames.
    while (game.autopilot.mode === 'transfer' && frames < 100_000 && !game.ship.crashed) {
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

/**
 * A career started at a home station in a ship class, undocked as a player would, with raiders held off.
 * @param {'earth' | 'mars'} home
 * @param {string} shipClass
 */
function undocked(home, shipClass = 'torch') {
    const game = createGame();
    for (let i = 0; i < 4 && game.shipClass !== shipClass; i++) {
        stepGame(game, noControls({cycleClass: true}), 1 / 60);
    }
    stepGame(game, noControls({start: home}), 1 / 60);
    game.combat.next = Infinity;
    stepGame(game, noControls({dock: true}), 1 / 60);
    game.overlay = null;
    return game;
}

/**
 * Engages the autopilot on a target and flies until the transfer ends, then coasts or holds for some hours.
 * Returns the end of the transfer and the closest the ship then came to the target's surface.
 * @param {import('../types.js').Game} game
 * @param {import('../types.js').TargetRef} ref
 * @param {number} stretch
 * @param {number} hours
 */
function arrive(game, ref, stretch, hours) {
    selectTarget(game, ref);
    game.autopilot.accel = 0.3 * G0;
    game.autopilot.stretch = stretch;
    stepGame(game, noControls({autopilot: true}), 1 / 60);
    let frames = 0;
    while (game.autopilot.mode === 'transfer' && frames < 100_000 && !game.ship.crashed) {
        stepGame(game, noControls({warpUp: true}), 0.1);
        frames++;
    }
    const mode = game.autopilot.mode;
    const status = game.autopilot.status;
    const target = /** @type {import('../types.js').TargetRef} */ (game.target);
    const end = game.time + hours * 3600;
    let closest = Infinity;
    const p = [0, 0, 0];
    while (game.time < end && !game.ship.crashed && frames < 300_000) {
        stepGame(game, noControls({warpUp: true}), 0.1);
        frames++;
        targetTrack(game, target)(game.time, p, [0, 0, 0]);
        closest = Math.min(closest, Math.hypot(...p.map((x, k) => x - game.ship.position[k])) - targetRadius(game, target));
    }
    return {mode, status, after: game.autopilot.mode, crashed: game.ship.crashed, closest};
}

test('arrivals: orbit capture at large bodies, holding station by small ones, stable for hours after', async (t) => {
    const body = (/** @type {import('../types.js').Game} */ game, /** @type {string} */ name) => ({
        kind: /** @type {const} */ ('body'),
        index: game.bodies.findIndex((b) => b.name === name),
    });
    /** @type {[string, 'earth' | 'mars', string, (g: import('../types.js').Game) => import('../types.js').TargetRef, number, string][]} */
    const cases = [
        ['the Moon from Tsiolkovsky Yard, fastest', 'earth', 'torch', (g) => body(g, 'Moon'), 1, 'arrived'],
        ['Phobos from Hall Dock by clipper, economy: its L1 or L2 point', 'mars', 'clipper', (g) => body(g, 'Phobos'), 0, 'holding'],
        ['Deimos from Hall Dock by torch, fastest: by way of its no-burn zone', 'mars', 'torch', (g) => body(g, 'Deimos'), 1, 'holding'],
        ['Deimos from Hall Dock by tug, economy', 'mars', 'tug', (g) => body(g, 'Deimos'), 0, 'holding'],
        [
            'a charted rock from Tsiolkovsky Yard',
            'earth',
            'torch',
            (g) => ({kind: 'charted', index: nearestCharted(g, 1)[0]}),
            1,
            'holding',
        ],
    ];
    for (const [name, home, shipClass, target, stretch, want] of cases) {
        await t.test(name, () => {
            const game = undocked(home, shipClass);
            const result = arrive(game, target(game), stretch, 3);
            assert.equal(result.mode, want, result.status);
            assert.equal(result.crashed, null, result.crashed ?? '');
            assert.equal(result.after, want, 'still on station or in orbit');
            assert.ok(result.closest > 0, `cleared the surface: ${result.closest} m`);
        });
    }
});

test('a held rock can be landed on, and a held station docked at', async (t) => {
    await t.test('autoland', () => {
        const game = undocked('earth');
        const ref = {kind: /** @type {const} */ ('charted'), index: nearestCharted(game, 1)[0]};
        assert.equal(arrive(game, ref, 1, 0).mode, 'holding');
        stepGame(game, noControls({land: true}), 1 / 60);
        for (let i = 0; i < 100_000 && game.autopilot.mode === 'landing' && !game.ship.crashed; i++) {
            stepGame(game, noControls({warpUp: true}), 0.1);
        }
        assert.ok(game.ship.landed, game.ship.crashed ?? game.autopilot.status);
    });
    await t.test('dock', () => {
        const game = undocked('mars');
        assert.equal(arrive(game, {kind: 'station', index: 0}, 1, 0).mode, 'holding');
        stepGame(game, noControls({dock: true}), 1 / 60);
        assert.equal(game.ship.docked, 0, game.notices.map((n) => n.text).join(' / '));
    });
});

test('the fusion freighter spirals from Hall Dock down into Mars orbit', () => {
    const game = undocked('mars', 'freighter');
    selectTarget(game, {kind: 'body', index: game.bodies.findIndex((b) => b.name === 'Mars')});
    stepGame(game, noControls({autopilot: true}), 1 / 60);
    assert.equal(game.autopilot.phase, 'spiral', game.autopilot.status);
    for (let i = 0; i < 200_000 && game.autopilot.mode === 'transfer' && !game.ship.crashed; i++) {
        stepGame(game, noControls({warpUp: true}), 0.1);
    }
    assert.equal(game.ship.crashed, null, game.ship.crashed ?? '');
    assert.equal(game.autopilot.mode, 'arrived', game.autopilot.status);
});

test('the fusion freighter reaches Hall Dock from the Yard and holds there: empty on the 2x plan, loaded on the 3x plan', async (t) => {
    for (const [name, stretch, tonnes] of /** @type {[string, number, number][]} */ ([
        ['empty, 2x', 2, 0],
        ['1,000 t, 3x', 3, 1000],
    ])) {
        await t.test(name, () => {
            const game = undocked('earth', 'freighter');
            game.ship.cargo.freight = tonnes * 1000;
            game.ship.cargoMass = tonnes * 1000;
            selectTarget(game, {kind: 'station', index: STATIONS.findIndex((s) => s.name === 'Hall Dock')});
            game.autopilot.accel = 2 * G0;
            game.autopilot.stretch = stretch;
            stepGame(game, noControls({autopilot: true}), 1 / 60);
            assert.equal(game.autopilot.mode, 'transfer', game.autopilot.status);
            for (let i = 0; i < 400_000 && game.autopilot.mode === 'transfer' && !game.ship.crashed; i++) {
                stepGame(game, noControls({warpUp: i % 50 === 0}), 1 / 60);
            }
            assert.equal(game.ship.crashed, null, game.ship.crashed ?? '');
            assert.equal(game.autopilot.mode, 'holding', game.autopilot.status);
        });
    }
});

test('the fusion freighter is declined straight into Mars orbit from Earth, and told of the second leg', () => {
    const game = undocked('earth', 'freighter');
    selectTarget(game, {kind: 'body', index: game.bodies.findIndex((b) => b.name === 'Mars')});
    stepGame(game, noControls({autopilot: true}), 1 / 60);
    assert.equal(game.autopilot.mode, 'off');
    assert.match(game.autopilot.status, /drop straight into Mars's well .* then spiral down/);
});

test('engaged on a collision course with a rock, the autopilot brakes and holds rather than arriving into it', () => {
    // Not a torch: 30 km off a rock is deep in its no-burn zone, where only RCS may brake.
    const game = undocked('earth', 'clipper');
    selectTarget(game, {kind: 'charted', index: nearestCharted(game, 1)[0]});
    const target = /** @type {import('../types.js').TargetRef} */ (game.target);
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    targetTrack(game, target)(game.time, p, v);
    // 30 km out, closing at 300 m/s straight at the rock's centre.
    game.ship.position = p.map((x, k) => x + (k === 0 ? 30_000 : 0));
    game.ship.velocity = v.map((x, k) => x - (k === 0 ? 300 : 0));
    const result = arrive(game, target, 1, 1);
    assert.equal(result.crashed, null, result.crashed ?? '');
    assert.equal(result.mode, 'holding', result.status);
});

test('the fusion freighter, handed over far out and fast on an economy arc, brakes on its drive and holds with RCS to spare', () => {
    const game = undocked('earth', 'freighter');
    selectTarget(game, {kind: 'charted', index: nearestCharted(game, 1)[0]});
    const target = /** @type {import('../types.js').TargetRef} */ (game.target);
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    targetTrack(game, target)(game.time, p, v);
    // As an economy arc arrives: 470,000 km out, closing at 6.2 km/s, the nose already turned to brake.
    game.ship.position = p.map((x, k) => x + (k === 0 ? 470_000_000 : 0));
    game.ship.velocity = v.map((x, k) => x - (k === 0 ? 6_200 : 0));
    game.ship.attitude = between([0, 0, 1], [1, 0, 0]);
    const gas = game.ship.rcsGas;
    game.autopilot.stretch = 0;
    stepGame(game, noControls({autopilot: true}), 1 / 60);
    // Braking takes about a day and a half: longer than arrive() waits.
    for (let i = 0; i < 400_000 && game.autopilot.mode === 'transfer' && !game.ship.crashed; i++) {
        stepGame(game, noControls({warpUp: i % 10 === 0}), 0.1);
    }
    assert.equal(game.ship.crashed, null, game.ship.crashed ?? '');
    assert.equal(game.autopilot.mode, 'holding', game.autopilot.status);
    assert.ok(game.ship.rcsGas > 0.05 * gas, `${game.ship.rcsGas} kg of RCS gas left`);
});

test('big asteroids are in the way for every ship, small rocks only for the torch', async (t) => {
    // [name, class, body in the way, want steered round]
    const rows = [
        ['a freighter bound for Olbers Depot is steered round Vesta', 'freighter', 'Vesta', true],
        ['a freighter passes straight over Eros', 'freighter', 'Eros', false],
        ['a torch is steered round Eros', 'torch', 'Eros', true],
    ];
    for (const [name, shipClass, rock, want] of rows) {
        await t.test(/** @type {string} */ (name), () => {
            const game = undocked('earth', /** @type {import('../types.js').ShipClassId} */ (shipClass));
            selectTarget(game, {kind: 'station', index: STATIONS.findIndex((s) => s.name === 'Olbers Depot')});
            const s = game.states[game.bodies.findIndex((b) => b.name === rock)];
            // 3,000 km out, coasting at 300 m/s straight at its centre.
            game.ship.position = s.position.map((x, k) => x + (k === 0 ? 3_000_000 : 0));
            game.ship.velocity = s.velocity.map((x, k) => x - (k === 0 ? 300 : 0));
            game.autopilot.tgo = 86_400;
            game.autopilot.status = 'Transfer';
            steerClear(game, 0.05, 0.05);
            assert.equal(game.autopilot.status.startsWith('Steering clear'), want, game.autopilot.status);
        });
    }
});

test('a path through the Moon is bent round it: from beyond the Moon to Tsiolkovsky Yard', () => {
    const game = undocked('earth');
    const moon = game.bodies.findIndex((b) => b.name === 'Moon');
    const earth = game.bodies.findIndex((b) => b.name === 'Earth');
    const m = game.states[moon];
    const out = m.position.map((x, k) => x - game.states[earth].position[k]);
    const l = Math.hypot(...out);
    // 100,000 km beyond the Moon, the Yard on the far side of it.
    game.ship.position = m.position.map((x, k) => x + (out[k] / l) * 1e8);
    game.ship.velocity = [...m.velocity];
    selectTarget(game, {kind: 'station', index: 0});
    stepGame(game, noControls({autopilot: true}), 1 / 60);
    let steered = false;
    for (let i = 0; i < 200_000 && game.autopilot.mode === 'transfer' && !game.ship.crashed; i++) {
        stepGame(game, noControls({warpUp: true}), 1 / 60);
        steered ||= game.autopilot.status.startsWith('Steering clear');
    }
    assert.equal(game.ship.crashed, null, game.ship.crashed ?? '');
    assert.ok(steered, 'it steered round the Moon');
    assert.equal(game.autopilot.mode, 'holding', game.autopilot.status);
});

test('a timed plan the ship cannot afford is refused with the reason, not flown into the ground', () => {
    const game = createGame();
    while (game.shipClass !== 'tug') {
        stepGame(game, noControls({cycleClass: true}), 1 / 60);
    }
    stepGame(game, noControls({start: 'earth'}), 1 / 60);
    game.overlay = null;
    stepGame(game, noControls({dock: true}), 1 / 60);
    game.autopilot.stretch = 1;
    selectTarget(game, {kind: 'body', index: game.bodies.findIndex((b) => b.name === 'Moon')});
    stepGame(game, noControls({autopilot: true}), 1 / 60);
    assert.equal(game.autopilot.mode, 'off');
    assert.match(game.autopilot.status, /Not enough Δv for this plan.*Y for a slower plan/);
    assert.equal(game.ship.throttle, 0);
});

test('the fusion freighter reaches Hall Dock from the Yard by way of a staging orbit, however warp was stepped', () => {
    const game = undocked('earth', 'freighter');
    selectTarget(game, {kind: 'station', index: STATIONS.findIndex((s) => s.name === 'Hall Dock')});
    game.autopilot.stretch = 2;
    stepGame(game, noControls({autopilot: true}), 1 / 60);
    const phases = new Set();
    // Warp stepped every 30 frames of 0.1 s: before the staging orbit, this history met Mars at 2.8 km/s and failed.
    for (let i = 0; i < 400_000 && game.autopilot.mode === 'transfer' && !game.ship.crashed; i++) {
        stepGame(game, noControls({warpUp: i % 30 === 0}), 0.1);
        phases.add(game.autopilot.phase);
    }
    assert.equal(game.ship.crashed, null, game.ship.crashed ?? '');
    assert.equal(game.autopilot.mode, 'holding', game.autopilot.status);
    assert.ok(phases.has('spiral'), [...phases].join(', '));
});
