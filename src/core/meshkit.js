// Building blocks for procedural meshes: a triangle builder, lathe profiles, legs, RCS quads, ports and merging.
// Body frame: +z is the nose and the thrust direction. Units are metres.

/**
 * @typedef {{positions: Float32Array<ArrayBuffer>, normals: Float32Array<ArrayBuffer>, materials: Float32Array<ArrayBuffer>,
 *   wires: Float32Array<ArrayBuffer>, indices: Uint32Array<ArrayBuffer>}} Mesh
 */

/** @typedef {ReturnType<typeof builder>} Builder */

/** Material ids, read by the ship shader. */
export const MATERIAL = {hull: 0, dark: 1, metal: 2, radiator: 3, port: 4, livery: 5, screen: 6, foil: 7};

/** Added to a material id for surfaces inside the cabin, which the cabin lamps light. */
export const INTERIOR = 8;

const SEGMENTS = 72;

/**
 * Two meshes as one.
 * @param {Mesh} a
 * @param {Mesh} b
 * @returns {Mesh}
 */
export function merge(a, b) {
    const offset = a.positions.length / 3;
    const indices = new Uint32Array(a.indices.length + b.indices.length);
    indices.set(a.indices);
    indices.set(
        b.indices.map((i) => i + offset),
        a.indices.length,
    );
    const join = (/** @type {Float32Array<ArrayBuffer>} */ x, /** @type {Float32Array<ArrayBuffer>} */ y) => {
        const out = new Float32Array(x.length + y.length);
        out.set(x);
        out.set(y, x.length);
        return out;
    };
    return {
        positions: join(a.positions, b.positions),
        normals: join(a.normals, b.normals),
        materials: join(a.materials, b.materials),
        wires: join(a.wires, b.wires),
        indices,
    };
}

/**
 * A closed cylinder's lathe profile from z0 to z1.
 * @param {number} radius
 * @param {number} z0
 * @param {number} z1
 */
export function cylinderProfile(radius, z0, z1) {
    return [
        [0.01, z0],
        [radius, z0],
        [radius, z1],
        [0.01, z1],
    ];
}

/**
 * A shallow dish's lathe profile, facing +z, its rim at z.
 * @param {number} radius
 * @param {number} z
 */
export function dishProfile(radius, z) {
    const points = [];
    for (let k = 0; k <= 8; k++) {
        const r = Math.max(0.01, (radius * k) / 8);
        points.push([r, z - 0.35 * radius * (1 - (k / 8) ** 2)]);
    }
    return points;
}

/**
 * A sphere's lathe profile, from the south pole up, centred at z.
 * @param {number} radius
 * @param {number} z
 */
export function sphereProfile(radius, z) {
    const points = [];
    for (let k = 0; k <= 16; k++) {
        const a = -Math.PI / 2 + (k / 16) * Math.PI;
        points.push([Math.max(1e-3, radius * Math.cos(a)), z + radius * Math.sin(a)]);
    }
    return points;
}

/**
 * A pressure vessel from z0 to z1: a cylinder with 2:1 elliptical heads, the usual shape for tanks.
 * @param {number} radius
 * @param {number} z0
 * @param {number} z1
 */
export function capsuleProfile(radius, z0, z1) {
    const head = Math.min(radius * 0.5, (z1 - z0) / 2);
    const points = [];
    for (let k = 0; k <= 8; k++) {
        const a = (k / 8) * (Math.PI / 2);
        points.push([Math.max(1e-3, radius * Math.sin(a)), z0 + head * (1 - Math.cos(a))]);
    }
    for (let k = 0; k <= 8; k++) {
        const a = (k / 8) * (Math.PI / 2);
        points.push([Math.max(1e-3, radius * Math.cos(a)), z1 - head * (1 - Math.sin(a))]);
    }
    return points;
}

/**
 * A profile's corners rounded: each interior corner becomes a short curve, so lathed parts have filleted edges
 * instead of knife edges.
 * @param {number[][]} points
 * @param {number} fillet greatest distance cut from each corner, m
 */
export function rounded(points, fillet) {
    const out = [points[0]];
    for (let i = 1; i + 1 < points.length; i++) {
        const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
        const ab = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const bc = Math.hypot(c[0] - b[0], c[1] - b[1]);
        const t1 = Math.min(fillet, ab / 2) / ab;
        const t2 = Math.min(fillet, bc / 2) / bc;
        const p1 = [b[0] + (a[0] - b[0]) * t1, b[1] + (a[1] - b[1]) * t1];
        const p2 = [b[0] + (c[0] - b[0]) * t2, b[1] + (c[1] - b[1]) * t2];
        // A quadratic Bezier through the corner: tangent to both edges.
        for (let k = 0; k <= 4; k++) {
            const u = k / 4;
            out.push([
                (1 - u) * (1 - u) * p1[0] + 2 * u * (1 - u) * b[0] + u * u * p2[0],
                (1 - u) * (1 - u) * p1[1] + 2 * u * (1 - u) * b[1] + u * u * p2[1],
            ]);
        }
    }
    out.push(points[points.length - 1]);
    return out;
}

/**
 * Four landing legs at the drive end: a strut and a brace to each knee, a lower leg to a footpad at foot.
 * @param {Builder} b
 * @param {{hip: number[], brace: number[], knee: number[], foot: number[]}} leg radius and z of each joint
 * @param {number} thickness
 */
export function legs(b, leg, thickness) {
    for (let k = 0; k < 4; k++) {
        const angle = (k / 4) * Math.PI * 2 + Math.PI / 4;
        const at = (/** @type {number[]} */ [r, z]) => [Math.cos(angle) * r, Math.sin(angle) * r, z];
        b.tube(at(leg.hip), at(leg.knee), thickness, MATERIAL.metal);
        b.tube(at(leg.brace), at(leg.knee), thickness * 0.7, MATERIAL.dark);
        b.tube(at(leg.knee), at([leg.foot[0], leg.foot[1] + 0.35]), thickness * 0.8, MATERIAL.metal);
        const pad = thickness * 4;
        b.lathe(
            rounded(
                [
                    [1e-3, leg.foot[1]],
                    [pad, leg.foot[1]],
                    [pad, leg.foot[1] + 0.2],
                    [pad * 0.4, leg.foot[1] + 0.45],
                ],
                0.08,
            ),
            MATERIAL.dark,
            [Math.cos(angle) * leg.foot[0], Math.sin(angle) * leg.foot[0]],
            true,
        );
    }
}

/**
 * Four RCS quads around the hull at z: a rounded pod with nozzles pointing fore, aft and both ways round.
 * @param {Builder} b
 * @param {number} r
 * @param {number} z
 * @param {number} size
 * @param {number} [offset] angle of the first quad
 */
export function rcsQuads(b, r, z, size, offset = 0) {
    for (let k = 0; k < 4; k++) {
        const angle = offset + (k / 4) * Math.PI * 2;
        const out = [Math.cos(angle), Math.sin(angle)];
        const side = [-Math.sin(angle), Math.cos(angle)];
        const c = [out[0] * (r + size * 0.4), out[1] * (r + size * 0.4), z];
        b.roundedBox(c, [size, size, size], size * 0.25, angle, MATERIAL.dark);
        for (const [dx, dy, dz] of [
            [side[0], side[1], 0],
            [-side[0], -side[1], 0],
            [0, 0, 1],
            [0, 0, -1],
        ]) {
            const from = [c[0] + dx * size * 0.5, c[1] + dy * size * 0.5, c[2] + dz * size * 0.5];
            const to = [from[0] + dx * size * 0.3, from[1] + dy * size * 0.3, from[2] + dz * size * 0.3];
            b.tube(from, to, size * 0.12, MATERIAL.metal);
        }
    }
}

/**
 * A row of lit ports around a pressure hull at z, over the arc given (rad), facing outward.
 * @param {Builder} b
 * @param {number} r
 * @param {number} z
 * @param {number} count
 * @param {number} from
 * @param {number} to
 */
export function ports(b, r, z, count, from, to) {
    for (let k = 0; k < count; k++) {
        const angle = from + ((k + 0.5) / count) * (to - from);
        b.panel(angle, r, z, 0.45, 0.3, MATERIAL.port);
    }
}

/**
 * A box from its centre, three unit axes and half-sizes along them, each face wound counter-clockwise from outside.
 * @param {Builder} b
 * @param {number[]} centre
 * @param {number[][]} axes
 * @param {number[]} half
 * @param {number} material
 */
export function orientedBox(b, centre, axes, half, material) {
    const corner = (/** @type {number} */ su, /** @type {number} */ sv, /** @type {number} */ sw) =>
        centre.map((c, k) => c + axes[0][k] * su * half[0] + axes[1][k] * sv * half[1] + axes[2][k] * sw * half[2]);
    for (const [a, sign] of [
        [0, 1],
        [0, -1],
        [1, 1],
        [1, -1],
        [2, 1],
        [2, -1],
    ]) {
        const [p, q] = [(a + 1) % 3, (a + 2) % 3];
        /** @type {number[][]} */
        const corners = [];
        for (const [u, v] of [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
        ]) {
            const s = [0, 0, 0];
            s[a] = sign;
            s[p] = u * sign;
            s[q] = v;
            corners.push(corner(s[0], s[1], s[2]));
        }
        b.plate(corners, material);
    }
}

/** Accumulates triangles with flat or smooth normals and per-vertex material. */
export function builder() {
    /** @type {number[]} */
    const positions = [];
    /** @type {number[]} */
    const normals = [];
    /** @type {number[]} */
    const materials = [];
    /** Per vertex: the radius of the tube it belongs to, or 0. The shader widens thin wires to a pixel. */
    /** @type {number[]} */
    const wires = [];
    /** @type {number[]} */
    const indices = [];

    /**
     * @param {number[]} p
     * @param {number[]} n
     * @param {number} material
     * @param {number} [wire]
     */
    const vertex = (p, n, material, wire = 0) => {
        positions.push(p[0], p[1], p[2]);
        const l = Math.hypot(n[0], n[1], n[2]) || 1;
        normals.push(n[0] / l, n[1] / l, n[2] / l);
        materials.push(material);
        wires.push(wire);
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
         * @param {number[]} [centre] x, y of the axis
         */
        lathe(profile, material, centre = [0, 0], smooth = false) {
            // Outward normal of each profile segment; smooth shading averages them at shared points.
            const slopes = [];
            for (let i = 0; i + 1 < profile.length; i++) {
                const [r0, z0] = profile[i];
                const [r1, z1] = profile[i + 1];
                const l = Math.hypot(z1 - z0, r1 - r0) || 1;
                slopes.push([(z1 - z0) / l, -(r1 - r0) / l]);
            }
            for (let s = 0; s + 1 < profile.length; s++) {
                const [r0, z0] = profile[s];
                const [r1, z1] = profile[s + 1];
                const n0 = smooth && s > 0 ? [(slopes[s - 1][0] + slopes[s][0]) / 2, (slopes[s - 1][1] + slopes[s][1]) / 2] : slopes[s];
                const n1 =
                    smooth && s + 1 < slopes.length
                        ? [(slopes[s][0] + slopes[s + 1][0]) / 2, (slopes[s][1] + slopes[s + 1][1]) / 2]
                        : slopes[s];
                const start = positions.length / 3;
                for (let k = 0; k <= SEGMENTS; k++) {
                    const a = (k / SEGMENTS) * Math.PI * 2;
                    const c = Math.cos(a);
                    const sn = Math.sin(a);
                    vertex([centre[0] + r0 * c, centre[1] + r0 * sn, z0], [n0[0] * c, n0[0] * sn, n0[1]], material);
                    vertex([centre[0] + r1 * c, centre[1] + r1 * sn, z1], [n1[0] * c, n1[0] * sn, n1[1]], material);
                }
                for (let k = 0; k < SEGMENTS; k++) {
                    const i = start + k * 2;
                    indices.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
                }
            }
        },
        /**
         * A ring of round tube about the z axis: radius r to the tube's centre, tube radius t, at height z.
         * @param {number} r
         * @param {number} t
         * @param {number} z
         * @param {number} material
         */
        torus(r, t, z, material) {
            const profile = [];
            for (let k = 0; k <= 12; k++) {
                const a = -Math.PI / 2 + (k / 12) * Math.PI * 2;
                profile.push([r + t * Math.cos(a), z + t * Math.sin(a)]);
            }
            this.lathe(profile, material, [0, 0], true);
        },
        /**
         * A round tube from a to b, smooth shaded.
         * @param {number[]} a
         * @param {number[]} b
         * @param {number} radius
         * @param {number} material
         */
        tube(a, b, radius, material) {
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
            const sides = 12;
            const start = positions.length / 3;
            for (let k = 0; k <= sides; k++) {
                const t = (k / sides) * Math.PI * 2;
                const n = u.map((x, i) => x * Math.cos(t) + v[i] * Math.sin(t));
                vertex(
                    a.map((x, i) => x + n[i] * radius),
                    n,
                    material,
                    radius,
                );
                vertex(
                    b.map((x, i) => x + n[i] * radius),
                    n,
                    material,
                    radius,
                );
            }
            for (let k = 0; k < sides; k++) {
                const i = start + k * 2;
                indices.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
            }
        },
        /**
         * An open square truss along z from z0 to z1: four longerons at +-half, a frame and a diagonal per face per bay.
         * @param {number} z0
         * @param {number} z1
         * @param {number} half
         * @param {number} rod
         * @param {number} bays
         * @param {number} material
         */
        truss(z0, z1, half, rod, bays, material) {
            const corners = [
                [half, half],
                [-half, half],
                [-half, -half],
                [half, -half],
            ];
            for (const [x, y] of corners) {
                this.tube([x, y, z0], [x, y, z1], rod, material);
            }
            for (let k = 0; k <= bays; k++) {
                const z = z0 + ((z1 - z0) * k) / bays;
                const next = z0 + ((z1 - z0) * (k + 1)) / bays;
                for (let c = 0; c < 4; c++) {
                    const [x0, y0] = corners[c];
                    const [x1, y1] = corners[(c + 1) % 4];
                    this.tube([x0, y0, z], [x1, y1, z], rod * 0.7, material);
                    if (k < bays) {
                        const flip = (k + c) % 2 === 0;
                        this.tube([x0, y0, flip ? z : next], [x1, y1, flip ? next : z], rod * 0.6, material);
                    }
                }
            }
        },
        /**
         * A box with rounded edges and corners, at centre with size [x, y, z], turned about z by angle.
         * @param {number[]} centre
         * @param {number[]} size
         * @param {number} radius of the rounding
         * @param {number} angle
         * @param {number} material
         */
        roundedBox(centre, size, radius, angle, material) {
            const half = size.map((x) => x / 2);
            const r = Math.min(radius, ...half);
            const inner = half.map((h) => h - r);
            // Samples bunch toward the edges so the rounding gets most of the vertices.
            const axis = (/** @type {number} */ h, /** @type {number} */ i) =>
                [-1, -0.97, -0.88, -0.7, 0.7, 0.88, 0.97, 1].map((t) =>
                    Math.abs(t) === 1 ? t * h : Math.sign(t) * (i + ((Math.abs(t) - 0.7) / 0.3) * (h - i)),
                );
            const c = Math.cos(angle);
            const s = Math.sin(angle);
            const place = (/** @type {number[]} */ p) => {
                const q = p.map((x, k) => Math.max(-inner[k], Math.min(inner[k], x)));
                const n = normalize(p.map((x, k) => x - q[k]));
                const at = q.map((x, k) => x + n[k] * r);
                return {
                    position: [centre[0] + at[0] * c - at[1] * s, centre[1] + at[0] * s + at[1] * c, centre[2] + at[2]],
                    normal: [n[0] * c - n[1] * s, n[0] * s + n[1] * c, n[2]],
                };
            };
            for (let f = 0; f < 6; f++) {
                const k = f >> 1;
                const sign = f % 2 ? -1 : 1;
                const [ua, va] = [(k + 1) % 3, (k + 2) % 3];
                const us = axis(half[ua], inner[ua]);
                const vs = axis(half[va], inner[va]);
                const start = positions.length / 3;
                for (const u of us) {
                    for (const v of vs) {
                        const p = [0, 0, 0];
                        p[k] = sign * half[k];
                        p[ua] = u;
                        p[va] = v;
                        const {position, normal} = place(p);
                        vertex(position, normal, material);
                    }
                }
                const n = vs.length;
                for (let i = 0; i + 1 < us.length; i++) {
                    for (let j = 0; j + 1 < n; j++) {
                        const a = start + i * n + j;
                        if (sign > 0) {
                            indices.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
                        } else {
                            indices.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
                        }
                    }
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
         * A flat quad through four corners, counter-clockwise seen from its front.
         * @param {number[][]} corners
         * @param {number} material
         */
        plate(corners, material) {
            quad(corners, material);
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
                wires: Float32Array.from(wires),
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
