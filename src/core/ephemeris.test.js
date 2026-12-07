import assert from 'node:assert/strict';
import {test} from 'node:test';

import {BODIES, bodyIndex} from './bodies.js';
import {bodyState, createStates, treeOf, updateStates} from './ephemeris.js';
import {secondsSinceJ2000} from './time.js';
import {AU, DEG, KM, SECONDS_PER_DAY} from './units.js';

/** @param {number} t */
function statesAt(t) {
    return updateStates(BODIES, t, createStates(BODIES));
}

/**
 * @param {number[]} a
 * @param {number[]} b
 */
function angleBetween(a, b) {
    const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    return Math.acos(Math.max(-1, Math.min(1, d / (Math.hypot(...a) * Math.hypot(...b)))));
}

/**
 * @param {number[]} a
 * @param {number[]} b
 */
function minus(a, b) {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

test('planets at J2000 match JPL DE positions', async (t) => {
    // Heliocentric ecliptic J2000 positions at 2000-01-01 12:00 TDB from JPL Horizons (DE441), in AU, fetched
    // 2026-12-05. Standish's tables are good to arcminutes for the inner planets and about 0.3° for Saturn.
    const cases = [
        ['Mars', [1.390715921746351, -0.01341631815101244, -0.03446766277581799], 0.002],
        ['Jupiter', [4.001177435589426, 2.938575782470499, -0.101785283451815], 0.02],
        ['Saturn', [6.406410428378656, 6.569988452110556, -0.3690759730763678], 0.06],
        ['Moon', [-0.1790843809223965, 0.9654035607264573, 0.0002383726922995396], 0.0005],
    ];
    const states = statesAt(0);
    for (const [name, want, tolerance] of cases) {
        await t.test(String(name), () => {
            const p = states[bodyIndex(BODIES, String(name))].position.map((x) => x / AU);
            const gap = Math.hypot(...minus(p, /** @type {number[]} */ (want)));
            assert.ok(gap < Number(tolerance), `${name} at ${p.map((x) => x.toFixed(4))}, ${gap.toFixed(5)} AU off`);
        });
    }
});

test('the Moon is opposite the Sun at the lunar eclipse of 2000-01-21', () => {
    const t = secondsSinceJ2000({year: 2000, month: 1, day: 21}) + 4.73 * 3600;
    const states = statesAt(t);
    const earth = states[bodyIndex(BODIES, 'Earth')];
    const moon = states[bodyIndex(BODIES, 'Moon')];
    const sun = states[bodyIndex(BODIES, 'Sun')];
    const elongation = angleBetween(minus(moon.position, earth.position), minus(sun.position, earth.position)) / DEG;
    assert.ok(elongation > 177, `elongation ${elongation.toFixed(2)}°`);
});

test('moons stay at their real distances', async (t) => {
    const cases = [
        ['Moon', 'Earth', 356_000, 407_000],
        ['Phobos', 'Mars', 9_234, 9_518],
        ['Io', 'Jupiter', 419_900, 423_500],
        ['Titan', 'Saturn', 1_186_000, 1_258_000],
        ['Charon', 'Pluto', 19_590, 19_610],
    ];
    for (const [moon, planet, low, high] of cases) {
        await t.test(String(moon), () => {
            for (let day = 0; day < 40; day += 0.7) {
                const states = statesAt(secondsSinceJ2000({year: 2210, month: 1, day: 1}) + day * SECONDS_PER_DAY);
                const d =
                    Math.hypot(
                        ...minus(states[bodyIndex(BODIES, String(moon))].position, states[bodyIndex(BODIES, String(planet))].position),
                    ) / KM;
                assert.ok(d >= Number(low) && d <= Number(high), `${moon} at ${d.toFixed(0)} km on day ${day}`);
            }
        });
    }
});

test('velocities match how positions move', async (t) => {
    const t0 = secondsSinceJ2000({year: 2210, month: 3, day: 14});
    const h = 10;
    const before = statesAt(t0 - h);
    const after = statesAt(t0 + h);
    const now = statesAt(t0);
    for (const body of BODIES) {
        await t.test(body.name, () => {
            const i = bodyIndex(BODIES, body.name);
            const fd = minus(after[i].position, before[i].position).map((x) => x / (2 * h));
            const v = now[i].velocity;
            const gap = Math.hypot(...minus(fd, v));
            assert.ok(gap <= 1e-4 * Math.max(1, Math.hypot(...v)), `${body.name}: ${gap} m/s off at ${Math.hypot(...v)} m/s`);
        });
    }
});

test('body axes are orthonormal rotations', () => {
    const states = statesAt(secondsSinceJ2000({year: 2210, month: 1, day: 1}));
    for (const [i, s] of states.entries()) {
        const m = s.axes;
        const cols = [m.slice(0, 3), m.slice(3, 6), m.slice(6, 9)];
        for (const [a, b, want] of [
            [0, 0, 1],
            [1, 1, 1],
            [2, 2, 1],
            [0, 1, 0],
            [1, 2, 0],
            [0, 2, 0],
        ]) {
            const d = cols[a][0] * cols[b][0] + cols[a][1] * cols[b][1] + cols[a][2] * cols[b][2];
            assert.ok(Math.abs(d - want) < 1e-12, `${BODIES[i].name} columns ${a}, ${b}`);
        }
        const c = cols[0];
        const cross = [c[1] * cols[1][2] - c[2] * cols[1][1], c[2] * cols[1][0] - c[0] * cols[1][2], c[0] * cols[1][1] - c[1] * cols[1][0]];
        assert.ok(Math.hypot(...minus(cross, cols[2])) < 1e-12, `${BODIES[i].name} is right-handed`);
    }
});

test('rotation: tilts and the prime meridians', () => {
    const states = statesAt(0);
    const earth = states[bodyIndex(BODIES, 'Earth')];
    const tilt = Math.acos(earth.axes[8]) / DEG;
    assert.ok(Math.abs(tilt - 23.44) < 0.01, `Earth's obliquity ${tilt}`);
    const saturnTilt = Math.acos(states[bodyIndex(BODIES, 'Saturn')].axes[8]) / DEG;
    assert.ok(saturnTilt > 27 && saturnTilt < 29, `Saturn's pole is ${saturnTilt}° from the ecliptic pole`);
    // At J2000, 12:00 TT, the Sun stands within a few minutes of the Greenwich meridian.
    const toSun = minus(states[0].position, earth.position);
    const x = earth.axes.slice(0, 3);
    const y = earth.axes.slice(3, 6);
    const hourAngle =
        Math.atan2(toSun[0] * y[0] + toSun[1] * y[1] + toSun[2] * y[2], toSun[0] * x[0] + toSun[1] * x[1] + toSun[2] * x[2]) / DEG;
    assert.ok(Math.abs(hourAngle) < 2, `Sun is ${hourAngle}° from Greenwich`);
});

test('locked moons keep one face to their planet', () => {
    const states = statesAt(secondsSinceJ2000({year: 2210, month: 5, day: 2}));
    const moon = states[bodyIndex(BODIES, 'Moon')];
    const toEarth = minus(states[bodyIndex(BODIES, 'Earth')].position, moon.position);
    assert.ok(angleBetween(moon.axes.slice(0, 3), toEarth) < 1e-9);
});

test('treeOf finds parents and moons', () => {
    const tree = treeOf(BODIES);
    assert.equal(tree.parent[0], -1);
    assert.equal(BODIES[tree.parent[bodyIndex(BODIES, 'Titan')]].name, 'Saturn');
    assert.deepEqual(
        tree.moons[bodyIndex(BODIES, 'Mars')].map((i) => BODIES[i].name),
        ['Phobos', 'Deimos'],
    );
    assert.throws(() => treeOf([{...BODIES[1], parent: 'Nowhere'}]));
});

test("one body's state matches the whole system's, for every body", () => {
    for (const t of [0, 3.1e8, -2e9]) {
        const states = updateStates(BODIES, t, createStates(BODIES));
        for (const [i, body] of BODIES.entries()) {
            const p = [0, 0, 0];
            const v = [0, 0, 0];
            bodyState(BODIES, i, t, p, v);
            for (let k = 0; k < 3; k++) {
                assert.ok(Math.abs(p[k] - states[i].position[k]) <= 1e-6 * Math.max(1, Math.abs(p[k])), `${body.name} position`);
                assert.ok(Math.abs(v[k] - states[i].velocity[k]) <= 1e-9 * Math.max(1, Math.abs(v[k])) + 1e-9, `${body.name} velocity`);
            }
        }
    }
});
