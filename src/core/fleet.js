// The fleet (docs/career.md, Fleet): ships the company owns besides the one the pilot flies, berthed at stations or
// away on contracts scheduled from their estimates, and taking over one of them.
// Bend: ships away on jobs are not integrated, only scheduled from the voyage estimate; flying each through the full
// physics would multiply a frame's cost by the fleet's size.

import {completeContract, describe, failContract} from './contracts.js';
import {SHIP_CLASSES} from './drives.js';
import {refuelQuote, topUp} from './market.js';
import {jobStops, legHome, stopTrack, voyage} from './reach.js';
import {STATIONS, stationTrack} from './stations.js';
import {SECONDS_PER_DAY} from './units.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').FleetShip} FleetShip
 * @typedef {import('../types.js').Vec3} Vec3
 */

/** Berth fee per ship berthed, integer credits a day. */
export const BERTH_FEE = 2_000;

/**
 * The fleet's clockwork: berth fees each day, and jobs completed, failed and come home on schedule.
 * @param {Game} game
 */
export function stepFleet(game) {
    const career = game.career;
    while (game.time >= career.berthDue) {
        const berthed = career.fleet.filter((f) => f.job === null).length;
        charge(game, berthed * BERTH_FEE);
        career.berthDue += SECONDS_PER_DAY;
    }
    for (const entry of career.fleet) {
        const job = entry.job;
        if (!job) {
            continue;
        }
        if (!job.paid && (game.time >= job.done || game.time > job.contract.deadline)) {
            job.paid = true;
            const name = SHIP_CLASSES[entry.ship.classId].name;
            if (job.done <= job.contract.deadline) {
                game.events.push(`${name}: ${completeContract(game, job.contract)}`);
            } else {
                failContract(game, job.contract);
                game.events.push(`${name}: contract failed: ${describe(job.contract)}`);
            }
        }
        if (game.time >= job.arrivals[job.arrivals.length - 1]) {
            berthHome(game, entry);
        }
    }
}

/**
 * The fleet ships berthed at a station, by their index in the fleet.
 * @param {Game} game
 * @param {number} station
 */
export function berthedAt(game, station) {
    return game.career.fleet.flatMap((f, i) => (f.job === null && f.berth === station ? [i] : []));
}

/**
 * Takes over a fleet ship berthed where the pilot is docked; the ship left behind stays berthed there. Returns a
 * message.
 * @param {Game} game
 * @param {number} index into the fleet
 */
export function takeOver(game, index) {
    const entry = game.career.fleet[index];
    const station = game.ship.docked;
    if (!entry || station === null || entry.job !== null || entry.berth !== station) {
        return 'No such ship berthed here';
    }
    if (game.career.contracts.some((c) => c.loaded)) {
        return 'Deliver what is aboard first: freight, a crew or a tow goes with this ship';
    }
    const left = game.ship;
    game.ship = entry.ship;
    game.ship.docked = station;
    game.shipClass = game.ship.classId;
    entry.ship = left;
    entry.berth = station;
    game.autopilot.mode = 'off';
    return `Now flying the ${SHIP_CLASSES[game.ship.classId].name}; the ${SHIP_CLASSES[left.classId].name} stays berthed`;
}

/**
 * Takes over any fleet ship berthed anywhere, after the ship flown is lost. Returns whether there was one.
 * @param {Game} game
 */
export function takeOverAnywhere(game) {
    const index = game.career.fleet.findIndex((f) => f.job === null);
    if (index < 0) {
        return false;
    }
    const [entry] = game.career.fleet.splice(index, 1);
    game.ship = entry.ship;
    game.ship.docked = entry.berth;
    game.shipClass = game.ship.classId;
    game.events.push(`Took over the ${SHIP_CLASSES[game.ship.classId].name} berthed at ${STATIONS[entry.berth].name}`);
    return true;
}

/**
 * Whether a fleet ship could fly a held contract: one not yet started, that its estimate says it can do by the
 * deadline from its berth.
 * @param {Game} game
 * @param {FleetShip} entry
 * @param {import('../types.js').Contract} contract
 */
export function canSend(game, entry, contract) {
    if (contract.loaded || entry.job !== null) {
        return false;
    }
    const trip = voyage(game, entry.ship, contract);
    return trip.fits && game.time + trip.time <= contract.deadline;
}

/**
 * Sends a fleet ship berthed where the pilot is on one of the pilot's held contracts. Returns a message.
 * @param {Game} game
 * @param {number} index into the fleet
 * @param {number} held index into the held contracts
 */
export function sendOnJob(game, index, held) {
    const career = game.career;
    const entry = career.fleet[index];
    const contract = career.contracts[held];
    if (!entry || entry.job !== null || entry.berth !== game.ship.docked) {
        return 'No such ship berthed here';
    }
    if (!contract) {
        return 'No such contract';
    }
    if (!canSend(game, entry, contract)) {
        return `The ${SHIP_CLASSES[entry.ship.classId].name} cannot do that one in time`;
    }
    const trip = voyage(game, entry.ship, contract);
    const stops = jobStops(contract);
    /** @type {number[]} */
    const arrivals = [];
    let t = game.time;
    for (const seconds of trip.legs) {
        t += seconds;
        arrivals.push(t);
    }
    const done = game.time + trip.time;
    arrivals.push(done + legHome(game, entry.ship, stops[stops.length - 1], entry.berth, done));
    entry.job = {contract, home: entry.berth, left: game.time, arrivals, done, paid: false, propellant: trip.propellant};
    career.contracts = career.contracts.filter((c) => c !== contract);
    if (game.target?.kind === 'wreck' && game.target.index === contract.id) {
        game.target = null;
    }
    return `The ${SHIP_CLASSES[entry.ship.classId].name} leaves: ${describe(contract)}`;
}

/**
 * Where a fleet ship on a job is now, for the nav map: on a straight path between its stops (docs/career.md, Fleet),
 * waiting at the last stop while the work is done. Also the stops' positions, home first.
 * @param {Game} game
 * @param {FleetShip} entry
 * @returns {{position: Vec3, stops: Vec3[]} | null}
 */
export function fleetPosition(game, entry) {
    const job = entry.job;
    if (!job) {
        return null;
    }
    const tracks = [stationTrack(game.bodies, STATIONS[job.home]), ...jobStops(job.contract).map((s) => stopTrack(game, s))];
    tracks.push(tracks[0]);
    const stops = tracks.map((track) => {
        const p = [0, 0, 0];
        track(game.time, p, [0, 0, 0]);
        return p;
    });
    // Leg i runs from stop i to stop i + 1, between the times below; the work holds the ship at the last job stop.
    const last = job.arrivals.length - 1;
    const starts = [job.left, ...job.arrivals.slice(0, last - 1), job.done];
    const ends = job.arrivals;
    let leg = 0;
    while (leg < last && game.time >= ends[leg]) {
        leg++;
    }
    const share = Math.max(0, Math.min(1, (game.time - starts[leg]) / Math.max(1, ends[leg] - starts[leg])));
    const position = stops[leg].map((x, k) => x + (stops[leg + 1][k] - x) * share);
    return {position, stops};
}

/**
 * A fleet ship home from a job: berthed where it set out from, its propellant and stores used, then topped up at the
 * berth and charged.
 * @param {Game} game
 * @param {FleetShip} entry
 */
function berthHome(game, entry) {
    const job = /** @type {import('../types.js').FleetJob} */ (entry.job);
    const ship = entry.ship;
    ship.reactionMass = Math.max(0, ship.reactionMass - job.propellant);
    ship.lifeSupport = Math.max(0, ship.lifeSupport - (game.time - job.left));
    ship.docked = job.home;
    entry.berth = job.home;
    entry.job = null;
    const quote = refuelQuote(game, ship);
    charge(game, quote.cost);
    topUp(ship, quote);
    game.events.push(
        `${SHIP_CLASSES[ship.classId].name} back at ${STATIONS[job.home].name}; resupplied for ${quote.cost.toLocaleString('en-US')} cr`,
    );
}

/**
 * Takes a running cost from the credits; what they cannot cover goes on the debt.
 * @param {Game} game
 * @param {number} amount integer credits
 */
function charge(game, amount) {
    const career = game.career;
    const paid = Math.min(amount, Math.max(0, career.credits));
    career.credits -= paid;
    career.debt += amount - paid;
}
