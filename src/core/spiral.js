// Low-thrust spirals (docs/physics.md, Low-thrust spirals): a drive too weak for a planet's well, the fusion
// freighter's deep in one, changes its orbit there by tangential thrust (Edelbaum 1961), phasing onto its target as it goes.

import {dominantBody, sphereOfInfluence} from './gravity.js';
import {elementsFromState} from './kepler.js';
import {STATIONS} from './stations.js';
import {targetTrack} from './targets.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').TargetRef} TargetRef
 * @typedef {import('../types.js').Vec3} Vec3
 * @typedef {import('./guidance.js').Track} Track
 */

/** A drive under this share of the planet's pull where it works spirals there. */
export const WEAK_PULL = 0.1;
/** Phasing: the radius offset is at most this share either way; the closing speed is this share of what the drive
 * could stop from in the distance left, and closes it over at least this time, s. */
export const PHASE_GAIN = 0.2;
/** A staging orbit lies where the planet pulls with this share of the drive (under WEAK_PULL, so the crossing keeps
 * its own guidance all the way to it), and within this share of the planet's sphere of influence. */
const STAGE_PULL = 0.08;
const STAGE_REACH = 0.5;
const PHASE_LIMIT = 0.05;
const APPROACH_SHARE = 0.5;
const APPROACH_TIME = 3 * 3600;
/** The radial drift asks for at most this share of what the drive can climb at, and closes over this time, s. */
const CLIMB_SHARE = 0.8;
const DRIFT_TIME = 6 * 3600;

/**
 * The planet whose system a target lies in, or -1: a planet itself, a moon's planet, a station's or a wreck's host.
 * @param {Game} game
 * @param {TargetRef} ref
 */
export function systemPlanet(game, ref) {
    /** @type {string | null} */
    let name = null;
    if (ref.kind === 'body') {
        const body = game.bodies[ref.index];
        name = body.kind === 'planet' ? body.name : body.kind === 'moon' ? body.parent : null;
    } else if (ref.kind === 'station') {
        name = STATIONS[ref.index].host;
    } else if (ref.kind === 'wreck') {
        name = game.career.contracts.find((c) => c.id === ref.index)?.wreck?.host ?? null;
    }
    const index = name === null ? -1 : game.bodies.findIndex((b) => b.name === name);
    if (index > 0 && game.bodies[index].kind === 'moon') {
        return game.bodies.findIndex((b) => b.name === game.bodies[index].parent);
    }
    return index;
}

/**
 * The planet a weak drive must spiral in to reach this target, or -1: the target lies in a planet's system and the
 * drive pushes with under a tenth of that planet's pull where the target is.
 * @param {Game} game
 * @param {number} accel
 */
export function weakWell(game, accel) {
    const ref = /** @type {TargetRef} */ (game.target);
    const planet = systemPlanet(game, ref);
    if (planet <= 0) {
        return -1;
    }
    const p = [0, 0, 0];
    targetTrack(game, ref)(game.time, p, [0, 0, 0]);
    const d = Math.hypot(...p.map((x, k) => x - game.states[planet].position[k]));
    // A planet itself is reached at its parking orbit, a quarter radius up.
    const where = ref.kind === 'body' && ref.index === planet ? 1.25 * game.bodies[planet].radius : d;
    return accel < (WEAK_PULL * game.bodies[planet].mu) / (where * where) ? planet : -1;
}

/**
 * Where a crossing from outside a planet's system ends, for a drive the planet's pull at the target would outrun
 * (the fusion freighter for Hall Dock: Mars pulls there with 0.08 m/s² against its 0.05): the planet and the radius
 * of a staging orbit about it, where the pull is under a tenth of the drive, so the crossing can meet it and the
 * spiral flies the rest. Null where the drive copes, or where the well is too deep for it at all (weakWell).
 * @param {Game} game
 * @param {number} accel
 * @returns {{planet: number, radius: number} | null}
 */
export function stagingFor(game, accel) {
    const ref = /** @type {TargetRef} */ (game.target);
    const planet = systemPlanet(game, ref);
    if (planet <= 0 || (ref.kind === 'body' && ref.index === planet) || weakWell(game, accel) >= 0) {
        return null;
    }
    const p = [0, 0, 0];
    targetTrack(game, ref)(game.time, p, [0, 0, 0]);
    const d = Math.hypot(...p.map((x, k) => x - game.states[planet].position[k]));
    const mu = game.bodies[planet].mu;
    if (mu / (d * d) <= WEAK_PULL * accel) {
        return null;
    }
    const radius = Math.min(Math.sqrt(mu / (STAGE_PULL * accel)), STAGE_REACH * sphereOfInfluence(game.bodies, game.states, planet, 0));
    return radius > d ? {planet, radius} : null;
}

/**
 * Whether the ship is in a planet's system now.
 * @param {Game} game
 * @param {number} planet
 */
export function inPlanetSystem(game, planet) {
    let c = dominantBody(game.bodies, game.states, game.ship.position);
    while (c > 0 && c !== planet) {
        const parent = game.bodies[c].parent;
        c = parent === null ? -1 : game.bodies.findIndex((b) => b.name === parent);
    }
    return c === planet;
}

/**
 * The spiral about a planet, as velocity-to-be-gained: the circular speed at the ship's radius along its direction of
 * motion, which keeps the orbit round, plus a radial drift toward r* = a_t·(1 − k·θ) no faster than the drive can
 * sustain (a low-thrust spiral climbs at dr/dt ≈ 2a·√(r³/μ); Edelbaum 1961). θ is the angle the goal leads the ship by:
 * lagging wants a lower, faster orbit, leading a higher one. Returns the wanted velocity (heliocentric) and how close
 * the orbit is (radius error as a share, the phase angle, eccentricity).
 * @param {Game} game
 * @param {number} planet
 * @param {Track} goal
 * @param {number} radius the radius to settle at, m
 * @param {boolean} phase whether to phase onto the goal (not for a parking orbit, which has no place on it)
 * @param {number} accel the drive's acceleration, m/s²
 */
export function spiralCommand(game, planet, goal, radius, phase, accel) {
    const centre = game.states[planet];
    const mu = game.bodies[planet].mu;
    const r = game.ship.position.map((x, k) => x - centre.position[k]);
    const v = game.ship.velocity.map((x, k) => x - centre.velocity[k]);
    const h = [r[1] * v[2] - r[2] * v[1], r[2] * v[0] - r[0] * v[2], r[0] * v[1] - r[1] * v[0]];
    const hSize = Math.hypot(h[0], h[1], h[2]) || 1;
    const n = h.map((x) => x / hSize);
    const distance = Math.hypot(r[0], r[1], r[2]);
    // The plane to fly in: the goal's own orbit plane (a moon's is tilted from a station's), or the ship's for a
    // parking orbit. The radial direction is taken within it, and the position is pulled into it gently.
    const g = [0, 0, 0];
    const gv = [0, 0, 0];
    goal(game.time, g, gv);
    const rt = g.map((x, k) => x - centre.position[k]);
    const vt = gv.map((x, k) => x - centre.velocity[k]);
    const ht = [rt[1] * vt[2] - rt[2] * vt[1], rt[2] * vt[0] - rt[0] * vt[2], rt[0] * vt[1] - rt[1] * vt[0]];
    const htSize = Math.hypot(ht[0], ht[1], ht[2]);
    const plane = phase && htSize > 0 ? ht.map((x) => x / htSize) : n;
    const height = r[0] * plane[0] + r[1] * plane[1] + r[2] * plane[2];
    const inPlane = r.map((x, k) => x - height * plane[k]);
    const inSize = Math.hypot(inPlane[0], inPlane[1], inPlane[2]) || 1;
    const out = inPlane.map((x) => x / inSize);
    const ahead = [plane[1] * out[2] - plane[2] * out[1], plane[2] * out[0] - plane[0] * out[2], plane[0] * out[1] - plane[1] * out[0]];
    let theta = 0;
    if (phase) {
        const c = [r[1] * rt[2] - r[2] * rt[1], r[2] * rt[0] - r[0] * rt[2], r[0] * rt[1] - r[1] * rt[0]];
        theta = Math.atan2(c[0] * n[0] + c[1] * n[1] + c[2] * n[2], r[0] * rt[0] + r[1] * rt[1] + r[2] * rt[2]);
    }
    // Phasing as an along-track approach (Clohessy–Wiltshire): a radius offset Δr drifts the ship along the orbit at
    // 1.5·n·Δr, so the offset for a wanted closing speed is −(2/3)·v/n. The speed is what the drive could still
    // stop from in the distance left, gentle near the end, and at most what a 5% offset gives far off.
    const rate = Math.sqrt(mu / radius ** 3);
    const along = Math.abs(theta) * radius;
    const fastest = 1.5 * rate * PHASE_LIMIT * radius;
    const closing = Math.min(fastest, APPROACH_SHARE * Math.sqrt(accel * along), along / APPROACH_TIME);
    const wantedRadius = radius - (Math.sign(theta) * ((2 / 3) * closing)) / rate;
    const climb = CLIMB_SHARE * 2 * accel * Math.sqrt(distance ** 3 / mu);
    const drift = Math.max(-climb, Math.min(climb, (wantedRadius - distance) / DRIFT_TIME));
    const circular = Math.sqrt(mu / distance);
    const wanted = [0, 1, 2].map((k) => centre.velocity[k] + ahead[k] * circular + out[k] * drift - (height / DRIFT_TIME) * plane[k]);
    const orbit = elementsFromState(r, v, mu);
    return {wanted, error: Math.abs(distance - radius) / radius, theta, eccentricity: orbit.e};
}
