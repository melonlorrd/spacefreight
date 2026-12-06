// Procedural asteroid shapes. One radial function, r(direction), defines the surface. The render mesh, contact
// tests and the mascon gravity model are all built from it, so what you see, what you land on and what pulls you
// agree. Shapes are star-shaped about the centre of mass, which holds for every form generated here.

import {fbm, hash3} from './noise.js';

/**
 * @typedef {import('../types.js').Vec3} Vec3
 * @typedef {import('../types.js').Shape} Shape
 * @typedef {import('./shipgen.js').Mesh} Mesh
 */

/** Icosphere subdivisions for the render mesh: 10,242 vertices. */
const MESH_LEVEL = 5;
/** Mascon grid cells per axis across the bounding box. */
const MASCON_GRID = 7;

/** @type {WeakMap<Shape, ReturnType<typeof build>>} */
const CACHE = new WeakMap();

/**
 * The surface, mesh and mass model of a shape, built once and cached.
 * @param {Shape} shape
 */
export function shapeModel(shape) {
    let model = CACHE.get(shape);
    if (!model) {
        model = build(shape);
        CACHE.set(shape, model);
    }
    return model;
}

/**
 * @param {Shape} shape
 */
function build(shape) {
    const [a, b, c] = shape.extent;
    const planes = shape.form === 'monolith' ? facetPlanes(shape) : [];
    const mean = Math.cbrt(a * b * c);
    /**
     * Surface radius along a unit direction in the body frame, m.
     * @param {Vec3} d
     */
    const radiusAt = (d) => {
        let r = shape.form === 'binary' ? binaryRadius(shape.extent, d) : ellipsoidRadius(shape.extent, d);
        for (const plane of planes) {
            const along = d[0] * plane[0] + d[1] * plane[1] + d[2] * plane[2];
            if (along > 1e-3) {
                r = Math.min(r, plane[3] / along);
            }
        }
        return r * (1 + relief(shape, d));
    };
    let bounding = 0;
    const mesh = icosphere(MESH_LEVEL, (d) => {
        const r = radiusAt(d);
        bounding = Math.max(bounding, r);
        return r;
    });
    const mascons = massConcentrations(radiusAt, bounding);
    return {radiusAt, mesh, mascons, boundingRadius: bounding, meanRadius: mean};
}

/**
 * Height of the surface above a point in the body frame, approximately: its distance from the centre minus the
 * surface radius in its direction. Negative inside.
 * @param {Shape} shape
 * @param {Vec3} p
 */
export function heightAbove(shape, p) {
    const length = Math.hypot(p[0], p[1], p[2]);
    if (length === 0) {
        return -shapeModel(shape).meanRadius;
    }
    return length - shapeModel(shape).radiusAt([p[0] / length, p[1] / length, p[2] / length]);
}

/**
 * Outward surface normal at the surface point in direction d, from the radial function's slope.
 * @param {Shape} shape
 * @param {Vec3} d unit direction
 */
export function surfaceNormal(shape, d) {
    const model = shapeModel(shape);
    const e = 0.01;
    const helper = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const t = unit(cross(helper, d));
    const s = cross(d, t);
    const point = (/** @type {Vec3} */ dir) => {
        const u = unit(dir);
        const r = model.radiusAt(u);
        return u.map((x) => x * r);
    };
    const p0 = point(d);
    const pt = point(d.map((x, k) => x + t[k] * e));
    const ps = point(d.map((x, k) => x + s[k] * e));
    const n = unit(
        cross(
            pt.map((x, k) => x - p0[k]),
            ps.map((x, k) => x - p0[k]),
        ),
    );
    return n[0] * d[0] + n[1] * d[1] + n[2] * d[2] < 0 ? n.map((x) => -x) : n;
}

/**
 * Gravitational acceleration at p (body frame) from a body of total GM mu, summed over its mascons, written to out.
 * Each mascon is softened by the grid spacing, so a point near the surface sees a smooth, lumpy field.
 * @param {Shape} shape
 * @param {number} mu
 * @param {Vec3} p
 * @param {Vec3} out
 */
export function masconAcceleration(shape, mu, p, out) {
    const {points, spacing} = shapeModel(shape).mascons;
    const count = points.length / 3;
    const share = mu / count;
    const soft2 = (spacing * 0.5) ** 2;
    let ax = 0;
    let ay = 0;
    let az = 0;
    for (let i = 0; i < count; i++) {
        const dx = points[3 * i] - p[0];
        const dy = points[3 * i + 1] - p[1];
        const dz = points[3 * i + 2] - p[2];
        const d2 = dx * dx + dy * dy + dz * dz + soft2;
        const k = share / (d2 * Math.sqrt(d2));
        ax += k * dx;
        ay += k * dy;
        az += k * dz;
    }
    out[0] = ax;
    out[1] = ay;
    out[2] = az;
    return out;
}

/**
 * Radius of a triaxial ellipsoid with semi-axes extent along a unit direction.
 * @param {Vec3} extent
 * @param {Vec3} d
 */
export function ellipsoidRadius(extent, d) {
    return 1 / Math.sqrt((d[0] / extent[0]) ** 2 + (d[1] / extent[1]) ** 2 + (d[2] / extent[2]) ** 2);
}

/**
 * A contact binary: two overlapping lobes along x, the larger 60% of the length. The radius is the farther exit of a
 * ray from the neck through either lobe.
 * @param {Vec3} extent
 * @param {Vec3} d
 */
function binaryRadius(extent, d) {
    const [a, b, c] = extent;
    const lobes = [
        {centre: -0.4 * a, axes: [0.62 * a, 0.95 * b, 0.95 * c]},
        {centre: 0.45 * a, axes: [0.55 * a, 0.78 * b, 0.78 * c]},
    ];
    let best = 0;
    for (const lobe of lobes) {
        // Ray o + t d from the origin against an ellipsoid centred at (centre, 0, 0); the origin is inside both.
        const [ax, by, cz] = lobe.axes;
        const ox = -lobe.centre / ax;
        const dx = d[0] / ax;
        const dy = d[1] / by;
        const dz = d[2] / cz;
        const qa = dx * dx + dy * dy + dz * dz;
        const qb = 2 * ox * dx;
        const qc = ox * ox - 1;
        const disc = qb * qb - 4 * qa * qc;
        if (disc > 0) {
            best = Math.max(best, (-qb + Math.sqrt(disc)) / (2 * qa));
        }
    }
    return best;
}

/**
 * Fractional surface relief in a direction: craters at three scales, boulder bumps on rubble, a fine fbm, and the
 * equatorial ridge of a fast-spinning rubble pile.
 * @param {Shape} shape
 * @param {Vec3} d
 */
function relief(shape, d) {
    const seed = shape.seed;
    let h = fbm(d[0] * 2.5, d[1] * 2.5, d[2] * 2.5, seed, 4) * (shape.form === 'spheroid' ? 0.015 : 0.06);
    const scales = shape.form === 'spheroid' ? [5, 11] : [3, 6.5, 14];
    for (const [k, scale] of scales.entries()) {
        h += craters(d[0] * scale, d[1] * scale, d[2] * scale, seed + 17 * (k + 1)) * (0.12 / scale) * 3;
    }
    if (shape.form === 'rubble') {
        h += boulders(d[0] * 9, d[1] * 9, d[2] * 9, seed + 5) * 0.025;
        if (shape.topShaped) {
            h += 0.07 * Math.exp(-((d[2] / 0.16) ** 2));
        }
    }
    return Math.max(-0.25, Math.min(0.2, h));
}

/**
 * Crater field height at p: per unit cell perhaps one crater with a bowl and a raised rim.
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {number} seed
 */
function craters(x, y, z, seed) {
    const bx = Math.floor(x - 0.5);
    const by = Math.floor(y - 0.5);
    const bz = Math.floor(z - 0.5);
    let h = 0;
    for (let k = 0; k < 8; k++) {
        const cx = bx + (k & 1);
        const cy = by + ((k >> 1) & 1);
        const cz = bz + ((k >> 2) & 1);
        if (hash3(cx, cy, cz, seed) > 0.5) {
            continue;
        }
        const ox = cx + 0.25 + 0.5 * hash3(cx, cy, cz, seed + 7);
        const oy = cy + 0.25 + 0.5 * hash3(cx, cy, cz, seed + 8);
        const oz = cz + 0.25 + 0.5 * hash3(cx, cy, cz, seed + 9);
        const radius = 0.12 + 0.33 * hash3(cx, cy, cz, seed + 3) ** 2;
        const dist = Math.hypot(x - ox, y - oy, z - oz) / radius;
        if (dist < 1.6) {
            const bowl = dist < 1 ? (dist * dist - 1) * 0.55 : 0;
            const rim = Math.exp(-(((dist - 1) / 0.22) ** 2)) * 0.22;
            h += (bowl + rim) * radius;
        }
    }
    return h;
}

/**
 * Rounded bumps: the boulders of a rubble pile.
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {number} seed
 */
function boulders(x, y, z, seed) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    let h = 0;
    for (let dz = -1; dz <= 1; dz++) {
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                const cx = ix + dx;
                const cy = iy + dy;
                const cz = iz + dz;
                const px = cx + hash3(cx, cy, cz, seed);
                const py = cy + hash3(cx, cy, cz, seed + 1);
                const pz = cz + hash3(cx, cy, cz, seed + 2);
                const size = 0.2 + 0.35 * hash3(cx, cy, cz, seed + 3);
                const dist = Math.hypot(x - px, y - py, z - pz);
                if (dist < size) {
                    h = Math.max(h, Math.sqrt(1 - (dist / size) ** 2) * size);
                }
            }
        }
    }
    return h;
}

/**
 * Cutting planes for a faceted monolith: unit normal and distance, between 70% and 95% of the extent that way.
 * @param {Shape} shape
 */
function facetPlanes(shape) {
    const planes = [];
    for (let i = 0; i < 9; i++) {
        const u = hash3(i, 1, 0, shape.seed) * 2 - 1;
        const phi = hash3(i, 2, 0, shape.seed) * 2 * Math.PI;
        const s = Math.sqrt(1 - u * u);
        const n = [s * Math.cos(phi), s * Math.sin(phi), u];
        const reach = ellipsoidRadius(shape.extent, n) * (0.7 + 0.25 * hash3(i, 3, 0, shape.seed));
        planes.push([n[0], n[1], n[2], reach]);
    }
    return planes;
}

/**
 * Interior sample points on a grid, the shape's mass spread evenly across them.
 * @param {(d: Vec3) => number} radiusAt
 * @param {number} bounding
 */
function massConcentrations(radiusAt, bounding) {
    const points = [];
    const spacing = (2 * bounding) / MASCON_GRID;
    for (let i = 0; i < MASCON_GRID; i++) {
        for (let j = 0; j < MASCON_GRID; j++) {
            for (let k = 0; k < MASCON_GRID; k++) {
                const p = [-bounding + (i + 0.5) * spacing, -bounding + (j + 0.5) * spacing, -bounding + (k + 0.5) * spacing];
                const length = Math.hypot(p[0], p[1], p[2]);
                if (length < 1e-9 || length < radiusAt([p[0] / length, p[1] / length, p[2] / length])) {
                    points.push(...p);
                }
            }
        }
    }
    // A shape thinner than the grid still has its mass somewhere: at the centre.
    if (points.length === 0) {
        points.push(0, 0, 0);
    }
    // Shift so the mascons' centre of mass is the origin, as the orbit assumes.
    const count = points.length / 3;
    const mean = [0, 1, 2].map((k) => points.filter((_, i) => i % 3 === k).reduce((s, x) => s + x, 0) / count);
    for (let i = 0; i < points.length; i++) {
        points[i] -= mean[i % 3];
    }
    return {points: Float64Array.from(points), spacing};
}

/**
 * A subdivided icosahedron with every vertex pushed out to the radial function, and smooth normals.
 * @param {number} level
 * @param {(d: Vec3) => number} radius
 * @returns {Mesh}
 */
function icosphere(level, radius) {
    const t = (1 + Math.sqrt(5)) / 2;
    /** @type {Vec3[]} */
    const vertices = [
        [-1, t, 0],
        [1, t, 0],
        [-1, -t, 0],
        [1, -t, 0],
        [0, -1, t],
        [0, 1, t],
        [0, -1, -t],
        [0, 1, -t],
        [t, 0, -1],
        [t, 0, 1],
        [-t, 0, -1],
        [-t, 0, 1],
    ].map(unit);
    let faces = [
        [0, 11, 5],
        [0, 5, 1],
        [0, 1, 7],
        [0, 7, 10],
        [0, 10, 11],
        [1, 5, 9],
        [5, 11, 4],
        [11, 10, 2],
        [10, 7, 6],
        [7, 1, 8],
        [3, 9, 4],
        [3, 4, 2],
        [3, 2, 6],
        [3, 6, 8],
        [3, 8, 9],
        [4, 9, 5],
        [2, 4, 11],
        [6, 2, 10],
        [8, 6, 7],
        [9, 8, 1],
    ];
    for (let l = 0; l < level; l++) {
        /** @type {Map<string, number>} */
        const midpoints = new Map();
        const next = [];
        const mid = (/** @type {number} */ i, /** @type {number} */ j) => {
            const key = i < j ? `${i},${j}` : `${j},${i}`;
            let m = midpoints.get(key);
            if (m === undefined) {
                m = vertices.length;
                vertices.push(unit(vertices[i].map((x, k) => (x + vertices[j][k]) / 2)));
                midpoints.set(key, m);
            }
            return m;
        };
        for (const [a, b, c] of faces) {
            const ab = mid(a, b);
            const bc = mid(b, c);
            const ca = mid(c, a);
            next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
        }
        faces = next;
    }
    const positions = new Float32Array(vertices.length * 3);
    for (const [i, d] of vertices.entries()) {
        const r = radius(d);
        positions.set([d[0] * r, d[1] * r, d[2] * r], i * 3);
    }
    const normals = new Float32Array(vertices.length * 3);
    for (const [a, b, c] of faces) {
        const pa = positions.subarray(a * 3, a * 3 + 3);
        const pb = positions.subarray(b * 3, b * 3 + 3);
        const pc = positions.subarray(c * 3, c * 3 + 3);
        const n = cross([pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]], [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]]);
        for (const v of [a, b, c]) {
            normals[v * 3] += n[0];
            normals[v * 3 + 1] += n[1];
            normals[v * 3 + 2] += n[2];
        }
    }
    for (let i = 0; i < vertices.length; i++) {
        const n = unit([normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]]);
        normals.set(n, i * 3);
    }
    return {
        positions,
        normals,
        materials: new Float32Array(vertices.length),
        wires: new Float32Array(vertices.length),
        indices: Uint32Array.from(faces.flat()),
    };
}

/**
 * @param {Vec3} a
 * @param {Vec3} b
 * @returns {Vec3}
 */
function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/**
 * @param {Vec3} v
 * @returns {Vec3}
 */
function unit(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
}
