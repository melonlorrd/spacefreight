// Rigid-body rotation: Euler's equations about principal axes, quaternion kinematics, RCS torque and SAS.

import {multiply, normalize} from './math/quat.js';

/**
 * @typedef {import('../types.js').Vec3} Vec3
 * @typedef {import('../types.js').Quat} Quat
 */

/** Largest attitude substep, s: small enough to keep a tumbling ship's quaternion accurate. */
const MAX_SUBSTEP = 0.02;
/** SAS brings the spin to rest over about this many seconds when the RCS can manage it. */
const SAS_RESPONSE = 0.5;
/** Spin rates below this, rad/s, count as stopped. */
const DEAD_BAND = 1e-5;

/** How fast a hold may slew, as a fraction of the time-optimal rate, so it settles without overshoot. */
const AIM_MARGIN = 0.6;
/** Below the angle where the time-optimal rate exceeds angle / SETTLE_TIME, the hold closes linearly, s. */
const SETTLE_TIME = 4;
/** Attitude error a hold tolerates before it fires, rad (half a degree). */
const DEADBAND = (0.5 * Math.PI) / 180;
/** Smallest torque the RCS will fire, as a fraction of full. */
const MIN_PULSE = 0.02;
/** Time constant of the rate loop, s. */
const RATE_RESPONSE = 0.3;

/**
 * Body-frame torque from the pilot's stick, an attitude hold and SAS. A commanded axis uses full RCS torque. With an
 * aim (a unit direction in the body frame) the controller slews the nose (+z) onto it along a time-optimal rate
 * profile, ω = √(2 α θ), and damps roll; otherwise SAS damps the spin. Torques saturate at the RCS limit.
 * @param {Vec3} command -1 to 1 per axis (pitch about x, yaw about y, roll about z)
 * @param {Vec3} omega body-frame angular velocity
 * @param {Vec3} inertia principal moments of inertia
 * @param {Vec3} rcsTorque largest RCS torque per axis
 * @param {boolean} sas
 * @param {Vec3 | null} [aim]
 * @returns {Vec3}
 */
export function controlTorque(command, omega, inertia, rcsTorque, sas, aim = null) {
    const wanted = [0, 0, 0];
    let coast = false;
    if (aim) {
        // Rotation axis that takes +z onto aim: z × aim = (-aim_y, aim_x, 0).
        const ex = -aim[1];
        const ey = aim[0];
        const sin = Math.hypot(ex, ey);
        const angle = Math.atan2(sin, aim[2]);
        const alpha = Math.min(rcsTorque[0] / inertia[0], rcsTorque[1] / inertia[1]);
        // Time-optimal far out, linear close in: √ alone has unbounded gain at zero and chatters.
        const rate = Math.min(AIM_MARGIN * Math.sqrt(2 * alpha * angle), angle / SETTLE_TIME);
        const axis = sin > 1e-12 ? [ex / sin, ey / sin] : angle > 1 ? [1, 0] : [0, 0];
        wanted[0] = axis[0] * rate;
        wanted[1] = axis[1] * rate;
        // Inside the deadband the thrusters rest and the ship drifts until a short pulse brings it back.
        coast = angle < DEADBAND && Math.hypot(omega[0] - wanted[0], omega[1] - wanted[1]) < DEADBAND / SETTLE_TIME;
    }
    return [0, 1, 2].map((k) => {
        if (command[k] !== 0) {
            return command[k] * rcsTorque[k];
        }
        if (coast && k < 2) {
            return 0;
        }
        if (!aim && (!sas || Math.abs(omega[k]) < DEAD_BAND)) {
            return 0;
        }
        const response = aim ? RATE_RESPONSE : SAS_RESPONSE;
        const torque = (inertia[k] * (wanted[k] - omega[k])) / response;
        // Thrusters cannot fire for less than a minimum impulse: tiny corrections are left alone.
        if (Math.abs(torque) < MIN_PULSE * rcsTorque[k]) {
            return 0;
        }
        return Math.max(-rcsTorque[k], Math.min(rcsTorque[k], torque));
    });
}

/**
 * Advances attitude and spin by dt under a constant body-frame torque: I ω' + ω × Iω = τ and q' = ½ q ⊗ (ω, 0),
 * with RK4 substeps. Substeps are far shorter than the SAS response time, so SAS damping cannot overshoot.
 * @param {Quat} attitude updated in place
 * @param {Vec3} omega updated in place
 * @param {Vec3} inertia
 * @param {(omega: Vec3, attitude: Quat) => Vec3} torqueOf torque for the current spin and attitude
 * @param {number} dt
 */
export function advanceAttitude(attitude, omega, inertia, torqueOf, dt) {
    const steps = Math.max(1, Math.ceil(dt / MAX_SUBSTEP));
    const h = dt / steps;
    for (let s = 0; s < steps; s++) {
        rk4(attitude, omega, inertia, torqueOf(omega, attitude), h);
        normalize(attitude, attitude);
    }
}

/**
 * The time for a bang-bang rotation through angle at angular acceleration alpha: half accelerating, half braking.
 * @param {number} angle rad
 * @param {number} alpha rad/s^2
 */
export function flipTime(angle, alpha) {
    return 2 * Math.sqrt(Math.abs(angle) / alpha);
}

/**
 * @param {Quat} q
 * @param {Vec3} w
 * @param {Vec3} inertia
 * @param {Vec3} tau
 * @param {number} h
 */
function rk4(q, w, inertia, tau, h) {
    const dq1 = quatRate(q, w);
    const dw1 = spinRate(w, inertia, tau);
    const q2 = q.map((x, i) => x + (h / 2) * dq1[i]);
    const w2 = w.map((x, i) => x + (h / 2) * dw1[i]);
    const dq2 = quatRate(q2, w2);
    const dw2 = spinRate(w2, inertia, tau);
    const q3 = q.map((x, i) => x + (h / 2) * dq2[i]);
    const w3 = w.map((x, i) => x + (h / 2) * dw2[i]);
    const dq3 = quatRate(q3, w3);
    const dw3 = spinRate(w3, inertia, tau);
    const q4 = q.map((x, i) => x + h * dq3[i]);
    const w4 = w.map((x, i) => x + h * dw3[i]);
    const dq4 = quatRate(q4, w4);
    const dw4 = spinRate(w4, inertia, tau);
    for (let i = 0; i < 4; i++) {
        q[i] += (h / 6) * (dq1[i] + 2 * dq2[i] + 2 * dq3[i] + dq4[i]);
    }
    for (let i = 0; i < 3; i++) {
        w[i] += (h / 6) * (dw1[i] + 2 * dw2[i] + 2 * dw3[i] + dw4[i]);
    }
}

/**
 * q' = ½ q ⊗ (ω, 0), with ω in the body frame.
 * @param {Quat} q
 * @param {Vec3} w
 */
function quatRate(q, w) {
    const out = multiply([0, 0, 0, 0], q, [w[0], w[1], w[2], 0]);
    return out.map((x) => x / 2);
}

/**
 * Euler's equations: ω' = I⁻¹ (τ − ω × Iω) about principal axes.
 * @param {Vec3} w
 * @param {Vec3} inertia
 * @param {Vec3} tau
 */
function spinRate(w, inertia, tau) {
    const [ix, iy, iz] = inertia;
    return [(tau[0] - (iz - iy) * w[1] * w[2]) / ix, (tau[1] - (ix - iz) * w[2] * w[0]) / iy, (tau[2] - (iy - ix) * w[0] * w[1]) / iz];
}
