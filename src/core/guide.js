// The first journey, as a checklist that ticks itself off from what the pilot does. F1 hides it.

/**
 * @typedef {import('../types.js').Game} Game
 */

/** The steps, each with the test that marks it done. */
export const STEPS = [
    {
        text: 'Comms board (O): accept a contract (1-9)',
        done: (/** @type {Game} */ g) => g.career.contracts.length > 0 || g.career.points > 0,
    },
    {text: 'Undock (Space)', done: (/** @type {Game} */ g) => g.ship.docked === null},
    {text: "Target the contract's body (Tab)", done: (/** @type {Game} */ g) => g.target !== null},
    {text: 'Autopilot (B), then warp (.)', done: (/** @type {Game} */ g) => g.autopilot.mode !== 'off'},
    {
        text: 'Autoland (P), anchor (U), drill (/)',
        done: (/** @type {Game} */ g) => g.career.mining.sample !== null,
    },
    {text: 'Fly back, dock (Space), get paid', done: (/** @type {Game} */ g) => g.career.points > 0},
];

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
 * The checklist panel, or null when hidden or complete.
 * @param {Game} game
 */
export function guidePanel(game) {
    const guide = game.career.guide;
    if (guide.hidden || guide.done.length === STEPS.length) {
        return null;
    }
    return {
        title: 'FIRST JOURNEY (F1 hides)',
        lines: STEPS.map((step, i) => `${guide.done.includes(i) ? '[x]' : '[ ]'} ${step.text}`),
    };
}
