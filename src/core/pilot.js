// Shared pieces of the flight computer: the plan's target and miss, the arrival aim, pointing the nose and frame
// limits.

import {arrivalFor, gateTrack, holdTrack, trimCommand} from './arrival.js';
import {createStates, updateStates} from './ephemeris.js';
import {accelerationAt} from './gravity.js';
import {coaster} from './guidance.js';
import {rotate} from './math/quat.js';
import {edgeSide, edgeTrack} from './noburn.js';
import {targetTrack} from './targets.js';
import {WARP_LEVELS} from './time.js';

/** @typedef {ReturnType<typeof planFrom>} Plan */

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').Autopilot} Autopilot
 * @typedef {import('../types.js').Vec3} Vec3
 * @typedef {import('../types.js').HoldMode} HoldMode
 */

/** Above this warp the ship's attitude is set straight onto its aim; matches ROTATION_WARP in game.js. */
export const ROTATION_WARP_LIMIT = 10;

/** The cruise hands over when the ship is this close to its goal, as a fraction of the gate or standoff, plus a margin. */
const ARRIVAL_DISTANCE = 0.01;

const ARRIVAL_MARGIN = 500;

/** And its velocity matches to within this, m/s, or this fraction of the parking orbit speed. */
const ARRIVAL_SPEED = 2;

/** The drive fires only when the nose is this close to the commanded direction, rad. */
const ALIGNMENT = (3 * Math.PI) / 180;

// Long enough that the ephemerides' fine-grained noise does not show in a second difference; velocities take a
// shorter step, where the path's curve would show instead.
const FEED_STEP = 60;

const VELOCITY_STEP = 10;

/** The shortest descent from inside the gate, s. */
const MIN_DESCENT = 600;

/**
 * Whether the autopilot is flying the ship: a transfer, or holding station after one. Taking the controls hands
 * it back.
 * @param {Game} game
 */
export function flying(game) {
    return game.autopilot.mode === 'transfer' || game.autopilot.mode === 'holding';
}

/**
 * From the gate (or from inside it), the descent ellipse's half-period to the parking orbit, fixed.
 * @param {Game} game
 * @param {ReturnType<typeof arrivalFor>} arrival
 * @param {number} from radius the descent starts at, m
 */
export function beginDescent(game, arrival, from) {
    const pilot = game.autopilot;
    const mu = arrival.speed * arrival.speed * arrival.standoff;
    const semi = (Math.max(from, arrival.standoff) + arrival.standoff) / 2;
    pilot.phase = 'descent';
    pilot.eta = game.time + Math.max(MIN_DESCENT, Math.PI * Math.sqrt(semi ** 3 / mu));
    pilot.tgo = pilot.eta - game.time;
}

/**
 * The trim's acceleration toward a track's state now, and the steady part of it. The goal velocity and acceleration
 * are the changes of its position, since some ephemerides (the Moon's mean elements) give a velocity a little off
 * their own motion. The steady part feeds forward what the goal's motion needs beyond the gravity the ship already
 * feels (beside Phobos: holding off its pull), so the drive carries it and the nose stays put.
 * @param {Game} game
 * @param {import('./guidance.js').Track} track
 * @param {boolean} [gentle] holding station: the gentle loop
 * @param {number} [limit] the most it may close at, m/s
 */
export function toward(game, track, gentle = false, limit = Infinity) {
    const {p, v} = motionOf(game, track);
    const before = [0, 0, 0];
    const after = [0, 0, 0];
    const scratch = [0, 0, 0];
    track(game.time - FEED_STEP, before, scratch);
    track(game.time + FEED_STEP, after, scratch);
    const goalAcceleration = after.map((x, k) => (x - 2 * p[k] + before[k]) / FEED_STEP ** 2);
    const gravity = [0, 0, 0];
    accelerationAt(
        game.bodies,
        game.states,
        game.states.map((s) => s.axes),
        game.ship.position,
        gravity,
    );
    const feed = goalAcceleration.map((x, k) => x - gravity[k]);
    const correction = trimCommand(game, p, v, frameStep(game), gentle, limit);
    return {command: correction.map((x, k) => x + feed[k]), feed: Math.hypot(feed[0], feed[1], feed[2]), steady: feed};
}

/**
 * The length of the step since the autopilot's last close-in update, which sets how quick its loops may be.
 * @param {Game} game
 */
export function frameStep(game) {
    const pilot = game.autopilot;
    const step = Number.isFinite(pilot.lastUpdate) ? Math.max(0, game.time - pilot.lastUpdate) : 0;
    pilot.lastUpdate = game.time;
    return step;
}

/**
 * Everything guidance needs: how the ship coasts, the cruise goal (the gate, the station-keeping point, or for a torch
 * the edge of its no-burn zone), the final point (the parking orbit, or the station-keeping point), and how close
 * counts for the hand-over.
 * @param {Game} game
 * @param {ReturnType<typeof arrivalFor>} arrival
 */
export function planFrom(game, arrival) {
    const ref = /** @type {import('../types.js').TargetRef} */ (game.target);
    const track = targetTrack(game, ref);
    const {side, along} = game.autopilot;
    const cache = new Map();
    const statesAt = (/** @type {number} */ t) => {
        let states = cache.get(t);
        if (!states) {
            states = updateStates(game.bodies, t, createStates(game.bodies), {axes: false});
            if (cache.size > 8) {
                cache.clear();
            }
            cache.set(t, states);
        }
        return states;
    };
    const orbit = arrival.kind === 'orbit';
    const parent = arrival.parent > 0 ? targetTrack(game, {kind: 'body', index: arrival.parent}) : null;
    const held = holdTrack(track, side, arrival.standoff, parent, arrival.alongOrbit);
    // The edge point: on the target's orbit ahead or behind (along[0]), or out on the side on a straight line.
    const edge = arrival.edge > 0 ? edgeTrack(game, ref, arrival.edgeHost >= 0 ? along : side) : null;
    // A crossing that ends at a staging orbit (along holds its direction from the planet).
    const stage = staged(game, arrival) ? stageTrack(game, ref, arrival.stage, along, arrival.stageRadius) : null;
    const scale = stage ? arrival.stageRadius : orbit ? arrival.gate : arrival.edge || arrival.standoff;
    return {
        coast: coaster(game.bodies, statesAt),
        goal: stage ?? (orbit ? gateTrack(track, side, along, arrival) : (edge ?? held)),
        // Flown at from afar by flip-and-burn and timed by the fastest-time search: the gate's position alone. A fixed
        // point with a velocity cannot be held, and straight-line guidance would hover short of it; the fixed-time
        // phase, which looks ahead, takes the gate's velocity too.
        approach: stage ?? (orbit ? holdTrack(track, side, arrival.gate) : (edge ?? held)),
        final: held,
        tolerance: ARRIVAL_DISTANCE * scale + ARRIVAL_MARGIN,
        speedTolerance: Math.max(ARRIVAL_SPEED, 0.02 * (orbit ? arrival.gateSpeed : 0)),
    };
}

/**
 * A track's position now and its velocity as the change of that position: some ephemerides (the Moon's mean
 * elements) report a velocity a little off their own motion, and the trim must agree with its own goal.
 * @param {Game} game
 * @param {import('./guidance.js').Track} track
 */
function motionOf(game, track) {
    const p = [0, 0, 0];
    const before = [0, 0, 0];
    const after = [0, 0, 0];
    const scratch = [0, 0, 0];
    track(game.time, p, scratch);
    track(game.time - VELOCITY_STEP, before, scratch);
    track(game.time + VELOCITY_STEP, after, scratch);
    return {p, v: after.map((x, k) => (x - before[k]) / (2 * VELOCITY_STEP))};
}

/**
 * How far the ship is from a track's state now.
 * @param {Game} game
 * @param {import('./guidance.js').Track} track
 */
export function missOf(game, track) {
    const {p, v} = motionOf(game, track);
    return {
        distance: Math.hypot(...p.map((x, k) => x - game.ship.position[k])),
        speed: Math.hypot(...v.map((x, k) => x - game.ship.velocity[k])),
    };
}

/** @param {Game} game */
export function targetDistance(game) {
    const p = [0, 0, 0];
    targetTrack(game, /** @type {import('../types.js').TargetRef} */ (game.target))(game.time, p, [0, 0, 0]);
    return Math.hypot(...p.map((x, k) => x - game.ship.position[k]));
}

/**
 * Puts the arrival on the side the ship comes from now, the motion there in the ecliptic's sense of rotation. Beside
 * a small moon it picks the L1 or L2 point instead, whichever end of the planet–moon line the ship comes from, and
 * records the choice in side[0] (see holdTrack).
 * @param {Game} game
 * @param {ReturnType<typeof arrivalFor>} arrival
 */
export function aimArrival(game, arrival) {
    const pilot = game.autopilot;
    const ref = /** @type {import('../types.js').TargetRef} */ (game.target);
    const now = [0, 0, 0];
    targetTrack(game, ref)(game.time, now, [0, 0, 0]);
    if (arrival.parent > 0) {
        const planet = game.states[arrival.parent];
        const line = now.map((x, k) => x - planet.position[k]);
        const from = game.ship.position.map((x, k) => x - now[k]);
        let end = line[0] * from[0] + line[1] * from[1] + line[2] * from[2] >= 0 ? 1 : -1;
        if (arrival.alongOrbit) {
            // Ahead of the moon if the ship leads it, behind if it trails: the approach never passes the moon.
            const rs = game.ship.position.map((x, k) => x - planet.position[k]);
            const nowV = [0, 0, 0];
            targetTrack(game, ref)(game.time, [0, 0, 0], nowV);
            const v = nowV.map((x, k) => x - planet.velocity[k]);
            const h = [line[1] * v[2] - line[2] * v[1], line[2] * v[0] - line[0] * v[2], line[0] * v[1] - line[1] * v[0]];
            const c = [rs[1] * line[2] - rs[2] * line[1], rs[2] * line[0] - rs[0] * line[2], rs[0] * line[1] - rs[1] * line[0]];
            end = c[0] * h[0] + c[1] * h[1] + c[2] * h[2] > 0 ? -1 : 1;
        }
        pilot.side = [end, 0, 0];
        pilot.along = [0, 1, 0];
    } else {
        pilot.side = unit(game.ship.position.map((x, k) => x - now[k]));
        const around = cross([0, 0, 1], pilot.side);
        pilot.along = Math.hypot(...around) > 0.1 ? unit(around) : unit(cross([1, 0, 0], pilot.side));
    }
    if (arrival.edge > 0 && arrival.edgeHost >= 0) {
        // A hold has no use for along: it records which way along the orbit the torch's edge point lies.
        pilot.along = [edgeSide(game, ref), 0, 0];
    }
    if (arrival.stage >= 0) {
        // Nor a staging crossing: along is the staging point's direction from the planet, the ship's own, in the
        // target's plane.
        const c = game.states[arrival.stage].position;
        const n = orbitNormal(game, ref, arrival.stage);
        const r = game.ship.position.map((x, k) => x - c[k]);
        const height = r[0] * n[0] + r[1] * n[1] + r[2] * n[2];
        pilot.along = unit(r.map((x, k) => x - height * n[k]));
    }
}

/**
 * Whether this trip is a crossing from outside a planet's system that ends at its staging orbit.
 * @param {Game} game
 * @param {ReturnType<typeof arrivalFor>} arrival
 */
export function staged(game, arrival) {
    return arrival.stage >= 0 && game.autopilot.local === false;
}

/**
 * The staging point: out along a direction from the planet at the staging radius, moving at the circular speed
 * there, prograde in the target's orbital plane. A state on a real orbit, so the crossing can meet it; the spiral
 * flies on from wherever it meets it.
 * @param {Game} game
 * @param {import('../types.js').TargetRef} ref
 * @param {number} planet
 * @param {Vec3} direction
 * @param {number} radius m
 * @returns {import('./guidance.js').Track}
 */
function stageTrack(game, ref, planet, direction, radius) {
    const planetTrack = targetTrack(game, {kind: 'body', index: planet});
    const speed = Math.sqrt(game.bodies[planet].mu / radius);
    const n = orbitNormal(game, ref, planet);
    const ahead = cross(n, direction);
    return (t, outP, outV) => {
        planetTrack(t, outP, outV);
        for (let k = 0; k < 3; k++) {
            outP[k] += direction[k] * radius;
            outV[k] += ahead[k] * speed;
        }
    };
}

/**
 * The unit normal of a target's orbit about a planet now.
 * @param {Game} game
 * @param {import('../types.js').TargetRef} ref
 * @param {number} planet
 * @returns {Vec3}
 */
function orbitNormal(game, ref, planet) {
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    targetTrack(game, ref)(game.time, p, v);
    const c = game.states[planet];
    return unit(
        cross(
            p.map((x, k) => x - c.position[k]),
            v.map((x, k) => x - c.velocity[k]),
        ),
    );
}

/**
 * Whether the nose is on a direction. Under high warp the attitude is set straight onto the aim each frame
 * (docs/physics.md), so it counts as on.
 * @param {Game} game
 * @param {Vec3} direction
 */
export function pointing(game, direction) {
    if (WARP_LEVELS[game.warpIndex] > ROTATION_WARP_LIMIT) {
        return true;
    }
    const nose = rotate([0, 0, 0], game.ship.attitude, [0, 0, 1]);
    return nose[0] * direction[0] + nose[1] * direction[1] + nose[2] * direction[2] > Math.cos(ALIGNMENT);
}

/** @param {Vec3} v */
export function unit(v) {
    const l = Math.hypot(v[0], v[1], v[2]);
    return l > 0 ? v.map((x) => x / l) : [0, 0, 1];
}

/**
 * @param {Vec3} a
 * @param {Vec3} b
 */
export function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
