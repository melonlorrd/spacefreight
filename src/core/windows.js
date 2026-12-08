// Launch windows: when an economy plan is refused for want of Δv, when the direct route next fits (docs/physics.md,
// Gravity assists). Departure dates are tried ahead, spread over frames.

import {SHIP_CLASSES} from './drives.js';
import {bodyState} from './ephemeris.js';
import {AFFORD, planetOf} from './flyby.js';
import {dominantBody} from './gravity.js';
import {economyTof} from './guidance.js';
import {deltaV} from './ship.js';
import {STATIONS, stationTrack} from './stations.js';
import {targetName} from './targets.js';
import {closestToSun} from './thermal.js';
import {formatDate} from './time.js';
import {SECONDS_PER_DAY} from './units.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').Vec3} Vec3
 */

/** Departure dates are tried this far apart, s, as far ahead as this, s (one Earth–Mars synodic period). */
const STEP = 10 * SECONDS_PER_DAY;
const AHEAD = 780 * SECONDS_PER_DAY;
/** The economy planner's longest trip, s, and the share of the life support a trip may use. */
const HORIZON = 3 * 365.25 * SECONDS_PER_DAY;
const LIFE_SHARE = 0.9;
/** Departure dates tried per frame: each is about 80 Lambert solutions. */
const DATES_PER_FRAME = 1;

/** The comms board's windows are kept this long, s, unless the ship, its class or the body it is at changes. */
const BOARD_LIFE = 7 * SECONDS_PER_DAY;

/** The comms board's windows per career: what they were worked out for, the answer per station (a date, null for
 * none, undefined for not yet, or absent for a station with no window), and the search still under way. Not saved. */
const BOARDS =
    /** @type {WeakMap<import('../types.js').Career, {time: number, ship: import('../types.js').Ship, classId: string, host: number,
        answers: Map<number, number | null | undefined>, steps: Generator<void, void, void> | null}>} */ (new WeakMap());

/** Searches under way, per autopilot, with the refusal they answer. Not saved: a save loaded mid-search says nothing more. */
const SEARCHES = /** @type {WeakMap<import('../types.js').Autopilot, {steps: Generator<void, number | null, void>, refusal: string}>} */ (
    new WeakMap()
);

/**
 * Starts looking for the next window after a refusal: the ship departs from the body it is by, its offset carried
 * along, for the plan's goal. The refusal's status gains a note that it is looking.
 * @param {Game} game
 * @param {import('./pilot.js').Plan} plan
 */
export function startWindowSearch(game, plan) {
    const pilot = game.autopilot;
    const host = dominantBody(game.bodies, game.states, game.ship.position);
    if (host === 0) {
        return;
    }
    pilot.status = `${pilot.status}; looking for the next window`;
    SEARCHES.set(pilot, {steps: windowSteps(game, plan.goal, host, STEP), refusal: pilot.status});
}

/**
 * Runs the search on for a frame, while the refusal still stands (the pilot has not engaged again or changed target).
 * When it ends the status names the next window, or says there is none within the search.
 * @param {Game} game
 */
export function stepWindowSearch(game) {
    const pilot = game.autopilot;
    const search = SEARCHES.get(pilot);
    if (!search) {
        return;
    }
    if (pilot.mode !== 'off' || pilot.status !== search.refusal) {
        SEARCHES.delete(pilot);
        return;
    }
    for (let i = 0; i < DATES_PER_FRAME; i++) {
        const step = search.steps.next();
        if (step.done) {
            SEARCHES.delete(pilot);
            const name = targetName(game, /** @type {import('../types.js').TargetRef} */ (game.target));
            const base = search.refusal.replace('; looking for the next window', '');
            if (step.value === null) {
                pilot.status = `${base}; no window to ${name} opens within 26 months`;
            } else {
                const days = Math.round((step.value - game.time) / SECONDS_PER_DAY);
                pilot.status = `${base}; the next window opens in about ${days} days (${formatDate(step.value).slice(0, 10)})`;
                game.events.push(`Next window to ${name}: about ${days} days from now`);
            }
            return;
        }
    }
}

/**
 * The comms board's windows for the ship flown now, from the body it is at: each station at another body and the
 * first date, from today, its economy route fits (null: none within the search; undefined: not worked out yet). Starts
 * the search, or a new one when the last is a week old or the ship, its class or its body has changed; it runs while
 * the board is open (stepBoardWindows). Null when the ship is at no body.
 * @param {Game} game
 * @returns {Map<number, number | null | undefined> | null}
 */
export function boardWindows(game) {
    const host = dominantBody(game.bodies, game.states, game.ship.position);
    if (host === 0) {
        return null;
    }
    const board = BOARDS.get(game.career);
    if (
        board &&
        game.time - board.time < BOARD_LIFE &&
        board.ship === game.ship &&
        board.classId === game.ship.classId &&
        board.host === host
    ) {
        return board.answers;
    }
    /** @type {Map<number, number | null | undefined>} */
    const answers = new Map();
    const home = planetOf(game, host);
    for (const [i, station] of STATIONS.entries()) {
        const at = game.bodies.findIndex((b) => b.name === station.host);
        const local = at === host || (home >= 0 && planetOf(game, at) === home);
        if (!local) {
            answers.set(i, undefined);
        }
    }
    const fresh = {
        time: game.time,
        ship: game.ship,
        classId: game.ship.classId,
        host,
        answers,
        steps: /** @type {Generator<void, void, void> | null} */ (null),
    };
    fresh.steps = boardSteps(game, host, answers);
    BOARDS.set(game.career, fresh);
    return answers;
}

/**
 * Runs the comms board's window search on for a frame, while the board is open.
 * @param {Game} game
 */
export function stepBoardWindows(game) {
    const board = BOARDS.get(game.career);
    if (game.overlay !== 'comms' || !board?.steps) {
        return;
    }
    for (let i = 0; i < DATES_PER_FRAME; i++) {
        if (board.steps.next().done) {
            board.steps = null;
            return;
        }
    }
}

/**
 * The board's search: each station in turn, its first date from today.
 * @param {Game} game
 * @param {number} host
 * @param {Map<number, number | null | undefined>} answers filled in as it goes
 * @returns {Generator<void, void, void>}
 */
function* boardSteps(game, host, answers) {
    for (const i of answers.keys()) {
        answers.set(i, yield* windowSteps(game, stationTrack(game.bodies, STATIONS[i]), host, 0));
    }
}

/**
 * The search as a generator yielding after each departure date tried, from first on; it returns the first date
 * whose direct economy route to the goal fits the Δv aboard, or null.
 * @param {Game} game
 * @param {import('./guidance.js').Track} goal
 * @param {number} host
 * @param {number} first the first departure tried, s from now
 * @returns {Generator<void, number | null, void>}
 */
function* windowSteps(game, goal, host, first) {
    const ship = game.ship;
    const now = game.time;
    const hostNow = game.states[host];
    const offset = ship.position.map((x, k) => x - hostNow.position[k]);
    const drift = ship.velocity.map((x, k) => x - hostNow.velocity[k]);
    const mu = game.bodies[0].mu;
    const horizon = Math.min(HORIZON, LIFE_SHARE * ship.lifeSupport);
    const floor = closestToSun(SHIP_CLASSES[ship.classId], ship);
    const aboard = AFFORD * deltaV(ship);
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    for (let t = now + first; t <= now + AHEAD; t += STEP) {
        bodyState(game.bodies, host, t, p, v);
        const r = p.map((x, k) => x + offset[k]);
        const w = v.map((x, k) => x + drift[k]);
        const route = economyTof(r, w, t, goal, mu, horizon, floor);
        yield;
        if (route.deltaV <= aboard) {
            return t;
        }
    }
    return null;
}
