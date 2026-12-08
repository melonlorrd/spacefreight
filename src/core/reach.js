// What a ship can reach: the planner's estimate of a job's legs for a ship class (docs/career.md, Contracts), used to
// draw and time offers that fit the ship, and to schedule fleet ships' voyages.

import {chartedBody} from './asteroids.js';
import {lethalExhaust, SHIP_CLASSES} from './drives.js';
import {lambert} from './lambert.js';
import {cannotLand} from './landing.js';
import {compositionOf, DIG_RATE, RIG_LIFE} from './mining.js';
import {allCharted} from './populations.js';
import {WEAK_PULL} from './spiral.js';
import {STATIONS, stationState, stationTrack} from './stations.js';
import {chartedIndex, targetTrack} from './targets.js';
import {G0, SECONDS_PER_DAY} from './units.js';
import {wreckTrack} from './wrecks.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').Ship} Ship
 * @typedef {import('../types.js').Contract} Contract
 * @typedef {import('../types.js').Vec3} Vec3
 * @typedef {import('../types.js').Stop} Stop
 */

/** The torch flies its fastest plan at this acceleration. */
const TORCH_ACCEL = 0.3 * G0;
/** Impulsive transfers miss plane changes and phasing: this margin on their Δv. */
const IMPULSIVE_MARGIN = 1.2;
/** A weak continuous drive is estimated on the plan three times the fastest trip, its cheapest timed plan, with this
 * margin for the corrections the guidance flies against the Sun's changing pull. */
const WEAK_STRETCH = 3;
const TIMED_MARGIN = 1.2;
/** A job fits when it uses at most this share of the reaction mass and of the life support. */
const PROPELLANT_SHARE = 0.8;
const LIFE_SHARE = 0.9;
/** A survey's sample and a rescue's or tow's work at the site, s. */
const SITE_WORK = SECONDS_PER_DAY / 4;
/** An extraction may need at most this share of the rig's life in regolith. */
const RIG_SHARE = 0.75;
const MU_SUN = 1.32712440041e20;
/** A weak drive holds this many Hill radii along a small moon's orbit (as core/arrival.js). */
const ALONG_HILLS = 3;
/** Times of flight tried for a chemical Lambert arc, log-spaced from the shortest, s, to the leg's share of the life
 * support; the quickest within this factor of the cheapest is flown. */
const ARC_TIMES = 16;
const SHORTEST_ARC = 2 * SECONDS_PER_DAY;
const ARC_SLACK = 1.05;
/** The torch clears a no-burn zone on RCS at the start of each leg and closes on its goal on RCS at the end: measured
 * at 10 to 23 hours each (docs/physics.md, The torch's no-burn zone), so a day and a half covers the slowest pair. */
const RCS_LEGS = 1.5 * SECONDS_PER_DAY;
/** A point within this many radii of a planet counts as in its well (the Moon's distance is 60 Earth radii). */
const WELL_RADII = 300;

/**
 * The estimated voyage for a ship to do a contract from where it is now: its legs' time and propellant, whether it
 * fits (propellant and life support to spare), and how long a deadline it needs.
 * @param {Game} game
 * @param {Ship} ship
 * @param {Pick<Contract, 'kind' | 'client' | 'body' | 'destination' | 'mass' | 'ore' | 'wreck'>} job
 */
export function voyage(game, ship, job) {
    const stops = jobStops(job);
    const places = [placeOfShip(game, ship), ...stops.map((stop) => placeOfStop(game, stop))];
    const cargo = job.kind === 'haul' || job.kind === 'extract' || job.kind === 'tow' ? job.mass : 0;
    const cls = SHIP_CLASSES[ship.classId];
    let reaction = ship.kit.reactionCapacity;
    let time = 0;
    /** @type {number[]} */
    const legs = [];
    for (let i = 1; i < places.length; i++) {
        // The last leg carries the job's mass: freight to its destination, ore or a hulk to the client.
        const mass = ship.dryMass + reaction + cls.fusionFuel + cls.rcsGas + (i === places.length - 1 && i > 1 ? cargo : 0);
        const longest = (LIFE_SHARE * cls.lifeSupportDays * SECONDS_PER_DAY) / (places.length - 1);
        const leg = legOf(game, cls.drive, places[i - 1], places[i], ship.thrust / mass, longest, game.time + time);
        reaction -= mass * (1 - Math.exp(-leg.deltaV / ship.exhaustVelocity));
        const seconds = leg.seconds + (lethalExhaust(ship.classId) ? RCS_LEGS : 0);
        time += seconds;
        legs.push(seconds);
    }
    const dig = job.kind === 'extract' ? extraction(game, ship, job) : null;
    const work = dig ? dig.seconds : SITE_WORK;
    time += work;
    const propellant = ship.kit.reactionCapacity - reaction;
    const fits =
        propellant <= PROPELLANT_SHARE * ship.kit.reactionCapacity &&
        time <= LIFE_SHARE * cls.lifeSupportDays * SECONDS_PER_DAY &&
        !tooFastMoon(game, ship, job.body) &&
        !tooStrongToLand(game, ship, job) &&
        (!dig || dig.regolith <= RIG_SHARE * RIG_LIFE) &&
        (job.kind === 'tow' || job.ore === 'pgm' || cargo <= ship.kit.cargoCapacity);
    return {time, propellant, fits, legs, work};
}

/**
 * The places a job takes a ship to, in order: the client and the destination for a haul, the hulk and the client for
 * a rescue or tow, the body for a survey, and the body and the client for an extraction.
 * @param {Pick<Contract, 'kind' | 'client' | 'body' | 'destination' | 'wreck'>} job
 * @returns {Stop[]}
 */
export function jobStops(job) {
    const client = {kind: /** @type {const} */ ('station'), index: job.client};
    if (job.kind === 'haul') {
        return [client, {kind: 'station', index: job.destination ?? 0}];
    }
    if (job.kind === 'rescue' || job.kind === 'tow') {
        return [job.wreck ? {kind: 'wreck', wreck: job.wreck} : client, client];
    }
    const site = {kind: /** @type {const} */ ('body'), name: job.body ?? ''};
    return job.kind === 'extract' ? [site, client] : [site];
}

/**
 * How a stop moves: a station, a body (charted or not) or a hulk.
 * @param {Game} game
 * @param {Stop} stop
 * @returns {Track}
 */
export function stopTrack(game, stop) {
    return placeOfStop(game, stop).track;
}

/**
 * The time a ship takes from a stop back to a station, s: the leg home after a fleet job.
 * @param {Game} game
 * @param {Ship} ship
 * @param {Stop} from
 * @param {number} station
 * @param {number} start when the leg starts, s since J2000
 */
export function legHome(game, ship, from, station, start) {
    const cls = SHIP_CLASSES[ship.classId];
    const mass = ship.dryMass + ship.kit.reactionCapacity / 2 + cls.fusionFuel + cls.rcsGas;
    const longest = LIFE_SHARE * cls.lifeSupportDays * SECONDS_PER_DAY;
    const leg = legOf(game, cls.drive, placeOfStop(game, from), placeOfStation(game, station), ship.thrust / mass, longest, start);
    return leg.seconds + (lethalExhaust(ship.classId) ? RCS_LEGS : 0);
}

/**
 * @param {Game} game
 * @param {Stop} stop
 * @returns {Place}
 */
function placeOfStop(game, stop) {
    if (stop.kind === 'station') {
        return placeOfStation(game, stop.index);
    }
    return stop.kind === 'wreck' ? placeOfWreck(game, stop.wreck) : placeOfBody(game, stop.name);
}

/**
 * @typedef {{position: Vec3, velocity: Vec3, host: number, hostRadius: number, track: Track}} Place where something is
 *   and how it moves now and later, and the planet it circles (host, or -1 for the Sun) at what radius
 * @typedef {(t: number, outPosition: Vec3, outVelocity: Vec3) => void} Track
 */

/**
 * Whether a site is a small moon that orbits too fast for this ship's drive to manoeuvre by (docs/physics.md,
 * Low-thrust spirals): near it, what moves a ship relative to it is about n²·L at the hold distance of three Hill
 * radii, and a weak drive must push harder than that.
 * @param {Game} game
 * @param {Ship} ship
 * @param {string | null} name
 */
function tooFastMoon(game, ship, name) {
    const index = name ? game.bodies.findIndex((b) => b.name === name) : -1;
    const body = game.bodies[index];
    if (body?.kind !== 'moon' || !body.look.shape) {
        return false;
    }
    const parent = game.bodies.findIndex((b) => b.name === body.parent);
    const a = Math.hypot(...game.states[index].position.map((x, k) => x - game.states[parent].position[k]));
    const rate = Math.sqrt(game.bodies[parent].mu / a ** 3);
    const hold = ALONG_HILLS * a * Math.cbrt(body.mu / (3 * game.bodies[parent].mu));
    const cls = SHIP_CLASSES[ship.classId];
    const accel = ship.thrust / (ship.dryMass + ship.kit.reactionCapacity + cls.fusionFuel + cls.rcsGas);
    // Only a drive too weak for the planet's well holds along the orbit; others hold at an L-point.
    const weak = accel < (WEAK_PULL * game.bodies[parent].mu) / (a * a);
    return weak && accel < rate * rate * hold;
}

/**
 * Whether a survey or extraction site is one the ship cannot land on: it pulls too hard for the drive, loaded, or for
 * a torch's RCS (docs/physics.md, Autoland).
 * @param {Game} game
 * @param {Ship} ship
 * @param {Pick<Contract, 'kind' | 'body'>} job
 */
function tooStrongToLand(game, ship, job) {
    if ((job.kind !== 'survey' && job.kind !== 'extract') || !job.body) {
        return false;
    }
    const body = jobBody(game, job.body);
    const cls = SHIP_CLASSES[ship.classId];
    const mass = ship.dryMass + ship.kit.reactionCapacity + cls.fusionFuel + cls.rcsGas;
    // Judged full: tanks topped up for the RCS, a full hold for the lift-off after mining.
    return cannotLand(body, ship.classId, ship.thrust / (mass + ship.kit.cargoCapacity), (2 * cls.rcsForce) / mass) !== null;
}

/**
 * One leg's Δv and time for a kind of drive.
 * @param {Game} game
 * @param {import('../types.js').DriveKind} drive
 * @param {Place} from
 * @param {Place} to
 * @param {number} accel the drive's acceleration at full throttle, m/s²
 * @param {number} longest the longest the leg may take, s
 * @param {number} start when the leg begins
 */
function legOf(game, drive, from, to, accel, longest, start) {
    if (drive === 'fusion') {
        const a = Math.min(TORCH_ACCEL, accel);
        const d = Math.hypot(...to.position.map((x, k) => x - from.position[k]));
        return {deltaV: 2 * Math.sqrt(a * d), seconds: 2 * Math.sqrt(d / a)};
    }
    const local = from.host >= 0 && from.host === to.host;
    const mu = local ? game.bodies[from.host].mu : MU_SUN;
    const r1 = local ? from.hostRadius : Math.hypot(...from.position);
    const r2 = local ? to.hostRadius : Math.hypot(...to.position);
    if (drive === 'deuterium' && local) {
        // Edelbaum's low-thrust spiral between circular orbits: |v₁ − v₂|.
        const deltaV = Math.abs(Math.sqrt(mu / r1) - Math.sqrt(mu / r2));
        return {deltaV, seconds: deltaV / accel};
    }
    if (drive === 'deuterium') {
        // The 3x timed plan, energy-optimal: the command falls linearly over the trip, so Δv = 3d / T with
        // T = 3 · 2√(d/a); plus spirals out of and into the wells at the ends.
        const d = Math.hypot(...to.position.map((x, k) => x - from.position[k]));
        const seconds = WEAK_STRETCH * 2 * Math.sqrt(d / accel);
        const wells = circular(game, from) + circular(game, to);
        return {deltaV: TIMED_MARGIN * ((3 * d) / seconds) + wells, seconds: seconds + wells / accel};
    }
    if (local) {
        // Hohmann about the planet both ends circle: falling in or climbing out, gravity does much of the work that
        // a straight-line estimate would charge for.
        const a = (r1 + r2) / 2;
        const depart = Math.abs(Math.sqrt(mu * (2 / r1 - 1 / a)) - Math.sqrt(mu / r1));
        const arrive = Math.abs(Math.sqrt(mu / r2) - Math.sqrt(mu * (2 / r2 - 1 / a)));
        return {deltaV: IMPULSIVE_MARGIN * (depart + arrive), seconds: Math.PI * Math.sqrt(a ** 3 / mu)};
    }
    // Lambert arcs about the Sun in a range of times of flight, from where the leg starts to where its end will be;
    // an end deep in a planet's well is its planet, and the burn there leaves or enters its parking orbit (Oberth).
    // The quickest arc nearly as cheap as the cheapest is flown.
    const fromTrack = from.host >= 0 ? planetTrack(game, from.host) : from.track;
    const toTrack = to.host >= 0 ? planetTrack(game, to.host) : to.track;
    const sun = game.states[0].position;
    const p1 = [0, 0, 0];
    const v1 = [0, 0, 0];
    const p2 = [0, 0, 0];
    const v2 = [0, 0, 0];
    fromTrack(start, p1, v1);
    const departure = p1.map((x, k) => x - sun[k]);
    const options = [];
    for (let i = 0; i < ARC_TIMES; i++) {
        const seconds = SHORTEST_ARC * (longest / SHORTEST_ARC) ** (i / (ARC_TIMES - 1));
        toTrack(start + seconds, p2, v2);
        const solution = lambert(
            departure,
            p2.map((x, k) => x - sun[k]),
            seconds,
            MU_SUN,
        );
        if (!solution) {
            continue;
        }
        const depart = Math.hypot(...solution.v1.map((x, k) => x - v1[k]));
        const arrive = Math.hypot(...solution.v2.map((x, k) => x - v2[k]));
        options.push({deltaV: IMPULSIVE_MARGIN * (oberth(game, from, depart) + oberth(game, to, arrive)), seconds});
    }
    if (options.length === 0) {
        return {deltaV: Infinity, seconds: longest};
    }
    const cheapest = Math.min(...options.map((o) => o.deltaV));
    return options.find((o) => o.deltaV <= ARC_SLACK * cheapest + 1) ?? options[options.length - 1];
}

/**
 * The burn from a planet's parking orbit that leaves it with a hyperbolic excess speed (or arrives with one):
 * √(v∞² + v_esc²) − v_circ; v∞ itself away from any planet.
 * @param {Game} game
 * @param {Place} place
 * @param {number} vInfinity
 */
function oberth(game, place, vInfinity) {
    if (place.host < 0) {
        return vInfinity;
    }
    const mu = game.bodies[place.host].mu;
    return Math.sqrt(vInfinity ** 2 + (2 * mu) / place.hostRadius) - Math.sqrt(mu / place.hostRadius);
}

/**
 * Circular speed at a place's planet, or 0 in free space: what a low-thrust spiral spends to leave or reach it.
 * @param {Game} game
 * @param {Place} place
 */
function circular(game, place) {
    return place.host < 0 ? 0 : Math.sqrt(game.bodies[place.host].mu / place.hostRadius);
}

/**
 * @param {Game} game
 * @param {Ship} ship
 * @returns {Place}
 */
function placeOfShip(game, ship) {
    if (ship.docked !== null) {
        return placeOfStation(game, ship.docked);
    }
    const p = [...ship.position];
    const v = [...ship.velocity];
    const now = game.time;
    /** @type {Track} */
    const drift = (t, outP, outV) => {
        for (let k = 0; k < 3; k++) {
            outP[k] = p[k] + v[k] * (t - now);
            outV[k] = v[k];
        }
    };
    return placeAt(game, p, v, drift);
}

/**
 * @param {Game} game
 * @param {number} index
 * @returns {Place}
 */
function placeOfStation(game, index) {
    const station = STATIONS[index];
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    stationState(game.bodies, game.states, station, game.time, p, v);
    const host = game.bodies.findIndex((b) => b.name === station.host);
    const hostRadius = Math.hypot(...p.map((x, k) => x - game.states[host].position[k]));
    return {position: p, velocity: v, host, hostRadius, track: stationTrack(game.bodies, station)};
}

/**
 * @param {Game} game
 * @param {string} name
 * @returns {Place}
 */
function placeOfBody(game, name) {
    const named = game.bodies.findIndex((b) => b.name === name);
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    const ref =
        named >= 0
            ? {kind: /** @type {const} */ ('body'), index: named}
            : {kind: /** @type {const} */ ('charted'), index: chartedIndex(name)};
    const track = targetTrack(game, ref);
    track(game.time, p, v);
    return placeAt(game, p, v, track);
}

/**
 * Where a disabled ship drifts.
 * @param {Game} game
 * @param {import('../types.js').Wreck} wreck
 * @returns {Place}
 */
function placeOfWreck(game, wreck) {
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    const track = wreckTrack(game.bodies, wreck);
    track(game.time, p, v);
    return placeAt(game, p, v, track);
}

/**
 * A point in space: heliocentric unless it sits deep in a planet's well (its parking orbits, its stations).
 * @param {Game} game
 * @param {Vec3} position
 * @param {Vec3} velocity
 * @param {Track} track
 * @returns {Place}
 */
function placeAt(game, position, velocity, track) {
    for (const [i, body] of game.bodies.entries()) {
        if (body.kind !== 'planet') {
            continue;
        }
        const r = Math.hypot(...position.map((x, k) => x - game.states[i].position[k]));
        if (r < WELL_RADII * body.radius) {
            return {position, velocity, host: i, hostRadius: r, track};
        }
    }
    return {position, velocity, host: -1, hostRadius: 0, track};
}

/**
 * @param {Game} game
 * @param {number} index
 * @returns {Track}
 */
function planetTrack(game, index) {
    return targetTrack(game, {kind: 'body', index});
}

/**
 * What an extraction takes, judged on the rock's own make-up (docs/career.md, Contracts): the regolith to dig for the
 * load at an average grade, kg, and the time to dig it, s. Infinite regolith where the rock holds none of the ore.
 * @param {Game} game
 * @param {Ship} ship
 * @param {Pick<Contract, 'body' | 'ore' | 'mass'>} job
 */
function extraction(game, ship, job) {
    const fractions = compositionOf(jobBody(game, /** @type {string} */ (job.body)));
    const share = fractions[/** @type {import('../types.js').Ore} */ (job.ore)];
    const regolith = share > 0 ? job.mass / share : Infinity;
    const rate = DIG_RATE * ship.kit.drill * (1 - 0.6 * fractions['nickel-iron']);
    return {regolith, seconds: regolith / rate};
}

/**
 * A job's body by name: one of the game's, or a charted one not yet loaded.
 * @param {Game} game
 * @param {string} name
 */
function jobBody(game, name) {
    return game.bodies.find((b) => b.name === name) ?? chartedBody(allCharted()[chartedIndex(name)]);
}
