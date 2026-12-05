// The crew under sustained acceleration: strain builds above what a crash couch makes bearable, recovers below 1 g.
//
// Bend (docs/physics.md): a gameplay model shaped by NASA-STD-3001's sustained +Gx limits, not a medical simulation.

import {G0} from './units.js';

/** Sustained eyeballs-in load a crash couch makes bearable indefinitely, in g. */
export const COUCH_TOLERANCE = 2.5;
/** Strain per hour per g² above the tolerance. */
const STRAIN_RATE = 1;
/** Strain recovered per hour below 1 g. */
const RECOVERY_RATE = 0.6;
/** The pilot blacks out at this strain and comes round below the second value. */
export const BLACKOUT_STRAIN = 1;
const WAKE_STRAIN = 0.6;
/** Past this the crew does not survive. */
export const FATAL_STRAIN = 3;

/**
 * Updates strain and blackout for dt seconds at a proper acceleration in m/s^2. Returns true if the crew died.
 * @param {import('../types.js').Ship} ship
 * @param {number} acceleration
 * @param {number} dt
 */
export function updateCrew(ship, acceleration, dt) {
    const g = acceleration / G0;
    const hours = dt / 3600;
    if (g > COUCH_TOLERANCE) {
        ship.strain += STRAIN_RATE * (g - COUCH_TOLERANCE) ** 2 * hours;
    } else if (g < 1) {
        ship.strain = Math.max(0, ship.strain - RECOVERY_RATE * hours);
    }
    if (ship.strain >= BLACKOUT_STRAIN) {
        ship.blackout = true;
    } else if (ship.strain < WAKE_STRAIN) {
        ship.blackout = false;
    }
    return ship.strain >= FATAL_STRAIN;
}
