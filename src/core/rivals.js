// Rival companies: they compete for the same work without shooting. They take offers you sit on, strip the best ore
// from sites they reach first, dump cargo on markets, and at stations that do not like you, someone fouls your fuel.

import {describe} from './contracts.js';
import {hash3, seedOf} from './noise.js';
import {random} from './rng.js';
import {ORES, STATIONS} from './stations.js';
import {COMPANIES} from './traffic.js';
import {SECONDS_PER_DAY} from './units.js';

/**
 * @typedef {import('../types.js').Game} Game
 */

/** Chance a day that a rival takes an offer you have heard and not answered. */
const TAKE_CHANCE = 0.1;
/** Chance a contract site has been reached first by a rival, and what their rig leaves of the grade. */
const JUMP_CHANCE = 0.25;
const JUMPED_GRADE = 0.7;
/** A rival dumps cargo on some market about once in this many days, this many tonnes. */
const DUMP_DAYS = 14;
const DUMP_TONNES = [200, 600];
/** Refuelling where your reputation is below zero: the chance the reaction mass is fouled, and the drive wear. */
const FOUL_CHANCE = 0.1;
const FOUL_WEAR = 0.15;

/**
 * The rivals' day: offers taken, cargo dumped. Runs once per game day in a career.
 * @param {Game} game
 */
export function stepRivals(game) {
    const career = game.career;
    if (career.mode !== 'career' || game.time < career.rivals.next) {
        return;
    }
    career.rivals.next = game.time + SECONDS_PER_DAY;
    for (const offer of [...career.offers]) {
        if (offer.arrives <= game.time && random(game) < TAKE_CHANCE) {
            career.offers = career.offers.filter((o) => o !== offer);
            game.events.push(`${rivalName(game)} took: ${describe(offer)}`);
        }
    }
    if (random(game) < 1 / DUMP_DAYS) {
        const station = Math.floor(random(game) * STATIONS.length);
        const ore = Math.floor(random(game) * 2);
        const tonnes = DUMP_TONNES[0] + random(game) * (DUMP_TONNES[1] - DUMP_TONNES[0]);
        career.market.glut[station][ore] += tonnes;
        game.events.push(`${rivalName(game)} dumped ${tonnes.toFixed(0)} t of ${ORES[ore]} at ${STATIONS[station].name}`);
    }
}

/**
 * Whether a rival reached a contract site first. Fixed per site and contract, so sampling again does not change it.
 * @param {string} body
 * @param {number} contractId
 */
export function claimJumped(body, contractId) {
    return hash3(seedOf(body) % 10_000, contractId, 1, 97) < JUMP_CHANCE;
}

/** What a rival's rig leaves of a site's grade. */
export const JUMPED_GRADE_SHARE = JUMPED_GRADE;

/**
 * After refuelling: at a station where your reputation is below zero, the reaction mass may have been fouled.
 * Returns a message, or null.
 * @param {Game} game
 */
export function foulFuel(game) {
    const station = game.ship.docked;
    if (station === null || game.career.reputation[station] >= 0 || random(game) >= FOUL_CHANCE) {
        return null;
    }
    game.ship.condition.drive = Math.max(0, game.ship.condition.drive - FOUL_WEAR);
    return `Fouled reaction mass at ${STATIONS[station].name}: drive worn ${Math.round(FOUL_WEAR * 100)}%`;
}

/** @param {Game} game */
function rivalName(game) {
    return COMPANIES[1 + Math.floor(random(game) * (COMPANIES.length - 1))].name;
}
