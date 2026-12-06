// The first journey, as a checklist that ticks itself off from what the pilot does. The HUD shows the next step;
// the controls card (H) shows the whole list and can hide the hint.

import {targetName} from './targets.js';

/**
 * @typedef {import('../types.js').Game} Game
 */

/** The steps, each with the test that marks it done. */
export const STEPS = [
    {
        text: 'Comms board (C): accept a contract (1-9)',
        done: (/** @type {Game} */ g) => g.career.contracts.length > 0 || g.career.points > 0,
    },
    {text: 'Undock (Space)', done: (/** @type {Game} */ g) => g.ship.docked === null},
    {text: "Target the contract's site (Tab)", done: (/** @type {Game} */ g) => targetsJob(g) || g.career.points > 0},
    {text: 'Autopilot (B), then warp (.)', done: (/** @type {Game} */ g) => g.autopilot.mode !== 'off'},
    {
        text: 'Autoland (L), anchor (U), drill (/)',
        // Only extraction is dug; other jobs skip this step.
        done: (/** @type {Game} */ g) =>
            g.career.mining.sample !== null ||
            g.career.points > 0 ||
            (g.career.contracts.length > 0 && g.career.contracts.every((c) => c.kind !== 'extract')),
    },
    {text: 'Fly back, dock (Space), get paid', done: (/** @type {Game} */ g) => g.career.points > 0},
];

/**
 * Whether the target is where a held contract sends the ship: its body, its disabled ship, or a haul's destination.
 * @param {Game} game
 */
function targetsJob(game) {
    const ref = game.target;
    if (!ref) {
        return false;
    }
    const name = targetName(game, ref);
    return game.career.contracts.some(
        (c) => c.body === name || (ref.kind === 'wreck' && ref.index === c.id) || (ref.kind === 'station' && ref.index === c.destination),
    );
}

/**
 * Marks steps done as they happen. Once done, a step stays done.
 * @param {Game} game
 */
export function stepGuide(game) {
    const guide = game.career.guide;
    for (const [i, step] of STEPS.entries()) {
        if (!guide.done.includes(i) && step.done(game)) {
            guide.done.push(i);
        }
    }
}

/**
 * The next step to take, or null when the hint is hidden or the journey is done.
 * @param {Game} game
 * @returns {string | null}
 */
export function nextStep(game) {
    const guide = game.career.guide;
    if (guide.hidden) {
        return null;
    }
    const i = STEPS.findIndex((_, k) => !guide.done.includes(k));
    return i < 0 ? null : STEPS[i].text;
}
