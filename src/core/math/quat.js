// Unit quaternions [x, y, z, w] for attitude: body frame to inertial frame.

/**
 * @typedef {import('../../types.js').Vec3} Vec3
 * @typedef {import('../../types.js').Quat} Quat
 * @typedef {import('../../types.js').Mat3} Mat3
 */

/** @returns {Quat} */
export function identity() {
    return [0, 0, 0, 1];
}

/**
 * Rotation by angle radians about a unit axis.
 * @param {Vec3} axis
 * @param {number} angle
 * @returns {Quat}
 */
export function fromAxisAngle(axis, angle) {
    const s = Math.sin(angle / 2);
    return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
}

/**
 * Hamilton product a ⊗ b: rotate by b first, then a.
 * @param {Quat} out
 * @param {Quat} a
 * @param {Quat} b
 */
export function multiply(out, a, b) {
    const [ax, ay, az, aw] = a;
    const [bx, by, bz, bw] = b;
    out[0] = aw * bx + ax * bw + ay * bz - az * by;
    out[1] = aw * by - ax * bz + ay * bw + az * bx;
    out[2] = aw * bz + ax * by - ay * bx + az * bw;
    out[3] = aw * bw - ax * bx - ay * by - az * bz;
    return out;
}

/**
 * @param {Quat} out
 * @param {Quat} q
 */
export function normalize(out, q) {
    const l = Math.hypot(q[0], q[1], q[2], q[3]);
    if (l === 0) {
        throw new Error(`cannot normalize zero quaternion ${JSON.stringify(q)}`);
    }
    out[0] = q[0] / l;
    out[1] = q[1] / l;
    out[2] = q[2] / l;
    out[3] = q[3] / l;
    return out;
}

/**
 * Rotates v from the body frame into the inertial frame: q v q*.
 * @param {Vec3} out
 * @param {Quat} q
 * @param {Vec3} v
 */
export function rotate(out, q, v) {
    const [qx, qy, qz, qw] = q;
    const tx = 2 * (qy * v[2] - qz * v[1]);
    const ty = 2 * (qz * v[0] - qx * v[2]);
    const tz = 2 * (qx * v[1] - qy * v[0]);
    out[0] = v[0] + qw * tx + (qy * tz - qz * ty);
    out[1] = v[1] + qw * ty + (qz * tx - qx * tz);
    out[2] = v[2] + qw * tz + (qx * ty - qy * tx);
    return out;
}

/**
 * Rotates v from the inertial frame into the body frame: q* v q.
 * @param {Vec3} out
 * @param {Quat} q
 * @param {Vec3} v
 */
export function rotateInverse(out, q, v) {
    return rotate(out, [-q[0], -q[1], -q[2], q[3]], v);
}

/**
 * Column-major 3x3 rotation matrix whose columns are the body axes in the inertial frame.
 * @param {Quat} q
 * @returns {Mat3}
 */
export function toMat3(q) {
    const [x, y, z, w] = q;
    return [
        1 - 2 * (y * y + z * z),
        2 * (x * y + z * w),
        2 * (x * z - y * w),
        2 * (x * y - z * w),
        1 - 2 * (x * x + z * z),
        2 * (y * z + x * w),
        2 * (x * z + y * w),
        2 * (y * z - x * w),
        1 - 2 * (x * x + y * y),
    ];
}

/**
 * Shortest rotation taking unit vector a onto unit vector b.
 * @param {Vec3} a
 * @param {Vec3} b
 * @returns {Quat}
 */
export function between(a, b) {
    const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    if (d < -1 + 1e-12) {
        const axis = Math.abs(a[0]) < 0.9 ? [0, -a[2], a[1]] : [a[2], 0, -a[0]];
        const l = Math.hypot(axis[0], axis[1], axis[2]);
        return [axis[0] / l, axis[1] / l, axis[2] / l, 0];
    }
    const q = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0], 1 + d];
    return normalize(q, q);
}
