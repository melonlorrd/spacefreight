// The autoland: a guided descent onto the surface under the ship, standing on the drive for touchdown.

import {feetAltitude, spinVector, surfaceVelocity} from './contact.js';
import {lethalExhaust, SHIP_CLASSES} from './drives.js';
import {smallBodyNear} from './gravity.js';
import {rotate, rotateInverse} from './math/quat.js';
import {driveAcceleration} from './noburn.js';
import {unit} from './pilot.js';
import {availableThrust, massOf, rcsAcceleration} from './ship.js';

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

/** Landing on the drive, frames stay under this, s: half the vertical loop's response, so a strong drive is not
 * stepped past it. */
const DRIVE_FRAME = VERTICAL_RESPONSE / 2;

/** Who may land: the stronger of drive (loaded) and RCS must give this multiple of the surface's pull. */
const LANDING_MARGIN = 1.5;

/** Where RCS cannot hold the ship against the pull with this margin, it lands standing on its drive: tilted at most
 * this far from the vertical, descending at most this fast, m/s, once the drift over the ground is under this, m/s. */
const RCS_HOLD_MARGIN = 1.5;

const MAX_TILT = (30 * Math.PI) / 180;

const MAX_DRIVE_DESCENT = 50;

const DRIVE_DRIFT = 2;

/** ...or this much per metre of height: high up a little drift is trimmed on the way down, not by stopping. */
const DRIVE_DRIFT_PER_METRE = 0.001;

/** Holding its height high up, the ship may put this share of the drive into killing its drift (from orbit, the
 * orbital speed), and fires the drive only with the nose within this of the command, as a cosine (15°). */
const DRIFT_BRAKE_SHARE = 0.5;

const DRIVE_ALIGNMENT = Math.cos((15 * Math.PI) / 180);

/** Drift over the ground beyond this, m/s, is killed on the drive even where RCS could hold the ship up: from orbit
 * about Eros or Hektor the orbital speed is tens of metres a second, which RCS alone takes so long to kill that the
 * ship drifted out of reach. */
const RCS_DRIFT = 5;

/** Once on the drive for drift, it stays there until the drift is under this, m/s: a switch back and forth between the
 * two ways of flying swings the nose, and the swings empty the RCS. */
const RCS_DRIFT_DONE = 1;

/** Which landings are flown on the drive just now, per autopilot, for the frame limit. */
const STANDING = /** @type {WeakMap<import('../types.js').Autopilot, boolean>} */ (new WeakMap());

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
    const ship = game.ship;
    const spare = Math.max(0, ship.kit.cargoCapacity - ship.cargoMass);
    const reason = cannotLand(body, ship.classId, availableThrust(ship) / (massOf(ship) + spare), rcsAcceleration(ship));
    if (reason) {
        pilot.status = `${lethalExhaust(ship.classId) ? 'The torch' : 'This ship'} cannot land on ${body.name}: ${reason}`;
        return;
    }
    pilot.mode = 'landing';
    STANDING.delete(pilot);
    pilot.status = `Landing on ${game.bodies[c].name}`;
}

/**
 * Why a ship cannot land on a body, or null if it can (docs/physics.md, Autoland): the stronger of its drive, loaded
 * for the lift-off, and its RCS must hold it up with margin; a torch has its own limits.
 * @param {import('../types.js').BodyDef} body
 * @param {import('../types.js').ShipClassId} classId
 * @param {number} drive the drive's acceleration with a full hold, m/s²
 * @param {number} rcs the RCS acceleration, m/s²
 * @returns {string | null}
 */
export function cannotLand(body, classId, drive, rcs) {
    if (lethalExhaust(classId)) {
        return torchCannotLand(body, rcs);
    }
    const pull = body.mu / body.radius ** 2;
    return Math.max(drive, rcs) < LANDING_MARGIN * pull
        ? `its drive, loaded, cannot hold it against ${(pull * 1000).toFixed(0)} mm/s² of gravity`
        : null;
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
    const rcs = rcsAcceleration(ship);
    const drive = driveAcceleration(game);
    // Near the ground, hold height until the drift is trimmed out and the ship stands on the slope: touching down
    // sliding or tilted topples it. A long hull swings its feet across the ground as it turns, so the slope moves too.
    const nose = rotate([0, 0, 0], ship.attitude, [0, 0, 1]);
    const upright = nose[0] * slope[0] + nose[1] * slope[1] + nose[2] * slope[2] > TOUCHDOWN_TILT;
    // Holding station over turning ground means turning with it: feed forward the centripetal ω × (ω × r).
    const w = spinVector(body, state);
    const r = ship.position.map((x, k) => x - state.position[k]);
    const wr = [w[1] * r[2] - w[2] * r[1], w[2] * r[0] - w[0] * r[2], w[0] * r[1] - w[1] * r[0]];
    const centripetal = [w[1] * wr[2] - w[2] * wr[1], w[2] * wr[0] - w[0] * wr[2], w[0] * wr[1] - w[1] * wr[0]];
    ship.gear = ship.gear || height < GEAR_HEIGHT;
    const lateralResponse = final ? LATERAL_RESPONSE / 3 : LATERAL_RESPONSE;
    const across = driftSpeed < DRIFT_DEADBAND ? [0, 0, 0] : drift.map((v) => -v / lateralResponse);
    /** @type {Vec3} */
    let total;
    let wantedSink;
    const drifting = driftSpeed > (STANDING.get(pilot) ? RCS_DRIFT_DONE : RCS_DRIFT);
    const standing = drive > 0 && (onDrive(ship, gravity) || (!final && drifting));
    STANDING.set(pilot, standing);
    if (!standing) {
        // A small rock: never descend faster than the RCS alone could stop in the height left, so braking never needs
        // a flip. High up the nose follows the whole command; close in it stands on the local vertical.
        const hold = final && (driftSpeed > TOUCHDOWN_DRIFT || !upright);
        const brakeable = Math.sqrt(rcs * Math.max(0, height));
        wantedSink = hold ? 0 : -Math.min(MAX_DESCENT, LANDING_SPEED + DESCENT_GAIN * Math.max(0, height), LANDING_SPEED + brakeable);
        const up = Math.max(-rcs, gravity + (wantedSink - sink) / VERTICAL_RESPONSE);
        total = [0, 1, 2].map((k) => normal[k] * up + across[k] + centripetal[k]);
        const size = Math.hypot(total[0], total[1], total[2]);
        pilot.burn = final ? slope : size === 0 ? normal : total.map((x) => x / size);
    } else {
        // Gravity beyond what RCS can hold (Ceres): the ship stands on its drive, tilted at most 30° to null the drift,
        // and brakes down on the drive. Drift beyond what is allowed at this height slows the descent and may take a
        // share of the drive, smoothly as it grows: from orbit that is the braking burn, flown at a held height. A
        // switch between the two would swing the nose to and fro.
        const allowed = final ? TOUCHDOWN_DRIFT : Math.max(DRIVE_DRIFT, DRIVE_DRIFT_PER_METRE * height);
        const excess = final ? (driftSpeed > allowed ? 1 : 0) : Math.min(1, Math.max(0, driftSpeed / allowed - 1));
        const hold = excess >= 1 || (final && !upright);
        const brake = drive * Math.cos(MAX_TILT) - gravity;
        const brakeable = Math.sqrt(Math.max(0, brake) * Math.max(0, height));
        const descent = Math.min(MAX_DRIVE_DESCENT, LANDING_SPEED + DESCENT_GAIN * Math.max(0, height), LANDING_SPEED + brakeable);
        wantedSink = hold ? 0 : -descent * (1 - excess);
        const up = Math.max(0, gravity + (wantedSink - sink) / VERTICAL_RESPONSE);
        const side = across.map((x, k) => x + centripetal[k]);
        const sideSize = Math.hypot(side[0], side[1], side[2]);
        // Descending, the tilt is limited so the drive keeps its braking; holding height high up, the drift (from
        // orbit, the orbital speed) may take a good share of the drive.
        const most = Math.max(Math.tan(MAX_TILT) * up, final ? 0 : excess * DRIFT_BRAKE_SHARE * drive);
        const scale = sideSize > most ? most / sideSize : 1;
        total = [0, 1, 2].map((k) => normal[k] * up + side[k] * scale);
        // The nose aims with at least gravity's worth of up in it: the vertical command swings through zero as the
        // height is held, and a nose that followed it would swing the hull to and fro on RCS.
        const aim = [0, 1, 2].map((k) => normal[k] * Math.max(up, gravity) + side[k] * scale);
        const size = Math.hypot(aim[0], aim[1], aim[2]);
        // Close in it stands on the slope once the drift is trimmed; until then the tilted drive trims it, for RCS may
        // be too weak, or spent.
        pilot.burn = final && driftSpeed <= TOUCHDOWN_DRIFT ? slope : aim.map((x) => x / size);
    }
    pilot.tgo = Math.max(1, height / Math.max(LANDING_SPEED, -wantedSink));
    // The drive gives the part of the command along the nose, which is far cheaper than RCS, and RCS the rest.
    ship.hold = 'burn';
    const along = Math.max(0, nose[0] * total[0] + nose[1] * total[1] + nose[2] * total[2]);
    const aligned = !standing || nose[0] * pilot.burn[0] + nose[1] * pilot.burn[1] + nose[2] * pilot.burn[2] > DRIVE_ALIGNMENT;
    ship.throttle = drive > 0 && aligned ? Math.min(1, along / drive) : 0;
    // On the drive, RCS keeps its gas for turning the hull until the last trim: hours of residual translation would
    // empty it, and with no gas to turn on, the hull tumbles.
    const wanted = standing && !final ? [0, 0, 0] : total.map((x, k) => x - nose[k] * ship.throttle * drive);
    const local = rotateInverse([0, 0, 0], ship.attitude, wanted);
    pilot.status = `Landing on ${body.name}: ${height.toFixed(0)} m, sink ${(-sink).toFixed(2)} m/s`;
    return local.map((x) => (rcs > 0 ? Math.max(-1, Math.min(1, x / rcs)) : 0));
}

/**
 * The longest frame the landing allows: a share of the time to go, and on the drive under half the vertical loop's
 * response.
 * @param {Game} game
 */
export function landingFrameLimit(game) {
    const limit = Math.max(0.05, game.autopilot.tgo / 60);
    return STANDING.get(game.autopilot) ? Math.min(limit, DRIVE_FRAME) : limit;
}

/**
 * Whether the pull is beyond what the RCS thrusters can hold with margin, so the ship lands standing on its drive.
 * Judged on the thrusters, not the gas left: a ship that empties its RCS in the last metres keeps its way of landing.
 * @param {import('../types.js').Ship} ship
 * @param {number} gravity m/s²
 */
function onDrive(ship, gravity) {
    const thrusters = (2 * SHIP_CLASSES[ship.classId].rcsForce * ship.condition.rcs) / massOf(ship);
    return thrusters < RCS_HOLD_MARGIN * gravity;
}
