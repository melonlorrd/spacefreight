// Gravity assists: one planet passed on an economy trip about the Sun, with a burn at periapsis where that helps
// (docs/physics.md, Gravity assists). The flyby's patched-conic arithmetic, the search for a route spread over frames,
// and the flight of each leg.

import {velocityCommand} from './arrival.js';
import {lethalExhaust, SHIP_CLASSES} from './drives.js';
import {bodyState} from './ephemeris.js';
import {dominantBody} from './gravity.js';
import {dipsBelow, economyTof} from './guidance.js';
import {lambert} from './lambert.js';
import {NO_BURN_CLEARANCE} from './noburn.js';
import {cross, frameStep, pointing, unit} from './pilot.js';
import {deltaV} from './ship.js';
import {targetName} from './targets.js';
import {closestToSun} from './thermal.js';
import {SECONDS_PER_DAY} from './units.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').Vec3} Vec3
 * @typedef {import('./guidance.js').Track} Track
 */

/** A pass keeps at least this many radii (plus any air) from the planet's centre, as cruises do; and clears rings by
 * this factor. */
const CLEARANCE_RADII = 1.5;
const RING_MARGIN = 1.05;
/** The longest route searched, s (the economy planner's three years), and the share of the life support aboard a
 * route may use. */
const HORIZON = 3 * 365.25 * SECONDS_PER_DAY;
const LIFE_SHARE = 0.9;
/** A flyby route must cost at most this share of the direct one: a longer trip for a marginal saving is no bargain. */
const WORTH = 0.9;
/** An economy plan is flown only if it needs at most this share of the Δv aboard: the rest covers what finite burns
 * and guidance lose against the impulsive plan. Flown with no margin, a pulse freighter ran dry over Mars. */
export const AFFORD = 0.9;
/** The search grid: flyby times by arrival times. */
const GRID = 24;
/** Lambert solutions per frame while searching: about 6 µs each. */
const SOLVES_PER_FRAME = 128;
/** The pattern search about the best grid point stops at this step, s, or after this many moves. */
const REFINE_FINEST = 3600;
const REFINE_MOVES = 60;
/** Guidance stops re-solving the arc this close to the flyby time, s: Lambert is ill-conditioned there. */
const LAST_AIM = 120;
/** The cruise coasts while its velocity error asks for under this, m/s². */
const IDLE = 1e-3;
/** Frames near the flyby are at most this share of the time to it, or of the pass's own timescale r/v. */
const FRAMES_PER_PASS = 40;

/** Searches under way, per autopilot, and the Δv of the route a finished search found unaffordable. Not saved: a save
 * made in the second or so of searching flies the direct route. */
const SEARCHES =
    /** @type {WeakMap<import('../types.js').Autopilot, {steps: Generator<void, void, void>, solves: number, refused: number}>} */ (
        new WeakMap()
    );

/**
 * How far a hyperbola with periapsis rp turns v∞ when it enters at speed vin and leaves at vout, rad: asin(1/e) on
 * each leg, e = 1 + rp·v∞²/μ (Vallado, section 12.4).
 * @param {number} vin
 * @param {number} vout
 * @param {number} rp
 * @param {number} mu
 */
export function flybyTurn(vin, vout, rp, mu) {
    return Math.asin(1 / (1 + (rp * vin * vin) / mu)) + Math.asin(1 / (1 + (rp * vout * vout) / mu));
}

/**
 * The flyby that turns v∞,in onto v∞,out: the periapsis that does it (at least floor), and the Δv it costs: the
 * periapsis burn between the two speeds there (the Oberth effect), plus any turn even the lowest pass falls short of,
 * paid as a burn on v∞,out.
 * @param {Vec3} vin
 * @param {Vec3} vout
 * @param {number} mu
 * @param {number} floor
 */
export function poweredFlyby(vin, vout, mu, floor) {
    const a = Math.hypot(vin[0], vin[1], vin[2]);
    const b = Math.hypot(vout[0], vout[1], vout[2]);
    const turn = Math.acos(Math.max(-1, Math.min(1, (vin[0] * vout[0] + vin[1] * vout[1] + vin[2] * vout[2]) / (a * b))));
    let rp = floor;
    let shortfall = turn - flybyTurn(a, b, floor, mu);
    if (shortfall < 0) {
        // The turn falls as the pass widens: bisect (in log) for the periapsis that turns exactly enough.
        let hi = floor * 2;
        while (flybyTurn(a, b, hi, mu) > turn) {
            hi *= 2;
        }
        let lo = floor;
        for (let i = 0; i < 50; i++) {
            const mid = Math.sqrt(lo * hi);
            if (flybyTurn(a, b, mid, mu) > turn) {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        rp = Math.sqrt(lo * hi);
        shortfall = 0;
    }
    const burn = Math.abs(Math.sqrt(b * b + (2 * mu) / rp) - Math.sqrt(a * a + (2 * mu) / rp));
    return {rp, deltaV: burn + 2 * b * Math.sin(shortfall / 2), turn};
}

/**
 * The lowest pass allowed by a planet: the clearance cruises keep (1.5 radii plus air), outside any rings, and outside
 * a torch's no-burn zone.
 * @param {Game} game
 * @param {number} i
 */
export function flybyFloor(game, i) {
    const body = game.bodies[i];
    const usual = Math.max(
        CLEARANCE_RADII * (body.radius + (body.look.atmosphere?.height ?? 0)),
        RING_MARGIN * (body.look.rings?.outer ?? 0),
    );
    return lethalExhaust(game.ship.classId) ? Math.max(usual, body.radius + NO_BURN_CLEARANCE) : usual;
}

/**
 * Starts the search for a flyby route on the economy plan just engaged, about the Sun, from the ship's state now.
 * @param {Game} game
 * @param {import('./pilot.js').Plan} plan
 */
export function startFlybySearch(game, plan) {
    const pilot = game.autopilot;
    pilot.flyby = null;
    /** @type {{steps: Generator<void, void, void>, solves: number, refused: number}} */
    const search = {
        steps: searchSteps(
            game,
            plan,
            () => search.solves++,
            (need) => {
                search.refused = need;
            },
        ),
        solves: 0,
        refused: 0,
    };
    SEARCHES.set(pilot, search);
}

/**
 * Runs the search on for a frame's budget. When it ends it sets the flyby, and the arrival time, if the route is the
 * better one. Returns 'searching' while it goes on, the Δv needed if the plan it settled on is more than the ship can
 * afford, or null when there is no search (or it ended with an affordable plan).
 * @param {Game} game
 * @param {number} [budget] Lambert solutions this frame
 * @returns {'searching' | number | null}
 */
export function stepFlybySearch(game, budget = SOLVES_PER_FRAME) {
    const search = SEARCHES.get(game.autopilot);
    if (!search) {
        return null;
    }
    search.solves = 0;
    while (search.solves < budget) {
        if (search.steps.next().done) {
            SEARCHES.delete(game.autopilot);
            return search.refused > 0 ? search.refused : null;
        }
    }
    return 'searching';
}

/**
 * Flies the legs of a flyby route up to its exit from the planet's sphere of influence: about the Sun to the B-plane
 * point, about the planet to the periapsis point, then the periapsis burn to the speed the outgoing arc needs. Returns
 * false when there is no flyby to fly (none planned, or passed and out of the sphere): the economy cruise then flies
 * on to the target.
 * @param {Game} game
 * @param {import('./pilot.js').Plan} plan
 * @param {number} accel
 * @param {number} most
 */
export function flyFlyby(game, plan, accel, most) {
    const pilot = game.autopilot;
    const flyby = pilot.flyby;
    if (!flyby) {
        return false;
    }
    const ship = game.ship;
    const f = flyby.body;
    const inside = insideSphere(game, f);
    if (!flyby.passed && game.time >= flyby.time) {
        flyby.passed = true;
    }
    if (flyby.passed && !inside) {
        return false;
    }
    const name = game.bodies[f].name;
    const fNow = game.states[f];
    const mu = game.bodies[f].mu;
    /** @type {Vec3 | null} */
    let wanted = null;
    if (flyby.passed) {
        // Out through the sphere: the speed the outgoing arc needs, along the ship's motion (the periapsis burn).
        const vout = outgoingExcess(game, plan, f, game.time);
        const r = ship.position.map((x, k) => x - fNow.position[k]);
        const v = ship.velocity.map((x, k) => x - fNow.velocity[k]);
        const speed = Math.sqrt(dot(vout, vout) + (2 * mu) / Math.hypot(r[0], r[1], r[2]));
        const along = unit(v);
        wanted = along.map((x, k) => x * speed + fNow.velocity[k]);
        pilot.status = `Passing ${name} · ${targetName(game, /** @type {import('../types.js').TargetRef} */ (game.target))}`;
    } else {
        wanted = aimVelocity(game, plan, flyby, inside);
        const days = (flyby.time - game.time) / SECONDS_PER_DAY;
        pilot.status = `Transfer to ${targetName(game, /** @type {import('../types.js').TargetRef} */ (game.target))} by ${name}, ${days < 1 ? 'under a day' : `${days.toFixed(0)} d`} to the flyby`;
    }
    if (!wanted) {
        ship.throttle = 0;
        return true;
    }
    const a = velocityCommand(game, wanted, frameStep(game));
    const size = Math.hypot(a[0], a[1], a[2]);
    if (size > 0) {
        pilot.burn = a.map((x) => x / size);
    }
    pilot.deltaV = Math.hypot(...wanted.map((x, k) => x - ship.velocity[k]));
    ship.hold = 'burn';
    ship.throttle = pointing(game, pilot.burn) && most > 0 && size > IDLE ? Math.min(1, Math.min(size, accel) / most) : 0;
    return true;
}

/**
 * The longest frame a flyby allows: a share of the time to it, and inside the planet's sphere a share of the pass's
 * own timescale r/v, so warp never steps over the periapsis.
 * @param {Game} game
 */
export function flybyFrameLimit(game) {
    const flyby = game.autopilot.flyby;
    if (!flyby || game.autopilot.mode !== 'transfer') {
        return Infinity;
    }
    let limit = flyby.passed ? Infinity : (flyby.time - game.time) / FRAMES_PER_PASS;
    if (insideSphere(game, flyby.body)) {
        const s = game.states[flyby.body];
        const r = Math.hypot(...game.ship.position.map((x, k) => x - s.position[k]));
        const v = Math.hypot(...game.ship.velocity.map((x, k) => x - s.velocity[k]));
        limit = Math.min(limit, r / (FRAMES_PER_PASS * Math.max(v, 1)));
    }
    return Math.max(0.05, limit);
}

/**
 * The search as a generator that yields after each Lambert solution, so a frame runs as many as its budget allows.
 * The grid of flyby and arrival times past each planet, then a pattern search about the best; at the end the route is
 * taken if it costs at most WORTH of the direct economy plan, or if only it arrives within the life support and its Δv is
 * aboard. Whichever route is chosen must be affordable, or the plan is refused.
 * @param {Game} game
 * @param {import('./pilot.js').Plan} plan
 * @param {() => void} count
 * @param {(need: number) => void} refuse
 * @returns {Generator<void, void, void>}
 */
function* searchSteps(game, plan, count, refuse) {
    const pilot = game.autopilot;
    const ship = game.ship;
    const t0 = game.time;
    const sun = game.states[0];
    const mu = game.bodies[0].mu;
    const r0 = ship.position.map((x, k) => x - sun.position[k]);
    const v0 = ship.velocity.map((x, k) => x - sun.velocity[k]);
    const horizon = Math.min(HORIZON, LIFE_SHARE * ship.lifeSupport);
    const goal = heliocentric(game, plan.goal);
    // The direct economy plan, over the same horizon as it is flown (docs/physics.md, Trajectory planning).
    // Neither route may dive close enough to the Sun to cook the hull.
    const sunFloor = closestToSun(SHIP_CLASSES[ship.classId], ship);
    const direct = economyTof(r0, v0, t0, goal, mu, horizon, sunFloor);
    const candidates = flybyPlanets(game, plan);
    /** @type {{f: number, tf: number, t2: number, deltaV: number} | null} */
    let best = null;
    const cost = (/** @type {number} */ f, /** @type {number} */ tf, /** @type {number} */ t2) => {
        if (!(tf > 0 && t2 > 0 && tf + t2 <= horizon)) {
            return Infinity;
        }
        const route = routeCost(game, f, r0, v0, t0, tf, t2, goal, sunFloor);
        count();
        count();
        return route;
    };
    for (const f of candidates) {
        for (let i = 1; i < GRID; i++) {
            const tf = (horizon * i) / GRID;
            for (let j = 1; j <= GRID; j++) {
                const t2 = ((horizon - tf) * j) / GRID;
                const deltaV = cost(f, tf, t2);
                if (deltaV < (best?.deltaV ?? Infinity)) {
                    best = {f, tf, t2, deltaV};
                }
                yield;
            }
        }
    }
    if (!best) {
        if (direct.deltaV > AFFORD * deltaV(ship)) {
            refuse(direct.deltaV);
        }
        return;
    }
    // Pattern search about the best grid point: try a step each way in each time, halve it when none helps.
    let step = horizon / GRID;
    for (let moves = 0; step > REFINE_FINEST && moves < REFINE_MOVES; moves++) {
        let moved = false;
        for (const [dtf, dt2] of [
            [step, 0],
            [-step, 0],
            [0, step],
            [0, -step],
        ]) {
            const deltaV = cost(best.f, best.tf + dtf, best.t2 + dt2);
            yield;
            if (deltaV < best.deltaV) {
                best = {f: best.f, tf: best.tf + dtf, t2: best.t2 + dt2, deltaV};
                moved = true;
                break;
            }
        }
        if (!moved) {
            step /= 2;
        }
    }
    const onlyOne = direct.tof > horizon && best.deltaV <= deltaV(ship);
    const flyby = best.deltaV <= WORTH * direct.deltaV || onlyOne;
    const need = flyby ? best.deltaV : direct.deltaV;
    if (need > AFFORD * deltaV(ship)) {
        refuse(need);
        return;
    }
    if (flyby) {
        pilot.flyby = {body: best.f, time: t0 + best.tf, passed: false};
        pilot.eta = t0 + best.tf + best.t2;
    }
}

/**
 * A route's Δv: departure onto the arc to the planet, the flyby, and arrival from the arc past it.
 * @param {Game} game
 * @param {number} f
 * @param {Vec3} r0
 * @param {Vec3} v0
 * @param {number} t0
 * @param {number} tf time of flight to the flyby
 * @param {number} t2 time of flight from it to the target
 * @param {Track} goal heliocentric
 * @param {number} sunFloor the closest either arc may pass the Sun, m
 */
function routeCost(game, f, r0, v0, t0, tf, t2, goal, sunFloor) {
    const mu = game.bodies[0].mu;
    const pf = [0, 0, 0];
    const vf = [0, 0, 0];
    planetState(game, f, t0 + tf, pf, vf);
    const first = lambert(r0, pf, tf, mu);
    const pt = [0, 0, 0];
    const vt = [0, 0, 0];
    goal(t0 + tf + t2, pt, vt);
    const second = lambert(pf, pt, t2, mu);
    if (!first || !second || dipsBelow(r0, first.v1, pf, first.v2, mu, sunFloor) || dipsBelow(pf, second.v1, pt, second.v2, mu, sunFloor)) {
        return Infinity;
    }
    const vin = first.v2.map((x, k) => x - vf[k]);
    const vout = second.v1.map((x, k) => x - vf[k]);
    const flyby = poweredFlyby(vin, vout, game.bodies[f].mu, flybyFloor(game, f));
    return distance(first.v1, v0) + flyby.deltaV + distance(second.v2, vt);
}

/**
 * The planets a route may pass: every one but the Sun's, the one the ship departs, and the target's own.
 * @param {Game} game
 * @param {import('./pilot.js').Plan} plan
 */
function flybyPlanets(game, plan) {
    const goal = [0, 0, 0];
    plan.goal(game.time, goal, [0, 0, 0]);
    const from = planetOf(game, dominantBody(game.bodies, game.states, game.ship.position));
    const to = planetOf(game, dominantBody(game.bodies, game.states, goal));
    /** @type {number[]} */
    const list = [];
    for (const [i, body] of game.bodies.entries()) {
        if (body.kind === 'planet' && body.parent === game.bodies[0].name && i !== from && i !== to) {
            list.push(i);
        }
    }
    return list;
}

/**
 * The planet whose system body i is in, or -1 for the Sun or a body about it that is not a planet.
 * @param {Game} game
 * @param {number} i
 */
export function planetOf(game, i) {
    let k = i;
    while (k > 0) {
        const body = game.bodies[k];
        if (body.kind === 'planet') {
            return k;
        }
        k = body.parent === null ? -1 : game.bodies.findIndex((b) => b.name === body.parent);
    }
    return -1;
}

/**
 * The velocity to steer by before the flyby: about the Sun, the arc to the B-plane point; inside the planet's sphere,
 * the arc about the planet to the planned periapsis point. Null in the last moments, when the ship coasts.
 * @param {Game} game
 * @param {import('./pilot.js').Plan} plan
 * @param {{body: number, time: number}} flyby
 * @param {boolean} inside
 * @returns {Vec3 | null}
 */
function aimVelocity(game, plan, flyby, inside) {
    const ship = game.ship;
    const f = flyby.body;
    const tof = flyby.time - game.time;
    if (tof < LAST_AIM) {
        return null;
    }
    const pf = [0, 0, 0];
    const vf = [0, 0, 0];
    planetState(game, f, flyby.time, pf, vf);
    const vout = outgoingExcess(game, plan, f, flyby.time);
    const sun = game.bodies[0].mu;
    const mu = game.bodies[f].mu;
    const floor = flybyFloor(game, f);
    if (inside) {
        const now = game.states[f];
        const r = ship.position.map((x, k) => x - now.position[k]);
        const v = ship.velocity.map((x, k) => x - now.velocity[k]);
        const vin = incomingExcess(r, v, mu);
        if (!vin) {
            return null;
        }
        const pass = poweredFlyby(vin, vout, mu, floor);
        const periapsis = periapsisPoint(vin, vout, pass.rp, mu);
        // The planet's own motion over the time to go is the frame's: both ends are relative to the planet.
        const arc = lambert(r, periapsis, tof, mu, dot(cross(r, v), [0, 0, 1]) >= 0);
        return arc ? arc.v1.map((x, k) => x + now.velocity[k]) : null;
    }
    const sunNow = game.states[0];
    const r = ship.position.map((x, k) => x - sunNow.position[k]);
    const arc = lambert(r, pf, tof, sun);
    if (!arc) {
        return null;
    }
    const vin = arc.v2.map((x, k) => x - vf[k]);
    const pass = poweredFlyby(vin, vout, mu, floor);
    const b = pass.rp * Math.sqrt(1 + (2 * mu) / (pass.rp * dot(vin, vin)));
    const bHat = cross(unit(vin), turnAxis(vin, vout));
    const aim = pf.map((x, k) => x + b * bHat[k]);
    const aimed = lambert(r, aim, tof, sun);
    return aimed ? aimed.v1.map((x, k) => x + sunNow.velocity[k]) : null;
}

/**
 * The hyperbolic excess velocity the arc from the planet to the target needs, leaving at time t.
 * @param {Game} game
 * @param {import('./pilot.js').Plan} plan
 * @param {number} f
 * @param {number} t
 */
function outgoingExcess(game, plan, f, t) {
    const pf = [0, 0, 0];
    const vf = [0, 0, 0];
    planetState(game, f, t, pf, vf);
    const pt = [0, 0, 0];
    const eta = game.autopilot.eta;
    heliocentric(game, plan.goal)(eta, pt, [0, 0, 0]);
    const arc = eta > t ? lambert(pf, pt, eta - t, game.bodies[0].mu) : null;
    return arc ? arc.v1.map((x, k) => x - vf[k]) : [0, 0, 0];
}

/**
 * The incoming asymptote's velocity of the hyperbola the ship is on about a planet, or null if it is bound. At true
 * anomaly −ν∞, cos ν∞ = −1/e, the direction is √(1 − 1/e²)·ê + (e − 1/e)·q̂, q̂ = ĥ × ê.
 * @param {Vec3} r
 * @param {Vec3} v
 * @param {number} mu
 * @returns {Vec3 | null}
 */
function incomingExcess(r, v, mu) {
    const rn = Math.hypot(r[0], r[1], r[2]);
    const excess2 = dot(v, v) - (2 * mu) / rn;
    if (excess2 <= 0) {
        return null;
    }
    const h = cross(r, v);
    const ev = cross(v, h).map((x, k) => x / mu - r[k] / rn);
    const e = Math.hypot(ev[0], ev[1], ev[2]);
    if (e <= 1) {
        return null;
    }
    const eHat = ev.map((x) => x / e);
    const q = cross(unit(h), eHat);
    const dir = unit(eHat.map((x, k) => Math.sqrt(1 - 1 / (e * e)) * x + (e - 1 / e) * q[k]));
    return dir.map((x) => x * Math.sqrt(excess2));
}

/**
 * The periapsis point, relative to the planet, of the flyby that turns vin onto vout with periapsis rp: the velocity
 * there is v̂∞,in turned by asin(1/e_in) about the turn axis ĥ, and the point lies along it × ĥ.
 * @param {Vec3} vin
 * @param {Vec3} vout
 * @param {number} rp
 * @param {number} mu
 */
function periapsisPoint(vin, vout, rp, mu) {
    const h = turnAxis(vin, vout);
    const s = unit(vin);
    const angle = Math.asin(1 / (1 + (rp * dot(vin, vin)) / mu));
    const across = cross(h, s);
    const u = s.map((x, k) => x * Math.cos(angle) + across[k] * Math.sin(angle));
    return cross(u, h).map((x) => x * rp);
}

/**
 * The axis the flyby turns v∞ about, v∞,in × v∞,out; for a pass that hardly turns, any axis square to v∞,in.
 * @param {Vec3} vin
 * @param {Vec3} vout
 */
function turnAxis(vin, vout) {
    const h = cross(vin, vout);
    if (Math.hypot(h[0], h[1], h[2]) > 1e-9 * dot(vin, vin)) {
        return unit(h);
    }
    const side = cross(vin, [0, 0, 1]);
    return unit(Math.hypot(side[0], side[1], side[2]) > 0 ? side : cross(vin, [1, 0, 0]));
}

/**
 * Whether the ship is inside the sphere of influence of planet f (or of one of its moons).
 * @param {Game} game
 * @param {number} f
 */
function insideSphere(game, f) {
    return planetOf(game, dominantBody(game.bodies, game.states, game.ship.position)) === f;
}

/**
 * A track made heliocentric (the Sun's own small motion taken out).
 * @param {Game} game
 * @param {Track} track
 * @returns {Track}
 */
function heliocentric(game, track) {
    const sp = [0, 0, 0];
    const sv = [0, 0, 0];
    return (t, outP, outV) => {
        track(t, outP, outV);
        bodyState(game.bodies, 0, t, sp, sv);
        for (let k = 0; k < 3; k++) {
            outP[k] -= sp[k];
            outV[k] -= sv[k];
        }
    };
}

/**
 * Planet f's heliocentric state at time t.
 * @param {Game} game
 * @param {number} f
 * @param {number} t
 * @param {Vec3} outP
 * @param {Vec3} outV
 */
function planetState(game, f, t, outP, outV) {
    const sp = [0, 0, 0];
    const sv = [0, 0, 0];
    bodyState(game.bodies, f, t, outP, outV);
    bodyState(game.bodies, 0, t, sp, sv);
    for (let k = 0; k < 3; k++) {
        outP[k] -= sp[k];
        outV[k] -= sv[k];
    }
}

/**
 * @param {Vec3} a
 * @param {Vec3} b
 */
function dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * @param {Vec3} a
 * @param {Vec3} b
 */
function distance(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}
