// Traffic: the other ships working the same space. A few at every station (berthed, holding off, arriving) and a dozen
// flying the lanes between stations. Every position is worked out from the time alone, so nothing is integrated or
// saved; traffic is scenery that moves, and does not interact.

import {CLASS_IDS, lethalExhaust, NO_BURN_RANGE, SHIP_CLASSES} from './drives.js';
import {between} from './math/quat.js';
import {hash3} from './noise.js';
import {RING_RADIUS, STATIONS, stationState} from './stations.js';
import {AU, G0} from './units.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').Vec3} Vec3
 * @typedef {import('../types.js').ShipClassId} ShipClassId
 * @typedef {{id: number, classId: ShipClassId, company: number, position: Vec3, velocity: Vec3, attitude: number[],
 *   throttle: number}} TrafficShip
 */

/** The companies working the stations, with their livery colours (linear RGB): the player's first. */
export const COMPANIES = [
    {name: 'Kessler-Varga Extraction Combine', livery: [0.55, 0.16, 0.06]},
    {name: 'Tarrant Deepworks', livery: [0.08, 0.2, 0.5]},
    {name: 'Oyelaran Bulk Haulage', livery: [0.1, 0.38, 0.16]},
    {name: 'Morrow-Vance Ore', livery: [0.58, 0.46, 0.08]},
];

/** Approaching ships take this long to come in from APPROACH_START to the hub, s, then start again. */
const APPROACH_TIME = 2 * 3600;
const APPROACH_START = 40_000;
/** Lane ships fly at this acceleration and rest this long at each end, s. */
const LANE_ACCEL = 0.3 * G0;
const LANE_REST = 86_400;
const LANES = 12;
/** Mean distance of each station's host from the Sun, AU, in STATIONS order: for the lane schedules. */
const ORBIT_AU = [1, 1.524, 2.767, 2.362, 5.203, 9.537, 39.48];
/** Holding ships drift round the station at this rate, rad/s. */
const HOLD_RATE = 1e-4;
const CLASSES = CLASS_IDS;

/**
 * Every traffic ship at the game's time.
 * @param {Game} game
 * @returns {TrafficShip[]}
 */
export function trafficShips(game) {
    const ships = [];
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    for (const [s, station] of STATIONS.entries()) {
        stationState(game.bodies, game.states, station, game.time, p, v);
        const host = game.states[game.bodies.findIndex((b) => b.name === station.host)];
        const axis = [host.axes[6], host.axes[7], host.axes[8]];
        const across = unit(cross(Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], axis));
        const third = cross(axis, across);
        const pick = (/** @type {number} */ k) => ({
            classId: CLASSES[Math.floor(hash3(s, k, 1, 41) * CLASSES.length)],
            company: 1 + Math.floor(hash3(s, k, 2, 41) * (COMPANIES.length - 1)),
        });
        // Berthed at the hub's far end, nose out.
        const berth = pick(0);
        const reach = RING_RADIUS[s] * 0.75 + SHIP_CLASSES[berth.classId].length / 2;
        ships.push({
            id: s * 10,
            ...berth,
            position: add(p, axis, -reach),
            velocity: [...v],
            attitude: between([0, 0, 1], scale(axis, -1)),
            throttle: 0,
        });
        // Two holding off, drifting slowly round the station.
        for (let k = 1; k <= 2; k++) {
            const distance = 5_000 + hash3(s, k, 3, 41) * 15_000;
            const angle = hash3(s, k, 4, 41) * Math.PI * 2 + HOLD_RATE * game.time;
            const offset = across.map((x, i) => (x * Math.cos(angle) + third[i] * Math.sin(angle)) * distance);
            const position = p.map((x, i) => x + offset[i] + axis[i] * (hash3(s, k, 5, 41) - 0.5) * 2000);
            ships.push({id: s * 10 + k, ...pick(k), position, velocity: [...v], attitude: between([0, 0, 1], across), throttle: 0});
        }
        // One arriving: braking in along a fixed line, drive toward the hub, then starting over. A torch comes in on RCS.
        const phase = (game.time / APPROACH_TIME + hash3(s, 3, 6, 41)) % 1;
        const line = unit(across.map((x, i) => x + third[i] * 0.4));
        const d = 2_000 + (APPROACH_START - 2_000) * (1 - phase) ** 2;
        const speed = (2 * (APPROACH_START - 2_000) * (1 - phase)) / APPROACH_TIME;
        const arriving = pick(3);
        ships.push({
            id: s * 10 + 3,
            ...arriving,
            position: add(p, line, d),
            velocity: v.map((x, i) => x - line[i] * speed),
            attitude: between([0, 0, 1], line),
            throttle: phase < 0.9 && !lethalExhaust(arriving.classId) ? 0.25 : 0,
        });
    }
    for (let k = 0; k < LANES; k++) {
        ships.push(laneShip(game, k));
    }
    return ships;
}

/**
 * A lane ship between two stations: a straight brachistochrone (burn, flip at the midpoint, brake), then a rest.
 * Bend: lanes are straight lines in the Sun's frame and ignore gravity; they are scenery, not flown.
 * @param {Game} game
 * @param {number} k
 * @returns {TrafficShip}
 */
function laneShip(game, k) {
    const from = Math.floor(hash3(k, 0, 7, 43) * STATIONS.length);
    const to = (from + 1 + Math.floor(hash3(k, 1, 7, 43) * (STATIONS.length - 1))) % STATIONS.length;
    const a = [0, 0, 0];
    const b = [0, 0, 0];
    const v = [0, 0, 0];
    stationState(game.bodies, game.states, STATIONS[from], game.time, a, v);
    stationState(game.bodies, game.states, STATIONS[to], game.time, b, v);
    const span = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    // The schedule is fixed per lane, from the stations' mean distances from the Sun; the ship then covers whatever
    // the span is now. A schedule from the changing span would jump, as t mod (a drifting cycle) does.
    const planned = Math.max(0.5, Math.abs(ORBIT_AU[from] - ORBIT_AU[to])) * AU;
    const flight = 2 * Math.sqrt(planned / LANE_ACCEL);
    const cycle = flight + LANE_REST;
    const t = (game.time + hash3(k, 2, 7, 43) * cycle) % cycle;
    const dir = unit(b.map((x, i) => x - a[i]));
    const half = flight / 2;
    const into = Math.min(t, flight);
    // Share of the way along, and speed: accelerate to the midpoint, then brake.
    const u = into < half ? (2 * into * into) / (flight * flight) : 1 - (2 * (flight - into) ** 2) / (flight * flight);
    const speed = t < flight ? (4 * span * (into < half ? into : flight - into)) / (flight * flight) : 0;
    const s = span * u;
    const braking = into >= half;
    const classId = CLASSES[Math.floor(hash3(k, 3, 7, 43) * CLASSES.length)];
    // A torch keeps its drive dark near either station.
    const dark = lethalExhaust(classId) && (s < NO_BURN_RANGE || span - s < NO_BURN_RANGE);
    return {
        id: 1000 + k,
        classId,
        company: 1 + Math.floor(hash3(k, 4, 7, 43) * (COMPANIES.length - 1)),
        position: add(a, dir, s),
        velocity: dir.map((x) => x * speed),
        attitude: between([0, 0, 1], braking ? scale(dir, -1) : dir),
        throttle: t < flight && !dark ? 1 : 0,
    };
}

/**
 * @param {Vec3} p
 * @param {number[]} d
 * @param {number} s
 * @returns {Vec3}
 */
function add(p, d, s) {
    return [p[0] + d[0] * s, p[1] + d[1] * s, p[2] + d[2] * s];
}

/**
 * @param {number[]} v
 * @param {number} s
 */
function scale(v, s) {
    return v.map((x) => x * s);
}

/**
 * @param {number[]} a
 * @param {number[]} b
 */
function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** @param {number[]} v */
function unit(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return v.map((x) => x / l);
}
