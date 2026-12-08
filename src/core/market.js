// Station markets: drifting, saturating prices; refuelling, repairs, upgrades and the shipyard. Money is integer credits.

import {lethalExhaust, PD_ROUNDS, SHIP_CLASSES, WEAPONS} from './drives.js';
import {cargoTotal} from './mining.js';
import {random} from './rng.js';
import {BASE_PRICE, ORES, STATIONS} from './stations.js';
import {SECONDS_PER_DAY} from './units.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').Ore} Ore
 * @typedef {import('../types.js').Market} Market
 */

/** Reaction mass per kg by drive (methalox, water, liquid hydrogen, pulse units), fusion fuel per kg (helium-3 for the
 * torch, deuterium for the freighter), RCS bipropellant per kg. */
const PROPELLANT_PRICE = {chemical: 0.4, deuterium: 0.12, fusion: 0.12, thermal: 1, pulse: 1.2};
const HELIUM_PRICE = 200;
const DEUTERIUM_PRICE = 20;
const RCS_PRICE = 10;
/** Life support per crew-day. */
const LIFE_PRICE = 3000;
/** A torch spends about this much RCS gas, kg, clearing or closing a no-burn zone (docs/physics.md). */
const TORCH_RCS_PER_LEG = 15_000;
/** Repair per percentage point per system. */
const REPAIR_PRICE = 20_000;
/** Each day prices wander by about this fraction; and recover this fraction of a glut. */
const DRIFT = 0.02;
const RECOVERY = 0.03;
/** Tonnes sold that halve a station's price for that product. */
const GLUT = 500;

/**
 * The upgrades the yards sell: price and what each does to the ship. Each can be bought once.
 * @type {{id: string, name: string, price: number, apply: (ship: import('../types.js').Ship) => void}[]}
 */
export const UPGRADES = [
    {id: 'drive', name: 'Drive tuning: +15% thrust', price: 3_000_000, apply: (s) => (s.thrust *= 1.15)},
    {id: 'tanks', name: 'Extra tanks: +25% reaction mass', price: 2_000_000, apply: (s) => (s.kit.reactionCapacity *= 1.25)},
    {id: 'radiators', name: 'Radiator panels: +50% area', price: 1_500_000, apply: (s) => (s.kit.radiatorScale *= 1.5)},
    {id: 'pods', name: 'Cargo pods: +50% hold', price: 2_000_000, apply: (s) => (s.kit.cargoCapacity *= 1.5)},
    {id: 'couch', name: 'Crash couches: +0.5 g tolerance', price: 1_000_000, apply: (s) => (s.kit.couch += 0.5)},
    {id: 'drill', name: 'Drill and processor: +50% rate', price: 2_500_000, apply: (s) => (s.kit.drill *= 1.5)},
    {id: 'sensor', name: 'Spectrometer: double range', price: 800_000, apply: (s) => (s.kit.sensor *= 2)},
    {
        id: 'coilgun',
        name: 'Coilgun: a spinal mass driver, 60 slugs',
        price: 6_000_000,
        apply: (s) => (s.weapons.slugs = Math.max(s.weapons.slugs, COILGUN_SLUGS)),
    },
];

/** Slugs a fitted coilgun holds, and what rearming costs: a missile, a slug, a defence round, cr. */
const COILGUN_SLUGS = 60;
const MISSILE_PRICE = 150_000;
const SLUG_PRICE = 2_000;
const ROUND_PRICE = 5;

/**
 * The full weapons load of a ship: its class's, with a fitted coilgun's slugs.
 * @param {import('../types.js').Ship} ship
 */
export function fullLoad(ship) {
    const load = WEAPONS[ship.classId];
    return {
        missiles: load.missiles,
        slugs: ship.upgrades.includes('coilgun') ? Math.max(load.slugs, COILGUN_SLUGS) : load.slugs,
        rounds: PD_ROUNDS,
    };
}

/** Ships the shipyard sells once the lease is paid off. */
export const SHIP_PRICES = {
    tug: 15_000_000,
    freighter: 90_000_000,
    torch: 250_000_000,
    clipper: 35_000_000,
    pulse: 150_000_000,
};

/** @returns {Market} */
export function createMarket() {
    return {drift: STATIONS.map(() => ORES.map(() => 1)), glut: STATIONS.map(() => ORES.map(() => 0)), day: 0};
}

/**
 * Price of a tonne of a product at a station now, in credits.
 * @param {Game} game
 * @param {number} station
 * @param {Ore} ore
 */
export function priceOf(game, station, ore) {
    const k = ORES.indexOf(ore);
    const market = game.career.market;
    const factor = (STATIONS[station].prices[ore] * market.drift[station][k]) / (1 + market.glut[station][k] / GLUT);
    return Math.round(BASE_PRICE[ore] * factor);
}

/**
 * Advances the markets to the game's day: a seeded random walk on every price, and gluts recovering.
 * @param {Game} game
 */
export function stepMarkets(game) {
    const market = game.career.market;
    const today = Math.floor(game.time / SECONDS_PER_DAY);
    // A long warp catches up at most a season of days, which is plenty to settle the walk.
    for (let day = Math.max(market.day, today - 90); day < today; day++) {
        for (const row of market.drift) {
            for (let k = 0; k < row.length; k++) {
                const step = (random(game) * 2 - 1) * DRIFT;
                row[k] = Math.max(0.7, Math.min(1.4, row[k] * Math.exp(step)));
            }
        }
        for (const row of market.glut) {
            for (let k = 0; k < row.length; k++) {
                row[k] *= 1 - RECOVERY;
            }
        }
    }
    market.day = today;
}

/**
 * Sells the whole hold of mined products at the docked station. Returns the credits earned.
 * @param {Game} game
 */
export function sellCargo(game) {
    const ship = game.ship;
    const station = /** @type {number} */ (ship.docked);
    let earned = 0;
    for (const ore of ORES) {
        const tonnes = ship.cargo[ore] / 1000;
        if (tonnes <= 0) {
            continue;
        }
        earned += Math.round(priceOf(game, station, ore) * tonnes);
        game.career.market.glut[station][ORES.indexOf(ore)] += tonnes;
        ship.cargo[ore] = 0;
    }
    ship.cargoMass = cargoTotal(ship);
    game.career.credits += earned;
    return earned;
}

/**
 * What topping up every consumable would cost at the docked station, and the amounts.
 * @param {Game} game
 */
export function refuelQuote(game, ship = game.ship) {
    const cls = SHIP_CLASSES[ship.classId];
    const station = STATIONS[/** @type {number} */ (ship.docked)];
    const reaction = Math.max(0, ship.kit.reactionCapacity - ship.reactionMass);
    const fuel = Math.max(0, cls.fusionFuel - ship.fusionFuel);
    const rcs = Math.max(0, cls.rcsGas - ship.rcsGas);
    const life = Math.max(0, cls.lifeSupportDays * SECONDS_PER_DAY - ship.lifeSupport);
    const load = fullLoad(ship);
    const arms = {
        missiles: Math.max(0, load.missiles - ship.weapons.missiles),
        slugs: Math.max(0, load.slugs - ship.weapons.slugs),
        rounds: Math.max(0, Math.round(load.rounds - ship.weapons.rounds)),
    };
    const cost = Math.round(
        reaction * PROPELLANT_PRICE[cls.drive] * station.fuel +
            fuel * (cls.drive === 'fusion' ? HELIUM_PRICE * station.helium : DEUTERIUM_PRICE * station.fuel) +
            rcs * RCS_PRICE +
            (life / SECONDS_PER_DAY) * cls.crew * LIFE_PRICE +
            arms.missiles * MISSILE_PRICE +
            arms.slugs * SLUG_PRICE +
            arms.rounds * ROUND_PRICE,
    );
    return {cost, reaction, fuel, rcs, life, arms};
}

/**
 * What a voyage costs to run, cr, at the client station's prices: the reaction mass and fusion fuel it burns, the RCS
 * gas a torch spends at each end of every leg, and the crew's life support for its time. Wear, berths and the ship's
 * own price are left out. The contract board's pay is set against this (docs/career.md, Contracts).
 * @param {import('../types.js').Ship} ship
 * @param {{time: number, propellant: number, legs: number[]}} trip from reach.voyage
 * @param {number} station where the ship tops up
 */
export function voyageCost(ship, trip, station) {
    const cls = SHIP_CLASSES[ship.classId];
    const prices = STATIONS[station];
    // Each kilogram of reaction mass expelled carries ½·v_e², fed by fusion at the fuel's energy.
    const fuel = cls.fuelEnergy > 0 ? (trip.propellant * 0.5 * ship.exhaustVelocity ** 2) / cls.fuelEnergy : 0;
    const rcs = lethalExhaust(ship.classId) ? 2 * TORCH_RCS_PER_LEG * trip.legs.length : 0;
    return Math.round(
        trip.propellant * PROPELLANT_PRICE[cls.drive] * prices.fuel +
            fuel * (cls.drive === 'fusion' ? HELIUM_PRICE * prices.helium : DEUTERIUM_PRICE * prices.fuel) +
            rcs * RCS_PRICE +
            (trip.time / SECONDS_PER_DAY) * cls.crew * LIFE_PRICE,
    );
}

/**
 * Tops everything up, or if the credits fall short, the same share of everything that they cover (docs/career.md,
 * Economy). Returns the share bought, 0 to 1.
 * @param {Game} game
 */
export function refuel(game) {
    const quote = refuelQuote(game);
    if (quote.cost <= game.career.credits) {
        game.career.credits -= quote.cost;
        topUp(game.ship, quote);
        return 1;
    }
    const share = Math.max(0, game.career.credits) / quote.cost;
    // Whole credits and whole rounds; the share rounds down, so it never costs more than the credits.
    const cost = Math.floor(quote.cost * share);
    game.career.credits -= cost;
    topUp(game.ship, {
        ...quote,
        cost,
        reaction: quote.reaction * share,
        fuel: quote.fuel * share,
        rcs: quote.rcs * share,
        life: quote.life * share,
        arms: {
            missiles: Math.floor(quote.arms.missiles * share),
            slugs: Math.floor(quote.arms.slugs * share),
            rounds: Math.floor(quote.arms.rounds * share),
        },
    });
    return share;
}

/**
 * Puts what a quote buys aboard a ship.
 * @param {import('../types.js').Ship} ship
 * @param {ReturnType<typeof refuelQuote>} quote
 */
export function topUp(ship, quote) {
    ship.reactionMass += quote.reaction;
    ship.fusionFuel += quote.fuel;
    ship.rcsGas += quote.rcs;
    ship.lifeSupport += quote.life;
    ship.weapons.missiles += quote.arms.missiles;
    ship.weapons.slugs += quote.arms.slugs;
    ship.weapons.rounds += quote.arms.rounds;
}

/**
 * Cost of restoring every system to full condition.
 * @param {Game} game
 */
export function repairQuote(game) {
    const points = Object.values(game.ship.condition).reduce((sum, c) => sum + (1 - c) * 100, 0);
    return Math.round(points * REPAIR_PRICE);
}

/**
 * Repairs everything if the credits allow.
 * @param {Game} game
 */
export function repair(game) {
    const cost = repairQuote(game);
    if (cost > game.career.credits) {
        return false;
    }
    game.career.credits -= cost;
    for (const key of /** @type {(keyof import('../types.js').Condition)[]} */ (Object.keys(game.ship.condition))) {
        game.ship.condition[key] = 1;
    }
    return true;
}

/**
 * Buys an upgrade if the yard can fit it, the ship lacks it and the credits allow. Returns a message.
 * @param {Game} game
 * @param {number} index
 */
export function buyUpgrade(game, index) {
    const upgrade = UPGRADES[index];
    const ship = game.ship;
    if (!upgrade) {
        return 'No such upgrade';
    }
    if (ship.upgrades.includes(upgrade.id)) {
        return `${upgrade.name}: already fitted`;
    }
    if (upgrade.price > game.career.credits) {
        return `${upgrade.name}: not enough credits`;
    }
    game.career.credits -= upgrade.price;
    upgrade.apply(ship);
    ship.upgrades.push(upgrade.id);
    return `${upgrade.name}: fitted`;
}
