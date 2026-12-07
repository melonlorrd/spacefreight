// The five ship classes: drive physics and the mass budget each starts with. Numbers follow docs/ships.md.

/**
 * @typedef {import('../types.js').ShipClass} ShipClass
 * @typedef {import('../types.js').ShipClassId} ShipClassId
 */

/** Energy released by D-He3 fusion per kilogram of fuel, J/kg (18.35 MeV per 5 amu), every product charged. */
export const FUSION_ENERGY = 3.53e14;
/** D-D fusion per kilogram of deuterium, J/kg: 3.65 MeV a reaction on average over its two branches (Bosch and Hale
 * 1992), of which the 2.45 MeV neutron of half the reactions, 34%, cannot reach the jet. */
export const DD_ENERGY = 8.74e13;
const DD_CHARGED = 0.664;
/** Exhaust velocity of the bipropellant (MMH/NTO) RCS, m/s: an Isp of about 285 s, like the Shuttle's. */
export const RCS_EXHAUST = 2800;

/** @type {Record<ShipClassId, ShipClass>} */
export const SHIP_CLASSES = {
    tug: {
        id: 'tug',
        name: 'Prospector tug',
        drive: 'chemical',
        exhaustVelocity: 3600,
        thrust: 3e6,
        dryMass: 60_000,
        reactionMass: 240_000,
        fusionFuel: 0,
        fuelEnergy: 0,
        rcsGas: 3000,
        cargoCapacity: 100_000,
        length: 30,
        radius: 4,
        rcsForce: 6000,
        crew: 3,
        lifeSupportDays: 90,
        // Combustion heat leaves with the exhaust; the nozzle and turbopumps keep a small share.
        wasteFraction: 1e-4,
        hotelPower: 150e3,
        hullArea: 900,
        radiatorArea: 400,
        heatCapacity: 3e7,
    },
    freighter: {
        id: 'freighter',
        name: 'Fusion freighter',
        drive: 'deuterium',
        // D-D fusion through a magnetic nozzle at 300 km/s, deuterium from water (docs/physics.md, D–D fusion).
        exhaustVelocity: 300_000,
        thrust: 100e3,
        dryMass: 400_000,
        reactionMass: 600_000,
        fusionFuel: 1000,
        fuelEnergy: DD_ENERGY * DD_CHARGED,
        rcsGas: 20_000,
        cargoCapacity: 1_000_000,
        length: 140,
        radius: 4,
        // RCS scaled to the moment of inertia, about twice the torch's.
        rcsForce: 40_000,
        crew: 5,
        lifeSupportDays: 400,
        // The neutrons' heat goes to the drive's own radiators at 1,500 K; the hull sees only stray losses.
        wasteFraction: 1e-5,
        hotelPower: 500e3,
        hullArea: 4000,
        radiatorArea: 1500,
        heatCapacity: 3e8,
    },
    torch: {
        id: 'torch',
        name: 'Torch ship',
        drive: 'fusion',
        exhaustVelocity: 5e6,
        thrust: 8e6,
        dryMass: 300_000,
        reactionMass: 300_000,
        fusionFuel: 12_000,
        fuelEnergy: FUSION_ENERGY,
        // Enough RCS to leave a station and come back through the no-burn zones with a tenth to spare, about 230 m/s
        // with full cargo (docs/physics.md, The torch's no-burn zone).
        rcsGas: 70_000,
        cargoCapacity: 200_000,
        length: 70,
        radius: 5,
        rcsForce: 20_000,
        crew: 6,
        lifeSupportDays: 180,
        // Bend (docs/physics.md): the magnetic nozzle is taken to carry almost all losses away with the exhaust.
        wasteFraction: 1e-6,
        hotelPower: 2e6,
        hullArea: 2400,
        radiatorArea: 3000,
        heatCapacity: 2e8,
    },
    clipper: {
        id: 'clipper',
        name: 'Thermal clipper',
        drive: 'thermal',
        // Solid-core nuclear thermal on hydrogen at Isp 900 s, the NERVA flight-design goal (Koenig 1986, LA-10062-H);
        // three engines of the NERVA-2 class, 334 kN each.
        exhaustVelocity: 8830,
        thrust: 1e6,
        dryMass: 80_000,
        reactionMass: 260_000,
        fusionFuel: 0,
        fuelEnergy: 0,
        rcsGas: 9000,
        cargoCapacity: 150_000,
        length: 65,
        radius: 5,
        // RCS scaled to the moment of inertia, five times the tug's, so turning costs what it does on the torch.
        rcsForce: 16_000,
        crew: 4,
        // Stores for a Hohmann-class crossing to Mars and back (about 260 days each way).
        lifeSupportDays: 600,
        // Hydrogen carries the core's heat away; neutron and gamma heating of the structure is a small share.
        wasteFraction: 5e-4,
        hotelPower: 200e3,
        hullArea: 1500,
        radiatorArea: 400,
        heatCapacity: 6e7,
    },
    pulse: {
        id: 'pulse',
        name: 'Pulse freighter',
        drive: 'pulse',
        // Nuclear pulse at an effective Isp of 2,000 s, the low end of General Atomics' Orion studies (Dyson 2002).
        exhaustVelocity: 20_000,
        thrust: 8e6,
        dryMass: 800_000,
        reactionMass: 1_200_000,
        fusionFuel: 0,
        fuelEnergy: 0,
        rcsGas: 40_000,
        cargoCapacity: 1_000_000,
        length: 60,
        radius: 12,
        // RCS scaled to the moment of inertia, nearly three times the torch's.
        rcsForce: 60_000,
        crew: 8,
        lifeSupportDays: 300,
        // The blasts are outside the ship; only the plate's ablation and the absorbers' friction heat it.
        wasteFraction: 1e-5,
        hotelPower: 600e3,
        hullArea: 6000,
        radiatorArea: 500,
        heatCapacity: 5e8,
    },
};

/** The torch's exhaust, 20 TW at 5,000 km/s, would cut apart anything this close behind it: its drive may not fire
 * within this of stations, surfaces and other ships (docs/physics.md, The torch's no-burn zone). */
export const NO_BURN_RANGE = 1_000_000;

/**
 * Whether a class's exhaust is lethal at a distance, so the no-burn zone binds it: the D-He3 torch.
 * @param {ShipClassId} classId
 */
export function lethalExhaust(classId) {
    return SHIP_CLASSES[classId].drive === 'fusion';
}

/** Every class, in the order the shipyard and the berth list them. */
export const CLASS_IDS = /** @type {ShipClassId[]} */ (['tug', 'freighter', 'torch', 'clipper', 'pulse']);

export const CLASS_ORDER = /** @type {ShipClassId[]} */ (['torch', 'tug', 'freighter', 'clipper', 'pulse']);

/**
 * Jet power at a thrust: P = F v_e / 2.
 * @param {number} thrust
 * @param {number} exhaustVelocity
 */
export function jetPowerOf(thrust, exhaustVelocity) {
    return (thrust * exhaustVelocity) / 2;
}

/**
 * Fusion fuel burned per second to feed a jet of this power, at ideal conversion.
 * @param {number} jetPower
 */
export function fusionBurnRate(jetPower) {
    return jetPower / FUSION_ENERGY;
}

/**
 * Δv for a mass ratio: v_e ln(m0 / m1).
 * @param {number} exhaustVelocity
 * @param {number} m0
 * @param {number} m1
 */
export function rocketDeltaV(exhaustVelocity, m0, m1) {
    if (!(m0 > 0 && m1 > 0)) {
        throw new Error(`invalid masses ${m0} -> ${m1}`);
    }
    return exhaustVelocity * Math.log(m0 / m1);
}

/**
 * Principal moments of inertia of a solid cylinder along z: the ship's bulk, good to a few tens of percent.
 * @param {number} mass
 * @param {number} length
 * @param {number} radius
 */
export function cylinderInertia(mass, length, radius) {
    const transverse = (mass * (3 * radius * radius + length * length)) / 12;
    return [transverse, transverse, (mass * radius * radius) / 2];
}

/** Weapons each class carries: missiles, coilgun slugs and defence turrets (docs/combat.md). */
export const WEAPONS = {
    tug: {missiles: 2, slugs: 0, turrets: 1},
    freighter: {missiles: 0, slugs: 0, turrets: 2},
    torch: {missiles: 8, slugs: 60, turrets: 2},
    clipper: {missiles: 2, slugs: 0, turrets: 1},
    pulse: {missiles: 0, slugs: 0, turrets: 3},
};
/** Defence-gun rounds every ship carries. */
export const PD_ROUNDS = 6000;
