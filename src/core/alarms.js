// The master caution panel: what needs the pilot's attention now, worst first, and the sounds the ship makes.

import {SHIP_CLASSES} from './drives.js';
import {dominantBody, effectiveMu} from './gravity.js';
import {elementsFromState, timeToRadius} from './kepler.js';
import {deltaV, thrustG} from './ship.js';
import {DAMAGE_TEMPERATURE} from './thermal.js';
import {SECONDS_PER_DAY} from './units.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {{level: 'warning' | 'caution', text: string}} Alarm
 */

/** Below this share of a full ship's Δv, reaction mass is low. */
const LOW_DELTA_V = 0.1;
/** Life support under this many days is low. */
const LOW_LIFE = 3 * SECONDS_PER_DAY;
/** An impact sooner than this is a warning. */
const IMPACT_WARNING = 600;

/**
 * Every condition needing attention, warnings before cautions.
 * @param {Game} game
 * @returns {Alarm[]}
 */
export function alarms(game) {
    const ship = game.ship;
    if (!game.started || ship.crashed || ship.docked !== null || ship.landed) {
        return [];
    }
    /** @type {Alarm[]} */
    const list = [];
    const c = dominantBody(game.bodies, game.states, ship.position);
    const state = game.states[c];
    const r = ship.position.map((x, k) => x - state.position[k]);
    const v = ship.velocity.map((x, k) => x - state.velocity[k]);
    const mu = effectiveMu(game.bodies, game.states, c, ship.position);
    const impact = timeToRadius(elementsFromState(r, v, mu), game.bodies[c].radius, mu);
    if (impact < IMPACT_WARNING && !game.bodies[c].look.shape) {
        list.push({level: 'warning', text: `IMPACT ${game.bodies[c].name.toUpperCase()} IN ${Math.round(impact)} S`});
    }
    const incoming = game.combat.missiles.filter((m) => m.owner === 'raider').length;
    if (incoming > 0) {
        list.push({level: 'warning', text: `MISSILE INBOUND${incoming > 1 ? ` x${incoming}` : ''}`});
    }
    if (game.combat.raider?.stance === 'hostile') {
        list.push({level: 'warning', text: 'UNDER ATTACK'});
    }
    if (ship.hullTemperature > DAMAGE_TEMPERATURE) {
        list.push({level: 'warning', text: `HULL OVERHEAT ${ship.hullTemperature.toFixed(0)} K`});
    }
    if (ship.blackout) {
        list.push({level: 'warning', text: 'PILOT BLACKOUT'});
    } else if (ship.strain > 0.5) {
        list.push({level: 'caution', text: 'CREW G-STRAIN'});
    }
    if (ship.lifeSupport < LOW_LIFE) {
        list.push({level: 'caution', text: 'LIFE SUPPORT LOW'});
    }
    const full = ship.exhaustVelocity * Math.log((ship.dryMass + ship.kit.reactionCapacity) / ship.dryMass);
    if (deltaV(ship) < LOW_DELTA_V * full) {
        list.push({level: 'caution', text: 'REACTION MASS LOW'});
    }
    if (ship.rcsGas < 0.1 * SHIP_CLASSES[ship.classId].rcsGas) {
        list.push({level: 'caution', text: 'RCS PROPELLANT LOW'});
    }
    if (ship.hullTemperature > DAMAGE_TEMPERATURE * 0.85 && !ship.radiators) {
        list.push({level: 'caution', text: 'HULL HOT: DEPLOY RADIATORS'});
    }
    for (const contract of game.career.contracts) {
        if (contract.deadline - game.time < SECONDS_PER_DAY) {
            list.push({level: 'caution', text: 'CONTRACT DUE WITHIN A DAY'});
            break;
        }
    }
    return list;
}

/**
 * What the ship sounds like this frame, as levels from 0 to 1 for the continuous sounds and the names of one-off
 * cues. Space is silent; this is what the crew hears through the hull.
 * @param {Game} game
 * @param {{alarmCount: number}} previous what was raised last frame, so new alarms chime once
 */
export function soundscape(game, previous) {
    const ship = game.ship;
    const list = alarms(game);
    const cues = [
        ...game.events.filter((e) => /^(Docked|Undocked|Accepted|Contract complete|Down on|Touchdown)/.test(e)).map(() => 'chime'),
    ];
    if (list.length > previous.alarmCount) {
        cues.push(list[0].level === 'warning' ? 'warning' : 'caution');
    }
    if (ship.crashed && game.events.length > 0) {
        cues.push('impact');
    }
    previous.alarmCount = list.length;
    return {
        drive: ship.crashed ? 0 : Math.min(1, ship.throttle * (0.3 + thrustG(ship))),
        rcs: ship.crashed ? 0 : Math.min(1, Math.hypot(...ship.omega) * 40),
        drill: game.career.mining.drilling ? 1 : 0,
        cues,
    };
}
