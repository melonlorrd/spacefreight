// The player's ship: built from its class, placed on a parking orbit, and its mass and drive figures.

import {COUCH_TOLERANCE} from './crew.js';
import {cylinderInertia, jetPowerOf, lethalExhaust, NO_BURN_RANGE, PD_ROUNDS, rocketDeltaV, SHIP_CLASSES, WEAPONS} from './drives.js';
import {effectiveMu} from './gravity.js';
import {between} from './math/quat.js';
import {G0, KM, SECONDS_PER_DAY} from './units.js';

/**
 * @typedef {import('../types.js').Ship} Ship
 * @typedef {import('../types.js').ShipClassId} ShipClassId
 * @typedef {import('../types.js').BodyDef} BodyDef
 * @typedef {import('../types.js').BodyState} BodyState
 */

/** Parking orbit height above the equator. */
export const PARKING_ALTITUDE = 400 * KM;
/** A torch parks this far above its no-burn zone, where its drive may light. */
const TORCH_PARKING_MARGIN = 100 * KM;
/** A ship starts at the temperature of a hull in sunlight at 1 AU, K. */
const START_TEMPERATURE = 290;

/**
 * A full, new ship of a class on a circular prograde orbit over body's equator, nose along the velocity: at the
 * parking altitude, or for a torch just above its no-burn zone.
 * @param {BodyDef[]} bodies
 * @param {BodyState[]} states
 * @param {number} home index of the body to orbit
 * @param {ShipClassId} [classId]
 * @returns {Ship}
 */
export function createShip(bodies, states, home, classId = 'torch') {
    const cls = SHIP_CLASSES[classId];
    if (!cls) {
        throw new Error(`unknown ship class "${classId}"`);
    }
    const body = bodies[home];
    const state = states[home];
    const r = body.radius + (lethalExhaust(classId) ? NO_BURN_RANGE + TORCH_PARKING_MARGIN : PARKING_ALTITUDE);
    const axes = state.axes;
    const x = [axes[0], axes[1], axes[2]];
    const y = [axes[3], axes[4], axes[5]];
    const position = state.position.map((p, k) => p + r * x[k]);
    const speed = Math.sqrt(effectiveMu(bodies, states, home, position) / r);
    const velocity = state.velocity.map((v, k) => v + speed * y[k]);
    const mass = cls.dryMass + cls.reactionMass + cls.fusionFuel + cls.rcsGas;
    // RCS quads sit near both ends for pitch and yaw, and at the hull radius for roll.
    const lever = cls.length / 2;
    return {
        classId,
        position,
        velocity,
        attitude: between([0, 0, 1], y),
        omega: [0, 0, 0],
        firing: {torque: [0, 0, 0], translate: [0, 0, 0]},
        weapons: {missiles: WEAPONS[classId].missiles, slugs: WEAPONS[classId].slugs, rounds: PD_ROUNDS},
        dryMass: cls.dryMass,
        reactionMass: cls.reactionMass,
        fusionFuel: cls.fusionFuel,
        rcsGas: cls.rcsGas,
        cargoMass: 0,
        towMass: 0,
        cargo: {water: 0, 'nickel-iron': 0, pgm: 0, freight: 0},
        kit: {
            reactionCapacity: cls.reactionMass,
            cargoCapacity: cls.cargoCapacity,
            radiatorScale: 1,
            couch: COUCH_TOLERANCE,
            drill: 1,
            sensor: 1,
        },
        upgrades: [],
        docked: null,
        thrust: cls.thrust,
        exhaustVelocity: cls.exhaustVelocity,
        throttle: 0,
        sas: true,
        hold: 'kill',
        inertia: cylinderInertia(mass, cls.length, cls.radius),
        rcsTorque: [2 * cls.rcsForce * lever, 2 * cls.rcsForce * lever, 2 * cls.rcsForce * cls.radius],
        length: cls.length,
        radius: cls.radius,
        hullTemperature: START_TEMPERATURE,
        radiators: false,
        strain: 0,
        blackout: false,
        lifeSupport: cls.lifeSupportDays * SECONDS_PER_DAY,
        condition: {drive: 1, rcs: 1, radiators: 1, sensors: 1, gear: 1, hull: 1, rig: 1},
        step: 1,
        crashed: null,
        gear: false,
        anchored: false,
        landed: null,
    };
}

/**
 * Everything the drive pushes: dry mass, propellants, cargo and anything in tow.
 * @param {Ship} ship
 */
export function massOf(ship) {
    return ship.dryMass + ship.reactionMass + ship.fusionFuel + ship.rcsGas + ship.cargoMass + ship.towMass;
}

/**
 * The thrust the drive can make now: its rating, worn by damage, and nothing without fuel.
 * @param {Ship} ship
 */
export function availableThrust(ship) {
    const cls = SHIP_CLASSES[ship.classId];
    if (ship.reactionMass <= 0 || (cls.fuelEnergy > 0 && ship.fusionFuel <= 0)) {
        return 0;
    }
    return ship.thrust * ship.condition.drive;
}

/**
 * Δv left in the tanks: v_e ln(m / m_empty), with everything but reaction mass kept aboard.
 * @param {Ship} ship
 */
export function deltaV(ship) {
    const m = massOf(ship);
    return rocketDeltaV(ship.exhaustVelocity, m, m - ship.reactionMass);
}

/**
 * Current acceleration from the drive, m/s^2.
 * @param {Ship} ship
 */
export function thrustAcceleration(ship) {
    return (availableThrust(ship) * ship.throttle) / massOf(ship);
}

/**
 * Current acceleration from the drive, in g.
 * @param {Ship} ship
 */
export function thrustG(ship) {
    return thrustAcceleration(ship) / G0;
}

/**
 * Jet power at the current throttle: P = F v_e / 2.
 * @param {Ship} ship
 */
export function jetPower(ship) {
    return jetPowerOf(availableThrust(ship) * ship.throttle, ship.exhaustVelocity);
}

/**
 * Most acceleration the drive can give now, m/s^2.
 * @param {Ship} ship
 */
export function maxAcceleration(ship) {
    return availableThrust(ship) / massOf(ship);
}

/**
 * Acceleration the RCS can give along one axis, m/s^2: two thrusters of the class's force, worn by damage, and
 * nothing with empty tanks.
 * @param {Ship} ship
 */
export function rcsAcceleration(ship) {
    if (ship.rcsGas <= 0) {
        return 0;
    }
    return (2 * SHIP_CLASSES[ship.classId].rcsForce * ship.condition.rcs) / massOf(ship);
}
