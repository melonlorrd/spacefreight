// Moving the ship: attitude, then translation relative to its dominant body, either integrated with every body's
// pull and the drive, or on rails as an exact two-body conic when coasting under high warp.
//
// The ship is integrated relative to a central body c, with every other body j acting as a third body:
//   a = -mu_c r / |r|^3 + J2_c + sum_j mu_j [ (r_j - r_ship) / |r_j - r_ship|^3 - (r_j - r_c) / |r_j - r_c|^3 ]
// (Vallado, "Fundamentals of Astrodynamics", section 8.6.3). This keeps the ship consistent with the on-rails
// planets: a pull that moves the ship and its planet alike has no effect on the orbit between them.

import {advanceAttitude, controlTorque} from './attitude.js';
import {feetAltitude, judgeTouchdown, ride, settle} from './contact.js';
import {RCS_EXHAUST, SHIP_CLASSES} from './drives.js';
import {createStates, treeOf, updateStates} from './ephemeris.js';
import {accelerationAt, bodyContaining, dominantBody, effectiveMu, smallBodyNear, sphereOfInfluence} from './gravity.js';
import {integrate} from './integrator.js';
import {elementsFromState, propagate} from './kepler.js';
import {between, rotate, rotateInverse} from './math/quat.js';
import {availableThrust, massOf, rcsAcceleration} from './ship.js';

/**
 * @typedef {import('../types.js').BodyDef} BodyDef
 * @typedef {import('../types.js').BodyState} BodyState
 * @typedef {import('../types.js').Ship} Ship
 * @typedef {import('../types.js').Vec3} Vec3
 */

/**
 * Allowed local error per step: 10 µm in position, 10 nm/s in velocity, 1 g in mass. This is tight enough that a
 * coasting orbit keeps its energy to 1e-9 over 100 orbits.
 */
const TOLERANCE = Float64Array.of(1e-5, 1e-5, 1e-5, 1e-8, 1e-8, 1e-8, 1e-3);
const MAX_STEPS = 20_000;
/** On rails, a chunk covers at most this fraction of an orbit, so a change of dominant body is noticed in time. */
const RAILS_ORBIT_FRACTION = 1 / 64;

/**
 * Moves the ship from t over dt. command is the pilot's rotation stick and aim an inertial direction for the nose to
 * hold, or null. With rails set the ship coasts on an exact conic about its dominant body, ignoring other bodies'
 * pull. With holdAttitude (high warp) the ship does not spin: it points straight at its aim, if any.
 * Returns the index of the body it hit, or -1.
 * @param {BodyDef[]} bodies
 * @param {BodyState[]} states states at t, with axes
 * @param {Ship} ship
 * @param {number} t
 * @param {number} dt
 * @param {{command: Vec3, rails: boolean, holdAttitude: boolean, aim?: Vec3 | null, translate?: Vec3}} options
 */
export function advanceShip(bodies, states, ship, t, dt, {command, rails, holdAttitude, aim = null, translate = [0, 0, 0]}) {
    if (ship.crashed || dt <= 0) {
        return -1;
    }
    const push = translationAcceleration(ship, translate, dt);
    if (ship.landed) {
        if (!liftsOff(bodies, states, ship, push)) {
            const later = updateStates(bodies, t + dt, createStates(bodies));
            ride(bodies[ship.landed.body], later[ship.landed.body], ship);
            return -1;
        }
        ship.landed = null;
        ship.anchored = false;
    }
    steer(ship, command, aim, holdAttitude, dt);
    const central = dominantBody(bodies, states, ship.position);
    const thrusting = (ship.throttle > 0 && availableThrust(ship) > 0) || push.some((x) => x !== 0);
    if (rails && !thrusting) {
        coastOnRails(bodies, ship, central, t, dt);
    } else {
        integrateRelative(bodies, states, ship, central, t, dt, push);
    }
    const scratch = updateStates(bodies, t + dt, createStates(bodies));
    const near = smallBodyNear(bodies, scratch, ship.position);
    if (near >= 0 && touchesDown(bodies, scratch, ship, near)) {
        return ship.crashed ? near : -1;
    }
    const hit = bodyContaining(bodies, scratch, ship.position);
    if (hit >= 0) {
        ship.crashed = `Impact on ${bodies[hit].name}`;
        ship.throttle = 0;
        ship.omega.fill(0);
        ship.velocity = [...scratch[hit].velocity];
    }
    return hit;
}

/**
 * If the ship's legs have reached a small body's surface this step: a landing settles it there, a wreck loses it.
 * Returns whether there was contact.
 * @param {BodyDef[]} bodies
 * @param {BodyState[]} states at the end of the step
 * @param {Ship} ship
 * @param {number} c the small body
 */
function touchesDown(bodies, states, ship, c) {
    const contact = feetAltitude(bodies[c], states[c], ship);
    if (contact.height > 0) {
        return false;
    }
    const verdict = judgeTouchdown(bodies[c], states[c], ship);
    if (!verdict.landed) {
        ship.crashed = verdict.reason;
        ship.throttle = 0;
        ship.omega.fill(0);
        ship.velocity = [...states[c].velocity];
        return true;
    }
    // Stand the ship on its legs: lift it out of the ground along the local vertical.
    for (let k = 0; k < 3; k++) {
        ship.position[k] -= contact.height * contact.normal[k];
    }
    settle(states[c], ship, c);
    return true;
}

/**
 * A landed ship leaves the surface when its drive and RCS push it up harder than the body pulls it down, unless it
 * is anchored.
 * @param {BodyDef[]} bodies
 * @param {BodyState[]} states
 * @param {Ship} ship
 * @param {Vec3} push RCS acceleration, inertial
 */
function liftsOff(bodies, states, ship, push) {
    if (ship.anchored || !ship.landed) {
        return false;
    }
    const index = ship.landed.body;
    const {normal} = feetAltitude(bodies[index], states[index], ship);
    const nose = rotate([0, 0, 0], ship.attitude, [0, 0, 1]);
    const drive = (availableThrust(ship) * ship.throttle) / massOf(ship);
    const up =
        drive * (nose[0] * normal[0] + nose[1] * normal[1] + nose[2] * normal[2]) +
        push[0] * normal[0] +
        push[1] * normal[1] +
        push[2] * normal[2];
    const pull = [0, 0, 0];
    accelerationAt(
        bodies,
        states,
        states.map((s) => s.axes),
        ship.position,
        pull,
    );
    const fromCentre = [0, 0, 0];
    accelerationAt(
        bodies,
        states,
        states.map((s) => s.axes),
        states[index].position,
        fromCentre,
    );
    const weight = -((pull[0] - fromCentre[0]) * normal[0] + (pull[1] - fromCentre[1]) * normal[1] + (pull[2] - fromCentre[2]) * normal[2]);
    return up > weight;
}

/**
 * The RCS translation command as an inertial acceleration, spending propellant for it.
 * @param {Ship} ship
 * @param {Vec3} translate -1 to 1 per body axis
 * @param {number} dt
 */
function translationAcceleration(ship, translate, dt) {
    const effort = Math.abs(translate[0]) + Math.abs(translate[1]) + Math.abs(translate[2]);
    const accel = rcsAcceleration(ship);
    ship.firing.translate = accel > 0 ? [...translate] : [0, 0, 0];
    if (effort === 0 || accel === 0) {
        return [0, 0, 0];
    }
    const cls = SHIP_CLASSES[ship.classId];
    ship.rcsGas = Math.max(0, ship.rcsGas - ((effort * 2 * cls.rcsForce) / RCS_EXHAUST) * dt);
    return rotate(
        [0, 0, 0],
        ship.attitude,
        translate.map((x) => x * accel),
    );
}

/**
 * Integrates the ship's state relative to body c with the drive and every other body's pull.
 * @param {BodyDef[]} bodies
 * @param {BodyState[]} states
 * @param {Ship} ship
 * @param {number} c
 * @param {number} t
 * @param {number} dt
 * @param {Vec3} [push] RCS translation acceleration, inertial
 */
function integrateRelative(bodies, states, ship, c, t, dt, push = [0, 0, 0]) {
    const frameAxes = states.map((s) => s.axes);
    const scratch = createStates(bodies);
    const direction = rotate([0, 0, 0], ship.attitude, [0, 0, 1]);
    // Bend: a drive throttles smoothly down to nothing; real engines have a floor of 10% or more (docs/physics.md,
    // Propulsion). It matters only for long pushes under the floor, such as hovering on the drive over Ceres.
    const thrust = availableThrust(ship) * ship.throttle;
    // Everything but reaction mass stays aboard; fusion fuel is under 4% of it and is drawn down after the step.
    const dryMass = ship.dryMass + ship.fusionFuel + ship.rcsGas + ship.cargoMass + ship.towMass;
    const flow = thrust / ship.exhaustVelocity;
    const absolute = [0, 0, 0];
    const onShip = [0, 0, 0];
    const onCentral = [0, 0, 0];
    const y = Float64Array.of(
        ship.position[0] - states[c].position[0],
        ship.position[1] - states[c].position[1],
        ship.position[2] - states[c].position[2],
        ship.velocity[0] - states[c].velocity[0],
        ship.velocity[1] - states[c].velocity[1],
        ship.velocity[2] - states[c].velocity[2],
        dryMass + ship.reactionMass,
    );
    /** @type {import('./integrator.js').Derivative} */
    const derivative = (time, s, out) => {
        updateStates(bodies, time, scratch, {axes: false, velocities: false});
        const centre = scratch[c].position;
        absolute[0] = centre[0] + s[0];
        absolute[1] = centre[1] + s[1];
        absolute[2] = centre[2] + s[2];
        accelerationAt(bodies, scratch, frameAxes, absolute, onShip);
        accelerationAt(bodies, scratch, frameAxes, centre, onCentral);
        const burning = thrust > 0 && s[6] > dryMass;
        const drive = burning ? thrust / s[6] : 0;
        out[0] = s[3];
        out[1] = s[4];
        out[2] = s[5];
        out[3] = onShip[0] - onCentral[0] + drive * direction[0] + push[0];
        out[4] = onShip[1] - onCentral[1] + drive * direction[1] + push[1];
        out[5] = onShip[2] - onCentral[2] + drive * direction[2] + push[2];
        out[6] = burning ? -flow : 0;
    };
    ship.step = integrate(derivative, t, y, dt, ship.step, {tolerance: TOLERANCE, maxStep: Math.max(dt, 1), maxSteps: MAX_STEPS});
    updateStates(bodies, t + dt, scratch, {axes: false});
    for (let k = 0; k < 3; k++) {
        ship.position[k] = scratch[c].position[k] + y[k];
        ship.velocity[k] = scratch[c].velocity[k] + y[k + 3];
    }
    const burned = ship.reactionMass - Math.max(0, y[6] - dryMass);
    ship.reactionMass = Math.max(0, y[6] - dryMass);
    const fuelEnergy = SHIP_CLASSES[ship.classId].fuelEnergy;
    if (fuelEnergy > 0 && burned > 0) {
        // The fuel that powered the jet: ½ v_e² of energy per kilogram of reaction mass expelled.
        ship.fusionFuel = Math.max(0, ship.fusionFuel - (0.5 * ship.exhaustVelocity ** 2 * burned) / fuelEnergy);
    }
    if (availableThrust(ship) === 0) {
        ship.throttle = 0;
    }
}

/**
 * Turns the ship for dt: the stick, then the hold, then SAS. RCS gas is spent in proportion to the torque used; an
 * empty tank or dead thrusters give no torque. At high warp the ship simply points at its aim (Bend: a slew that
 * takes under a minute fits inside one warped frame).
 * @param {Ship} ship
 * @param {Vec3} command
 * @param {Vec3 | null} aim
 * @param {boolean} holdAttitude
 * @param {number} dt
 */
function steer(ship, command, aim, holdAttitude, dt) {
    if (holdAttitude) {
        ship.firing.torque = [0, 0, 0];
        ship.omega.fill(0);
        if (aim) {
            const q = between([0, 0, 1], aim);
            for (let k = 0; k < 4; k++) {
                ship.attitude[k] = q[k];
            }
        }
        return;
    }
    const scale = ship.rcsGas > 0 ? ship.condition.rcs : 0;
    const rcs = ship.rcsTorque.map((x) => x * scale);
    const body = [0, 0, 0];
    let effort = 0;
    let samples = 0;
    const fired = [0, 0, 0];
    advanceAttitude(
        ship.attitude,
        ship.omega,
        ship.inertia,
        (w, q) => {
            const torque = controlTorque(command, w, ship.inertia, rcs, ship.sas, aim ? rotateInverse(body, q, aim) : null);
            effort += torque.reduce((sum, x, k) => sum + (rcs[k] > 0 ? Math.abs(x) / rcs[k] : 0), 0);
            for (let k = 0; k < 3; k++) {
                fired[k] += rcs[k] > 0 ? torque[k] / rcs[k] : 0;
            }
            samples++;
            return torque;
        },
        dt,
    );
    // Each axis couple fires two thrusters of the class's RCS force, for the average fraction of the step it fired.
    const cls = SHIP_CLASSES[ship.classId];
    const average = samples > 0 ? effort / samples : 0;
    // What the thrusters did this step, as a fraction of full torque per body axis: the HUD and the jets show it.
    ship.firing.torque = fired.map((x) => (samples > 0 ? x / samples : 0));
    ship.rcsGas = Math.max(0, ship.rcsGas - ((average * 2 * cls.rcsForce) / RCS_EXHAUST) * dt);
}

/**
 * Coasts on an exact two-body conic about the dominant body, in chunks short enough to notice when another body takes
 * over. Bend: other bodies' pull is ignored while on rails; warp drops to full integration before anything precise.
 * @param {BodyDef[]} bodies
 * @param {Ship} ship
 * @param {number} c
 * @param {number} t
 * @param {number} dt
 */
function coastOnRails(bodies, ship, c, t, dt) {
    const scratch = createStates(bodies);
    let central = c;
    let time = t;
    const end = t + dt;
    const r = [0, 0, 0];
    const v = [0, 0, 0];
    updateStates(bodies, time, scratch, {axes: false});
    while (time < end) {
        for (let k = 0; k < 3; k++) {
            r[k] = ship.position[k] - scratch[central].position[k];
            v[k] = ship.velocity[k] - scratch[central].velocity[k];
        }
        const mu = effectiveMu(bodies, scratch, central, ship.position);
        // A closed orbit well inside the sphere of influence and above the surface cannot change hands or hit
        // anything (warp limits stop impacts), so it goes in one exact step; anything else in short chunks.
        const contained = closedWithin(bodies, scratch, central, r, v, mu);
        const chunk = contained ? end - time : Math.min(end - time, railsChunk(r, v, mu));
        propagate(r, v, chunk, mu, r, v);
        time += chunk;
        updateStates(bodies, time, scratch, {axes: contained});
        for (let k = 0; k < 3; k++) {
            ship.position[k] = scratch[central].position[k] + r[k];
            ship.velocity[k] = scratch[central].velocity[k] + v[k];
        }
        if (contained) {
            return;
        }
        if (bodyContaining(bodies, updateStates(bodies, time, scratch), ship.position) >= 0) {
            return;
        }
        central = dominantBody(bodies, scratch, ship.position);
    }
}

/**
 * Whether an orbit about body c is closed, clear of its surface and stays inside 90% of its sphere of influence.
 * @param {BodyDef[]} bodies
 * @param {BodyState[]} states
 * @param {number} c
 * @param {Vec3} r
 * @param {Vec3} v
 * @param {number} mu
 */
function closedWithin(bodies, states, c, r, v, mu) {
    const orbit = elementsFromState(r, v, mu);
    if (orbit.e >= 1 || orbit.periapsis <= bodies[c].radius) {
        return false;
    }
    const parent = treeOf(bodies).parent[c];
    return parent < 0 || orbit.apoapsis < 0.9 * sphereOfInfluence(bodies, states, c, parent);
}

/**
 * How long one rails chunk may last: a fraction of the orbit, or for an escape the time to cross a tenth of the
 * current distance.
 * @param {Vec3} r
 * @param {Vec3} v
 * @param {number} mu
 */
function railsChunk(r, v, mu) {
    const rLen = Math.hypot(r[0], r[1], r[2]);
    const speed = Math.hypot(v[0], v[1], v[2]);
    const alpha = 2 / rLen - (speed * speed) / mu;
    const crossing = (0.1 * rLen) / Math.max(speed, 1e-3);
    if (alpha <= 0) {
        return crossing;
    }
    const period = 2 * Math.PI * Math.sqrt(1 / (mu * alpha ** 3));
    return Math.max(crossing, period * RAILS_ORBIT_FRACTION);
}
