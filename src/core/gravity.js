// Gravity on a test particle: point masses for every body plus J2 near the oblate planets, and spheres of influence.

/**
 * @typedef {import('../types.js').BodyDef} BodyDef
 * @typedef {import('../types.js').BodyState} BodyState
 * @typedef {import('../types.js').Vec3} Vec3
 * @typedef {import('../types.js').Mat3} Mat3
 */

import {treeOf} from './ephemeris.js';
import {heightAbove, masconAcceleration} from './shapes.js';

/**
 * A planet's moons pull one by one within this many times the widest moon orbit; further out the planet pulls with
 * the mass of its whole system and the moons are skipped.
 */
const MOON_REACH = 20;
/** A shaped small body pulls through its mascons within this many bounding radii, as a point mass beyond. */
const MASCON_REACH = 4;
/** A ship within this many radii of a small body is beside it: landing and contact are judged against it. */
const SMALL_BODY_REACH = 5;
/** J2 is applied within this many equatorial radii. */
const J2_REACH = 20;

/**
 * Gravitational acceleration at position r, written to out. Each body's orientation (for J2 and for a small body's
 * lumpy field) comes from axes[i], taken at the start of the frame: it barely turns within one.
 * @param {BodyDef[]} bodies
 * @param {BodyState[]} states positions at the evaluation time
 * @param {Mat3[]} axes body-fixed axes of each body
 * @param {Vec3} r
 * @param {Vec3} out
 */
export function accelerationAt(bodies, states, axes, r, out) {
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
        const shape = body.look.shape;
        if (shape && d < MASCON_REACH * body.radius) {
            addMascons(shape, body.mu, axes[i], dx, dy, dz, out);
            continue;
        }
        // Inside a body the pull of a uniform sphere falls linearly to zero, which keeps a crash finite.
        const k = d >= body.radius ? -mu / (d2 * d) : -mu / body.radius ** 3;
        out[0] += k * dx;
        out[1] += k * dy;
        out[2] += k * dz;
        if (body.j2 > 0 && d < J2_REACH * body.radius && d >= body.radius) {
            addJ2(body, [axes[i][6], axes[i][7], axes[i][8]], dx, dy, dz, d, out);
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
 * The small body (one with a shape) the ship is beside, within a few of its radii, or -1: the one it lands on and
 * touches. Usually it is the dominant body too, but a moon whose sphere of influence lies inside it (Phobos) never is.
 * @param {BodyDef[]} bodies
 * @param {BodyState[]} states
 * @param {Vec3} r
 */
export function smallBodyNear(bodies, states, r) {
    let best = -1;
    let nearest = Infinity;
    for (const [i, body] of bodies.entries()) {
        if (!body.look.shape) {
            continue;
        }
        const d = distance(states[i].position, r);
        if (d < SMALL_BODY_REACH * body.radius && d < nearest) {
            best = i;
            nearest = d;
        }
    }
    return best;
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
        const shape = bodies[i].look.shape;
        if (shape) {
            const local = [
                dx * axes[0] + dy * axes[1] + dz * axes[2],
                dx * axes[3] + dy * axes[4] + dz * axes[5],
                dx * axes[6] + dy * axes[7] + dz * axes[8],
            ];
            if (heightAbove(shape, local) < 0) {
                return i;
            }
            continue;
        }
        const z = dx * axes[6] + dy * axes[7] + dz * axes[8];
        const flat2 = d2 - z * z;
        if (flat2 / bodies[i].radius ** 2 + (z * z) / bodies[i].polarRadius ** 2 <= 1) {
            return i;
        }
    }
    return -1;
}

/**
 * Height of r above a body's surface, approximately: distance to the centre minus the local radius of its spheroid,
 * or of its shape for a small body.
 * @param {BodyDef} body
 * @param {BodyState} state
 * @param {Vec3} r
 */
export function altitude(body, state, r) {
    const p = state.position;
    const dx = r[0] - p[0];
    const dy = r[1] - p[1];
    const dz = r[2] - p[2];
    const m = state.axes;
    if (body.look.shape) {
        const local = [dx * m[0] + dy * m[1] + dz * m[2], dx * m[3] + dy * m[4] + dz * m[5], dx * m[6] + dy * m[7] + dz * m[8]];
        return heightAbove(body.look.shape, local);
    }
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
 * A small body's pull from its mascons, rotated into and out of its body frame.
 * @param {import('../types.js').Shape} shape
 * @param {number} mu
 * @param {Mat3} m body axes
 * @param {number} dx ship minus body, inertial
 * @param {number} dy
 * @param {number} dz
 * @param {Vec3} out accumulated into
 */
function addMascons(shape, mu, m, dx, dy, dz, out) {
    const local = [dx * m[0] + dy * m[1] + dz * m[2], dx * m[3] + dy * m[4] + dz * m[5], dx * m[6] + dy * m[7] + dz * m[8]];
    const a = masconAcceleration(shape, mu, local, [0, 0, 0]);
    out[0] += m[0] * a[0] + m[3] * a[1] + m[6] * a[2];
    out[1] += m[1] * a[0] + m[4] * a[1] + m[7] * a[2];
    out[2] += m[2] * a[0] + m[5] * a[1] + m[8] * a[2];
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
