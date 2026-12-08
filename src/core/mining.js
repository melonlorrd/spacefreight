// Mining a small body: what it is made of, surveying it from orbit, sampling the site once anchored, and drilling.
//
// Composition by spectral class is the mass fraction of each product in excavated regolith, after the bulk
// estimates for carbonaceous (hydrated, a few percent to 20% water), stony (10–30% metal), metallic (mostly
// nickel-iron with tens of ppm of platinum-group metals) and icy bodies. The site's grade scales it by 0.4 to 1.6,
// from 3D noise through the body, so where you land matters. Silicate waste is ejected as tailings.

import {gradientNoise} from './noise.js';

/**
 * @typedef {import('../types.js').Ore} Ore
 * @typedef {import('../types.js').BodyDef} BodyDef
 * @typedef {import('../types.js').Ship} Ship
 */

/** @type {Record<string, Record<Ore, number>>} */
export const COMPOSITION = {
    C: {water: 0.12, 'nickel-iron': 0.04, pgm: 5e-7},
    B: {water: 0.1, 'nickel-iron': 0.04, pgm: 5e-7},
    S: {water: 0.01, 'nickel-iron': 0.2, pgm: 5e-6},
    M: {water: 0, 'nickel-iron': 0.85, pgm: 5e-5},
    V: {water: 0.005, 'nickel-iron': 0.03, pgm: 1e-6},
    D: {water: 0.25, 'nickel-iron': 0.02, pgm: 5e-7},
    I: {water: 0.6, 'nickel-iron': 0.01, pgm: 0},
};

/** Raw regolith a standard rig excavates, kg/s (60 t/h), slowed by metal: Ni-Fe is far harder to cut than ice. */
export const DIG_RATE = 60_000 / 3600;
/** The products by value per kilogram: the processor's order when no contract wants one. */
export const BY_VALUE = /** @type {Ore[]} */ (['pgm', 'nickel-iron', 'water']);
/** Below this condition the rig is worn out and the drill stops (it slows as it wears and never quite reaches 0). */
export const RIG_WORN = 0.05;
/** Waste heat of a working rig and processor, W. */
export const RIG_HEAT = 4e6;
/** Rig condition lost per kilogram of regolith dug: a rig lasts about 2,000 t between overhauls. */
const RIG_WEAR = 1 / 2e6;
export const RIG_LIFE = 1 / RIG_WEAR;
/** Time a spectrometer pass takes in range, s, and its range in body radii. */
export const SURVEY_TIME = 3600;
export const SURVEY_RANGE = 30;

/**
 * Mass fractions of each product for a body, from its spectral class.
 * @param {BodyDef} body
 */
export function compositionOf(body) {
    const spectral = body.look.shape?.spectral ?? 'C';
    return COMPOSITION[spectral] ?? COMPOSITION.C;
}

/**
 * The site grade, 0.4 to 1.6, at a point in the body frame: the ore's richness there.
 * @param {BodyDef} body
 * @param {import('../types.js').Vec3} local
 */
export function siteGrade(body, local) {
    const seed = body.look.shape?.seed ?? 0;
    const scale = 3 / body.radius;
    const n = gradientNoise(local[0] * scale, local[1] * scale, local[2] * scale, seed + 404);
    return Math.max(0.4, Math.min(1.6, 1 + n * 0.8));
}

/**
 * Digs for dt seconds: excavates regolith, keeps the products given, in that order, up to the hold's free space, and
 * wears the rig. The rest go to tailings. Returns the kilograms of each product won.
 * @param {Ship} ship
 * @param {BodyDef} body
 * @param {number} grade
 * @param {number} dt
 * @param {Ore[]} [order] which products to keep; by default all, by value
 * @returns {Record<Ore, number>}
 */
export function dig(ship, body, grade, dt, order = BY_VALUE) {
    const fractions = compositionOf(body);
    const rate = DIG_RATE * ship.kit.drill * (1 - 0.6 * fractions['nickel-iron']) * ship.condition.rig;
    const raw = rate * dt;
    /** @type {Record<Ore, number>} */
    const won = {water: 0, 'nickel-iron': 0, pgm: 0};
    let space = Math.max(0, ship.kit.cargoCapacity - ship.cargoMass);
    for (const ore of order) {
        const amount = Math.min(space, raw * fractions[ore] * grade);
        won[ore] = amount;
        ship.cargo[ore] += amount;
        space -= amount;
    }
    ship.cargoMass = cargoTotal(ship);
    ship.condition.rig = Math.max(0, ship.condition.rig - raw * RIG_WEAR);
    return won;
}

/**
 * Everything in the hold, kg.
 * @param {Ship} ship
 */
export function cargoTotal(ship) {
    return ship.cargo.water + ship.cargo['nickel-iron'] + ship.cargo.pgm + ship.cargo.freight;
}
