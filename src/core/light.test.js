import assert from 'node:assert/strict';
import {test} from 'node:test';

import {BODIES, bodyIndex} from './bodies.js';
import {createStates, updateStates} from './ephemeris.js';
import {discOverlap, planetshine, sunlight} from './light.js';
import {galacticFrame} from './sky.js';
import {KM} from './units.js';

const states = updateStates(BODIES, 7e9, createStates(BODIES));
const earth = bodyIndex(BODIES, 'Earth');

/** A point at height h above Earth along unit direction dir. */
function aboveEarth(/** @type {number[]} */ dir, /** @type {number} */ h) {
    const r = BODIES[earth].radius + h;
    return states[earth].position.map((p, k) => p + dir[k] * r);
}

const toSun = (() => {
    const p = states[earth].position;
    const d = Math.hypot(...p);
    return p.map((x) => -x / d);
})();

test('sunlight: day side, night side and the edge of the shadow', async (t) => {
    const cases = [
        ['noon over Earth', aboveEarth(toSun, 400 * KM), 1, 1],
        [
            "midnight in Earth's shadow",
            aboveEarth(
                toSun.map((x) => -x),
                400 * KM,
            ),
            0,
            1e-12,
        ],
    ];
    for (const [name, point, low, high] of cases) {
        await t.test(String(name), () => {
            const light = sunlight(BODIES, states, /** @type {number[]} */ (point));
            assert.ok(light.visible >= Number(low) && light.visible <= Number(high), `visible ${light.visible}`);
            assert.ok(light.irradiance >= 0 && light.irradiance < 1500);
        });
    }
});

test('sunlight fades through the penumbra rather than switching', () => {
    // Walk sideways out of the shadow behind Earth: the light must rise through intermediate values.
    const side = [-toSun[1], toSun[0], 0].map((x) => x / Math.hypot(toSun[0], toSun[1]));
    const behind = states[earth].position.map((p, k) => p - toSun[k] * 1_000_000 * KM);
    const seen = [];
    for (let s = 0; s <= 40; s++) {
        const offset = 5_000 * KM + s * 200 * KM;
        seen.push(
            sunlight(
                BODIES,
                states,
                behind.map((p, k) => p + side[k] * offset),
            ).visible,
        );
    }
    assert.ok(seen[0] < 0.5 && seen[seen.length - 1] === 1, `${seen[0]} .. ${seen[seen.length - 1]}`);
    assert.ok(
        seen.some((v) => v > 0.05 && v < 0.95),
        'penumbra',
    );
    for (let i = 1; i < seen.length; i++) {
        assert.ok(seen[i] >= seen[i - 1] - 1e-12, 'monotonic');
    }
});

test('Earthshine in low orbit over the day side is about 500 W/m^2', () => {
    const shine = planetshine(BODIES, states, aboveEarth(toSun, 400 * KM));
    assert.equal(BODIES[shine.index].name, 'Earth');
    // Geometric albedo 0.434 (NSSDC) at full phase from 400 km: 0.434 * 1361 * (6378/6778)^2, about 520 W/m^2.
    assert.ok(shine.irradiance > 450 && shine.irradiance < 600, `${shine.irradiance}`);
});

test('discOverlap covers apart, inside and partial cases', async (t) => {
    const cases = [
        ['apart', 1, 1, 3, 0],
        ['touching', 1, 1, 2, 0],
        ['concentric small inside', 2, 1, 0, Math.PI],
        ['half-way', 1, 1, 0, Math.PI],
    ];
    for (const [name, a, b, c, want] of cases) {
        await t.test(String(name), () => assert.ok(Math.abs(discOverlap(Number(a), Number(b), Number(c)) - Number(want)) < 1e-12));
    }
    const partial = discOverlap(1, 1, 1);
    assert.ok(Math.abs(partial - ((2 * Math.PI) / 3 - Math.sqrt(3) / 2)) < 1e-12, `${partial}`);
});

test('the galactic pole is about 60° from the ecliptic pole', () => {
    const {pole, centre} = galacticFrame();
    const tilt = (Math.acos(pole[2]) * 180) / Math.PI;
    assert.ok(Math.abs(tilt - 60.19) < 0.1, `${tilt}`);
    assert.ok(Math.abs(pole[0] * centre[0] + pole[1] * centre[1] + pole[2] * centre[2]) < 1e-5);
    // The galactic centre lies a few degrees south of the ecliptic, in Sagittarius.
    assert.ok(centre[2] < 0 && centre[2] > -0.15, `${centre[2]}`);
});
