// The flight computer: where each attitude hold points, and the transfer autopilot that flies to a target.

import {leadPoint} from './combat.js';
import {feetAltitude, spinVector, surfaceVelocity} from './contact.js';
import {createStates, updateStates} from './ephemeris.js';
import {dominantBody, effectiveMu} from './gravity.js';
import {coaster, command, economyTof, fastestTgo} from './guidance.js';
import {rotate, rotateInverse} from './math/quat.js';
import {deltaV, maxAcceleration, rcsAcceleration} from './ship.js';
import {targetMu, targetName, targetRadius, targetTrack} from './targets.js';
import {WARP_LEVELS} from './time.js';
import {G0, KM} from './units.js';

/** Above this warp the ship's attitude is set straight onto its aim; matches ROTATION_WARP in game.js. */
const ROTATION_WARP_LIMIT = 10;

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').Autopilot} Autopilot
 * @typedef {import('../types.js').Vec3} Vec3
 * @typedef {import('../types.js').HoldMode} HoldMode
 */

/** Acceleration limits the pilot can pick for a transfer, in g. */
export const ACCEL_CHOICES = [0.1, 0.3, 1, 2];
/** Time-for-Δv choices: multiples of the fastest trip, and 0 for the trip that needs the least Δv. */
export const STRETCH_CHOICES = [1, 1.5, 2, 3, 0];
/** Arrival counts when the ship is this close to its arrival point, as a fraction of the standoff, plus a margin. */
const ARRIVAL_DISTANCE = 0.01;
const ARRIVAL_MARGIN = 500;
/** And its velocity matches to within this, m/s, or this fraction of the parking orbit speed. */
const ARRIVAL_SPEED = 2;
/** In the last this many seconds the arrival time is fixed and the guidance counts down to it. */
const TERMINAL = 900;
/** Flip-and-burn brakes at this share of the planned acceleration, leaving the rest to correct with. */
const BRAKE_SHARE = 0.85;
/** A burn direction this far from the nose is a flip: warp drops so the turn is flown, and seen, not snapped. */
const FLIP_ANGLE = (30 * Math.PI) / 180;
/** Velocity errors are closed over this share of the time to go, so the command neither dithers nor lags. */
const VELOCITY_RESPONSE = 0.02;
/** The drive fires only when the nose is this close to the commanded direction, rad. */
const ALIGNMENT = (3 * Math.PI) / 180;
/** Landing: touchdown speed, how the descent speed grows with height, its cap, and loop response times, s. */
const LANDING_SPEED = 0.25;
const DESCENT_GAIN = 0.01;
const MAX_DESCENT = 10;
const VERTICAL_RESPONSE = 2;
const LATERAL_RESPONSE = 8;
/** Below this height the ship stands on its drive for touchdown, m. */
const FINAL_HEIGHT = 300;
/** The final descent waits until sideways drift is under this, m/s. */
const TOUCHDOWN_DRIFT = 0.2;
/** Sideways drift under this, m/s, is left alone rather than chased with RCS. */
const DRIFT_DEADBAND = 0.05;
/** The gear comes down below this height, m. */
const GEAR_HEIGHT = 3000;
/** Arrival distance from a station's hub, m: inside docking range. */
const STATION_STANDOFF = 1000;
/** Departure burns on until the ship is unbound and this many radii out. */
const DEPARTURE_CLEARANCE = 3;
/** Departure burns tolerate frames this long, s. */
const DEPARTURE_FRAME = 60;
/** Longest trip the economy planner looks at, s (about three years). */
const ECONOMY_HORIZON = 3 * 365.25 * 86_400;

/** @returns {Autopilot} */
export function createAutopilot() {
    return {
        mode: 'off',
        accel: 0.3 * G0,
        stretch: 1,
        tgo: 0,
        eta: 0,
        deltaV: 0,
        lastUpdate: -Infinity,
        burn: [0, 0, 1],
        side: [1, 0, 0],
        along: [0, 1, 0],
        status: '',
        resumeWarp: -1,
    };
}

/**
 * Inertial direction the nose should point for a hold, or null for 'kill' (no direction, just stop rotating).
 * Orbit directions are relative to the dominant body; target directions to the target.
 * @param {Game} game
 * @param {HoldMode} hold
 * @returns {Vec3 | null}
 */
export function holdDirection(game, hold) {
    const ship = game.ship;
    if (hold === 'kill') {
        return null;
    }
    if (hold === 'burn') {
        return game.autopilot.burn;
    }
    if (hold === 'target' || hold === 'antitarget') {
        if (!game.target) {
            return null;
        }
        const p = [0, 0, 0];
        targetTrack(game, game.target)(game.time, p, [0, 0, 0]);
        // At a raider, point where a coilgun slug would meet it, not where it is.
        const lead = game.target.kind === 'raider' ? leadPoint(game) : null;
        const d = (lead ?? p.map((x, k) => x - ship.position[k])).map((x) => x * (hold === 'target' ? 1 : -1));
        return unit(d);
    }
    const c = dominantBody(game.bodies, game.states, ship.position);
    const r = ship.position.map((x, k) => x - game.states[c].position[k]);
    const v = ship.velocity.map((x, k) => x - game.states[c].velocity[k]);
    const h = [r[1] * v[2] - r[2] * v[1], r[2] * v[0] - r[0] * v[2], r[0] * v[1] - r[1] * v[0]];
    switch (hold) {
        case 'prograde':
            return unit(v);
        case 'retrograde':
            return unit(v.map((x) => -x));
        case 'normal':
            return unit(h);
        case 'antinormal':
            return unit(h.map((x) => -x));
        case 'radial':
            return unit(r);
        default:
            return unit(r.map((x) => -x));
    }
}

/**
 * Starts a transfer to the current target with the chosen acceleration and stretch, or explains why not.
 * @param {Game} game
 */
export function engage(game) {
    const pilot = game.autopilot;
    if (!game.target) {
        pilot.status = 'No target selected';
        return;
    }
    const most = maxAcceleration(game.ship);
    if (most <= 0) {
        pilot.status = 'No thrust available';
        return;
    }
    pilot.mode = 'transfer';
    pilot.lastUpdate = -Infinity;
    pilot.eta = 0;
    // Arrive on the side the ship comes from, circling in the ecliptic's sense of rotation.
    const now = [0, 0, 0];
    targetTrack(game, game.target)(game.time, now, [0, 0, 0]);
    pilot.side = unit(game.ship.position.map((x, k) => x - now[k]));
    const around = cross([0, 0, 1], pilot.side);
    pilot.along = Math.hypot(...around) > 0.1 ? unit(around) : unit(cross([1, 0, 0], pilot.side));
    const plan = planFrom(game);
    if (pilot.stretch === 0) {
        const helio = economyTof(game.ship.position, game.ship.velocity, game.time, plan.arrival, game.bodies[0].mu, ECONOMY_HORIZON);
        pilot.eta = game.time + helio.tof;
    } else if (pilot.stretch > 1) {
        const accel = Math.min(pilot.accel, most);
        pilot.eta =
            game.time + pilot.stretch * fastestTgo(plan.coast, plan.arrival, game.ship.position, game.ship.velocity, game.time, accel);
    }
    game.ship.hold = 'burn';
    pilot.status = `Transfer to ${targetName(game, game.target)}`;
}

/** @param {Game} game */
export function disengage(game) {
    game.autopilot.mode = 'off';
    game.ship.throttle = 0;
    game.ship.hold = 'kill';
}

/**
 * Runs the transfer autopilot before the ship moves this frame: updates the burn direction and the throttle.
 * @param {Game} game
 */
export function stepAutopilot(game) {
    const pilot = game.autopilot;
    if (pilot.mode !== 'transfer' || !game.target || game.ship.crashed) {
        return;
    }
    const ship = game.ship;
    const plan = planFrom(game);
    const most = maxAcceleration(ship);
    const accel = Math.min(pilot.accel, most);
    if (most <= 0) {
        pilot.status = 'Drive out: no thrust';
        ship.throttle = 0;
        return;
    }
    if (departing(game, plan)) {
        return;
    }
    if (pilot.eta <= 0) {
        pilot.tgo = fastestTgo(plan.coast, plan.arrival, ship.position, ship.velocity, game.time, accel);
        pilot.lastUpdate = game.time;
        if (pilot.tgo < TERMINAL) {
            // Re-solving the fastest time near the end only chases the target; fix the arrival time and count down.
            pilot.eta = game.time + pilot.tgo;
        }
    } else {
        pilot.tgo = pilot.eta - game.time;
    }
    const fixed = pilot.eta > 0 && pilot.stretch !== 1;
    const miss = arrivalError(game, plan);
    if (pilot.tgo < 2 || (miss.distance < plan.tolerance && miss.speed < plan.speedTolerance)) {
        finish(game, miss, plan);
        return;
    }
    if (pilot.stretch === 1 && pilot.eta <= 0) {
        flipAndBurn(game, plan, accel, most);
        return;
    }
    const a = command(plan.coast, plan.arrival, ship.position, ship.velocity, game.time, pilot.tgo, [0, 0, 0]);
    const wanted = Math.hypot(a[0], a[1], a[2]);
    pilot.burn = wanted > 0 ? a.map((x) => x / wanted) : pilot.burn;
    pilot.deltaV = fixed ? (wanted * pilot.tgo) / 2 : accel * pilot.tgo;
    const aligned = pointing(game, pilot.burn);
    ship.hold = 'burn';
    ship.throttle = aligned ? Math.min(1, Math.min(wanted, accel) / most) : 0;
    pilot.status = pilot.deltaV > deltaV(ship) ? 'Not enough Δv for this plan' : `Transfer to ${targetName(game, game.target)}`;
}

/**
 * The fastest plan, far from the target: a brachistochrone. Thrust at the planned acceleration toward the velocity
 * the ship should have, aimed at the target at the speed it can still brake from, √(2 a d). Early that is straight
 * at the target; once the ship is faster than it can stop, it points back: the ship flips once and brakes
 * retrograde at full thrust. Sideways drift is cancelled along the way. Inside the last TERMINAL seconds the
 * fixed-time ZEM/ZEV phase takes over for a precise arrival.
 * @param {Game} game
 * @param {ReturnType<typeof planFrom>} plan
 * @param {number} accel planned acceleration, m/s²
 * @param {number} most the drive's acceleration at full throttle, m/s²
 */
function flipAndBurn(game, plan, accel, most) {
    const ship = game.ship;
    const pilot = game.autopilot;
    const goal = [0, 0, 0];
    const goalVelocity = [0, 0, 0];
    plan.arrival(game.time, goal, goalVelocity);
    const r = goal.map((x, k) => x - ship.position[k]);
    const v = ship.velocity.map((x, k) => x - goalVelocity[k]);
    const d = Math.hypot(r[0], r[1], r[2]);
    const speed = Math.sqrt(2 * accel * BRAKE_SHARE * d);
    const error = r.map((x, k) => (x / d) * speed - v[k]);
    const size = Math.hypot(error[0], error[1], error[2]);
    if (size > 0) {
        pilot.burn = error.map((x) => x / size);
    }
    const wanted = Math.min(accel, size / Math.max(1, VELOCITY_RESPONSE * pilot.tgo));
    const nose = rotate([0, 0, 0], ship.attitude, [0, 0, 1]);
    const facing = nose[0] * pilot.burn[0] + nose[1] * pilot.burn[1] + nose[2] * pilot.burn[2];
    if (facing < Math.cos(FLIP_ANGLE) && WARP_LEVELS[game.warpIndex] > ROTATION_WARP_LIMIT) {
        pilot.resumeWarp = game.warpIndex;
        game.warpIndex = WARP_LEVELS.indexOf(ROTATION_WARP_LIMIT);
        game.events.push('Flipping for the braking burn: warp reduced');
    }
    // Δv still to spend: speed up from the closing speed v0 to the peak, then brake from it to rest. The peak comes
    // from the burn and brake distances adding to d: vp² = (2ad + v0²)·b/(a + b), with b the braking acceleration.
    // Any sideways drift has to be cancelled too.
    const closing = (r[0] * v[0] + r[1] * v[1] + r[2] * v[2]) / d;
    const sideways = Math.sqrt(Math.max(0, v[0] * v[0] + v[1] * v[1] + v[2] * v[2] - closing * closing));
    const brake = accel * BRAKE_SHARE;
    const peak = Math.sqrt(Math.max(0, (2 * accel * d + closing * Math.abs(closing)) * (brake / (accel + brake))));
    pilot.deltaV = (closing < peak ? 2 * peak - closing : Math.abs(closing)) + sideways;
    ship.hold = 'burn';
    const aligned = pointing(game, pilot.burn);
    ship.throttle = aligned ? Math.min(1, wanted / most) : 0;
    if (aligned && pilot.resumeWarp >= 0) {
        game.warpIndex = pilot.resumeWarp;
        pilot.resumeWarp = -1;
    }
    const braking = pilot.burn[0] * v[0] + pilot.burn[1] * v[1] + pilot.burn[2] * v[2] < 0;
    const phase = !aligned ? 'flip' : braking ? 'brake' : 'burn';
    pilot.status =
        pilot.deltaV > deltaV(ship)
            ? 'Not enough Δv for this plan'
            : `${PHASE_NAMES[phase]} · ${targetName(game, game.target ?? {kind: 'body', index: 0})}`;
}

/** What the flip-and-burn is doing, for the status line. */
const PHASE_NAMES = {burn: 'Burning toward', flip: 'Turning to', brake: 'Braking for'};

/**
 * Leaving a planet or moon for a target outside its sphere of influence: burn prograde until the orbit is unbound
 * and the ship is clear, then hand over to guidance. Guidance alone, steering at a far target from deep in a
 * gravity well, would thrust partly downhill for half of every orbit.
 * @param {Game} game
 * @param {ReturnType<typeof planFrom>} plan
 */
function departing(game, plan) {
    const ship = game.ship;
    const pilot = game.autopilot;
    const c = dominantBody(game.bodies, game.states, ship.position);
    if (c === 0) {
        return false;
    }
    const goal = [0, 0, 0];
    plan.arrival(game.time, goal, [0, 0, 0]);
    if (dominantBody(game.bodies, game.states, goal) === c) {
        return false;
    }
    const centre = game.states[c];
    const r = ship.position.map((x, k) => x - centre.position[k]);
    const v = ship.velocity.map((x, k) => x - centre.velocity[k]);
    const distance = Math.hypot(r[0], r[1], r[2]);
    const energy = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) / 2 - effectiveMu(game.bodies, game.states, c, ship.position) / distance;
    if (energy > 0 && distance > DEPARTURE_CLEARANCE * game.bodies[c].radius) {
        return false;
    }
    const most = maxAcceleration(ship);
    pilot.burn = unit(v);
    ship.hold = 'burn';
    const aligned = pointing(game, pilot.burn);
    ship.throttle = aligned ? Math.min(1, pilot.accel / most) : 0;
    pilot.tgo = Math.max(pilot.tgo, DEPARTURE_FRAME * 40);
    pilot.status = `Departing ${game.bodies[c].name}`;
    return true;
}

/**
 * Starts an automatic landing on the small body the ship is near, or explains why not.
 * @param {Game} game
 */
export function engageLanding(game) {
    const pilot = game.autopilot;
    const c = dominantBody(game.bodies, game.states, game.ship.position);
    if (!game.bodies[c].look.shape) {
        pilot.status = 'Landing needs a small body close by';
        return;
    }
    pilot.mode = 'landing';
    pilot.status = `Landing on ${game.bodies[c].name}`;
}

/**
 * One step of the automatic landing: descend on a speed profile that slows to a quarter metre per second at the
 * surface, and null drift across the turning ground. The main drive pushes up; RCS pushes down and trims sideways.
 * Returns the RCS translation command (body frame, -1 to 1).
 * @param {Game} game
 * @returns {Vec3}
 */
export function stepLanding(game) {
    const pilot = game.autopilot;
    const ship = game.ship;
    if (pilot.mode !== 'landing' || ship.crashed) {
        return [0, 0, 0];
    }
    if (ship.landed) {
        pilot.mode = 'off';
        pilot.status = `Down on ${game.bodies[ship.landed.body].name}`;
        game.events.push(pilot.status);
        ship.hold = 'kill';
        ship.throttle = 0;
        return [0, 0, 0];
    }
    const c = dominantBody(game.bodies, game.states, ship.position);
    const body = game.bodies[c];
    const state = game.states[c];
    if (!body.look.shape) {
        pilot.mode = 'off';
        pilot.status = 'Landing aborted: no small body below';
        return [0, 0, 0];
    }
    const {height, normal: slope, feet} = feetAltitude(body, state, ship);
    // Fly against the steady direction from the body's centre: the local surface normal flips at every facet edge.
    const fromCentre = feet.map((x, k) => x - state.position[k]);
    const normal = unit(fromCentre);
    const surface = surfaceVelocity(body, state, feet);
    const rel = ship.velocity.map((v, k) => v - surface[k]);
    const sink = rel[0] * normal[0] + rel[1] * normal[1] + rel[2] * normal[2];
    const drift = rel.map((v, k) => v - sink * normal[k]);
    const distance = Math.hypot(...ship.position.map((x, k) => x - state.position[k]));
    const gravity = body.mu / (distance * distance);
    const driftSpeed = Math.hypot(drift[0], drift[1], drift[2]);
    const final = height < FINAL_HEIGHT;
    // Near the ground, hold height until the drift is trimmed out: touching down while sliding topples the ship.
    const hold = final && driftSpeed > TOUCHDOWN_DRIFT;
    const rcs = rcsAcceleration(ship);
    // Never descend faster than the RCS alone could stop in the height left, so braking never needs a flip.
    const brakeable = Math.sqrt(rcs * Math.max(0, height));
    const wantedSink = hold ? 0 : -Math.min(MAX_DESCENT, LANDING_SPEED + DESCENT_GAIN * Math.max(0, height), LANDING_SPEED + brakeable);
    const up = Math.max(-rcs, gravity + (wantedSink - sink) / VERTICAL_RESPONSE);
    const lateralResponse = final ? LATERAL_RESPONSE / 3 : LATERAL_RESPONSE;
    const across = driftSpeed < DRIFT_DEADBAND ? [0, 0, 0] : drift.map((v) => -v / lateralResponse);
    // Holding station over turning ground means turning with it: feed forward the centripetal ω × (ω × r).
    const w = spinVector(body, state);
    const r = ship.position.map((x, k) => x - state.position[k]);
    const wr = [w[1] * r[2] - w[2] * r[1], w[2] * r[0] - w[0] * r[2], w[0] * r[1] - w[1] * r[0]];
    const centripetal = [w[1] * wr[2] - w[2] * wr[1], w[2] * wr[0] - w[0] * wr[2], w[0] * wr[1] - w[1] * wr[0]];
    ship.gear = ship.gear || height < GEAR_HEIGHT;
    pilot.tgo = Math.max(1, height / Math.max(LANDING_SPEED, -wantedSink));
    const drive = maxAcceleration(ship);
    const total = [0, 1, 2].map((k) => normal[k] * up + across[k] + centripetal[k]);
    // High up the nose follows the whole command; close in it stands on the local vertical for touchdown. Either way
    // the drive gives the part of the command along the nose, which is far cheaper than RCS, and RCS the rest.
    const size = Math.hypot(total[0], total[1], total[2]);
    pilot.burn = final ? slope : size === 0 ? normal : total.map((x) => x / size);
    ship.hold = 'burn';
    const nose = rotate([0, 0, 0], ship.attitude, [0, 0, 1]);
    const along = Math.max(0, nose[0] * total[0] + nose[1] * total[1] + nose[2] * total[2]);
    ship.throttle = drive > 0 ? Math.min(1, along / drive) : 0;
    const wanted = total.map((x, k) => x - nose[k] * ship.throttle * drive);
    const local = rotateInverse([0, 0, 0], ship.attitude, wanted);
    pilot.status = `Landing on ${body.name}: ${height.toFixed(0)} m, sink ${(-sink).toFixed(2)} m/s`;
    return local.map((x) => (rcs > 0 ? Math.max(-1, Math.min(1, x / rcs)) : 0));
}

/**
 * The longest frame the autopilot can tolerate, s: a small fraction of the time to go, so the end is flown finely.
 * @param {Game} game
 */
export function autopilotFrameLimit(game) {
    if (game.autopilot.mode === 'landing') {
        return Math.max(0.05, game.autopilot.tgo / 60);
    }
    return game.autopilot.mode === 'transfer' ? Math.max(0.05, game.autopilot.tgo / 40) : Infinity;
}

/**
 * Everything guidance needs: how the ship coasts, where it must arrive, and how close counts.
 * The arrival point is a circular parking orbit about the target at a standoff distance, fixed at engagement.
 * @param {Game} game
 */
function planFrom(game) {
    const ref = /** @type {import('../types.js').TargetRef} */ (game.target);
    const track = targetTrack(game, ref);
    const radius = targetRadius(game, ref);
    const air = ref.kind === 'body' ? (game.bodies[ref.index].look.atmosphere?.height ?? 0) : 0;
    // A station's hub is met 1 km off, inside docking range; bodies from a parking orbit.
    const standoff =
        ref.kind === 'station' || ref.kind === 'wreck'
            ? STATION_STANDOFF
            : radius < 100 * KM
              ? radius + Math.max(2 * KM, radius)
              : radius * 1.25 + air;
    const speed = Math.sqrt(targetMu(game, ref) / standoff);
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
    /** @type {import('./guidance.js').Track} */
    const arrival = (t, outP, outV) => {
        track(t, outP, outV);
        for (let k = 0; k < 3; k++) {
            outP[k] += side[k] * standoff;
            outV[k] += along[k] * speed;
        }
    };
    return {
        coast: coaster(game.bodies, statesAt),
        arrival,
        tolerance: ARRIVAL_DISTANCE * standoff + ARRIVAL_MARGIN,
        speedTolerance: Math.max(ARRIVAL_SPEED, 0.02 * speed),
    };
}

/**
 * @param {Game} game
 * @param {ReturnType<typeof planFrom>} plan
 */
function arrivalError(game, plan) {
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    plan.arrival(game.time, p, v);
    return {
        distance: Math.hypot(...p.map((x, k) => x - game.ship.position[k])),
        speed: Math.hypot(...v.map((x, k) => x - game.ship.velocity[k])),
    };
}

/**
 * @param {Game} game
 * @param {{distance: number, speed: number}} miss
 * @param {ReturnType<typeof planFrom>} plan
 */
function finish(game, miss, plan) {
    const name = targetName(game, /** @type {import('../types.js').TargetRef} */ (game.target));
    const good = miss.distance < plan.tolerance * 20 && miss.speed < plan.speedTolerance * 10;
    game.autopilot.mode = good ? 'arrived' : 'off';
    game.autopilot.status = good ? `Arrived at ${name}` : `Missed ${name} by ${(miss.distance / 1000).toFixed(0)} km`;
    game.events.push(game.autopilot.status);
    game.ship.throttle = 0;
    game.ship.hold = 'kill';
}

/**
 * Whether the nose is on a direction. Under high warp the attitude is set straight onto the aim each frame
 * (docs/physics.md), so it counts as on.
 * @param {Game} game
 * @param {Vec3} direction
 */
function pointing(game, direction) {
    if (WARP_LEVELS[game.warpIndex] > ROTATION_WARP_LIMIT) {
        return true;
    }
    const nose = rotate([0, 0, 0], game.ship.attitude, [0, 0, 1]);
    return nose[0] * direction[0] + nose[1] * direction[1] + nose[2] * direction[2] > Math.cos(ALIGNMENT);
}

/** @param {Vec3} v */
function unit(v) {
    const l = Math.hypot(v[0], v[1], v[2]);
    return l > 0 ? v.map((x) => x / l) : [0, 0, 1];
}

/**
 * @param {Vec3} a
 * @param {Vec3} b
 */
function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
