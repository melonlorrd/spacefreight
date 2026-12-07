// Where every body is at a given time: heliocentric ecliptic J2000 position, velocity and body-fixed axes.
//
// Planets come from Standish's elements (system barycentres), moons from mean elements about their planet, and each
// planet is then moved off its barycentre by its moons' share. Rotation follows the IAU WGCCRE model.

import {stateFromElements} from './kepler.js';
import {mul, rotX, rotZ} from './math/mat.js';
import {AU, DEG, KM, OBLIQUITY_J2000, SECONDS_PER_CENTURY, SECONDS_PER_DAY} from './units.js';

/**
 * @typedef {import('../types.js').BodyDef} BodyDef
 * @typedef {import('../types.js').BodyState} BodyState
 * @typedef {import('../types.js').Mat3} Mat3
 * @typedef {import('../types.js').Vec3} Vec3
 */

/** ICRF equatorial to ecliptic J2000. */
const EQUATORIAL_TO_ECLIPTIC = rotX(-OBLIQUITY_J2000);
const IDENTITY = /** @type {Mat3} */ ([1, 0, 0, 0, 1, 0, 0, 0, 1]);
/** GM of the Sun, m^3/s^2 (DE440): small bodies orbit it alone in this model. */
const MU_SUN = 1.32712440041e20;
/** Half-width of the central difference for planet velocities, s: truncation and rounding errors both stay under 1 mm/s. */
const VELOCITY_STEP = 3600;
const SCRATCH_AHEAD = [0, 0, 0];
const SCRATCH_BEHIND = [0, 0, 0];
const SCRATCH_VELOCITY = [0, 0, 0];

/** @type {WeakMap<BodyDef[], {parent: number[], moons: number[][]}>} */
const TREES = new WeakMap();

/**
 * Fresh states for every body, at the origin until updated.
 * @param {BodyDef[]} bodies
 * @returns {BodyState[]}
 */
export function createStates(bodies) {
    return bodies.map(() => ({position: [0, 0, 0], velocity: [0, 0, 0], axes: [...IDENTITY]}));
}

const SCRATCH_REL = [0, 0, 0];
const SCRATCH_REL_V = [0, 0, 0];

/**
 * Fills states with every body's state at t seconds since J2000.
 * @param {BodyDef[]} bodies
 * @param {number} t
 * @param {BodyState[]} states
 * @param {{axes?: boolean, velocities?: boolean}} [options] false skips that work, for gravity evaluations that only
 *   need positions
 */
export function updateStates(bodies, t, states, {axes = true, velocities = true} = {}) {
    const tree = treeOf(bodies);
    const centuries = t / SECONDS_PER_CENTURY;
    const rel = [0, 0, 0];
    const relV = [0, 0, 0];
    for (let i = 0; i < bodies.length; i++) {
        const orbit = bodies[i].orbit;
        if (orbit?.kind === 'standish') {
            if (velocities) {
                standishState(orbit, centuries, states[i].position, states[i].velocity);
            } else {
                standishPosition(orbit, centuries, states[i].position);
            }
        } else if (orbit?.kind === 'kepler') {
            keplerState(orbit, t, states[i].position, states[i].velocity);
        } else if (orbit === null) {
            states[i].position.fill(0);
            states[i].velocity.fill(0);
        }
    }
    for (let p = 0; p < bodies.length; p++) {
        const moons = tree.moons[p];
        if (moons.length === 0) {
            continue;
        }
        const planet = states[p];
        const barycentre = [...planet.position];
        const barycentreV = [...planet.velocity];
        const shift = [0, 0, 0];
        const shiftV = [0, 0, 0];
        for (const m of moons) {
            moonRelativeState(bodies[m], bodies[p], centuries, rel, relV);
            const share = bodies[m].mu / bodies[p].muSystem;
            for (let k = 0; k < 3; k++) {
                states[m].position[k] = rel[k];
                states[m].velocity[k] = relV[k];
                shift[k] += share * rel[k];
                shiftV[k] += share * relV[k];
            }
        }
        for (let k = 0; k < 3; k++) {
            planet.position[k] = barycentre[k] - shift[k];
            planet.velocity[k] = barycentreV[k] - shiftV[k];
        }
        for (const m of moons) {
            for (let k = 0; k < 3; k++) {
                states[m].position[k] += planet.position[k];
                states[m].velocity[k] += planet.velocity[k];
            }
        }
    }
    if (axes) {
        for (let i = 0; i < bodies.length; i++) {
            const parent = tree.parent[i];
            states[i].axes = bodies[i].locked && parent >= 0 ? lockedAxes(states[i], states[parent]) : poleAxes(bodies[i], t);
        }
    }
    return states;
}

/**
 * One body's state at t, as updateStates gives it, computing only its own system (its planet and that planet's
 * moons) rather than every body: for tracks that sample one body many times.
 * @param {BodyDef[]} bodies
 * @param {number} index
 * @param {number} t
 * @param {Vec3} outPosition
 * @param {Vec3} outVelocity
 */
export function bodyState(bodies, index, t, outPosition, outVelocity) {
    const tree = treeOf(bodies);
    const moon = bodies[index].kind === 'moon';
    const planet = moon ? tree.parent[index] : index;
    const orbit = bodies[planet].orbit;
    const centuries = t / SECONDS_PER_CENTURY;
    if (orbit?.kind === 'standish') {
        standishState(orbit, centuries, outPosition, outVelocity);
    } else if (orbit?.kind === 'kepler') {
        keplerState(orbit, t, outPosition, outVelocity);
    } else {
        outPosition.fill(0);
        outVelocity.fill(0);
    }
    const rel = SCRATCH_REL;
    const relV = SCRATCH_REL_V;
    let ownX = 0;
    let ownY = 0;
    let ownZ = 0;
    let ownVX = 0;
    let ownVY = 0;
    let ownVZ = 0;
    for (const m of tree.moons[planet]) {
        moonRelativeState(bodies[m], bodies[planet], centuries, rel, relV);
        const share = bodies[m].mu / bodies[planet].muSystem;
        for (let k = 0; k < 3; k++) {
            outPosition[k] -= share * rel[k];
            outVelocity[k] -= share * relV[k];
        }
        if (m === index) {
            [ownX, ownY, ownZ, ownVX, ownVY, ownVZ] = [rel[0], rel[1], rel[2], relV[0], relV[1], relV[2]];
        }
    }
    outPosition[0] += ownX;
    outPosition[1] += ownY;
    outPosition[2] += ownZ;
    outVelocity[0] += ownVX;
    outVelocity[1] += ownVY;
    outVelocity[2] += ownVZ;
}

/**
 * Body-fixed to ecliptic rotation from the IAU pole and prime meridian at t: R_z(90° + α) R_x(90° − δ) R_z(W), then
 * equatorial to ecliptic.
 * @param {BodyDef} body
 * @param {number} t
 * @returns {Mat3}
 */
export function poleAxes(body, t) {
    if (!body.pole) {
        return [...IDENTITY];
    }
    const centuries = t / SECONDS_PER_CENTURY;
    const days = t / SECONDS_PER_DAY;
    const {ra, raRate = 0, dec, decRate = 0, w, wRate} = body.pole;
    const alpha = (ra + raRate * centuries) * DEG;
    const delta = (dec + decRate * centuries) * DEG;
    const meridian = ((w + wRate * days) % 360) * DEG;
    const momentum = mul(EQUATORIAL_TO_ECLIPTIC, mul(rotZ(Math.PI / 2 + alpha), rotX(Math.PI / 2 - delta)));
    const tumble = body.pole.tumble;
    if (!tumble) {
        return mul(momentum, rotZ(meridian));
    }
    // Torque-free precession: the short axis cones about the fixed angular momentum (Landau and Lifshitz §33).
    const precession = ((tumble.phase + tumble.precessionRate * days) % 360) * DEG;
    return mul(momentum, mul(rotZ(precession), mul(rotX(tumble.nutation * DEG), rotZ(meridian))));
}

/**
 * The equatorial frame of a body without its spin: x toward its equator's ascending node on the ICRF equator, z along
 * its pole. Moons' mean elements are measured in this frame.
 * @param {BodyDef} body
 * @param {number} t
 * @returns {Mat3}
 */
export function equatorFrame(body, t) {
    if (!body.pole) {
        return [...IDENTITY];
    }
    const centuries = t / SECONDS_PER_CENTURY;
    const alpha = (body.pole.ra + (body.pole.raRate ?? 0) * centuries) * DEG;
    const delta = (body.pole.dec + (body.pole.decRate ?? 0) * centuries) * DEG;
    return mul(EQUATORIAL_TO_ECLIPTIC, mul(rotZ(Math.PI / 2 + alpha), rotX(Math.PI / 2 - delta)));
}

/**
 * The parent index of every body (-1 for the Sun) and the moons of every body.
 * @param {BodyDef[]} bodies
 */
export function treeOf(bodies) {
    let tree = TREES.get(bodies);
    if (!tree) {
        const parent = bodies.map((b) => (b.parent === null ? -1 : bodies.findIndex((p) => p.name === b.parent)));
        parent.forEach((p, i) => {
            if (p < 0 && bodies[i].parent !== null) {
                throw new Error(`body "${bodies[i].name}" has unknown parent "${bodies[i].parent}"`);
            }
        });
        const moons = bodies.map((_, p) => parent.flatMap((q, i) => (q === p && bodies[i].kind === 'moon' ? [i] : [])));
        tree = {parent, moons};
        TREES.set(bodies, tree);
    }
    return tree;
}

/**
 * Heliocentric state of a planet's system barycentre from Standish's table: a, e, I, L, ϖ, Ω plus rates, and the
 * b T² + c cos(fT) + s sin(fT) correction to the mean anomaly. The velocity is the central difference of the
 * tabulated positions, so it includes the slow turning of the orbit and matches how the position really moves.
 * @param {import('../types.js').StandishOrbit} orbit
 * @param {number} T Julian centuries since J2000
 * @param {Vec3} outPosition
 * @param {Vec3} outVelocity
 */
function standishState(orbit, T, outPosition, outVelocity) {
    standishPosition(orbit, T, outPosition);
    const h = VELOCITY_STEP / SECONDS_PER_CENTURY;
    standishPosition(orbit, T + h, SCRATCH_AHEAD);
    standishPosition(orbit, T - h, SCRATCH_BEHIND);
    for (let k = 0; k < 3; k++) {
        outVelocity[k] = (SCRATCH_AHEAD[k] - SCRATCH_BEHIND[k]) / (2 * VELOCITY_STEP);
    }
}

/**
 * @param {import('../types.js').StandishOrbit} orbit
 * @param {number} T
 * @param {Vec3} out
 */
function standishPosition(orbit, T, out) {
    const [a0, e0, i0, l0, w0, o0] = orbit.at;
    const [da, de, di, dl, dw, dO] = orbit.rate;
    const [b, c, s, f] = orbit.extra ?? [0, 0, 0, 0];
    const longPeri = w0 + dw * T;
    const node = (o0 + dO * T) * DEG;
    const fT = f * T * DEG;
    const elements = {
        a: (a0 + da * T) * AU,
        e: e0 + de * T,
        i: (i0 + di * T) * DEG,
        node,
        peri: longPeri * DEG - node,
        meanAnomaly: (l0 + dl * T - longPeri + b * T * T + c * Math.cos(fT) + s * Math.sin(fT)) * DEG,
    };
    // The velocity this writes is discarded, so any positive mu will do.
    stateFromElements(elements, 1, out, SCRATCH_VELOCITY);
}

/**
 * A small body on its osculating heliocentric orbit: the mean anomaly advances at the two-body rate about the Sun.
 * @param {import('../types.js').KeplerOrbit} orbit
 * @param {number} t
 * @param {Vec3} outPosition
 * @param {Vec3} outVelocity
 */
function keplerState(orbit, t, outPosition, outVelocity) {
    const n = Math.sqrt(MU_SUN / orbit.a ** 3);
    stateFromElements({...orbit, meanAnomaly: orbit.meanAnomaly + n * (t - orbit.epoch)}, MU_SUN, outPosition, outVelocity);
}

/**
 * A moon's state relative to its planet, from mean elements in the ecliptic or the planet's equatorial frame.
 * @param {BodyDef} moon
 * @param {BodyDef} planet
 * @param {number} T Julian centuries since J2000
 * @param {Vec3} outPosition
 * @param {Vec3} outVelocity
 */
function moonRelativeState(moon, planet, T, outPosition, outVelocity) {
    const orbit = /** @type {import('../types.js').MeanOrbit} */ (moon.orbit);
    const a = orbit.a * KM;
    const mu = planet.mu + moon.mu;
    const node = orbit.node + (orbit.nodeRate ?? 0) * T;
    const longPeri = orbit.longPeri + (orbit.longPeriRate ?? 0) * T;
    const n = orbit.meanLongitudeRate ?? (Math.sqrt(mu / a ** 3) * SECONDS_PER_CENTURY) / DEG;
    const meanLongitude = orbit.meanLongitude + n * T;
    const elements = {
        a,
        e: orbit.e,
        i: orbit.i * DEG,
        node: node * DEG,
        peri: (longPeri - node) * DEG,
        meanAnomaly: (meanLongitude - longPeri) * DEG,
    };
    // The ellipse moves at the mean-anomaly rate L̇ − ϖ̇, and the orbit itself turns: the node about the frame's pole
    // and the periapsis about the orbit normal. The velocity is the derivative of the position with all three, so it
    // agrees with the motion (a mean-longitude rate alone leaves the Moon's off by about a metre per second).
    const perCentury = DEG / SECONDS_PER_CENTURY;
    const nodeRate = (orbit.nodeRate ?? 0) * perCentury;
    const periRate = (orbit.longPeriRate ?? 0) * perCentury - nodeRate;
    const anomalyRate = n * perCentury - (orbit.longPeriRate ?? 0) * perCentury;
    stateFromElements(elements, anomalyRate ** 2 * a ** 3, outPosition, outVelocity);
    const r = outPosition;
    const v = outVelocity;
    const h = [r[1] * v[2] - r[2] * v[1], r[2] * v[0] - r[0] * v[2], r[0] * v[1] - r[1] * v[0]];
    const hSize = Math.hypot(h[0], h[1], h[2]) || 1;
    const turn = [h[0] / hSize, h[1] / hSize, h[2] / hSize].map((x, k) => x * periRate + (k === 2 ? nodeRate : 0));
    const extra = [turn[1] * r[2] - turn[2] * r[1], turn[2] * r[0] - turn[0] * r[2], turn[0] * r[1] - turn[1] * r[0]];
    for (let k = 0; k < 3; k++) {
        v[k] += extra[k];
    }
    if (orbit.frame === 'equator') {
        const frame = equatorFrame(planet, T * SECONDS_PER_CENTURY);
        rotateInPlace(frame, outPosition);
        rotateInPlace(frame, outVelocity);
    }
}

/**
 * Axes of a tidally locked moon: x toward its planet, z along its orbit normal.
 * @param {BodyState} moon
 * @param {BodyState} planet
 * @returns {Mat3}
 */
function lockedAxes(moon, planet) {
    const x = [0, 1, 2].map((k) => planet.position[k] - moon.position[k]);
    const v = [0, 1, 2].map((k) => moon.velocity[k] - planet.velocity[k]);
    const z = [-x[1] * v[2] + x[2] * v[1], -x[2] * v[0] + x[0] * v[2], -x[0] * v[1] + x[1] * v[0]];
    unit(x);
    unit(z);
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    return [x[0], x[1], x[2], y[0], y[1], y[2], z[0], z[1], z[2]];
}

/** @param {Vec3} v */
function unit(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    v[0] /= l;
    v[1] /= l;
    v[2] /= l;
}

/**
 * @param {Mat3} m
 * @param {Vec3} v
 */
function rotateInPlace(m, v) {
    const x = m[0] * v[0] + m[3] * v[1] + m[6] * v[2];
    const y = m[1] * v[0] + m[4] * v[1] + m[7] * v[2];
    const z = m[2] * v[0] + m[5] * v[1] + m[8] * v[2];
    v[0] = x;
    v[1] = y;
    v[2] = z;
}
