// Shared test helpers: controls with nothing pressed, and small worlds with a single body.

import {BODIES} from './core/bodies.js';
import {createStates, updateStates} from './core/ephemeris.js';
import {createShip} from './core/ship.js';

/**
 * @typedef {import('./types.js').Controls} Controls
 * @typedef {import('./types.js').BodyDef} BodyDef
 */

/**
 * Controls with nothing pressed, plus any overrides.
 * @param {Partial<Controls>} [overrides]
 * @returns {Controls}
 */
export function noControls(overrides = {}) {
    return {
        pitch: 0,
        yaw: 0,
        roll: 0,
        throttleUp: false,
        throttleDown: false,
        throttleFull: false,
        throttleCut: false,
        toggleSas: false,
        warpUp: false,
        warpDown: false,
        focusNext: false,
        focusPrev: false,
        toggleView: false,
        pause: false,
        respawn: false,
        orbitDx: 0,
        orbitDy: 0,
        zoom: 1,
        start: null,
        cycleClass: false,
        digit: null,
        flip: false,
        targetNext: false,
        targetPrev: false,
        autopilot: false,
        accelNext: false,
        stretchNext: false,
        map: false,
        radiators: false,
        translate: [0, 0, 0],
        gear: false,
        anchor: false,
        land: false,
        dock: false,
        comms: false,
        mine: false,
        save: false,
        resume: false,
        help: false,
        fireMissile: false,
        fireGun: false,
        ...overrides,
    };
}

/**
 * A universe holding only Earth, fixed at the origin, so its orbits are pure two-body problems (plus J2 if kept).
 * @param {{j2?: boolean}} [options]
 */
export function lonelyEarth({j2 = false} = {}) {
    const earth = BODIES.find((b) => b.name === 'Earth');
    if (!earth) {
        throw new Error('no Earth in BODIES');
    }
    /** @type {BodyDef[]} */
    const bodies = [{...earth, parent: null, orbit: null, muSystem: earth.mu, j2: j2 ? earth.j2 : 0}];
    const states = updateStates(bodies, 0, createStates(bodies));
    return {bodies, states};
}

/**
 * Moves a started career's ship off its dock onto the home body's parking orbit (a torch's above its no-burn zone),
 * with no screen open.
 * @param {import('./types.js').Game} game
 */
export function orbiting(game) {
    const home = game.bodies.findIndex((b) => b.name === (game.career.home === 'earth' ? 'Earth' : 'Mars'));
    game.ship = createShip(game.bodies, game.states, home, game.shipClass);
    game.overlay = null;
    return game;
}
