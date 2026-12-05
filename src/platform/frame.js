// The animation loop: calls back once per display frame with the real seconds since the last one.

/**
 * @param {(dt: number, now: number) => void} callback
 */
export function startLoop(callback) {
    let last = performance.now();
    const tick = (/** @type {number} */ now) => {
        const dt = (now - last) / 1000;
        last = now;
        callback(dt, now / 1000);
        requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
}
