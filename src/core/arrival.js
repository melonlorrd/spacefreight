// How a transfer ends (docs/physics.md, Arrival): holding station beside a station or a small body, or capturing
// into a parking orbit about a large one through a gate and a descent ellipse. Geometry, goal tracks and the trim.

import {lethalExhaust, SHIP_CLASSES} from './drives.js';
import {sphereOfInfluence} from './gravity.js';
import {elementsFromState} from './kepler.js';
import {rotate, rotateInverse} from './math/quat.js';
import {driveAcceleration, edgeDistance, edgeHost, NO_BURN_EDGE} from './noburn.js';
import {rcsAcceleration} from './ship.js';
import {stagingFor, weakWell} from './spiral.js';
import {STATIONS} from './stations.js';
import {targetMu, targetRadius, targetTrack} from './targets.js';
import {WARP_LEVELS} from './time.js';
import {KM} from './units.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').TargetRef} TargetRef
 * @typedef {import('../types.js').Vec3} Vec3
 * @typedef {import('./guidance.js').Track} Track
 */

/** Stations and disabled ships are held 1 km from the hub, inside docking range. */
const STATION_STANDOFF = KM;
/** A body is held beside, not orbited, when its sphere of influence is under this many parking radii, or its
 * circular speed at the parking radius is under this, m/s: centimetres per second around a rock is no orbit. */
const ORBIT_ROOM = 3;
const ORBIT_SPEED = 20;
/** Parking orbit radius in body radii, above any atmosphere. */
const PARKING = 1.25;
/** Least clearance above a small body whose sphere of influence lies inside it, m and share of its radius. */
const CLEARANCE = KM;
const CLEARANCE_SHARE = 0.1;
/** The gate lies where the body pulls with at most this share of the planned acceleration. */
const GATE_PULL = 0.1;
/** A torch holds by a small moon only where its L-point is at least this many moon radii above the surface. */
const TORCH_MOON_HEIGHT = 1;
/** A weak drive holds this many Hill radii along a small moon's orbit from it. */
const ALONG_ORBIT_HILLS = 3;
/** A gate beyond this share of the sphere of influence means the drive is too weak to capture. */
const GATE_REACH = 0.5;
/** Holding counts as arrived within this share of the standoff (at least the floor, m) and this speed. */
const HOLD_DISTANCE = 0.02;
const HOLD_DISTANCE_FLOOR = 5;
const HOLD_SPEED = 0.02;
const HOLD_SPEED_SHARE = 0.01;
/** A captured orbit: periapsis this share of a radius above the surface and air, apoapsis under this many r_p. */
const CAPTURE_CLEARANCE = 0.05;
const CAPTURE_APOAPSIS = 1.5;
/** The trim closes distance at d/τ, at most the speed it can brake from at this share of what it has, and closes
 * velocity errors over the response time, s. */
const TRIM_TAU = 20;
const TRIM_BRAKE_SHARE = 0.5;
const TRIM_RESPONSE = 5;
const STEPS_PER_RESPONSE = 3;
/** Holding station closes errors this gently, s: distance and velocity. */
const HOLD_TAU = 300;
const HOLD_RESPONSE = 60;
/** The descent and circularisation close velocity errors over this, s, and drift off the path over this, s. */
const PATH_RESPONSE = 10;
const PATH_TAU = 120;
const MU_SUN = 1.32712440041e20;
/** Commands under this share of the RCS's push, and under this many m/s², are flown on RCS alone, without turning. */
const QUIET_SHARE = 0.5;
const QUIET_LIMIT = 0.01;
/** ...and never over this share of the drive: under a weak drive the small corrections last hours, and the fusion
 * freighter's twenty tonnes of RCS went in one descent to Ceres. */
const QUIET_DRIVE_SHARE = 0.02;
/** Below this share of its RCS gas a ship with a drive keeps the rest for turning: no translation on RCS. Hours of
 * small RCS corrections emptied the fusion freighter's tank by Ceres, and with no gas the hull tumbled. */
const RCS_RESERVE = 0.2;
/** The drive joins in only with the nose this close to the command, as a cosine (about 10°). */
const DRIVE_ALIGNMENT = Math.cos((10 * Math.PI) / 180);
/** Above this warp the ship's attitude is set straight onto its aim; matches ROTATION_WARP in game.js. */
const ROTATION_WARP = 10;

/**
 * How the ship arrives at a target and where. For a hold: the standoff of the station-keeping point. For an orbit:
 * the parking radius r_p, its circular speed and rate, and the gate (radius, speed across the line of sight, and the
 * descent ellipse's half-period). weak marks a gate beyond reach of the drive; well is the planet a drive too weak for
 * its pull must spiral in, or -1. stage is the planet whose staging orbit, stageRadius out, a crossing from outside
 * ends at before spiralling in (a drive the pull at the target would outrun), or -1. For a torch beside a target, edge is how far out its cruise stops, outside the
 * no-burn zone (0 otherwise), and edgeHost the body whose orbit the edge point lies on, or -1.
 * @param {Game} game
 * @param {TargetRef} ref
 * @param {number} accel planned acceleration, m/s²
 */
export function arrivalFor(game, ref, accel) {
    const shape = arrivalShape(game, ref, accel);
    const current = game.target === ref || sameRef(game.target, ref);
    const well = current ? weakWell(game, accel) : -1;
    const staging = current ? stagingFor(game, accel) : null;
    const stage = staging ? staging.planet : -1;
    const stageRadius = staging ? staging.radius : 0;
    const torch = shape.kind === 'hold' && lethalExhaust(game.ship.classId) && ref.kind !== 'raider';
    const edge = torch ? edgeDistance(game, ref) : 0;
    const host = torch ? edgeHost(game, ref) : -1;
    // A weak drive beside a small moon holds on the moon's own orbit, a few Hill radii along it, not at an L-point.
    if (well >= 0 && shape.parent > 0) {
        const standoff = ALONG_ORBIT_HILLS * shape.standoff;
        // Near the moon, what moves the ship relative to it is about n²·L (Clohessy–Wiltshire): the drive must beat it.
        const rate = moonRate(game, ref, shape.parent);
        return {
            ...shape,
            well,
            standoff,
            alongOrbit: true,
            tooFast: accel < rate * rate * standoff,
            tooLow: false,
            edge,
            edgeHost: host,
            stage,
            stageRadius,
        };
    }
    // A torch holding by a small moon whose L-point lies within a radius of its surface (Phobos's, 5 km up) would fly
    // the last leg on RCS a few kilometres over the ground, past the moon on the way in: it declines.
    const tooLow = torch && shape.parent > 0 && shape.standoff < (1 + TORCH_MOON_HEIGHT) * targetRadius(game, ref);
    return {...shape, well, alongOrbit: false, tooFast: false, tooLow, edge, edgeHost: host, stage, stageRadius};
}

/**
 * A moon's orbital rate about its planet, rad/s.
 * @param {Game} game
 * @param {TargetRef} ref
 * @param {number} parent
 */
export function moonRate(game, ref, parent) {
    const p = [0, 0, 0];
    targetTrack(game, ref)(game.time, p, [0, 0, 0]);
    const a = Math.hypot(...p.map((x, k) => x - game.states[parent].position[k]));
    return Math.sqrt(game.bodies[parent].mu / a ** 3);
}

/**
 * @param {TargetRef | null} a
 * @param {TargetRef} b
 */
function sameRef(a, b) {
    return a !== null && a.kind === b.kind && a.index === b.index;
}

/**
 * @param {Game} game
 * @param {TargetRef} ref
 * @param {number} accel planned acceleration, m/s²
 */
function arrivalShape(game, ref, accel) {
    const radius = targetRadius(game, ref);
    const mu = targetMu(game, ref);
    if (ref.kind === 'station' || ref.kind === 'wreck' || ref.kind === 'raider') {
        return hold(STATION_STANDOFF, 0);
    }
    const air = ref.kind === 'body' ? (game.bodies[ref.index].look.atmosphere?.height ?? 0) : 0;
    // The torch parks above its no-burn zone, so capture and the orbit never need the drive inside it, and clear of any
    // station's zone on its orbit about the same body (Olbers Depot circles Vesta 1,500 km out).
    const usual = PARKING * radius + air;
    const parking =
        lethalExhaust(game.ship.classId) && ref.kind === 'body'
            ? torchParking(game, ref.index, Math.max(usual, radius + NO_BURN_EDGE))
            : usual;
    const reach = influence(game, ref);
    if (reach < ORBIT_ROOM * parking || Math.sqrt(mu / parking) < ORBIT_SPEED) {
        // A small moon: its L1 or L2 point, where its pull, the planet's tide and the turning balance.
        const parent = parentOf(game, ref);
        if (parent > 0) {
            const hill = hillRadius(game, ref, parent);
            if (hill > radius * (1 + CLEARANCE_SHARE)) {
                return {...hold(hill, Math.sqrt(mu / hill)), parent};
            }
        }
        // One radius up, but inside the sphere of influence; where that lies inside the body, just above it.
        const standoff =
            reach > radius ? Math.min(2 * radius, radius + (reach - radius) / 2) : radius + Math.max(CLEARANCE, CLEARANCE_SHARE * radius);
        return hold(standoff, Math.sqrt(mu / standoff));
    }
    const speed = Math.sqrt(mu / parking);
    const gate = Math.max(2 * parking, Math.sqrt(mu / (GATE_PULL * Math.max(accel, 1e-9))));
    const semi = (gate + parking) / 2;
    return {
        parent: -1,
        kind: /** @type {'orbit'} */ ('orbit'),
        standoff: parking,
        speed,
        rate: speed / parking,
        gate,
        gateSpeed: Math.sqrt((2 * mu * parking) / (gate * (gate + parking))),
        descent: Math.PI * Math.sqrt(semi ** 3 / mu),
        weak: gate > GATE_REACH * reach,
        radius,
        air,
    };
}

/**
 * A torch's parking radius about a body: the lowest given, raised to an edge distance above any station circling the
 * body within an edge distance of it, so the station's zone never locks the drive on the way in or in orbit.
 * @param {Game} game
 * @param {number} body
 * @param {number} lowest m
 */
function torchParking(game, body, lowest) {
    let parking = lowest;
    for (const station of STATIONS) {
        if (station.placement === 'orbit' && station.host === game.bodies[body].name && Math.abs(station.radius - parking) < NO_BURN_EDGE) {
            parking = station.radius + NO_BURN_EDGE;
        }
    }
    return parking;
}

/**
 * The station-keeping point: standoff out on the side, moving with the target. For a small moon (parent given) it is
 * its L1 or L2 point: on the line from the planet through the moon, turning with it; side[0] chooses the end, chosen
 * once at the approach (positive for L2, away from the planet), since the line itself turns. For a weak drive
 * (alongOrbit) it is on the moon's orbit instead, standoff along it, ahead (side[0] positive) or behind.
 * @param {Track} track
 * @param {Vec3} side
 * @param {number} standoff
 * @param {Track | null} [parent]
 * @param {boolean} [alongOrbit]
 * @returns {Track}
 */
export function holdTrack(track, side, standoff, parent = null, alongOrbit = false) {
    const p = [0, 0, 0];
    const scratch = [0, 0, 0];
    return (t, outP, outV) => {
        track(t, outP, outV);
        if (!parent) {
            for (let k = 0; k < 3; k++) {
                outP[k] += side[k] * standoff;
            }
            return;
        }
        parent(t, p, scratch);
        const r = outP.map((x, k) => x - p[k]);
        const v = outV.map((x, k) => x - scratch[k]);
        const d = Math.hypot(r[0], r[1], r[2]);
        if (alongOrbit) {
            // Turn the moon's state about its orbit normal by the angle that spans the standoff along the orbit.
            const h = [r[1] * v[2] - r[2] * v[1], r[2] * v[0] - r[0] * v[2], r[0] * v[1] - r[1] * v[0]];
            const hSize = Math.hypot(h[0], h[1], h[2]) || 1;
            const n = h.map((x) => x / hSize);
            const phi = ((side[0] >= 0 ? 1 : -1) * standoff) / d;
            const c = Math.cos(phi);
            const s = Math.sin(phi);
            const nr = [n[1] * r[2] - n[2] * r[1], n[2] * r[0] - n[0] * r[2], n[0] * r[1] - n[1] * r[0]];
            const nv = [n[1] * v[2] - n[2] * v[1], n[2] * v[0] - n[0] * v[2], n[0] * v[1] - n[1] * v[0]];
            for (let k = 0; k < 3; k++) {
                outP[k] = p[k] + r[k] * c + nr[k] * s;
                outV[k] = scratch[k] + v[k] * c + nv[k] * s;
            }
            return;
        }
        const radial = (r[0] * v[0] + r[1] * v[1] + r[2] * v[2]) / d;
        const end = side[0] >= 0 ? 1 : -1;
        for (let k = 0; k < 3; k++) {
            outP[k] += (end * standoff * r[k]) / d;
            // The point turns with the moon: d(r/|r|)/dt = (v − r̂ (r̂·v)) / |r|.
            outV[k] += (end * standoff * (v[k] - (radial * r[k]) / d)) / d;
        }
    };
}

/**
 * The gate: the apoapsis of the descent ellipse, at the gate radius on the side, moving along at the gate speed.
 * @param {Track} track
 * @param {Vec3} side
 * @param {Vec3} along
 * @param {{gate: number, gateSpeed: number}} a
 * @returns {Track}
 */
export function gateTrack(track, side, along, a) {
    return (t, outP, outV) => {
        track(t, outP, outV);
        for (let k = 0; k < 3; k++) {
            outP[k] += side[k] * a.gate;
            outV[k] += along[k] * a.gateSpeed;
        }
    };
}

/**
 * The velocity the ship should have now to ride the descent ellipse (apoapsis at the gate on the side, periapsis
 * r_p opposite), and where on it the ship is. Velocity-to-be-gained guidance (Battin, An Introduction to the
 * Mathematics and Methods of Astrodynamics, 1999, §14): the ellipse's own velocity at the ship's true anomaly, plus
 * gentle corrections back onto it and into its plane. Gravity is the ellipse's, so nothing is predicted far ahead.
 * Returns the wanted velocity (heliocentric) and the true anomaly ν (negative inbound, 0 at periapsis).
 * @param {Game} game
 * @param {TargetRef} ref
 * @param {{standoff: number, gate: number}} a
 * @param {Vec3} side
 * @param {Vec3} along
 */
export function descentVelocity(game, ref, a, side, along) {
    const {r, v0, mu, p, q, n} = frameOf(game, ref, side, along);
    // Inbound from apoapsis (ν = ±π) to periapsis (0): an angle past a right angle is still on the way in.
    const raw = Math.atan2(dot(r, q), dot(r, p));
    const nu = raw > Math.PI / 2 ? raw - 2 * Math.PI : raw;
    const e = (a.gate - a.standoff) / (a.gate + a.standoff);
    const semilatus = a.standoff * (1 + e);
    const k = Math.sqrt(mu / semilatus);
    const conic = semilatus / (1 + e * Math.cos(nu));
    const distance = Math.hypot(r[0], r[1], r[2]);
    const wanted = [0, 1, 2].map(
        (i) =>
            v0[i] +
            k * (-Math.sin(nu) * p[i] + (e + Math.cos(nu)) * q[i]) +
            ((conic - distance) / PATH_TAU) * (r[i] / distance) -
            (dot(r, n) / PATH_TAU) * n[i],
    );
    return {wanted, nu};
}

/**
 * The velocity for the circular parking orbit at the ship's place in the descent plane, with gentle corrections to
 * the parking radius and into the plane.
 * @param {Game} game
 * @param {TargetRef} ref
 * @param {{standoff: number, speed: number}} a
 * @param {Vec3} side
 * @param {Vec3} along
 */
export function circularVelocity(game, ref, a, side, along) {
    const {r, v0, n} = frameOf(game, ref, side, along);
    const distance = Math.hypot(r[0], r[1], r[2]);
    const radial = r.map((x) => x / distance);
    const ahead = [n[1] * radial[2] - n[2] * radial[1], n[2] * radial[0] - n[0] * radial[2], n[0] * radial[1] - n[1] * radial[0]];
    return [0, 1, 2].map(
        (i) => v0[i] + a.speed * ahead[i] + ((a.standoff - distance) / PATH_TAU) * radial[i] - (dot(r, n) / PATH_TAU) * n[i],
    );
}

/**
 * The acceleration that closes a velocity error, never quicker than three steps so a long step cannot ring.
 * @param {Game} game
 * @param {Vec3} wanted
 * @param {number} step the last step's length, s
 * @returns {Vec3}
 */
export function velocityCommand(game, wanted, step) {
    const response = velocityResponse(step);
    return wanted.map((x, k) => (x - game.ship.velocity[k]) / response);
}

/**
 * The time a velocity error is closed over after a step of this length, s: never quicker than three steps.
 * @param {number} step
 */
export function velocityResponse(step) {
    return Math.max(PATH_RESPONSE, STEPS_PER_RESPONSE * step);
}

/**
 * The trim's acceleration toward a goal state: a wanted velocity that closes the distance at d/τ, never faster than
 * it can brake from, and a velocity loop on top. Saturating, it slows down rather than overshooting into the body.
 * The velocity loop is never quicker than three steps, so a long step at high warp cannot overshoot and ring.
 * @param {Game} game
 * @param {Vec3} goal
 * @param {Vec3} goalVelocity
 * @param {number} step the last step's length, s
 * @param {boolean} [gentle] holding station: creep back to the point, so corrections stay small and on RCS
 * @param {number} [limit] the most it may close at, m/s: the torch's RCS leg
 * @returns {Vec3}
 */
export function trimCommand(game, goal, goalVelocity, step, gentle = false, limit = Infinity) {
    const ship = game.ship;
    const e = goal.map((x, k) => x - ship.position[k]);
    const d = Math.hypot(e[0], e[1], e[2]);
    // Brake within the acceleration the trip was planned at, not the drive's all: the crew's limit, and margin for
    // the turn.
    const available = Math.min(game.autopilot.accel, driveAcceleration(game)) + rcsAcceleration(ship);
    const response = Math.max(gentle ? HOLD_RESPONSE : TRIM_RESPONSE, STEPS_PER_RESPONSE * step);
    const tau = Math.max(gentle ? HOLD_TAU : TRIM_TAU, 4 * response);
    const closing = Math.min(d / tau, Math.sqrt(2 * TRIM_BRAKE_SHARE * available * d), limit);
    return [0, 1, 2].map((k) => (goalVelocity[k] + (d > 0 ? (e[k] / d) * closing : 0) - ship.velocity[k]) / response);
}

/**
 * Flies an acceleration: the nose turns to it (or to a steadier direction given), the drive gives the part along the
 * nose and RCS the rest, as the autoland does. Returns the RCS translation command (body frame, -1 to 1).
 * @param {Game} game
 * @param {Vec3} total
 * @param {Vec3 | null} [aim] where to hold the nose instead: the steady part of the command, so small corrections
 *   do not swing a big ship about and empty its RCS on turning
 * @returns {Vec3}
 */
export function flyAcceleration(game, total, aim = null) {
    const ship = game.ship;
    const size = Math.hypot(total[0], total[1], total[2]);
    const rcs = rcsAcceleration(ship);
    const drive = driveAcceleration(game);
    if (drive <= 0) {
        // No drive (inside the torch's no-burn zone, or none left): everything on RCS, with the nose held still.
        ship.hold = 'kill';
        ship.throttle = 0;
        return rotateInverse([0, 0, 0], ship.attitude, total).map((x) => (rcs > 0 ? Math.max(-1, Math.min(1, x / rcs)) : 0));
    }
    const aimSize = aim ? Math.hypot(aim[0], aim[1], aim[2]) : 0;
    // A small command, steady part and all, goes on RCS with the nose held still: turning a big ship to follow a
    // small, wandering pull costs more than the push itself. Not for a drive weaker than the ship's own RCS: its few
    // tonnes of RCS gas would be gone in hours, so everything goes on the drive.
    const weakDrive = drive < rcs || ship.rcsGas < RCS_RESERVE * SHIP_CLASSES[ship.classId].rcsGas;
    // The share of RCS, but never more than the tug's: RCS translation costs gas in proportion to the ship's mass.
    const quiet = Math.min(QUIET_SHARE * rcs, QUIET_LIMIT, QUIET_DRIVE_SHARE * drive);
    if (!weakDrive && size <= quiet && aimSize <= quiet) {
        ship.hold = 'kill';
        ship.throttle = 0;
        return rotateInverse([0, 0, 0], ship.attitude, total).map((x) => (rcs > 0 ? Math.max(-1, Math.min(1, x / rcs)) : 0));
    }
    if (aim && aimSize > 0) {
        game.autopilot.burn = aim.map((x) => x / aimSize);
    } else if (size > 0) {
        game.autopilot.burn = total.map((x) => x / size);
    }
    ship.hold = 'burn';
    // Above rotation warp the attitude is set straight onto the burn this step (docs/physics.md), so the nose is on.
    const snapped = WARP_LEVELS[game.warpIndex] > ROTATION_WARP && size > 0;
    const nose = snapped ? [...game.autopilot.burn] : rotate([0, 0, 0], ship.attitude, [0, 0, 1]);
    const along = Math.max(0, nose[0] * total[0] + nose[1] * total[1] + nose[2] * total[2]);
    // The drive fires only with the nose on its aim; off it, thrust would push the ship the wrong way.
    const burn = game.autopilot.burn;
    const aimed = size > 0 && nose[0] * burn[0] + nose[1] * burn[1] + nose[2] * burn[2] > DRIVE_ALIGNMENT;
    ship.throttle = drive > 0 && aimed ? Math.min(1, along / drive) : 0;
    // RCS takes the sideways rest once the nose is on; a large command waits for the turn and the drive, since RCS
    // gas is only good for about a hundred metres per second in all.
    if (weakDrive || (!aimed && size > rcs)) {
        return [0, 0, 0];
    }
    const rest = total.map((x, k) => x - nose[k] * ship.throttle * drive);
    // For a torch, a rest beyond what RCS can give is the nose still settling on a big burn: the turn closes it, and
    // firing RCS flat out at it would spend the gas its no-burn legs need.
    if (lethalExhaust(ship.classId) && Math.hypot(rest[0], rest[1], rest[2]) > rcs) {
        return [0, 0, 0];
    }
    return rotateInverse([0, 0, 0], ship.attitude, rest).map((x) => (rcs > 0 ? Math.max(-1, Math.min(1, x / rcs)) : 0));
}

/**
 * Whether a hold is settled on its point, within some multiple of the arrival tolerance.
 * @param {{standoff: number, speed: number}} a
 * @param {{distance: number, speed: number}} miss
 * @param {number} [band]
 */
export function holdSettled(a, miss, band = 1) {
    return (
        miss.distance < band * Math.max(HOLD_DISTANCE_FLOOR, HOLD_DISTANCE * a.standoff) &&
        miss.speed < band * Math.max(HOLD_SPEED, HOLD_SPEED_SHARE * a.speed)
    );
}

/**
 * Whether the ship is captured: its orbit about the target clears the surface and air and is near circular.
 * @param {Game} game
 * @param {TargetRef} ref
 * @param {{standoff: number, radius: number, air: number}} a
 */
export function captured(game, ref, a) {
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    targetTrack(game, ref)(game.time, p, v);
    const r = game.ship.position.map((x, k) => x - p[k]);
    const dv = game.ship.velocity.map((x, k) => x - v[k]);
    const orbit = elementsFromState(r, dv, targetMu(game, ref));
    return orbit.e < 1 && orbit.periapsis > a.radius * (1 + CAPTURE_CLEARANCE) + a.air && orbit.apoapsis < CAPTURE_APOAPSIS * a.standoff;
}

/**
 * @param {number} standoff
 * @param {number} speed circular speed there, for the tolerance
 */
function hold(standoff, speed) {
    return {
        parent: -1,
        kind: /** @type {'hold'} */ ('hold'),
        standoff,
        speed,
        rate: 0,
        gate: 0,
        gateSpeed: 0,
        descent: 0,
        weak: false,
        radius: 0,
        air: 0,
    };
}

/**
 * The ship relative to the target, the target's velocity, its μ, and the descent plane's axes: p to periapsis
 * (−side), q the motion there (−along), n their normal.
 * @param {Game} game
 * @param {TargetRef} ref
 * @param {Vec3} side
 * @param {Vec3} along
 */
function frameOf(game, ref, side, along) {
    const c = [0, 0, 0];
    const v0 = [0, 0, 0];
    targetTrack(game, ref)(game.time, c, v0);
    const r = game.ship.position.map((x, k) => x - c[k]);
    const p = side.map((x) => -x);
    const q = along.map((x) => -x);
    const nx = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    const size = Math.hypot(nx[0], nx[1], nx[2]);
    return {r, v0, mu: targetMu(game, ref), p, q, n: nx.map((x) => x / size)};
}

/**
 * @param {Vec3} a
 * @param {Vec3} b
 */
function dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * The index of a body target's parent planet, or -1.
 * @param {Game} game
 * @param {TargetRef} ref
 */
function parentOf(game, ref) {
    if (ref.kind !== 'body') {
        return -1;
    }
    const name = game.bodies[ref.index].parent;
    return name === null ? -1 : game.bodies.findIndex((b) => b.name === name);
}

/**
 * The Hill radius of a body about its parent, a·(m/3M)^(1/3) (Murray and Dermott, Solar System Dynamics, §3.9).
 * @param {Game} game
 * @param {TargetRef} ref
 * @param {number} parent
 */
function hillRadius(game, ref, parent) {
    const a = Math.hypot(...game.states[parent].position.map((x, k) => x - game.states[ref.index].position[k]));
    return a * Math.cbrt(targetMu(game, ref) / (3 * game.bodies[parent].mu));
}

/**
 * The radius of the target's sphere of influence about its parent, a·(m/M)^(2/5); infinite for the Sun.
 * @param {Game} game
 * @param {TargetRef} ref
 */
function influence(game, ref) {
    if (ref.kind === 'body') {
        const body = game.bodies[ref.index];
        if (ref.index === 0) {
            return Infinity;
        }
        const parent =
            body.parent === null
                ? 0
                : Math.max(
                      0,
                      game.bodies.findIndex((b) => b.name === body.parent),
                  );
        return sphereOfInfluence(game.bodies, game.states, ref.index, parent);
    }
    // A charted body not yet loaded circles the Sun.
    const p = [0, 0, 0];
    targetTrack(game, ref)(game.time, p, [0, 0, 0]);
    const sun = game.states[0].position;
    return Math.hypot(...p.map((x, k) => x - sun[k])) * (targetMu(game, ref) / MU_SUN) ** 0.4;
}
