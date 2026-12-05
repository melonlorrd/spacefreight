// The real solar system: physical constants, orbits, rotation and how each body looks.
//
// Sources:
// - Orbits of the planets: E. M. Standish, "Keplerian Elements for Approximate Positions of the Major Planets", JPL,
//   Tables 2a and 2b (3000 BC to 3000 AD). These give system barycentres; the Earth row is the Earth–Moon barycentre.
// - The Moon's mean elements: J. Meeus, "Astronomical Algorithms" (2nd ed.), chapter 47.
// - GM values: JPL DE440 and the JPL planetary satellite physical parameters.
// - Radii, poles and rotation: IAU WGCCRE report (Archinal et al. 2018).
// - Other moons' mean elements: JPL planetary satellite mean elements, rounded.

import {KM} from './units.js';

/** General precession in longitude, deg per Julian century (IAU 2006). */
const PRECESSION = 5029.0966 / 3600;

/**
 * @typedef {import('../types.js').BodyDef} BodyDef
 * @typedef {import('../types.js').Look} Look
 */

/** @param {Partial<Look> & Pick<Look, 'style' | 'albedo' | 'base'>} look */
function lookOf(look) {
    return {accent: look.base, seed: 0, ...look};
}

/** @type {BodyDef[]} */
export const BODIES = [
    {
        name: 'Sun',
        kind: 'star',
        parent: null,
        mu: 1.32712440041e20,
        muSystem: 1.32712440041e20,
        radius: 695_700 * KM,
        polarRadius: 695_700 * KM,
        j2: 0,
        orbit: null,
        pole: {ra: 286.13, dec: 63.87, w: 84.176, wRate: 14.1844},
        locked: false,
        look: lookOf({style: 'sun', albedo: 0, base: [1, 1, 1]}),
    },
    {
        name: 'Mercury',
        kind: 'planet',
        parent: 'Sun',
        mu: 2.2031868e13,
        muSystem: 2.2031868e13,
        radius: 2440.53 * KM,
        polarRadius: 2438.26 * KM,
        j2: 0,
        orbit: {
            kind: 'standish',
            at: [0.38709843, 0.20563661, 7.00559432, 252.25166724, 77.45771895, 48.33961819],
            rate: [0, 0.00002123, -0.00590158, 149472.67486623, 0.1594001, -0.12214182],
        },
        pole: {ra: 281.0103, raRate: -0.0328, dec: 61.4155, decRate: -0.0049, w: 329.5988, wRate: 6.1385108},
        locked: false,
        look: lookOf({style: 'rocky', albedo: 0.142, base: [0.42, 0.4, 0.38], accent: [0.3, 0.29, 0.28], seed: 11}),
    },
    {
        name: 'Venus',
        kind: 'planet',
        parent: 'Sun',
        mu: 3.24858592e14,
        muSystem: 3.24858592e14,
        radius: 6051.8 * KM,
        polarRadius: 6051.8 * KM,
        j2: 0,
        orbit: {
            kind: 'standish',
            at: [0.72332102, 0.00676399, 3.39777545, 181.9797085, 131.76755713, 76.67261496],
            rate: [-0.00000026, -0.00005107, 0.00043494, 58517.8156026, 0.05679648, -0.27274174],
        },
        pole: {ra: 272.76, dec: 67.16, w: 160.2, wRate: -1.4813688},
        locked: false,
        look: lookOf({
            style: 'venus',
            albedo: 0.689,
            base: [0.9, 0.82, 0.62],
            accent: [0.78, 0.66, 0.45],
            seed: 12,
            atmosphere: {height: 250 * KM, scaleHeight: 15.9 * KM, rayleigh: [2.0e-6, 1.6e-6, 1.0e-6], mie: 4e-6, mieColor: [1, 0.85, 0.6]},
        }),
    },
    {
        name: 'Earth',
        kind: 'planet',
        parent: 'Sun',
        mu: 3.986004418e14,
        muSystem: 4.0350325e14,
        radius: 6378.137 * KM,
        polarRadius: 6356.752 * KM,
        j2: 1.08263e-3,
        orbit: {
            kind: 'standish',
            at: [1.00000018, 0.01673163, -0.00054346, 100.46691572, 102.93005885, -5.11260389],
            rate: [-0.00000003, -0.00003661, -0.01337178, 35999.37306329, 0.3179526, -0.24123856],
        },
        pole: {ra: 0, raRate: -0.641, dec: 90, decRate: -0.557, w: 190.147, wRate: 360.9856235},
        locked: false,
        look: lookOf({
            style: 'earth',
            albedo: 0.3,
            base: [0.02, 0.05, 0.12],
            accent: [0.24, 0.22, 0.14],
            seed: 3,
            atmosphere: {height: 100 * KM, scaleHeight: 8.5 * KM, rayleigh: [5.8e-6, 13.5e-6, 33.1e-6], mie: 2e-6},
        }),
    },
    {
        name: 'Mars',
        kind: 'planet',
        parent: 'Sun',
        mu: 4.2828375e13,
        muSystem: 4.2828375e13,
        radius: 3396.19 * KM,
        polarRadius: 3376.2 * KM,
        j2: 1.96045e-3,
        orbit: {
            kind: 'standish',
            at: [1.52371243, 0.09336511, 1.85181869, -4.56813164, -23.91744784, 49.71320984],
            rate: [0.00000097, 0.00009149, -0.00724757, 19140.29934243, 0.45223625, -0.26852431],
        },
        pole: {ra: 317.269202, raRate: -0.10927547, dec: 54.432516, decRate: -0.05827105, w: 176.049863, wRate: 350.891982443297},
        locked: false,
        look: lookOf({
            style: 'mars',
            albedo: 0.17,
            base: [0.55, 0.27, 0.13],
            accent: [0.22, 0.14, 0.1],
            seed: 4,
            atmosphere: {
                height: 80 * KM,
                scaleHeight: 11.1 * KM,
                rayleigh: [0.4e-6, 0.3e-6, 0.25e-6],
                mie: 1.2e-6,
                mieColor: [1, 0.7, 0.45],
            },
        }),
    },
    {
        name: 'Jupiter',
        kind: 'planet',
        parent: 'Sun',
        mu: 1.26686534e17,
        muSystem: 1.26712764e17,
        radius: 71_492 * KM,
        polarRadius: 66_854 * KM,
        j2: 1.4736e-2,
        orbit: {
            kind: 'standish',
            at: [5.20248019, 0.0485359, 1.29861416, 34.33479152, 14.27495244, 100.29282654],
            rate: [-0.00002864, 0.00018026, -0.00322699, 3034.90371757, 0.18199196, 0.13024619],
            extra: [-0.00012452, 0.0606406, -0.35635438, 38.35125],
        },
        pole: {ra: 268.056595, raRate: -0.006499, dec: 64.495303, decRate: 0.002413, w: 284.95, wRate: 870.536},
        locked: false,
        look: lookOf({
            style: 'gas',
            albedo: 0.538,
            base: [0.85, 0.75, 0.6],
            accent: [0.6, 0.38, 0.24],
            seed: 5,
            atmosphere: {height: 1000 * KM, scaleHeight: 27 * KM, rayleigh: [0.3e-6, 0.4e-6, 0.6e-6], mie: 0.2e-6},
        }),
    },
    {
        name: 'Saturn',
        kind: 'planet',
        parent: 'Sun',
        mu: 3.7931187e16,
        muSystem: 3.7940585e16,
        radius: 60_268 * KM,
        polarRadius: 54_364 * KM,
        j2: 1.6298e-2,
        orbit: {
            kind: 'standish',
            at: [9.54149883, 0.05550825, 2.49424102, 50.07571329, 92.86136063, 113.63998702],
            rate: [-0.00003065, -0.00032044, 0.00451969, 1222.11494724, 0.54179478, -0.25015002],
            extra: [0.00025899, -0.13434469, 0.87320147, 38.35125],
        },
        pole: {ra: 40.589, raRate: -0.036, dec: 83.537, decRate: -0.004, w: 38.9, wRate: 810.7939024},
        locked: false,
        look: lookOf({
            style: 'gas',
            albedo: 0.499,
            base: [0.86, 0.78, 0.6],
            accent: [0.72, 0.6, 0.42],
            seed: 6,
            atmosphere: {height: 1000 * KM, scaleHeight: 59.5 * KM, rayleigh: [0.3e-6, 0.4e-6, 0.6e-6], mie: 0.2e-6},
            rings: {inner: 66_900 * KM, outer: 140_220 * KM},
        }),
    },
    {
        name: 'Uranus',
        kind: 'planet',
        parent: 'Sun',
        mu: 5.793939e15,
        muSystem: 5.794556e15,
        radius: 25_559 * KM,
        polarRadius: 24_973 * KM,
        j2: 3.343e-3,
        orbit: {
            kind: 'standish',
            at: [19.18797948, 0.0468574, 0.77298127, 314.20276625, 172.43404441, 73.96250215],
            rate: [-0.00020455, -0.0000155, -0.00180155, 428.49512595, 0.09266985, 0.05739699],
            extra: [0.00058331, -0.97731848, 0.17689245, 7.67025],
        },
        pole: {ra: 257.311, dec: -15.175, w: 203.81, wRate: -501.1600928},
        locked: false,
        look: lookOf({style: 'ice-giant', albedo: 0.488, base: [0.62, 0.82, 0.86], accent: [0.55, 0.75, 0.8], seed: 7}),
    },
    {
        name: 'Neptune',
        kind: 'planet',
        parent: 'Sun',
        mu: 6.835099e15,
        muSystem: 6.836527e15,
        radius: 24_764 * KM,
        polarRadius: 24_341 * KM,
        j2: 3.411e-3,
        orbit: {
            kind: 'standish',
            at: [30.06952752, 0.00895439, 1.7700552, 304.22289287, 46.68158724, 131.78635853],
            rate: [0.00006447, 0.00000818, 0.000224, 218.46515314, 0.01009938, -0.00606302],
            extra: [-0.00041348, 0.68346318, -0.10162547, 7.67025],
        },
        pole: {ra: 299.36, dec: 43.46, w: 249.978, wRate: 541.1397757},
        locked: false,
        look: lookOf({style: 'ice-giant', albedo: 0.442, base: [0.25, 0.42, 0.85], accent: [0.2, 0.32, 0.7], seed: 8}),
    },
    {
        name: 'Pluto',
        kind: 'dwarf',
        parent: 'Sun',
        mu: 8.6996e11,
        muSystem: 9.755e11,
        radius: 1188.3 * KM,
        polarRadius: 1188.3 * KM,
        j2: 0,
        orbit: {
            kind: 'standish',
            at: [39.48686035, 0.24885238, 17.1410426, 238.96535011, 224.09702598, 110.30167986],
            rate: [0.00449751, 0.00006016, 0.00000501, 145.18042903, -0.00968827, -0.00809981],
            extra: [-0.01262724, 0, 0, 0],
        },
        pole: {ra: 132.993, dec: -6.163, w: 302.695, wRate: 56.3625225},
        locked: false,
        look: lookOf({style: 'icy', albedo: 0.52, base: [0.85, 0.72, 0.58], accent: [0.45, 0.25, 0.15], seed: 9}),
    },
    moon(
        'Moon',
        'Earth',
        4.9028001e12,
        1737.4,
        {
            kind: 'mean',
            frame: 'ecliptic',
            a: 384_400,
            e: 0.0549,
            i: 5.145,
            // Meeus's longitudes are of date; subtracting general precession (5029.0966"/century) refers them to the
            // fixed J2000 equinox. The slow tilt of the ecliptic itself (under 0.02°/century) is left out.
            node: 125.0445479,
            nodeRate: -1934.1362891 - PRECESSION,
            longPeri: 83.3532465,
            longPeriRate: 4069.0137287 - PRECESSION,
            meanLongitude: 218.3164477,
            meanLongitudeRate: 481267.88123421 - PRECESSION,
        },
        lookOf({style: 'rocky', albedo: 0.12, base: [0.36, 0.35, 0.33], accent: [0.16, 0.16, 0.16], seed: 21}),
    ),
    moon(
        'Phobos',
        'Mars',
        7.087e5,
        11.08,
        equatorial(9376, 0.0151, 1.075, 35.1),
        lookOf({style: 'rocky', albedo: 0.071, base: [0.22, 0.2, 0.18], seed: 22}),
    ),
    moon(
        'Deimos',
        'Mars',
        9.62e4,
        6.2,
        equatorial(23_463, 0.00033, 1.788, 210.4),
        lookOf({style: 'rocky', albedo: 0.068, base: [0.26, 0.23, 0.2], seed: 23}),
    ),
    moon(
        'Io',
        'Jupiter',
        5.959916e12,
        1821.6,
        equatorial(421_700, 0.0041, 0.05, 200.4),
        lookOf({style: 'io', albedo: 0.63, base: [0.9, 0.82, 0.38], accent: [0.55, 0.2, 0.05], seed: 24}),
    ),
    moon(
        'Europa',
        'Jupiter',
        3.202739e12,
        1560.8,
        equatorial(671_034, 0.009, 0.47, 36.0),
        lookOf({style: 'icy', albedo: 0.67, base: [0.9, 0.86, 0.78], accent: [0.55, 0.35, 0.22], seed: 25}),
    ),
    moon(
        'Ganymede',
        'Jupiter',
        9.887834e12,
        2634.1,
        equatorial(1_070_412, 0.0013, 0.2, 318.0),
        lookOf({style: 'icy', albedo: 0.43, base: [0.6, 0.56, 0.5], accent: [0.32, 0.29, 0.26], seed: 26}),
    ),
    moon(
        'Callisto',
        'Jupiter',
        7.179289e12,
        2410.3,
        equatorial(1_882_709, 0.0074, 0.192, 102.9),
        lookOf({style: 'rocky', albedo: 0.22, base: [0.33, 0.3, 0.26], accent: [0.6, 0.58, 0.55], seed: 27}),
    ),
    moon(
        'Enceladus',
        'Saturn',
        7.211e9,
        252.1,
        equatorial(237_948, 0.0047, 0.009, 52.0),
        lookOf({style: 'icy', albedo: 0.99, base: [0.97, 0.97, 0.98], accent: [0.7, 0.8, 0.9], seed: 28}),
    ),
    moon(
        'Rhea',
        'Saturn',
        1.539e11,
        763.8,
        equatorial(527_108, 0.001, 0.345, 245.0),
        lookOf({style: 'rocky', albedo: 0.7, base: [0.78, 0.76, 0.74], accent: [0.6, 0.58, 0.56], seed: 29}),
    ),
    moon(
        'Titan',
        'Saturn',
        8.978138e12,
        2574.7,
        equatorial(1_221_870, 0.0288, 0.348, 168.0),
        lookOf({
            style: 'titan',
            albedo: 0.22,
            base: [0.75, 0.52, 0.2],
            accent: [0.5, 0.33, 0.12],
            seed: 30,
            atmosphere: {height: 600 * KM, scaleHeight: 21 * KM, rayleigh: [0.3e-6, 0.5e-6, 0.9e-6], mie: 3e-6, mieColor: [1, 0.65, 0.25]},
        }),
    ),
    moon(
        'Iapetus',
        'Saturn',
        1.2055e11,
        734.5,
        equatorial(3_560_820, 0.0286, 8.3, 300.0),
        lookOf({style: 'rocky', albedo: 0.3, base: [0.8, 0.78, 0.74], accent: [0.08, 0.06, 0.05], seed: 31}),
    ),
    moon(
        'Triton',
        'Neptune',
        1.4276e12,
        1353.4,
        equatorial(354_759, 0.000016, 156.885, 264.8),
        lookOf({style: 'icy', albedo: 0.76, base: [0.86, 0.8, 0.78], accent: [0.7, 0.55, 0.5], seed: 32}),
    ),
    moon(
        'Charon',
        'Pluto',
        1.058e11,
        606,
        equatorial(19_596, 0, 0, 147.8),
        lookOf({style: 'icy', albedo: 0.41, base: [0.55, 0.53, 0.52], accent: [0.35, 0.2, 0.15], seed: 33}),
    ),
];

/**
 * Index of a body by name; throws on unknown names.
 * @param {BodyDef[]} bodies
 * @param {string} name
 */
export function bodyIndex(bodies, name) {
    const index = bodies.findIndex((b) => b.name === name);
    if (index < 0) {
        throw new Error(`unknown body "${name}"`);
    }
    return index;
}

/**
 * A tidally locked moon: one face to its parent, so its body frame follows its orbit.
 * @param {string} name
 * @param {string} parent
 * @param {number} mu
 * @param {number} radiusKm
 * @param {import('../types.js').MeanOrbit} orbit
 * @param {Look} look
 * @returns {BodyDef}
 */
function moon(name, parent, mu, radiusKm, orbit, look) {
    return {
        name,
        kind: 'moon',
        parent,
        mu,
        muSystem: mu,
        radius: radiusKm * KM,
        polarRadius: radiusKm * KM,
        j2: 0,
        orbit,
        pole: null,
        locked: true,
        look,
    };
}

/**
 * Mean elements in the parent's equatorial plane.
 * Bend: the mean longitude at J2000 is a fixed made-up phase, not the real one, so these moons are not where they
 * really are on a given date. Their orbits, periods and sizes are real.
 * @param {number} aKm
 * @param {number} e
 * @param {number} iDeg
 * @param {number} meanLongitude
 * @returns {import('../types.js').MeanOrbit}
 */
function equatorial(aKm, e, iDeg, meanLongitude) {
    return {kind: 'mean', frame: 'equator', a: aKm, e, i: iDeg, node: 0, longPeri: 0, meanLongitude};
}
