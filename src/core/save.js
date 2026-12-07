// Save documents: what a career is, as versioned JSON, and turning one back into a game. A document that is not
// exactly what this version writes is rejected with a reason, never patched up. Older versions are upgraded first,
// step by step, by defined migrations.

import {chartedBody, SOLAR_SYSTEM} from './asteroids.js';
import {COUCH_TOLERANCE} from './crew.js';
import {CLASS_IDS, cylinderInertia, PD_ROUNDS, SHIP_CLASSES, WEAPONS} from './drives.js';
import {createStates, updateStates} from './ephemeris.js';
import {createGame} from './game.js';
import {UPGRADES} from './market.js';
import {allCharted} from './populations.js';
import {homeStation, STATIONS} from './stations.js';

/**
 * @typedef {import('../types.js').Game} Game
 */

export const SAVE_VERSION = 7;
/** Classes retired in version 7 (docs/roadmap.md, M13), each becoming the class that took over its job. */
const RETIRED = {hauler: 'freighter', runner: 'pulse'};

/**
 * The save document for a game: plain data only.
 * @param {Game} game
 */
export function buildSave(game) {
    const extra = game.bodies.length > SOLAR_SYSTEM.length ? game.bodies[game.bodies.length - 1].name : null;
    return JSON.parse(
        JSON.stringify({
            version: SAVE_VERSION,
            time: game.time,
            rng: game.rng,
            shipClass: game.shipClass,
            loaded: extra,
            career: game.career,
            ship: game.ship,
            // A fight is not saved, so neither is a raider target.
            target: game.target?.kind === 'raider' ? null : game.target,
            autopilot: game.autopilot,
        }),
    );
}

/**
 * A game from a save document, or an Error saying what is wrong with it.
 * @param {unknown} doc
 * @returns {Game}
 */
export function restoreGame(doc) {
    const save = /** @type {Record<string, any>} */ (doc);
    if (!save || typeof save !== 'object') {
        throw new Error('save is not an object');
    }
    if (save.version === 1) {
        migrateFromVersion1(save);
    }
    if (save.version === 2) {
        migrateFromVersion2(save);
    }
    if (save.version === 3) {
        migrateFromVersion3(save);
    }
    if (save.version === 4) {
        migrateFromVersion4(save);
    }
    if (save.version === 5) {
        migrateFromVersion5(save);
    }
    if (save.version === 6) {
        migrateFromVersion6(save);
    }
    if (save.version !== SAVE_VERSION) {
        throw new Error(`save version ${JSON.stringify(save.version)} is not ${SAVE_VERSION}`);
    }
    for (const key of ['time', 'rng']) {
        if (typeof save[key] !== 'number' || !Number.isFinite(save[key])) {
            throw new Error(`save field "${key}" is ${JSON.stringify(save[key])}, not a number`);
        }
    }
    if (!CLASS_IDS.includes(save.shipClass)) {
        throw new Error(`save has unknown ship class ${JSON.stringify(save.shipClass)}`);
    }
    for (const key of ['career', 'ship', 'autopilot']) {
        if (!save[key] || typeof save[key] !== 'object') {
            throw new Error(`save is missing "${key}"`);
        }
    }
    if (!Array.isArray(save.ship.position) || save.ship.position.length !== 3 || !save.ship.position.every(Number.isFinite)) {
        throw new Error('save has a malformed ship position');
    }
    if (typeof save.ship.towMass !== 'number' || !Number.isFinite(save.ship.towMass)) {
        throw new Error(`save has a malformed tow mass ${JSON.stringify(save.ship.towMass)}`);
    }
    if (!Number.isInteger(save.career.credits) || !Number.isInteger(save.career.debt)) {
        throw new Error('save money is not whole credits');
    }
    const guide = save.career.guide;
    if (!guide || !Array.isArray(guide.done) || typeof guide.hidden !== 'boolean') {
        throw new Error(`save has a malformed guide ${JSON.stringify(guide)}`);
    }
    if (!['career', 'explore'].includes(save.career.mode)) {
        throw new Error(`save has unknown mode ${JSON.stringify(save.career.mode)}`);
    }
    if (!Number.isInteger(save.career.base) || save.career.base < 0 || save.career.base >= STATIONS.length) {
        throw new Error(`save has unknown base station ${JSON.stringify(save.career.base)}`);
    }
    const weapons = save.ship.weapons;
    if (!weapons || !['missiles', 'slugs', 'rounds'].every((k) => Number.isFinite(weapons[k]) && weapons[k] >= 0)) {
        throw new Error(`save has a malformed weapons load ${JSON.stringify(weapons)}`);
    }
    if (typeof save.career.rivals?.next !== 'number' || !Number.isFinite(save.career.rivals.next)) {
        throw new Error('save has a malformed rivals clock');
    }
    if (!Array.isArray(save.career.visited)) {
        throw new Error('save has a malformed logbook');
    }
    checkFleet(save.career);
    const game = createGame({time: save.time});
    if (save.loaded !== null) {
        const charted = allCharted().find((b) => b.name === save.loaded);
        if (!charted) {
            throw new Error(`save names unknown body ${JSON.stringify(save.loaded)}`);
        }
        game.bodies = [...SOLAR_SYSTEM, chartedBody(charted)];
    }
    game.states = updateStates(game.bodies, game.time, createStates(game.bodies));
    game.rng = save.rng;
    game.shipClass = save.shipClass;
    game.career = save.career;
    game.ship = save.ship;
    game.target = save.target?.kind === 'raider' ? null : (save.target ?? null);
    checkTarget(game, game.target);
    if (!['cruise', 'descent', 'trim', 'drift', 'spiral', 'clear', 'edge', 'approach'].includes(save.autopilot.phase)) {
        throw new Error(`save has a malformed autopilot phase ${JSON.stringify(save.autopilot.phase)}`);
    }
    // Saves before the departure flag were made mid-climb or not climbing at all: either way it starts unset.
    if (save.autopilot.departed !== undefined && typeof save.autopilot.departed !== 'boolean') {
        throw new Error(`save has a malformed departure flag ${JSON.stringify(save.autopilot.departed)}`);
    }
    if (save.autopilot.matching !== undefined && typeof save.autopilot.matching !== 'boolean') {
        throw new Error(`save has a malformed matching flag ${JSON.stringify(save.autopilot.matching)}`);
    }
    if (save.autopilot.local !== undefined && typeof save.autopilot.local !== 'boolean') {
        throw new Error(`save has a malformed local-trip flag ${JSON.stringify(save.autopilot.local)}`);
    }
    const flyby = save.autopilot.flyby;
    if (
        flyby !== undefined &&
        flyby !== null &&
        !(
            Number.isInteger(flyby.body) &&
            game.bodies[flyby.body]?.kind === 'planet' &&
            Number.isFinite(flyby.time) &&
            typeof flyby.passed === 'boolean'
        )
    ) {
        throw new Error(`save has a malformed flyby ${JSON.stringify(flyby)}`);
    }
    game.autopilot = {
        ...save.autopilot,
        departed: save.autopilot.departed === true,
        flyby: flyby ?? null,
        matching: save.autopilot.matching === true,
    };
    game.started = true;
    return game;
}

/**
 * Throws unless the fleet is a list of ships, each berthed at a station or away on a scheduled job.
 * @param {Record<string, any>} career
 */
function checkFleet(career) {
    if (!Array.isArray(career.fleet) || typeof career.berthDue !== 'number' || !Number.isFinite(career.berthDue)) {
        throw new Error(`save has a malformed fleet ${JSON.stringify(career.fleet)}`);
    }
    for (const entry of career.fleet) {
        const ship = entry?.ship;
        const berthed = Number.isInteger(entry?.berth) && entry.berth >= 0 && entry.berth < STATIONS.length;
        const shipOk = ship && CLASS_IDS.includes(ship.classId) && Array.isArray(ship.position);
        const job = entry?.job;
        const jobOk =
            job === null ||
            (job?.contract &&
                typeof job.contract === 'object' &&
                Array.isArray(job.arrivals) &&
                job.arrivals.length > 0 &&
                job.arrivals.every(Number.isFinite) &&
                ['left', 'done', 'propellant', 'home'].every((k) => Number.isFinite(job[k])) &&
                typeof job.paid === 'boolean');
        if (!berthed || !shipOk || !jobOk) {
            throw new Error(`save has a malformed fleet ship ${JSON.stringify(entry)}`);
        }
    }
}

/**
 * Throws unless a restored target names something that exists.
 * @param {Game} game
 * @param {unknown} ref
 */
function checkTarget(game, ref) {
    if (ref === null) {
        return;
    }
    const t = /** @type {{kind?: unknown, index?: unknown}} */ (ref);
    const index = typeof t?.index === 'number' && Number.isInteger(t.index) ? t.index : -1;
    const valid =
        (t?.kind === 'body' && index >= 1 && index < game.bodies.length) ||
        (t?.kind === 'station' && index >= 0 && index < STATIONS.length) ||
        (t?.kind === 'charted' && index >= 0 && index < allCharted().length) ||
        (t?.kind === 'wreck' && game.career.contracts.some((c) => c.id === index && c.wreck));
    if (!valid) {
        throw new Error(`save has a target that names nothing: ${JSON.stringify(ref)}`);
    }
}

/**
 * Version 1 had careers only: every one is a career, based at its home station, with an empty logbook.
 * @param {Record<string, any>} save
 */
function migrateFromVersion1(save) {
    if (save.career && typeof save.career === 'object') {
        save.career.mode = 'career';
        save.career.base = homeStation(save.career.home);
        save.career.visited = [];
    }
    save.version = 2;
}

/**
 * Version 2 had no rival companies: their first day starts a day after the save's time.
 * @param {Record<string, any>} save
 */
function migrateFromVersion2(save) {
    if (save.career && typeof save.career === 'object') {
        save.career.rivals = {next: (typeof save.time === 'number' ? save.time : 0) + 86_400};
    }
    save.version = 3;
}

/**
 * Version 3 ships carried no weapons: each gets its class's load, full.
 * @param {Record<string, any>} save
 */
function migrateFromVersion3(save) {
    if (save.ship && typeof save.ship === 'object') {
        const load = WEAPONS[/** @type {keyof typeof WEAPONS} */ (save.shipClass)] ?? WEAPONS.torch;
        save.ship.weapons = {missiles: load.missiles, slugs: load.slugs, rounds: PD_ROUNDS};
    }
    save.version = 4;
}

/**
 * Version 4 autopilots had no arrival phase: a transfer in flight resumes its cruise, which hands over as it goes.
 * @param {Record<string, any>} save
 */
function migrateFromVersion4(save) {
    if (save.autopilot && typeof save.autopilot === 'object') {
        save.autopilot.phase = 'cruise';
        save.autopilot.depart = 0;
    }
    save.version = 5;
}

/**
 * Version 5 careers had no fleet: none, and the first berth fees fall due a day after the save's time.
 * @param {Record<string, any>} save
 */
function migrateFromVersion5(save) {
    if (save.career && typeof save.career === 'object') {
        save.career.fleet = [];
        save.career.berthDue = (typeof save.time === 'number' ? save.time : 0) + 86_400;
    }
    save.version = 6;
}

/**
 * Version 6 had the bulk hauler and the gas-core runner. Each ship of either class, flown or berthed, is refitted as
 * the fusion freighter or the pulse freighter, at no charge.
 * @param {Record<string, any>} save
 */
function migrateFromVersion6(save) {
    const retired = /** @type {Record<string, import('../types.js').ShipClassId>} */ (RETIRED);
    if (retired[save.shipClass]) {
        save.shipClass = retired[save.shipClass];
    }
    const fleet = Array.isArray(save.career?.fleet) ? save.career.fleet : [];
    for (const ship of [save.ship, ...fleet.map((/** @type {any} */ entry) => entry?.ship)]) {
        if (ship && typeof ship === 'object' && retired[ship.classId]) {
            refit(ship, retired[ship.classId]);
        }
    }
    save.version = 7;
}

/**
 * A saved ship rebuilt as another class where it is: the class's drive, masses and stores, full, with its upgrades
 * fitted again. Its place, cargo and condition stay.
 * @param {Record<string, any>} ship
 * @param {import('../types.js').ShipClassId} classId
 */
function refit(ship, classId) {
    const cls = SHIP_CLASSES[classId];
    const mass = cls.dryMass + cls.reactionMass + cls.fusionFuel + cls.rcsGas;
    Object.assign(ship, {
        classId,
        dryMass: cls.dryMass,
        reactionMass: cls.reactionMass,
        fusionFuel: cls.fusionFuel,
        rcsGas: cls.rcsGas,
        thrust: cls.thrust,
        exhaustVelocity: cls.exhaustVelocity,
        inertia: cylinderInertia(mass, cls.length, cls.radius),
        rcsTorque: [cls.rcsForce * cls.length, cls.rcsForce * cls.length, 2 * cls.rcsForce * cls.radius],
        length: cls.length,
        radius: cls.radius,
        lifeSupport: cls.lifeSupportDays * 86_400,
        weapons: {missiles: WEAPONS[classId].missiles, slugs: WEAPONS[classId].slugs, rounds: PD_ROUNDS},
    });
    ship.kit = {
        reactionCapacity: cls.reactionMass,
        cargoCapacity: cls.cargoCapacity,
        radiatorScale: 1,
        couch: COUCH_TOLERANCE,
        drill: 1,
        sensor: 1,
    };
    for (const id of Array.isArray(ship.upgrades) ? ship.upgrades : []) {
        UPGRADES.find((u) => u.id === id)?.apply(/** @type {import('../types.js').Ship} */ (ship));
    }
}
