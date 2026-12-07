// A ship class's hull with the upgrades that show, and its RCS nozzles: where they sit and which fire.
// Body frame: +z is the nose and the thrust direction, so decks stack along z. Units are metres.

import {SHIP_CLASSES} from './drives.js';
import {clipperMesh, haulerMesh, pulseMesh, RCS_QUADS, runnerMesh, torchShipMesh, tugMesh} from './hulls.js';
import {builder, capsuleProfile, MATERIAL, merge} from './meshkit.js';

/** @typedef {import('./meshkit.js').Mesh} Mesh */

/** Each class's hull. */
const HULLS = {tug: tugMesh, hauler: haulerMesh, torch: torchShipMesh, clipper: clipperMesh, runner: runnerMesh, pulse: pulseMesh};

/**
 * Every RCS nozzle of a class in the body frame: its mouth and the way its exhaust leaves (unit). Each quad has four:
 * two firing round the hull either way, one fore and one aft.
 * @param {import('../types.js').ShipClassId} classId
 * @returns {{position: number[], exhaust: number[]}[]}
 */
export function rcsNozzles(classId) {
    const out = [];
    for (const quad of RCS_QUADS[classId]) {
        for (let k = 0; k < 4; k++) {
            const angle = quad.offset + (k / 4) * Math.PI * 2;
            const side = [-Math.sin(angle), Math.cos(angle), 0];
            const c = [Math.cos(angle) * (quad.r + quad.size * 0.4), Math.sin(angle) * (quad.r + quad.size * 0.4), quad.z];
            for (const exhaust of [side, side.map((x) => -x), [0, 0, 1], [0, 0, -1]]) {
                out.push({position: c.map((x, i) => x + exhaust[i] * quad.size * 0.8), exhaust});
            }
        }
    }
    return out;
}

/**
 * The nozzles firing for a command, each with a strength from 0 to 1. A nozzle fires when the push it gives (against
 * its exhaust) helps the translation asked for, or turns the ship the way the torque asks.
 * @param {import('../types.js').ShipClassId} classId
 * @param {{torque: number[], translate: number[]}} firing fractions of full torque and thrust per body axis
 */
export function firingJets(classId, firing) {
    const torque = Math.hypot(...firing.torque);
    const translate = Math.hypot(...firing.translate);
    const nozzles = rcsNozzles(classId).map((nozzle) => {
        const push = nozzle.exhaust.map((x) => -x);
        const p = nozzle.position;
        const moment = [p[1] * push[2] - p[2] * push[1], p[2] * push[0] - p[0] * push[2], p[0] * push[1] - p[1] * push[0]];
        return {
            nozzle,
            along:
                translate > 0.02
                    ? (push[0] * firing.translate[0] + push[1] * firing.translate[1] + push[2] * firing.translate[2]) / translate
                    : 0,
            // Share of the torque asked for: pairs fore and aft cancel the rest, as quads at both ends do.
            turn: torque > 0.02 ? (moment[0] * firing.torque[0] + moment[1] * firing.torque[1] + moment[2] * firing.torque[2]) / torque : 0,
        };
    });
    const best = Math.max(0, ...nozzles.map((n) => n.turn));
    const out = [];
    for (const {nozzle, along, turn} of nozzles) {
        const moving = along > 0.5 ? Math.min(1, translate) * along : 0;
        const turning = best > 0 && turn > 0.5 * best ? Math.min(1, torque) * (turn / best) : 0;
        const strength = Math.max(moving, turning);
        if (strength > 0.05) {
            out.push({...nozzle, strength});
        }
    }
    return out;
}

/**
 * The hull of a ship class, with any upgrades that show.
 * @param {import('../types.js').ShipClassId} classId
 * @param {string[]} [upgrades]
 * @returns {Mesh}
 */
export function shipMesh(classId, upgrades = []) {
    const base = HULLS[classId]();
    if (upgrades.length === 0) {
        return base;
    }
    return merge(base, upgradeParts(classId, upgrades));
}

/**
 * Upgrades that show on the hull: cargo pods, extra radiator panels and external tanks.
 * @param {import('../types.js').ShipClassId} classId
 * @param {string[]} upgrades
 * @returns {Mesh}
 */
function upgradeParts(classId, upgrades) {
    const b = builder();
    const {length, radius} = SHIP_CLASSES[classId];
    if (upgrades.includes('pods')) {
        // Extra cargo pods clamped outboard, between the radiators.
        for (let k = 0; k < 4; k++) {
            const angle = (k / 4) * Math.PI * 2 + Math.PI / 4;
            const at = [Math.cos(angle) * (radius + 1.9), Math.sin(angle) * (radius + 1.9), -length * 0.02];
            b.roundedBox(at, [2.6, 2.6, length * 0.15], 0.4, angle, MATERIAL.livery);
        }
    }
    if (upgrades.includes('radiators')) {
        // A second pair of panels, square to the first, edge-on to the drive like them.
        for (const angle of [Math.PI / 2, (3 * Math.PI) / 2]) {
            b.fin(angle, radius + 0.4, radius + length * 0.16, -length * 0.26, -length * 0.08, 0.1, MATERIAL.radiator);
        }
    }
    if (upgrades.includes('tanks')) {
        // Drop tanks: capsules strapped to the hull.
        for (let k = 0; k < 2; k++) {
            const angle = k * Math.PI + Math.PI / 4;
            const centre = [Math.cos(angle) * radius * 1.35, Math.sin(angle) * radius * 1.35];
            b.lathe(capsuleProfile(radius * 0.38, -length * 0.22, -length * 0.06), MATERIAL.foil, centre, true);
        }
    }
    return b.build();
}
