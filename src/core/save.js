// Save documents: what a career is, as versioned JSON, and turning one back into a game. A document that is not
// exactly what this version writes is rejected with a reason, never patched up.

import {chartedBody, SOLAR_SYSTEM} from './asteroids.js';
import {createStates, updateStates} from './ephemeris.js';
import {createGame} from './game.js';
import {allCharted} from './populations.js';

/**
 * @typedef {import('../types.js').Game} Game
 */

export const SAVE_VERSION = 1;

/**
 * The save document for a game: plain data only.
 * @param {Game} game
 */
export function buildSave(game) {
    const extra = game.bodies.length > SOLAR_SYSTEM.length ? game.bodies[game.bodies.length - 1].name : null;
    return JSON.parse(
        JSON.stringify({
            version: SAVE_VERSION,
            time: game.time,
            rng: game.rng,
            shipClass: game.shipClass,
            loaded: extra,
            career: game.career,
            ship: game.ship,
            target: game.target,
            autopilot: game.autopilot,
        }),
    );
}

/**
 * A game from a save document, or an Error saying what is wrong with it.
 * @param {unknown} doc
 * @returns {Game}
 */
export function restoreGame(doc) {
    const save = /** @type {Record<string, any>} */ (doc);
    if (!save || typeof save !== 'object') {
        throw new Error('save is not an object');
    }
    if (save.version !== SAVE_VERSION) {
        throw new Error(`save version ${JSON.stringify(save.version)} is not ${SAVE_VERSION}`);
    }
    for (const key of ['time', 'rng']) {
        if (typeof save[key] !== 'number' || !Number.isFinite(save[key])) {
            throw new Error(`save field "${key}" is ${JSON.stringify(save[key])}, not a number`);
        }
    }
    if (!['tug', 'hauler', 'torch'].includes(save.shipClass)) {
        throw new Error(`save has unknown ship class ${JSON.stringify(save.shipClass)}`);
    }
    for (const key of ['career', 'ship', 'autopilot']) {
        if (!save[key] || typeof save[key] !== 'object') {
            throw new Error(`save is missing "${key}"`);
        }
    }
    if (!Array.isArray(save.ship.position) || save.ship.position.length !== 3 || !save.ship.position.every(Number.isFinite)) {
        throw new Error('save has a malformed ship position');
    }
    if (typeof save.ship.towMass !== 'number' || !Number.isFinite(save.ship.towMass)) {
        throw new Error(`save has a malformed tow mass ${JSON.stringify(save.ship.towMass)}`);
    }
    if (!Number.isInteger(save.career.credits) || !Number.isInteger(save.career.debt)) {
        throw new Error('save money is not whole credits');
    }
    const guide = save.career.guide;
    if (!guide || !Array.isArray(guide.done) || typeof guide.hidden !== 'boolean') {
        throw new Error(`save has a malformed guide ${JSON.stringify(guide)}`);
    }
    const game = createGame({time: save.time});
    if (save.loaded !== null) {
        const charted = allCharted().find((b) => b.name === save.loaded);
        if (!charted) {
            throw new Error(`save names unknown body ${JSON.stringify(save.loaded)}`);
        }
        game.bodies = [...SOLAR_SYSTEM, chartedBody(charted)];
    }
    game.states = updateStates(game.bodies, game.time, createStates(game.bodies));
    game.rng = save.rng;
    game.shipClass = save.shipClass;
    game.career = save.career;
    game.ship = save.ship;
    game.target = save.target ?? null;
    game.autopilot = save.autopilot;
    game.started = true;
    return game;
}
