// The six ship classes: drive physics and the mass budget each starts with. Numbers follow docs/ships.md.

/**
 * @typedef {import('../types.js').ShipClass} ShipClass
 * @typedef {import('../types.js').ShipClassId} ShipClassId
 */

/** Energy released by D-He3 fusion per kilogram of fuel, J/kg (18.35 MeV per 5 amu). */
export const FUSION_ENERGY = 3.53e14;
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
    hauler: {
        id: 'hauler',
        name: 'Bulk hauler',
        drive: 'ion',
        exhaustVelocity: 40_000,
        thrust: 200,
        dryMass: 150_000,
        reactionMass: 100_000,
        fusionFuel: 0,
        rcsGas: 5000,
        cargoCapacity: 500_000,
        length: 120,
        radius: 3,
        rcsForce: 2000,
        crew: 4,
        lifeSupportDays: 400,
        // Electric propulsion at 60% efficiency: the other 40% of electrical power is waste heat.
        wasteFraction: 0.4 / 0.6,
        hotelPower: 300e3,
        hullArea: 3000,
        radiatorArea: 9000,
        heatCapacity: 8e7,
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
        rcsGas: 12_000,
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
    runner: {
        id: 'runner',
        name: 'Gas-core runner',
        drive: 'gascore',
        // Open-cycle gas core at Isp 3,000 s, the upper end of the NASA Lewis studies (Ragsdale 1971, NASA TM X-67823).
        exhaustVelocity: 29_400,
        thrust: 400e3,
        dryMass: 200_000,
        reactionMass: 300_000,
        fusionFuel: 0,
        rcsGas: 16_000,
        cargoCapacity: 250_000,
        length: 90,
        radius: 6,
        // RCS scaled to the moment of inertia, about the torch's.
        rcsForce: 24_000,
        crew: 5,
        lifeSupportDays: 240,
        // The uranium plasma's radiation that the walls and moderator absorb: 47 MW at full thrust (docs/physics.md).
        wasteFraction: 0.008,
        hotelPower: 800e3,
        hullArea: 3000,
        radiatorArea: 3500,
        heatCapacity: 1.5e8,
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

/** Every class, in the order the shipyard and the berth list them. */
export const CLASS_IDS = /** @type {ShipClassId[]} */ (['tug', 'hauler', 'torch', 'clipper', 'runner', 'pulse']);

export const CLASS_ORDER = /** @type {ShipClassId[]} */ (['torch', 'tug', 'hauler', 'clipper', 'runner', 'pulse']);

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
    hauler: {missiles: 0, slugs: 0, turrets: 2},
    torch: {missiles: 8, slugs: 60, turrets: 2},
    clipper: {missiles: 2, slugs: 0, turrets: 1},
    runner: {missiles: 4, slugs: 20, turrets: 2},
    pulse: {missiles: 0, slugs: 0, turrets: 3},
};
/** Defence-gun rounds every ship carries. */
export const PD_ROUNDS = 6000;
