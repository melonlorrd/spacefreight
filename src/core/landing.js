// The autoland: a guided descent onto the surface under the ship, standing on the drive for touchdown.

import {feetAltitude, spinVector, surfaceVelocity} from './contact.js';
import {lethalExhaust, RCS_EXHAUST, SHIP_CLASSES} from './drives.js';
import {smallBodyNear} from './gravity.js';
import {mulVec, mulVecTransposed} from './math/mat.js';
import {rotate, rotateInverse} from './math/quat.js';
import {driveAcceleration} from './noburn.js';
import {unit} from './pilot.js';
import {masconAcceleration, shapeModel, surfaceNormal} from './shapes.js';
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

/** On the drive, the landing site: once below this height, m, with the drift under this, m/s, the nearest ground no
 * steeper than this against the effective gravity (as a cosine, 10°) is searched for, in rings out to this angle
 * from the point below, rad. Much of a body as flat as Psyche or Eros slopes 20° to 40°, which topples a ship. */
const SITE_HEIGHT = 20_000;

const SITE_DRIFT = 10;

const SITE_FLAT = Math.cos((10 * Math.PI) / 180);

const SITE_REACH = (30 * Math.PI) / 180;

const SITE_RINGS = 60;

const SITE_SPOKES = 24;

/** Flying to the site: at most this fast, m/s; descending only once it is nearer than twice the height and this, m. */
const SITE_SPEED = 100;

const SITE_MARGIN = 200;

/** ...closing on it over at least this long, s, and holding still once within this, m. */
const SITE_APPROACH = 30;

const SITE_CLOSE = 50;

/** The chosen site per autopilot, as a unit direction in the body's frame, or null when none was found. */
const SITES = /** @type {WeakMap<import('../types.js').Autopilot, Vec3 | null>} */ (new WeakMap());

/** RCS flies the landing only if its Δv would hold the ship's weight for this multiple of the descent's time at the
 * RCS law's speed, plus this long, s: a tug's 3 t could not hold it over Chiron from orbit. Judged once, at the start. */
const RCS_ENDURANCE = 2;

const RCS_SETTLE = 600;

/** Landings whose RCS cannot afford them, per autopilot: flown on the drive throughout. */
const SHORT = /** @type {WeakMap<import('../types.js').Autopilot, boolean>} */ (new WeakMap());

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
    SHORT.delete(pilot);
    SITES.delete(pilot);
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
    if (finishLanding(game)) {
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
    const surface = surfaceVelocity(body, state, feet);
    const rel = ship.velocity.map((v, k) => v - surface[k]);
    const normal = unit(feet.map((x, k) => x - state.position[k]));
    const distance = Math.hypot(...ship.position.map((x, k) => x - state.position[k]));
    const final = height < FINAL_HEIGHT;
    const rcs = rcsAcceleration(ship);
    const drive = driveAcceleration(game);
    const w = spinVector(body, state);
    const r = ship.position.map((x, k) => x - state.position[k]);
    const wr = [w[1] * r[2] - w[2] * r[1], w[2] * r[0] - w[0] * r[2], w[0] * r[1] - w[1] * r[0]];
    // Holding station over turning ground means turning with it: feed forward the centripetal ω × (ω × r).
    const centripetal = [w[1] * wr[2] - w[2] * wr[1], w[2] * wr[0] - w[0] * wr[2], w[0] * wr[1] - w[1] * wr[0]];
    const gravity = body.mu / (distance * distance);
    const sink = rel[0] * normal[0] + rel[1] * normal[1] + rel[2] * normal[2];
    const drift = rel.map((v, k) => v - sink * normal[k]);
    const driftSpeed = Math.hypot(drift[0], drift[1], drift[2]);
    const drifting = driftSpeed > (STANDING.get(pilot) ? RCS_DRIFT_DONE : RCS_DRIFT);
    if (!SHORT.has(pilot)) {
        const mass = massOf(ship);
        const budget = RCS_EXHAUST * Math.log(mass / Math.max(1, mass - ship.rcsGas));
        SHORT.set(pilot, budget < RCS_ENDURANCE * gravity * (height / MAX_DESCENT + RCS_SETTLE));
    }
    const standing = drive > 0 && (onDrive(ship, gravity) || SHORT.get(pilot) === true || (!final && drifting));
    STANDING.set(pilot, standing);
    // Near the ground, hold height until the drift is trimmed out and the ship stands on the slope: touching down
    // sliding or tilted topples it. A long hull swings its feet across the ground as it turns, so the slope moves too.
    const nose = rotate([0, 0, 0], ship.attitude, [0, 0, 1]);
    const upright = nose[0] * slope[0] + nose[1] * slope[1] + nose[2] * slope[2] > TOUCHDOWN_TILT;
    ship.gear = ship.gear || height < GEAR_HEIGHT;
    const lateralResponse = final ? LATERAL_RESPONSE / 3 : LATERAL_RESPONSE;
    const across = driftSpeed < DRIFT_DEADBAND ? [0, 0, 0] : drift.map((v) => -v / lateralResponse);
    /** @type {Vec3} */
    let total;
    let wantedSink;
    if (!standing) {
        // A small rock: never descend faster than the RCS alone could stop in the height left, so braking never needs
        // a flip. High up the nose follows the whole command; close in it stands on the local vertical.
        const hold = final && (driftSpeed > TOUCHDOWN_DRIFT || !upright);
        // With no drive to fall back on (a torch in its no-burn zone), RCS brakes only with what it gives beyond the
        // pull: on Chiron that is three fifths of the torch's RCS, and leaving it out took the torch in at 13 m/s.
        const brakeable = Math.sqrt((drive > 0 ? rcs : Math.max(0, rcs - gravity)) * Math.max(0, height));
        // With no drive, a slow descent from orbit holds the ship's weight on RCS all the way down: a torch spent 60 t
        // of its 70 coming down 25 km over Chiron at 10 m/s. It may come down faster, braking in time.
        const fastest = drive > 0 ? MAX_DESCENT : MAX_DRIVE_DESCENT;
        wantedSink = hold ? 0 : -Math.min(fastest, LANDING_SPEED + DESCENT_GAIN * Math.max(0, height), LANDING_SPEED + brakeable);
        const up = Math.max(-rcs, gravity + (wantedSink - sink) / VERTICAL_RESPONSE);
        total = [0, 1, 2].map((k) => normal[k] * up + across[k] + centripetal[k]);
        const size = Math.hypot(total[0], total[1], total[2]);
        // With no drive the nose has nothing to aim: it stands on the vertical, for every swing costs RCS.
        pilot.burn = final ? slope : drive <= 0 || size === 0 ? normal : total.map((x) => x / size);
    } else {
        // Gravity beyond what RCS can hold (Ceres): the ship stands on its drive, tilted at most 30° to null the drift,
        // and brakes down on the drive. Drift beyond what is allowed at this height slows the descent and may take a
        // share of the drive, smoothly as it grows: from orbit that is the braking burn, flown at a held height. A
        // switch between the two would swing the nose to and fro.
        // Fly to a site flat enough to stand on, chosen once the drift is mostly killed, then descend onto it.
        // Only where gravity puts the ship on its drive (Psyche): on a body whose pull RCS can hold, the drive is only
        // killing drift, and a site across Hektor's lobes took ships out of reach.
        if (!SITES.has(pilot) && height < SITE_HEIGHT && driftSpeed < SITE_DRIFT) {
            SITES.set(pilot, onDrive(ship, gravity) ? flatSite(game, c) : null);
        }
        const site = SITES.get(pilot);
        let toSite = [0, 0, 0];
        if (site) {
            const model = shapeModel(/** @type {import('../types.js').Shape} */ (body.look.shape));
            const spot = mulVec([0, 0, 0], state.axes, site).map((x, k) => state.position[k] + x * model.radiusAt(site));
            const offset = spot.map((x, k) => x - ship.position[k]);
            const along = offset[0] * normal[0] + offset[1] * normal[1] + offset[2] * normal[2];
            toSite = offset.map((x, k) => x - along * normal[k]);
        }
        const siteDistance = Math.hypot(toSite[0], toSite[1], toSite[2]);
        // Braked by the tilted drive in what is left: v = √(a·d), a = tan 30° · g.
        // Closing in proportion to the distance, and not at all over the last few tens of metres, so the ship is still
        // over the site when it touches down.
        const siteSpeed = Math.min(SITE_SPEED, Math.sqrt(Math.tan(MAX_TILT) * gravity * siteDistance), siteDistance / SITE_APPROACH);
        const wantedDrift = siteDistance > SITE_CLOSE ? toSite.map((x) => (x / siteDistance) * siteSpeed) : [0, 0, 0];
        const driftError = drift.map((v, k) => v - wantedDrift[k]);
        const errorSpeed = Math.hypot(driftError[0], driftError[1], driftError[2]);
        const allowed = final ? TOUCHDOWN_DRIFT : Math.max(DRIVE_DRIFT, DRIVE_DRIFT_PER_METRE * height);
        const excess = final ? (errorSpeed > allowed ? 1 : 0) : Math.min(1, Math.max(0, errorSpeed / allowed - 1));
        const hold = excess >= 1 || siteDistance > 2 * height + SITE_MARGIN || (final && driftSpeed > TOUCHDOWN_DRIFT);
        const brake = drive * Math.cos(MAX_TILT) - gravity;
        const brakeable = Math.sqrt(Math.max(0, brake) * Math.max(0, height));
        const descent = Math.min(MAX_DRIVE_DESCENT, LANDING_SPEED + DESCENT_GAIN * Math.max(0, height), LANDING_SPEED + brakeable);
        wantedSink = hold ? 0 : -descent * (1 - excess);
        const up = Math.max(0, gravity + (wantedSink - sink) / VERTICAL_RESPONSE);
        // The drift loop holds the turn with the ground: a centripetal feed-forward on top of it measured worse.
        const side = errorSpeed < DRIFT_DEADBAND ? [0, 0, 0] : driftError.map((v) => -v / lateralResponse);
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
        // It stays standing against gravity to the touchdown: turning onto a steep slope's normal close in took the
        // nose off the drive's aim, the drive cut out, and the ship fell the last metres.
        pilot.burn = aim.map((x) => x / size);
    }
    pilot.tgo = Math.max(1, height / Math.max(LANDING_SPEED, -wantedSink));
    // The drive gives the part of the command along the nose, which is far cheaper than RCS, and RCS the rest.
    ship.hold = 'burn';
    const along = Math.max(0, nose[0] * total[0] + nose[1] * total[1] + nose[2] * total[2]);
    const aligned = !standing || nose[0] * pilot.burn[0] + nose[1] * pilot.burn[1] + nose[2] * pilot.burn[2] > DRIVE_ALIGNMENT;
    ship.throttle = drive > 0 && aligned ? Math.min(1, along / drive) : 0;
    // On the drive, the tilted drive trims the drift and RCS keeps its gas for turning the hull, but for the fine trim
    // close in: what is left over goes on RCS only if RCS can give it. Firing flat out at a larger leftover emptied a
    // tug's RCS in minutes, and with no gas to turn on it fell; high up, hours of leftovers did the same.
    const rest = total.map((x, k) => x - nose[k] * ship.throttle * drive);
    const wanted = standing && !final ? [0, 0, 0] : rest;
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

/**
 * The nearest point of the surface flat enough to stand on, searched in rings out from the point below: its slope
 * against the effective gravity there (the mascons' pull less the spin's centripetal) at most SITE_FLAT. A unit
 * direction in the body's frame, or null if there is none within reach.
 * @param {Game} game
 * @param {number} c
 * @returns {Vec3 | null}
 */
function flatSite(game, c) {
    const body = game.bodies[c];
    const state = game.states[c];
    const shape = /** @type {import('../types.js').Shape} */ (body.look.shape);
    const model = shapeModel(shape);
    const centre = mulVecTransposed(
        [0, 0, 0],
        state.axes,
        game.ship.position.map((x, k) => x - state.position[k]),
    );
    const d0 = unit(centre);
    const spin = mulVecTransposed([0, 0, 0], state.axes, spinVector(body, state));
    // Two directions square to d0, to step round it.
    const helper = Math.abs(d0[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const e1 = unit(cross(d0, helper));
    const e2 = cross(d0, e1);
    const pull = [0, 0, 0];
    for (let ring = 0; ring <= SITE_RINGS; ring++) {
        const angle = (SITE_REACH * ring) / SITE_RINGS;
        for (let spoke = 0; spoke < (ring === 0 ? 1 : SITE_SPOKES); spoke++) {
            const around = (2 * Math.PI * spoke) / SITE_SPOKES;
            const d = unit(d0.map((x, k) => x * Math.cos(angle) + Math.sin(angle) * (e1[k] * Math.cos(around) + e2[k] * Math.sin(around))));
            const p = d.map((x) => x * model.radiusAt(d));
            masconAcceleration(shape, body.mu, p, pull);
            const wp = cross(spin, p);
            const effective = pull.map((x, k) => x - cross(spin, wp)[k]);
            const n = surfaceNormal(shape, d);
            const size = Math.hypot(effective[0], effective[1], effective[2]);
            if (size > 0 && -(n[0] * effective[0] + n[1] * effective[1] + n[2] * effective[2]) / size >= SITE_FLAT) {
                // Flat enough where it is: no site to fly to.
                return ring === 0 ? null : d;
            }
        }
    }
    return null;
}

/**
 * @param {Vec3} a
 * @param {Vec3} b
 * @returns {Vec3}
 */
function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/**
 * Ends an autoland that has touched down, and says so. Called before the frame's keys act too, so a key pressed
 * straight after touchdown is logged after it. Returns whether it did.
 * @param {Game} game
 */
export function finishLanding(game) {
    const pilot = game.autopilot;
    const ship = game.ship;
    if (pilot.mode !== 'landing' || !ship.landed) {
        return false;
    }
    pilot.mode = 'off';
    pilot.status = `Down on ${game.bodies[ship.landed.body].name}`;
    game.events.push(pilot.status);
    ship.hold = 'kill';
    ship.throttle = 0;
    return true;
}
