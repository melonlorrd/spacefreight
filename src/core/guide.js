// The first journey, as a checklist that ticks itself off from what the pilot does. The HUD shows the next step;
// the controls card (F1) shows the whole list and can hide the hint.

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
