// Named small bodies with their real orbits and sizes, and where they are at any time.
//
// Source: JPL Small-Body Database API (https://ssd-api.jpl.nasa.gov/sbdb.api, full precision, fetched 2026-12-05):
// heliocentric ecliptic J2000 osculating elements, extent, GM, geometric albedo, rotation period, spectral class.
// Bennu's and Ryugu's elements could only be fetched to three significant figures. Where SBDB gives no GM it is
// estimated from the diameter and an assumed density, and marked so.

import {stateFromElements} from './kepler.js';
import {AU, DEG, JD_J2000, KM, SECONDS_PER_DAY} from './units.js';

/**
 * @typedef {import('../types.js').NamedAsteroid} NamedAsteroid
 * @typedef {import('../types.js').Vec3} Vec3
 */

/** GM of the Sun, m^3/s^2 (DE440); small bodies orbit it alone in this model. */
const MU_SUN = 1.32712440041e20;
const SBDB_EPOCH = 2461200.5;

/**
 * GM of a sphere of this diameter at this density, for bodies SBDB gives no GM for.
 * @param {number} diameterKm
 * @param {number} density kg/m^3
 */
function estimatedMu(diameterKm, density) {
    const r = (diameterKm * KM) / 2;
    return 6.6743e-11 * density * (4 / 3) * Math.PI * r ** 3;
}

/** @type {NamedAsteroid[]} */
export const NAMED_ASTEROIDS = [
    {
        name: 'Ceres',
        group: 'Main Belt, middle',
        a: 2.765552595034094,
        e: 0.07969229514816586,
        i: 10.58802780183462,
        node: 80.24862682043221,
        peri: 73.29421453021587,
        meanAnomaly: 274.4193463761342,
        epoch: SBDB_EPOCH,
        extent: [964.4, 964.2, 891.8],
        mu: 62.6284e9,
        albedo: 0.09,
        rotationHours: 9.07417,
        spectral: 'C',
    },
    {
        name: 'Vesta',
        group: 'Main Belt, inner',
        a: 2.361365965127599,
        e: 0.09020374382834395,
        i: 7.143925545058711,
        node: 103.701293265032,
        peri: 151.4686478221564,
        meanAnomaly: 81.19015607686903,
        epoch: SBDB_EPOCH,
        extent: [569.24, 554.48, 452.66],
        mu: 17.2882844e9,
        albedo: 0.4228,
        rotationHours: 5.3421276322,
        spectral: 'V',
    },
    {
        name: 'Pallas',
        group: 'Main Belt, middle',
        a: 2.769559010737709,
        e: 0.2307000995648547,
        i: 34.93279321851542,
        node: 172.8866193357694,
        peri: 310.9699161652136,
        meanAnomaly: 254.2496521742734,
        epoch: SBDB_EPOCH,
        extent: [568, 532, 448],
        mu: 13.63e9,
        albedo: 0.155,
        rotationHours: 7.8132214,
        spectral: 'B',
    },
    {
        name: 'Hygiea',
        group: 'Main Belt, outer',
        a: 3.150974033963701,
        e: 0.1067092741240963,
        i: 3.829529946447122,
        node: 283.1198927508594,
        peri: 312.4242387344704,
        meanAnomaly: 252.0344242359649,
        epoch: SBDB_EPOCH,
        extent: [407.12, 407.12, 407.12],
        mu: 7e9,
        albedo: 0.0717,
        rotationHours: 13.828,
        spectral: 'C',
    },
    {
        name: 'Psyche',
        group: 'Main Belt, outer',
        a: 2.925720466462538,
        e: 0.1349324738201893,
        i: 3.098749116151128,
        node: 149.9753859305033,
        peri: 230.0326782748359,
        meanAnomaly: 79.76939505329617,
        epoch: SBDB_EPOCH,
        extent: [278, 238, 171],
        mu: 1.601e9,
        albedo: 0.1203,
        rotationHours: 4.196,
        spectral: 'M',
    },
    {
        name: 'Eros',
        group: 'Near-Earth (Amor)',
        a: 1.458243716760167,
        e: 0.2228779627700761,
        i: 10.82854410314273,
        node: 304.2679713350896,
        peri: 178.9181319135911,
        meanAnomaly: 62.51145501986792,
        epoch: SBDB_EPOCH,
        extent: [34.4, 11.2, 11.2],
        mu: 4.463e5,
        albedo: 0.25,
        rotationHours: 5.27,
        spectral: 'S',
    },
    {
        name: 'Itokawa',
        group: 'Near-Earth (Apollo)',
        a: 1.324052284342771,
        e: 0.2801776414987972,
        i: 1.620940810523569,
        node: 69.07449749929083,
        peri: 162.8409022415483,
        meanAnomaly: 170.653905937934,
        epoch: SBDB_EPOCH,
        extent: [0.535, 0.294, 0.209],
        mu: 2.1,
        // SBDB lists no albedo; S-type typical.
        albedo: 0.25,
        rotationHours: 12.132,
        spectral: 'S',
    },
    {
        name: 'Bennu',
        group: 'Near-Earth (Apollo)',
        a: 1.13,
        e: 0.204,
        i: 6.03,
        node: 2.06,
        peri: 66.2,
        meanAnomaly: 102,
        epoch: 2455562.5,
        extent: [0.5047, 0.4918, 0.4567],
        mu: 4.8904,
        albedo: 0.044,
        rotationHours: 4.296061,
        spectral: 'B',
    },
    {
        name: 'Ryugu',
        group: 'Near-Earth (Apollo)',
        a: 1.19,
        e: 0.191,
        i: 5.87,
        node: 251,
        peri: 212,
        meanAnomaly: 62.3,
        epoch: SBDB_EPOCH,
        extent: [1.004, 1.004, 0.876],
        mu: 30,
        albedo: 0.045,
        rotationHours: 7.63262,
        spectral: 'C',
    },
    {
        name: 'Hektor',
        group: 'Jupiter trojan (L4)',
        a: 5.276986092673823,
        e: 0.02434489234275647,
        i: 18.14715224028094,
        node: 342.8018513679027,
        peri: 181.288859678094,
        meanAnomaly: 24.91385327109803,
        epoch: SBDB_EPOCH,
        // Bilobed, about 225 km by its equivalent diameter; the lobes come from the shape generator.
        extent: [370, 195, 195],
        // Estimated: SBDB gives no GM; 1000 kg/m^3 assumed for an icy D-type.
        mu: estimatedMu(225, 1000),
        albedo: 0.025,
        rotationHours: 6.924,
        spectral: 'D',
    },
    {
        name: 'Chiron',
        group: 'Centaur',
        a: 13.68426760850124,
        e: 0.3797656311453571,
        i: 6.930574468846328,
        node: 209.2961258613147,
        peri: 339.2878326589729,
        meanAnomaly: 216.7198966018106,
        epoch: SBDB_EPOCH,
        extent: [166, 166, 166],
        // Estimated: SBDB gives no GM; 1000 kg/m^3 assumed.
        mu: estimatedMu(166, 1000),
        albedo: 0.15,
        rotationHours: 5.918,
        spectral: 'B',
    },
];

/**
 * Heliocentric ecliptic position and velocity of an asteroid at t seconds since J2000, on its osculating Kepler
 * orbit. Bend: planetary perturbations are left out, so after two centuries the orbits keep their shape but the
 * bodies are not where the real ones will be.
 * @param {NamedAsteroid} asteroid
 * @param {number} t
 * @param {Vec3} outPosition
 * @param {Vec3} outVelocity
 */
export function asteroidState(asteroid, t, outPosition, outVelocity) {
    const a = asteroid.a * AU;
    const n = Math.sqrt(MU_SUN / a ** 3);
    const sinceEpoch = t - (asteroid.epoch - JD_J2000) * SECONDS_PER_DAY;
    const elements = {
        a,
        e: asteroid.e,
        i: asteroid.i * DEG,
        node: asteroid.node * DEG,
        peri: asteroid.peri * DEG,
        meanAnomaly: asteroid.meanAnomaly * DEG + n * sinceEpoch,
    };
    stateFromElements(elements, MU_SUN, outPosition, outVelocity);
}

/**
 * Mean radius in m of an asteroid's triaxial extent.
 * @param {NamedAsteroid} asteroid
 */
export function meanRadius(asteroid) {
    const [x, y, z] = asteroid.extent;
    return (Math.cbrt(x * y * z) * KM) / 2;
}
