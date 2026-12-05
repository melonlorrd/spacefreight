// The player's ship: its drive and mass budget, and placing it on a parking orbit.

import {effectiveMu} from './gravity.js';
import {between} from './math/quat.js';
import {G0, KM} from './units.js';

/**
 * @typedef {import('../types.js').Ship} Ship
 * @typedef {import('../types.js').BodyDef} BodyDef
 * @typedef {import('../types.js').BodyState} BodyState
 */

/**
 * The torch ship from docs/ships.md, a 70 m by 10 m cylinder for its inertia. Ship classes arrive in M2.
 */
const TORCH = {
    dryMass: 300_000,
    reactionMass: 300_000,
    thrust: 8e6,
    exhaustVelocity: 5e6,
    length: 70,
    radius: 5,
    /** Two 20 kN RCS quads at each end, 35 m from the centre of mass, and 5 m out for roll. */
    rcsTorque: [2 * 20_000 * 35, 2 * 20_000 * 35, 2 * 20_000 * 5],
};

/** Parking orbit height above the equator. */
export const PARKING_ALTITUDE = 400 * KM;

/**
 * A full ship on a circular prograde orbit over body's equator, nose along the velocity.
 * @param {BodyDef[]} bodies
 * @param {BodyState[]} states
 * @param {number} home index of the body to orbit
 * @returns {Ship}
 */
export function createShip(bodies, states, home) {
    const body = bodies[home];
    const state = states[home];
    const r = body.radius + PARKING_ALTITUDE;
    const axes = state.axes;
    const x = [axes[0], axes[1], axes[2]];
    const y = [axes[3], axes[4], axes[5]];
    const position = state.position.map((p, k) => p + r * x[k]);
    const speed = Math.sqrt(effectiveMu(bodies, states, home, position) / r);
    const velocity = state.velocity.map((v, k) => v + speed * y[k]);
    const mass = TORCH.dryMass + TORCH.reactionMass;
    const {length, radius} = TORCH;
    return {
        position,
        velocity,
        attitude: between([0, 0, 1], y),
        omega: [0, 0, 0],
        dryMass: TORCH.dryMass,
        reactionMass: TORCH.reactionMass,
        thrust: TORCH.thrust,
        exhaustVelocity: TORCH.exhaustVelocity,
        throttle: 0,
        sas: true,
        inertia: [(mass * (3 * radius ** 2 + length ** 2)) / 12, (mass * (3 * radius ** 2 + length ** 2)) / 12, (mass * radius ** 2) / 2],
        rcsTorque: [...TORCH.rcsTorque],
        length,
        radius,
        step: 1,
        crashed: null,
    };
}

/** @param {Ship} ship */
export function massOf(ship) {
    return ship.dryMass + ship.reactionMass;
}

/**
 * Δv left in the tanks: v_e ln(m / m_dry).
 * @param {Ship} ship
 */
export function deltaV(ship) {
    return ship.exhaustVelocity * Math.log(massOf(ship) / ship.dryMass);
}

/**
 * Current acceleration from the drive, in g.
 * @param {Ship} ship
 */
export function thrustG(ship) {
    return ship.reactionMass > 0 ? (ship.thrust * ship.throttle) / massOf(ship) / G0 : 0;
}

/**
 * Jet power at the current throttle: P = F v_e / 2.
 * @param {Ship} ship
 */
export function jetPower(ship) {
    return (ship.thrust * ship.throttle * ship.exhaustVelocity) / 2;
}
