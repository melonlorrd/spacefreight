// Touching a small body: where the landing legs meet its rotating surface, whether that was a landing or a wreck,
// and riding the body once down.
//
// The legs are at the ship's tail (body -z). Contact is judged against the shape's radial function in the
// asteroid's body frame, with the surface's own velocity from the body's spin, v = v_body + ω × r.

import {equatorFrame} from './ephemeris.js';
import {mulVec, mulVecTransposed} from './math/mat.js';
import {rotate} from './math/quat.js';
import {heightAbove, surfaceNormal} from './shapes.js';
import {DEG} from './units.js';

/**
 * @typedef {import('../types.js').BodyDef} BodyDef
 * @typedef {import('../types.js').BodyState} BodyState
 * @typedef {import('../types.js').Ship} Ship
 * @typedef {import('../types.js').Vec3} Vec3
 * @typedef {import('../types.js').Quat} Quat
 */

/** Touchdown limits with gear down: speed into the surface, speed along it, and tilt from the local vertical. */
export const MAX_SINK = 2;
export const MAX_SLIDE = 0.5;
export const MAX_TILT = 15 * DEG;
/** Without gear the hull itself takes the touch: anything over this wrecks it. */
export const MAX_SINK_NO_GEAR = 0.3;

/**
 * Where the landing legs are, heliocentric.
 * @param {Ship} ship
 */
export function feetPosition(ship) {
    const tail = rotate([0, 0, 0], ship.attitude, [0, 0, -ship.length / 2]);
    return ship.position.map((p, k) => p + tail[k]);
}

/**
 * The body's spin as a vector in the inertial frame, rad/s, from its prime-meridian rate about its pole.
 * @param {BodyDef} body
 * @param {BodyState} state
 * @returns {Vec3}
 */
export function spinVector(body, state) {
    const rate = ((body.pole?.wRate ?? 0) * DEG) / 86_400;
    const spin = [state.axes[6] * rate, state.axes[7] * rate, state.axes[8] * rate];
    const tumble = body.pole?.tumble;
    if (tumble && body.pole) {
        // A tumbler also turns about its angular momentum: ω = φ̇ L̂ + ψ̇ ẑ (Landau and Lifshitz §33).
        const momentum = mulVec([0, 0, 0], equatorFrame(body, 0), [0, 0, 1]);
        const precession = (tumble.precessionRate * DEG) / 86_400;
        for (let k = 0; k < 3; k++) {
            spin[k] += momentum[k] * precession;
        }
    }
    return spin;
}

/**
 * Velocity of the surface (or anything fixed to the body) at a heliocentric point.
 * @param {BodyDef} body
 * @param {BodyState} state
 * @param {Vec3} point
 */
export function surfaceVelocity(body, state, point) {
    const w = spinVector(body, state);
    const r = point.map((x, k) => x - state.position[k]);
    return [
        state.velocity[0] + w[1] * r[2] - w[2] * r[1],
        state.velocity[1] + w[2] * r[0] - w[0] * r[2],
        state.velocity[2] + w[0] * r[1] - w[1] * r[0],
    ];
}

/**
 * Height of the feet above the surface, and the local up direction there (inertial), for a shaped body.
 * @param {BodyDef} body
 * @param {BodyState} state
 * @param {Ship} ship
 */
export function feetAltitude(body, state, ship) {
    const shape = /** @type {import('../types.js').Shape} */ (body.look.shape);
    const feet = feetPosition(ship);
    const local = mulVecTransposed(
        [0, 0, 0],
        state.axes,
        feet.map((x, k) => x - state.position[k]),
    );
    const length = Math.hypot(local[0], local[1], local[2]) || 1;
    const normal = mulVec(
        [0, 0, 0],
        state.axes,
        surfaceNormal(
            shape,
            local.map((x) => x / length),
        ),
    );
    return {height: heightAbove(shape, local), normal, feet};
}

/**
 * Judges a touch: a landing within limits, else a wreck with the reason.
 * @param {BodyDef} body
 * @param {BodyState} state
 * @param {Ship} ship
 * @returns {{landed: true} | {landed: false, reason: string}}
 */
export function judgeTouchdown(body, state, ship) {
    const {normal, feet} = feetAltitude(body, state, ship);
    const surface = surfaceVelocity(body, state, feet);
    const rel = ship.velocity.map((v, k) => v - surface[k]);
    const sink = -(rel[0] * normal[0] + rel[1] * normal[1] + rel[2] * normal[2]);
    const slide = Math.hypot(...rel.map((v, k) => v + sink * normal[k]));
    const nose = rotate([0, 0, 0], ship.attitude, [0, 0, 1]);
    const tilt = Math.acos(Math.max(-1, Math.min(1, nose[0] * normal[0] + nose[1] * normal[1] + nose[2] * normal[2])));
    const limit = ship.gear ? MAX_SINK : MAX_SINK_NO_GEAR;
    if (sink > limit) {
        return {landed: false, reason: `Hit ${body.name} at ${sink.toFixed(1)} m/s${ship.gear ? '' : ' with the gear up'}`};
    }
    if (ship.gear && slide > MAX_SLIDE) {
        return {landed: false, reason: `Toppled on ${body.name}, sliding at ${slide.toFixed(1)} m/s`};
    }
    if (ship.gear && tilt > MAX_TILT) {
        return {landed: false, reason: `Toppled on ${body.name} at ${(tilt / DEG).toFixed(0)}° tilt`};
    }
    return {landed: true};
}

/**
 * Fixes a landed ship to the body: its offset and attitude in the body frame, kept as the body turns.
 * @param {BodyState} state
 * @param {Ship} ship
 * @param {number} index
 */
export function settle(state, ship, index) {
    const offset = mulVecTransposed(
        [0, 0, 0],
        state.axes,
        ship.position.map((x, k) => x - state.position[k]),
    );
    ship.landed = {body: index, offset, attitude: toBodyFrame(state, ship.attitude)};
    ship.omega.fill(0);
    ship.throttle = 0;
}

/**
 * Puts a landed ship where the turning body has carried it.
 * @param {BodyDef} body
 * @param {BodyState} state
 * @param {Ship} ship
 */
export function ride(body, state, ship) {
    const landed = /** @type {NonNullable<Ship['landed']>} */ (ship.landed);
    const world = mulVec([0, 0, 0], state.axes, landed.offset);
    ship.position = state.position.map((x, k) => x + world[k]);
    ship.velocity = surfaceVelocity(body, state, ship.position);
    const q = fromBodyFrame(state, landed.attitude);
    for (let k = 0; k < 4; k++) {
        ship.attitude[k] = q[k];
    }
}

/**
 * The body frame's rotation as a quaternion, from its axes matrix (Shepperd's method).
 * @param {import('../types.js').Mat3} m column-major
 * @returns {Quat}
 */
export function matrixToQuat(m) {
    const [m00, m10, m20, m01, m11, m21, m02, m12, m22] = m;
    const trace = m00 + m11 + m22;
    if (trace > 0) {
        const s = Math.sqrt(trace + 1) * 2;
        return [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4];
    }
    if (m00 > m11 && m00 > m22) {
        const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
        return [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
    }
    if (m11 > m22) {
        const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
        return [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s];
    }
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    return [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s];
}

/**
 * @param {BodyState} state
 * @param {Quat} q inertial attitude
 */
function toBodyFrame(state, q) {
    const b = matrixToQuat(state.axes);
    return multiplyQuat([-b[0], -b[1], -b[2], b[3]], q);
}

/**
 * @param {BodyState} state
 * @param {Quat} q attitude in the body frame
 */
function fromBodyFrame(state, q) {
    return multiplyQuat(matrixToQuat(state.axes), q);
}

/**
 * @param {Quat} a
 * @param {Quat} b
 * @returns {Quat}
 */
function multiplyQuat(a, b) {
    const [ax, ay, az, aw] = a;
    const [bx, by, bz, bw] = b;
    return [
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    ];
}
