// Procedural ship geometry: a tall ship built from lathed sections, radiator fins, RCS quads and landing legs.
// Body frame: +z is the nose and the thrust direction, so decks stack along z. Units are metres.

import {SHIP_CLASSES} from './drives.js';

/**
 * @typedef {{positions: Float32Array<ArrayBuffer>, normals: Float32Array<ArrayBuffer>, materials: Float32Array<ArrayBuffer>,
 *   wires: Float32Array<ArrayBuffer>, indices: Uint32Array<ArrayBuffer>}} Mesh
 */

/** Material ids, read by the ship shader. */
export const MATERIAL = {hull: 0, dark: 1, metal: 2, radiator: 3, port: 4, livery: 5, screen: 6, foil: 7};
/** Added to a material id for surfaces inside the cabin, which the cabin lamps light. */
export const INTERIOR = 8;

const SEGMENTS = 72;
/** Each class's hull. */
const HULLS = {tug: tugMesh, hauler: haulerMesh, torch: torchShipMesh, clipper: clipperMesh, runner: runnerMesh, pulse: pulseMesh};

/** Where each class's RCS quads sit: radius and height on the hull, pod size and the first quad's angle. */
const RCS_QUADS = {
    tug: [
        {r: 3.3, z: -6.4, size: 0.5, offset: 0},
        {r: 2.7, z: 10.2, size: 0.45, offset: Math.PI / 4},
    ],
    hauler: [
        {r: 3.2, z: -46.2, size: 0.55, offset: 0},
        {r: 2.85, z: 56.2, size: 0.5, offset: Math.PI / 4},
    ],
    torch: [
        {r: 4.9, z: -20.4, size: 0.65, offset: Math.PI / 4},
        {r: 4.0, z: 27.6, size: 0.55, offset: 0},
    ],
    clipper: [
        {r: 4.8, z: -12.0, size: 0.5, offset: Math.PI / 4},
        {r: 3.2, z: 26.0, size: 0.45, offset: 0},
    ],
    runner: [
        {r: 5.4, z: -8.0, size: 0.6, offset: Math.PI / 4},
        {r: 3.4, z: 40.0, size: 0.5, offset: 0},
    ],
    pulse: [
        {r: 7.2, z: 9.0, size: 0.9, offset: Math.PI / 4},
        {r: 5.2, z: 26.0, size: 0.7, offset: 0},
    ],
};

/** The cabin shell round the pilot's eye, closed all round, m. */
const CABIN_RADIUS = 1.75;
/** Cockpit windows by azimuth (+ is left) and elevation, rad: centre, half-width at the sill and at the head, sill, head. */
const COCKPIT_WINDOWS = [
    ...[-0.84, -0.42, 0, 0.42, 0.84].map((az) => ({az, low: 0.17, high: 0.14, from: -0.14, to: 0.3})),
    {az: -0.2, low: 0.16, high: 0.13, from: 0.5, to: 0.78},
    {az: 0.2, low: 0.16, high: 0.13, from: 0.5, to: 0.78},
    {az: -1.38, low: 0.11, high: 0.11, from: -0.05, to: 0.24},
    {az: 1.38, low: 0.11, high: 0.11, from: -0.05, to: 0.24},
];

/**
 * Whether a direction from the pilot's eye looks out through a window.
 * @param {number} az
 * @param {number} el
 */
function inWindow(az, el) {
    return COCKPIT_WINDOWS.some((w) => {
        if (el < w.from || el > w.to) {
            return false;
        }
        const half = w.low + ((w.high - w.low) * (el - w.from)) / (w.to - w.from);
        return Math.abs(az - w.az) < half;
    });
}

/**
 * A point on a window's edge: u across (0 right, 1 left), v up (0 sill, 1 head), as azimuth and elevation.
 * @param {(typeof COCKPIT_WINDOWS)[number]} w
 * @param {number} u
 * @param {number} v
 */
function windowEdge(w, u, v) {
    const el = w.from + (w.to - w.from) * v;
    const half = w.low + (w.high - w.low) * v;
    return [w.az - half + 2 * half * u, el];
}

/**
 * Every RCS nozzle of a class in the body frame: its mouth and the way its exhaust leaves (unit). Each quad has four:
 * two firing round the hull either way, one fore and one aft.
 * @param {import('../types.js').ShipClassId} classId
 * @returns {{position: number[], exhaust: number[]}[]}
 */
export function rcsNozzles(classId) {
    const out = [];
    for (const quad of RCS_QUADS[classId]) {
        for (let k = 0; k < 4; k++) {
            const angle = quad.offset + (k / 4) * Math.PI * 2;
            const side = [-Math.sin(angle), Math.cos(angle), 0];
            const c = [Math.cos(angle) * (quad.r + quad.size * 0.4), Math.sin(angle) * (quad.r + quad.size * 0.4), quad.z];
            for (const exhaust of [side, side.map((x) => -x), [0, 0, 1], [0, 0, -1]]) {
                out.push({position: c.map((x, i) => x + exhaust[i] * quad.size * 0.8), exhaust});
            }
        }
    }
    return out;
}

/**
 * The nozzles firing for a command, each with a strength from 0 to 1. A nozzle fires when the push it gives (against
 * its exhaust) helps the translation asked for, or turns the ship the way the torque asks.
 * @param {import('../types.js').ShipClassId} classId
 * @param {{torque: number[], translate: number[]}} firing fractions of full torque and thrust per body axis
 */
export function firingJets(classId, firing) {
    const torque = Math.hypot(...firing.torque);
    const translate = Math.hypot(...firing.translate);
    const nozzles = rcsNozzles(classId).map((nozzle) => {
        const push = nozzle.exhaust.map((x) => -x);
        const p = nozzle.position;
        const moment = [p[1] * push[2] - p[2] * push[1], p[2] * push[0] - p[0] * push[2], p[0] * push[1] - p[1] * push[0]];
        return {
            nozzle,
            along:
                translate > 0.02
                    ? (push[0] * firing.translate[0] + push[1] * firing.translate[1] + push[2] * firing.translate[2]) / translate
                    : 0,
            // Share of the torque asked for: pairs fore and aft cancel the rest, as quads at both ends do.
            turn: torque > 0.02 ? (moment[0] * firing.torque[0] + moment[1] * firing.torque[1] + moment[2] * firing.torque[2]) / torque : 0,
        };
    });
    const best = Math.max(0, ...nozzles.map((n) => n.turn));
    const out = [];
    for (const {nozzle, along, turn} of nozzles) {
        const moving = along > 0.5 ? Math.min(1, translate) * along : 0;
        const turning = best > 0 && turn > 0.5 * best ? Math.min(1, torque) * (turn / best) : 0;
        const strength = Math.max(moving, turning);
        if (strength > 0.05) {
            out.push({...nozzle, strength});
        }
    }
    return out;
}

/**
 * The hull of a ship class, with any upgrades that show.
 * @param {import('../types.js').ShipClassId} classId
 * @param {string[]} [upgrades]
 * @returns {Mesh}
 */
export function shipMesh(classId, upgrades = []) {
    const base = HULLS[classId]();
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
    const {length, radius} = SHIP_CLASSES[classId];
    if (upgrades.includes('pods')) {
        // Extra cargo pods clamped outboard, between the radiators.
        for (let k = 0; k < 4; k++) {
            const angle = (k / 4) * Math.PI * 2 + Math.PI / 4;
            const at = [Math.cos(angle) * (radius + 1.9), Math.sin(angle) * (radius + 1.9), -length * 0.02];
            b.roundedBox(at, [2.6, 2.6, length * 0.15], 0.4, angle, MATERIAL.livery);
        }
    }
    if (upgrades.includes('radiators')) {
        // A second pair of panels, square to the first, edge-on to the drive like them.
        for (const angle of [Math.PI / 2, (3 * Math.PI) / 2]) {
            b.fin(angle, radius + 0.4, radius + length * 0.16, -length * 0.26, -length * 0.08, 0.1, MATERIAL.radiator);
        }
    }
    if (upgrades.includes('tanks')) {
        // Drop tanks: capsules strapped to the hull.
        for (let k = 0; k < 2; k++) {
            const angle = k * Math.PI + Math.PI / 4;
            const centre = [Math.cos(angle) * radius * 1.35, Math.sin(angle) * radius * 1.35];
            b.lathe(capsuleProfile(radius * 0.38, -length * 0.22, -length * 0.06), MATERIAL.foil, centre, true);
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
        wires: join(a.wires, b.wires),
        indices,
    };
}

/**
 * A station, built from its design (docs/world.md, Stations) at the scale of its ring radius R, m, about z with the
 * berths at +z. Every design has the hub along the axis with docking arms at its +z end; the rest is the design's own.
 * Its solid parts match DESIGNS in core/stations.js, which the camera keeps out of.
 * @param {import('../types.js').StationDesign} design
 * @param {number} R
 * @returns {Mesh}
 */
export function stationMesh(design, R) {
    const b = builder();
    stationHub(b, R, design === 'twin' ? -0.95 : design === 'refinery' ? -1.0 : -0.5);
    switch (design) {
        case 'yard':
            stationRing(b, R, 0, 0.09, 6);
            drydock(b, R);
            break;
        case 'twin':
            stationRing(b, R, 0.22, 0.07, 6);
            stationRing(b, R, -0.22, 0.07, 6);
            for (let k = 0; k < 5; k++) {
                const a = (k / 5) * Math.PI * 2;
                b.lathe(cylinderProfile(0.09 * R, -0.93 * R, -0.52 * R), k % 2 ? MATERIAL.metal : MATERIAL.hull, [
                    Math.cos(a) * 0.31 * R,
                    Math.sin(a) * 0.31 * R,
                ]);
            }
            b.fin(Math.PI / 2, 0.12 * R, 0.75 * R, -0.85 * R, -0.6 * R, 0.4, MATERIAL.radiator);
            break;
        case 'tanks':
            stationRing(b, R, 0, 0.09, 6);
            for (let k = 0; k < 8; k++) {
                const a = (k / 8) * Math.PI * 2;
                b.lathe(sphereProfile(0.1 * R, -0.35 * R), MATERIAL.foil, [Math.cos(a) * 0.3 * R, Math.sin(a) * 0.3 * R]);
            }
            for (let k = 0; k < 4; k++) {
                const a = ((k + 0.5) / 4) * Math.PI * 2;
                const tip = [Math.cos(a) * 0.38 * R, Math.sin(a) * 0.38 * R, 0.42 * R];
                b.strut([Math.cos(a) * 0.1 * R, Math.sin(a) * 0.1 * R, 0.42 * R], tip, 0.03 * R, MATERIAL.metal);
                b.lathe(cylinderProfile(0.05 * R, 0.4 * R, 0.47 * R), MATERIAL.dark, [tip[0], tip[1]]);
            }
            break;
        case 'refinery':
            for (const [k, z] of [-0.1, -0.4, -0.7].entries()) {
                b.lathe(cylinderProfile(0.3 * R, (z - 0.1) * R, (z + 0.1) * R), k === 1 ? MATERIAL.dark : MATERIAL.hull);
                for (let n = 0; n < 12; n++) {
                    b.panel((n / 12) * Math.PI * 2, 0.3 * R + 0.1, z * R, 0.06 * R, 0.03 * R, MATERIAL.port);
                }
            }
            for (const side of [0, Math.PI]) {
                b.fin(side, 0.32 * R, 1.3 * R, -0.85 * R, -0.25 * R, 0.4, MATERIAL.radiator);
            }
            for (let k = 0; k < 6; k++) {
                const a = (k / 6) * Math.PI * 2;
                b.roundedBox(
                    [Math.cos(a) * 0.2 * R, Math.sin(a) * 0.2 * R, 0.2 * R],
                    [0.07 * R, 0.07 * R, 0.09 * R],
                    0.01 * R,
                    a,
                    MATERIAL.metal,
                );
            }
            break;
        case 'drum':
            b.lathe(
                [
                    [0.85 * R, -0.18 * R],
                    [R, -0.18 * R],
                    [R, 0.18 * R],
                    [0.85 * R, 0.18 * R],
                    [0.85 * R, -0.18 * R],
                ],
                MATERIAL.dark,
            );
            for (let k = 0; k < 8; k++) {
                const a = (k / 8) * Math.PI * 2;
                b.strut(
                    [Math.cos(a) * 0.12 * R, Math.sin(a) * 0.12 * R, 0],
                    [Math.cos(a) * 0.85 * R, Math.sin(a) * 0.85 * R, 0],
                    0.04 * R,
                    MATERIAL.metal,
                );
            }
            for (let k = 0; k < 48; k++) {
                b.panel((k / 48) * Math.PI * 2, R + 0.1, 0.1 * R, 0.04 * R, 0.02 * R, MATERIAL.port);
            }
            for (let k = 0; k < 6; k++) {
                const a = (k / 6) * Math.PI * 2;
                b.lathe(sphereProfile(0.09 * R, -0.4 * R), MATERIAL.metal, [Math.cos(a) * 0.27 * R, Math.sin(a) * 0.27 * R]);
            }
            break;
        case 'tower':
            stationRing(b, R, 0, 0.09, 6);
            for (let k = 0; k < 4; k++) {
                const z0 = -0.5 - k * 0.18;
                b.lathe(capsuleProfile(0.16 * R, (z0 - 0.16) * R, (z0 - 0.02) * R), k % 2 ? MATERIAL.foil : MATERIAL.hull);
            }
            for (let k = 0; k < 4; k++) {
                const a = ((k + 0.5) / 4) * Math.PI * 2;
                const foot = [Math.cos(a) * 0.15 * R, Math.sin(a) * 0.15 * R, -1.2 * R];
                b.strut(foot, [Math.cos(a) * 0.55 * R, Math.sin(a) * 0.55 * R, -1.2 * R], 0.015 * R, MATERIAL.metal);
                b.lathe(dishProfile(0.07 * R, -1.2 * R), MATERIAL.metal, [Math.cos(a) * 0.55 * R, Math.sin(a) * 0.55 * R]);
            }
            break;
        case 'outpost':
            for (let k = 0; k < 4; k++) {
                const a = (k / 4) * Math.PI * 2;
                b.roundedBox(
                    [Math.cos(a) * 0.36 * R, Math.sin(a) * 0.36 * R, 0],
                    [0.5 * R, 0.14 * R, 0.14 * R],
                    0.05 * R,
                    a,
                    k % 2 ? MATERIAL.hull : MATERIAL.livery,
                );
            }
            b.strut([0, 0, -0.5 * R], [0, 0, -1.0 * R], 0.03 * R, MATERIAL.metal);
            b.lathe(cylinderProfile(0.25 * R, -0.75 * R, -0.73 * R), MATERIAL.dark);
            b.lathe(cylinderProfile(0.1 * R, -1.04 * R, -0.88 * R), MATERIAL.metal);
            b.fin(Math.PI / 4, 0.12 * R, 0.6 * R, -0.95 * R, -0.8 * R, 0.3, MATERIAL.radiator);
            b.strut([0.1 * R, 0, 0.3 * R], [0.55 * R, 0, 0.3 * R], 0.02 * R, MATERIAL.metal);
            b.lathe(dishProfile(0.16 * R, 0.3 * R), MATERIAL.hull, [0.55 * R, 0]);
            break;
    }
    return b.build();
}

/**
 * The hub along the axis from zFrom (in ring radii) to +0.5 R, with docking arms and a collar at the berthing end.
 * @param {ReturnType<typeof builder>} b
 * @param {number} R
 * @param {number} zFrom
 */
function stationHub(b, R, zFrom) {
    const hub = R * 0.12;
    b.lathe(
        [
            [0.01, zFrom * R],
            [hub * 0.6, (zFrom + 0.02) * R],
            [hub, (zFrom + 0.08) * R],
            [hub, R * 0.42],
            [hub * 0.6, R * 0.48],
            [0.01, R * 0.5],
        ],
        MATERIAL.metal,
    );
    for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2;
        b.strut([0, 0, R * 0.5], [Math.cos(a) * hub * 1.8, Math.sin(a) * hub * 1.8, R * 0.72], hub * 0.18, MATERIAL.dark);
    }
    b.torus(hub * 0.5, hub * 0.08, R * 0.5, MATERIAL.livery);
}

/**
 * A spin-gravity ring at height z (in ring radii) with a tube of this share of R, on spokes, its windows lit.
 * @param {ReturnType<typeof builder>} b
 * @param {number} R
 * @param {number} z
 * @param {number} share
 * @param {number} spokes
 */
function stationRing(b, R, z, share, spokes) {
    const tube = R * share;
    const circle = [];
    for (let k = 0; k <= 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        circle.push([R + tube * Math.cos(a), z * R + tube * 1.4 * Math.sin(a)]);
    }
    b.lathe(circle, MATERIAL.hull);
    const hub = R * 0.12;
    for (let k = 0; k < spokes; k++) {
        const a = (k / spokes) * Math.PI * 2;
        b.strut(
            [Math.cos(a) * hub, Math.sin(a) * hub, z * R],
            [Math.cos(a) * (R - tube), Math.sin(a) * (R - tube), z * R],
            tube * 0.5,
            MATERIAL.metal,
        );
    }
    for (let k = 0; k < 24; k++) {
        b.panel((k / 24) * Math.PI * 2, R + tube + 0.05, z * R, tube * 0.6, tube * 0.3, MATERIAL.port);
    }
}

/**
 * The Yard's drydock aft of the hub: an open truss with a hull taking shape in it (frames on a keel), two gantries
 * and floodlights.
 * @param {ReturnType<typeof builder>} b
 * @param {number} R
 */
function drydock(b, R) {
    b.truss(-1.35 * R, -0.52 * R, 0.2 * R, 0.012 * R, 8, MATERIAL.metal);
    b.strut([0, 0, -1.3 * R], [0, 0, -0.6 * R], 0.02 * R, MATERIAL.dark);
    for (let k = 0; k < 7; k++) {
        b.torus(0.07 * R, 0.006 * R, (-1.25 + k * 0.1) * R, k % 3 === 0 ? MATERIAL.hull : MATERIAL.metal);
    }
    for (const z of [-1.1, -0.8]) {
        b.roundedBox([0, 0.17 * R, z * R], [0.4 * R, 0.03 * R, 0.04 * R], 0.005 * R, 0, MATERIAL.livery);
    }
    for (const [x, y] of [
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
    ]) {
        for (const z of [-1.3, -0.95, -0.6]) {
            b.box([x * 0.2 * R, y * 0.2 * R, z * R], [0.03 * R, 0.03 * R, 0.015 * R], 0, MATERIAL.port);
        }
    }
    b.fin(0, 0.22 * R, 0.7 * R, -1.2 * R, -0.9 * R, 0.4, MATERIAL.radiator);
    b.fin(Math.PI, 0.22 * R, 0.7 * R, -1.2 * R, -0.9 * R, 0.4, MATERIAL.radiator);
}

/**
 * A closed cylinder's lathe profile from z0 to z1.
 * @param {number} radius
 * @param {number} z0
 * @param {number} z1
 */
function cylinderProfile(radius, z0, z1) {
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
function dishProfile(radius, z) {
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
function sphereProfile(radius, z) {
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
function capsuleProfile(radius, z0, z1) {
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
function rounded(points, fillet) {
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
 * @param {ReturnType<typeof builder>} b
 * @param {{hip: number[], brace: number[], knee: number[], foot: number[]}} leg radius and z of each joint
 * @param {number} thickness
 */
function legs(b, leg, thickness) {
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
 * @param {ReturnType<typeof builder>} b
 * @param {number} r
 * @param {number} z
 * @param {number} size
 * @param {number} [offset] angle of the first quad
 */
function rcsQuads(b, r, z, size, offset = 0) {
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
 * @param {ReturnType<typeof builder>} b
 * @param {number} r
 * @param {number} z
 * @param {number} count
 * @param {number} from
 * @param {number} to
 */
function ports(b, r, z, count, from, to) {
    for (let k = 0; k < count; k++) {
        const angle = from + ((k + 0.5) / count) * (to - from);
        b.panel(angle, r, z, 0.45, 0.3, MATERIAL.port);
    }
}

/**
 * The prospector tug, 30 m: a methalox lander. A regeneratively cooled bell under a thrust cone, a gold-foiled
 * oxygen sphere and a white methane sphere (oxygen is the heavier, so it sits nearer the drive), a crew capsule with
 * a docking port, ore bins either side, and long legs for rough rock. RCS quads at both ends.
 * @returns {Mesh}
 */
export function tugMesh() {
    const b = builder();
    // Engine: chamber, throat and bell (exit at the tail, z = -15).
    b.lathe(capsuleProfile(0.85, -12.2, -10.2), MATERIAL.metal, [0, 0], true);
    b.lathe(
        [
            [0.45, -11.9],
            [0.55, -12.4],
            [1.1, -13.3],
            [1.8, -14.2],
            [2.45, -15],
        ],
        MATERIAL.dark,
        [0, 0],
        true,
    );
    for (let z = -12.6; z > -14.9; z -= 0.45) {
        const r = 0.55 + ((-12.4 - z) / 2.6) * 1.9;
        b.torus(r + 0.04, 0.035, z, MATERIAL.metal);
    }
    b.lathe(
        rounded(
            [
                [0.9, -10.4],
                [3.0, -9.0],
                [3.1, -8.6],
            ],
            0.3,
        ),
        MATERIAL.metal,
        [0, 0],
        true,
    );
    for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        b.tube([Math.cos(a) * 0.8, Math.sin(a) * 0.8, -11.4], [Math.cos(a) * 2.6, Math.sin(a) * 2.6, -9.0], 0.09, MATERIAL.dark);
    }
    // Propellant: oxygen sphere (foil) aft, methane sphere forward, an intertank truss between.
    b.lathe(sphereProfile(3.3, -5.4), MATERIAL.foil, [0, 0], true);
    b.torus(3.32, 0.12, -5.4, MATERIAL.metal);
    b.lathe(sphereProfile(3.0, 1.4), MATERIAL.hull, [0, 0], true);
    b.torus(3.02, 0.12, 1.4, MATERIAL.metal);
    for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        b.tube([Math.cos(a) * 2.6, Math.sin(a) * 2.6, -3.6], [Math.cos(a) * 2.4, Math.sin(a) * 2.4, -0.4], 0.12, MATERIAL.metal);
    }
    // Ore bins either side.
    for (const angle of [Math.PI / 2, (3 * Math.PI) / 2]) {
        b.roundedBox([Math.cos(angle) * 4.6, Math.sin(angle) * 4.6, -1.5], [1.8, 2.8, 6], 0.45, angle, MATERIAL.livery);
        b.tube(
            [Math.cos(angle) * 2.9, Math.sin(angle) * 2.9, 0.5],
            [Math.cos(angle) * 3.8, Math.sin(angle) * 3.8, 0.5],
            0.14,
            MATERIAL.metal,
        );
        b.tube(
            [Math.cos(angle) * 3.0, Math.sin(angle) * 3.0, -3.5],
            [Math.cos(angle) * 3.8, Math.sin(angle) * 3.8, -3.5],
            0.14,
            MATERIAL.metal,
        );
    }
    // Crew capsule, windows, livery band, docking port and antenna.
    b.lathe(
        rounded(
            [
                [0.9, 4.2],
                [2.5, 4.8],
                [2.75, 5.8],
                [2.75, 10.8],
                [2.2, 12.4],
                [1.05, 13.2],
            ],
            0.5,
        ),
        MATERIAL.hull,
        [0, 0],
        true,
    );
    b.lathe(
        [
            [2.77, 7.4],
            [2.77, 8.2],
        ],
        MATERIAL.livery,
        [0, 0],
        true,
    );
    ports(b, 2.6, 11.4, 6, -Math.PI / 3, Math.PI / 3);
    ports(b, 2.75, 9.2, 4, Math.PI * 0.75, Math.PI * 1.25);
    b.lathe(
        rounded(
            [
                [0.9, 13.1],
                [0.9, 14.1],
                [1.15, 14.2],
                [1.15, 14.6],
                [0.7, 14.75],
            ],
            0.08,
        ),
        MATERIAL.metal,
        [0, 0],
        true,
    );
    b.fin(0, 2.75, 4.2, 6.0, 10.0, 0.08, MATERIAL.radiator);
    b.fin(Math.PI, 2.75, 4.2, 6.0, 10.0, 0.08, MATERIAL.radiator);
    b.tube([0, 2.3, 12.2], [0, 3.4, 14.4], 0.05, MATERIAL.metal);
    for (const quad of RCS_QUADS.tug) {
        rcsQuads(b, quad.r, quad.z, quad.size, quad.offset);
    }
    legs(b, {hip: [3.0, -6.6], brace: [2.0, -10.0], knee: [5.4, -11.2], foot: [6.3, -15]}, 0.18);
    return b.build();
}

/**
 * The bulk hauler, 120 m: a nuclear-electric plasma freighter. Four thrusters on a power processing block at the
 * tail, the reactor right behind them under its shadow shield, gold-foiled argon tanks, then a long open truss
 * carrying the radiator wings (nearest the reactor, edge-on to it) and two dozen ore containers, with the crew module
 * as far from the reactor as the ship allows.
 * @returns {Mesh}
 */
export function haulerMesh() {
    const b = builder();
    for (const [x, y] of [
        [1.5, 1.5],
        [-1.5, 1.5],
        [1.5, -1.5],
        [-1.5, -1.5],
    ]) {
        b.lathe(
            rounded(
                [
                    [1e-3, -59.4],
                    [1.25, -59.4],
                    [1.3, -59.0],
                    [1.3, -57.8],
                    [0.8, -57.4],
                ],
                0.15,
            ),
            MATERIAL.metal,
            [x, y],
            true,
        );
        b.lathe(
            [
                [1e-3, -59.96],
                [1.15, -59.96],
                [1.15, -59.4],
            ],
            MATERIAL.dark,
            [x, y],
            true,
        );
    }
    b.roundedBox([0, 0, -56], [5.4, 5.4, 3], 0.5, 0, MATERIAL.dark);
    // Reactor under its shield.
    b.lathe(capsuleProfile(1.8, -54.5, -47.2), MATERIAL.dark, [0, 0], true);
    for (const z of [-53, -51, -49]) {
        b.torus(1.9, 0.12, z, MATERIAL.metal);
    }
    b.lathe(
        rounded(
            [
                [0.4, -46.8],
                [3.0, -46.5],
                [3.2, -46.0],
                [2.0, -45.5],
                [0.4, -45.4],
            ],
            0.2,
        ),
        MATERIAL.metal,
        [0, 0],
        true,
    );
    // Argon tanks.
    for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2;
        b.lathe(capsuleProfile(1.25, -45, -35.5), MATERIAL.foil, [Math.cos(a) * 1.55, Math.sin(a) * 1.55], true);
    }
    // The spine and the radiator wings on booms.
    b.truss(-45.5, 46, 1.0, 0.1, 28, MATERIAL.metal);
    for (const angle of [0, Math.PI]) {
        b.fin(angle, 2.2, 21, -43, -8, 0.12, MATERIAL.radiator);
        for (const z of [-40, -25, -11]) {
            b.tube(
                [Math.cos(angle) * 1.0, Math.sin(angle) * 1.0, z],
                [Math.cos(angle) * 2.4, Math.sin(angle) * 2.4, z],
                0.16,
                MATERIAL.metal,
            );
        }
    }
    // Ore containers in rows of four around the spine.
    for (let row = 0; row < 6; row++) {
        for (let k = 0; k < 4; k++) {
            const angle = (k / 4) * Math.PI * 2 + Math.PI / 4;
            const at = [Math.cos(angle) * 2.3, Math.sin(angle) * 2.3, 2 + row * 6.8];
            b.roundedBox(at, [2.3, 2.3, 6.0], 0.3, angle, (row + k) % 3 === 0 ? MATERIAL.livery : MATERIAL.hull);
        }
    }
    // Crew module, docking port, dish.
    b.lathe(
        rounded(
            [
                [0.8, 44.2],
                [2.4, 44.8],
                [2.85, 46.2],
                [2.85, 55.4],
                [2.1, 57.8],
                [1.0, 58.5],
            ],
            0.5,
        ),
        MATERIAL.hull,
        [0, 0],
        true,
    );
    b.lathe(
        [
            [2.87, 49.5],
            [2.87, 50.4],
        ],
        MATERIAL.livery,
        [0, 0],
        true,
    );
    ports(b, 2.85, 53.6, 8, -Math.PI / 2, Math.PI / 2);
    ports(b, 2.85, 47.8, 6, Math.PI * 0.6, Math.PI * 1.4);
    b.lathe(
        rounded(
            [
                [0.85, 58.4],
                [0.85, 59.3],
                [1.1, 59.4],
                [1.1, 59.8],
                [0.6, 59.95],
            ],
            0.08,
        ),
        MATERIAL.metal,
        [0, 0],
        true,
    );
    b.tube([0, 2.8, 51], [0, 5.0, 51], 0.1, MATERIAL.metal);
    b.lathe(
        [
            [1e-3, 50.6],
            [0.9, 50.85],
            [1.3, 51.15],
        ],
        MATERIAL.hull,
        [0, 5.2],
        true,
    );
    for (const quad of RCS_QUADS.hauler) {
        rcsQuads(b, quad.r, quad.z, quad.size, quad.offset);
    }
    legs(b, {hip: [2.7, -55.5], brace: [2.0, -57.6], knee: [4.8, -58], foot: [5.6, -60]}, 0.16);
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
    const toward = (/** @type {number} */ az, /** @type {number} */ el) => [
        Math.sin(az) * Math.cos(el),
        Math.sin(el),
        Math.cos(az) * Math.cos(el),
    ];
    const point = (/** @type {number} */ az, /** @type {number} */ el, /** @type {number} */ r) => {
        const d = toward(az, el);
        return at(d[0] * r, d[1] * r, d[2] * r);
    };
    /**
     * A box against the shell at (az, el): width along the wall, height up it, depth out of it, standing off the
     * shell by inset.
     */
    const onWall = (
        /** @type {number} */ az,
        /** @type {number} */ el,
        /** @type {number} */ inset,
        /** @type {number} */ width,
        /** @type {number} */ height,
        /** @type {number} */ depth,
        /** @type {number} */ material,
    ) => {
        const out = toward(az, el);
        const across = [Math.cos(az), 0, -Math.sin(az)];
        const up = [-Math.sin(az) * Math.sin(el), Math.cos(el), -Math.cos(az) * Math.sin(el)];
        orientedBox(b, point(az, el, CABIN_RADIUS - inset - depth / 2), [across, up, out], [width / 2, height / 2, depth / 2], material);
    };
    /** A panel of switches on the wall: a backing plate with a grid of toggles, some lit, and a display above. */
    const switchPanel = (
        /** @type {number} */ az,
        /** @type {number} */ el,
        /** @type {number} */ columns,
        /** @type {number} */ rows,
        /** @type {number} */ seed,
        /** @type {boolean} */ display,
    ) => {
        const pitch = 0.085;
        const width = columns * pitch + 0.08;
        const height = rows * pitch + 0.08 + (display ? 0.24 : 0);
        onWall(az, el, 0.04, width, height, 0.05, dark);
        const r = CABIN_RADIUS - 0.09;
        for (let row = 0; row < rows; row++) {
            for (let c = 0; c < columns; c++) {
                const du = (c - (columns - 1) / 2) * pitch;
                const dv = -height / 2 + 0.04 + (row + 0.5) * pitch;
                const k = (seed * 7 + row * 5 + c * 3) % 11;
                onWall(az + du / r, el + dv / r, 0.09, 0.035, 0.035, 0.03, k === 0 ? lamp : k < 3 ? livery : metal);
            }
        }
        if (display) {
            onWall(az, el + (height / 2 - 0.14) / r, 0.09, width - 0.1, 0.18, 0.01, screen);
        }
    };

    // Window frames: heavy, two layers.
    for (const pane of COCKPIT_WINDOWS) {
        const rim = [];
        for (let k = 0; k <= 6; k++) {
            rim.push(windowEdge(pane, k / 6, 0));
        }
        for (let k = 0; k <= 6; k++) {
            rim.push(windowEdge(pane, 1, k / 6));
        }
        for (let k = 0; k <= 6; k++) {
            rim.push(windowEdge(pane, 1 - k / 6, 1));
        }
        for (let k = 0; k <= 6; k++) {
            rim.push(windowEdge(pane, 0, 1 - k / 6));
        }
        for (let k = 0; k + 1 < rim.length; k++) {
            b.tube(
                point(rim[k][0], rim[k][1], CABIN_RADIUS - 0.04),
                point(rim[k + 1][0], rim[k + 1][1], CABIN_RADIUS - 0.04),
                0.045,
                metal,
            );
            b.tube(point(rim[k][0], rim[k][1], CABIN_RADIUS - 0.12), point(rim[k + 1][0], rim[k + 1][1], CABIN_RADIUS - 0.12), 0.03, dark);
        }
    }
    // Ribs from deck to roof between the racks, cable trays round the sides, and handholds.
    for (const az of [-2.4, -1.95, -1.2, 1.2, 1.95, 2.4]) {
        for (let j = 0; j < 12; j++) {
            const el0 = -1.0 + (2.3 * j) / 12;
            const el1 = -1.0 + (2.3 * (j + 1)) / 12;
            b.tube(point(az, el0, CABIN_RADIUS - 0.05), point(az, el1, CABIN_RADIUS - 0.05), 0.05, metal);
        }
    }
    for (const side of [-1, 1]) {
        for (const el of [-0.62, 0.86]) {
            for (let k = 0; k < 10; k++) {
                const az0 = side * (0.95 + (1.5 * k) / 10);
                const az1 = side * (0.95 + (1.5 * (k + 1)) / 10);
                b.tube(point(az0, el, CABIN_RADIUS - 0.1), point(az1, el, CABIN_RADIUS - 0.1), 0.035, dark);
            }
        }
        b.tube(point(side * 1.5, 0.35, CABIN_RADIUS - 0.12), point(side * 1.9, 0.35, CABIN_RADIUS - 0.12), 0.03, livery);
        // Two equipment racks on each side wall: switch panels and breaker rows with a display, floor to shoulder.
        switchPanel(side * 1.75, 0.0, 5, 6, 1 + side, true);
        switchPanel(side * 1.75, -0.48, 5, 3, 4 + side, false);
        switchPanel(side * 2.17, 0.1, 5, 5, 7 + side, true);
        switchPanel(side * 2.17, -0.45, 5, 4, 9 + side, false);
        // Overhead band of switch panels.
        for (const [k, az] of [0.85, 1.45, 2.05].entries()) {
            switchPanel(side * az, 1.02, 6, 2, 12 + k * 3 + side, false);
        }
        // Lockers either side of the hatch aft, with handles and a stowage display above.
        onWall(side * 2.66, -0.2, 0.0, 0.6, 1.5, 0.3, metal);
        for (const dy of [-0.35, 0.05, 0.45]) {
            onWall(side * 2.66, -0.2 + dy / CABIN_RADIUS, 0.3, 0.56, 0.01, 0.02, dark);
        }
        onWall(side * 2.5, -0.2, 0.34, 0.03, 0.2, 0.03, livery);
        switchPanel(side * 2.66, 0.62, 4, 1, 20 + side, true);
    }
    // The hatch aft: a round frame, the door with its handwheel, and handrails beside it.
    const hatch = (/** @type {number} */ angle, /** @type {number} */ radius, /** @type {number} */ r) => {
        const e = -0.1 + (radius * Math.sin(angle)) / r;
        const a = Math.PI + (radius * Math.cos(angle)) / r;
        return point(a, e, r);
    };
    for (let k = 0; k < 16; k++) {
        const a0 = (2 * Math.PI * k) / 16;
        const a1 = (2 * Math.PI * (k + 1)) / 16;
        b.tube(hatch(a0, 0.48, CABIN_RADIUS - 0.06), hatch(a1, 0.48, CABIN_RADIUS - 0.06), 0.06, metal);
        b.tube(hatch(a0, 0.16, CABIN_RADIUS - 0.16), hatch(a1, 0.16, CABIN_RADIUS - 0.16), 0.02, livery);
    }
    onWall(Math.PI, -0.1, 0.03, 0.8, 0.8, 0.04, dark);
    for (const a of [0, Math.PI / 2]) {
        b.tube(hatch(a, 0.16, CABIN_RADIUS - 0.16), hatch(a + Math.PI, 0.16, CABIN_RADIUS - 0.16), 0.015, livery);
    }
    for (const side of [-1, 1]) {
        b.tube(
            point(Math.PI + side * 0.36, -0.45, CABIN_RADIUS - 0.12),
            point(Math.PI + side * 0.36, 0.25, CABIN_RADIUS - 0.12),
            0.02,
            livery,
        );
    }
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
    // The crash couch: seat pan, leg rest, side bolsters, a reclined back and a headrest below the eye.
    b.box(at(0, -1.0, 0.2), [0.62, 0.16, 0.7], 0, dark);
    b.plate([at(0.3, -0.95, 0.55), at(-0.3, -0.95, 0.55), at(-0.3, -1.05, 1.0), at(0.3, -1.05, 1.0)], hull);
    for (const side of [-1, 1]) {
        b.box(at(side * 0.38, -0.85, 0.15), [0.1, 0.2, 0.8], 0, hull);
    }
    b.plate([at(-0.3, -0.92, -0.12), at(0.3, -0.92, -0.12), at(0.27, -0.35, -0.32), at(-0.27, -0.35, -0.32)], hull);
    b.box(at(0, -0.27, -0.36), [0.3, 0.16, 0.1], 0, dark);
    // Deck grating, and the overhead panel above the couch.
    b.box(at(0, -1.25, 0.0), [2.4, 0.06, 2.4], 0, dark);
    for (let k = -5; k <= 5; k++) {
        b.box(at(k * 0.2, -1.21, 0.0), [0.02, 0.02, 2.3], 0, metal);
    }
    b.plate([at(0.6, 1.36, 0.0), at(-0.6, 1.36, 0.0), at(-0.6, 1.2, 0.55), at(0.6, 1.2, 0.55)], dark);
    for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 6; c++) {
            b.box(at(-0.45 + c * 0.18, 1.3 - r * 0.08, 0.15 + r * 0.25), [0.04, 0.03, 0.04], 0, (r + c) % 4 === 0 ? lamp : metal);
        }
    }
    // The pressure shell, closed all round; only the windows are open. Built last, so the equipment in front of it
    // is drawn first and the shell behind fails the depth test unshaded.
    const columns = 64;
    const rows = 32;
    for (let i = 0; i < columns; i++) {
        for (let j = 0; j < rows; j++) {
            const az0 = -Math.PI + (2 * Math.PI * i) / columns;
            const az1 = -Math.PI + (2 * Math.PI * (i + 1)) / columns;
            const el0 = -Math.PI / 2 + (Math.PI * j) / rows;
            const el1 = -Math.PI / 2 + (Math.PI * (j + 1)) / rows;
            if (inWindow((az0 + az1) / 2, (el0 + el1) / 2)) {
                continue;
            }
            b.plate(
                [
                    point(az0, el0, CABIN_RADIUS),
                    point(az1, el0, CABIN_RADIUS),
                    point(az1, el1, CABIN_RADIUS),
                    point(az0, el1, CABIN_RADIUS),
                ],
                hull,
            );
        }
    }
    return b.build();
}

/**
 * A box from its centre, three unit axes and half-sizes along them, each face wound counter-clockwise from outside.
 * @param {ReturnType<typeof builder>} b
 * @param {number[]} centre
 * @param {number[][]} axes
 * @param {number[]} half
 * @param {number} material
 */
function orientedBox(b, centre, axes, half, material) {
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

/**
 * The torch ship, 70 m: a fusion torch. A magnetic nozzle of three superconducting coils at the tail, the reactor
 * with its coolant rings, a shadow shield, then an open spine carrying four foil-wrapped water tanks and the radiator
 * wings (in the shield's shadow, edge-on to the drive), the cargo section, and the crew decks forward with ports, a
 * livery band, a docking collar and a dish. RCS quads at the shield's rim and the crew decks for the longest lever arm.
 * @returns {Mesh}
 */
export function torchShipMesh() {
    const b = builder();
    // Magnetic nozzle: coils tied by longerons around an open throat.
    b.torus(4.4, 0.42, -34.4, MATERIAL.metal);
    b.torus(3.8, 0.38, -32.8, MATERIAL.metal);
    b.torus(3.3, 0.34, -31.3, MATERIAL.metal);
    b.lathe(
        [
            [0.7, -35],
            [1.9, -33.2],
            [2.4, -31.2],
            [2.7, -30.2],
        ],
        MATERIAL.dark,
        [0, 0],
        true,
    );
    for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        b.tube([Math.cos(a) * 3.0, Math.sin(a) * 3.0, -30.2], [Math.cos(a) * 4.6, Math.sin(a) * 4.6, -34.6], 0.13, MATERIAL.dark);
    }
    // Reactor and coolant.
    b.lathe(capsuleProfile(3.4, -30.6, -21), MATERIAL.dark, [0, 0], true);
    for (const z of [-28.4, -26.2, -24]) {
        b.torus(3.48, 0.16, z, MATERIAL.metal);
    }
    for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.3;
        b.tube([Math.cos(a) * 3.6, Math.sin(a) * 3.6, -29], [Math.cos(a) * 3.6, Math.sin(a) * 3.6, -21.6], 0.09, MATERIAL.metal);
    }
    // Fusion fuel spheres beside the reactor.
    for (const angle of [Math.PI / 4, (5 * Math.PI) / 4]) {
        b.lathe(sphereProfile(1.0, -25.5), MATERIAL.foil, [Math.cos(angle) * 4.5, Math.sin(angle) * 4.5], true);
    }
    // Shadow shield.
    b.lathe(
        rounded(
            [
                [0.5, -21.0],
                [4.7, -20.7],
                [4.9, -20.1],
                [3.0, -19.4],
                [0.5, -19.3],
            ],
            0.25,
        ),
        MATERIAL.metal,
        [0, 0],
        true,
    );
    // Spine, water tanks and radiator wings.
    b.truss(-19.4, -3.8, 1.3, 0.12, 8, MATERIAL.metal);
    for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        b.lathe(capsuleProfile(1.85, -18.8, -5.2), MATERIAL.foil, [Math.cos(a) * 2.75, Math.sin(a) * 2.75], true);
    }
    for (const angle of [0, Math.PI]) {
        b.fin(angle, 5.4, 15, -18.4, -6.2, 0.12, MATERIAL.radiator);
        for (const z of [-16.5, -8]) {
            b.tube(
                [Math.cos(angle) * 1.3, Math.sin(angle) * 1.3, z],
                [Math.cos(angle) * 5.6, Math.sin(angle) * 5.6, z],
                0.18,
                MATERIAL.metal,
            );
        }
    }
    // Cargo section: a core and four containers.
    b.lathe(
        rounded(
            [
                [1.3, -4],
                [1.7, -3.6],
                [1.7, 6.6],
                [1.3, 7],
            ],
            0.2,
        ),
        MATERIAL.metal,
        [0, 0],
        true,
    );
    for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        b.roundedBox([Math.cos(a) * 3.15, Math.sin(a) * 3.15, 1.4], [2.7, 2.7, 9.6], 0.4, a, k % 2 ? MATERIAL.hull : MATERIAL.livery);
    }
    // Crew decks.
    b.lathe(
        rounded(
            [
                [1.6, 7],
                [3.7, 8.1],
                [4.2, 9.6],
                [4.2, 26],
                [3.4, 29],
                [2.0, 30.6],
                [1.4, 31],
            ],
            0.9,
        ),
        MATERIAL.hull,
        [0, 0],
        true,
    );
    b.lathe(
        [
            [4.22, 19.4],
            [4.22, 20.9],
        ],
        MATERIAL.livery,
        [0, 0],
        true,
    );
    b.torus(4.22, 0.08, 13.2, MATERIAL.metal);
    b.torus(4.22, 0.08, 23.4, MATERIAL.metal);
    ports(b, 4.2, 25.2, 10, -Math.PI / 2, Math.PI / 2);
    ports(b, 4.2, 16.4, 8, -Math.PI / 3, Math.PI / 3);
    ports(b, 4.2, 16.4, 8, Math.PI * 0.67, Math.PI * 1.33);
    for (const angle of [Math.PI / 2, (3 * Math.PI) / 2]) {
        b.roundedBox([Math.cos(angle) * 4.25, Math.sin(angle) * 4.25, 11], [0.3, 1.4, 2.0], 0.12, angle, MATERIAL.dark);
    }
    // Docking collar, sensor mast and dish.
    b.lathe(
        rounded(
            [
                [1.4, 30.9],
                [1.4, 33.4],
                [1.75, 33.6],
                [1.75, 34.3],
                [1.1, 34.6],
                [0.5, 34.8],
            ],
            0.12,
        ),
        MATERIAL.metal,
        [0, 0],
        true,
    );
    b.tube([0, 0, 34.7], [0, 0, 35], 0.08, MATERIAL.metal);
    b.tube([3.6, 0, 22], [6.4, 0, 22], 0.12, MATERIAL.metal);
    b.lathe(
        [
            [1e-3, 21.6],
            [1.1, 21.85],
            [1.6, 22.2],
        ],
        MATERIAL.hull,
        [6.7, 0],
        true,
    );
    for (const quad of RCS_QUADS.torch) {
        rcsQuads(b, quad.r, quad.z, quad.size, quad.offset);
    }
    legs(b, {hip: [3.4, -22.2], brace: [3.4, -28.5], knee: [6.6, -30], foot: [7.3, -35]}, 0.24);
    return b.build();
}

/**
 * The thermal clipper, 65 m: a solid-core nuclear thermal ship. Three engines with their reactors at the tail, a
 * shadow shield, then a spine carrying two big foil-wrapped hydrogen tanks (hydrogen is bulky), cargo racks and the
 * crew module in the nose, as far from the reactors as the ship allows.
 * @returns {Mesh}
 */
export function clipperMesh() {
    const b = builder();
    for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + Math.PI / 6;
        const c = [Math.cos(a) * 1.9, Math.sin(a) * 1.9];
        b.lathe(capsuleProfile(0.85, -27.4, -24.2), MATERIAL.metal, c, true);
        b.lathe(
            [
                [0.4, -27.4],
                [0.5, -28.0],
                [0.9, -29.8],
                [1.3, -32.5],
            ],
            MATERIAL.dark,
            c,
            true,
        );
    }
    b.lathe(
        rounded(
            [
                [1.2, -25.0],
                [3.4, -23.6],
                [3.5, -23.0],
            ],
            0.2,
        ),
        MATERIAL.metal,
        [0, 0],
        true,
    );
    b.lathe(
        [
            [0.6, -22.9],
            [3.6, -22.4],
            [3.6, -22.0],
            [0.6, -21.8],
        ],
        MATERIAL.dark,
        [0, 0],
        true,
    );
    b.truss(-21.8, 12.5, 1.2, 0.1, 10, MATERIAL.metal);
    for (const angle of [0, Math.PI]) {
        b.fin(angle, 1.3, 6.5, -21.0, -16.5, 0.08, MATERIAL.radiator);
    }
    b.lathe(capsuleProfile(4.6, -16.0, -2.4), MATERIAL.foil, [0, 0], true);
    b.lathe(capsuleProfile(4.6, -1.6, 10.8), MATERIAL.hull, [0, 0], true);
    b.lathe(
        [
            [4.62, 3.6],
            [4.62, 4.6],
        ],
        MATERIAL.livery,
        [0, 0],
        true,
    );
    for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        b.roundedBox([Math.cos(a) * 2.4, Math.sin(a) * 2.4, 15.5], [2.2, 2.2, 5.0], 0.3, a, k % 2 ? MATERIAL.livery : MATERIAL.metal);
    }
    b.lathe(
        rounded(
            [
                [1.0, 18.4],
                [3.0, 19.2],
                [3.2, 20.4],
                [3.2, 28.6],
                [2.4, 30.6],
                [1.0, 31.6],
            ],
            0.5,
        ),
        MATERIAL.hull,
        [0, 0],
        true,
    );
    ports(b, 3.05, 28.2, 6, -Math.PI / 3, Math.PI / 3);
    ports(b, 3.2, 24.0, 4, Math.PI * 0.75, Math.PI * 1.25);
    b.lathe(
        rounded(
            [
                [0.9, 31.5],
                [0.9, 32.2],
                [1.1, 32.3],
                [1.1, 32.5],
            ],
            0.06,
        ),
        MATERIAL.metal,
        [0, 0],
        true,
    );
    b.tube([0, 2.8, 29.0], [0, 4.0, 31.4], 0.05, MATERIAL.metal);
    for (const quad of RCS_QUADS.clipper) {
        rcsQuads(b, quad.r, quad.z, quad.size, quad.offset);
    }
    legs(b, {hip: [4.4, -15.0], brace: [3.2, -21.0], knee: [6.6, -26.0], foot: [7.4, -32.5]}, 0.2);
    return b.build();
}

/**
 * The gas-core runner, 90 m: an open-cycle gas-core nuclear ship. At the tail the reactor's pressure vessel, wrapped in
 * field coils, over a short nozzle; a shadow shield; then the longest radiator wings in the fleet (the plasma's heat
 * must go somewhere), hydrogen tanks, a ring of cargo containers and the crew module.
 * @returns {Mesh}
 */
export function runnerMesh() {
    const b = builder();
    b.lathe(
        [
            [1.2, -38.0],
            [1.6, -39.4],
            [2.4, -42.0],
            [3.2, -45.0],
        ],
        MATERIAL.dark,
        [0, 0],
        true,
    );
    b.lathe(sphereProfile(3.6, -34.2), MATERIAL.metal, [0, 0], true);
    for (const z of [-36.2, -34.2, -32.2]) {
        b.torus(3.9, 0.3, z, MATERIAL.livery);
    }
    for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        b.tube([Math.cos(a) * 3.4, Math.sin(a) * 3.4, -36.8], [Math.cos(a) * 1.4, Math.sin(a) * 1.4, -29.6], 0.12, MATERIAL.dark);
    }
    b.lathe(
        [
            [0.8, -29.6],
            [4.6, -29.0],
            [4.6, -28.6],
            [0.8, -28.4],
        ],
        MATERIAL.dark,
        [0, 0],
        true,
    );
    b.truss(-28.4, 29.0, 1.5, 0.12, 14, MATERIAL.metal);
    for (const angle of [0, Math.PI]) {
        b.fin(angle, 1.6, 22.0, -27.0, -12.0, 0.12, MATERIAL.radiator);
    }
    b.lathe(capsuleProfile(5.2, -11.0, 1.0), MATERIAL.foil, [0, 0], true);
    b.lathe(capsuleProfile(5.2, 2.6, 15.0), MATERIAL.hull, [0, 0], true);
    b.lathe(
        [
            [5.22, 8.2],
            [5.22, 9.4],
        ],
        MATERIAL.livery,
        [0, 0],
        true,
    );
    for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        b.roundedBox([Math.cos(a) * 3.6, Math.sin(a) * 3.6, 22.5], [2.6, 2.6, 8.0], 0.35, a, k % 2 ? MATERIAL.livery : MATERIAL.metal);
    }
    b.lathe(
        rounded(
            [
                [1.2, 29.0],
                [3.2, 30.0],
                [3.4, 31.4],
                [3.4, 41.0],
                [2.6, 43.4],
                [1.1, 44.4],
            ],
            0.5,
        ),
        MATERIAL.hull,
        [0, 0],
        true,
    );
    ports(b, 3.25, 40.4, 6, -Math.PI / 3, Math.PI / 3);
    ports(b, 3.4, 35.0, 5, Math.PI * 0.7, Math.PI * 1.3);
    b.lathe(
        rounded(
            [
                [1.0, 44.3],
                [1.0, 44.8],
                [1.2, 44.9],
                [1.2, 45.0],
            ],
            0.05,
        ),
        MATERIAL.metal,
        [0, 0],
        true,
    );
    b.lathe(dishProfile(1.6, 38.0), MATERIAL.hull, [0, 4.6]);
    for (const quad of RCS_QUADS.runner) {
        rcsQuads(b, quad.r, quad.z, quad.size, quad.offset);
    }
    legs(b, {hip: [5.0, -10.0], brace: [4.0, -24.0], knee: [8.2, -36.0], foot: [9.2, -45.0]}, 0.26);
    return b.build();
}

/**
 * The pulse freighter, 60 m: a nuclear pulse ship. A 24 m pusher plate at the tail, six primary shock absorbers to a
 * ring and three secondary struts to the thrust platform, the magazine of pulse units with its feed tube to the
 * plate's centre, a broad cargo hold, and the crew deck forward.
 * @returns {Mesh}
 */
export function pulseMesh() {
    const b = builder();
    b.lathe(
        [
            [0.6, -29.0],
            [6.0, -29.5],
            [12.0, -30.0],
            [12.0, -29.4],
            [6.0, -28.8],
            [0.6, -28.2],
        ],
        MATERIAL.dark,
        [0, 0],
        true,
    );
    b.torus(11.8, 0.25, -29.6, MATERIAL.metal);
    for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const foot = [Math.cos(a) * 7.0, Math.sin(a) * 7.0];
        b.tube([foot[0], foot[1], -28.4], [foot[0], foot[1], -24.0], 0.75, MATERIAL.metal);
        b.tube([foot[0], foot[1], -24.0], [foot[0], foot[1], -22.4], 0.5, MATERIAL.livery);
    }
    b.torus(7.0, 0.8, -22.0, MATERIAL.metal);
    for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + Math.PI / 6;
        b.tube([Math.cos(a) * 7.0, Math.sin(a) * 7.0, -21.4], [Math.cos(a) * 4.4, Math.sin(a) * 4.4, -17.8], 0.5, MATERIAL.dark);
    }
    b.lathe(cylinderProfile(5.2, -18.0, -16.0), MATERIAL.metal, [0, 0]);
    b.tube([0, 0, -28.2], [0, 0, -16.0], 0.5, MATERIAL.dark);
    b.lathe(cylinderProfile(4.6, -16.0, 2.0), MATERIAL.dark, [0, 0]);
    for (let z = -14; z < 2; z += 3) {
        b.torus(4.65, 0.12, z, MATERIAL.metal);
    }
    b.lathe(
        rounded(
            [
                [4.8, 2.0],
                [7.0, 3.0],
                [7.0, 17.0],
                [5.2, 18.4],
            ],
            0.6,
        ),
        MATERIAL.hull,
        [0, 0],
        true,
    );
    b.lathe(
        [
            [7.02, 6.0],
            [7.02, 7.4],
        ],
        MATERIAL.livery,
        [0, 0],
        true,
    );
    b.lathe(
        [
            [7.02, 12.6],
            [7.02, 13.4],
        ],
        MATERIAL.livery,
        [0, 0],
        true,
    );
    b.lathe(
        rounded(
            [
                [1.4, 18.4],
                [4.8, 19.4],
                [5.0, 21.0],
                [5.0, 27.4],
                [3.6, 29.2],
                [1.4, 30.0],
            ],
            0.6,
        ),
        MATERIAL.hull,
        [0, 0],
        true,
    );
    ports(b, 4.85, 26.6, 8, -Math.PI / 3, Math.PI / 3);
    ports(b, 5.0, 23.0, 6, Math.PI * 0.7, Math.PI * 1.3);
    for (const angle of [Math.PI / 2, (3 * Math.PI) / 2]) {
        b.fin(angle, 7.0, 12.0, 4.0, 14.0, 0.1, MATERIAL.radiator);
    }
    for (const quad of RCS_QUADS.pulse) {
        rcsQuads(b, quad.r, quad.z, quad.size, quad.offset);
    }
    legs(b, {hip: [6.8, 4.0], brace: [5.0, -14.0], knee: [12.4, -20.0], foot: [13.4, -30.0]}, 0.4);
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
