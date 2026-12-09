// The career around the flying: money and the lease, docking at stations, the comms board and the market screens,
// and mining (survey, core samples, drilling).

import {feetPosition} from './contact.js';
import {acceptOffer, boardWreck, describe, dockedAt, expireContracts, postOffers, sampledBody} from './contracts.js';
import {CLASS_IDS, SHIP_CLASSES} from './drives.js';
import {sendOnJob, stepFleet, takeOver} from './fleet.js';
import {stepGuide} from './guide.js';
import {buyUpgrade, createMarket, fullLoad, refuel, repair, repairQuote, SHIP_PRICES, sellCargo, stepMarkets} from './market.js';
import {mulVecTransposed} from './math/mat.js';
import {between} from './math/quat.js';
import {BY_VALUE, compositionOf, dig, RIG_HEAT, RIG_WORN, SURVEY_RANGE, SURVEY_TIME, siteGrade} from './mining.js';
import {claimJumped, foulFuel, JUMPED_GRADE_SHARE, stepRivals} from './rivals.js';
import {createShip} from './ship.js';
import {DOCK_RANGE, DOCK_SPEED, homeStation, RING_RADIUS, STATIONS, stationState} from './stations.js';
import {SECONDS_PER_DAY} from './units.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').Career} Career
 * @typedef {import('../types.js').Home} Home
 */

/** A new pilot's money and the lease on the company ship, credits; payments fall due every 30 days. */
export const START_CREDITS = 1_000_000;
export const START_DEBT = 25_000_000;
export const LEASE_PAYMENT = 600_000;
const LEASE_PERIOD = 30 * SECONDS_PER_DAY;
/** A missed payment adds this share of it to the debt and costs points. */
const LATE_FEE = 0.05;
const LATE_POINTS = 20;
/** Undocking leaves the ship this far from the hub, m. */
const UNDOCK_DISTANCE = 300;

/**
 * A new career, or an exploration: base is the station ships are delivered to.
 * @param {Home} home
 * @param {number} time
 * @param {import('../types.js').GameMode} [mode]
 * @param {number} [base]
 * @returns {Career}
 */
export function createCareer(home, time, mode = 'career', base = homeStation(home)) {
    return {
        mode,
        base,
        visited: [],
        rivals: {next: time + SECONDS_PER_DAY},
        home,
        points: 0,
        shipsLost: 0,
        credits: START_CREDITS,
        debt: START_DEBT,
        nextPayment: time + LEASE_PERIOD,
        reputation: STATIONS.map(() => 0),
        contracts: [],
        offers: [],
        nextOffers: time,
        nextId: 1,
        market: createMarket(),
        mining: {surveyed: [], survey: null, sample: null, drilling: false},
        guide: {done: [], hidden: false},
        fleet: [],
        berthDue: time + SECONDS_PER_DAY,
    };
}

/**
 * The career's clockwork for a frame: markets, offers, deadlines, the lease, surveys and the drill.
 * Returns the waste heat of the mining rig, W.
 * @param {Game} game
 * @param {number} dt
 */
export function stepCareer(game, dt) {
    logVisits(game);
    if (game.career.mode === 'explore') {
        return 0;
    }
    stepRivals(game);
    stepGuide(game);
    stepMarkets(game);
    postOffers(game);
    expireContracts(game);
    payLease(game);
    stepFleet(game);
    stepSurvey(game, dt);
    return stepDrill(game, dt);
}

/**
 * Docks at the nearest station in reach and slow enough, or undocks. Returns a message.
 * @param {Game} game
 */
export function toggleDock(game) {
    const ship = game.ship;
    if (ship.docked !== null) {
        const p = [0, 0, 0];
        const v = [0, 0, 0];
        stationState(game.bodies, game.states, STATIONS[ship.docked], game.time, p, v);
        const host = game.states[game.bodies.findIndex((b) => b.name === STATIONS[ship.docked ?? 0].host)].position;
        const out = p.map((x, k) => x - host[k]);
        const l = Math.hypot(out[0], out[1], out[2]) || 1;
        ship.position = p.map((x, k) => x + (out[k] / l) * UNDOCK_DISTANCE);
        ship.velocity = v;
        ship.docked = null;
        game.overlay = null;
        return 'Undocked';
    }
    const boarded = boardWreck(game);
    if (boarded) {
        return boarded;
    }
    const near = nearestStation(game);
    if (near.distance > DOCK_RANGE) {
        return `No station in docking range: ${STATIONS[near.index].name} is ${(near.distance / 1000).toFixed(0)} km away`;
    }
    if (near.speed > DOCK_SPEED) {
        return `Too fast to dock: ${near.speed.toFixed(1)} m/s relative to ${STATIONS[near.index].name}`;
    }
    ship.docked = near.index;
    ship.throttle = 0;
    ship.omega.fill(0);
    game.autopilot.mode = 'off';
    game.career.mining.drilling = false;
    game.overlay = 'market';
    game.page = 'main';
    game.saveRequested = true;
    if (game.career.mode === 'explore') {
        refill(game);
        game.events.push('Refuelled and repaired');
    }
    for (const message of dockedAt(game, near.index)) {
        game.events.push(message);
    }
    return `Docked at ${STATIONS[near.index].name}`;
}

/**
 * Keeps a docked ship at its station's hub.
 * @param {Game} game
 */
export function rideStation(game) {
    const ship = game.ship;
    if (ship.docked === null) {
        return;
    }
    stationState(game.bodies, game.states, STATIONS[ship.docked], game.time, ship.position, ship.velocity);
    // Berthed at the end of the despun hub, nose out along the station's axis (its host's pole).
    const host = game.states[game.bodies.findIndex((b) => b.name === STATIONS[ship.docked ?? 0].host)];
    const axis = [host.axes[6], host.axes[7], host.axes[8]];
    const reach = RING_RADIUS[ship.docked] * 0.75 + ship.length / 2;
    for (let k = 0; k < 3; k++) {
        ship.position[k] += axis[k] * reach;
    }
    const q = between([0, 0, 1], axis);
    for (let k = 0; k < 4; k++) {
        ship.attitude[k] = q[k];
    }
}

/**
 * The nearest station, its distance and the relative speed.
 * @param {Game} game
 */
export function nearestStation(game) {
    const ship = game.ship;
    let best = {index: 0, distance: Infinity, speed: Infinity};
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    for (const [index, station] of STATIONS.entries()) {
        stationState(game.bodies, game.states, station, game.time, p, v);
        const distance = Math.hypot(...p.map((x, k) => x - ship.position[k]));
        if (distance < best.distance) {
            best = {index, distance, speed: Math.hypot(...v.map((x, k) => x - ship.velocity[k]))};
        }
    }
    return best;
}

/**
 * The mine key: take a core sample if this site has none, then start or stop the drill. Returns a message.
 * @param {Game} game
 */
export function mineAction(game) {
    const ship = game.ship;
    const mining = game.career.mining;
    if (!ship.landed) {
        return 'Mining needs the ship down on a small body';
    }
    if (!ship.anchored) {
        return 'Anchor first (U): the drill would push the ship off';
    }
    const body = game.bodies[ship.landed.body];
    if (!mining.sample || mining.sample.body !== body.name) {
        const state = game.states[ship.landed.body];
        const local = mulVecTransposed(
            [0, 0, 0],
            state.axes,
            feetPosition(ship).map((x, k) => x - state.position[k]),
        );
        mining.sample = {body: body.name, grade: siteGrade(body, local)};
        const contract = game.career.contracts.find((c) => c.kind === 'extract' && c.body === body.name);
        if (contract && game.career.mode === 'career' && claimJumped(body.name, contract.id)) {
            mining.sample.grade *= JUMPED_GRADE_SHARE;
            game.events.push('A rival rig got here first: the best ore is gone');
        }
        const c = compositionOf(body);
        const parts = [
            `Core sample from ${body.name}: grade ${mining.sample.grade.toFixed(2)}`,
            `water ${pct(c.water * mining.sample.grade)}, nickel-iron ${pct(c['nickel-iron'] * mining.sample.grade)}, PGM ${(c.pgm * mining.sample.grade * 1e6).toFixed(1)} ppm`,
        ];
        for (const message of sampledBody(game, body.name)) {
            parts.push(message);
        }
        // In the order they happened: the sample, then what it completes.
        for (const part of parts.slice(0, -1)) {
            game.events.push(part);
        }
        return /** @type {string} */ (parts.at(-1));
    }
    mining.drilling = !mining.drilling;
    return mining.drilling ? 'Drill running' : 'Drill stopped';
}

/**
 * A number key while a screen is open. Returns a message, or null if no screen takes it.
 * @param {Game} game
 * @param {number} digit 0 to 9
 */
export function screenChoice(game, digit) {
    if (game.career.mode === 'explore' && game.overlay === 'market') {
        return game.ship.docked !== null ? exploreChoice(game, digit) : null;
    }
    if (game.overlay === 'help') {
        if (digit !== 1) {
            return null;
        }
        game.career.guide.hidden = !game.career.guide.hidden;
        return game.career.guide.hidden ? 'Next-step hint hidden' : 'Next-step hint shown';
    }
    if (game.overlay === 'comms') {
        return digit >= 1 ? acceptOffer(game, digit - 1) : null;
    }
    if (game.overlay !== 'market' || game.ship.docked === null) {
        return null;
    }
    if (game.page === 'upgrades') {
        if (digit === 0) {
            game.page = 'main';
            return 'Back';
        }
        return buyUpgrade(game, digit - 1);
    }
    if (game.page === 'ships') {
        if (digit === 0) {
            game.page = 'main';
            return 'Back';
        }
        return buyShip(game, digit - 1);
    }
    if (game.page === 'fleet') {
        return fleetChoice(game, digit);
    }
    if (game.page === 'fleet-ship') {
        if (digit === 0) {
            game.page = 'fleet';
            return 'Fleet';
        }
        const message = digit === 1 ? takeOver(game, game.fleetPick) : sendOnJob(game, game.fleetPick, digit - 2);
        game.page = 'fleet';
        return message;
    }
    switch (digit) {
        case 1: {
            const earned = sellCargo(game);
            return earned > 0 ? `Sold cargo for ${earned.toLocaleString('en-US')} cr` : 'Nothing to sell';
        }
        case 2: {
            const share = refuel(game);
            if (share <= 0) {
                return 'Not enough credits to refuel';
            }
            const done =
                share < 1
                    ? `Partly refuelled and resupplied: ${Math.floor(share * 100)}%, all the credits cover`
                    : 'Refuelled and resupplied';
            return foulFuel(game) ?? done;
        }
        case 3:
            if (repairQuote(game) === 0) {
                return 'Nothing needs repair';
            }
            return repair(game) ? 'All systems repaired' : 'Not enough credits for repairs';
        case 4:
            game.page = 'upgrades';
            return 'Upgrades';
        case 5:
            if (!STATIONS[game.ship.docked].shipyard) {
                return 'Only Tsiolkovsky Yard sells ships';
            }
            game.page = 'ships';
            return 'Shipyard';
        case 6:
            return payDebt(game);
        case 7:
            game.page = 'fleet';
            return 'Fleet';
        default:
            return null;
    }
}

/**
 * Puts the company's ship for the pilot at the home station's hub.
 * @param {Game} game
 */
export function deliverAtHome(game) {
    const station = game.career.base;
    const host = game.bodies.findIndex((b) => b.name === STATIONS[station].host);
    game.ship = createShip(game.bodies, game.states, host, game.shipClass);
    game.ship.docked = station;
    rideStation(game);
}

/**
 * Pays as much of the lease debt as the credits allow.
 * @param {Game} game
 */
function payDebt(game) {
    const career = game.career;
    const amount = Math.min(career.debt, career.credits);
    if (amount <= 0) {
        return career.debt === 0 ? 'The ship is yours: no debt' : 'No credits to pay with';
    }
    career.debt -= amount;
    career.credits -= amount;
    return career.debt === 0 ? 'Debt paid off: the ship is yours' : `Paid ${amount.toLocaleString('en-US')} cr off the debt`;
}

/**
 * The fleet page: a number picks a ship berthed here, to fly or to send on a job. Returns a message.
 * @param {Game} game
 * @param {number} digit
 */
function fleetChoice(game, digit) {
    if (digit === 0) {
        game.page = 'main';
        return 'Back';
    }
    const entry = game.career.fleet[digit - 1];
    if (!entry) {
        return 'No such ship';
    }
    if (entry.job !== null) {
        return `Away on a job: ${describe(entry.job.contract)}`;
    }
    if (entry.berth !== game.ship.docked) {
        return `Berthed at ${STATIONS[entry.berth].name}: only a ship berthed here can be flown or sent`;
    }
    game.fleetPick = digit - 1;
    game.page = 'fleet-ship';
    return SHIP_CLASSES[entry.ship.classId].name;
}

/**
 * Buys a ship at the yard, once the lease is paid. The new ship is berthed there, full; the pilot keeps flying the
 * ship they have.
 * @param {Game} game
 * @param {number} index
 */
function buyShip(game, index) {
    const classId = CLASS_IDS[index];
    if (!classId) {
        return 'No such ship';
    }
    if (game.career.debt > 0) {
        return 'Pay off the lease first (6 on the main page)';
    }
    const price = SHIP_PRICES[classId];
    if (price > game.career.credits) {
        return `${SHIP_CLASSES[classId].name}: not enough credits`;
    }
    game.career.credits -= price;
    const station = /** @type {number} */ (game.ship.docked);
    const host = game.bodies.findIndex((b) => b.name === STATIONS[station].host);
    const ship = createShip(game.bodies, game.states, host, classId);
    ship.docked = station;
    game.career.fleet.push({ship, berth: station, job: null});
    return `${SHIP_CLASSES[classId].name} delivered and berthed here (7 on the main page: fleet)`;
}

/**
 * Takes lease payments as they fall due; a missed one adds a fee to the debt and costs points.
 * @param {Game} game
 */
function payLease(game) {
    const career = game.career;
    while (career.debt > 0 && game.time >= career.nextPayment) {
        const due = Math.min(LEASE_PAYMENT, career.debt);
        if (career.credits >= due) {
            career.credits -= due;
            career.debt -= due;
            game.events.push(`Lease payment: ${due.toLocaleString('en-US')} cr`);
        } else {
            career.debt += Math.round(due * LATE_FEE);
            career.points -= LATE_POINTS;
            game.events.push('Lease payment missed: a late fee is added to the debt');
        }
        career.nextPayment += LEASE_PERIOD;
    }
}

/**
 * A spectrometer pass: in range of the target small body, the survey builds up over an hour.
 * @param {Game} game
 * @param {number} dt
 */
function stepSurvey(game, dt) {
    const mining = game.career.mining;
    const target = game.target;
    if (target?.kind !== 'body') {
        return;
    }
    const body = game.bodies[target.index];
    if (!body.look.shape || mining.surveyed.includes(body.name)) {
        return;
    }
    const range = SURVEY_RANGE * game.ship.kit.sensor * body.radius;
    const distance = Math.hypot(...game.states[target.index].position.map((x, k) => x - game.ship.position[k]));
    if (distance > range) {
        return;
    }
    if (!mining.survey || mining.survey.body !== body.name) {
        mining.survey = {body: body.name, progress: 0};
    }
    mining.survey.progress += dt * game.ship.condition.sensors;
    if (mining.survey.progress >= SURVEY_TIME) {
        mining.surveyed.push(body.name);
        mining.survey = null;
        game.events.push(`Survey of ${body.name} complete`);
    }
}

/**
 * The drill, while running on an anchored ship: digs, fills the hold, and stops when full. Returns its heat, W.
 * @param {Game} game
 * @param {number} dt
 */
function stepDrill(game, dt) {
    const mining = game.career.mining;
    const ship = game.ship;
    if (!mining.drilling) {
        return 0;
    }
    if (!ship.landed || !ship.anchored || !mining.sample) {
        mining.drilling = false;
        return 0;
    }
    // While held extraction contracts still want ore, only that is kept: a water job on a stony rock otherwise filled
    // the hold with nickel-iron, which comes twenty times faster.
    const wanted = game.career.contracts
        .filter((c) => c.kind === 'extract' && c.ore && ship.cargo[c.ore] < c.mass)
        .map((c) => /** @type {import('../types.js').Ore} */ (c.ore));
    const keep = wanted.length > 0 ? BY_VALUE.filter((ore) => wanted.includes(ore)) : BY_VALUE;
    dig(ship, game.bodies[ship.landed.body], mining.sample.grade, dt, keep);
    const worn = ship.condition.rig < RIG_WORN;
    if (ship.cargoMass >= ship.kit.cargoCapacity - 1 || worn) {
        mining.drilling = false;
        game.events.push(worn ? 'Drill worn out: repair at a station' : 'Hold full: drill stopped');
    }
    return RIG_HEAT;
}

/** @param {number} x */
function pct(x) {
    return `${(x * 100).toFixed(1)}%`;
}

/** Coming within this many radii of a body logs it as visited. */
const VISIT_RADII = 10;

/**
 * Logs every body the ship has come close to or landed on, once each.
 * @param {Game} game
 */
function logVisits(game) {
    const ship = game.ship;
    if (ship.crashed) {
        return;
    }
    const visited = game.career.visited;
    for (const [i, body] of game.bodies.entries()) {
        if (i === 0 || visited.includes(body.name)) {
            continue;
        }
        const d = Math.hypot(...game.states[i].position.map((x, k) => x - ship.position[k]));
        if (d < VISIT_RADII * body.radius || ship.landed?.body === i) {
            visited.push(body.name);
            game.events.push(`Logbook: ${body.name} visited`);
        }
    }
}

/**
 * Exploration berth: free refuel and repairs, and any ship class. Returns a message, or null.
 * @param {Game} game
 * @param {number} digit
 */
export function exploreChoice(game, digit) {
    if (digit === 1) {
        refill(game);
        return 'Refuelled and repaired';
    }
    const classId = CLASS_IDS[digit - 2];
    if (!classId) {
        return null;
    }
    game.shipClass = classId;
    const station = game.ship.docked;
    deliverAtHome(game);
    game.ship.docked = station;
    rideStation(game);
    return `Now flying the ${SHIP_CLASSES[classId].name}`;
}

/**
 * Tops up every consumable and restores every system, at no cost.
 * @param {Game} game
 */
function refill(game) {
    const ship = game.ship;
    const fresh = createShip(game.bodies, game.states, 0, ship.classId);
    ship.reactionMass = ship.kit.reactionCapacity;
    ship.fusionFuel = fresh.fusionFuel;
    ship.rcsGas = fresh.rcsGas;
    ship.lifeSupport = fresh.lifeSupport;
    ship.weapons = fullLoad(ship);
    for (const key of /** @type {(keyof typeof ship.condition)[]} */ (Object.keys(ship.condition))) {
        ship.condition[key] = 1;
    }
}
