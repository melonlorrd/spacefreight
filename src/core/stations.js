// The stations: where they are, how they move, and what their markets want. All original, at real places.
//
// Earth–Moon L1 is found from the Moon's distance by Hill's approximation, r = d (1 - (μ_M / 3 μ_E)^(1/3)), about
// 85% of the way to the Moon, and turns with the Moon. Every other station keeps a circular orbit about its host.

import {createStates, updateStates} from './ephemeris.js';
import {KM} from './units.js';

/**
 * @typedef {import('../types.js').BodyDef} BodyDef
 * @typedef {import('../types.js').BodyState} BodyState
 * @typedef {import('../types.js').Vec3} Vec3
 * @typedef {import('../types.js').Station} Station
 */

/** The products a station trades, and their base prices in credits per tonne. */
export const ORES = /** @type {const} */ (['water', 'nickel-iron', 'pgm']);
export const BASE_PRICE = {water: 120, 'nickel-iron': 300, pgm: 30_000_000};

/** @type {Station[]} */
export const STATIONS = [
    {
        name: 'Tsiolkovsky Yard',
        host: 'Earth',
        placement: 'L1',
        radius: 0,
        design: 'yard',
        role: 'Shipyard; best upgrades; pays most for volatiles',
        prices: {water: 3, 'nickel-iron': 1.2, pgm: 1.25},
        fuel: 1.6,
        helium: 1.5,
        shipyard: true,
    },
    {
        name: 'Hall Dock',
        host: 'Mars',
        placement: 'orbit',
        radius: 23_000 * KM,
        design: 'twin',
        role: 'Home port option; metals market',
        prices: {water: 1.8, 'nickel-iron': 1.3, pgm: 1.1},
        fuel: 1.2,
        helium: 1.3,
        shipyard: false,
    },
    {
        name: 'Piazzi Port',
        host: 'Ceres',
        placement: 'orbit',
        radius: 1_500 * KM,
        design: 'tanks',
        role: "The Belt's hub; water is cheap here",
        prices: {water: 0.6, 'nickel-iron': 1.1, pgm: 1},
        fuel: 0.6,
        helium: 1.2,
        shipyard: false,
    },
    {
        name: 'Olbers Depot',
        host: 'Vesta',
        placement: 'orbit',
        radius: 1_000 * KM,
        design: 'refinery',
        role: 'Refinery; pays well for nickel-iron',
        prices: {water: 1, 'nickel-iron': 1.5, pgm: 1},
        fuel: 0.8,
        helium: 1.2,
        shipyard: false,
    },
    {
        name: 'Marius Station',
        host: 'Ganymede',
        placement: 'orbit',
        radius: 4_000 * KM,
        design: 'drum',
        role: 'Jovian hub; trojan contracts; cheap helium-3',
        prices: {water: 0.7, 'nickel-iron': 1.5, pgm: 1.05},
        fuel: 0.7,
        helium: 0.5,
        shipyard: false,
    },
    {
        name: 'Huygens Landing',
        host: 'Titan',
        placement: 'orbit',
        radius: 4_500 * KM,
        design: 'tower',
        role: 'Saturn hub; ring ice; cheap helium-3',
        prices: {water: 0.5, 'nickel-iron': 1.6, pgm: 1.05},
        fuel: 0.6,
        helium: 0.5,
        shipyard: false,
    },
    {
        name: 'Tombaugh Outpost',
        host: 'Pluto',
        placement: 'orbit',
        radius: 5_000 * KM,
        design: 'outpost',
        role: 'Kuiper frontier; high pay, long trips',
        prices: {water: 0.5, 'nickel-iron': 2, pgm: 1.1},
        fuel: 1,
        helium: 1.4,
        shipyard: false,
    },
];

/** How close, m, and how slow relative to the station, m/s, a ship must be to dock at its hub. */
export const DOCK_RANGE = 2_000;
/** Ring radius of each station's habitat, m: the yard is the biggest. */
export const RING_RADIUS = [260, 150, 180, 130, 160, 150, 110];

/**
 * Each design's spin and its solid parts, in units of the ring radius, about the station's axis (z, the berths at +z):
 * bands [inner radius, outer radius, z from, z to] and tori [radius, tube radius, z]. A torus is 1.4 times as tall as
 * it is thick. stationMesh builds the parts; the chase camera keeps out of the solids.
 * @type {Record<import('../types.js').StationDesign, {spins: boolean, bands: number[][], tori: number[][]}>}
 */
export const DESIGNS = {
    yard: {spins: true, bands: [[0, 0.12, -0.5, 0.5]], tori: [[1, 0.09, 0]]},
    twin: {
        spins: true,
        bands: [
            [0, 0.12, -0.95, 0.5],
            [0.2, 0.42, -0.95, -0.5],
        ],
        tori: [
            [1, 0.07, 0.22],
            [1, 0.07, -0.22],
        ],
    },
    tanks: {
        spins: true,
        bands: [
            [0, 0.12, -0.5, 0.5],
            [0.18, 0.42, -0.47, -0.23],
        ],
        tori: [[1, 0.09, 0]],
    },
    refinery: {
        spins: false,
        bands: [
            [0, 0.12, -1.0, 0.5],
            [0, 0.32, -0.82, 0.02],
        ],
        tori: [],
    },
    drum: {
        spins: true,
        bands: [
            [0, 0.12, -0.5, 0.5],
            [0.83, 1.03, -0.2, 0.2],
            [0.15, 0.42, -0.52, -0.28],
        ],
        tori: [],
    },
    tower: {
        spins: true,
        bands: [
            [0, 0.12, -0.5, 0.5],
            [0, 0.17, -1.25, -0.5],
        ],
        tori: [[1, 0.09, 0]],
    },
    outpost: {
        spins: false,
        bands: [
            [0, 0.12, -0.5, 0.5],
            [0, 0.64, -0.09, 0.09],
            [0, 0.27, -1.05, -0.72],
        ],
        tori: [],
    },
};
/** Rings spin for this much gravity at the rim. */
export const RING_GRAVITY = 0.3 * 9.80665;
export const DOCK_SPEED = 2;
/** GM of the Moon and Earth, m^3/s^2 (JPL DE440), for the L1 point. */
const MU_MOON = 4.902800118e12;
const MU_EARTH = 3.98600435507e14;

/**
 * A station's heliocentric position and velocity at the states given.
 * @param {BodyDef[]} bodies
 * @param {BodyState[]} states
 * @param {Station} station
 * @param {number} t seconds since J2000
 * @param {Vec3} outPosition
 * @param {Vec3} outVelocity
 */
export function stationState(bodies, states, station, t, outPosition, outVelocity) {
    const host = bodies.findIndex((b) => b.name === station.host);
    if (host < 0) {
        throw new Error(`station "${station.name}" has unknown host "${station.host}"`);
    }
    const h = states[host];
    if (station.placement === 'L1') {
        const moon = states[bodies.findIndex((b) => b.name === 'Moon')];
        const fraction = 1 - Math.cbrt(MU_MOON / (3 * MU_EARTH));
        for (let k = 0; k < 3; k++) {
            outPosition[k] = h.position[k] + (moon.position[k] - h.position[k]) * fraction;
            outVelocity[k] = h.velocity[k] + (moon.velocity[k] - h.velocity[k]) * fraction;
        }
        return;
    }
    const mu = bodies[host].mu;
    const n = Math.sqrt(mu / station.radius ** 3);
    const angle = n * t;
    // A fixed equatorial pair about the host's pole: its body x and y axes turn with its spin.
    const z = [h.axes[6], h.axes[7], h.axes[8]];
    const node = cross([0, 0, 1], z);
    const e1 = Math.hypot(...node) > 1e-6 ? unit(node) : [1, 0, 0];
    const e2 = cross(z, e1);
    const speed = n * station.radius;
    for (let k = 0; k < 3; k++) {
        outPosition[k] = h.position[k] + station.radius * (Math.cos(angle) * e1[k] + Math.sin(angle) * e2[k]);
        outVelocity[k] = h.velocity[k] + speed * (-Math.sin(angle) * e1[k] + Math.cos(angle) * e2[k]);
    }
}

/**
 * A track for a station, like a target track: position and velocity at any time.
 * @param {BodyDef[]} bodies
 * @param {Station} station
 * @returns {(t: number, outPosition: Vec3, outVelocity: Vec3) => void}
 */
export function stationTrack(bodies, station) {
    const scratch = createStates(bodies);
    return (t, outPosition, outVelocity) => {
        updateStates(bodies, t, scratch);
        stationState(bodies, scratch, station, t, outPosition, outVelocity);
    };
}

/**
 * The station a home port names.
 * @param {import('../types.js').Home} home
 */
export function homeStation(home) {
    return home === 'earth' ? 0 : 1;
}

/**
 * @param {Vec3} a
 * @param {Vec3} b
 * @returns {Vec3}
 */
function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** @param {Vec3} v */
function unit(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return v.map((x) => x / l);
}
