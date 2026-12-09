// Contracts: offers from each station every week, heard after light-time; accepting, completing and failing them.
// Pay is set by what the job costs to fly for the cheapest class that can (the fastest, for a rush), so each class has
// work it earns on (docs/career.md, Contracts).

import {SOLAR_SYSTEM} from './asteroids.js';
import {CLASS_IDS} from './drives.js';
import {createStates, updateStates} from './ephemeris.js';
import {stateFromElements} from './kepler.js';
import {voyageCost} from './market.js';
import {cargoTotal} from './mining.js';
import {allCharted, CATALOGUE_EPOCH, elementsOf} from './populations.js';
import {voyage} from './reach.js';
import {random} from './rng.js';
import {createShip} from './ship.js';
import {BASE_PRICE, DOCK_RANGE, DOCK_SPEED, STATIONS, stationState} from './stations.js';
import {AU, C, SECONDS_PER_DAY} from './units.js';
import {makeWreck, wreckState} from './wrecks.js';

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
/** Pay: a base fee, plus this multiple of the running cost of the class the job is priced on; points by distance. */
const BASE_FEE = 150_000;
const COST_MARGIN = 1.3;
const BASE_POINTS = 50;
const POINTS_PER_AU = 30;
/** A failed contract costs this many points and two reputation with the client. */
const FAIL_POINTS = 80;
/** Offers fit the ship: drafts are redrawn this many times. Deadlines are this multiple of the pricing class's
 * estimated voyage (a rush this tighter one), at least so many days. */
const FIT_TRIES = 24;
/** Drafts made per frame while a week's offers are drawn up: each is priced against every class. */
const DRAFTS_PER_FRAME = 2;
const SLACK = 1.5;
const RUSH_SLACK = 1.1;
const MIN_DAYS = 5;
const RUSH_MIN_DAYS = 2;
/** Shares of hauls and of water or nickel-iron extractions that are bulk, and the loads, t. */
const BULK_HAUL_SHARE = 0.5;
const BULK_ORE_SHARE = 1 / 3;
const BULK_MIN = 300;
const BULK_MAX = 1000;
const NEAREST_BODIES = 20;
/** The Sun's GM, m³/s² (IAU 2015 nominal). */
const MU_SUN = 1.32712440041e20;
/** A crew's air lasts this long after their ship is disabled; a hulk waits longer. */
const RESCUE_TIME = 3 * SECONDS_PER_DAY;
const TOW_TIME = 12 * SECONDS_PER_DAY;
/** Rescues and tows are local but pay for the risk: multiples of the base fee, plus this per tonne towed. */
const RESCUE_FEE = 4;
const TOW_FEE = 3;
const TOW_FEE_PER_TONNE = 1_500;

/** A week's drafting under way, per career: the station drafted for, its nearest bodies, how many of its offers are
 * done and how many drafts the current one has had, and this week's positions. Not saved: a save mid-week drafts
 * nothing more for that week (a few frames' worth). */
const BATCHES =
    /** @type {WeakMap<import('../types.js').Career, {client: number, sites: {name: string, distance: number}[], made: number, tries: number,
        states: import('../types.js').BodyState[], charted: Float64Array}>} */ (new WeakMap());

/**
 * Posts the week's offers when it is time: from every station, for nearby bodies and other stations. Drafts are
 * redrawn until one fits the ship, up to FIT_TRIES for each offer. Each call makes at most this many drafts, so a
 * week's drafting is spread over frames instead of stalling one.
 * @param {Game} game
 * @param {number} [drafts]
 */
export function postOffers(game, drafts = DRAFTS_PER_FRAME) {
    const career = game.career;
    let batch = BATCHES.get(career);
    if (!batch) {
        if (game.time < career.nextOffers) {
            return;
        }
        career.nextOffers = game.time + OFFER_INTERVAL;
        career.offers = career.offers.filter((o) => game.time - o.offered < OFFER_LIFETIME);
        // Where the bodies and every charted body are this week, worked out once for all the stations' drafts.
        const states = updateStates(SOLAR_SYSTEM, game.time, createStates(SOLAR_SYSTEM));
        const charted = chartedPositions(game.time);
        batch = {client: -1, sites: [], made: OFFERS_PER_STATION, tries: 0, states, charted};
        BATCHES.set(career, batch);
    }
    for (let n = 0; n < drafts; n++) {
        if (batch.made === OFFERS_PER_STATION) {
            if (batch.client === STATIONS.length - 1) {
                BATCHES.delete(career);
                return;
            }
            batch.client++;
            batch.made = 0;
            batch.tries = 0;
            const from = [0, 0, 0];
            stationState(SOLAR_SYSTEM, batch.states, STATIONS[batch.client], game.time, from, [0, 0, 0]);
            batch.sites = nearestSites(from, batch.states, batch.charted);
        }
        const offer = draftOffer(game, batch.states, batch.client, batch.sites, batch.tries === 0);
        batch.tries++;
        if (offer) {
            career.offers.push(offer);
        }
        if (offer || batch.tries === FIT_TRIES) {
            batch.made++;
            batch.tries = 0;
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
            failContract(game, contract);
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
            messages.push(completeContract(game, contract));
        } else if (contract.kind === 'rescue' && contract.loaded && contract.client === station) {
            messages.push(completeContract(game, contract));
        } else if (contract.kind === 'tow' && contract.loaded && contract.client === station) {
            ship.towMass = Math.max(0, ship.towMass - contract.mass);
            messages.push(completeContract(game, contract));
        } else if (contract.kind === 'extract' && contract.client === station) {
            const ore = /** @type {Ore} */ (contract.ore);
            if (ship.cargo[ore] >= contract.mass) {
                ship.cargo[ore] -= contract.mass;
                ship.cargoMass = cargoTotal(ship);
                messages.push(completeContract(game, contract));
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
    return game.career.contracts.filter((c) => c.kind === 'survey' && c.body === body).map((c) => completeContract(game, c));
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
    if (contract.kind === 'rescue' || contract.kind === 'tow') {
        const wreck = /** @type {import('../types.js').Wreck} */ (contract.wreck);
        const what =
            contract.kind === 'rescue'
                ? `Rescue the crew of the ${wreck.name}`
                : `Tow the hulk ${wreck.name} (${(wreck.mass / 1000).toFixed(0)} t)`;
        return `${rush}${what} near ${wreck.host} to ${client}`;
    }
    if (contract.kind === 'haul') {
        return `${rush}Haul ${(contract.mass / 1000).toFixed(0)} t from ${client} to ${STATIONS[/** @type {number} */ (contract.destination)].name}`;
    }
    const amount = contract.ore === 'pgm' ? `${contract.mass.toFixed(0)} kg` : `${(contract.mass / 1000).toFixed(0)} t`;
    return `${rush}Extract ${amount} ${contract.ore} from ${contract.body} to ${client}`;
}

/**
 * Alongside a disabled ship of a held contract, within docking range and speed: take its crew aboard or make the tow
 * fast. Returns a message, or null when no hulk is in reach.
 * @param {Game} game
 * @returns {string | null}
 */
export function boardWreck(game) {
    const ship = game.ship;
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    for (const contract of game.career.contracts) {
        if (!contract.wreck || contract.loaded) {
            continue;
        }
        wreckState(game.bodies, game.states, contract.wreck, game.time, p, v);
        const distance = Math.hypot(...p.map((x, k) => x - ship.position[k]));
        if (distance > DOCK_RANGE) {
            continue;
        }
        const speed = Math.hypot(...v.map((x, k) => x - ship.velocity[k]));
        if (speed > DOCK_SPEED) {
            return `Too fast to come alongside: ${speed.toFixed(1)} m/s relative to the ${contract.wreck.name}`;
        }
        contract.loaded = true;
        forgetWreck(game, contract);
        if (contract.kind === 'tow') {
            ship.towMass += contract.mass;
            return `Tow made fast: ${(contract.mass / 1000).toFixed(0)} t of ${contract.wreck.name}. Take it to ${STATIONS[contract.client].name}`;
        }
        return `Crew of the ${contract.wreck.name} aboard. Take them to ${STATIONS[contract.client].name}`;
    }
    return null;
}

/**
 * Whole seconds of light-time from a point to the ship: an offer from the station next door is heard at once.
 * @param {Game} game
 * @param {Vec3} from
 */
function lightDelay(game, from) {
    const ship = game.ship.position;
    return Math.floor(Math.hypot(...from.map((x, k) => x - ship[k])) / C);
}

/**
 * A rescue or tow offer: a hulk near the client, a short deadline for a crew, pay for the risk and the mass.
 * @param {Game} game
 * @param {Vec3} from
 * @param {number} client
 * @param {'rescue' | 'tow'} kind
 * @returns {Contract}
 */
function wreckOffer(game, from, client, kind) {
    const wreck = makeWreck(game, client, kind);
    const pay = kind === 'rescue' ? RESCUE_FEE * BASE_FEE : Math.round(TOW_FEE * BASE_FEE + (TOW_FEE_PER_TONNE * wreck.mass) / 1000);
    return {
        id: game.career.nextId++,
        kind,
        rush: kind === 'rescue',
        client,
        body: null,
        ore: null,
        mass: kind === 'tow' ? wreck.mass : 0,
        destination: null,
        pay,
        points: kind === 'rescue' ? 3 * BASE_POINTS : 2 * BASE_POINTS,
        deadline: game.time + (kind === 'rescue' ? RESCUE_TIME : TOW_TIME),
        offered: game.time,
        arrives: game.time + lightDelay(game, from),
        loaded: false,
        wreck,
    };
}

/**
 * Drops the target when it is a hulk that is now aboard, in tow or no longer under contract.
 * @param {Game} game
 * @param {Contract} contract
 */
function forgetWreck(game, contract) {
    if (game.target?.kind === 'wreck' && game.target.index === contract.id) {
        game.target = null;
    }
}

/**
 * Pays a contract out and drops it. Returns the message.
 * @param {Game} game
 * @param {Contract} contract
 */
export function completeContract(game, contract) {
    const career = game.career;
    const standing = 1 + Math.min(0.5, 0.05 * Math.max(0, career.reputation[contract.client]));
    const pay = Math.round(contract.pay * standing);
    career.credits += pay;
    career.points += contract.points;
    career.reputation[contract.client] += 1;
    career.contracts = career.contracts.filter((c) => c !== contract);
    forgetWreck(game, contract);
    return `Contract complete: ${describe(contract)}  +${pay.toLocaleString('en-US')} cr  +${contract.points} points`;
}

/**
 * Fails a contract: points and reputation lost, freight or a tow aboard given up.
 * @param {Game} game
 * @param {Contract} contract
 */
export function failContract(game, contract) {
    const career = game.career;
    career.points -= FAIL_POINTS;
    career.reputation[contract.client] -= 2;
    if (contract.kind === 'haul' && contract.loaded) {
        game.ship.cargo.freight = Math.max(0, game.ship.cargo.freight - contract.mass);
        game.ship.cargoMass = cargoTotal(game.ship);
    }
    if (contract.kind === 'tow' && contract.loaded) {
        game.ship.towMass = Math.max(0, game.ship.towMass - contract.mass);
    }
    career.contracts = career.contracts.filter((c) => c !== contract);
    forgetWreck(game, contract);
}

/**
 * One draft of an offer the ship flown now can do (docs/career.md, Contracts): priced on the cheapest class that can do
 * it (the fastest, for a rush; for a rescue or tow, the cheapest that makes its fixed deadline), its deadline set from
 * that class's time, and offered only if this ship fits and makes it. Null if this draft is not for this ship.
 * @param {Game} game
 * @param {import('../types.js').BodyState[]} states
 * @param {number} client
 * @param {{name: string, distance: number}[]} sites the bodies nearest the client, nearest first
 * @param {boolean} first whether this is the slot's first draft
 * @returns {Contract | null}
 */
function draftOffer(game, states, client, sites, first) {
    const {offer, value} = makeOffer(game, states, client, sites);
    // Only a slot's first draft may be a haul: hauls nearly always fit, and as redraws they filled every slot the
    // other jobs could not, two thirds of the board.
    if (offer.kind === 'haul' && !first) {
        return null;
    }
    const fixed = offer.kind === 'rescue' || offer.kind === 'tow';
    // The ship's own estimate first: most drafts that fail, fail here, before every class is priced.
    const trip = voyage(game, game.ship, offer);
    if (!trip.fits || (fixed && game.time + trip.time > offer.deadline)) {
        return null;
    }
    const price = jobPrice(game, offer, fixed ? offer.deadline : Infinity);
    if (!price) {
        return null;
    }
    const basis = offer.rush && !fixed ? price.fastest : price.cheapest;
    const deadline = fixed
        ? offer.deadline
        : game.time + Math.max((offer.rush ? RUSH_MIN_DAYS : MIN_DAYS) * SECONDS_PER_DAY, (offer.rush ? RUSH_SLACK : SLACK) * basis.time);
    const pay = Math.round(offer.pay + COST_MARGIN * basis.cost + 1.6 * value);
    // Only work that pays this ship for running the voyage: a torch at Earth was offered surveys paying 1.2M cr that
    // cost it 3M to 6M in helium-3.
    if (pay < voyageCost(game.ship, trip, offer.client)) {
        return null;
    }
    return game.time + trip.time <= deadline ? {...offer, deadline, pay} : null;
}

/**
 * What a job costs and takes for the classes that can do it: a new ship of each at the client, by its own estimate,
 * within a deadline if one is given. The cheapest to run and the fastest, or null if none can.
 * @param {Game} game
 * @param {Pick<Contract, 'kind' | 'client' | 'body' | 'destination' | 'mass' | 'ore' | 'wreck'>} job
 * @param {number} deadline
 */
function jobPrice(game, job, deadline) {
    /** @type {{cost: number, time: number}[]} */
    const able = [];
    for (const classId of CLASS_IDS) {
        const ship = createShip(game.bodies, game.states, 0, classId);
        ship.docked = job.client;
        const trip = voyage(game, ship, job);
        if (trip.fits && game.time + trip.time <= deadline) {
            able.push({cost: voyageCost(ship, trip, job.client), time: trip.time});
        }
    }
    if (able.length === 0) {
        return null;
    }
    return {
        cheapest: able.reduce((a, b) => (b.cost < a.cost ? b : a)),
        fastest: able.reduce((a, b) => (b.time < a.time ? b : a)),
    };
}

/**
 * A job drawn at random, before pricing: its pay holds only the fixed fee, its deadline only a rescue's or tow's; the
 * cargo's value at the client's prices comes with it, for an extraction.
 * @param {Game} game
 * @param {import('../types.js').BodyState[]} states
 * @param {number} client
 * @param {{name: string, distance: number}[]} sites
 * @returns {{offer: Contract, value: number}}
 */
function makeOffer(game, states, client, sites) {
    const from = [0, 0, 0];
    stationState(SOLAR_SYSTEM, states, STATIONS[client], game.time, from, [0, 0, 0]);
    const roll = random(game);
    const rush = random(game) < 0.2;
    /** @type {Contract['kind']} */
    const kind = roll < 0.42 ? 'extract' : roll < 0.67 ? 'survey' : roll < 0.84 ? 'haul' : roll < 0.92 ? 'rescue' : 'tow';
    if (kind === 'rescue' || kind === 'tow') {
        return {offer: wreckOffer(game, from, client, kind), value: 0};
    }
    let distance;
    let body = null;
    let destination = null;
    let payer = client;
    /** @type {Ore | null} */
    let ore = null;
    let mass = 0;
    let value = 0;
    if (kind === 'haul') {
        // A far station's haul is an order, delivered to it from the station nearest the ship (docs/career.md).
        const near = nearestStation(game, states);
        const other = (client + 1 + Math.floor(random(game) * (STATIONS.length - 1))) % STATIONS.length;
        payer = near;
        destination = near === client ? other : client;
        const start = [0, 0, 0];
        const to = [0, 0, 0];
        stationState(SOLAR_SYSTEM, states, STATIONS[payer], game.time, start, [0, 0, 0]);
        stationState(SOLAR_SYSTEM, states, STATIONS[destination], game.time, to, [0, 0, 0]);
        distance = Math.hypot(...to.map((x, k) => x - start[k]));
        mass = (random(game) < BULK_HAUL_SHARE ? bulkTonnes(game) : 20 + Math.floor(random(game) * 60)) * 1000;
    } else {
        const site = sites[Math.floor(random(game) * sites.length)];
        body = site.name;
        distance = site.distance;
        if (kind === 'extract') {
            ore = wantedOre(game, client);
            const bulk = ore !== 'pgm' && random(game) < BULK_ORE_SHARE;
            mass = ore === 'pgm' ? 2 + Math.floor(random(game) * 8) : (bulk ? bulkTonnes(game) : 30 + Math.floor(random(game) * 90)) * 1000;
            value = (BASE_PRICE[ore] * STATIONS[client].prices[ore] * mass) / 1000;
        }
    }
    const au = distance / AU;
    const delay = lightDelay(game, from);
    const id = game.career.nextId++;
    const offer = {
        id,
        kind,
        rush,
        client: payer,
        body,
        ore,
        mass,
        destination,
        pay: BASE_FEE,
        points: Math.round(BASE_POINTS + POINTS_PER_AU * au),
        deadline: game.time,
        offered: game.time,
        arrives: game.time + delay,
        loaded: false,
    };
    return {offer, value};
}

/**
 * A bulk load, whole tonnes.
 * @param {Game} game
 */
function bulkTonnes(game) {
    return BULK_MIN + Math.floor(random(game) * (BULK_MAX - BULK_MIN + 1));
}

/**
 * Every charted body's heliocentric position at a time, as x, y, z triples.
 * @param {number} time
 */
function chartedPositions(time) {
    const list = allCharted();
    const out = new Float64Array(list.length * 3);
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    for (const [i, body] of list.entries()) {
        const el = elementsOf(body);
        const n = Math.sqrt(MU_SUN / el.a ** 3);
        stateFromElements({...el, meanAnomaly: el.meanAnomaly + n * (time - CATALOGUE_EPOCH)}, MU_SUN, p, v);
        out[3 * i] = p[0];
        out[3 * i + 1] = p[1];
        out[3 * i + 2] = p[2];
    }
    return out;
}

/**
 * The bodies a job near a station is drawn from: the twenty nearest of the charted bodies, the named ones and the
 * small landable moons (Phobos and Deimos, by Mars's stations), nearest first.
 * @param {Vec3} from
 * @param {import('../types.js').BodyState[]} states
 * @param {Float64Array} charted positions from chartedPositions
 */
function nearestSites(from, states, charted) {
    /** @type {{name: string, distance: number}[]} */
    const nearest = [];
    // Keeps the nearest few in order as it goes, rather than sorting thousands.
    const consider = (/** @type {string} */ name, /** @type {number} */ distance) => {
        if (nearest.length === NEAREST_BODIES && distance >= nearest[NEAREST_BODIES - 1].distance) {
            return;
        }
        let k = nearest.length;
        while (k > 0 && nearest[k - 1].distance > distance) {
            k--;
        }
        nearest.splice(k, 0, {name, distance});
        nearest.length = Math.min(nearest.length, NEAREST_BODIES);
    };
    const list = allCharted();
    for (let i = 0; i < list.length; i++) {
        consider(list[i].name, Math.hypot(charted[3 * i] - from[0], charted[3 * i + 1] - from[1], charted[3 * i + 2] - from[2]));
    }
    for (const [i, def] of SOLAR_SYSTEM.entries()) {
        if (def.kind === 'asteroid' || (def.kind === 'moon' && def.look.shape)) {
            const s = states[i].position;
            consider(def.name, Math.hypot(s[0] - from[0], s[1] - from[1], s[2] - from[2]));
        }
    }
    return nearest;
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

/**
 * The station nearest the ship flown now: where it docks, or the closest by distance.
 * @param {Game} game
 * @param {import('../types.js').BodyState[]} states
 */
function nearestStation(game, states) {
    if (game.ship.docked !== null) {
        return game.ship.docked;
    }
    const at = [0, 0, 0];
    let best = 0;
    let bestDistance = Infinity;
    for (const [i, station] of STATIONS.entries()) {
        stationState(SOLAR_SYSTEM, states, station, game.time, at, [0, 0, 0]);
        const d = Math.hypot(...at.map((x, k) => x - game.ship.position[k]));
        if (d < bestDistance) {
            best = i;
            bestDistance = d;
        }
    }
    return best;
}
