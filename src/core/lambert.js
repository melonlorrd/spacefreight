// Lambert's problem: the conic that joins two positions in a given time. Universal-variable formulation (Curtis,
// "Orbital Mechanics for Engineering Students", algorithm 5.2), solved with a bracketed Newton iteration on z so it
// cannot wander off. Single revolution, short or long way by the sense of motion.

import {stumpffC, stumpffS} from './kepler.js';

/**
 * @typedef {import('../types.js').Vec3} Vec3
 */

const MAX_ITERATIONS = 200;

/**
 * Velocities at r1 and r2 on the transfer that takes tof seconds, or null if there is none.
 * @param {Vec3} r1
 * @param {Vec3} r2
 * @param {number} tof
 * @param {number} mu
 * @param {boolean} [prograde] move counter-clockwise seen from +z, as the planets do
 * @returns {{v1: Vec3, v2: Vec3} | null}
 */
export function lambert(r1, r2, tof, mu, prograde = true) {
    if (!(tof > 0)) {
        throw new Error(`Lambert needs a positive time of flight, got ${tof}`);
    }
    const n1 = Math.hypot(r1[0], r1[1], r1[2]);
    const n2 = Math.hypot(r2[0], r2[1], r2[2]);
    const crossZ = r1[0] * r2[1] - r1[1] * r2[0];
    let dTheta = Math.acos(Math.max(-1, Math.min(1, (r1[0] * r2[0] + r1[1] * r2[1] + r1[2] * r2[2]) / (n1 * n2))));
    if ((prograde && crossZ < 0) || (!prograde && crossZ >= 0)) {
        dTheta = 2 * Math.PI - dTheta;
    }
    const A = Math.sin(dTheta) * Math.sqrt((n1 * n2) / (1 - Math.cos(dTheta)));
    if (!Number.isFinite(A) || Math.abs(A) < 1e-12) {
        return null;
    }
    const y = (/** @type {number} */ z) => n1 + n2 + (A * (z * stumpffS(z) - 1)) / Math.sqrt(stumpffC(z));
    const time = (/** @type {number} */ z) => {
        const yz = y(z);
        if (yz < 0) {
            return Number.NaN;
        }
        return ((yz / stumpffC(z)) ** 1.5 * stumpffS(z) + A * Math.sqrt(yz)) / Math.sqrt(mu);
    };
    // Flight time rises with z up to the single-revolution limit z = (2π)^2. Where y(z) < 0 there is no orbit; the
    // time tends to zero at that boundary, so it counts as too short and plain bisection stays safe.
    const tooShort = (/** @type {number} */ z) => {
        const t = time(z);
        return Number.isNaN(t) || t < tof;
    };
    // Just below the limit: closer, C(z) rounds to zero and the time becomes NaN.
    let high = 4 * Math.PI * Math.PI * (1 - 1e-6);
    if (tooShort(high)) {
        return null;
    }
    let low = 0;
    while (!tooShort(low)) {
        low = 2 * low - 1;
        if (low < -1e7) {
            return null;
        }
    }
    let z = low;
    for (let k = 0; k < MAX_ITERATIONS && high - low > 1e-13 * Math.max(1, Math.abs(low)); k++) {
        z = (low + high) / 2;
        if (tooShort(z)) {
            low = z;
        } else {
            high = z;
        }
    }
    z = high;
    const yz = y(z);
    const f = 1 - yz / n1;
    const g = A * Math.sqrt(yz / mu);
    const gDot = 1 - yz / n2;
    return {
        v1: [0, 1, 2].map((k) => (r2[k] - f * r1[k]) / g),
        v2: [0, 1, 2].map((k) => (gDot * r2[k] - r1[k]) / g),
    };
}
