// Column-major 3x3 rotations and the camera's 4x4 projection.

/**
 * @typedef {import('../../types.js').Vec3} Vec3
 * @typedef {import('../../types.js').Mat3} Mat3
 */

/**
 * @param {Vec3} out
 * @param {Mat3} m
 * @param {Vec3} v
 */
export function mulVec(out, m, v) {
    const x = m[0] * v[0] + m[3] * v[1] + m[6] * v[2];
    const y = m[1] * v[0] + m[4] * v[1] + m[7] * v[2];
    const z = m[2] * v[0] + m[5] * v[1] + m[8] * v[2];
    out[0] = x;
    out[1] = y;
    out[2] = z;
    return out;
}

/**
 * Transpose times v: for a rotation, the inverse rotation.
 * @param {Vec3} out
 * @param {Mat3} m
 * @param {Vec3} v
 */
export function mulVecTransposed(out, m, v) {
    const x = m[0] * v[0] + m[1] * v[1] + m[2] * v[2];
    const y = m[3] * v[0] + m[4] * v[1] + m[5] * v[2];
    const z = m[6] * v[0] + m[7] * v[1] + m[8] * v[2];
    out[0] = x;
    out[1] = y;
    out[2] = z;
    return out;
}

/**
 * a·b
 * @param {Mat3} a
 * @param {Mat3} b
 * @returns {Mat3}
 */
export function mul(a, b) {
    /** @type {Mat3} */
    const out = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let c = 0; c < 3; c++) {
        for (let r = 0; r < 3; r++) {
            out[c * 3 + r] = a[r] * b[c * 3] + a[3 + r] * b[c * 3 + 1] + a[6 + r] * b[c * 3 + 2];
        }
    }
    return out;
}

/** @param {number} angle */
export function rotX(angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return /** @type {Mat3} */ ([1, 0, 0, 0, c, s, 0, -s, c]);
}

/** @param {number} angle */
export function rotZ(angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return /** @type {Mat3} */ ([c, s, 0, -s, c, 0, 0, 0, 1]);
}

/**
 * A reversed-Z perspective projection with an infinite far plane, column-major, for a right-handed view space looking
 * down -z. Depth is near / distance: 1 at the near plane, falling towards 0 at infinity.
 * @param {number} fovY vertical field of view in radians
 * @param {number} aspect width / height
 * @param {number} near
 */
export function perspectiveReversedInfinite(fovY, aspect, near) {
    const f = 1 / Math.tan(fovY / 2);
    return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, 0, -1, 0, 0, near, 0];
}
