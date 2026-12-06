// Everything the ship can fly to, behind one interface: name, size, and where it is at any time.
// Bodies of the solar system (planets, moons, named asteroids) are targets directly. Charted small bodies are listed
// by proximity, and selecting one loads it into the game's bodies so gravity, landing and drawing treat it alike.

import {chartedBody, SOLAR_SYSTEM} from './asteroids.js';
import {createStates, updateStates} from './ephemeris.js';
import {dominantBody} from './gravity.js';
import {stateFromElements} from './kepler.js';
import {allCharted, CATALOGUE_EPOCH, elementsOf} from './populations.js';
import {STATIONS, stationTrack} from './stations.js';
import {wreckTrack} from './wrecks.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').TargetRef} TargetRef
 * @typedef {import('../types.js').Vec3} Vec3
 */

/** A station's size for ranges, m: its ring. */
const STATION_RADIUS = 200;
/** A raider's size for ranges, m. */
const RAIDER_SIZE = 25;
/** A disabled ship's size for ranges, m. */
const WRECK_RADIUS = 60;
/** How many of the nearest charted bodies the target list offers. */
const NEAREST = 12;
const MU_SUN = 1.32712440041e20;

/**
 * All targets in a stable order: a raider in a fight, the contract sites and disabled ships, the stations, the
 * bodies of the solar system but the Sun, then the nearest charted bodies and the loaded one. A charted body is
 * always listed as charted, loaded or not, so loading one never reshuffles the list (compare with canonicalTarget).
 * @param {Game} game
 * @returns {TargetRef[]}
 */
export function targetList(game) {
    /** @type {TargetRef[]} */
    const list = [];
    const raider = game.combat.raider;
    // A raider in a fight comes first: it is what needs pointing at.
    if (raider && raider.stance !== 'destroyed') {
        list.push({kind: 'raider', index: 0});
    }
    const listed = new Set();
    /** @param {number} index */
    const charted = (index) => {
        if (index >= 0 && !listed.has(index)) {
            listed.add(index);
            list.push({kind: 'charted', index});
        }
    };
    // Then where the contracts send the ship.
    for (const contract of game.career.contracts) {
        if (contract.wreck && !contract.loaded) {
            list.push({kind: 'wreck', index: contract.id});
        }
        if (contract.body) {
            charted(chartedIndex(contract.body));
        }
    }
    for (let i = 0; i < STATIONS.length; i++) {
        list.push({kind: 'station', index: i});
    }
    for (let i = 1; i < SOLAR_SYSTEM.length; i++) {
        list.push({kind: 'body', index: i});
    }
    for (const index of nearestCharted(game, NEAREST)) {
        charted(index);
    }
    // The loaded body keeps its place among the nearest; listed last only if it has left them.
    const extra = game.bodies[SOLAR_SYSTEM.length];
    if (extra) {
        charted(chartedIndex(extra.name));
    }
    return list;
}

/**
 * A target as the list names it: the loaded charted body as its catalogue entry.
 * @param {Game} game
 * @param {TargetRef | null} ref
 * @returns {TargetRef | null}
 */
export function canonicalTarget(game, ref) {
    if (ref?.kind === 'body' && ref.index >= SOLAR_SYSTEM.length) {
        return {kind: 'charted', index: chartedIndex(game.bodies[ref.index].name)};
    }
    return ref;
}

/**
 * Makes a target current. A charted body is loaded into the game's bodies, so gravity, landing and drawing treat it
 * as a body, unless the body loaded now is still in use (landed on, orbited, watched); then it stays a charted
 * target, tracked from its elements, until loadTarget can load it.
 * @param {Game} game
 * @param {TargetRef} ref
 */
export function selectTarget(game, ref) {
    game.target = ref;
    loadTarget(game);
}

/**
 * Loads a charted target into the game's bodies if the one there now is free; call each frame.
 * @param {Game} game
 */
export function loadTarget(game) {
    const ref = game.target;
    if (ref?.kind !== 'charted') {
        return;
    }
    const extra = SOLAR_SYSTEM.length;
    const name = allCharted()[ref.index].name;
    if (game.bodies[extra]?.name === name) {
        game.target = {kind: 'body', index: extra};
        return;
    }
    if (game.bodies[extra] && extraInUse(game)) {
        return;
    }
    game.bodies = [...SOLAR_SYSTEM, chartedBody(allCharted()[ref.index])];
    game.states = updateStates(game.bodies, game.time, createStates(game.bodies));
    game.target = {kind: 'body', index: extra};
}

/**
 * Whether the loaded charted body is in use: the ship stands on it or is within its sphere of influence, or the
 * camera looks at it. Swapping it then would move the ship or the view onto another rock.
 * @param {Game} game
 */
function extraInUse(game) {
    const extra = SOLAR_SYSTEM.length;
    return (
        game.ship.landed?.body === extra ||
        game.camera.focus === extra ||
        dominantBody(game.bodies, game.states, game.ship.position) === extra
    );
}

/**
 * @param {Game} game
 * @param {TargetRef} ref
 */
export function targetName(game, ref) {
    if (ref.kind === 'raider') {
        return 'Raider';
    }
    if (ref.kind === 'wreck') {
        return wreckOf(game, ref).name;
    }
    if (ref.kind === 'station') {
        return STATIONS[ref.index].name;
    }
    return ref.kind === 'charted' ? allCharted()[ref.index].name : game.bodies[ref.index].name;
}

/**
 * The target's bounding radius in m.
 * @param {Game} game
 * @param {TargetRef} ref
 */
export function targetRadius(game, ref) {
    if (ref.kind === 'raider') {
        return RAIDER_SIZE;
    }
    if (ref.kind === 'wreck') {
        return WRECK_RADIUS;
    }
    if (ref.kind === 'station') {
        return STATION_RADIUS;
    }
    return ref.kind === 'charted' ? (allCharted()[ref.index].diameter * 1000) / 2 : game.bodies[ref.index].radius;
}

/**
 * The target's gravitational parameter in m^3/s^2.
 * @param {Game} game
 * @param {TargetRef} ref
 */
export function targetMu(game, ref) {
    if (ref.kind === 'station' || ref.kind === 'wreck' || ref.kind === 'raider') {
        return 0;
    }
    return ref.kind === 'charted' ? chartedBody(allCharted()[ref.index]).mu : game.bodies[ref.index].mu;
}

/**
 * A function giving the target's heliocentric position and velocity at any time. It reuses one scratch set of
 * states, so calls are cheap enough for guidance to make dozens per update.
 * @param {Game} game
 * @param {TargetRef} ref
 * @returns {(t: number, outPosition: Vec3, outVelocity: Vec3) => void}
 */
export function targetTrack(game, ref) {
    if (ref.kind === 'station') {
        return stationTrack(game.bodies, STATIONS[ref.index]);
    }
    if (ref.kind === 'wreck') {
        return wreckTrack(game.bodies, wreckOf(game, ref));
    }
    if (ref.kind === 'raider') {
        // The raider is flown relative to the ship; extrapolate both in straight lines from now.
        const now = game.time;
        const ship = {p: [...game.ship.position], v: [...game.ship.velocity]};
        const raider = game.combat.raider;
        const rp = raider ? [...raider.position] : [0, 0, 0];
        const rv = raider ? [...raider.velocity] : [0, 0, 0];
        return (t, outPosition, outVelocity) => {
            for (let k = 0; k < 3; k++) {
                outPosition[k] = ship.p[k] + rp[k] + (ship.v[k] + rv[k]) * (t - now);
                outVelocity[k] = ship.v[k] + rv[k];
            }
        };
    }
    if (ref.kind === 'charted') {
        const el = elementsOf(allCharted()[ref.index]);
        return (t, outPosition, outVelocity) => chartedState(el, t, outPosition, outVelocity);
    }
    const bodies = game.bodies;
    const scratch = createStates(bodies);
    return (t, outPosition, outVelocity) => {
        updateStates(bodies, t, scratch, {axes: false});
        const s = scratch[ref.index];
        for (let k = 0; k < 3; k++) {
            outPosition[k] = s.position[k];
            outVelocity[k] = s.velocity[k];
        }
    };
}

/**
 * Two refs point at the same target.
 * @param {TargetRef | null} a
 * @param {TargetRef | null} b
 */
export function sameTarget(a, b) {
    return a !== null && b !== null && a.kind === b.kind && a.index === b.index;
}

/**
 * Indices into the charted catalogue of the bodies nearest the ship now.
 * @param {Game} game
 * @param {number} count
 */
export function nearestCharted(game, count) {
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    const ship = game.ship.position;
    const ranked = allCharted().map((body, index) => {
        chartedState(elementsOf(body), game.time, p, v);
        return {index, distance: Math.hypot(p[0] - ship[0], p[1] - ship[1], p[2] - ship[2])};
    });
    ranked.sort((x, y) => x.distance - y.distance);
    return ranked.slice(0, count).map((r) => r.index);
}

/**
 * @param {ReturnType<typeof elementsOf>} el
 * @param {number} t
 * @param {Vec3} outPosition
 * @param {Vec3} outVelocity
 */
function chartedState(el, t, outPosition, outVelocity) {
    const n = Math.sqrt(MU_SUN / el.a ** 3);
    stateFromElements({...el, meanAnomaly: el.meanAnomaly + n * (t - CATALOGUE_EPOCH)}, MU_SUN, outPosition, outVelocity);
}

/** @type {Map<string, number> | null} */
let byName = null;

/**
 * The catalogue index of a charted body by name, or -1.
 * @param {string} name
 */
export function chartedIndex(name) {
    if (!byName) {
        byName = new Map(allCharted().map((b, i) => [b.name, i]));
    }
    return byName.get(name) ?? -1;
}

/**
 * The disabled ship a wreck target names, from its contract.
 * @param {Game} game
 * @param {TargetRef} ref
 */
function wreckOf(game, ref) {
    const wreck = game.career.contracts.find((c) => c.id === ref.index)?.wreck;
    if (!wreck) {
        throw new Error(`no disabled ship under contract ${ref.index}`);
    }
    return wreck;
}
