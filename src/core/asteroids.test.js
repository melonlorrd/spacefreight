import assert from 'node:assert/strict';
import {test} from 'node:test';

import {noControls, orbiting} from '../testing.js';
import {chartedBody, SOLAR_SYSTEM} from './asteroids.js';
import {judgeTouchdown, MAX_SINK, spinVector} from './contact.js';
import {createStates, poleAxes, updateStates} from './ephemeris.js';
import {createGame, stepGame} from './game.js';
import {between} from './math/quat.js';
import {allCharted, catalogue, charted, POPULATIONS, powerLawDiameter} from './populations.js';
import {heightAbove, masconAcceleration, shapeModel} from './shapes.js';
import {selectTarget} from './targets.js';
import {DEG, KM} from './units.js';

/** @param {string} name */
function body(name) {
    const found = SOLAR_SYSTEM.find((b) => b.name === name);
    if (!found) {
        throw new Error(name);
    }
    return found;
}

test('shapes are deterministic and close around their centre', async (t) => {
    for (const name of ['Itokawa', 'Eros', 'Bennu', 'Hektor', 'Ceres']) {
        await t.test(name, () => {
            const shape = /** @type {import('../types.js').Shape} */ (body(name).look.shape);
            const a = shapeModel(shape);
            const again = shapeModel({...shape});
            assert.deepEqual(Array.from(a.mesh.positions.subarray(0, 30)), Array.from(again.mesh.positions.subarray(0, 30)));
            for (const d of [
                [1, 0, 0],
                [0, -1, 0],
                [0, 0, 1],
                [0.6, 0.48, -0.64],
            ]) {
                const r = a.radiusAt(d);
                assert.ok(r > 0 && Number.isFinite(r), `${name} radius ${r}`);
                assert.ok(
                    heightAbove(
                        shape,
                        d.map((x) => x * r * 0.9),
                    ) < 0,
                    'inside below the surface',
                );
                assert.ok(
                    heightAbove(
                        shape,
                        d.map((x) => x * r * 1.1),
                    ) > 0,
                    'outside above it',
                );
            }
            assert.equal(a.mesh.indices.length % 3, 0);
            assert.ok(Math.max(...a.mesh.indices) < a.mesh.positions.length / 3);
        });
    }
});

test('mascon gravity tends to a point mass far away', () => {
    const def = body('Eros');
    const shape = /** @type {import('../types.js').Shape} */ (def.look.shape);
    const r = 20 * def.radius;
    const a = masconAcceleration(shape, def.mu, [r, 0, 0], [0, 0, 0]);
    const point = def.mu / (r * r);
    assert.ok(Math.abs(-a[0] - point) / point < 0.01, `${-a[0]} vs ${point}`);
    // Near the long end of Eros the pull is lumpy but of the right order: tens of µm/s² to a few mm/s².
    const near = masconAcceleration(shape, def.mu, [def.radius * 1.1, 0, 0], [0, 0, 0]);
    const g = Math.hypot(...near);
    assert.ok(g > 1e-5 && g < 1e-2, `${g} m/s²`);
});

test('the Main Belt has its Kirkwood gaps', () => {
    const belt = catalogue(POPULATIONS.findIndex((p) => p.code === 'M'));
    for (const gap of [2.5, 2.82, 2.95, 3.27]) {
        const inside = belt.filter((b) => Math.abs(b.a - gap) < 0.02).length;
        const beside = belt.filter((b) => Math.abs(b.a - (gap - 0.06)) < 0.02).length;
        assert.equal(inside, 0, `bodies inside the ${gap} AU gap`);
        assert.ok(beside > 0 || gap > 3.2, `bodies beside the ${gap} AU gap`);
    }
});

test('trojans lead and trail Jupiter by about 60°', async (t) => {
    const states = updateStates(SOLAR_SYSTEM, 7e9, createStates(SOLAR_SYSTEM));
    const jupiter = states[SOLAR_SYSTEM.findIndex((b) => b.name === 'Jupiter')].position;
    const lj = Math.atan2(jupiter[1], jupiter[0]) / DEG;
    for (const [code, sign] of [
        ['T', 1],
        ['U', -1],
    ]) {
        await t.test(String(code), () => {
            const population = POPULATIONS.findIndex((p) => p.code === code);
            const def = chartedBody(catalogue(population)[0]);
            const s = updateStates([SOLAR_SYSTEM[0], def], 7e9, createStates([SOLAR_SYSTEM[0], def]))[1].position;
            let gap = Math.atan2(s[1], s[0]) / DEG - lj;
            gap = ((gap + 540) % 360) - 180;
            assert.ok(Math.abs(gap - Number(sign) * 60) < 35, `${code} at ${gap.toFixed(1)}° from Jupiter`);
        });
    }
});

test('sizes follow the power law and catalogues are stable', () => {
    assert.ok(Math.abs(powerLawDiameter(1, 100, 0) - 1) < 1e-12);
    assert.ok(Math.abs(powerLawDiameter(1, 100, 0.999999) - 100) / 100 < 0.05);
    const sizes = allCharted()
        .filter((b) => POPULATIONS[b.population].code === 'M')
        .map((b) => b.diameter);
    const big = sizes.filter((d) => d > 3).length;
    const bigger = sizes.filter((d) => d > 6).length;
    // N(>D) ∝ D^-2.5: doubling D divides the count by 2^2.5 ≈ 5.7.
    assert.ok(big / bigger > 4 && big / bigger < 8, `ratio ${big / bigger}`);
    assert.deepEqual(charted(1, 42), charted(1, 42));
});

test('touchdown limits', async (t) => {
    const states = updateStates(SOLAR_SYSTEM, 7e9, createStates(SOLAR_SYSTEM));
    // A smooth spheroid, so the ground under the legs is level.
    const index = SOLAR_SYSTEM.findIndex((b) => b.name === 'Hygiea');
    const def = SOLAR_SYSTEM[index];
    const state = states[index];
    const up = [state.axes[6], state.axes[7], state.axes[8]];
    const cases = [
        ['gentle, upright, gear down', 0.5, 0, true, true],
        ['too fast', MAX_SINK + 0.5, 0, true, false],
        ['gear up, a nudge', 0.5, 0, false, false],
        ['tilted 30°', 0.3, 30, true, false],
    ];
    for (const [name, sink, tilt, gear, want] of cases) {
        await t.test(String(name), () => {
            const game = createGame();
            const ship = game.ship;
            const r = shapeModel(/** @type {any} */ (def.look.shape)).radiusAt([0, 0, 1]);
            ship.position = state.position.map((p, k) => p + up[k] * (r + ship.length / 2));
            const v = Number(sink);
            ship.velocity = state.velocity.map((x, k) => x - up[k] * v);
            const nose =
                Number(tilt) === 0
                    ? up
                    : [
                          up[0] * Math.cos(Number(tilt) * DEG) + state.axes[0] * Math.sin(Number(tilt) * DEG),
                          up[1] * Math.cos(Number(tilt) * DEG) + state.axes[1] * Math.sin(Number(tilt) * DEG),
                          up[2] * Math.cos(Number(tilt) * DEG) + state.axes[2] * Math.sin(Number(tilt) * DEG),
                      ];
            ship.attitude = between([0, 0, 1], nose);
            ship.gear = Boolean(gear);
            assert.equal(judgeTouchdown(def, state, ship).landed, want);
        });
    }
});

/**
 * Puts the ship a few kilometres above a body, matched to its motion, and lets the autoland bring it down.
 * @param {import('../types.js').Game} game
 * @param {number} index
 * @param {number} height
 */
function landOn(game, index, height) {
    const def = game.bodies[index];
    const state = game.states[index];
    const shape = /** @type {import('../types.js').Shape} */ (def.look.shape);
    const dir = [state.axes[0], state.axes[1], state.axes[2]];
    const r = shapeModel(shape).radiusAt([1, 0, 0]);
    game.ship.position = state.position.map((p, k) => p + dir[k] * (r + height));
    game.ship.velocity = [...state.velocity];
    game.ship.attitude = between([0, 0, 1], dir);
    stepGame(game, noControls({land: true}), 1 / 60);
    assert.equal(game.autopilot.mode, 'landing', game.autopilot.status);
    for (let i = 0; i < 40_000 && game.autopilot.mode === 'landing' && !game.ship.crashed; i++) {
        stepGame(game, noControls({warpUp: i % 30 === 0}), 0.1);
    }
}

test('autoland sets a ship down on a 1 km rubble pile', () => {
    const game = createGame();
    stepGame(game, noControls({start: 'earth'}), 1 / 60);
    orbiting(game);
    const rubble = allCharted().find((b) => b.form === 'rubble' && b.diameter > 0.8 && b.diameter < 1.5);
    assert.ok(rubble, 'a charted rubble pile about 1 km across');
    selectTarget(game, {kind: 'charted', index: allCharted().indexOf(rubble)});
    const index = /** @type {import('../types.js').TargetRef} */ (game.target).index;
    landOn(game, index, 2 * KM);
    assert.equal(game.ship.crashed, null, game.ship.crashed ?? '');
    assert.ok(game.ship.landed, game.autopilot.status);
    assert.equal(game.ship.landed.body, index);
});

// Open (docs/roadmap.md): from above Eros's long-axis tip, where co-rotation needs almost as much push as gravity
// gives, the autoland closes too slowly and drifts. The 1 km rubble pile above lands.
test('autoland sets a ship down on Eros', () => {
    const game = createGame();
    stepGame(game, noControls({start: 'earth'}), 1 / 60);
    orbiting(game);
    landOn(
        game,
        game.bodies.findIndex((b) => b.name === 'Eros'),
        5 * KM,
    );
    assert.equal(game.ship.crashed, null, game.ship.crashed ?? '');
    assert.ok(game.ship.landed, game.autopilot.status);
});

test('tumblers precess: the spin vector is the rate of change of the attitude, and some small bodies tumble', () => {
    const tumblers = allCharted().filter((b) => b.tumble);
    assert.ok(tumblers.length > 0, 'some charted bodies tumble');
    assert.ok(
        tumblers.every((b) => b.diameter < 5),
        'only small ones',
    );
    const body = chartedBody(tumblers[0]);
    const t = 1e6;
    const h = 1;
    const before = poleAxes(body, t - h);
    const after = poleAxes(body, t + h);
    const now = poleAxes(body, t);
    // ω× = Ṙ Rᵀ, from central differences of the axes (column-major: column j is axes[3j..3j+2]).
    const dot = (/** @type {number} */ i, /** @type {number} */ j) => {
        let sum = 0;
        for (let k = 0; k < 3; k++) {
            sum += ((after[3 * k + i] - before[3 * k + i]) / (2 * h)) * now[3 * k + j];
        }
        return sum;
    };
    const omega = [dot(2, 1), dot(0, 2), dot(1, 0)];
    const spin = spinVector(body, {position: [0, 0, 0], velocity: [0, 0, 0], axes: now});
    for (let k = 0; k < 3; k++) {
        assert.ok(Math.abs(omega[k] - spin[k]) < 1e-9 + 1e-6 * Math.hypot(...spin), `ω ${omega} vs spin ${spin}`);
    }
});
