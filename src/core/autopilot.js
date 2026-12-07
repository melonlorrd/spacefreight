// The flight computer: where each attitude hold points, and the transfer autopilot that flies to a target.

import {
    arrivalFor,
    captured,
    circularVelocity,
    descentVelocity,
    flyAcceleration,
    gateTrack,
    holdSettled,
    holdTrack,
    trimCommand,
    velocityCommand,
} from './arrival.js';
import {leadPoint} from './combat.js';
import {feetAltitude, spinVector, surfaceVelocity} from './contact.js';
import {createStates, updateStates} from './ephemeris.js';
import {accelerationAt, dominantBody, effectiveMu, smallBodyNear} from './gravity.js';
import {coaster, command, dipsBelow, economyTof, fastestTgo} from './guidance.js';
import {propagate} from './kepler.js';
import {lambert} from './lambert.js';
import {rotate, rotateInverse} from './math/quat.js';
import {deltaV, maxAcceleration, rcsAcceleration} from './ship.js';
import {inPlanetSystem, PHASE_GAIN, spiralCommand, systemPlanet} from './spiral.js';
import {targetName, targetTrack} from './targets.js';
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
/** The cruise hands over when the ship is this close to its goal, as a fraction of the gate or standoff, plus a margin. */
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
/** The trim and the hold run in the last this many seconds, give up after this long, and fly frames this long, s. */
const TRIM_TIME = 60;
const TRIM_LIMIT = 2 * 3600;
/** A drive under this, m/s², gets this long to settle: the ion hauler needs hours just to stop. */
const WEAK_TRIM_ACCEL = 0.01;
const WEAK_TRIM_LIMIT = 2 * 86_400;
const HOLD_FRAME = 100 / 60;
/** While the target is farther than this many gate radii (or standoffs), the arrival side follows the approach. */
const APPROACH_FREEZE = 50;
/** The descent hands over to entering orbit this close to periapsis, rad, or this close in, in parking radii. */
const PERIAPSIS_ANGLE = (5 * Math.PI) / 180;
const PERIAPSIS_REACH = 1.02;
/** In orbit once captured and within this share of the circular speed of the circular velocity. */
const CIRCULAR_MATCH = 0.02;
/** A hold hands over to the trim once closing speed² exceeds this share of 2 × planned acceleration × distance. */
const HANDOVER_BRAKE = 0.8;
/** An economy trip inside a system samples its departure at this many points round the parking orbit. */
const DEPARTURE_SAMPLES = 24;
/** Lambert arcs may not pass closer than this many radii (plus air) to the planet they are solved about. */
const LAMBERT_FLOOR = 1.05;
/** Lengthening an in-system flight to clear the planet: this factor a step, at most this many steps. */
const CLEAR_GROWTH = 1.25;
const CLEAR_STEPS = 16;
/** The Lambert cruise coasts while its velocity error asks for under this, m/s². */
const LAMBERT_IDLE = 1e-3;
/** A hold drifts until it is this many arrival tolerances off its point; a pull off the point over this, m/s², is
 * flown even then. The goal's motion is differenced over this step, s. */
const HOLD_BAND = 2;
const DRIFT_PULL = 1e-4;
// Long enough that the ephemerides' fine-grained noise does not show in a second difference; velocities take a
// shorter step, where the path's curve would show instead.
const FEED_STEP = 60;
const VELOCITY_STEP = 10;
/** The shortest descent from inside the gate, s. */
const MIN_DESCENT = 600;
/** An economy trip inside a planet's system looks this many Hohmann transfer times ahead. */
const LOCAL_HOHMANNS = 2;
/** Departure climbs until the body pulls with under this share of the planned acceleration. */
const WELL_PULL = 0.1;
/** Inside a planet's system the trip is flown in fixed time, at least this many times the fastest. */
const LOCAL_STRETCH = 1.5;
/** A spiral is done when its semi-major axis is within this share of the goal's radius, near circular (eccentricity
 * under this), and, beside a small body or station, within this distance (or this many standoffs) of the point. The
 * status says Phasing while the phase still lags by more than this, rad. */
const SPIRAL_DONE = 0.005;
const SPIRAL_ROUND = 0.05;
const SPIRAL_REACH = 20_000;
const SPIRAL_REACH_SHARE = 2;
/** A weak drive keeps choosing its side of a small moon until its radius is within this share of the moon's; on the
 * moon's orbit the trim takes over within this share of the hold distance. */
const SPIRAL_MATCHED = 0.01;
const ALONG_REACH = 0.2;
const PHASE_SHOWN = 0.01;
/** A pass by a planet or moon is kept this many radii (plus any air) from its centre, and at least this high, m. */
const CLEARANCE_RADII = 1.5;
const CLEARANCE_MIN = 200_000;
/** Beyond this share of a moon's Hill radius, the ship departs from the moon's planet instead. */
const EDGE_OF_MOON = 0.5;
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
        phase: 'cruise',
        depart: 0,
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
    if (game.target.kind === 'raider') {
        // A raider is fought, not flown to: hold the nose on its lead (7) instead.
        pilot.status = 'Hold on the raider with 7; no transfer to a ship in a fight';
        return;
    }
    const most = maxAcceleration(game.ship);
    if (most <= 0) {
        pilot.status = 'No thrust available';
        return;
    }
    const name = targetName(game, game.target);
    const accel = Math.min(pilot.accel, most);
    const arrival = arrivalFor(game, game.target, accel);
    if (arrival.well >= 0 && !inPlanetSystem(game, arrival.well)) {
        // A low-thrust crossing between planets needs low-thrust trajectory optimisation, which this autopilot does
        // not do (docs/physics.md, Low-thrust spirals): it would fly a plan that ends short or in the ground.
        pilot.status = `Too weak a drive to fly from here to ${name}: the autopilot spirals within a planet's system only`;
        return;
    }
    if (arrival.tooFast) {
        pilot.status = `Too weak a drive to manoeuvre by ${name}: it orbits too fast for ${((accel / G0) * 1000).toFixed(2)} milli-g`;
        return;
    }
    // A timed plan is flown close to a straight flip-and-burn: one that needs more Δv than is aboard would burn the
    // ship dry on the way and leave it coasting on, so it is refused. The economy plan's arcs cost less; it is flown.
    const need = timedNeed(game, accel);
    if (need && need.deltaV > deltaV(game.ship)) {
        pilot.status = `Not enough Δv for this plan: about ${(need.deltaV / 1000).toFixed(0)} km/s, ${(deltaV(game.ship) / 1000).toFixed(1)} on board (Y for a slower plan)`;
        return;
    }
    pilot.mode = 'transfer';
    pilot.phase = 'cruise';
    pilot.depart = 0;
    pilot.lastUpdate = -Infinity;
    pilot.eta = 0;
    pilot.tgo = 0;
    aimArrival(game, arrival);
    if (arrival.well >= 0 && inPlanetSystem(game, arrival.well)) {
        // A drive too weak for this well spirals here (docs/physics.md, Low-thrust spirals).
        pilot.phase = 'spiral';
        game.ship.hold = 'burn';
        pilot.status = `Spiralling · ${name}`;
        return;
    }
    const range = targetDistance(game);
    if (arrival.kind === 'orbit' && range < arrival.gate) {
        // Already inside the gate: descend from here.
        beginDescent(game, arrival, range);
        game.ship.hold = 'burn';
        pilot.status = `Descending to orbit · ${name}`;
        return;
    }
    const plan = planFrom(game, arrival);
    // Inside a planet's system the time is set once any climb out of the well is done (in the cruise).
    if (!inSystem(game, plan)) {
        setArrivalTime(game, plan, accel, pilot.stretch);
    }
    game.ship.hold = 'burn';
    pilot.status = `Transfer to ${name}`;
    if (need && need.time > game.ship.lifeSupport) {
        game.events.push(`Warning: life support may run out before ${name}; a faster plan would help`);
    }
}

/**
 * What a timed plan needs, as a straight trip at the planned acceleration stretched by the plan, plus matching
 * velocity: its Δv and time; null for the economy plan, whose arcs are not straight.
 * @param {Game} game
 * @param {number} accel
 */
function timedNeed(game, accel) {
    const pilot = game.autopilot;
    if (pilot.stretch === 0 || accel <= 0 || !game.target) {
        return null;
    }
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    targetTrack(game, game.target)(game.time, p, v);
    const d = Math.hypot(...p.map((x, k) => x - game.ship.position[k]));
    const relative = Math.hypot(...v.map((x, k) => x - game.ship.velocity[k]));
    // Accelerate, coast, brake over d in T = stretch·2√(d/a): the cruise speed is (aT − √(a²T² − 4ad)) / 2.
    const time = pilot.stretch * 2 * Math.sqrt(d / accel);
    const cruise = (accel * time - Math.sqrt(Math.max(0, accel * accel * time * time - 4 * accel * d))) / 2;
    return {deltaV: 2 * cruise + relative, time};
}

/** @param {Game} game */
export function disengage(game) {
    game.autopilot.mode = 'off';
    game.ship.throttle = 0;
    game.ship.hold = 'kill';
}

/**
 * Whether the autopilot is flying the ship: a transfer, or holding station after one. Taking the controls hands
 * it back.
 * @param {Game} game
 */
export function flying(game) {
    return game.autopilot.mode === 'transfer' || game.autopilot.mode === 'holding';
}

/**
 * Runs the transfer autopilot before the ship moves this frame: updates the burn direction and the throttle, and
 * returns the RCS translation command (body frame, -1 to 1) for the trim and the hold.
 * @param {Game} game
 * @returns {Vec3}
 */
export function stepAutopilot(game) {
    const pilot = game.autopilot;
    const ship = game.ship;
    if (flying(game) && !game.target) {
        // The target went away (a rescue expired, a raider left): stop rather than burn on toward nothing.
        disengage(game);
        pilot.status = 'Target lost';
        return [0, 0, 0];
    }
    if (!flying(game) || !game.target || ship.crashed) {
        return [0, 0, 0];
    }
    if (ship.docked !== null || ship.landed) {
        disengage(game);
        return [0, 0, 0];
    }
    const most = maxAcceleration(ship);
    const accel = Math.min(pilot.accel, most);
    if (most <= 0 && rcsAcceleration(ship) <= 0) {
        pilot.status = 'Drive out: no thrust';
        ship.throttle = 0;
        return [0, 0, 0];
    }
    const arrival = arrivalFor(game, game.target, accel);
    const name = targetName(game, game.target);
    if (pilot.mode === 'holding') {
        // Coast inside a band of twice the arrival tolerance; correct back to the point once outside it. Chasing
        // every centimetre would empty the RCS in hours.
        const plan = planFrom(game, arrival);
        const miss = missOf(game, plan.final);
        pilot.status = `Holding station · ${name}`;
        const {command, feed, steady} = toward(game, plan.final, true);
        if (pilot.phase === 'drift' && !holdSettled(arrival, miss, HOLD_BAND)) {
            pilot.phase = 'trim';
        } else if (pilot.phase !== 'drift' && holdSettled(arrival, miss, 1)) {
            pilot.phase = 'drift';
        }
        // Drifting in the band: only the steady pull is flown (beside Phobos, on the drive); where nothing pulls,
        // the ship just coasts.
        if (pilot.phase === 'drift' && feed < DRIFT_PULL) {
            ship.throttle = 0;
            ship.hold = 'kill';
            return [0, 0, 0];
        }
        const aim = feed > DRIFT_PULL ? steady : null;
        return flyAcceleration(game, pilot.phase === 'drift' ? steady : command, aim);
    }
    if (pilot.phase === 'cruise') {
        if (cruise(game, arrival, accel, most)) {
            steerClear(game, accel, most, arrival.kind === 'hold');
            return [0, 0, 0];
        }
    }
    if (pilot.phase === 'spiral') {
        return spiralStep(game, arrival, accel, most, name);
    }
    if (pilot.phase === 'descent') {
        const {wanted, nu} = descentVelocity(game, game.target, arrival, pilot.side, pilot.along);
        const r = targetDistance(game);
        if (nu < -PERIAPSIS_ANGLE && r > arrival.standoff * PERIAPSIS_REACH) {
            // Time to periapsis along the ellipse, roughly: the angle left over the mean rate.
            pilot.tgo = (-nu / Math.PI) * arrival.descent;
            pilot.status = `Descending to orbit · ${name}`;
            return flyAcceleration(game, velocityCommand(game, wanted, frameStep(game)));
        }
        pilot.phase = 'trim';
        pilot.eta = game.time;
    }
    return trimStep(game, arrival, name);
}

/**
 * The cruise to the gate (orbit) or the station-keeping point (hold), by flip-and-burn or fixed-time guidance.
 * Returns true while it is still cruising; false once it has handed over to the descent or the trim.
 * @param {Game} game
 * @param {ReturnType<typeof arrivalFor>} arrival
 * @param {number} accel
 * @param {number} most
 */
function cruise(game, arrival, accel, most) {
    const pilot = game.autopilot;
    const ship = game.ship;
    const ref = /** @type {import('../types.js').TargetRef} */ (game.target);
    const scale = arrival.kind === 'orbit' ? arrival.gate : arrival.standoff;
    const range = targetDistance(game);
    if (pilot.tgo > TERMINAL && range > APPROACH_FREEZE * scale) {
        aimArrival(game, arrival);
    }
    const plan = planFrom(game, arrival);
    if (departing(game, plan)) {
        return true;
    }
    if (pilot.eta <= 0 && pilot.lastUpdate === -Infinity && inSystem(game, plan)) {
        setArrivalTime(game, plan, accel, pilot.stretch === 0 ? 0 : Math.max(LOCAL_STRETCH, pilot.stretch));
    }
    if (pilot.eta <= 0) {
        pilot.tgo = fastestTgo(plan.coast, plan.approach, ship.position, ship.velocity, game.time, accel);
        pilot.lastUpdate = game.time;
        if (pilot.tgo < TERMINAL) {
            // Re-solving the fastest time near the end only chases the target; fix the arrival time and count down.
            pilot.eta = game.time + pilot.tgo;
        }
    } else {
        pilot.tgo = pilot.eta - game.time;
    }
    const miss = missOf(game, plan.goal);
    // Beside a small body or a station the trim, which brakes in time, flies the last minute.
    const near = arrival.kind === 'hold' && pilot.eta > 0 && pilot.tgo < TRIM_TIME;
    if (near || pilot.tgo < 2 || (miss.distance < plan.tolerance && miss.speed < plan.speedTolerance)) {
        if (arrival.kind === 'orbit') {
            beginDescent(game, arrival, arrival.gate);
        } else {
            pilot.phase = 'trim';
            pilot.eta = game.time;
        }
        return false;
    }
    // Beside a small body or a station, in the last stretch, hand over to the trim once the ship closes faster than it
    // could stop; earlier, high speed is the plan.
    // A Lambert cruise matches position, not velocity, so it hands over whenever it must start braking.
    const lambertCruise = (pilot.stretch === 0 || inSystem(game, plan)) && pilot.eta > 0;
    const last = (pilot.eta > 0 && pilot.tgo < TERMINAL) || lambertCruise;
    if (arrival.kind === 'hold' && last && miss.speed ** 2 > HANDOVER_BRAKE * accel * miss.distance) {
        pilot.phase = 'trim';
        pilot.eta = game.time;
        return false;
    }
    if (pilot.stretch === 1 && pilot.eta <= 0) {
        flipAndBurn(game, plan, accel, most);
        return true;
    }
    // Economy trips, and every trip inside a planet's system, follow a Lambert arc: exact in a deep well.
    if ((pilot.stretch === 0 || inSystem(game, plan)) && pilot.eta > 0) {
        const wanted = lambertVelocity(game, plan)?.wanted;
        if (!wanted) {
            // No arc that clears the planet from here just now: coast a little and solve again.
            ship.throttle = 0;
            pilot.status = `Waiting to depart · ${targetName(game, ref)}`;
            return true;
        }
        {
            const a = velocityCommand(game, wanted, frameStep(game));
            const size = Math.hypot(a[0], a[1], a[2]);
            if (size > 0) {
                pilot.burn = a.map((x) => x / size);
            }
            const needed = Math.hypot(...wanted.map((x, k) => x - ship.velocity[k]));
            ship.hold = 'burn';
            if (game.time < pilot.depart) {
                ship.throttle = 0;
                pilot.status = `Waiting to depart · ${targetName(game, ref)}`;
                return true;
            }
            pilot.deltaV = needed;
            ship.throttle = pointing(game, pilot.burn) && most > 0 && size > LAMBERT_IDLE ? Math.min(1, Math.min(size, accel) / most) : 0;
            pilot.status = `Transfer to ${targetName(game, ref)}`;
            return true;
        }
    }
    const fixed = pilot.eta > 0 && pilot.stretch !== 1;
    const a = command(plan.coast, plan.goal, ship.position, ship.velocity, game.time, pilot.tgo, [0, 0, 0]);
    const wanted = Math.hypot(a[0], a[1], a[2]);
    pilot.burn = wanted > 0 ? a.map((x) => x / wanted) : pilot.burn;
    pilot.deltaV = fixed ? (wanted * pilot.tgo) / 2 : accel * pilot.tgo;
    ship.hold = 'burn';
    ship.throttle = pointing(game, pilot.burn) && most > 0 ? Math.min(1, Math.min(wanted, accel) / most) : 0;
    pilot.status = pilot.deltaV > deltaV(ship) ? 'Not enough Δv for this plan' : `Transfer to ${targetName(game, ref)}`;
    return true;
}

/**
 * One step of a low-thrust spiral inside a planet's well: tangential thrust toward the goal's radius, phasing onto
 * the goal, then the trim beside a small body or station; for the planet itself, done once captured near circular.
 * @param {Game} game
 * @param {ReturnType<typeof arrivalFor>} arrival
 * @param {number} accel
 * @param {number} most
 * @param {string} name
 * @returns {Vec3}
 */
function spiralStep(game, arrival, accel, most, name) {
    const pilot = game.autopilot;
    const ship = game.ship;
    const ref = /** @type {import('../types.js').TargetRef} */ (game.target);
    const planet = arrival.well >= 0 ? arrival.well : systemPlanet(game, ref);
    // Spiralling to the moon's radius carries the ship round many times: choose the side to hold on afresh until
    // the radius is nearly matched, then keep it for the approach along the orbit.
    if (arrival.alongOrbit) {
        const centre = game.states[planet].position;
        const moon = [0, 0, 0];
        targetTrack(game, ref)(game.time, moon, [0, 0, 0]);
        const r = Math.hypot(...ship.position.map((x, k) => x - centre[k]));
        const orbit = Math.hypot(...moon.map((x, k) => x - centre[k]));
        if (Math.abs(r - orbit) > SPIRAL_MATCHED * orbit) {
            aimArrival(game, arrival);
        }
    }
    const plan = planFrom(game, arrival);
    const toPlanet = ref.kind === 'body' && ref.index === planet;
    const goal = [0, 0, 0];
    plan.final(game.time, goal, [0, 0, 0]);
    const radius = toPlanet ? arrival.standoff : Math.hypot(...goal.map((x, k) => x - game.states[planet].position[k]));
    const spiral = spiralCommand(game, planet, plan.final, radius, !toPlanet, accel);
    if (toPlanet && spiral.error < SPIRAL_DONE && spiral.eccentricity < SPIRAL_ROUND && captured(game, ref, arrival)) {
        pilot.mode = 'arrived';
        pilot.status = `In orbit about ${name}`;
        game.events.push(pilot.status);
        ship.throttle = 0;
        ship.hold = 'kill';
        return [0, 0, 0];
    }
    const miss = missOf(game, plan.final);
    // Hand over to the trim close by, slow enough that the weak drive can stop in the distance left.
    const stoppable = miss.speed ** 2 < accel * miss.distance;
    const reach = arrival.alongOrbit ? ALONG_REACH * arrival.standoff : Math.max(SPIRAL_REACH, arrival.standoff * SPIRAL_REACH_SHARE);
    if (!toPlanet && stoppable && spiral.error < SPIRAL_DONE && miss.distance < reach) {
        pilot.phase = 'trim';
        pilot.eta = game.time;
        return trimStep(game, arrival, name);
    }
    const a = velocityCommand(game, spiral.wanted, frameStep(game));
    const size = Math.hypot(a[0], a[1], a[2]);
    if (size > 0) {
        pilot.burn = a.map((x) => x / size);
    }
    ship.hold = 'burn';
    ship.throttle = pointing(game, pilot.burn) && most > 0 ? Math.min(1, Math.min(size, accel) / most) : 0;
    steerClear(game, accel, most, !toPlanet);
    // Roughly the Δv left over the acceleration: the change in circular speed.
    const mu = game.bodies[planet].mu;
    const r = Math.hypot(...ship.position.map((x, k) => x - game.states[planet].position[k]));
    // Phasing closes the angle at about 1.5·n·k a second (n the orbital rate), so the last of it takes ~1/(1.5·n·k).
    const phasing = Math.abs(spiral.theta) > PHASE_SHOWN ? 1 / (1.5 * Math.sqrt(mu / radius ** 3) * PHASE_GAIN) : 0;
    pilot.tgo = Math.abs(Math.sqrt(mu / r) - Math.sqrt(mu / radius)) / Math.max(accel, 1e-9) + phasing + 1;
    const raising = r < radius;
    pilot.status = `${spiral.error < SPIRAL_DONE && Math.abs(spiral.theta) > PHASE_SHOWN ? 'Phasing' : raising ? 'Spiralling out' : 'Spiralling in'} · ${name}`;
    return [0, 0, 0];
}

/**
 * Bends the cruise round a planet or moon (not the target) that its coasting path would pass too close to within the
 * time to go (docs/physics.md, Bodies in the way): the earliest such pass is pushed out to the clearance, across the
 * line of sight, by 2·(clearance − miss)/t² added to what the cruise commands.
 * @param {Game} game
 * @param {number} accel
 * @param {number} most
 * @param {boolean} [holding] the goal is a point beside the target body, which must be cleared too
 */
function steerClear(game, accel, most, holding = false) {
    const ship = game.ship;
    const pilot = game.autopilot;
    // Arriving at a body, it is the goal; holding beside one, it is in the way like any other, only closer is fine.
    const target = game.target?.kind === 'body' && !holding ? game.target.index : -1;
    const near = game.target?.kind === 'body' && holding ? game.target.index : -1;
    const horizon = pilot.tgo > 0 ? pilot.tgo : Infinity;
    /** @type {{when: number, push: Vec3} | null} */
    let threat = null;
    for (const [i, body] of game.bodies.entries()) {
        if (i === 0 || i === target || (body.kind !== 'planet' && body.kind !== 'moon')) {
            continue;
        }
        const s = game.states[i];
        const r = s.position.map((x, k) => x - ship.position[k]);
        const v = ship.velocity.map((x, k) => x - s.velocity[k]);
        const speed2 = v[0] ** 2 + v[1] ** 2 + v[2] ** 2;
        const when = speed2 > 0 ? (r[0] * v[0] + r[1] * v[1] + r[2] * v[2]) / speed2 : -1;
        if (!(when > 0 && when < horizon) || (threat && when >= threat.when)) {
            continue;
        }
        // Where the ship passes relative to the body, and the clearance it should keep.
        const miss = v.map((x, k) => x * when - r[k]);
        const distance = Math.hypot(miss[0], miss[1], miss[2]);
        const surface = body.radius + (body.look.atmosphere?.height ?? 0);
        const clearance = i === near ? CLEARANCE_RADII * surface + KM : Math.max(CLEARANCE_RADII * surface, surface + CLEARANCE_MIN);
        if (distance >= clearance) {
            continue;
        }
        const away = distance > 1 ? miss.map((x) => x / distance) : unit(cross(v, [0, 0, 1]));
        const size = (2 * (clearance - distance)) / (when * when);
        threat = {when, push: away.map((x) => x * size)};
    }
    if (!threat) {
        return;
    }
    const commanded = pilot.burn.map((x) => x * ship.throttle * most);
    const total = commanded.map((x, k) => x + threat.push[k]);
    const size = Math.hypot(total[0], total[1], total[2]);
    if (size > 0) {
        pilot.burn = total.map((x) => x / size);
    }
    ship.hold = 'burn';
    ship.throttle = pointing(game, pilot.burn) && most > 0 ? Math.min(1, Math.min(size, accel) / most) : 0;
    pilot.status = `Steering clear · ${targetName(game, /** @type {import('../types.js').TargetRef} */ (game.target))}`;
}

/**
 * From the gate (or from inside it), the descent ellipse's half-period to the parking orbit, fixed.
 * @param {Game} game
 * @param {ReturnType<typeof arrivalFor>} arrival
 * @param {number} from radius the descent starts at, m
 */
function beginDescent(game, arrival, from) {
    const pilot = game.autopilot;
    const mu = arrival.speed * arrival.speed * arrival.standoff;
    const semi = (Math.max(from, arrival.standoff) + arrival.standoff) / 2;
    pilot.phase = 'descent';
    pilot.eta = game.time + Math.max(MIN_DESCENT, Math.PI * Math.sqrt(semi ** 3 / mu));
    pilot.tgo = pilot.eta - game.time;
}

/**
 * The trim onto the final point, and the end of the transfer: holding station once settled beside a small body
 * or station, or in orbit once captured. Gives up with the reason if it has not settled in TRIM_LIMIT.
 * @param {Game} game
 * @param {ReturnType<typeof arrivalFor>} arrival
 * @param {string} name
 * @returns {Vec3}
 */
function trimStep(game, arrival, name) {
    const pilot = game.autopilot;
    const ref = /** @type {import('../types.js').TargetRef} */ (game.target);
    const plan = planFrom(game, arrival);
    pilot.tgo = pilot.eta - game.time;
    if (arrival.kind === 'orbit') {
        const wanted = circularVelocity(game, ref, arrival, pilot.side, pilot.along);
        const error = Math.hypot(...wanted.map((x, k) => x - game.ship.velocity[k]));
        if (captured(game, ref, arrival) && error < CIRCULAR_MATCH * arrival.speed) {
            pilot.mode = 'arrived';
            pilot.status = `In orbit about ${name}`;
            game.events.push(pilot.status);
            game.ship.throttle = 0;
            game.ship.hold = 'kill';
            return [0, 0, 0];
        }
        if (pilot.tgo < -TRIM_LIMIT) {
            disengage(game);
            pilot.status = `Could not settle at ${name}: autopilot off`;
            game.events.push(pilot.status);
            return [0, 0, 0];
        }
        pilot.status = `Entering orbit · ${name}`;
        return flyAcceleration(game, velocityCommand(game, wanted, frameStep(game)));
    }
    if (holdSettled(arrival, missOf(game, plan.final))) {
        pilot.mode = 'holding';
        pilot.phase = 'drift';
        pilot.status = `Holding station · ${name}`;
        game.events.push(`Arrived at ${name}: holding station`);
    } else if (pilot.tgo < -(maxAcceleration(game.ship) < WEAK_TRIM_ACCEL ? WEAK_TRIM_LIMIT : TRIM_LIMIT)) {
        disengage(game);
        pilot.status = `Could not settle at ${name}: autopilot off`;
        game.events.push(pilot.status);
        return [0, 0, 0];
    } else {
        pilot.status = `Matching ${name}`;
    }
    return flyAcceleration(game, toward(game, plan.final).command);
}

/**
 * The trim's acceleration toward a track's state now, and the steady part of it. The goal velocity and acceleration
 * are the changes of its position, since some ephemerides (the Moon's mean elements) give a velocity a little off
 * their own motion. The steady part feeds forward what the goal's motion needs beyond the gravity the ship already
 * feels (beside Phobos: holding off its pull), so the drive carries it and the nose stays put.
 * @param {Game} game
 * @param {import('./guidance.js').Track} track
 * @param {boolean} [gentle] holding station: the gentle loop
 */
function toward(game, track, gentle = false) {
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
    const correction = trimCommand(game, p, v, frameStep(game), gentle);
    return {command: correction.map((x, k) => x + feed[k]), feed: Math.hypot(feed[0], feed[1], feed[2]), steady: feed};
}

/**
 * The length of the step since the autopilot's last close-in update, which sets how quick its loops may be.
 * @param {Game} game
 */
function frameStep(game) {
    const pilot = game.autopilot;
    const step = Number.isFinite(pilot.lastUpdate) ? Math.max(0, game.time - pilot.lastUpdate) : 0;
    pilot.lastUpdate = game.time;
    return step;
}

/**
 * The velocity the ship needs now to coast to the goal at the arrival time: Lambert's solution about the body that
 * dominates here (Battin's velocity-to-be-gained guidance). Exact in a deep well, where the energy-optimal
 * guidance's straight-line assumptions fail; or null if Lambert has no answer (a transfer of exactly 180°).
 * @param {Game} game
 * @param {ReturnType<typeof planFrom>} plan
 * @returns {{wanted: Vec3} | null}
 */
function lambertVelocity(game, plan) {
    const ship = game.ship;
    const pilot = game.autopilot;
    const tof = pilot.eta - game.time;
    if (!(tof > 1)) {
        return null;
    }
    const c = dominantBody(game.bodies, game.states, ship.position);
    const centre = game.states[c];
    const later = updateStates(game.bodies, pilot.eta, createStates(game.bodies), {axes: false})[c];
    const goal = [0, 0, 0];
    plan.goal(pilot.eta, goal, [0, 0, 0]);
    const r1 = ship.position.map((x, k) => x - centre.position[k]);
    const r2 = goal.map((x, k) => x - later.position[k]);
    const mu = effectiveMu(game.bodies, game.states, c, ship.position);
    const solution = lambert(r1, r2, tof, mu);
    // Before departure an arc through the planet is refused (wait for a better moment); once on the way, the arc
    // the ship is flying is followed.
    const body = game.bodies[c];
    const floor = c === 0 || game.time > pilot.depart ? 0 : (body.radius + (body.look.atmosphere?.height ?? 0)) * LAMBERT_FLOOR;
    if (!solution || (floor > 0 && dipsBelow(r1, solution.v1, r2, solution.v2, mu, floor))) {
        return null;
    }
    return {wanted: solution.v1.map((x, k) => x + centre.velocity[k])};
}

/**
 * The economy arrival time: the cheapest Lambert transfer, solved about the planet the ship and the target share,
 * up to twice the Hohmann time there, or about the Sun over three years.
 * @param {Game} game
 * @param {ReturnType<typeof planFrom>} plan
 */
function economyTime(game, plan) {
    const ship = game.ship;
    const goal = [0, 0, 0];
    plan.goal(game.time, goal, [0, 0, 0]);
    const c = dominantBody(game.bodies, game.states, ship.position);
    if (c === 0 || !within(game, dominantBody(game.bodies, game.states, goal), c)) {
        // About the Sun the ship leaves now (after any departure from a planet): no departure moment to wait for.
        game.autopilot.deltaV = Infinity;
        game.autopilot.depart = game.time;
        return economyTof(ship.position, ship.velocity, game.time, plan.goal, game.bodies[0].mu, ECONOMY_HORIZON).tof;
    }
    const mu = game.bodies[c].mu;
    const centreAt = (/** @type {number} */ t) => updateStates(game.bodies, t, createStates(game.bodies), {axes: false})[c];
    const now = game.states[c];
    const r = ship.position.map((x, k) => x - now.position[k]);
    const v = ship.velocity.map((x, k) => x - now.velocity[k]);
    /** @type {import('./guidance.js').Track} */
    const relative = (t, outP, outV) => {
        plan.goal(t, outP, outV);
        const centre = centreAt(t);
        for (let k = 0; k < 3; k++) {
            outP[k] -= centre.position[k];
            outV[k] -= centre.velocity[k];
        }
    };
    // Up to twice the Hohmann time between the two radii (t = π√((r₁+r₂)³/8μ)): longer single-revolution arcs
    // reach out of the system, where two-body Lambert no longer holds.
    const r1 = Math.hypot(r[0], r[1], r[2]);
    const r2 = Math.hypot(...goal.map((x, k) => x - now.position[k]));
    const body = game.bodies[c];
    const floor = (body.radius + (body.look.atmosphere?.height ?? 0)) * LAMBERT_FLOOR;
    const hohmann = Math.PI * Math.sqrt((r1 + r2) ** 3 / (8 * mu));
    // Departing at once from a parking orbit usually means a plane change; scan the departure over one orbit too,
    // as a real transfer waits for its moment. The ship coasts until the burn is about as cheap as planned.
    const energy = (v[0] ** 2 + v[1] ** 2 + v[2] ** 2) / 2 - mu / r1;
    const orbit = energy < 0 ? 2 * Math.PI * Math.sqrt((-mu / (2 * energy)) ** 3 / mu) : 0;
    let best = {tof: LOCAL_HOHMANNS * hohmann, deltaV: Infinity, depart: Infinity, delay: 0};
    const rd = [0, 0, 0];
    const vd = [0, 0, 0];
    const rt = [0, 0, 0];
    const vt = [0, 0, 0];
    for (let i = 0; i < DEPARTURE_SAMPLES; i++) {
        const delay = (orbit * i) / DEPARTURE_SAMPLES;
        propagate(r, v, delay, mu, rd, vd);
        const arc = economyTof(rd, vd, game.time + delay, relative, mu, LOCAL_HOHMANNS * hohmann, floor);
        if (arc.deltaV < best.deltaV) {
            relative(game.time + delay + arc.tof, rt, vt);
            const solution = lambert(rd, rt, arc.tof, mu);
            const depart = solution ? Math.hypot(...solution.v1.map((x, k) => x - vd[k])) : Infinity;
            best = {tof: delay + arc.tof, deltaV: arc.deltaV, depart, delay};
        }
    }
    game.autopilot.deltaV = best.depart;
    game.autopilot.depart = game.time + best.delay;
    return best.tof;
}

/**
 * Fixes the arrival time for a plan longer than the fastest: a multiple of the fastest time, or the economy time.
 * The fastest plan leaves it open (flip-and-burn).
 * @param {Game} game
 * @param {ReturnType<typeof planFrom>} plan
 * @param {number} accel
 * @param {number} stretch
 */
function setArrivalTime(game, plan, accel, stretch) {
    const pilot = game.autopilot;
    if (stretch === 0) {
        pilot.eta = game.time + economyTime(game, plan);
    } else if (stretch > 1) {
        const tof = stretch * fastestTgo(plan.coast, plan.approach, game.ship.position, game.ship.velocity, game.time, accel);
        pilot.eta = game.time + (inSystem(game, plan) ? clearTime(game, plan, tof) : tof);
    }
}

/**
 * Inside a planet's system, the first time of flight from tof on, lengthening it step by step, whose Lambert arc
 * clears the planet; tof itself if none does within a few Hohmann times.
 * @param {Game} game
 * @param {ReturnType<typeof planFrom>} plan
 * @param {number} tof
 */
function clearTime(game, plan, tof) {
    const ship = game.ship;
    const c = dominantBody(game.bodies, game.states, ship.position);
    const body = game.bodies[c];
    const mu = body.mu;
    const floor = (body.radius + (body.look.atmosphere?.height ?? 0)) * LAMBERT_FLOOR;
    const now = game.states[c];
    const r1 = ship.position.map((x, k) => x - now.position[k]);
    const goal = [0, 0, 0];
    for (let t = tof, k = 0; k < CLEAR_STEPS; t *= CLEAR_GROWTH, k++) {
        plan.goal(game.time + t, goal, [0, 0, 0]);
        const later = updateStates(game.bodies, game.time + t, createStates(game.bodies), {axes: false})[c];
        const r2 = goal.map((x, i) => x - later.position[i]);
        const solution = lambert(r1, r2, t, mu);
        if (solution && !dipsBelow(r1, solution.v1, r2, solution.v2, mu, floor)) {
            return t;
        }
    }
    return tof;
}

/**
 * Whether the cruise goal lies inside the system of the body the ship is in (not the Sun's): a trip flown in
 * fixed time, whose coast models the well, rather than by straight-line flip-and-burn.
 * @param {Game} game
 * @param {ReturnType<typeof planFrom>} plan
 */
function inSystem(game, plan) {
    const c = dominantBody(game.bodies, game.states, game.ship.position);
    const goal = [0, 0, 0];
    plan.goal(game.time, goal, [0, 0, 0]);
    // Arriving at the very body the ship is already near is not a trip about it (the arc would be near radial).
    const arriving = game.target?.kind === 'body' && game.target.index === c;
    return c !== 0 && !arriving && within(game, dominantBody(game.bodies, game.states, goal), c);
}

/**
 * Whether body inner is body outer or lies within its system (a moon of it, or a moon's moon).
 * @param {Game} game
 * @param {number} inner
 * @param {number} outer
 */
function within(game, inner, outer) {
    let i = inner;
    while (i >= 0) {
        if (i === outer) {
            return true;
        }
        const parent = game.bodies[i].parent;
        i = parent === null ? -1 : game.bodies.findIndex((b) => b.name === parent);
    }
    return false;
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
    plan.approach(game.time, goal, goalVelocity);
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
 * Leaving a planet or moon for a target outside its system: burn prograde until the orbit is unbound
 * and the ship is clear, then hand over to guidance. Guidance alone, steering at a far target from deep in a
 * gravity well, would thrust partly downhill for half of every orbit.
 * @param {Game} game
 * @param {ReturnType<typeof planFrom>} plan
 */
function departing(game, plan) {
    const ship = game.ship;
    const pilot = game.autopilot;
    const c = departureBody(game);
    // Never climb out of the well of the body the ship is bound for (the Moon from Earth–Moon L1, inside its sphere).
    const arriving = game.target?.kind === 'body' && game.target.index === c;
    if (c === 0 || arriving) {
        return false;
    }
    const goal = [0, 0, 0];
    plan.goal(game.time, goal, [0, 0, 0]);
    const centre = game.states[c];
    const r = ship.position.map((x, k) => x - centre.position[k]);
    const v = ship.velocity.map((x, k) => x - centre.velocity[k]);
    const distance = Math.hypot(r[0], r[1], r[2]);
    const mu = effectiveMu(game.bodies, game.states, c, ship.position);
    // A target inside the system (the Moon from Earth orbit) is flown to by fixed-time guidance once the ship is out
    // of the strong part of the well, or up at the target's own distance if that is deeper. The guidance assumes
    // gravity that does not change with where the thrust takes the ship, which fails low in a well.
    if (within(game, dominantBody(game.bodies, game.states, goal), c)) {
        const accel = Math.min(pilot.accel, maxAcceleration(ship));
        const strong = mu / (distance * distance) > WELL_PULL * accel;
        const below = distance < Math.hypot(...goal.map((x, k) => x - centre.position[k]));
        // Once the climb is done and the time is fixed, the guidance has the well in hand: no second climb. An
        // economy trip flies its Lambert arc straight from the parking orbit and never climbs.
        if (!strong || !below || pilot.eta > 0 || pilot.stretch === 0) {
            return false;
        }
    } else {
        const energy = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) / 2 - mu / distance;
        if (energy > 0 && distance > DEPARTURE_CLEARANCE * game.bodies[c].radius) {
            return false;
        }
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
 * The body to depart from: the one that dominates here, but its planet when the ship is far out at a moon's edge
 * (Tsiolkovsky Yard, near the Earth–Moon L1 point), where "prograde about the moon" means nothing.
 * @param {Game} game
 */
function departureBody(game) {
    const c = dominantBody(game.bodies, game.states, game.ship.position);
    const parentName = game.bodies[c].parent;
    const parent = parentName === null ? -1 : game.bodies.findIndex((b) => b.name === parentName);
    if (c === 0 || parent <= 0) {
        return c;
    }
    const moon = game.states[c].position;
    const a = Math.hypot(...game.states[parent].position.map((x, k) => x - moon[k]));
    const hill = a * Math.cbrt(game.bodies[c].mu / (3 * game.bodies[parent].mu));
    const distance = Math.hypot(...game.ship.position.map((x, k) => x - moon[k]));
    return distance > EDGE_OF_MOON * hill ? parent : c;
}

/**
 * Starts an automatic landing on the small body the ship is near, or explains why not.
 * @param {Game} game
 */
export function engageLanding(game) {
    const pilot = game.autopilot;
    const c = smallBodyNear(game.bodies, game.states, game.ship.position);
    if (c < 0) {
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
    const c = smallBodyNear(game.bodies, game.states, ship.position);
    if (c < 0) {
        pilot.mode = 'off';
        pilot.status = 'Landing aborted: no small body below';
        return [0, 0, 0];
    }
    const body = game.bodies[c];
    const state = game.states[c];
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
 * The longest frame the autopilot can tolerate, s: a small fraction of the time to go, so the end is flown finely;
 * the trim and the hold, about a second (warp 100x at most).
 * @param {Game} game
 */
export function autopilotFrameLimit(game) {
    const pilot = game.autopilot;
    if (pilot.mode === 'landing') {
        return Math.max(0.05, pilot.tgo / 60);
    }
    if (pilot.mode === 'holding' || (pilot.mode === 'transfer' && pilot.phase === 'trim')) {
        return HOLD_FRAME;
    }
    // Waiting to depart, the frames stay short enough not to step over the departure moment.
    const waiting = pilot.depart > game.time ? (pilot.depart - game.time) / 4 : Infinity;
    return pilot.mode === 'transfer' ? Math.max(0.05, Math.min(pilot.tgo / 40, waiting)) : Infinity;
}

/**
 * Everything guidance needs: how the ship coasts, the cruise goal (the gate, or the station-keeping point), the
 * final point (the parking orbit, or the station-keeping point), and how close counts for the hand-over.
 * @param {Game} game
 * @param {ReturnType<typeof arrivalFor>} arrival
 */
function planFrom(game, arrival) {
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
    const scale = orbit ? arrival.gate : arrival.standoff;
    return {
        coast: coaster(game.bodies, statesAt),
        goal: orbit ? gateTrack(track, side, along, arrival) : held,
        // Flown at from afar by flip-and-burn and timed by the fastest-time search: the gate's position alone. A fixed
        // point with a velocity cannot be held, and straight-line guidance would hover short of it; the fixed-time
        // phase, which looks ahead, takes the gate's velocity too.
        approach: orbit ? holdTrack(track, side, arrival.gate) : held,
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
function missOf(game, track) {
    const {p, v} = motionOf(game, track);
    return {
        distance: Math.hypot(...p.map((x, k) => x - game.ship.position[k])),
        speed: Math.hypot(...v.map((x, k) => x - game.ship.velocity[k])),
    };
}

/** @param {Game} game */
function targetDistance(game) {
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
function aimArrival(game, arrival) {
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
        return;
    }
    pilot.side = unit(game.ship.position.map((x, k) => x - now[k]));
    const around = cross([0, 0, 1], pilot.side);
    pilot.along = Math.hypot(...around) > 0.1 ? unit(around) : unit(cross([1, 0, 0], pilot.side));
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
