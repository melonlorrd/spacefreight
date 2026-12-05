// Orbit paths for the nav map: osculating conics sampled into heliocentric points.

import {elementsFromState, stateFromElements} from './kepler.js';

/**
 * @typedef {import('../types.js').Vec3} Vec3
 */

const SAMPLES = 128;

/**
 * Points along the conic through a relative state about a centre, as heliocentric positions. Ellipses close; a
 * hyperbola is drawn out to where it reaches reach.
 * @param {Vec3} centre heliocentric position of the attracting body
 * @param {Vec3} r position relative to it
 * @param {Vec3} v velocity relative to it
 * @param {number} mu
 * @param {number} reach how far out to draw an open orbit, m
 * @returns {Vec3[]}
 */
export function orbitPath(centre, r, v, mu, reach) {
    const el = elementsFromState(r, v, mu);
    if (!Number.isFinite(el.a) || el.e >= 1) {
        return hyperbolaPath(centre, el, reach);
    }
    const points = [];
    const p = [0, 0, 0];
    const q = [0, 0, 0];
    for (let k = 0; k <= SAMPLES; k++) {
        // Even steps in eccentric anomaly give even spacing along the ellipse; convert to mean anomaly.
        const E = (k / SAMPLES) * 2 * Math.PI;
        stateFromElements({...el, meanAnomaly: E - el.e * Math.sin(E)}, mu, p, q);
        points.push([centre[0] + p[0], centre[1] + p[1], centre[2] + p[2]]);
    }
    return points;
}

/**
 * @param {Vec3} centre
 * @param {ReturnType<typeof elementsFromState>} el
 * @param {number} reach
 * @returns {Vec3[]}
 */
function hyperbolaPath(centre, el, reach) {
    const e = Math.max(el.e, 1 + 1e-9);
    const semiLatus = el.periapsis * (1 + e);
    const limit = Math.acos(-1 / e) * 0.999;
    // Where the conic reaches the drawing radius: semiLatus / (1 + e cos ν) = reach.
    const outward = Math.min(limit, Math.acos(Math.max(-1, Math.min(1, (semiLatus / reach - 1) / e))));
    const points = [];
    for (let k = 0; k <= SAMPLES; k++) {
        const nu = -outward + (2 * outward * k) / SAMPLES;
        const radius = semiLatus / (1 + e * Math.cos(nu));
        const u = el.peri + nu;
        const cO = Math.cos(el.node);
        const sO = Math.sin(el.node);
        const ci = Math.cos(el.i);
        const x = radius * (cO * Math.cos(u) - sO * Math.sin(u) * ci);
        const y = radius * (sO * Math.cos(u) + cO * Math.sin(u) * ci);
        const z = radius * Math.sin(u) * Math.sin(el.i);
        points.push([centre[0] + x, centre[1] + y, centre[2] + z]);
    }
    return points;
}
