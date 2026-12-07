// The charted small bodies: deterministic catalogues sampled from the real populations' orbital distributions.
// Body i of population p is the same in every game: everything comes from hashes of (p, i).
//
// Distributions: Main Belt a from 2.1 to 3.3 AU with the Kirkwood gaps (3:1, 5:2, 7:3, 2:1 with Jupiter) carved out;
// e and i Rayleigh-distributed (mean e about 0.14, i about 8°). Hildas sit exactly at the 3:2 resonance with Jupiter
// and Plutinos at 3:2 with Neptune, with their resonant angles librating, so they keep their real formations under
// pure Kepler motion. Trojans share Jupiter's orbit ±60° ahead and behind. Sizes follow the collisional power law
// N(>D) ∝ D^-2.5 (Dohnanyi 1969).

import {BODIES} from './bodies.js';
import {hash3} from './noise.js';
import {START_DATE, secondsSinceJ2000} from './time.js';
import {AU, DEG, SECONDS_PER_CENTURY} from './units.js';

/** Charted bodies smaller than this may tumble, km, and this share of them do. */
const TUMBLER_MAX_KM = 5;
const TUMBLER_SHARE = 0.15;

/**
 * @typedef {import('../types.js').BodyDef} BodyDef
 * @typedef {import('../types.js').Shape} Shape
 * @typedef {{population: number, index: number, name: string, a: number, e: number, i: number, node: number,
 *   peri: number, meanAnomaly: number, diameter: number, spectral: string, albedo: number, density: number,
 *   rotationHours: number, form: Shape['form'], topShaped: boolean,
 *   tumble: {nutationDeg: number, precessionHours: number} | null}} Charted
 */

/** Elements are given at the start of the career, when the formations are laid out. */
export const CATALOGUE_EPOCH = secondsSinceJ2000(START_DATE);
const GAPS = [2.5, 2.82, 2.95, 3.27];
const GAP_WIDTH = 0.025;

/**
 * The populations: name, code for designations, how many are charted, and the size range in km.
 * @type {{name: string, code: string, count: number, minKm: number, maxKm: number}[]}
 */
export const POPULATIONS = [
    {name: 'Near-Earth', code: 'N', count: 600, minKm: 0.08, maxKm: 8},
    {name: 'Main Belt', code: 'M', count: 4000, minKm: 0.3, maxKm: 60},
    {name: 'Hilda', code: 'H', count: 400, minKm: 1, maxKm: 40},
    {name: 'Jupiter trojan (L4)', code: 'T', count: 500, minKm: 2, maxKm: 60},
    {name: 'Jupiter trojan (L5)', code: 'U', count: 500, minKm: 2, maxKm: 60},
    {name: 'Centaur', code: 'C', count: 200, minKm: 5, maxKm: 120},
    {name: 'Kuiper belt (classical)', code: 'K', count: 800, minKm: 20, maxKm: 300},
    {name: 'Kuiper belt (plutino)', code: 'P', count: 400, minKm: 20, maxKm: 300},
];

/** Albedo and bulk density (kg/m^3) of each spectral class. */
const CLASS_PROPERTIES = {
    C: {albedo: 0.06, density: 1500},
    S: {albedo: 0.22, density: 2700},
    M: {albedo: 0.15, density: 4500},
    D: {albedo: 0.05, density: 1200},
    I: {albedo: 0.12, density: 900},
};

/** @type {Map<number, Charted[]>} */
const CACHE = new Map();

/**
 * All charted bodies of a population, generated on first use.
 * @param {number} population
 * @returns {Charted[]}
 */
export function catalogue(population) {
    let list = CACHE.get(population);
    if (!list) {
        list = Array.from({length: POPULATIONS[population].count}, (_, i) => charted(population, i));
        CACHE.set(population, list);
    }
    return list;
}

/** @type {Charted[] | null} */
let everyCharted = null;

/** Every charted body in every population, generated on first use; the same list each call (never change it). */
export function allCharted() {
    everyCharted ??= POPULATIONS.flatMap((_, p) => catalogue(p));
    return everyCharted;
}

/**
 * One charted body, from hashes of its population and index.
 * @param {number} population
 * @param {number} index
 * @returns {Charted}
 */
export function charted(population, index) {
    let k = 0;
    const random = () => hash3(population, index, k++, 7919);
    const rayleigh = (/** @type {number} */ sigma) => sigma * Math.sqrt(-2 * Math.log(1 - random() * 0.999));
    const pop = POPULATIONS[population];
    const jupiter = longitudes('Jupiter');
    const neptune = longitudes('Neptune');
    let a;
    let e;
    let i;
    let lambda = random() * 360;
    let longPeri = random() * 360;
    switch (pop.code) {
        case 'N': {
            a = 0.9 + random() * 1.3;
            const lowest = Math.max(0.02, 1 - 1.3 / a);
            e = lowest + random() * (0.75 - lowest);
            i = rayleigh(10);
            break;
        }
        case 'M': {
            a = mainBeltA(random);
            e = Math.min(0.35, rayleigh(0.11));
            i = Math.min(35, rayleigh(7));
            break;
        }
        case 'H': {
            // Exactly 3:2 with Jupiter; the resonant angle 3λ_J − 2λ − ϖ librates about zero.
            a = jupiter.a * (2 / 3) ** (2 / 3);
            e = 0.08 + random() * 0.22;
            i = rayleigh(8);
            longPeri = 3 * jupiter.lambda - 2 * lambda + (random() - 0.5) * 60;
            break;
        }
        case 'T':
        case 'U': {
            // Sharing Jupiter's orbit, 60° ahead (L4) or behind (L5), spread as the clouds are.
            a = jupiter.a * (1 + (random() - 0.5) * 0.002);
            e = Math.min(0.15, rayleigh(0.06));
            i = Math.min(35, rayleigh(12));
            lambda = jupiter.lambda + (pop.code === 'T' ? 60 : -60) + (random() - 0.5) * 40;
            break;
        }
        case 'C': {
            a = 6 + random() * 19;
            e = 0.2 + random() * 0.4;
            i = rayleigh(12);
            break;
        }
        case 'K': {
            a = 42 + random() * 5.5;
            e = Math.min(0.15, rayleigh(0.05));
            i = random() < 0.7 ? rayleigh(2.5) : rayleigh(14);
            break;
        }
        default: {
            // Plutinos: exactly 3:2 with Neptune; the resonant angle 3λ − 2λ_N − ϖ librates about 180°.
            a = neptune.a * (3 / 2) ** (2 / 3);
            e = 0.1 + random() * 0.2;
            i = rayleigh(10);
            longPeri = 3 * lambda - 2 * neptune.lambda - 180 + (random() - 0.5) * 80;
        }
    }
    const node = random() * 360;
    const diameter = powerLawDiameter(pop.minKm, pop.maxKm, random());
    const spectral = spectralClass(pop.code, a, random());
    const props = CLASS_PROPERTIES[/** @type {keyof typeof CLASS_PROPERTIES} */ (spectral)];
    const rotationHours = Math.max(diameter > 0.2 ? 2.2 : 0.3, Math.exp(Math.log(6) + (random() - 0.5) * 2.4));
    const formRoll = random();
    /** @type {Shape['form']} */
    const form = diameter > 200 ? 'spheroid' : formRoll < 0.6 ? 'rubble' : formRoll < 0.85 ? 'monolith' : 'binary';
    // Bend: small bodies whose spin has not damped tumble, slowly (Pravec et al. 2005, Icarus 173). The share and
    // periods here are drawn loosely after that survey, not fitted to it; only population statistics are affected.
    const tumbles = diameter < TUMBLER_MAX_KM && form !== 'binary' && random() < TUMBLER_SHARE;
    const tumble = tumbles ? {nutationDeg: 20 + random() * 50, precessionHours: 20 + random() * 180} : null;
    return {
        population,
        index,
        name: `KV-${pop.code}${String(index).padStart(4, '0')}`,
        a,
        e,
        i,
        node,
        peri: wrap(longPeri - node),
        meanAnomaly: wrap(lambda - longPeri),
        diameter,
        spectral,
        albedo: props.albedo * (0.7 + 0.6 * random()),
        density: props.density,
        rotationHours,
        form,
        topShaped: form === 'rubble' && rotationHours < 4 && !tumble,
        tumble,
    };
}

/**
 * Sizes from N(>D) ∝ D^-2.5 between the limits, by inverting the cumulative distribution.
 * @param {number} minKm
 * @param {number} maxKm
 * @param {number} u uniform in [0, 1)
 */
export function powerLawDiameter(minKm, maxKm, u) {
    const ratio = (minKm / maxKm) ** 2.5;
    return minKm * (1 - u * (1 - ratio)) ** (-1 / 2.5);
}

/**
 * A Main Belt semi-major axis in AU: density rising to 2.7 AU and falling off, with the Kirkwood gaps cleared.
 * @param {() => number} random
 */
function mainBeltA(random) {
    for (;;) {
        const a = 2.1 + random() * 1.2;
        const density = Math.exp(-(((a - 2.75) / 0.45) ** 2));
        const inGap = GAPS.some((g) => Math.abs(a - g) < GAP_WIDTH);
        if (!inGap && random() < density) {
            return a;
        }
    }
}

/**
 * Spectral class by where a body lives: S-types dominate the inner belt, C-types the outer, D and P beyond, icy
 * bodies in the outer system; a few M-types throughout the belt.
 * @param {string} code
 * @param {number} a AU
 * @param {number} u
 */
function spectralClass(code, a, u) {
    if (code === 'C' || code === 'K' || code === 'P') {
        return 'I';
    }
    if (code === 'H' || code === 'T' || code === 'U') {
        return 'D';
    }
    const sFraction = code === 'N' ? 0.5 : Math.max(0.15, Math.min(0.7, 0.7 - (a - 2.3) * 0.6));
    if (u < 0.05) {
        return 'M';
    }
    return u < 0.05 + sFraction ? 'S' : 'C';
}

/**
 * Semi-major axis (AU) and mean longitude (deg) of a planet at the catalogue epoch, from its Standish row.
 * @param {string} name
 */
function longitudes(name) {
    const body = BODIES.find((b) => b.name === name);
    if (body?.orbit?.kind !== 'standish') {
        throw new Error(`no Standish orbit for "${name}"`);
    }
    const T = CATALOGUE_EPOCH / SECONDS_PER_CENTURY;
    return {a: body.orbit.at[0] + body.orbit.rate[0] * T, lambda: wrap(body.orbit.at[3] + body.orbit.rate[3] * T)};
}

/** @param {number} deg */
function wrap(deg) {
    return ((deg % 360) + 360) % 360;
}

/**
 * The charted body as a body of the solar system, orbiting the Sun.
 * @param {Charted} body
 * @returns {{name: string, a: number, e: number, i: number, node: number, peri: number, meanAnomaly: number}}
 */
export function elementsOf(body) {
    return {
        name: body.name,
        a: body.a * AU,
        e: body.e,
        i: body.i * DEG,
        node: body.node * DEG,
        peri: body.peri * DEG,
        meanAnomaly: body.meanAnomaly * DEG,
    };
}
