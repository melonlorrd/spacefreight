// Transfer guidance: generalised zero-effort-miss / zero-effort-velocity feedback (Guo, Hawkins and Wie, "Optimal
// feedback guidance algorithms for planetary landing and asteroid intercept", 2011; Hawkins et al. 2012).
//
// Each update coasts the ship (no thrust) and the target to the arrival time on their natural paths:
//   ZEM = r_target(t_f) − r_coast(t_f),   ZEV = v_target(t_f) − v_coast(t_f)
//   a = 6 ZEM / t_go² − 2 ZEV / t_go
// which is the energy-optimal command to arrive at the target with its velocity. Gravity enters through the coasting
// paths, so the Sun's pull and the target's motion are handled. Re-solving each update closes the loop on errors.
// The command varies linearly along the optimal path, ending at a_f = −6 ZEM / t_go² + 4 ZEV / t_go. Flying fastest,
// t_go is the shortest for which both ends fit the drive, so the plan always leaves room to brake: the command
// reverses partway, which is the flip-and-burn. Bend: this energy-optimal profile ramps thrust rather than holding it
// full, so it takes about a fifth longer than a strict bang-bang brachistochrone and spends less Δv doing it.

import {dominantBody, effectiveMu} from './gravity.js';
import {propagate} from './kepler.js';
import {lambert} from './lambert.js';

/**
 * @typedef {import('../types.js').Vec3} Vec3
 * @typedef {import('../types.js').BodyDef} BodyDef
 * @typedef {import('../types.js').BodyState} BodyState
 * @typedef {(t: number, outPosition: Vec3, outVelocity: Vec3) => void} Track
 */

/** Shortest and longest time to go the search considers, s. */
const MIN_TGO = 1;
const MAX_TGO = 20 * 365.25 * 86_400;
const SEARCH_STEPS = 60;

/**
 * Coasting propagation: two-body motion about the ship's dominant body, which itself moves on its ephemeris.
 * @param {BodyDef[]} bodies
 * @param {(t: number) => BodyState[]} statesAt
 * @returns {(r: Vec3, v: Vec3, t: number, dt: number, outR: Vec3, outV: Vec3) => void}
 */
export function coaster(bodies, statesAt) {
    return (r, v, t, dt, outR, outV) => {
        const now = statesAt(t);
        let c = dominantBody(bodies, now, r);
        let mu = effectiveMu(bodies, now, c, r);
        let centre = now[c];
        const rel = [r[0] - centre.position[0], r[1] - centre.position[1], r[2] - centre.position[2]];
        const relV = [v[0] - centre.velocity[0], v[1] - centre.velocity[1], v[2] - centre.velocity[2]];
        const energy = (relV[0] ** 2 + relV[1] ** 2 + relV[2] ** 2) / 2 - mu / Math.hypot(rel[0], rel[1], rel[2]);
        if (c !== 0 && energy >= 0) {
            // An unbound ship soon leaves its planet's sphere of influence: from there on the Sun shapes its path.
            c = 0;
            mu = bodies[0].mu;
            centre = now[0];
            for (let k = 0; k < 3; k++) {
                rel[k] = r[k] - centre.position[k];
                relV[k] = v[k] - centre.velocity[k];
            }
        }
        propagate(rel, relV, dt, mu, rel, relV);
        const later = statesAt(t + dt)[c];
        for (let k = 0; k < 3; k++) {
            outR[k] = later.position[k] + rel[k];
            outV[k] = later.velocity[k] + relV[k];
        }
    };
}

/**
 * The ZEM/ZEV acceleration command for arrival after tgo, written to out.
 * @param {ReturnType<typeof coaster>} coast
 * @param {Track} arrival where the ship must be, and how fast, at each time
 * @param {Vec3} r
 * @param {Vec3} v
 * @param {number} t
 * @param {number} tgo
 * @param {Vec3} out
 */
export function command(coast, arrival, r, v, t, tgo, out) {
    return commands(coast, arrival, r, v, t, tgo, out, [0, 0, 0]);
}

/**
 * The command now (written to start) and at arrival (written to end).
 * @param {ReturnType<typeof coaster>} coast
 * @param {Track} arrival
 * @param {Vec3} r
 * @param {Vec3} v
 * @param {number} t
 * @param {number} tgo
 * @param {Vec3} start
 * @param {Vec3} end
 */
function commands(coast, arrival, r, v, t, tgo, start, end) {
    const rf = [0, 0, 0];
    const vf = [0, 0, 0];
    const rt = [0, 0, 0];
    const vt = [0, 0, 0];
    coast(r, v, t, tgo, rf, vf);
    arrival(t + tgo, rt, vt);
    for (let k = 0; k < 3; k++) {
        const zem = rt[k] - rf[k];
        const zev = vt[k] - vf[k];
        start[k] = (6 * zem) / (tgo * tgo) - (2 * zev) / tgo;
        end[k] = (-6 * zem) / (tgo * tgo) + (4 * zev) / tgo;
    }
    return start;
}

/**
 * The shortest time to go for which the command stays within the drive's acceleration now and at arrival, found
 * by bisection in log time. Returns MAX_TGO if even that is too demanding.
 * @param {ReturnType<typeof coaster>} coast
 * @param {Track} arrival
 * @param {Vec3} r
 * @param {Vec3} v
 * @param {number} t
 * @param {number} accel
 */
export function fastestTgo(coast, arrival, r, v, t, accel) {
    const a = [0, 0, 0];
    const b = [0, 0, 0];
    const fits = (/** @type {number} */ tgo) => {
        commands(coast, arrival, r, v, t, tgo, a, b);
        return Math.hypot(a[0], a[1], a[2]) <= accel && Math.hypot(b[0], b[1], b[2]) <= accel;
    };
    let low = Math.log(MIN_TGO);
    let high = Math.log(MAX_TGO);
    if (!fits(MAX_TGO)) {
        return MAX_TGO;
    }
    for (let i = 0; i < SEARCH_STEPS; i++) {
        const mid = (low + high) / 2;
        if (fits(Math.exp(mid))) {
            high = mid;
        } else {
            low = mid;
        }
    }
    return Math.exp(high);
}

/**
 * The arrival time that needs the least impulsive Δv, scanning Lambert transfers from the ship's current state
 * about a central body (the Sun, or a planet for a trip inside its system). Used to plan economical trips; returns
 * the time of flight in seconds and that Δv. Arcs that dip below floor (the planet's surface) are skipped.
 * @param {Vec3} r position relative to the central body
 * @param {Vec3} v velocity relative to it
 * @param {number} t
 * @param {Track} arrival
 * @param {number} mu
 * @param {number} longest longest time of flight to consider, s
 * @param {number} [floor] least periapsis an arc may have, m
 */
export function economyTof(r, v, t, arrival, mu, longest, floor = 0) {
    let best = {tof: longest, deltaV: Infinity};
    const rt = [0, 0, 0];
    const vt = [0, 0, 0];
    for (let k = 1; k <= 80; k++) {
        const tof = (longest * k) / 80;
        arrival(t + tof, rt, vt);
        const solution = lambert(r, rt, tof, mu);
        if (!solution || (floor > 0 && dipsBelow(r, solution.v1, rt, solution.v2, mu, floor))) {
            continue;
        }
        const deltaV = Math.hypot(...solution.v1.map((x, i) => x - v[i])) + Math.hypot(...solution.v2.map((x, i) => x - vt[i]));
        if (deltaV < best.deltaV) {
            best = {tof, deltaV};
        }
    }
    return best;
}

/**
 * Whether a transfer arc passes below floor between its ends: its periapsis is under floor and lies between them
 * (the ship falls from the start and rises at the end, or it passes periapsis on the way).
 * @param {Vec3} r1
 * @param {Vec3} v1
 * @param {Vec3} r2
 * @param {Vec3} v2
 * @param {number} mu
 * @param {number} floor
 */
export function dipsBelow(r1, v1, r2, v2, mu, floor) {
    const h = [r1[1] * v1[2] - r1[2] * v1[1], r1[2] * v1[0] - r1[0] * v1[2], r1[0] * v1[1] - r1[1] * v1[0]];
    const h2 = h[0] ** 2 + h[1] ** 2 + h[2] ** 2;
    const energy = (v1[0] ** 2 + v1[1] ** 2 + v1[2] ** 2) / 2 - mu / Math.hypot(r1[0], r1[1], r1[2]);
    const e = Math.sqrt(Math.max(0, 1 + (2 * energy * h2) / (mu * mu)));
    const periapsis = h2 / (mu * (1 + e));
    if (periapsis >= floor) {
        return false;
    }
    const falling = r1[0] * v1[0] + r1[1] * v1[1] + r1[2] * v1[2] < 0;
    const rising = r2[0] * v2[0] + r2[1] * v2[1] + r2[2] * v2[2] > 0;
    return falling || rising;
}
