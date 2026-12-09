// The flight computer: where each attitude hold points, and the transfer autopilot that flies to a target.

import {
    arrivalFor,
    captured,
    circularVelocity,
    descentVelocity,
    flyAcceleration,
    holdSettled,
    velocityCommand,
    velocityResponse,
} from './arrival.js';
import {leadPoint} from './combat.js';
import {surfaceVelocity} from './contact.js';
import {cruise, inSystem, setArrivalTime, steerClear} from './cruise.js';
import {flybyFrameLimit, startFlybySearch} from './flyby.js';
import {dominantBody} from './gravity.js';
import {landingFrameLimit} from './landing.js';
import {rotateInverse} from './math/quat.js';
import {
    APPROACH_SPEED,
    edgeDistance,
    edgeHost,
    edgeTrack,
    hopVelocity,
    NO_BURN_CLEARANCE,
    NO_BURN_EDGE,
    phasingVelocity,
} from './noburn.js';
import {aimArrival, beginDescent, flying, frameStep, missOf, planFrom, pointing, targetDistance, toward, unit} from './pilot.js';
import {deltaV, maxAcceleration, rcsAcceleration} from './ship.js';
import {inPlanetSystem, PHASE_GAIN, spiralCommand, systemPlanet} from './spiral.js';
import {canonicalTarget, sameTarget, targetName, targetTrack} from './targets.js';
import {G0} from './units.js';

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

const TRIM_LIMIT = 2 * 3600;

/** Flying a transfer, the autopilot deploys stowed radiators once the hull is this warm, K: well under the 700 K where
 * damage begins, above anything sunlight alone brings. */
const RADIATOR_TEMPERATURE = 400;

/** A drive under this, m/s², gets this long to settle: the fusion freighter needs hours just to stop. */
const WEAK_TRIM_ACCEL = 0.2;

const WEAK_TRIM_LIMIT = 2 * 86_400;

/** A weak drive's trim closes the distance over at least this, s. */
const WEAK_TRIM_TIME = 3600;
/** A weak drive's trim keeps its nose on the brake down to this speed, m/s, and finishes on RCS with the nose held. */
const WEAK_RCS_SPEED = 5;

const HOLD_FRAME = 100 / 60;

/** The descent hands over to entering orbit this close to periapsis, rad, or this close in, in parking radii. */
const PERIAPSIS_ANGLE = (5 * Math.PI) / 180;

const PERIAPSIS_REACH = 1.02;

/** In orbit once captured and within this share of the circular speed of the circular velocity. */
const CIRCULAR_MATCH = 0.02;

/** A hold drifts until it is this many arrival tolerances off its point; a pull off the point over this, m/s², is
 * flown even then. The goal's motion is differenced over this step, s. */
const HOLD_BAND = 2;

const DRIFT_PULL = 1e-4;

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

/** The spiral's time to go assumes it closes at least this fast, m/s. */
const SPIRAL_CLOSING_FLOOR = 1;

/** The torch has stopped at the edge of its no-burn zone within this share of the edge distance and this speed, m/s. */
const EDGE_SETTLE = 0.02;

const EDGE_SPEED = 0.5;

/** Farther than this many edge distances from its edge point, the stop fires no RCS to translate. */
const EDGE_DRIVE_ONLY = 2;

/** Farther than this many edge distances out, the stop takes frames of at most this fraction of its time to go. */
const EDGE_FAR = 20;

const EDGE_FRAMES = 40;

/** The edge stop brakes on the whole drive once closing speed squared passes this many times the planned acceleration
 * times the distance: it could no longer stop in time even at the whole planned acceleration. The trim itself closes
 * at half that, so the two never take turns. */
const EDGE_BRAKE = 2;

/** On RCS inside a zone, frames may last up to this, s, or a thousandth of the distance to go (in m) beyond the last
 * few kilometres. */
const RCS_LEG_FRAME = 60;

const RCS_LEG_NEAR = 2000;

/** The RCS leg hops in once the hop costs under this, m/s; the trim takes over in its last this many seconds, or once
 * the closing speed squared passes this share of RCS acceleration times distance. */
const HOP_BUDGET = 20;

const HOP_END = 60;

const HOP_BRAKE = 0.8;

/** Lifting off a small body on RCS, m/s: well under Phobos's escape speed of 11 m/s, so it is a climb, not a throw. */
const LIFT_SPEED = 2;

/** The RCS approach keeps this many radii from a moon's centre. */
const MOON_CLEARANCE = 2;

/** And climbs straight up to this many radii from the body's centre. */
const LIFT_RADII = 2;

/** The torch's trim on RCS closes the distance over at least this, s. */
const RCS_TRIM_TIME = 600;

/** Its gentle end takes about this many of those times. */
const RCS_TRIM_ENDS = 8;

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
        departed: false,
        flyby: null,
        matching: false,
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
        // A weak drive cannot drop straight from a crossing into a deep orbit: it flies in legs (docs/physics.md,
        // Low-thrust spirals), first to a station or high point in the planet's system, then spiralling down.
        const planet = game.bodies[arrival.well].name;
        pilot.status = `Too weak a drive to drop straight into ${planet}'s well for ${name}: fly to a station in its system first, then spiral down`;
        return;
    }
    if (arrival.tooLow) {
        pilot.status = `The torch cannot hold by ${name} on RCS: its L-points lie too close above the ground for the last leg without the drive`;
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
    if (game.noBurn) {
        engageInZone(game, arrival, name);
        return;
    }
    pilot.mode = 'transfer';
    pilot.phase = 'cruise';
    game.planning = null;
    pilot.depart = 0;
    pilot.departed = false;
    pilot.flyby = null;
    pilot.matching = false;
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
    // Whether the trip is flown inside a planet's system, fixed now: a crossing from outside keeps its own guidance
    // when it enters the target's system, rather than handing over at 100 km/s to arcs meant for local trips.
    pilot.local = undefined;
    pilot.local = inSystem(game, planFrom(game, arrival));
    const plan = planFrom(game, arrival);
    // Inside a planet's system the time is set once any climb out of the well is done (in the cruise).
    if (!pilot.local) {
        setArrivalTime(game, plan, accel, pilot.stretch, true);
        if (pilot.stretch === 0) {
            // An economy trip about the Sun may go by a planet: searched over the next frames.
            startFlybySearch(game, plan);
        }
    }
    game.ship.hold = 'burn';
    pilot.status = `Transfer to ${name}`;
    if (need && need.time > game.ship.lifeSupport) {
        game.events.push(`Warning: life support may run out before ${name}; a faster plan would help`);
    }
}

/**
 * Engaged inside a torch's no-burn zone: straight to the last leg on RCS when the zone is the target's own, otherwise
 * clear the zone on RCS first and plan the transfer from outside it (docs/physics.md, The torch's no-burn zone).
 * @param {Game} game
 * @param {ReturnType<typeof arrivalFor>} arrival
 * @param {string} name
 */
function engageInZone(game, arrival, name) {
    const pilot = game.autopilot;
    const zone = /** @type {import('../types.js').NoBurn} */ (game.noBurn);
    pilot.mode = 'transfer';
    game.planning = null;
    pilot.depart = 0;
    pilot.flyby = null;
    pilot.lastUpdate = -Infinity;
    pilot.tgo = 0;
    pilot.eta = 0;
    game.ship.throttle = 0;
    const own =
        zone.ref !== null && arrival.kind === 'hold' && sameTarget(canonicalTarget(game, zone.ref), canonicalTarget(game, game.target));
    if (own) {
        aimArrival(game, arrival);
        beginLastLeg(game, arrival);
        pilot.status = `Closing on RCS · ${name}`;
        return;
    }
    pilot.phase = 'clear';
    // About a host, which way along the orbit to leave, fixed now: a side that flipped as things turned would throw
    // the RCS leg's goal 2,000 km at a stroke.
    pilot.along = [edgeHost(game, zone.ref) >= 0 ? exitSide(game, zone.ref) : 1, 0, 0];
    pilot.status = `Clearing the no-burn zone of ${zone.name} on RCS · ${name}`;
}

/**
 * From the edge of the target's zone, the last leg on RCS: phasing along the host's orbit, or a straight trim.
 * @param {Game} game
 * @param {ReturnType<typeof arrivalFor>} arrival
 */
function beginLastLeg(game, arrival) {
    const pilot = game.autopilot;
    pilot.phase = arrival.edgeHost >= 0 ? 'approach' : 'trim';
    // The trim gives up two hours after its arrival time: on the straight leg, that is the leg's own length. About a
    // host, no hop is planned yet.
    pilot.eta = arrival.edgeHost >= 0 ? 0 : game.time + rcsTrimTime(targetDistance(game));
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
    game.planning = null;
    game.ship.throttle = 0;
    game.ship.hold = 'kill';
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
    // A torch landed in its no-burn zone lifts off on RCS to clear it.
    if (ship.docked !== null || (ship.landed && pilot.phase !== 'clear')) {
        disengage(game);
        return [0, 0, 0];
    }
    if (ship.hullTemperature > RADIATOR_TEMPERATURE && !ship.radiators) {
        // A long hard burn heats the hull past damage with the radiators stowed (the torch settles near 660 K).
        ship.radiators = true;
        game.events.push('Radiators deployed: the hull is running hot');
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
    if (pilot.phase === 'clear') {
        return clearStep(game, name);
    }
    if (pilot.phase === 'cruise') {
        if (cruise(game, arrival, accel, most)) {
            if (pilot.mode === 'transfer') {
                steerClear(game, accel, most, arrival.kind === 'hold');
            }
            return [0, 0, 0];
        }
    }
    if (pilot.phase === 'edge') {
        const command = edgeStep(game, arrival, name);
        if (command) {
            return command;
        }
    }
    if (pilot.phase === 'approach') {
        return approachStep(game, arrival, name);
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
    // And beside a station or small body, at least the distance left at the speed the ship closes with: near the goal's
    // radius the speed change left is small while hours of phasing remain, and frames of seconds would turn the hull
    // by RCS (low warp) until its gas was gone.
    const closingTime = toPlanet ? 0 : miss.distance / Math.max(miss.speed, SPIRAL_CLOSING_FLOOR);
    pilot.tgo = Math.max(Math.abs(Math.sqrt(mu / r) - Math.sqrt(mu / radius)) / Math.max(accel, 1e-9) + phasing, closingTime) + 1;
    const raising = r < radius;
    pilot.status = `${spiral.error < SPIRAL_DONE && Math.abs(spiral.theta) > PHASE_SHOWN ? 'Phasing' : raising ? 'Spiralling out' : 'Spiralling in'} · ${name}`;
    return [0, 0, 0];
}

/**
 * Clearing a no-burn zone on RCS before a transfer: to the edge point of whatever the ship is deepest inside, ahead
 * along its orbit by the phasing law, or straight out. Outside every zone, the transfer is planned afresh from there.
 * @param {Game} game
 * @param {string} name
 * @returns {Vec3}
 */
function clearStep(game, name) {
    const pilot = game.autopilot;
    const zone = game.noBurn;
    if (!zone) {
        engage(game);
        if (pilot.phase === 'clear') {
            // Refused from out here: stop rather than ask again every frame.
            const status = pilot.status;
            disengage(game);
            pilot.status = status;
        }
        game.events.push(pilot.status);
        return [0, 0, 0];
    }
    const host = edgeHost(game, zone.ref);
    const p = [0, 0, 0];
    targetTrack(game, zone.ref)(game.time, p, [0, 0, 0]);
    const lift = liftOff(game, zone.ref, p);
    if (lift) {
        pilot.status = `Lifting off ${zone.name} on RCS · ${name}`;
        return flyAcceleration(game, velocityCommand(game, lift, frameStep(game)));
    }
    const exit = edgeTrack(game, zone.ref, host >= 0 ? [pilot.along[0], 0, 0] : unit(game.ship.position.map((x, k) => x - p[k])));
    pilot.status = `Clearing the no-burn zone of ${zone.name} on RCS, ${(zone.edge / 1000).toFixed(0)} km to go · ${name}`;
    if (host < 0) {
        return flyAcceleration(game, toward(game, exit, false, APPROACH_SPEED).command);
    }
    // Leaving needs no stop: one push along the orbit sets a drift that carries the ship out past the edge.
    const step = frameStep(game);
    return flyAcceleration(game, velocityCommand(game, phasingVelocity(game, host, exit, velocityResponse(step), true).wanted, step));
}

/**
 * How long the torch's trim on RCS takes over a distance, s: at the capped speed, then the gentle end.
 * @param {number} distance m
 */
function rcsTrimTime(distance) {
    return distance / APPROACH_SPEED + RCS_TRIM_ENDS * RCS_TRIM_TIME;
}

/**
 * Off a small body, straight up first: out to LIFT_RADII radii, climbing at LIFT_SPEED with the turning ground, so the
 * ship neither slides on the surface nor falls back while the leg along the orbit, which leaves the body's own pull
 * out, gets going. Returns the wanted velocity, or null once clear.
 * @param {Game} game
 * @param {import('../types.js').TargetRef} ref
 * @param {Vec3} centre the body's position now
 * @returns {Vec3 | null}
 */
function liftOff(game, ref, centre) {
    if (ref.kind !== 'body') {
        return null;
    }
    const body = game.bodies[ref.index];
    const r = game.ship.position.map((x, k) => x - centre[k]);
    const d = Math.hypot(r[0], r[1], r[2]);
    if (d > LIFT_RADII * body.radius) {
        return null;
    }
    const ground = surfaceVelocity(game.bodies[ref.index], game.states[ref.index], game.ship.position);
    return ground.map((x, k) => x + (r[k] / d) * LIFT_SPEED);
}

/**
 * Which way along its orbit to leave a zone: toward the edge point nearer the destination, so the transfer does not
 * cross back through the zone.
 * @param {Game} game
 * @param {import('../types.js').TargetRef} from
 */
function exitSide(game, from) {
    const target = [0, 0, 0];
    targetTrack(game, /** @type {import('../types.js').TargetRef} */ (game.target))(game.time, target, [0, 0, 0]);
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    edgeTrack(game, from, [1, 0, 0])(game.time, p, v);
    const ahead = Math.hypot(...p.map((x, k) => x - target[k]));
    edgeTrack(game, from, [-1, 0, 0])(game.time, p, v);
    return ahead <= Math.hypot(...p.map((x, k) => x - target[k])) ? 1 : -1;
}

/**
 * The torch's trim onto the edge of the target's zone, on the drive. Once stopped there (or drifted inside the zone
 * already, slowly), the last leg begins and this returns null.
 * @param {Game} game
 * @param {ReturnType<typeof arrivalFor>} arrival
 * @param {string} name
 * @returns {Vec3 | null}
 */
function edgeStep(game, arrival, name) {
    const pilot = game.autopilot;
    const plan = planFrom(game, arrival);
    const miss = missOf(game, plan.goal);
    pilot.tgo = pilot.eta - game.time;
    if ((miss.distance < EDGE_SETTLE * arrival.edge || game.noBurn) && miss.speed < EDGE_SPEED) {
        beginLastLeg(game, arrival);
        return null;
    }
    if (pilot.tgo < -TRIM_LIMIT) {
        disengage(game);
        pilot.status = `Could not stop at the edge of the no-burn zone by ${name}: autopilot off`;
        game.events.push(pilot.status);
        return [0, 0, 0];
    }
    pilot.status = `Stopping at the edge of the no-burn zone · ${name}`;
    const {distance, closing} = closingOn(game, plan.goal);
    if (closing > 0 && closing ** 2 > EDGE_BRAKE * pilot.accel * distance) {
        // Handed over too fast to stop at the planned acceleration: an overshoot would carry the drive into a zone
        // where it locks. Stop now on the whole drive, a few seconds at about a g.
        const v = [0, 0, 0];
        plan.goal(game.time, [0, 0, 0], v);
        return flyAcceleration(game, velocityCommand(game, v, frameStep(game)));
    }
    const ref = /** @type {import('../types.js').TargetRef} */ (game.target);
    const host = arrival.edgeHost;
    // A straight line to the edge point through the target's zone (coming in from straight above a moon) goes by way
    // of the point above the edge point at the ship's own distance from the host, then straight down to it.
    const above = host >= 0 && crossesZone(game, ref, plan.goal) ? raisedTrack(game, plan.goal, host) : plan.goal;
    const translate = flyAcceleration(game, toward(game, above).command);
    // Far out, the drive does the work: RCS kept firing at what the nose will soon cover would empty its tanks.
    return distance > EDGE_DRIVE_ONLY * arrival.edge ? [0, 0, 0] : translate;
}

/**
 * A track's point raised or lowered along the line from a host's centre to the ship's distance from it now.
 * @param {Game} game
 * @param {import('./guidance.js').Track} track
 * @param {number} host
 * @returns {import('./guidance.js').Track}
 */
function raisedTrack(game, track, host) {
    const radius = Math.hypot(...game.ship.position.map((x, k) => x - game.states[host].position[k]));
    const hostTrack = targetTrack(game, {kind: 'body', index: host});
    const c = [0, 0, 0];
    const cv = [0, 0, 0];
    return (t, outP, outV) => {
        track(t, outP, outV);
        hostTrack(t, c, cv);
        const r = outP.map((x, k) => x - c[k]);
        const scale = radius / Math.hypot(r[0], r[1], r[2]);
        for (let k = 0; k < 3; k++) {
            outP[k] = c[k] + r[k] * scale;
            outV[k] = cv[k] + (outV[k] - cv[k]) * scale;
        }
    };
}

/**
 * Whether the straight line from the ship to a track's point passes through the target's no-burn zone.
 * @param {Game} game
 * @param {import('../types.js').TargetRef} ref
 * @param {import('./guidance.js').Track} track
 */
function crossesZone(game, ref, track) {
    const p = [0, 0, 0];
    const goal = [0, 0, 0];
    targetTrack(game, ref)(game.time, p, [0, 0, 0]);
    track(game.time, goal, [0, 0, 0]);
    const ship = game.ship.position;
    const line = goal.map((x, k) => x - ship[k]);
    const length2 = line[0] ** 2 + line[1] ** 2 + line[2] ** 2;
    const along =
        length2 > 0
            ? Math.max(0, Math.min(1, ((p[0] - ship[0]) * line[0] + (p[1] - ship[1]) * line[1] + (p[2] - ship[2]) * line[2]) / length2))
            : 0;
    const miss = Math.hypot(...p.map((x, k) => x - ship[k] - line[k] * along));
    return miss < edgeDistance(game, ref) - NO_BURN_EDGE + NO_BURN_CLEARANCE;
}

/**
 * The last leg on RCS about the host the target circles: phasing along the orbit while a hop would cost too much,
 * then a Clohessy–Wiltshire hop timed for at most half an orbit, then the trim once it must brake.
 * @param {Game} game
 * @param {ReturnType<typeof arrivalFor>} arrival
 * @param {string} name
 * @returns {Vec3}
 */
function approachStep(game, arrival, name) {
    const pilot = game.autopilot;
    const plan = planFrom(game, arrival);
    const {distance, closing} = closingOn(game, plan.final);
    const braking = closing > 0 && closing ** 2 > HOP_BRAKE * rcsAcceleration(game.ship) * distance;
    // A hop flies all the way in; phasing hands over close by.
    const hopDone = pilot.eta > 0 && (pilot.eta - game.time < HOP_END || braking);
    if (hopDone || (pilot.eta === 0 && distance < SPIRAL_REACH && !braking)) {
        pilot.phase = 'trim';
        pilot.eta = game.time + rcsTrimTime(distance);
        return trimStep(game, arrival, name);
    }
    pilot.status = `Closing on RCS · ${name}`;
    const command = rcsLegCommand(game, arrival.edgeHost, plan.final, distance);
    const push = steerRound(game, /** @type {import('../types.js').TargetRef} */ (game.target));
    return flyAcceleration(
        game,
        command.map((x, k) => x + push[k]),
    );
}

/**
 * Closing on a small moon's L-point, a few kilometres above it, the hop's arc can swing past the moon itself. As the
 * cruise steers round bodies in the way, a push across the line of sight moves the closest approach out to two radii
 * in the time left, 2·(clearance − miss) / t².
 * @param {Game} game
 * @param {import('../types.js').TargetRef} ref
 * @returns {Vec3}
 */
function steerRound(game, ref) {
    if (ref.kind !== 'body') {
        return [0, 0, 0];
    }
    const s = game.states[ref.index];
    const r = s.position.map((x, k) => x - game.ship.position[k]);
    const v = game.ship.velocity.map((x, k) => x - s.velocity[k]);
    const speed2 = v[0] ** 2 + v[1] ** 2 + v[2] ** 2;
    const when = speed2 > 0 ? (r[0] * v[0] + r[1] * v[1] + r[2] * v[2]) / speed2 : 0;
    if (!(when > 0)) {
        return [0, 0, 0];
    }
    const miss = v.map((x, k) => x * when - r[k]);
    const distance = Math.hypot(miss[0], miss[1], miss[2]);
    const clearance = MOON_CLEARANCE * game.bodies[ref.index].radius;
    if (distance >= clearance || distance === 0) {
        return [0, 0, 0];
    }
    const size = (2 * (clearance - distance)) / (when * when);
    return miss.map((x) => (x / distance) * size);
}

/**
 * The RCS leg's command toward a point circling a host: phasing along the orbit while a hop would cost too much, then
 * a Clohessy–Wiltshire hop timed for at most half an orbit, its arrival time kept in the autopilot's eta.
 * @param {Game} game
 * @param {number} host
 * @param {import('./guidance.js').Track} track
 * @param {number} distance how far the point is, m
 * @returns {Vec3}
 */
function rcsLegCommand(game, host, track, distance) {
    const pilot = game.autopilot;
    const p = [0, 0, 0];
    track(game.time, p, [0, 0, 0]);
    const n = Math.sqrt(game.bodies[host].mu / Math.hypot(...p.map((x, k) => x - game.states[host].position[k])) ** 3);
    // A hop over L costs about n·L/4 at each end (Clohessy and Wiltshire): begin it once that is affordable.
    if (pilot.eta === 0 && (n * distance) / 2 < HOP_BUDGET) {
        pilot.eta = game.time + Math.min(Math.PI / n, distance / APPROACH_SPEED);
    }
    const step = frameStep(game);
    const hopping = pilot.eta > 0;
    pilot.tgo = hopping ? pilot.eta - game.time : distance / APPROACH_SPEED;
    const wanted = hopping
        ? hopVelocity(game, track, pilot.eta - game.time, host)
        : phasingVelocity(game, host, track, velocityResponse(step)).wanted;
    return velocityCommand(game, wanted, step);
}

/**
 * How far a track's point is and how fast the ship closes on it, m and m/s: the speed along the line between them.
 * @param {Game} game
 * @param {import('./guidance.js').Track} track
 */
function closingOn(game, track) {
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    track(game.time, p, v);
    const d = p.map((x, k) => x - game.ship.position[k]);
    const distance = Math.hypot(d[0], d[1], d[2]);
    const closing = distance > 0 ? d.reduce((sum, x, k) => sum + x * (game.ship.velocity[k] - v[k]), 0) / distance : 0;
    return {distance, closing};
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
    // On RCS the trim closes gently, over at least ten minutes, since every metre per second of it is gas. A weak drive
    // closes over at least an hour: hurried, the fusion freighter fired drive and RCS flat out, overshot and emptied its
    // RCS in minutes.
    const final = missOf(game, plan.final);
    const distance = final.distance;
    const weak = maxAcceleration(game.ship) < WEAK_TRIM_ACCEL;
    // Nor does a weak drive speed up an approach already under way: its RCS turns the hull about once, and handed a
    // Lambert arrival far out, it burned toward the rock, then had no gas left to turn and brake.
    const limit =
        arrival.edge > 0
            ? Math.min(APPROACH_SPEED, distance / RCS_TRIM_TIME)
            : weak
              ? Math.min(distance / WEAK_TRIM_TIME, Math.max(final.speed, APPROACH_SPEED))
              : Infinity;
    const command = toward(game, plan.final, false, limit).command;
    if (weak && final.speed > WEAK_RCS_SPEED) {
        // The nose stays on the brake and the drive gives only the command along it: chasing the sideways rest swung
        // the hull through ninety degrees and spent the RCS its brake needed.
        const p = [0, 0, 0];
        const v = [0, 0, 0];
        plan.final(game.time, p, v);
        const brake = v.map((x, k) => x - game.ship.velocity[k]);
        return flyAcceleration(game, command, brake);
    }
    if (weak) {
        // The last few metres a second on RCS, nose held: a few hundred kilograms of gas, where each turn of the hull
        // after the wandering command cost tonnes and emptied the tanks short of the point.
        const ship = game.ship;
        const rcs = rcsAcceleration(ship);
        ship.hold = 'kill';
        ship.throttle = 0;
        return rotateInverse([0, 0, 0], ship.attitude, command).map((x) => (rcs > 0 ? Math.max(-1, Math.min(1, x / rcs)) : 0));
    }
    return flyAcceleration(game, command);
}

/**
 * The longest frame the autopilot can tolerate, s: a small fraction of the time to go, so the end is flown finely;
 * the trim and the hold, about a second (warp 100x at most).
 * @param {Game} game
 */
export function autopilotFrameLimit(game) {
    const pilot = game.autopilot;
    if (pilot.mode === 'landing') {
        return landingFrameLimit(game);
    }
    const rcsLeg = pilot.phase === 'clear' || pilot.phase === 'approach' || (pilot.phase === 'trim' && game.noBurn !== null);
    if (pilot.mode === 'transfer' && rcsLeg && game.target) {
        // On RCS inside a torch's zone the leg lasts hours at tens of metres a second: long frames far out.
        return Math.max(HOLD_FRAME, Math.min(RCS_LEG_FRAME, (targetDistance(game) - RCS_LEG_NEAR) / 1000));
    }
    const range = game.target ? targetDistance(game) : 0;
    if (pilot.mode === 'transfer' && pilot.phase === 'edge' && range > EDGE_FAR * NO_BURN_EDGE) {
        // Handed over far out (millions of kilometres at Jupiter on the 2x plan), the stop is a trip of its own: frames
        // in proportion to the time to go, as the cruise takes. Short frames would turn the hull by RCS for a day.
        const v = [0, 0, 0];
        targetTrack(game, /** @type {import('../types.js').TargetRef} */ (game.target))(game.time, [0, 0, 0], v);
        const speed = Math.hypot(...v.map((x, k) => x - game.ship.velocity[k]));
        return Math.max(HOLD_FRAME, range / (EDGE_FRAMES * Math.max(speed, 1)));
    }
    if (pilot.mode === 'holding' || (pilot.mode === 'transfer' && (pilot.phase === 'trim' || pilot.phase === 'edge'))) {
        return HOLD_FRAME;
    }
    // Waiting to depart, the frames stay short enough not to step over the departure moment.
    const waiting = pilot.depart > game.time ? (pilot.depart - game.time) / 4 : Infinity;
    return pilot.mode === 'transfer' ? Math.max(0.05, Math.min(pilot.tgo / 40, waiting, flybyFrameLimit(game))) : Infinity;
}
