// The ship hulls, each laid out the way its drive needs (docs/ships.md, Procedural ship design).

import {builder, capsuleProfile, cylinderProfile, legs, MATERIAL, ports, rcsQuads, rounded, sphereProfile} from './meshkit.js';

/** @typedef {import('./meshkit.js').Mesh} Mesh */

/** Where each class's RCS quads sit: radius and height on the hull, pod size and the first quad's angle. */
export const RCS_QUADS = {
    tug: [
        {r: 3.3, z: -6.4, size: 0.5, offset: 0},
        {r: 2.7, z: 10.2, size: 0.45, offset: Math.PI / 4},
    ],
    freighter: [
        {r: 3.7, z: -55.6, size: 0.55, offset: Math.PI / 4},
        {r: 2.6, z: 66.0, size: 0.5, offset: 0},
    ],
    torch: [
        {r: 4.9, z: -20.4, size: 0.65, offset: Math.PI / 4},
        {r: 4.0, z: 27.6, size: 0.55, offset: 0},
    ],
    clipper: [
        {r: 4.8, z: -12.0, size: 0.5, offset: Math.PI / 4},
        {r: 3.2, z: 26.0, size: 0.45, offset: 0},
    ],
    pulse: [
        {r: 7.2, z: 9.0, size: 0.9, offset: Math.PI / 4},
        {r: 5.2, z: 26.0, size: 0.7, offset: 0},
    ],
};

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
 * The fusion freighter, 140 m: a D-D drive and its radiators, and a long truss of cargo. A magnetic nozzle smaller than
 * the torch's, the reactor behind a thick neutron shield, four long radiator wings edge-on along the thrust axis in
 * the shield's shadow (the drive's own, for the neutrons' heat), foiled water tanks, containers for 1,000 t, and the
 * crew module at the nose, as far from the reactor as the ship allows. RCS quads at the shield rim and the crew module.
 * @returns {Mesh}
 */
export function freighterMesh() {
    const b = builder();
    // Magnetic nozzle: coils tied by longerons around an open throat (exit at the tail, z = -70).
    b.torus(2.7, 0.3, -69.4, MATERIAL.metal);
    b.torus(2.35, 0.27, -68.2, MATERIAL.metal);
    b.torus(2.05, 0.24, -67.1, MATERIAL.metal);
    b.lathe(
        [
            [0.45, -69.8],
            [1.2, -68.4],
            [1.5, -66.9],
            [1.7, -66.2],
        ],
        MATERIAL.dark,
        [0, 0],
        true,
    );
    for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        b.tube([Math.cos(a) * 1.9, Math.sin(a) * 1.9, -66.2], [Math.cos(a) * 2.85, Math.sin(a) * 2.85, -69.6], 0.1, MATERIAL.dark);
    }
    // Reactor and coolant, then the neutron shield.
    b.lathe(capsuleProfile(2.3, -66.4, -58.4), MATERIAL.dark, [0, 0], true);
    for (const z of [-64.6, -62.6, -60.6]) {
        b.torus(2.38, 0.12, z, MATERIAL.metal);
    }
    b.lathe(
        rounded(
            [
                [0.4, -58.2],
                [3.4, -57.8],
                [3.7, -56.8],
                [3.4, -54.6],
                [0.4, -54.4],
            ],
            0.25,
        ),
        MATERIAL.metal,
        [0, 0],
        true,
    );
    // The spine, and four radiator wings on booms in the shield's shadow.
    b.truss(-54.4, 60, 1.1, 0.1, 40, MATERIAL.metal);
    for (let k = 0; k < 4; k++) {
        const angle = (k / 4) * Math.PI * 2;
        b.fin(angle, 2.4, 31, -52, 2, 0.12, MATERIAL.radiator);
        for (const z of [-48, -26, -4]) {
            b.tube(
                [Math.cos(angle) * 1.1, Math.sin(angle) * 1.1, z],
                [Math.cos(angle) * 2.6, Math.sin(angle) * 2.6, z],
                0.16,
                MATERIAL.metal,
            );
        }
    }
    // Water tanks between the wings.
    for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        b.lathe(capsuleProfile(1.35, 4, 26), MATERIAL.foil, [Math.cos(a) * 2.1, Math.sin(a) * 2.1], true);
    }
    // Containers in rows of four around the spine.
    for (let row = 0; row < 5; row++) {
        for (let k = 0; k < 4; k++) {
            const angle = (k / 4) * Math.PI * 2 + Math.PI / 4;
            const at = [Math.cos(angle) * 2.3, Math.sin(angle) * 2.3, 30.5 + row * 5.8];
            b.roundedBox(at, [2.3, 2.3, 5.2], 0.3, angle, (row + k) % 3 === 0 ? MATERIAL.livery : MATERIAL.hull);
        }
    }
    // Crew module, docking port, dish.
    b.lathe(
        rounded(
            [
                [0.8, 58.6],
                [2.2, 59.2],
                [2.6, 60.4],
                [2.6, 67.0],
                [1.9, 69.0],
                [0.9, 69.5],
            ],
            0.5,
        ),
        MATERIAL.hull,
        [0, 0],
        true,
    );
    b.lathe(
        [
            [2.62, 62.0],
            [2.62, 62.8],
        ],
        MATERIAL.livery,
        [0, 0],
        true,
    );
    ports(b, 2.6, 65.4, 8, -Math.PI / 2, Math.PI / 2);
    ports(b, 2.6, 60.8, 6, Math.PI * 0.6, Math.PI * 1.4);
    b.lathe(
        rounded(
            [
                [0.8, 69.4],
                [0.8, 69.7],
                [1.0, 69.8],
                [1.0, 70.0],
                [0.55, 70.0],
            ],
            0.06,
        ),
        MATERIAL.metal,
        [0, 0],
        true,
    );
    b.tube([0, 2.5, 63.5], [0, 4.6, 63.5], 0.1, MATERIAL.metal);
    b.lathe(
        [
            [1e-3, 63.1],
            [0.9, 63.35],
            [1.3, 63.65],
        ],
        MATERIAL.hull,
        [0, 4.8],
        true,
    );
    for (const quad of RCS_QUADS.freighter) {
        rcsQuads(b, quad.r, quad.z, quad.size, quad.offset);
    }
    return b.build();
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
