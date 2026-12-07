// The autoland: a guided descent onto the surface under the ship, standing on the drive for touchdown.

import {feetAltitude, spinVector, surfaceVelocity} from './contact.js';
import {lethalExhaust} from './drives.js';
import {smallBodyNear} from './gravity.js';
import {rotate, rotateInverse} from './math/quat.js';
import {driveAcceleration} from './noburn.js';
import {unit} from './pilot.js';
import {rcsAcceleration} from './ship.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').Autopilot} Autopilot
 * @typedef {import('../types.js').Vec3} Vec3
 * @typedef {import('../types.js').HoldMode} HoldMode
 */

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

/** The final descent also waits until the ship stands within this of the local slope, as a cosine (about 5°). */
const TOUCHDOWN_TILT = Math.cos((5 * Math.PI) / 180);

/** Sideways drift under this, m/s, is left alone rather than chased with RCS. */
const DRIFT_DEADBAND = 0.05;

/** The gear comes down below this height, m. */
const GEAR_HEIGHT = 3000;

/** A torch lands only where the surface pulls with under this share of its RCS acceleration: its drive may not burn
 * there, and RCS alone must stop the fall with margin to steer. */
const RCS_LANDING_SHARE = 0.5;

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
    const body = game.bodies[c];
    const reason = lethalExhaust(game.ship.classId) ? torchCannotLand(body, rcsAcceleration(game.ship)) : null;
    if (reason) {
        pilot.status = `The torch cannot land on ${body.name}: ${reason}`;
        return;
    }
    pilot.mode = 'landing';
    pilot.status = `Landing on ${game.bodies[c].name}`;
}

/**
 * Why a torch cannot land on a body, or null if it can: its drive may not burn near the surface, so RCS must hold it up
 * there; and a moon circles its planet so fast that the RCS legs down to its surface and back cost more than the
 * torch carries (docs/physics.md, The torch's no-burn zone).
 * @param {import('../types.js').BodyDef} body
 * @param {number} rcs the RCS acceleration, m/s²
 * @returns {string | null}
 */
export function torchCannotLand(body, rcs) {
    if (body.kind === 'moon') {
        return 'the RCS legs to and from a moon cost more than it carries';
    }
    const pull = body.mu / body.radius ** 2;
    return pull > RCS_LANDING_SHARE * rcs ? `RCS cannot hold it against ${(pull * 1000).toFixed(0)} mm/s² of gravity` : null;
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
    // Near the ground, hold height until the drift is trimmed out and the ship stands on the slope: touching down
    // sliding or tilted topples it. A long hull swings its feet across the ground as it turns, so the slope moves too.
    const nose = rotate([0, 0, 0], ship.attitude, [0, 0, 1]);
    const upright = nose[0] * slope[0] + nose[1] * slope[1] + nose[2] * slope[2] > TOUCHDOWN_TILT;
    const hold = final && (driftSpeed > TOUCHDOWN_DRIFT || !upright);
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
    const drive = driveAcceleration(game);
    const total = [0, 1, 2].map((k) => normal[k] * up + across[k] + centripetal[k]);
    // High up the nose follows the whole command; close in it stands on the local vertical for touchdown. Either way
    // the drive gives the part of the command along the nose, which is far cheaper than RCS, and RCS the rest.
    const size = Math.hypot(total[0], total[1], total[2]);
    pilot.burn = final ? slope : size === 0 ? normal : total.map((x) => x / size);
    ship.hold = 'burn';
    const along = Math.max(0, nose[0] * total[0] + nose[1] * total[1] + nose[2] * total[2]);
    ship.throttle = drive > 0 ? Math.min(1, along / drive) : 0;
    const wanted = total.map((x, k) => x - nose[k] * ship.throttle * drive);
    const local = rotateInverse([0, 0, 0], ship.attitude, wanted);
    pilot.status = `Landing on ${body.name}: ${height.toFixed(0)} m, sink ${(-sink).toFixed(2)} m/s`;
    return local.map((x) => (rcs > 0 ? Math.max(-1, Math.min(1, x / rcs)) : 0));
}
