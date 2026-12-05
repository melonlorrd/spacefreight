import assert from 'node:assert/strict';
import {test} from 'node:test';

import {lonelyEarth} from '../testing.js';
import {BODIES, bodyIndex} from './bodies.js';
import {createStates, updateStates} from './ephemeris.js';
import {advanceShip} from './flight.js';
import {elementsFromState} from './kepler.js';
import {between} from './math/quat.js';
import {createShip, deltaV, massOf} from './ship.js';
import {DEG, KM, SECONDS_PER_DAY} from './units.js';

const COAST = {command: [0, 0, 0], rails: false, holdAttitude: true};

/**
 * A ship on an orbit around the origin with the given radius, speed factor and inclination.
 * @param {ReturnType<typeof lonelyEarth>} world
 * @param {{r?: number, speedFactor?: number, inclination?: number}} [options]
 */
function shipAround(world, {r = 6778 * KM, speedFactor = 1, inclination = 0} = {}) {
    const ship = createShip(world.bodies, world.states, 0);
    const speed = Math.sqrt(world.bodies[0].mu / r) * speedFactor;
    ship.position = [r, 0, 0];
    ship.velocity = [0, speed * Math.cos(inclination), speed * Math.sin(inclination)];
    return ship;
}

/**
 * @param {ReturnType<typeof lonelyEarth>} world
 * @param {import('../types.js').Ship} ship
 * @param {number} duration
 * @param {number} frame
 * @param {typeof COAST} [options]
 */
function fly(world, ship, duration, frame, options = COAST) {
    for (let t = 0; t < duration; t += frame) {
        advanceShip(world.bodies, world.states, ship, t, Math.min(frame, duration - t), options);
    }
}

/** @param {import('../types.js').Ship} ship @param {number} mu */
function energy(ship, mu) {
    return Math.hypot(...ship.velocity) ** 2 / 2 - mu / Math.hypot(...ship.position);
}

test('a coasting orbit conserves energy and angular momentum over 100 orbits', () => {
    const world = lonelyEarth();
    const mu = world.bodies[0].mu;
    const ship = shipAround(world, {speedFactor: 1.1, inclination: 0.5});
    const before = elementsFromState(ship.position, ship.velocity, mu);
    fly(world, ship, 100 * before.period, 60);
    const after = elementsFromState(ship.position, ship.velocity, mu);
    const drift = Math.abs((energy(ship, mu) - -mu / (2 * before.a)) / (mu / (2 * before.a)));
    assert.ok(drift < 1e-9, `relative energy drift ${drift}`);
    assert.ok(Math.abs(after.e - before.e) < 1e-8, `e ${before.e} -> ${after.e}`);
    assert.ok(Math.abs(after.i - before.i) < 1e-9, `i ${before.i} -> ${after.i}`);
});

test('on rails and integrated coasts agree in a two-body world', () => {
    const world = lonelyEarth();
    const integrated = shipAround(world, {speedFactor: 1.2, inclination: 0.3});
    const railed = shipAround(world, {speedFactor: 1.2, inclination: 0.3});
    fly(world, integrated, SECONDS_PER_DAY, 600);
    fly(world, railed, SECONDS_PER_DAY, 600, {...COAST, rails: true});
    const gap = Math.hypot(...integrated.position.map((p, k) => p - railed.position[k]));
    assert.ok(gap < 1, `${gap} m apart after a day`);
});

test('J2 turns the node of a low orbit at the rate theory predicts', () => {
    const world = lonelyEarth({j2: true});
    const earth = world.bodies[0];
    const inclination = 51.6 * DEG;
    // The orbit is set up in Earth's equatorial frame: its z axis is the pole.
    const axes = world.states[0].axes;
    const r = 6778 * KM;
    const speed = Math.sqrt(earth.mu / r);
    const local = {r: [r, 0, 0], v: [0, speed * Math.cos(inclination), speed * Math.sin(inclination)]};
    const toWorld = (/** @type {number[]} */ v) => [0, 1, 2].map((k) => axes[k] * v[0] + axes[3 + k] * v[1] + axes[6 + k] * v[2]);
    const ship = shipAround(world);
    ship.position = toWorld(local.r);
    ship.velocity = toWorld(local.v);
    const toLocal = (/** @type {number[]} */ v) =>
        [0, 1, 2].map((k) => axes[3 * k] * v[0] + axes[3 * k + 1] * v[1] + axes[3 * k + 2] * v[2]);
    const node = () => elementsFromState(toLocal(ship.position), toLocal(ship.velocity), earth.mu).node;
    const before = node();
    fly(world, ship, SECONDS_PER_DAY, 60);
    let change = node() - before;
    change = ((change + Math.PI) % (2 * Math.PI)) - Math.PI;
    // dΩ/dt = -3/2 n J2 (R/p)^2 cos i (Vallado, eq. 9-41), about -5°/day for the ISS.
    const n = Math.sqrt(earth.mu / r ** 3);
    const want = -1.5 * n * earth.j2 * (earth.radius / r) ** 2 * Math.cos(inclination) * SECONDS_PER_DAY;
    assert.ok(Math.abs(change - want) < 0.03 * Math.abs(want), `node moved ${change / DEG}° vs ${want / DEG}°`);
});

test('a burn follows the rocket equation', () => {
    const world = lonelyEarth();
    const ship = shipAround(world, {r: 1e12});
    ship.attitude = between([0, 0, 1], [1, 0, 0]);
    const v0 = [...ship.velocity];
    const m0 = massOf(ship);
    const reaction0 = ship.reactionMass;
    const fuel0 = ship.fusionFuel;
    ship.throttle = 1;
    fly(world, ship, 60, 1 / 60, {command: [0, 0, 0], rails: false, holdAttitude: false});
    const expelled = reaction0 - ship.reactionMass;
    const want = ship.exhaustVelocity * Math.log(m0 / (m0 - expelled));
    const gained = Math.hypot(...ship.velocity.map((v, k) => v - v0[k]));
    assert.ok(Math.abs(expelled - (ship.thrust / ship.exhaustVelocity) * 60) < 1e-3, `expelled ${expelled} kg`);
    // Fusion fuel is drawn down after each step rather than within it: a few mm/s in 780 m/s.
    assert.ok(Math.abs(gained - want) < 1e-2, `gained ${gained} m/s, rocket equation says ${want}`);
    // The fusion fuel that powered it: ½ v_e² per kilogram expelled, over 3.53e14 J/kg.
    const fuel = fuel0 - ship.fusionFuel;
    assert.ok(Math.abs(fuel - (0.5 * ship.exhaustVelocity ** 2 * expelled) / 3.53e14) < 1e-6, `fuel ${fuel} kg`);
});

test('the drive stops when the tanks run dry', () => {
    const world = lonelyEarth();
    const ship = shipAround(world, {r: 1e12});
    ship.reactionMass = 10;
    ship.throttle = 1;
    fly(world, ship, 20, 1, {command: [0, 0, 0], rails: false, holdAttitude: false});
    assert.equal(ship.reactionMass, 0);
    assert.equal(ship.throttle, 0);
});

test('flying into the ground crashes', () => {
    const world = lonelyEarth();
    const ship = shipAround(world, {speedFactor: 0.5});
    fly(world, ship, 3000, 10);
    assert.equal(ship.crashed, 'Impact on Earth');
});

test('a parking orbit in the real solar system stays put', () => {
    const states = updateStates(BODIES, 7e9, createStates(BODIES));
    const earth = bodyIndex(BODIES, 'Earth');
    const ship = createShip(BODIES, states, earth);
    const rel = () => ship.position.map((p, k) => p - states[earth].position[k]);
    const relV = () => ship.velocity.map((v, k) => v - states[earth].velocity[k]);
    const before = elementsFromState(rel(), relV(), BODIES[earth].mu);
    let t = 7e9;
    for (let i = 0; i < 60; i++) {
        advanceShip(BODIES, states, ship, t, 100, COAST);
        t += 100;
        updateStates(BODIES, t, states);
    }
    const after = elementsFromState(rel(), relV(), BODIES[earth].mu);
    assert.equal(ship.crashed, null);
    // J2 and the Moon move a low orbit a little, but not by kilometres within one orbit.
    assert.ok(Math.abs(after.a - before.a) < 10 * KM, `a ${before.a} -> ${after.a}`);
    assert.ok(after.e < 0.005, `e ${after.e}`);
});

test('holding an attitude in orbit costs little RCS gas', () => {
    const world = lonelyEarth();
    const ship = shipAround(world);
    const gas0 = ship.rcsGas;
    // Hold radial-out for a full orbit: the nose turns once per orbit, about 0.06°/s.
    const period = 2 * Math.PI * Math.sqrt(6778e3 ** 3 / world.bodies[0].mu);
    for (let t = 0; t < period; t += 1) {
        const r = ship.position;
        const aim = r.map((x) => x / Math.hypot(...r));
        advanceShip(world.bodies, world.states, ship, t, 1, {command: [0, 0, 0], rails: false, holdAttitude: false, aim});
    }
    const used = gas0 - ship.rcsGas;
    assert.ok(used < 200, `used ${used} kg of RCS gas holding radial for an orbit`);
});
