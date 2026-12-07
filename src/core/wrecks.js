// Disabled ships for rescue and tow contracts: each drifts on a circular orbit about its client station's host body,
// in the host's equator, at a phase of its own.

import {SOLAR_SYSTEM} from './asteroids.js';
import {NO_BURN_RANGE} from './drives.js';
import {createStates, updateStates} from './ephemeris.js';
import {random} from './rng.js';
import {STATIONS, stationState} from './stations.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').BodyDef} BodyDef
 * @typedef {import('../types.js').BodyState} BodyState
 * @typedef {import('../types.js').Vec3} Vec3
 * @typedef {import('../types.js').Wreck} Wreck
 */

/** Hulks drift between these multiples of their host's radius: well inside its sphere of influence. */
const MIN_ORBIT = 2;
const MAX_ORBIT = 8;
/** And at least this far above the surface, beyond a torch's no-burn zone round the host, m. */
const MIN_HEIGHT = NO_BURN_RANGE + 250_000;
/** Original names for the disabled ships. */
const NAMES = ['Arlen', 'Brisk', 'Cobalt', 'Dunmore', 'Ember', 'Fenwick', 'Galena', 'Harrow', 'Ingot', 'Juniper', 'Kittiwake', 'Larch'];

/**
 * A disabled ship near a station's host, drawn from the game's random state.
 * @param {Game} game
 * @param {number} client
 * @param {'rescue' | 'tow'} kind
 * @returns {Wreck}
 */
export function makeWreck(game, client, kind) {
    const host = STATIONS[client].host;
    const def = SOLAR_SYSTEM.find((b) => b.name === host);
    if (!def) {
        throw new Error(`station host "${host}" is not a body`);
    }
    const radius = Math.max(def.radius * (MIN_ORBIT + random(game) * (MAX_ORBIT - MIN_ORBIT)), def.radius + MIN_HEIGHT);
    const phase = random(game) * 2 * Math.PI;
    const name = `${NAMES[Math.floor(random(game) * NAMES.length)]}-${1 + Math.floor(random(game) * 90)}`;
    // A crew ship of 150 to 400 t; a hulk for salvage of 300 to 1,500 t.
    const mass = Math.round(kind === 'rescue' ? 150_000 + random(game) * 250_000 : 300_000 + random(game) * 1_200_000);
    return {name, host, radius, phase, mass};
}

/**
 * A hulk's heliocentric position and velocity.
 * @param {BodyDef[]} bodies
 * @param {BodyState[]} states
 * @param {Wreck} wreck
 * @param {number} t
 * @param {Vec3} outPosition
 * @param {Vec3} outVelocity
 */
export function wreckState(bodies, states, wreck, t, outPosition, outVelocity) {
    const def = bodies.find((b) => b.name === wreck.host);
    if (!def) {
        throw new Error(`wreck host "${wreck.host}" is not a body`);
    }
    // The orbit of a station at this radius, a phase ahead: n·(t + φ/n) = n·t + φ.
    const n = Math.sqrt(def.mu / wreck.radius ** 3);
    const orbit = {...STATIONS[1], host: wreck.host, placement: /** @type {const} */ ('orbit'), radius: wreck.radius};
    stationState(bodies, states, orbit, t + wreck.phase / n, outPosition, outVelocity);
}

/**
 * A track for a hulk: position and velocity at any time.
 * @param {BodyDef[]} bodies
 * @param {Wreck} wreck
 * @returns {(t: number, outPosition: Vec3, outVelocity: Vec3) => void}
 */
export function wreckTrack(bodies, wreck) {
    const scratch = createStates(bodies);
    return (t, outPosition, outVelocity) => {
        updateStates(bodies, t, scratch);
        wreckState(bodies, scratch, wreck, t, outPosition, outVelocity);
    };
}
