// 3D vectors as plain number arrays, float64, with out-params so hot loops do not allocate.

/**
 * @typedef {import('../../types.js').Vec3} Vec3
 */

/** @returns {Vec3} */
export function vec3(x = 0, y = 0, z = 0) {
    return [x, y, z];
}

/**
 * @param {Vec3} out
 * @param {Vec3} a
 */
export function copy(out, a) {
    out[0] = a[0];
    out[1] = a[1];
    out[2] = a[2];
    return out;
}

/**
 * @param {Vec3} out
 * @param {number} x
 * @param {number} y
 * @param {number} z
 */
export function set(out, x, y, z) {
    out[0] = x;
    out[1] = y;
    out[2] = z;
    return out;
}

/**
 * @param {Vec3} out
 * @param {Vec3} a
 * @param {Vec3} b
 */
export function add(out, a, b) {
    out[0] = a[0] + b[0];
    out[1] = a[1] + b[1];
    out[2] = a[2] + b[2];
    return out;
}

/**
 * @param {Vec3} out
 * @param {Vec3} a
 * @param {Vec3} b
 */
export function sub(out, a, b) {
    out[0] = a[0] - b[0];
    out[1] = a[1] - b[1];
    out[2] = a[2] - b[2];
    return out;
}

/**
 * @param {Vec3} out
 * @param {Vec3} a
 * @param {number} s
 */
export function scale(out, a, s) {
    out[0] = a[0] * s;
    out[1] = a[1] * s;
    out[2] = a[2] * s;
    return out;
}

/**
 * out = a + b * s
 * @param {Vec3} out
 * @param {Vec3} a
 * @param {Vec3} b
 * @param {number} s
 */
export function addScaled(out, a, b, s) {
    out[0] = a[0] + b[0] * s;
    out[1] = a[1] + b[1] * s;
    out[2] = a[2] + b[2] * s;
    return out;
}

/**
 * @param {Vec3} a
 * @param {Vec3} b
 */
export function dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * @param {Vec3} out
 * @param {Vec3} a
 * @param {Vec3} b
 */
export function cross(out, a, b) {
    const x = a[1] * b[2] - a[2] * b[1];
    const y = a[2] * b[0] - a[0] * b[2];
    const z = a[0] * b[1] - a[1] * b[0];
    out[0] = x;
    out[1] = y;
    out[2] = z;
    return out;
}

/** @param {Vec3} a */
export function length(a) {
    return Math.hypot(a[0], a[1], a[2]);
}

/**
 * @param {Vec3} a
 * @param {Vec3} b
 */
export function distance(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/**
 * Unit vector along a; the zero vector stays zero.
 * @param {Vec3} out
 * @param {Vec3} a
 */
export function normalize(out, a) {
    const l = length(a);
    return l === 0 ? set(out, 0, 0, 0) : scale(out, a, 1 / l);
}
