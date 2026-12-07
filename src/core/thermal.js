// Hull temperature as one lumped thermal mass: absorbed sunlight and waste heat in, thermal radiation out as T^4.
//
//   C dT/dt = α E A_sun + P_waste − ε σ A_rad T^4
//
// Integrated exactly for the linearised equation, so a frame of any length relaxes toward equilibrium without
// overshooting: T ← T_eq + (T − T_eq) exp(−dt / τ), with τ = C / (4 ε σ A T^3).

import {AU, SIGMA, SOLAR_CONSTANT} from './units.js';

/** Absorptivity of the hull to sunlight and its infrared emissivity: a white-painted, sooty working ship. */
const ABSORPTIVITY = 0.3;
const EMISSIVITY = 0.85;
/** Above this hull and radiators take damage; at the second the structure fails (aluminium-lithium frames). */
export const DAMAGE_TEMPERATURE = 700;
export const FAILURE_TEMPERATURE = 1100;
/** Fraction of condition lost per hour per 100 K above the damage temperature. */
const DAMAGE_RATE = 0.2;

/**
 * Heat flowing into the ship, W: sunlight on a quarter of its hull area (its cross-section) and the waste heat of
 * the drive and the hotel load.
 * @param {import('../types.js').ShipClass} cls
 * @param {number} solarIrradiance W/m^2 after eclipses
 * @param {number} jetPower W
 * @param {number} [extra] other waste heat aboard, W (a working mining rig)
 */
export function heatInput(cls, solarIrradiance, jetPower, extra = 0) {
    return ABSORPTIVITY * solarIrradiance * (cls.hullArea / 4) + cls.wasteFraction * jetPower + cls.hotelPower + extra;
}

/**
 * The closest a ship may coast to the Sun, m: where its hull, radiators out, settles at the damage temperature. From
 * the balance ε·σ·A_rad·T⁴ = α·S·A_hull/4 + P_hotel, solved for the irradiance S and so the distance.
 * @param {import('../types.js').ShipClass} cls
 * @param {import('../types.js').Ship} ship
 */
export function closestToSun(cls, ship) {
    const out = EMISSIVITY * SIGMA * radiatingArea(cls, {...ship, radiators: true}) * DAMAGE_TEMPERATURE ** 4 - cls.hotelPower;
    const irradiance = out / (ABSORPTIVITY * (cls.hullArea / 4));
    return irradiance > 0 ? AU * Math.sqrt(SOLAR_CONSTANT / irradiance) : Infinity;
}

/**
 * Radiating area: the hull, plus the radiators when deployed (both faces, scaled by their condition).
 * @param {import('../types.js').ShipClass} cls
 * @param {import('../types.js').Ship} ship
 */
export function radiatingArea(cls, ship) {
    return cls.hullArea + (ship.radiators ? 2 * cls.radiatorArea * ship.kit.radiatorScale * ship.condition.radiators : 0);
}

/**
 * Temperature the hull settles at under a constant input, K.
 * @param {number} power W
 * @param {number} area m^2
 */
export function equilibriumTemperature(power, area) {
    return (power / (EMISSIVITY * SIGMA * area)) ** 0.25;
}

/**
 * Advances the hull temperature by dt seconds and applies heat damage. Returns true if the hull failed.
 * @param {import('../types.js').ShipClass} cls
 * @param {import('../types.js').Ship} ship
 * @param {number} solarIrradiance
 * @param {number} jetPower
 * @param {number} dt
 * @param {number} [extra] other waste heat, W
 */
export function updateHeat(cls, ship, solarIrradiance, jetPower, dt, extra = 0) {
    const area = radiatingArea(cls, ship);
    const target = equilibriumTemperature(heatInput(cls, solarIrradiance, jetPower, extra), area);
    const t = Math.max(ship.hullTemperature, 1);
    const tau = cls.heatCapacity / (4 * EMISSIVITY * SIGMA * area * t ** 3);
    ship.hullTemperature = target + (ship.hullTemperature - target) * Math.exp(-dt / tau);
    if (ship.hullTemperature > DAMAGE_TEMPERATURE) {
        const loss = ((DAMAGE_RATE * (ship.hullTemperature - DAMAGE_TEMPERATURE)) / 100) * (dt / 3600);
        ship.condition.hull = Math.max(0, ship.condition.hull - loss);
        ship.condition.radiators = Math.max(0, ship.condition.radiators - loss * 1.5);
    }
    return ship.hullTemperature >= FAILURE_TEMPERATURE || ship.condition.hull <= 0;
}
