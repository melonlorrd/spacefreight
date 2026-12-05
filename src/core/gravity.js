// Gravity on a test particle: point masses for every body plus J2 near the oblate planets, and spheres of influence.

/**
 * @typedef {import('../types.js').BodyDef} BodyDef
 * @typedef {import('../types.js').BodyState} BodyState
 * @typedef {import('../types.js').Vec3} Vec3
 */

import {treeOf} from './ephemeris.js';

/**
 * A planet's moons pull one by one within this many times the widest moon orbit; further out the planet pulls with
 * the mass of its whole system and the moons are skipped.
 */
const MOON_REACH = 20;
/** J2 is applied within this many equatorial radii. */
const J2_REACH = 20;

/**
 * Gravitational acceleration at position r, written to out. Each body's J2 uses the pole from poles[i] (its body z
 * axis), which barely moves within a frame.
 * @param {BodyDef[]} bodies
 * @param {BodyState[]} states positions at the evaluation time
 * @param {Vec3[]} poles body pole unit vectors
 * @param {Vec3} r
 * @param {Vec3} out
 */
export function accelerationAt(bodies, states, poles, r, out) {
    const tree = treeOf(bodies);
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    for (let i = 0; i < bodies.length; i++) {
        const parent = tree.parent[i];
        if (parent >= 0 && bodies[i].kind === 'moon' && !moonsCount(states, tree, parent, r)) {
            continue;
        }
        const body = bodies[i];
        const resolved = tree.moons[i].length > 0 && moonsCount(states, tree, i, r);
        const mu = resolved || tree.moons[i].length === 0 ? body.mu : body.muSystem;
        const p = states[i].position;
        const dx = r[0] - p[0];
        const dy = r[1] - p[1];
        const dz = r[2] - p[2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 === 0) {
            continue;
        }
        const d = Math.sqrt(d2);
        // Inside a body the pull of a uniform sphere falls linearly to zero, which keeps a crash finite.
        const k = d >= body.radius ? -mu / (d2 * d) : -mu / body.radius ** 3;
        out[0] += k * dx;
        out[1] += k * dy;
        out[2] += k * dz;
        if (body.j2 > 0 && d < J2_REACH * body.radius && d >= body.radius) {
            addJ2(body, poles[i], dx, dy, dz, d, out);
        }
    }
    return out;
}

/**
 * The body whose sphere of influence holds r, a·(m/M)^(2/5), going down from the Sun to planets and their moons.
 * @param {BodyDef[]} bodies
 * @param {BodyState[]} states
 * @param {Vec3} r
 */
export function dominantBody(bodies, states, r) {
    const tree = treeOf(bodies);
    let current = tree.parent.indexOf(-1);
    for (;;) {
        let next = -1;
        for (const child of childrenOf(tree, current)) {
            const reach = sphereOfInfluence(bodies, states, child, current);
            if (distance(states[child].position, r) < reach) {
                next = child;
                break;
            }
        }
        if (next < 0) {
            return current;
        }
        current = next;
    }
}

/**
 * Radius of a body's sphere of influence about its parent, using its current distance as a.
 * @param {BodyDef[]} bodies
 * @param {BodyState[]} states
 * @param {number} i
 * @param {number} parent
 */
export function sphereOfInfluence(bodies, states, i, parent) {
    const a = distance(states[i].position, states[parent].position);
    return a * (bodies[i].muSystem / bodies[parent].muSystem) ** 0.4;
}

/**
 * The gravitational parameter that best describes body i's pull at r: its whole system's when its moons are far.
 * @param {BodyDef[]} bodies
 * @param {BodyState[]} states
 * @param {number} i
 * @param {Vec3} r
 */
export function effectiveMu(bodies, states, i, r) {
    const tree = treeOf(bodies);
    if (tree.moons[i].length === 0) {
        return bodies[i].mu;
    }
    return moonsCount(states, tree, i, r) ? bodies[i].mu : bodies[i].muSystem;
}

/**
 * The index of the body whose surface r is inside, or -1. Bodies are oblate spheroids about their pole.
 * @param {BodyDef[]} bodies
 * @param {BodyState[]} states
 * @param {Vec3} r
 */
export function bodyContaining(bodies, states, r) {
    for (let i = 0; i < bodies.length; i++) {
        const p = states[i].position;
        const dx = r[0] - p[0];
        const dy = r[1] - p[1];
        const dz = r[2] - p[2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > bodies[i].radius ** 2) {
            continue;
        }
        const axes = states[i].axes;
        const z = dx * axes[6] + dy * axes[7] + dz * axes[8];
        const flat2 = d2 - z * z;
        if (flat2 / bodies[i].radius ** 2 + (z * z) / bodies[i].polarRadius ** 2 <= 1) {
            return i;
        }
    }
    return -1;
}

/**
 * Height of r above body i's spheroid surface, approximately: distance to the centre minus the local radius.
 * @param {BodyDef} body
 * @param {BodyState} state
 * @param {Vec3} r
 */
export function altitude(body, state, r) {
    const p = state.position;
    const dx = r[0] - p[0];
    const dy = r[1] - p[1];
    const dz = r[2] - p[2];
    const d = Math.hypot(dx, dy, dz);
    const axes = state.axes;
    const sinLat = (dx * axes[6] + dy * axes[7] + dz * axes[8]) / (d || 1);
    const cosLat2 = 1 - sinLat * sinLat;
    const a = body.radius;
    const b = body.polarRadius;
    const local = (a * b) / Math.sqrt(b * b * cosLat2 + a * a * sinLat * sinLat);
    return d - local;
}

/**
 * @param {ReturnType<typeof treeOf>} tree
 * @param {number} parent
 */
function childrenOf(tree, parent) {
    const out = [];
    for (let i = 0; i < tree.parent.length; i++) {
        if (tree.parent[i] === parent) {
            out.push(i);
        }
    }
    return out;
}

/**
 * Whether r is close enough to planet p for its moons to pull one by one.
 * @param {BodyState[]} states
 * @param {ReturnType<typeof treeOf>} tree
 * @param {number} p
 * @param {Vec3} r
 */
function moonsCount(states, tree, p, r) {
    let widest = 0;
    for (const m of tree.moons[p]) {
        widest = Math.max(widest, distance(states[m].position, states[p].position));
    }
    return distance(states[p].position, r) < MOON_REACH * widest;
}

/**
 * J2 acceleration: -(3/2) J2 mu R^2 / d^5 [(1 - 5 z^2/d^2) d_vec + 2 z pole], z along the pole (Vallado, eq. 8-29 in
 * vector form).
 * @param {BodyDef} body
 * @param {Vec3} pole
 * @param {number} dx
 * @param {number} dy
 * @param {number} dz
 * @param {number} d
 * @param {Vec3} out
 */
function addJ2(body, pole, dx, dy, dz, d, out) {
    const z = dx * pole[0] + dy * pole[1] + dz * pole[2];
    const k = (-1.5 * body.j2 * body.mu * body.radius ** 2) / d ** 5;
    const radial = 1 - (5 * z * z) / (d * d);
    out[0] += k * (radial * dx + 2 * z * pole[0]);
    out[1] += k * (radial * dy + 2 * z * pole[1]);
    out[2] += k * (radial * dz + 2 * z * pole[2]);
}

/**
 * @param {Vec3} a
 * @param {Vec3} b
 */
function distance(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}
