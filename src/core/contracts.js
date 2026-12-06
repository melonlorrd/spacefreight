// Contracts: offers from each station every week, heard after light-time; accepting, completing and failing them.
// Pay scales with the distance the job really spans, so a fair offer is one the same physics can fly.

import {SOLAR_SYSTEM} from './asteroids.js';
import {createStates, updateStates} from './ephemeris.js';
import {stateFromElements} from './kepler.js';
import {cargoTotal} from './mining.js';
import {allCharted, CATALOGUE_EPOCH, elementsOf} from './populations.js';
import {random} from './rng.js';
import {BASE_PRICE, STATIONS, stationState} from './stations.js';
import {AU, C, G0, SECONDS_PER_DAY} from './units.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').Contract} Contract
 * @typedef {import('../types.js').Ore} Ore
 * @typedef {import('../types.js').Vec3} Vec3
 */

/** New offers each week; each station posts this many; offers lapse after two weeks unanswered. */
const OFFER_INTERVAL = 7 * SECONDS_PER_DAY;
const OFFERS_PER_STATION = 2;
const OFFER_LIFETIME = 14 * SECONDS_PER_DAY;
/** At most this many contracts held at once. */
export const MAX_CONTRACTS = 3;
/** Pay: a base fee, plus a fee per AU of the job, and points likewise. */
const BASE_FEE = 150_000;
const FEE_PER_AU = 250_000;
const BASE_POINTS = 50;
const POINTS_PER_AU = 30;
/** A failed contract costs this many points and two reputation with the client. */
const FAIL_POINTS = 80;
/** Deadlines allow three times a 0.3 g brachistochrone, at least five days; a rush half that, at most two days less. */
const PLANNING_ACCEL = 0.3 * G0;
const NEAREST_BODIES = 20;

/**
 * Posts the week's offers when it is time: from every station, for nearby bodies and other stations.
 * @param {Game} game
 */
export function postOffers(game) {
    const career = game.career;
    if (game.time < career.nextOffers) {
        return;
    }
    career.nextOffers = game.time + OFFER_INTERVAL;
    career.offers = career.offers.filter((o) => game.time - o.offered < OFFER_LIFETIME);
    const states = updateStates(SOLAR_SYSTEM, game.time, createStates(SOLAR_SYSTEM));
    for (const [client] of STATIONS.entries()) {
        for (let k = 0; k < OFFERS_PER_STATION; k++) {
            career.offers.push(makeOffer(game, states, client));
        }
    }
}

/**
 * Accepts an offer that has reached the ship, if there is room. Returns a message.
 * @param {Game} game
 * @param {number} index into the offers that have arrived
 */
export function acceptOffer(game, index) {
    const career = game.career;
    const heard = career.offers.filter((o) => o.arrives <= game.time);
    const offer = heard[index];
    if (!offer) {
        return 'No such offer';
    }
    if (career.contracts.length >= MAX_CONTRACTS) {
        return `You can hold ${MAX_CONTRACTS} contracts at once`;
    }
    career.offers = career.offers.filter((o) => o !== offer);
    career.contracts.push(offer);
    return `Accepted: ${describe(offer)}`;
}

/**
 * Fails contracts past their deadline: points and reputation lost, freight given up.
 * @param {Game} game
 */
export function expireContracts(game) {
    const career = game.career;
    for (const contract of [...career.contracts]) {
        if (game.time > contract.deadline) {
            fail(game, contract);
            game.events.push(`Contract failed: ${describe(contract)}`);
        }
    }
}

/**
 * Docked at a station: load freight for hauls from here, deliver what is due here. Returns messages.
 * @param {Game} game
 * @param {number} station
 */
export function dockedAt(game, station) {
    const ship = game.ship;
    const messages = [];
    for (const contract of [...game.career.contracts]) {
        if (contract.kind === 'haul' && contract.client === station && !contract.loaded) {
            if (ship.kit.cargoCapacity - ship.cargoMass >= contract.mass) {
                ship.cargo.freight += contract.mass;
                ship.cargoMass = cargoTotal(ship);
                contract.loaded = true;
                messages.push(
                    `Freight loaded: ${(contract.mass / 1000).toFixed(0)} t for ${STATIONS[/** @type {number} */ (contract.destination)].name}`,
                );
            } else {
                messages.push('No room in the hold for the freight');
            }
        } else if (contract.kind === 'haul' && contract.loaded && contract.destination === station) {
            ship.cargo.freight = Math.max(0, ship.cargo.freight - contract.mass);
            ship.cargoMass = cargoTotal(ship);
            messages.push(complete(game, contract));
        } else if (contract.kind === 'extract' && contract.client === station) {
            const ore = /** @type {Ore} */ (contract.ore);
            if (ship.cargo[ore] >= contract.mass) {
                ship.cargo[ore] -= contract.mass;
                ship.cargoMass = cargoTotal(ship);
                messages.push(complete(game, contract));
            }
        }
    }
    return messages;
}

/**
 * A core sample was taken on a body: survey contracts for it are done.
 * @param {Game} game
 * @param {string} body
 */
export function sampledBody(game, body) {
    return game.career.contracts.filter((c) => c.kind === 'survey' && c.body === body).map((c) => complete(game, c));
}

/**
 * One line about a contract, such as "Extract 80 t water to Piazzi Port".
 * @param {Contract} contract
 */
export function describe(contract) {
    const client = STATIONS[contract.client].name;
    const rush = contract.rush ? 'RUSH ' : '';
    if (contract.kind === 'survey') {
        return `${rush}Survey ${contract.body} for ${client}`;
    }
    if (contract.kind === 'haul') {
        return `${rush}Haul ${(contract.mass / 1000).toFixed(0)} t from ${client} to ${STATIONS[/** @type {number} */ (contract.destination)].name}`;
    }
    const amount = contract.ore === 'pgm' ? `${contract.mass.toFixed(0)} kg` : `${(contract.mass / 1000).toFixed(0)} t`;
    return `${rush}Extract ${amount} ${contract.ore} from ${contract.body} to ${client}`;
}

/**
 * @param {Game} game
 * @param {Contract} contract
 */
function complete(game, contract) {
    const career = game.career;
    const standing = 1 + Math.min(0.5, 0.05 * Math.max(0, career.reputation[contract.client]));
    const pay = Math.round(contract.pay * standing);
    career.credits += pay;
    career.points += contract.points;
    career.reputation[contract.client] += 1;
    career.contracts = career.contracts.filter((c) => c !== contract);
    return `Contract complete: ${describe(contract)}  +${pay.toLocaleString('en-US')} cr  +${contract.points} points`;
}

/**
 * @param {Game} game
 * @param {Contract} contract
 */
function fail(game, contract) {
    const career = game.career;
    career.points -= FAIL_POINTS;
    career.reputation[contract.client] -= 2;
    if (contract.kind === 'haul' && contract.loaded) {
        game.ship.cargo.freight = Math.max(0, game.ship.cargo.freight - contract.mass);
        game.ship.cargoMass = cargoTotal(game.ship);
    }
    career.contracts = career.contracts.filter((c) => c !== contract);
}

/**
 * @param {Game} game
 * @param {import('../types.js').BodyState[]} states
 * @param {number} client
 * @returns {Contract}
 */
function makeOffer(game, states, client) {
    const from = [0, 0, 0];
    stationState(SOLAR_SYSTEM, states, STATIONS[client], game.time, from, [0, 0, 0]);
    const roll = random(game);
    const rush = random(game) < 0.2;
    /** @type {Contract['kind']} */
    const kind = roll < 0.5 ? 'extract' : roll < 0.8 ? 'survey' : 'haul';
    let distance;
    let body = null;
    let destination = null;
    /** @type {Ore | null} */
    let ore = null;
    let mass = 0;
    let value = 0;
    if (kind === 'haul') {
        destination = (client + 1 + Math.floor(random(game) * (STATIONS.length - 1))) % STATIONS.length;
        const to = [0, 0, 0];
        stationState(SOLAR_SYSTEM, states, STATIONS[destination], game.time, to, [0, 0, 0]);
        distance = Math.hypot(...to.map((x, k) => x - from[k]));
        mass = (20 + Math.floor(random(game) * 60)) * 1000;
    } else {
        const site = nearbyBody(game, from, states);
        body = site.name;
        distance = site.distance;
        if (kind === 'extract') {
            ore = wantedOre(game, client);
            mass = ore === 'pgm' ? 2 + Math.floor(random(game) * 8) : (30 + Math.floor(random(game) * 90)) * 1000;
            value = (BASE_PRICE[ore] * STATIONS[client].prices[ore] * mass) / 1000;
        }
    }
    const au = distance / AU;
    const trip = 2 * Math.sqrt(distance / PLANNING_ACCEL);
    const allowed = rush ? Math.max(2 * SECONDS_PER_DAY, 1.5 * trip) : Math.max(5 * SECONDS_PER_DAY, 3 * trip);
    const pay = Math.round((BASE_FEE + FEE_PER_AU * au + 1.6 * value) * (rush ? 1.8 : 1));
    const ship = game.ship.position;
    // Whole seconds of light-time: an offer from the station next door is heard at once.
    const delay = Math.floor(Math.hypot(...from.map((x, k) => x - ship[k])) / C);
    const id = game.career.nextId++;
    return {
        id,
        kind,
        rush,
        client,
        body,
        ore,
        mass,
        destination,
        pay,
        points: Math.round(BASE_POINTS + POINTS_PER_AU * au),
        deadline: game.time + allowed,
        offered: game.time,
        arrives: game.time + delay,
        loaded: false,
    };
}

/**
 * A body for a job near a station: one of the twenty charted bodies nearest it, or a named one.
 * @param {Game} game
 * @param {Vec3} from
 * @param {import('../types.js').BodyState[]} states
 */
function nearbyBody(game, from, states) {
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    const ranked = allCharted().map((body) => {
        const el = elementsOf(body);
        const n = Math.sqrt(1.32712440041e20 / el.a ** 3);
        stateFromElements({...el, meanAnomaly: el.meanAnomaly + n * (game.time - CATALOGUE_EPOCH)}, 1.32712440041e20, p, v);
        return {name: body.name, distance: Math.hypot(p[0] - from[0], p[1] - from[1], p[2] - from[2])};
    });
    for (const [i, def] of SOLAR_SYSTEM.entries()) {
        if (def.kind === 'asteroid') {
            const s = states[i].position;
            ranked.push({name: def.name, distance: Math.hypot(s[0] - from[0], s[1] - from[1], s[2] - from[2])});
        }
    }
    ranked.sort((a, b) => a.distance - b.distance);
    return ranked[Math.floor(random(game) * Math.min(NEAREST_BODIES, ranked.length))];
}

/**
 * The product a station wants most, with some chance of another.
 * @param {Game} game
 * @param {number} client
 * @returns {Ore}
 */
function wantedOre(game, client) {
    const prices = STATIONS[client].prices;
    const ores = /** @type {Ore[]} */ (Object.keys(prices));
    ores.sort((a, b) => prices[b] - prices[a]);
    const u = random(game);
    return u < 0.15 ? 'pgm' : u < 0.7 ? (ores[0] === 'pgm' ? ores[1] : ores[0]) : ores[ores.length - 1];
}
