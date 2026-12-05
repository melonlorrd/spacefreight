// Everything the ship can fly to, behind one interface: name, size, and where it is at any time.

import {asteroidState, meanRadius, NAMED_ASTEROIDS} from './asteroids.js';
import {createStates, updateStates} from './ephemeris.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').TargetRef} TargetRef
 * @typedef {import('../types.js').Vec3} Vec3
 */

/**
 * All targets in a stable order: planets and moons (not the Sun), then named asteroids.
 * @param {Game} game
 * @returns {TargetRef[]}
 */
export function targetList(game) {
    /** @type {TargetRef[]} */
    const list = [];
    for (let i = 1; i < game.bodies.length; i++) {
        list.push({kind: 'body', index: i});
    }
    for (let i = 0; i < NAMED_ASTEROIDS.length; i++) {
        list.push({kind: 'asteroid', index: i});
    }
    return list;
}

/**
 * @param {Game} game
 * @param {TargetRef} ref
 */
export function targetName(game, ref) {
    return ref.kind === 'body' ? game.bodies[ref.index].name : NAMED_ASTEROIDS[ref.index].name;
}

/**
 * The target's mean radius in m.
 * @param {Game} game
 * @param {TargetRef} ref
 */
export function targetRadius(game, ref) {
    return ref.kind === 'body' ? game.bodies[ref.index].radius : meanRadius(NAMED_ASTEROIDS[ref.index]);
}

/**
 * The target's gravitational parameter in m^3/s^2.
 * @param {Game} game
 * @param {TargetRef} ref
 */
export function targetMu(game, ref) {
    return ref.kind === 'body' ? game.bodies[ref.index].mu : NAMED_ASTEROIDS[ref.index].mu;
}

/**
 * A function giving the target's heliocentric position and velocity at any time. For a body it reuses one scratch
 * set of states, so calls are cheap enough for guidance to make dozens per update.
 * @param {Game} game
 * @param {TargetRef} ref
 * @returns {(t: number, outPosition: Vec3, outVelocity: Vec3) => void}
 */
export function targetTrack(game, ref) {
    if (ref.kind === 'asteroid') {
        const asteroid = NAMED_ASTEROIDS[ref.index];
        return (t, outPosition, outVelocity) => asteroidState(asteroid, t, outPosition, outVelocity);
    }
    const scratch = createStates(game.bodies);
    return (t, outPosition, outVelocity) => {
        updateStates(game.bodies, t, scratch, {axes: false});
        const s = scratch[ref.index];
        for (let k = 0; k < 3; k++) {
            outPosition[k] = s.position[k];
            outVelocity[k] = s.velocity[k];
        }
    };
}

/**
 * Two refs point at the same target.
 * @param {TargetRef | null} a
 * @param {TargetRef | null} b
 */
export function sameTarget(a, b) {
    return a !== null && b !== null && a.kind === b.kind && a.index === b.index;
}
