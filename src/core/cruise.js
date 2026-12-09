// The transfer cruise: flip-and-burn, ZEM/ZEV guidance and Lambert arcs, departure from a planet, and steering
// clear of bodies in the way.

import {arrivalFor, velocityCommand} from './arrival.js';
import {lethalExhaust, SHIP_CLASSES} from './drives.js';
import {bodyState} from './ephemeris.js';
import {flyFlyby, planetOf, stepFlybySearch} from './flyby.js';
import {dominantBody, effectiveMu} from './gravity.js';
import {command, dipsBelow, economyTof, fastestTgo} from './guidance.js';
import {propagate} from './kepler.js';
import {lambert} from './lambert.js';
import {rotate} from './math/quat.js';
import {NO_BURN_CLEARANCE} from './noburn.js';
import {
    aimArrival,
    beginDescent,
    cross,
    frameStep,
    missOf,
    planFrom,
    pointing,
    ROTATION_WARP_LIMIT,
    staged,
    targetDistance,
    unit,
} from './pilot.js';
import {deltaV, maxAcceleration} from './ship.js';
import {targetName} from './targets.js';
import {closestToSun} from './thermal.js';
import {WARP_LEVELS} from './time.js';
import {KM} from './units.js';
import {startWindowSearch} from './windows.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').Autopilot} Autopilot
 * @typedef {import('../types.js').Vec3} Vec3
 * @typedef {import('../types.js').HoldMode} HoldMode
 */

/** In the last this many seconds the arrival time is fixed and the guidance counts down to it. */
const TERMINAL = 900;

/** Flip-and-burn brakes at this share of the planned acceleration, leaving the rest to correct with. */
const BRAKE_SHARE = 0.85;

/** A burn direction this far from the nose is a flip: warp drops so the turn is flown, and seen, not snapped. */
const FLIP_ANGLE = (30 * Math.PI) / 180;

/** Velocity errors are closed over this share of the time to go, so the command neither dithers nor lags. */
const VELOCITY_RESPONSE = 0.02;

/** The trim and the hold run in the last this many seconds, give up after this long, and fly frames this long, s. */
const TRIM_TIME = 60;

/** While the target is farther than this many gate radii (or standoffs), the arrival side follows the approach. */
const APPROACH_FREEZE = 50;

/** A hold hands over to the trim once closing speed² exceeds this share of 2 × planned acceleration × distance. */
const HANDOVER_BRAKE = 0.8;

/** An economy trip inside a system samples its departure at this many points round the parking orbit. */
const DEPARTURE_SAMPLES = 24;

/** Lambert arcs may not pass closer than this many radii (plus air) to the planet they are solved about. */
const LAMBERT_FLOOR = 1.05;

/** Lengthening an in-system flight to clear the planet: this factor a step, at most this many steps. */
const CLEAR_GROWTH = 1.25;

const CLEAR_STEPS = 16;

/** A small body wider than this, m, is in the way for every ship (Ceres, Vesta, Pallas, Hygiea, Psyche): a loaded
 * fusion freighter bound for Olbers Depot, which circles Vesta, flew into Vesta. Smaller rocks only for the torch. */
const BIG_ROCK = 100 * KM;
/** The Lambert cruise coasts while its velocity error asks for under this, m/s². */
const LAMBERT_IDLE = 1e-3;
/** A drive under this, m/s², is weak (as core/autopilot.js): its RCS turns the hull about once in a trip. */
const WEAK_DRIVE = 0.2;

/** An economy trip inside a planet's system looks this many Hohmann transfer times ahead. */
const LOCAL_HOHMANNS = 2;

/** An economy crossing to a body's orbit hands over to velocity-matching guidance once the time left is within this
 * multiple of the fastest matched arrival, and allows at least that long. */
const MATCH_SLACK = 1.5;

/** Departure climbs until the body pulls with under this share of the planned acceleration. */
const WELL_PULL = 0.1;

/** Inside a planet's system the trip is flown in fixed time, at least this many times the fastest. */
const LOCAL_STRETCH = 1.5;

/** A pass by a planet or moon is kept this many radii (plus any air) from its centre, and at least this high, m. */
const CLEARANCE_RADII = 1.5;

const CLEARANCE_MIN = 200_000;

/** Beyond this share of a moon's Hill radius, the ship departs from the moon's planet instead. */
const EDGE_OF_MOON = 0.5;

/** Departure burns on until the ship is unbound and this many radii out. */
const DEPARTURE_CLEARANCE = 3;

/** A goal in the system nearer than this share of the ship's distance from the body is flown to without a climb. */
const NEAR_GOAL = 0.25;

/** Departure burns tolerate frames this long, s. */
const DEPARTURE_FRAME = 60;

/** An economy search inside a planet's system tries this many departure moments a frame, so no frame stalls. */
const DEPARTURES_PER_FRAME = 3;
/** Longest trip the economy planner looks at, s (about three years), and at most this share of the life support aboard. */
const ECONOMY_HORIZON = 3 * 365.25 * 86_400;
const LIFE_SHARE = 0.9;

/**
 * The cruise to the gate (orbit) or the station-keeping point (hold), by flip-and-burn or fixed-time guidance.
 * Returns true while it is still cruising; false once it has handed over to the descent or the trim.
 * @param {Game} game
 * @param {ReturnType<typeof arrivalFor>} arrival
 * @param {number} accel
 * @param {number} most
 */
export function cruise(game, arrival, accel, most) {
    const pilot = game.autopilot;
    const ship = game.ship;
    const ref = /** @type {import('../types.js').TargetRef} */ (game.target);
    // A torch's edge point keeps following the approach too, as the nearer of the two along the target's orbit.
    const scale = arrival.kind === 'orbit' ? arrival.gate : arrival.standoff;
    const range = targetDistance(game);
    if (pilot.tgo > TERMINAL && range > APPROACH_FREEZE * scale) {
        aimArrival(game, arrival);
    }
    const plan = planFrom(game, arrival);
    // An economy trip about the Sun waits for its route before it leaves: the plan may yet be refused.
    const search = stepFlybySearch(game);
    if (search === 'searching') {
        ship.throttle = 0;
        pilot.status = `Planning the transfer · ${targetName(game, ref)}`;
        return true;
    }
    if (search !== null) {
        pilot.mode = 'off';
        ship.throttle = 0;
        ship.hold = 'kill';
        pilot.status = `Not enough Δv for the economy plan: it needs about ${(search / 1000).toFixed(1)} km/s and a tenth to spare, ${(deltaV(ship) / 1000).toFixed(1)} on board`;
        game.events.push(pilot.status);
        startWindowSearch(game, plan);
        return true;
    }
    if (departing(game, plan)) {
        return true;
    }
    if (pilot.eta <= 0 && pilot.lastUpdate === -Infinity && inSystem(game, plan)) {
        if (!setArrivalTime(game, plan, accel, pilot.stretch === 0 ? 0 : Math.max(LOCAL_STRETCH, pilot.stretch))) {
            ship.throttle = 0;
            pilot.status = `Planning the transfer · ${targetName(game, ref)}`;
            return true;
        }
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
    if (flyFlyby(game, plan, accel, most)) {
        return true;
    }
    matchArrival(game, arrival, plan, accel);
    const miss = missOf(game, plan.goal);
    // Beside a small body or a station the trim, which brakes in time, flies the last minute.
    const near = arrival.kind === 'hold' && pilot.eta > 0 && pilot.tgo < TRIM_TIME;
    if (near || pilot.tgo < 2 || (miss.distance < plan.tolerance && miss.speed < plan.speedTolerance)) {
        if (staged(game, arrival)) {
            beginSpiral(game);
        } else if (arrival.kind === 'orbit') {
            beginDescent(game, arrival, arrival.gate);
        } else {
            pilot.phase = arrival.edge > 0 ? 'edge' : 'trim';
            pilot.eta = game.time + edgeTime(arrival, miss.distance, miss.speed, accel);
        }
        return false;
    }
    // Beside a small body or a station, in the last stretch, hand over to the trim once the ship closes faster than it
    // could stop; earlier, high speed is the plan.
    // A Lambert cruise matches position, not velocity, so it hands over whenever it must start braking.
    const lambertCruise = (pilot.stretch === 0 || localTrip(game, plan)) && pilot.eta > 0 && !pilot.matching;
    const last = (pilot.eta > 0 && pilot.tgo < TERMINAL) || lambertCruise;
    if (staged(game, arrival)) {
        // Met at the staging orbit, by its time: no braking hand-over before.
    } else if (arrival.kind === 'hold' && last && miss.speed ** 2 > HANDOVER_BRAKE * accel * miss.distance) {
        pilot.phase = arrival.edge > 0 ? 'edge' : 'trim';
        pilot.eta = game.time + edgeTime(arrival, miss.distance, miss.speed, accel);
        return false;
    }
    if (pilot.stretch === 1 && pilot.eta <= 0) {
        flipAndBurn(game, plan, accel, most);
        return true;
    }
    // Economy trips, and every trip inside a planet's system, follow a Lambert arc: exact in a deep well.
    if (lambertCruise) {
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
            if (size > LAMBERT_IDLE && size > 0) {
                pilot.burn = a.map((x) => x / size);
            } else if (arrival.kind === 'hold' && most < WEAK_DRIVE && game.time >= pilot.depart) {
                // Coasting in to a rock or station, a weak drive turns to brake while it has hours to do it slowly:
                // left until the hand-over, the turn took ten hours and the brake came too late.
                const goal = [0, 0, 0];
                const goalVelocity = [0, 0, 0];
                plan.goal(game.time, goal, goalVelocity);
                const relative = ship.velocity.map((x, k) => x - goalVelocity[k]);
                const speed = Math.hypot(relative[0], relative[1], relative[2]);
                if (speed > 0) {
                    pilot.burn = relative.map((x) => -x / speed);
                }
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
 * An economy crossing to a body's orbit follows its Lambert arc, which meets the gate's position but not its velocity:
 * it would arrive at the hyperbolic excess speed, through the planet if the well bends it so. Once the time left is
 * within MATCH_SLACK of the fastest arrival that also matches velocity, the fixed-time guidance takes over for good
 * (as the timed plans arrive), with the arrival time put back to allow that.
 * @param {Game} game
 * @param {ReturnType<typeof arrivalFor>} arrival
 * @param {import('./pilot.js').Plan} plan
 * @param {number} accel
 */
function matchArrival(game, arrival, plan, accel) {
    const pilot = game.autopilot;
    if (pilot.matching || pilot.stretch !== 0 || pilot.local || arrival.kind !== 'orbit' || !(pilot.eta > 0)) {
        return;
    }
    const fastest = fastestTgo(plan.coast, plan.approach, game.ship.position, game.ship.velocity, game.time, accel);
    if (pilot.tgo > MATCH_SLACK * fastest) {
        return;
    }
    pilot.matching = true;
    pilot.eta = game.time + MATCH_SLACK * fastest;
    pilot.tgo = pilot.eta - game.time;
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
export function steerClear(game, accel, most, holding = false) {
    const ship = game.ship;
    const pilot = game.autopilot;
    // Arriving at a body, it is the goal; holding beside one, it is in the way like any other, only closer is fine.
    const target = game.target?.kind === 'body' && !holding ? game.target.index : -1;
    const near = game.target?.kind === 'body' && holding ? game.target.index : -1;
    const horizon = pilot.tgo > 0 ? pilot.tgo : Infinity;
    // The torch keeps every surface, small bodies' too, outside its no-burn zone.
    const torch = lethalExhaust(ship.classId);
    /** @type {{when: number, push: Vec3} | null} */
    let threat = null;
    for (const [i, body] of game.bodies.entries()) {
        // The flyby planet is passed by plan, at its own clearance.
        const big = body.kind === 'planet' || body.kind === 'moon' || body.radius > BIG_ROCK;
        if (i === 0 || i === target || i === pilot.flyby?.body || (!torch && !big)) {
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
        const usual = i === near ? CLEARANCE_RADII * surface + KM : Math.max(CLEARANCE_RADII * surface, surface + CLEARANCE_MIN);
        const clearance = torch ? Math.max(i === near ? 0 : usual, body.radius + NO_BURN_CLEARANCE) : usual;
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
 * From the staging orbit, the spiral down to the target (docs/physics.md, Low-thrust spirals).
 * @param {Game} game
 */
function beginSpiral(game) {
    game.autopilot.phase = 'spiral';
    game.autopilot.eta = 0;
    game.ship.hold = 'burn';
}

/**
 * How long a torch's stop at the edge may take from where the cruise hands over, s: inside a planet's system the
 * cruise hands over once it must brake, which can leave the stop a trip of its own (390,000 km at the Yard on the 2x
 * plan), about 2·√(d/a) on the trim's profile, and twice the time to kill the speed it comes in at (130 km/s by
 * Jupiter). Nothing for any other arrival, whose trim begins at its point.
 * @param {ReturnType<typeof arrivalFor>} arrival
 * @param {number} distance m
 * @param {number} speed m/s
 * @param {number} accel m/s²
 */
function edgeTime(arrival, distance, speed, accel) {
    const a = Math.max(accel, 1e-9);
    return arrival.edge > 0 ? 2 * Math.sqrt(distance / a) + (2 * speed) / a : 0;
}

/**
 * How close a Lambert arc may pass the body it is solved about, m: a little above the surface and air, and for a
 * torch outside its no-burn zone, where the drive must be free to fly the arc.
 * @param {Game} game
 * @param {import('../types.js').BodyDef} body
 */
function lambertFloor(game, body) {
    const usual = (body.radius + (body.look.atmosphere?.height ?? 0)) * LAMBERT_FLOOR;
    return lethalExhaust(game.ship.classId) ? Math.max(usual, body.radius + NO_BURN_CLEARANCE) : usual;
}

/**
 * The velocity the ship needs now to coast to the goal at the arrival time: Lambert's solution about the body that
 * dominates here (Battin's velocity-to-be-gained guidance). Exact in a deep well, where the energy-optimal
 * guidance's straight-line assumptions fail; or null if Lambert has no answer (a transfer of exactly 180°).
 * @param {Game} game
 * @param {import('./pilot.js').Plan} plan
 * @returns {{wanted: Vec3} | null}
 */
function lambertVelocity(game, plan) {
    const ship = game.ship;
    const pilot = game.autopilot;
    const tof = pilot.eta - game.time;
    if (!(tof > 1)) {
        return null;
    }
    const goal = [0, 0, 0];
    plan.goal(pilot.eta, goal, [0, 0, 0]);
    // About the body the ship is in, if the goal is in the same planet's system; otherwise about the Sun, as the economy
    // plan was solved: an arc about the Moon to Mars, months off, would ignore the Sun and Earth that shape the path.
    // The goal's system is judged from where it is now, against the bodies where they are now.
    const goalNow = [0, 0, 0];
    plan.goal(game.time, goalNow, [0, 0, 0]);
    const here = dominantBody(game.bodies, game.states, ship.position);
    const c = planetOf(game, here) === planetOf(game, dominantBody(game.bodies, game.states, goalNow)) ? here : 0;
    const centre = game.states[c];
    const later = [0, 0, 0];
    bodyState(game.bodies, c, pilot.eta, later, [0, 0, 0]);
    const r1 = ship.position.map((x, k) => x - centre.position[k]);
    const r2 = goal.map((x, k) => x - later[k]);
    const mu = effectiveMu(game.bodies, game.states, c, ship.position);
    const solution = lambert(r1, r2, tof, mu);
    // Before departure an arc through the planet is refused (wait for a better moment); once on the way, the arc
    // the ship is flying is followed.
    const body = game.bodies[c];
    const inFlight = game.time > pilot.depart;
    const floor = c === 0 || inFlight ? 0 : lambertFloor(game, body);
    if (!solution || (floor > 0 && dipsBelow(r1, solution.v1, r2, solution.v2, mu, floor))) {
        return null;
    }
    return {wanted: solution.v1.map((x, k) => x + centre.velocity[k])};
}

/**
 * The economy arrival time: the cheapest Lambert transfer, solved about the planet the ship and the target share,
 * up to twice the Hohmann time there, or about the Sun over three years. Inside a planet's system the search is
 * spread over frames in game.planning, all at once only if asked: until it is done this returns null. Its times count
 * from the moment it began, so the plan is the same however the search is spread.
 * @param {Game} game
 * @param {import('./pilot.js').Plan} plan
 * @param {boolean} all
 * @returns {number | null} the arrival time
 */
function economyArrival(game, plan, all) {
    const ship = game.ship;
    const goal = [0, 0, 0];
    plan.goal(game.time, goal, [0, 0, 0]);
    const c = dominantBody(game.bodies, game.states, ship.position);
    if (c === 0 || !within(game, dominantBody(game.bodies, game.states, goal), c)) {
        // About the Sun the ship leaves now (after any departure from a planet): no departure moment to wait for.
        game.autopilot.deltaV = Infinity;
        game.autopilot.depart = game.time;
        const horizon = Math.min(ECONOMY_HORIZON, LIFE_SHARE * ship.lifeSupport);
        // Arcs that dive close enough to the Sun to cook the hull are not considered.
        const floor = closestToSun(SHIP_CLASSES[ship.classId], ship);
        return game.time + economyTof(ship.position, ship.velocity, game.time, plan.goal, game.bodies[0].mu, horizon, floor).tof;
    }
    if (game.planning?.c !== c) {
        game.planning = startSearch(game, plan, c);
    }
    const search = game.planning;
    const mu = game.bodies[c].mu;
    const centre = {position: [0, 0, 0], velocity: [0, 0, 0]};
    /** @type {import('./guidance.js').Track} */
    const relative = (t, outP, outV) => {
        plan.goal(t, outP, outV);
        bodyState(game.bodies, c, t, centre.position, centre.velocity);
        for (let k = 0; k < 3; k++) {
            outP[k] -= centre.position[k];
            outV[k] -= centre.velocity[k];
        }
    };
    const rd = [0, 0, 0];
    const vd = [0, 0, 0];
    const rt = [0, 0, 0];
    const vt = [0, 0, 0];
    const end = all ? DEPARTURE_SAMPLES : Math.min(DEPARTURE_SAMPLES, search.next + DEPARTURES_PER_FRAME);
    for (; search.next < end; search.next++) {
        const delay = (search.orbit * search.next) / DEPARTURE_SAMPLES;
        propagate(search.r, search.v, delay, mu, rd, vd);
        const arc = economyTof(rd, vd, search.t0 + delay, relative, mu, search.longest, search.floor);
        if (arc.deltaV < search.best.deltaV) {
            relative(search.t0 + delay + arc.tof, rt, vt);
            const solution = lambert(rd, rt, arc.tof, mu);
            const depart = solution ? Math.hypot(...solution.v1.map((x, k) => x - vd[k])) : Infinity;
            search.best = {tof: delay + arc.tof, deltaV: arc.deltaV, depart, delay};
        }
    }
    if (search.next < DEPARTURE_SAMPLES) {
        return null;
    }
    game.planning = null;
    game.autopilot.deltaV = search.best.depart;
    game.autopilot.depart = search.t0 + search.best.delay;
    return search.t0 + search.best.tof;
}

/**
 * A new economy search about planet c from now.
 * @param {Game} game
 * @param {import('./pilot.js').Plan} plan
 * @param {number} c
 * @returns {import('../types.js').Planning}
 */
function startSearch(game, plan, c) {
    const ship = game.ship;
    const mu = game.bodies[c].mu;
    const now = game.states[c];
    const r = ship.position.map((x, k) => x - now.position[k]);
    const v = ship.velocity.map((x, k) => x - now.velocity[k]);
    const goal = [0, 0, 0];
    plan.goal(game.time, goal, [0, 0, 0]);
    // Up to twice the Hohmann time between the two radii (t = π√((r₁+r₂)³/8μ)): longer single-revolution arcs
    // reach out of the system, where two-body Lambert no longer holds.
    const r1 = Math.hypot(r[0], r[1], r[2]);
    const r2 = Math.hypot(...goal.map((x, k) => x - now.position[k]));
    const body = game.bodies[c];
    const floor = lambertFloor(game, body);
    const longest = LOCAL_HOHMANNS * Math.PI * Math.sqrt((r1 + r2) ** 3 / (8 * mu));
    // Departing at once from a parking orbit usually means a plane change; scan the departure over one orbit too,
    // as a real transfer waits for its moment. The ship coasts until the burn is about as cheap as planned.
    const energy = (v[0] ** 2 + v[1] ** 2 + v[2] ** 2) / 2 - mu / r1;
    const orbit = energy < 0 ? 2 * Math.PI * Math.sqrt((-mu / (2 * energy)) ** 3 / mu) : 0;
    return {t0: game.time, c, r, v, orbit, longest, floor, next: 0, best: {tof: longest, deltaV: Infinity, depart: Infinity, delay: 0}};
}

/**
 * Fixes the arrival time for a plan longer than the fastest: a multiple of the fastest time, or the economy time.
 * The fastest plan leaves it open (flip-and-burn). Returns false while an economy search inside a planet's system
 * is still going (unless all asks for it at once), with no time set yet.
 * @param {Game} game
 * @param {import('./pilot.js').Plan} plan
 * @param {number} accel
 * @param {number} stretch
 * @param {boolean} [all]
 */
export function setArrivalTime(game, plan, accel, stretch, all = false) {
    const pilot = game.autopilot;
    if (stretch === 0) {
        const eta = economyArrival(game, plan, all);
        if (eta === null) {
            return false;
        }
        pilot.eta = eta;
    } else if (stretch > 1) {
        const tof = stretch * fastestTgo(plan.coast, plan.approach, game.ship.position, game.ship.velocity, game.time, accel);
        pilot.eta = game.time + (inSystem(game, plan) ? clearTime(game, plan, tof) : tof);
    }
    return true;
}

/**
 * Inside a planet's system, the first time of flight from tof on, lengthening it step by step, whose Lambert arc
 * clears the planet; tof itself if none does within a few Hohmann times.
 * @param {Game} game
 * @param {import('./pilot.js').Plan} plan
 * @param {number} tof
 */
function clearTime(game, plan, tof) {
    const ship = game.ship;
    const c = dominantBody(game.bodies, game.states, ship.position);
    const body = game.bodies[c];
    const mu = body.mu;
    const floor = lambertFloor(game, body);
    const now = game.states[c];
    const r1 = ship.position.map((x, k) => x - now.position[k]);
    const goal = [0, 0, 0];
    const later = [0, 0, 0];
    for (let t = tof, k = 0; k < CLEAR_STEPS; t *= CLEAR_GROWTH, k++) {
        plan.goal(game.time + t, goal, [0, 0, 0]);
        bodyState(game.bodies, c, game.time + t, later, [0, 0, 0]);
        const r2 = goal.map((x, i) => x - later[i]);
        const solution = lambert(r1, r2, t, mu);
        if (solution && !dipsBelow(r1, solution.v1, r2, solution.v2, mu, floor)) {
            return t;
        }
    }
    return tof;
}

/**
 * Whether the trip is flown as one inside a planet's system, by Lambert arcs: if it was engaged there, or once a
 * crossing from outside reaches where the planet pulls with over a tenth of the planned acceleration and the well
 * shapes the path (the fusion freighter by Mars). A fast crossing to a gas giant's station keeps its own braking
 * guidance until then, rather than hand over millions of kilometres out at 100 km/s. Saves from before the flag was
 * recorded go by the ship's place alone.
 * @param {Game} game
 * @param {import('./pilot.js').Plan} plan
 */
function localTrip(game, plan) {
    const pilot = game.autopilot;
    if (pilot.local !== false) {
        return pilot.local ?? inSystem(game, plan);
    }
    if (!inSystem(game, plan)) {
        return false;
    }
    const c = dominantBody(game.bodies, game.states, game.ship.position);
    const distance = Math.hypot(...game.ship.position.map((x, k) => x - game.states[c].position[k]));
    return game.bodies[c].mu / (distance * distance) > WELL_PULL * Math.min(pilot.accel, maxAcceleration(game.ship));
}

/**
 * Whether the cruise goal lies inside the system of the body the ship is in (not the Sun's): a trip flown in
 * fixed time, whose coast models the well, rather than by straight-line flip-and-burn.
 * @param {Game} game
 * @param {import('./pilot.js').Plan} plan
 */
export function inSystem(game, plan) {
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
export function within(game, inner, outer) {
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
 * @param {import('./pilot.js').Plan} plan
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
 * @param {import('./pilot.js').Plan} plan
 */
function departing(game, plan) {
    const ship = game.ship;
    const pilot = game.autopilot;
    const c = departureBody(game);
    // Never climb out of the well of the body the ship is bound for (the Moon from Earth–Moon L1, inside its sphere).
    const arriving = game.target?.kind === 'body' && game.target.index === c;
    if (c === 0 || arriving || pilot.departed) {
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
        // A goal close by (a station's edge point, a few kilometres off) is flown to directly: climbing first would
        // only carry the ship past it.
        if (Math.hypot(...goal.map((x, k) => x - ship.position[k])) < NEAR_GOAL * distance) {
            return false;
        }
        const accel = Math.min(pilot.accel, maxAcceleration(ship));
        const strong = mu / (distance * distance) > WELL_PULL * accel;
        const below = distance < Math.hypot(...goal.map((x, k) => x - centre.position[k]));
        // Once the climb is done and the time is fixed, the guidance has the well in hand: no second climb. An
        // economy trip flies its Lambert arc straight from the parking orbit and never climbs.
        if (!strong || !below || pilot.eta > 0 || pilot.stretch === 0) {
            return false;
        }
    } else {
        // Once done, the climb stays done for the trip: the cruise's own burn may take the energy back below zero, and
        // a climb that switched on again would turn the ship to and fro between the two burns every frame.
        const energy = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) / 2 - mu / distance;
        if (energy > 0 && distance > DEPARTURE_CLEARANCE * game.bodies[c].radius) {
            pilot.departed = true;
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
