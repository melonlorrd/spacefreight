// The game state and its frame step: controls, time warp and its limits, the ship, the planets and the camera.

import {BODIES, bodyIndex} from './bodies.js';
import {createRig, minDistance, moveRig, SHIP_FOCUS} from './camera.js';
import {createStates, updateStates} from './ephemeris.js';
import {advanceShip} from './flight.js';
import {dominantBody, effectiveMu} from './gravity.js';
import {elementsFromState, timeToRadius} from './kepler.js';
import {createShip} from './ship.js';
import {START_DATE, secondsSinceJ2000, WARP_LEVELS} from './time.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').Controls} Controls
 */

/** Longest real frame the game will step, s: a stalled tab must not become a jump through a planet. */
const MAX_FRAME = 0.1;
/** Throttle change per real second while held. */
const THROTTLE_RATE = 0.5;
/** Coasting at or above this warp runs on rails. */
export const RAILS_WARP = 1_000;
/** Highest warp while the drive burns. */
export const BURN_WARP = 10_000;
/** Above this warp the ship holds its attitude, and turning drops warp to it. */
export const ROTATION_WARP = 10;
/** A frame at warp may cover at most this fraction of the time to reach the surface. */
const IMPACT_FRACTION = 0.05;
const NOMINAL_FRAME = 1 / 60;
/** Standing points lost with a company ship. */
export const SHIP_LOSS_PENALTY = 500;

/**
 * A new game showing the home system. The career starts when the pilot picks Earth or Mars.
 * @param {{time?: number}} [options]
 * @returns {Game}
 */
export function createGame({time = secondsSinceJ2000(START_DATE)} = {}) {
    const bodies = BODIES;
    const states = updateStates(bodies, time, createStates(bodies));
    const ship = createShip(bodies, states, bodyIndex(bodies, 'Earth'));
    return {
        bodies,
        states,
        time,
        warpIndex: 0,
        paused: false,
        started: false,
        ship,
        career: {home: 'earth', points: 0, shipsLost: 0},
        camera: createRig(),
        events: [],
        view: {width: 1280, height: 800},
    };
}

/**
 * Advances the game by one real frame of realDt seconds.
 * @param {Game} game
 * @param {Controls} controls
 * @param {number} realDt
 */
export function stepGame(game, controls, realDt) {
    game.events = [];
    if (!game.started) {
        if (controls.start) {
            begin(game, controls.start);
        }
        stepCamera(game, controls);
        return;
    }
    if (controls.pause) {
        game.paused = !game.paused;
    }
    if (controls.respawn && game.ship.crashed) {
        respawn(game);
    }
    stepCamera(game, controls);
    if (game.paused) {
        return;
    }
    const dt = Math.min(Math.max(realDt, 0), MAX_FRAME);
    stepPilot(game, controls, dt);
    stepWarp(game, controls);
    const warp = WARP_LEVELS[game.warpIndex];
    const simDt = dt * warp;
    const command = [controls.pitch, controls.yaw, controls.roll];
    const intact = !game.ship.crashed;
    advanceShip(game.bodies, game.states, game.ship, game.time, simDt, {
        command,
        rails: warp >= RAILS_WARP,
        holdAttitude: warp > ROTATION_WARP,
    });
    game.time += simDt;
    updateStates(game.bodies, game.time, game.states);
    if (intact && game.ship.crashed) {
        loseShip(game);
    }
}

/**
 * The highest warp level the situation allows: burns, low passes over a surface, and crashes all hold it down.
 * @param {Game} game
 */
export function warpLimit(game) {
    const ship = game.ship;
    if (ship.crashed) {
        return 0;
    }
    let limit = WARP_LEVELS.length - 1;
    if (ship.throttle > 0 && ship.reactionMass > 0) {
        limit = Math.min(limit, WARP_LEVELS.indexOf(BURN_WARP));
    }
    const central = dominantBody(game.bodies, game.states, ship.position);
    const body = game.bodies[central];
    const state = game.states[central];
    const r = ship.position.map((p, k) => p - state.position[k]);
    const v = ship.velocity.map((x, k) => x - state.velocity[k]);
    const orbit = elementsFromState(r, v, effectiveMu(game.bodies, game.states, central, ship.position));
    const surface = body.radius + (body.look.atmosphere?.height ?? 0);
    const timeToSurface = timeToRadius(orbit, surface, effectiveMu(game.bodies, game.states, central, ship.position));
    if (Number.isFinite(timeToSurface)) {
        const allowed = (IMPACT_FRACTION * timeToSurface) / NOMINAL_FRAME;
        let level = 0;
        while (level + 1 < WARP_LEVELS.length && WARP_LEVELS[level + 1] <= allowed) {
            level++;
        }
        limit = Math.min(limit, level);
    }
    return limit;
}

/**
 * @param {Game} game
 * @param {import('../types.js').Home} home
 */
function begin(game, home) {
    game.career = {home, points: 0, shipsLost: 0};
    game.started = true;
    deliverShip(game);
}

/**
 * The company ship is gone: the journey fails and the loss costs standing points.
 * @param {Game} game
 */
function loseShip(game) {
    game.career.points -= SHIP_LOSS_PENALTY;
    game.career.shipsLost += 1;
    game.warpIndex = 0;
}

/**
 * A replacement ship at the home port, on the same parking orbit as a new career.
 * @param {Game} game
 */
function respawn(game) {
    deliverShip(game);
    game.events.push('Replacement ship delivered');
}

/** @param {Game} game */
function deliverShip(game) {
    const index = bodyIndex(game.bodies, game.career.home === 'earth' ? 'Earth' : 'Mars');
    game.ship = createShip(game.bodies, game.states, index);
    game.camera = createRig();
    game.warpIndex = 0;
}

/**
 * @param {Game} game
 * @param {Controls} controls
 * @param {number} dt
 */
function stepPilot(game, controls, dt) {
    const ship = game.ship;
    if (controls.toggleSas) {
        ship.sas = !ship.sas;
    }
    if (ship.crashed) {
        return;
    }
    if (controls.throttleFull) {
        ship.throttle = 1;
    }
    if (controls.throttleCut) {
        ship.throttle = 0;
    }
    if (controls.throttleUp) {
        ship.throttle = Math.min(1, ship.throttle + THROTTLE_RATE * dt);
    }
    if (controls.throttleDown) {
        ship.throttle = Math.max(0, ship.throttle - THROTTLE_RATE * dt);
    }
    const turning = controls.pitch !== 0 || controls.yaw !== 0 || controls.roll !== 0;
    if (turning && WARP_LEVELS[game.warpIndex] > ROTATION_WARP) {
        game.warpIndex = WARP_LEVELS.indexOf(ROTATION_WARP);
        game.events.push('Warp reduced to turn');
    }
}

/**
 * @param {Game} game
 * @param {Controls} controls
 */
function stepWarp(game, controls) {
    const limit = warpLimit(game);
    if (controls.warpUp) {
        if (game.warpIndex >= limit) {
            game.events.push(limit < WARP_LEVELS.length - 1 ? 'Warp limited' : 'Maximum warp');
        }
        game.warpIndex = Math.min(limit, game.warpIndex + 1);
    }
    if (controls.warpDown) {
        game.warpIndex = Math.max(0, game.warpIndex - 1);
    }
    if (game.warpIndex > limit) {
        game.warpIndex = limit;
        game.events.push('Warp reduced');
    }
}

/**
 * @param {Game} game
 * @param {Controls} controls
 */
function stepCamera(game, controls) {
    const rig = game.camera;
    if (controls.focusNext || controls.focusPrev) {
        const order = [SHIP_FOCUS, ...game.bodies.keys()];
        const at = order.indexOf(rig.focus);
        const next = order[(at + (controls.focusNext ? 1 : -1) + order.length) % order.length];
        rig.focus = next;
        rig.distance = next === SHIP_FOCUS ? 180 : game.bodies[next].radius * 4;
    }
    if (controls.toggleView && rig.focus === SHIP_FOCUS) {
        rig.chase = !rig.chase;
    }
    moveRig(rig, controls.orbitDx, controls.orbitDy, controls.zoom, minDistance(game));
}
