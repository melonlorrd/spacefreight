// Procedural ship geometry: a tall ship built from lathed sections, radiator fins, RCS quads and landing legs.
// Body frame: +z is the nose and the thrust direction, so decks stack along z. Units are metres.

/**
 * @typedef {{positions: Float32Array<ArrayBuffer>, normals: Float32Array<ArrayBuffer>, materials: Float32Array<ArrayBuffer>,
 *   indices: Uint32Array<ArrayBuffer>}} Mesh
 */

/** Material ids, read by the ship shader. */
export const MATERIAL = {hull: 0, dark: 1, metal: 2, radiator: 3, port: 4, livery: 5};

const SEGMENTS = 48;

/**
 * The torch ship's hull, about 70 m long and 10 m across, from -35 m (drive) to +35 m (sensor mast).
 * @returns {Mesh}
 */
export function torchShipMesh() {
    const b = builder();
    // Drive: a flared magnetic nozzle ring behind the shield.
    b.lathe(
        [
            [0.8, -35],
            [4.6, -34.2],
            [4.8, -33.4],
            [3.0, -31.5],
            [2.4, -30.5],
        ],
        MATERIAL.dark,
    );
    b.lathe(
        [
            [2.4, -30.5],
            [5.2, -30.2],
            [5.2, -28.6],
            [2.6, -28.2],
        ],
        MATERIAL.metal,
    );
    // Reactor and its coolant rings.
    b.lathe(
        [
            [2.6, -28.2],
            [4.1, -27.8],
            [4.1, -19.5],
            [2.3, -19],
        ],
        MATERIAL.dark,
    );
    for (let z = -27; z < -19.5; z += 2.2) {
        b.lathe(
            [
                [4.1, z],
                [4.35, z + 0.15],
                [4.35, z + 0.65],
                [4.1, z + 0.8],
            ],
            MATERIAL.metal,
        );
    }
    // Neck truss and the propellant tanks.
    b.lathe(
        [
            [2.3, -19],
            [2.3, -15.5],
        ],
        MATERIAL.metal,
    );
    b.lathe(
        [
            [2.3, -15.5],
            [5.0, -14.5],
            [5.0, 5.5],
            [4.6, 6.2],
        ],
        MATERIAL.hull,
    );
    for (let z = -13.5; z < 5; z += 3.8) {
        b.lathe(
            [
                [5.0, z],
                [5.12, z + 0.1],
                [5.12, z + 0.5],
                [5.0, z + 0.6],
            ],
            MATERIAL.dark,
        );
    }
    // Crew decks, a livery band and the nose.
    b.lathe(
        [
            [4.6, 6.2],
            [4.6, 15.5],
        ],
        MATERIAL.hull,
    );
    b.lathe(
        [
            [4.6, 15.5],
            [4.62, 15.6],
            [4.62, 17.4],
            [4.6, 17.5],
        ],
        MATERIAL.livery,
    );
    b.lathe(
        [
            [4.6, 17.5],
            [4.6, 25],
            [3.9, 28.5],
            [2.2, 31.5],
            [1.0, 32.6],
            [0.4, 33],
        ],
        MATERIAL.hull,
    );
    b.lathe(
        [
            [0.25, 33],
            [0.25, 35],
            [0.0, 35.1],
        ],
        MATERIAL.metal,
    );
    // Ports: small lit windows in rows around the crew decks.
    for (let deck = 0; deck < 4; deck++) {
        for (let k = 0; k < 10; k++) {
            const angle = (k / 10) * Math.PI * 2 + deck * 0.3;
            b.panel(angle, 4.62, 7.5 + deck * 2.4 + (deck > 2 ? 3.5 : 0), 0.55, 0.32, MATERIAL.port);
        }
    }
    // Radiator fins in four directions along the tanks.
    for (let k = 0; k < 4; k++) {
        const angle = (k / 4) * Math.PI * 2 + Math.PI / 4;
        b.fin(angle, 5.6, 13.5, -13, 4, 0.12, MATERIAL.radiator);
        b.fin(angle, 4.9, 5.6, -13.5, 4.5, 0.5, MATERIAL.metal);
    }
    // RCS quads near each end, and landing legs at the tail.
    for (let k = 0; k < 4; k++) {
        const angle = (k / 4) * Math.PI * 2;
        for (const z of [-23, 27]) {
            const c = [Math.cos(angle) * (z > 0 ? 4.4 : 4.2), Math.sin(angle) * (z > 0 ? 4.4 : 4.2), z];
            b.box(c, [0.9, 0.9, 1.2], angle, MATERIAL.dark);
        }
        b.strut(
            [Math.cos(angle) * 4.0, Math.sin(angle) * 4.0, -20],
            [Math.cos(angle) * 8.5, Math.sin(angle) * 8.5, -35.5],
            0.35,
            MATERIAL.metal,
        );
        b.box([Math.cos(angle) * 8.5, Math.sin(angle) * 8.5, -35.6], [1.8, 1.8, 0.3], angle, MATERIAL.dark);
    }
    return b.build();
}

/** Accumulates triangles with flat or smooth normals and per-vertex material. */
function builder() {
    /** @type {number[]} */
    const positions = [];
    /** @type {number[]} */
    const normals = [];
    /** @type {number[]} */
    const materials = [];
    /** @type {number[]} */
    const indices = [];

    /**
     * @param {number[]} p
     * @param {number[]} n
     * @param {number} material
     */
    const vertex = (p, n, material) => {
        positions.push(p[0], p[1], p[2]);
        const l = Math.hypot(n[0], n[1], n[2]) || 1;
        normals.push(n[0] / l, n[1] / l, n[2] / l);
        materials.push(material);
        return positions.length / 3 - 1;
    };

    /**
     * A flat quad from four corners, counter-clockwise seen from outside.
     * @param {number[][]} corners
     * @param {number} material
     */
    const quad = (corners, material) => {
        const [a, b, c] = corners;
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const i = corners.map((p) => vertex(p, n, material));
        indices.push(i[0], i[1], i[2], i[0], i[2], i[3]);
    };

    return {
        /**
         * A surface of revolution about z through (radius, z) points, with smooth normals around and flat along.
         * @param {number[][]} profile
         * @param {number} material
         */
        lathe(profile, material) {
            for (let s = 0; s + 1 < profile.length; s++) {
                const [r0, z0] = profile[s];
                const [r1, z1] = profile[s + 1];
                const slope = [z1 - z0, -(r1 - r0)];
                const start = positions.length / 3;
                for (let k = 0; k <= SEGMENTS; k++) {
                    const a = (k / SEGMENTS) * Math.PI * 2;
                    const c = Math.cos(a);
                    const sn = Math.sin(a);
                    vertex([r0 * c, r0 * sn, z0], [slope[0] * c, slope[0] * sn, slope[1]], material);
                    vertex([r1 * c, r1 * sn, z1], [slope[0] * c, slope[0] * sn, slope[1]], material);
                }
                for (let k = 0; k < SEGMENTS; k++) {
                    const i = start + k * 2;
                    indices.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
                }
            }
        },
        /**
         * A thin flat panel on a cylinder of radius r, centred at angle and height z.
         * @param {number} angle
         * @param {number} r
         * @param {number} z
         * @param {number} width
         * @param {number} height
         * @param {number} material
         */
        panel(angle, r, z, width, height, material) {
            const out = [Math.cos(angle), Math.sin(angle), 0];
            const side = [-Math.sin(angle), Math.cos(angle), 0];
            const c = [out[0] * (r + 0.02), out[1] * (r + 0.02), z];
            const corner = (/** @type {number} */ sx, /** @type {number} */ sz) => [c[0] + side[0] * sx, c[1] + side[1] * sx, c[2] + sz];
            quad(
                [
                    corner(-width / 2, -height / 2),
                    corner(width / 2, -height / 2),
                    corner(width / 2, height / 2),
                    corner(-width / 2, height / 2),
                ],
                material,
            );
        },
        /**
         * A radial fin: from radius r0 to r1 at angle, spanning z0 to z1, thickness t.
         * @param {number} angle
         * @param {number} r0
         * @param {number} r1
         * @param {number} z0
         * @param {number} z1
         * @param {number} t
         * @param {number} material
         */
        fin(angle, r0, r1, z0, z1, t, material) {
            const out = [Math.cos(angle), Math.sin(angle), 0];
            const side = [-Math.sin(angle), Math.cos(angle), 0];
            const p = (/** @type {number} */ r, /** @type {number} */ z, /** @type {number} */ s) => [
                out[0] * r + side[0] * s,
                out[1] * r + side[1] * s,
                z,
            ];
            const h = t / 2;
            quad([p(r0, z0, h), p(r1, z0, h), p(r1, z1, h), p(r0, z1, h)], material);
            quad([p(r0, z1, -h), p(r1, z1, -h), p(r1, z0, -h), p(r0, z0, -h)], material);
            quad([p(r1, z0, h), p(r1, z0, -h), p(r1, z1, -h), p(r1, z1, h)], material);
            quad([p(r0, z1, h), p(r1, z1, h), p(r1, z1, -h), p(r0, z1, -h)], material);
            quad([p(r0, z0, -h), p(r1, z0, -h), p(r1, z0, h), p(r0, z0, h)], material);
        },
        /**
         * A box at centre with size [x, y, z], turned about z by angle.
         * @param {number[]} centre
         * @param {number[]} size
         * @param {number} angle
         * @param {number} material
         */
        box(centre, size, angle, material) {
            const c = Math.cos(angle);
            const s = Math.sin(angle);
            const p = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) => [
                centre[0] + (x * size[0] * c - y * size[1] * s) / 2,
                centre[1] + (x * size[0] * s + y * size[1] * c) / 2,
                centre[2] + (z * size[2]) / 2,
            ];
            quad([p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1)], material);
            quad([p(-1, 1, -1), p(1, 1, -1), p(1, -1, -1), p(-1, -1, -1)], material);
            quad([p(1, -1, -1), p(1, 1, -1), p(1, 1, 1), p(1, -1, 1)], material);
            quad([p(-1, 1, -1), p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1)], material);
            quad([p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1)], material);
            quad([p(1, 1, -1), p(-1, 1, -1), p(-1, 1, 1), p(1, 1, 1)], material);
        },
        /**
         * A square strut from a to b.
         * @param {number[]} a
         * @param {number[]} b
         * @param {number} width
         * @param {number} material
         */
        strut(a, b, width, material) {
            const axis = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
            const length = Math.hypot(axis[0], axis[1], axis[2]);
            const d = axis.map((x) => x / length);
            const helper = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
            const u = normalize([
                d[1] * helper[2] - d[2] * helper[1],
                d[2] * helper[0] - d[0] * helper[2],
                d[0] * helper[1] - d[1] * helper[0],
            ]);
            const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
            const h = width / 2;
            const at = (/** @type {number[]} */ base, /** @type {number} */ su, /** @type {number} */ sv) =>
                base.map((x, k) => x + u[k] * su * h + v[k] * sv * h);
            const ring = [
                [1, 1],
                [-1, 1],
                [-1, -1],
                [1, -1],
            ];
            for (let k = 0; k < 4; k++) {
                const [u0, v0] = ring[k];
                const [u1, v1] = ring[(k + 1) % 4];
                quad([at(a, u0, v0), at(a, u1, v1), at(b, u1, v1), at(b, u0, v0)], material);
            }
        },
        /** @returns {Mesh} */
        build() {
            return {
                positions: Float32Array.from(positions),
                normals: Float32Array.from(normals),
                materials: Float32Array.from(materials),
                indices: Uint32Array.from(indices),
            };
        },
    };
}

/** @param {number[]} v */
function normalize(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return v.map((x) => x / l);
}
