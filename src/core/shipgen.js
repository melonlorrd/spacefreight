// Procedural ship geometry: a tall ship built from lathed sections, radiator fins, RCS quads and landing legs.
// Body frame: +z is the nose and the thrust direction, so decks stack along z. Units are metres.

/**
 * @typedef {{positions: Float32Array<ArrayBuffer>, normals: Float32Array<ArrayBuffer>, materials: Float32Array<ArrayBuffer>,
 *   indices: Uint32Array<ArrayBuffer>}} Mesh
 */

/** Material ids, read by the ship shader. */
export const MATERIAL = {hull: 0, dark: 1, metal: 2, radiator: 3, port: 4, livery: 5, screen: 6};
/** Added to a material id for surfaces inside the cabin, which the cabin lamps light. */
export const INTERIOR = 8;

const SEGMENTS = 48;

/**
 * The hull of a ship class, with any upgrades that show.
 * @param {import('../types.js').ShipClassId} classId
 * @param {string[]} [upgrades]
 * @returns {Mesh}
 */
export function shipMesh(classId, upgrades = []) {
    const base = classId === 'tug' ? tugMesh() : classId === 'hauler' ? haulerMesh() : torchShipMesh();
    if (upgrades.length === 0) {
        return base;
    }
    return merge(base, upgradeParts(classId, upgrades));
}

/**
 * Upgrades that show on the hull: cargo pods, extra radiator panels and external tanks.
 * @param {import('../types.js').ShipClassId} classId
 * @param {string[]} upgrades
 * @returns {Mesh}
 */
function upgradeParts(classId, upgrades) {
    const b = builder();
    const length = classId === 'tug' ? 30 : classId === 'hauler' ? 120 : 70;
    const radius = classId === 'tug' ? 4 : classId === 'hauler' ? 3 : 5;
    if (upgrades.includes('pods')) {
        for (let k = 0; k < 4; k++) {
            const angle = (k / 4) * Math.PI * 2 + Math.PI / 4;
            b.box(
                [Math.cos(angle) * (radius + 1.6), Math.sin(angle) * (radius + 1.6), -length * 0.05],
                [2.6, 2.6, length * 0.16],
                angle,
                MATERIAL.livery,
            );
        }
    }
    if (upgrades.includes('radiators')) {
        for (let k = 0; k < 2; k++) {
            b.fin(k * Math.PI, radius, radius + length * 0.18, -length * 0.3, -length * 0.08, 0.1, MATERIAL.radiator);
        }
    }
    if (upgrades.includes('tanks')) {
        for (let k = 0; k < 3; k++) {
            const angle = (k / 3) * Math.PI * 2 + 0.5;
            b.lathe(sphereProfile(radius * 0.45, -length * 0.15), MATERIAL.metal, [
                Math.cos(angle) * radius * 1.3,
                Math.sin(angle) * radius * 1.3,
            ]);
        }
    }
    return b.build();
}

/**
 * Two meshes as one.
 * @param {Mesh} a
 * @param {Mesh} b
 * @returns {Mesh}
 */
function merge(a, b) {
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
        indices,
    };
}

/**
 * A station: a spin-gravity ring on spokes around a despun hub along z, docking arms at the hub's ends, radiator
 * panels and tanks. ringRadius sets its size, m.
 * @param {number} ringRadius
 * @returns {Mesh}
 */
export function stationMesh(ringRadius) {
    const b = builder();
    const tube = ringRadius * 0.09;
    const circle = [];
    for (let k = 0; k <= 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        circle.push([ringRadius + tube * Math.cos(a), tube * 1.4 * Math.sin(a)]);
    }
    b.lathe(circle, MATERIAL.hull);
    const hub = ringRadius * 0.12;
    b.lathe(
        [
            [0.01, -ringRadius * 0.5],
            [hub * 0.6, -ringRadius * 0.48],
            [hub, -ringRadius * 0.42],
            [hub, ringRadius * 0.42],
            [hub * 0.6, ringRadius * 0.48],
            [0.01, ringRadius * 0.5],
        ],
        MATERIAL.metal,
    );
    for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        b.strut(
            [Math.cos(a) * hub, Math.sin(a) * hub, 0],
            [Math.cos(a) * (ringRadius - tube), Math.sin(a) * (ringRadius - tube), 0],
            tube * 0.5,
            MATERIAL.metal,
        );
    }
    for (const end of [-1, 1]) {
        for (let k = 0; k < 3; k++) {
            const a = (k / 3) * Math.PI * 2;
            b.strut(
                [0, 0, end * ringRadius * 0.5],
                [Math.cos(a) * hub * 1.8, Math.sin(a) * hub * 1.8, end * ringRadius * 0.72],
                hub * 0.18,
                MATERIAL.dark,
            );
        }
        b.fin(end > 0 ? 0 : Math.PI, hub, hub + ringRadius * 0.6, end * ringRadius * 0.22, end * ringRadius * 0.4, 0.4, MATERIAL.radiator);
        b.lathe(sphereProfile(hub * 0.7, end * ringRadius * 0.3), MATERIAL.metal, [hub * 1.6, 0]);
    }
    for (let k = 0; k < 24; k++) {
        b.panel((k / 24) * Math.PI * 2, ringRadius + tube + 0.05, 0, tube * 0.6, tube * 0.3, MATERIAL.port);
    }
    return b.build();
}

/**
 * A sphere's lathe profile, from the south pole up, centred at z.
 * @param {number} radius
 * @param {number} z
 */
function sphereProfile(radius, z) {
    const points = [];
    for (let k = 0; k <= 12; k++) {
        const a = -Math.PI / 2 + (k / 12) * Math.PI;
        points.push([Math.max(1e-3, radius * Math.cos(a)), z + radius * Math.sin(a)]);
    }
    return points;
}

/**
 * The prospector tug, about 30 m: four spherical propellant tanks around a truss, a bell engine, a squat crew can
 * and long landing legs for rough rock.
 * @returns {Mesh}
 */
export function tugMesh() {
    const b = builder();
    b.lathe(
        [
            [0.5, -15],
            [3.2, -14.6],
            [3.0, -13],
            [1.6, -10.5],
            [1.2, -9.5],
        ],
        MATERIAL.dark,
    );
    b.lathe(
        [
            [1.2, -9.5],
            [2.4, -9.3],
            [2.4, -7.6],
            [1.8, -7.4],
        ],
        MATERIAL.metal,
    );
    b.lathe(
        [
            [1.4, -7.4],
            [1.4, 6],
        ],
        MATERIAL.metal,
    );
    for (let k = 0; k < 4; k++) {
        const angle = (k / 4) * Math.PI * 2 + Math.PI / 4;
        b.lathe(sphereProfile(2.6, -2.5), MATERIAL.hull, [Math.cos(angle) * 3.3, Math.sin(angle) * 3.3]);
        b.strut([0, 0, -2.5], [Math.cos(angle) * 3.3, Math.sin(angle) * 3.3, -2.5], 0.3, MATERIAL.metal);
    }
    b.lathe(
        [
            [1.4, 6],
            [3.2, 6.6],
            [3.2, 11],
            [2.6, 13.2],
            [1.2, 14.6],
            [0.3, 15],
        ],
        MATERIAL.hull,
    );
    b.lathe(
        [
            [3.22, 8],
            [3.24, 8.1],
            [3.24, 9.3],
            [3.22, 9.4],
        ],
        MATERIAL.livery,
    );
    for (let k = 0; k < 6; k++) {
        b.panel((k / 6) * Math.PI * 2, 3.22, 10.4, 0.5, 0.3, MATERIAL.port);
    }
    for (let k = 0; k < 4; k++) {
        const angle = (k / 4) * Math.PI * 2;
        b.box([Math.cos(angle) * 3.1, Math.sin(angle) * 3.1, 12], [0.7, 0.7, 0.9], angle, MATERIAL.dark);
        b.box([Math.cos(angle) * 1.6, Math.sin(angle) * 1.6, -6], [0.6, 0.6, 0.8], angle, MATERIAL.dark);
        b.strut(
            [Math.cos(angle) * 1.4, Math.sin(angle) * 1.4, -7],
            [Math.cos(angle) * 6.5, Math.sin(angle) * 6.5, -15.5],
            0.28,
            MATERIAL.metal,
        );
        b.box([Math.cos(angle) * 6.5, Math.sin(angle) * 6.5, -15.6], [1.4, 1.4, 0.25], angle, MATERIAL.dark);
    }
    return b.build();
}

/**
 * The bulk hauler, about 120 m: a long truss spine with an ion thruster cluster and shadow-shielded reactor at the
 * stern, two great radiator wings, a stack of cargo containers amidships and a crew module at the bow.
 * @returns {Mesh}
 */
export function haulerMesh() {
    const b = builder();
    for (let k = 0; k < 7; k++) {
        const angle = (k / 7) * Math.PI * 2;
        const centre = k === 6 ? [0, 0] : [Math.cos(angle) * 1.7, Math.sin(angle) * 1.7];
        b.lathe(
            [
                [0.15, -60],
                [0.75, -59.6],
                [0.8, -58.2],
                [0.7, -57.8],
            ],
            MATERIAL.dark,
            centre,
        );
    }
    b.lathe(
        [
            [0.4, -57.8],
            [3.0, -57.4],
            [3.0, -54],
            [1.2, -53.6],
        ],
        MATERIAL.metal,
    );
    b.lathe(
        [
            [1.2, -53.6],
            [2.4, -53.2],
            [2.4, -46],
            [1.0, -45.6],
        ],
        MATERIAL.dark,
    );
    b.lathe(
        [
            [1.0, -45.6],
            [3.4, -45.2],
            [3.4, -44],
            [0.7, -43.6],
        ],
        MATERIAL.metal,
    );
    for (let k = 0; k < 3; k++) {
        const angle = (k / 3) * Math.PI * 2;
        b.strut(
            [Math.cos(angle) * 0.9, Math.sin(angle) * 0.9, -43.6],
            [Math.cos(angle) * 0.9, Math.sin(angle) * 0.9, 44],
            0.25,
            MATERIAL.metal,
        );
    }
    for (let z = -40; z < 44; z += 6) {
        b.lathe(
            [
                [1.1, z],
                [1.1, z + 0.3],
            ],
            MATERIAL.metal,
        );
    }
    b.fin(0, 1.2, 26, -40, -6, 0.1, MATERIAL.radiator);
    b.fin(Math.PI, 1.2, 26, -40, -6, 0.1, MATERIAL.radiator);
    for (let row = 0; row < 3; row++) {
        for (let k = 0; k < 4; k++) {
            const angle = (k / 4) * Math.PI * 2 + Math.PI / 4;
            const livery = (row + k) % 3 === 0;
            b.box(
                [Math.cos(angle) * 2.3, Math.sin(angle) * 2.3, 2 + row * 8.4],
                [2.4, 2.4, 8],
                angle,
                livery ? MATERIAL.livery : MATERIAL.hull,
            );
        }
    }
    b.lathe(
        [
            [0.9, 44],
            [2.9, 44.6],
            [2.9, 55.5],
            [2.2, 58],
            [0.8, 59.6],
            [0.2, 60],
        ],
        MATERIAL.hull,
    );
    for (let k = 0; k < 8; k++) {
        b.panel((k / 8) * Math.PI * 2, 2.92, 52, 0.5, 0.3, MATERIAL.port);
    }
    for (let k = 0; k < 4; k++) {
        const angle = (k / 4) * Math.PI * 2;
        b.box([Math.cos(angle) * 2.8, Math.sin(angle) * 2.8, 56], [0.6, 0.6, 0.8], angle, MATERIAL.dark);
        b.box([Math.cos(angle) * 3.2, Math.sin(angle) * 3.2, -50], [0.6, 0.6, 0.8], angle, MATERIAL.dark);
    }
    b.strut([0, 2.9, 50], [0, 7, 54], 0.12, MATERIAL.metal);
    b.lathe(
        [
            [0.01, 53.9],
            [1.6, 54.2],
            [1.7, 54.4],
        ],
        MATERIAL.metal,
        [0, 7],
    );
    return b.build();
}

/**
 * The pilot's surroundings in the nose: canopy struts framing the view, a console below with lit displays and side
 * bulkheads, in body coordinates around the seat at seat (x, y, z).
 * @param {number[]} seat
 * @returns {Mesh}
 */
export function cockpitMesh(seat) {
    const b = builder();
    const [x, y, z] = seat;
    const at = (/** @type {number} */ dx, /** @type {number} */ dy, /** @type {number} */ dz) => [x + dx, y + dy, z + dz];
    const dark = MATERIAL.dark + INTERIOR;
    const metal = MATERIAL.metal + INTERIOR;
    const hull = MATERIAL.hull + INTERIOR;
    const livery = MATERIAL.livery + INTERIOR;
    const screen = MATERIAL.screen + INTERIOR;
    const lamp = MATERIAL.port + INTERIOR;
    // Canopy frame: an arch of struts ahead and above, with a sill and a brow.
    for (const dx of [-1.0, -0.5, 0, 0.5, 1.0]) {
        b.strut(at(dx, -0.35, 1.45), at(dx * 0.85, 0.9, 1.2), 0.08, dark);
        b.strut(at(dx * 0.85, 0.9, 1.2), at(dx * 0.6, 1.22, 0.25), 0.08, dark);
    }
    b.strut(at(-1.15, -0.35, 1.45), at(1.15, -0.35, 1.45), 0.1, dark);
    b.strut(at(-0.95, 0.92, 1.18), at(0.95, 0.92, 1.18), 0.07, dark);
    // Main console: a slanted face with three displays under a glare shield.
    b.box(at(0, -0.95, 1.15), [2.4, 0.5, 0.7], 0, dark);
    const face = [at(1.15, -0.72, 0.8), at(-1.15, -0.72, 0.8), at(-1.15, -0.4, 1.32), at(1.15, -0.4, 1.32)];
    b.plate(face, metal);
    for (const dx of [-0.72, 0, 0.72]) {
        b.plate(
            [at(dx + 0.3, -0.66, 0.9), at(dx - 0.3, -0.66, 0.9), at(dx - 0.3, -0.45, 1.24), at(dx + 0.3, -0.45, 1.24)].map((p) =>
                p.map((c, k) => c + [0, 0.012, -0.008][k]),
            ),
            screen,
        );
    }
    b.box(at(0, -0.33, 1.38), [2.3, 0.06, 0.22], 0, dark);
    for (let k = 0; k < 9; k++) {
        b.box(at(-0.8 + k * 0.2, -0.76, 0.86), [0.05, 0.02, 0.05], 0, k % 3 === 0 ? lamp : dark);
    }
    // Side consoles at the pilot's hands: a sidestick to the right, the throttle to the left (+x is left).
    for (const side of [-1, 1]) {
        b.box(at(side * 0.78, -0.82, 0.3), [0.42, 0.18, 1.0], 0, dark);
        for (let k = 0; k < 4; k++) {
            b.box(at(side * 0.78, -0.72, 0.0 + k * 0.2), [0.3, 0.02, 0.06], 0, k === 1 ? screen : metal);
        }
    }
    b.strut(at(-0.78, -0.72, 0.45), at(-0.76, -0.5, 0.5), 0.05, dark);
    b.box(at(-0.76, -0.47, 0.5), [0.08, 0.1, 0.09], 0, dark);
    b.strut(at(0.78, -0.72, 0.35), at(0.78, -0.58, 0.48), 0.06, dark);
    b.box(at(0.78, -0.56, 0.49), [0.16, 0.06, 0.08], 0, livery);
    // The crash couch: seat pan, leg rest and side bolsters.
    b.box(at(0, -1.0, 0.2), [0.62, 0.16, 0.7], 0, dark);
    b.plate([at(0.3, -0.95, 0.55), at(-0.3, -0.95, 0.55), at(-0.3, -1.05, 1.0), at(0.3, -1.05, 1.0)], hull);
    for (const side of [-1, 1]) {
        b.box(at(side * 0.38, -0.85, 0.15), [0.1, 0.2, 0.8], 0, hull);
    }
    // Floor, overhead panel and ceiling.
    b.box(at(0, -1.25, 0.5), [2.6, 0.08, 3.2], 0, dark);
    b.box(at(0, 1.42, -0.2), [2.6, 0.1, 1.8], 0, metal);
    b.plate([at(0.6, 1.36, 0.0), at(-0.6, 1.36, 0.0), at(-0.6, 1.2, 0.55), at(0.6, 1.2, 0.55)], dark);
    for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 6; c++) {
            b.box(at(-0.45 + c * 0.18, 1.3 - r * 0.08, 0.15 + r * 0.25), [0.04, 0.03, 0.04], 0, (r + c) % 4 === 0 ? lamp : metal);
        }
    }
    // Bulkheads with ribs and handholds.
    for (const side of [-1, 1]) {
        b.box(at(side * 1.35, 0.1, 0.3), [0.15, 2.7, 3.0], 0, hull);
        for (const dz of [-0.8, -0.2, 0.4, 1.0]) {
            b.strut(at(side * 1.25, -1.2, dz), at(side * 1.25, 1.35, dz), 0.07, metal);
        }
        b.strut(at(side * 1.18, 0.55, -0.5), at(side * 1.18, 0.55, 0.9), 0.04, livery);
    }
    return b.build();
}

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
         * @param {number[]} [centre] x, y of the axis
         */
        lathe(profile, material, centre = [0, 0]) {
            for (let s = 0; s + 1 < profile.length; s++) {
                const [r0, z0] = profile[s];
                const [r1, z1] = profile[s + 1];
                const slope = [z1 - z0, -(r1 - r0)];
                const start = positions.length / 3;
                for (let k = 0; k <= SEGMENTS; k++) {
                    const a = (k / SEGMENTS) * Math.PI * 2;
                    const c = Math.cos(a);
                    const sn = Math.sin(a);
                    vertex([centre[0] + r0 * c, centre[1] + r0 * sn, z0], [slope[0] * c, slope[0] * sn, slope[1]], material);
                    vertex([centre[0] + r1 * c, centre[1] + r1 * sn, z1], [slope[0] * c, slope[0] * sn, slope[1]], material);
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
