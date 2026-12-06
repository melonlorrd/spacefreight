// A seeded random source for the game's own randomness (markets, contract offers). The state lives in the game, so a
// save restores it and a test can replay it.

/**
 * The next number in [0, 1) from a mulberry32 state, and the state after it.
 * @param {number} state 32-bit unsigned
 * @returns {[number, number]}
 */
export function nextRandom(state) {
    const next = (state + 0x6d2b79f5) >>> 0;
    let t = next;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return [((t ^ (t >>> 14)) >>> 0) / 4294967296, next];
}

/**
 * Draws from the game's random state, advancing it.
 * @param {{rng: number}} holder
 */
export function random(holder) {
    const [value, next] = nextRandom(holder.rng);
    holder.rng = next;
    return value;
}
