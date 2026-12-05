// Moving the ship: attitude, then translation relative to its dominant body, either integrated with every body's
// pull and the drive, or on rails as an exact two-body conic when coasting under high warp.
//
// The ship is integrated relative to a central body c, with every other body j acting as a third body:
//   a = -mu_c r / |r|^3 + J2_c + sum_j mu_j [ (r_j - r_ship) / |r_j - r_ship|^3 - (r_j - r_c) / |r_j - r_c|^3 ]
// (Vallado, "Fundamentals of Astrodynamics", section 8.6.3). This keeps the ship consistent with the on-rails
// planets: a pull that moves the ship and its planet alike has no effect on the orbit between them.

import {advanceAttitude, controlTorque} from './attitude.js';
import {createStates, updateStates} from './ephemeris.js';
import {accelerationAt, bodyContaining, dominantBody, effectiveMu} from './gravity.js';
import {integrate} from './integrator.js';
import {propagate} from './kepler.js';
import {rotate} from './math/quat.js';

/**
 * @typedef {import('../types.js').BodyDef} BodyDef
 * @typedef {import('../types.js').BodyState} BodyState
 * @typedef {import('../types.js').Ship} Ship
 * @typedef {import('../types.js').Vec3} Vec3
 */

/**
 * Allowed local error per step: 10 µm in position, 10 nm/s in velocity, 1 g in mass. This is tight enough that a
 * coasting orbit keeps its energy to 1e-9 over 100 orbits.
 */
const TOLERANCE = Float64Array.of(1e-5, 1e-5, 1e-5, 1e-8, 1e-8, 1e-8, 1e-3);
const MAX_STEPS = 20_000;
/** On rails, a chunk covers at most this fraction of an orbit, so a change of dominant body is noticed in time. */
const RAILS_ORBIT_FRACTION = 1 / 64;

/**
 * Moves the ship from t over dt. command is the pilot's rotation stick. With rails set the ship coasts on an exact
 * conic about its dominant body, ignoring other bodies' pull. Returns the index of the body it hit, or -1.
 * @param {BodyDef[]} bodies
 * @param {BodyState[]} states states at t, with axes
 * @param {Ship} ship
 * @param {number} t
 * @param {number} dt
 * @param {{command: Vec3, rails: boolean, holdAttitude: boolean}} options
 */
export function advanceShip(bodies, states, ship, t, dt, {command, rails, holdAttitude}) {
    if (ship.crashed || dt <= 0) {
        return -1;
    }
    if (holdAttitude) {
        ship.omega.fill(0);
    } else {
        advanceAttitude(
            ship.attitude,
            ship.omega,
            ship.inertia,
            (w) => controlTorque(command, w, ship.inertia, ship.rcsTorque, ship.sas),
            dt,
        );
    }
    const central = dominantBody(bodies, states, ship.position);
    const thrusting = ship.throttle > 0 && ship.reactionMass > 0;
    if (rails && !thrusting) {
        coastOnRails(bodies, ship, central, t, dt);
    } else {
        integrateRelative(bodies, states, ship, central, t, dt);
    }
    const scratch = updateStates(bodies, t + dt, createStates(bodies));
    const hit = bodyContaining(bodies, scratch, ship.position);
    if (hit >= 0) {
        ship.crashed = bodies[hit].name;
        ship.throttle = 0;
        ship.omega.fill(0);
        ship.velocity = [...scratch[hit].velocity];
    }
    return hit;
}

/**
 * Integrates the ship's state relative to body c with the drive and every other body's pull.
 * @param {BodyDef[]} bodies
 * @param {BodyState[]} states
 * @param {Ship} ship
 * @param {number} c
 * @param {number} t
 * @param {number} dt
 */
function integrateRelative(bodies, states, ship, c, t, dt) {
    const poles = states.map((s) => [s.axes[6], s.axes[7], s.axes[8]]);
    const scratch = createStates(bodies);
    const direction = rotate([0, 0, 0], ship.attitude, [0, 0, 1]);
    const thrust = ship.thrust * ship.throttle;
    const dryMass = ship.dryMass;
    const flow = thrust / ship.exhaustVelocity;
    const absolute = [0, 0, 0];
    const onShip = [0, 0, 0];
    const onCentral = [0, 0, 0];
    const y = Float64Array.of(
        ship.position[0] - states[c].position[0],
        ship.position[1] - states[c].position[1],
        ship.position[2] - states[c].position[2],
        ship.velocity[0] - states[c].velocity[0],
        ship.velocity[1] - states[c].velocity[1],
        ship.velocity[2] - states[c].velocity[2],
        dryMass + ship.reactionMass,
    );
    /** @type {import('./integrator.js').Derivative} */
    const derivative = (time, s, out) => {
        updateStates(bodies, time, scratch, {axes: false, velocities: false});
        const centre = scratch[c].position;
        absolute[0] = centre[0] + s[0];
        absolute[1] = centre[1] + s[1];
        absolute[2] = centre[2] + s[2];
        accelerationAt(bodies, scratch, poles, absolute, onShip);
        accelerationAt(bodies, scratch, poles, centre, onCentral);
        const burning = thrust > 0 && s[6] > dryMass;
        const push = burning ? thrust / s[6] : 0;
        out[0] = s[3];
        out[1] = s[4];
        out[2] = s[5];
        out[3] = onShip[0] - onCentral[0] + push * direction[0];
        out[4] = onShip[1] - onCentral[1] + push * direction[1];
        out[5] = onShip[2] - onCentral[2] + push * direction[2];
        out[6] = burning ? -flow : 0;
    };
    ship.step = integrate(derivative, t, y, dt, ship.step, {tolerance: TOLERANCE, maxStep: Math.max(dt, 1), maxSteps: MAX_STEPS});
    updateStates(bodies, t + dt, scratch, {axes: false});
    for (let k = 0; k < 3; k++) {
        ship.position[k] = scratch[c].position[k] + y[k];
        ship.velocity[k] = scratch[c].velocity[k] + y[k + 3];
    }
    ship.reactionMass = Math.max(0, y[6] - dryMass);
    if (ship.reactionMass === 0) {
        ship.throttle = 0;
    }
}

/**
 * Coasts on an exact two-body conic about the dominant body, in chunks short enough to notice when another body takes
 * over. Bend: other bodies' pull is ignored while on rails; warp drops to full integration before anything precise.
 * @param {BodyDef[]} bodies
 * @param {Ship} ship
 * @param {number} c
 * @param {number} t
 * @param {number} dt
 */
function coastOnRails(bodies, ship, c, t, dt) {
    const scratch = createStates(bodies);
    let central = c;
    let time = t;
    const end = t + dt;
    const r = [0, 0, 0];
    const v = [0, 0, 0];
    while (time < end) {
        updateStates(bodies, time, scratch, {axes: false});
        for (let k = 0; k < 3; k++) {
            r[k] = ship.position[k] - scratch[central].position[k];
            v[k] = ship.velocity[k] - scratch[central].velocity[k];
        }
        const mu = effectiveMu(bodies, scratch, central, ship.position);
        const chunk = Math.min(end - time, railsChunk(r, v, mu));
        propagate(r, v, chunk, mu, r, v);
        time += chunk;
        updateStates(bodies, time, scratch, {axes: false});
        for (let k = 0; k < 3; k++) {
            ship.position[k] = scratch[central].position[k] + r[k];
            ship.velocity[k] = scratch[central].velocity[k] + v[k];
        }
        if (bodyContaining(bodies, updateStates(bodies, time, scratch), ship.position) >= 0) {
            return;
        }
        central = dominantBody(bodies, scratch, ship.position);
    }
}

/**
 * How long one rails chunk may last: a fraction of the orbit, or for an escape the time to cross a tenth of the
 * current distance.
 * @param {Vec3} r
 * @param {Vec3} v
 * @param {number} mu
 */
function railsChunk(r, v, mu) {
    const rLen = Math.hypot(r[0], r[1], r[2]);
    const speed = Math.hypot(v[0], v[1], v[2]);
    const alpha = 2 / rLen - (speed * speed) / mu;
    const crossing = (0.1 * rLen) / Math.max(speed, 1e-3);
    if (alpha <= 0) {
        return crossing;
    }
    const period = 2 * Math.PI * Math.sqrt(1 / (mu * alpha ** 3));
    return Math.max(crossing, period * RAILS_ORBIT_FRACTION);
}
