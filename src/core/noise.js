// Repeatable noise for procedural shapes: hashed gradient noise in 3D and fractal sums of it. Same seed, same rock.

/**
 * A 32-bit seed from a name, so a body's shape is the same on every visit (FNV-1a).
 * @param {string} name
 */
export function seedOf(name) {
    let h = 2166136261;
    for (let i = 0; i < name.length; i++) {
        h = Math.imul(h ^ name.charCodeAt(i), 16777619);
    }
    return h >>> 0;
}

/**
 * A float in [0, 1) from integer lattice coordinates and a seed.
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {number} seed
 */
export function hash3(x, y, z, seed) {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(seed, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}

/**
 * Gradient noise in about [-1, 1].
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {number} seed
 */
export function gradientNoise(x, y, z, seed) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const fx = x - ix;
    const fy = y - iy;
    const fz = z - iz;
    const u = fade(fx);
    const v = fade(fy);
    const w = fade(fz);
    let result = 0;
    for (let k = 0; k < 8; k++) {
        const ox = k & 1;
        const oy = (k >> 1) & 1;
        const oz = (k >> 2) & 1;
        const gx = hash3(ix + ox, iy + oy, iz + oz, seed) * 2 - 1;
        const gy = hash3(ix + ox, iy + oy, iz + oz, seed + 1) * 2 - 1;
        const gz = hash3(ix + ox, iy + oy, iz + oz, seed + 2) * 2 - 1;
        const dot = gx * (fx - ox) + gy * (fy - oy) + gz * (fz - oz);
        result += dot * (ox ? u : 1 - u) * (oy ? v : 1 - v) * (oz ? w : 1 - w);
    }
    return result * 1.6;
}

/**
 * Fractal gradient noise: octaves each twice as fine and half as strong, in about [-1, 1].
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {number} seed
 * @param {number} octaves
 */
export function fbm(x, y, z, seed, octaves) {
    let sum = 0;
    let amplitude = 0.5;
    let scale = 1;
    for (let o = 0; o < octaves; o++) {
        sum += gradientNoise(x * scale, y * scale, z * scale, seed + o * 101) * amplitude;
        amplitude *= 0.5;
        scale *= 2.03;
    }
    return sum;
}

/** @param {number} t */
function fade(t) {
    return t * t * t * (t * (t * 6 - 15) + 10);
}
