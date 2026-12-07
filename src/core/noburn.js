// The torch's no-burn zone (docs/physics.md, The torch's no-burn zone): what the ship is inside, and the edge points
// that arrivals and departures fly to, so the drive stops and starts outside every zone.

import {lethalExhaust, NO_BURN_RANGE} from './drives.js';
import {maxAcceleration} from './ship.js';
import {STATIONS, stationState} from './stations.js';
import {targetRadius, targetTrack} from './targets.js';
import {COMPANIES, trafficShips} from './traffic.js';
import {KM} from './units.js';
import {wreckState} from './wrecks.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').NoBurn} NoBurn
 * @typedef {import('../types.js').TargetRef} TargetRef
 * @typedef {import('../types.js').Vec3} Vec3
 * @typedef {import('./guidance.js').Track} Track
 */

/** Edge points lie this far out, from a hub or a surface: a margin on the zone for the trim to settle in. */
export const NO_BURN_EDGE = 1_050 * KM;
/** The cruise steers the torch this far above every surface, between the zone and the edge points. */
export const NO_BURN_CLEARANCE = 1_025 * KM;
/** The straight RCS leg closes no faster than this, m/s: twice it is spent on it, and a 1,050 km leg takes 12 hours. */
export const APPROACH_SPEED = 25;
/** The phasing drift closes along the orbit over at least this, s, and an orbit (this many radians); damps the radial
 * swing at this share of the orbital rate; and pulls the ship into the goal's plane over this, s. */
const PHASE_TIME = 3 * 3600;
const PHASE_RATES = 2 * Math.PI;
const SWING_DAMPING = 0.2;
const PLANE_TIME = 3600;
/** Under this many radians of the orbit to go, a hop is flown as a straight line. */
const HOP_STRAIGHT = 1e-3;
/** Raiders in these stances are protected like any other ship; the rest are attacking or about to.
 * Bend: burning toward an attacker does it no harm here; real exhaust would wreck it (docs/physics.md). */
const PROTECTED_STANCES = ['leaving', 'broken', 'surrendered'];

/**
 * The zone the ship is deepest inside now, or null: for a torch only, every station's hub, every body's surface, a
 * disabled ship under contract, traffic, and a raider that is no longer fighting.
 * @param {Game} game
 * @returns {NoBurn | null}
 */
export function noBurnZone(game) {
    const ship = game.ship;
    if (!lethalExhaust(ship.classId)) {
        return null;
    }
    /** @type {NoBurn | null} */
    let zone = null;
    const consider = (/** @type {string} */ name, /** @type {TargetRef | null} */ ref, /** @type {number} */ d) => {
        if (d < NO_BURN_RANGE && (!zone || NO_BURN_RANGE - d > zone.edge)) {
            zone = {name, ref, edge: NO_BURN_RANGE - d};
        }
    };
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    for (const [index, station] of STATIONS.entries()) {
        stationState(game.bodies, game.states, station, game.time, p, v);
        consider(station.name, {kind: 'station', index}, distance(p, ship.position));
    }
    for (const [index, body] of game.bodies.entries()) {
        consider(body.name, {kind: 'body', index}, distance(game.states[index].position, ship.position) - body.radius);
    }
    for (const contract of game.career.contracts) {
        if (contract.wreck && !contract.loaded) {
            wreckState(game.bodies, game.states, contract.wreck, game.time, p, v);
            consider(contract.wreck.name, {kind: 'wreck', index: contract.id}, distance(p, ship.position));
        }
    }
    const raider = game.combat.raider;
    if (raider && PROTECTED_STANCES.includes(raider.stance)) {
        consider('the raider', {kind: 'raider', index: 0}, Math.hypot(...raider.position));
    }
    // Traffic counts only away from everything else: by a station its zone is the station's, which can be cleared.
    if (!zone) {
        for (const other of trafficShips(game)) {
            consider(`a ${COMPANIES[other.company].name} ship`, null, distance(other.position, ship.position));
        }
    }
    return zone;
}

/**
 * What the drive can give the guidance now, m/s²: nothing inside a no-burn zone.
 * @param {Game} game
 */
export function driveAcceleration(game) {
    return game.noBurn ? 0 : maxAcceleration(game.ship);
}

/**
 * The body a target circles, for an edge point on its orbit; -1 where the edge lies on a straight line instead: about
 * the Sun, and at Tsiolkovsky Yard, which turns with the Moon once a month.
 * @param {Game} game
 * @param {TargetRef} ref
 */
export function edgeHost(game, ref) {
    /** @type {string | null} */
    let host = null;
    if (ref.kind === 'station') {
        host = STATIONS[ref.index].placement === 'orbit' ? STATIONS[ref.index].host : null;
    } else if (ref.kind === 'wreck') {
        host = game.career.contracts.find((c) => c.id === ref.index)?.wreck?.host ?? null;
    } else if (ref.kind === 'body') {
        host = game.bodies[ref.index].parent;
    }
    const index = host === null ? -1 : game.bodies.findIndex((b) => b.name === host);
    return index > 0 ? index : -1;
}

/**
 * How far the edge point lies from the target's centre: the edge from a hub or ship, from the surface of a body.
 * @param {Game} game
 * @param {TargetRef} ref
 */
export function edgeDistance(game, ref) {
    return NO_BURN_EDGE + (ref.kind === 'body' || ref.kind === 'charted' ? targetRadius(game, ref) : 0);
}

/**
 * The edge point of a target's zone, moving with it. On a straight line (no host), it lies out along side. About a
 * host, it lies on the target's orbit, turned ahead (side[0] positive) or behind until it is the edge distance from the
 * target, raised first to the edge above the host's own surface if the orbit is inside that zone; it turns with the
 * target.
 * @param {Game} game
 * @param {TargetRef} ref
 * @param {Vec3} side
 * @returns {Track}
 */
export function edgeTrack(game, ref, side) {
    const track = targetTrack(game, ref);
    const reach = edgeDistance(game, ref);
    const host = edgeHost(game, ref);
    if (host < 0) {
        return (t, outP, outV) => {
            track(t, outP, outV);
            for (let k = 0; k < 3; k++) {
                outP[k] += side[k] * reach;
            }
        };
    }
    const hostTrack = targetTrack(game, {kind: 'body', index: host});
    const floor = game.bodies[host].radius + NO_BURN_EDGE;
    const c = [0, 0, 0];
    const cv = [0, 0, 0];
    return (t, outP, outV) => {
        track(t, outP, outV);
        hostTrack(t, c, cv);
        const r = outP.map((x, k) => x - c[k]);
        const v = outV.map((x, k) => x - cv[k]);
        const d = Math.hypot(r[0], r[1], r[2]);
        const raised = Math.max(d, floor);
        // The angle at the host between the target and a point at the raised radius, the edge distance apart.
        const cosine = (raised * raised + d * d - reach * reach) / (2 * raised * d);
        const phi = (side[0] >= 0 ? 1 : -1) * Math.acos(Math.max(-1, Math.min(1, cosine)));
        const h = [r[1] * v[2] - r[2] * v[1], r[2] * v[0] - r[0] * v[2], r[0] * v[1] - r[1] * v[0]];
        const hSize = Math.hypot(h[0], h[1], h[2]) || 1;
        const n = h.map((x) => x / hSize);
        const cos = Math.cos(phi);
        const sin = Math.sin(phi);
        const scale = raised / d;
        const nr = [n[1] * r[2] - n[2] * r[1], n[2] * r[0] - n[0] * r[2], n[0] * r[1] - n[1] * r[0]];
        const nv = [n[1] * v[2] - n[2] * v[1], n[2] * v[0] - n[0] * v[2], n[0] * v[1] - n[1] * v[0]];
        for (let k = 0; k < 3; k++) {
            outP[k] = c[k] + scale * (r[k] * cos + nr[k] * sin);
            outV[k] = cv[k] + scale * (v[k] * cos + nv[k] * sin);
        }
    };
}

/**
 * The RCS leg's velocity about a host, as velocity-to-be-gained: drift along the goal's orbit by a small change of
 * radius (Clohessy and Wiltshire 1960). Relative to the goal, a ship whose guiding centre is a radius offset x_c below
 * drifts ahead at 1.5·n·x_c, and its tangential speed sets that centre: x_c = 4x + 2·v_t/n. So the law sets the
 * tangential speed for the wanted centre (a tangential push, the cheap way to change an orbit), leaves the radial swing
 * about it to the orbit's own motion, and damps that swing gently. It follows the goal's own radius and turning, so an eccentric moon costs nothing to follow.
 * The closing speed along the orbit is at most APPROACH_SPEED and gentle near the end. Returns the wanted velocity,
 * the radius offset as a share and the angle the goal leads by.
 * @param {Game} game
 * @param {number} host
 * @param {Track} goal
 * @param {number} response the time the caller closes velocity errors over, s
 * @param {boolean} [through] keep the drift going all the way, leaving a zone rather than stopping at a point
 */
export function phasingVelocity(game, host, goal, response, through = false) {
    const centre = game.states[host];
    const g = [0, 0, 0];
    const gv = [0, 0, 0];
    goal(game.time, g, gv);
    const rg = g.map((x, k) => x - centre.position[k]);
    const vg = gv.map((x, k) => x - centre.velocity[k]);
    const r = game.ship.position.map((x, k) => x - centre.position[k]);
    const h = cross(rg, vg);
    const hSize = Math.hypot(h[0], h[1], h[2]);
    const plane = h.map((x) => x / hSize);
    const goalRadius = Math.hypot(rg[0], rg[1], rg[2]);
    const turning = hSize / (goalRadius * goalRadius);
    const climbing = dot(rg, vg) / goalRadius;
    const height = dot(r, plane);
    const inPlane = r.map((x, k) => x - height * plane[k]);
    const radius = Math.hypot(inPlane[0], inPlane[1], inPlane[2]);
    const out = inPlane.map((x) => x / radius);
    const ahead = cross(plane, out);
    const theta = Math.atan2(dot(cross(inPlane, rg), plane), dot(inPlane, rg));
    // Offsets count from the radius a free orbit turning at the goal's rate would have: a moon's L-point turns with
    // the moon a Hill radius off its orbit, and measured from there the drift would stall on one side.
    const keplerRadius = Math.cbrt(game.bodies[host].mu / (turning * turning));
    const n = turning;
    const along = Math.abs(theta) * goalRadius;
    // The drift answers a change of centre only over an orbit or so: closing faster than that would ring.
    const closing = through ? APPROACH_SPEED : Math.min(APPROACH_SPEED, along / Math.max(PHASE_TIME, PHASE_RATES / n));
    // Lagging, drop lower and gain; leading, rise and fall back: the offset for a drift of v is −(2/3)·v/n.
    const centreOffset = -(Math.sign(theta) * (2 / 3) * closing) / n;
    const x = radius - keplerRadius;
    // The swing's own radial speed is natural motion: only a small share of it is taken out each response time.
    const swing =
        dot(
            game.ship.velocity.map((v, k) => v - centre.velocity[k]),
            out,
        ) - climbing;
    const radial = climbing + swing * (1 - SWING_DAMPING * n * response);
    const tangential = radius * turning + (n * (centreOffset - 4 * x)) / 2;
    return {
        wanted: [0, 1, 2].map((k) => centre.velocity[k] + out[k] * radial + ahead[k] * tangential - (height / PLANE_TIME) * plane[k]),
        error: Math.abs(x) / goalRadius,
        theta,
    };
}

/**
 * The hop that ends the RCS leg about a host: the Clohessy–Wiltshire two-impulse transfer (Clohessy and Wiltshire
 * 1960) from where the ship is, relative to the goal, to the goal at the arrival time, re-solved each step as
 * velocity-to-be-gained. In the goal's local frame (x out, y along, z across, n its turning rate, τ = n·t_go):
 *   [x; y](t) = Φrr·[x0; y0] + Φrv·[ẋ0; ẏ0], Φrr = [[4 − 3c, 0], [6(s − τ), 1]],
 *   Φrv = [[s, 2(1 − c)], [−2(1 − c), 4s − 3τ]] / n,
 * and the starting velocity that ends at the goal is −Φrv⁻¹·Φrr·[x0; y0]. Φrv is regular for τ between 0 and 2π, and
 * the hop is never longer than half an orbit. Across the plane the ship closes in a straight line. Returns the wanted
 * velocity.
 * @param {Game} game
 * @param {Track} goal
 * @param {number} tgo time to go, s
 * @param {number} host the body the goal circles
 * @returns {Vec3}
 */
export function hopVelocity(game, goal, tgo, host) {
    const centre = game.states[host];
    const g = [0, 0, 0];
    const gv = [0, 0, 0];
    goal(game.time, g, gv);
    const rg = g.map((x, k) => x - centre.position[k]);
    const vg = gv.map((x, k) => x - centre.velocity[k]);
    const h = cross(rg, vg);
    const hSize = Math.hypot(h[0], h[1], h[2]);
    const goalRadius = Math.hypot(rg[0], rg[1], rg[2]);
    const out = rg.map((x) => x / goalRadius);
    const plane = h.map((x) => x / hSize);
    const along = cross(plane, out);
    const n = hSize / (goalRadius * goalRadius);
    const rho = game.ship.position.map((x, k) => x - g[k]);
    const x = dot(rho, out);
    const y = dot(rho, along);
    const z = dot(rho, plane);
    const t = Math.max(tgo, 1);
    const tau = n * t;
    let vx = -x / t;
    let vy = -y / t;
    if (tau > HOP_STRAIGHT) {
        const s = Math.sin(tau);
        const c = Math.cos(tau);
        const a = s / n;
        const b = (2 * (1 - c)) / n;
        const d = (4 * s - 3 * tau) / n;
        const px = (4 - 3 * c) * x;
        const py = 6 * (s - tau) * x + y;
        const det = a * d + b * b;
        vx = -(d * px - b * py) / det;
        vy = -(b * px + a * py) / det;
    }
    const vz = -z / t;
    // The local frame turns at n: an inertial velocity is the frame's velocity plus n·(plane × ρ).
    const turn = cross(plane, rho).map((q) => q * n);
    return [0, 1, 2].map((k) => gv[k] + out[k] * vx + along[k] * vy + plane[k] * vz + turn[k]);
}

/**
 * Which of the two edge points on the target's orbit to use: ahead (1) or behind (-1), whichever is nearer the ship,
 * so the way in does not pass the target itself.
 * @param {Game} game
 * @param {TargetRef} ref
 */
export function edgeSide(game, ref) {
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    edgeTrack(game, ref, [1, 0, 0])(game.time, p, v);
    const ahead = distance(p, game.ship.position);
    edgeTrack(game, ref, [-1, 0, 0])(game.time, p, v);
    return ahead <= distance(p, game.ship.position) ? 1 : -1;
}

/**
 * @param {ArrayLike<number>} a
 * @param {ArrayLike<number>} b
 */
function dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * @param {ArrayLike<number>} a
 * @param {ArrayLike<number>} b
 * @returns {Vec3}
 */
function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/**
 * @param {ArrayLike<number>} a
 * @param {ArrayLike<number>} b
 */
function distance(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}
