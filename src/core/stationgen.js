// Station meshes, each built to its own design (docs/world.md, Stations).

import {builder, capsuleProfile, cylinderProfile, dishProfile, MATERIAL, sphereProfile} from './meshkit.js';

/** @typedef {import('./meshkit.js').Mesh} Mesh */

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
 * @param {import('./meshkit.js').Builder} b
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
 * @param {import('./meshkit.js').Builder} b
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
 * @param {import('./meshkit.js').Builder} b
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
