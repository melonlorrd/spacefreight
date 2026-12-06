// Keyboard and mouse to the pilot's controls: held keys are axes, pressed keys fire once per press.

/**
 * @typedef {import('./types.js').Controls} Controls
 */

/** Radians the camera turns per pixel dragged. */
const DRAG_SPEED = 0.005;
/** Zoom factor per wheel pixel. */
const WHEEL_ZOOM = 1.0015;
/** Wheel pixels per pixel of pinch. */
const PINCH_ZOOM = 3;

/**
 * Starts listening on the window and the canvas. read() returns this frame's controls and clears one-shot presses.
 * @param {HTMLElement} surface where mouse drags and the wheel count
 */
export function createInput(surface) {
    const held = new Set();
    /** @type {Set<string>} */
    const pressed = new Set();
    let dragX = 0;
    let dragY = 0;
    let wheel = 0;
    let muteRequested = false;
    /** Buttons held last frame, for edge detection. */
    const padState = {held: /** @type {boolean[]} */ ([])};

    window.addEventListener('keydown', (event) => {
        // Browser and system shortcuts pass through untouched.
        if (event.metaKey || event.ctrlKey || event.altKey) {
            return;
        }
        if (!event.repeat) {
            pressed.add(event.code);
        }
        held.add(event.code);
        if (['Tab', 'Space', 'Slash', 'Quote'].includes(event.code) || event.code.startsWith('Arrow')) {
            event.preventDefault();
        }
    });
    window.addEventListener('keyup', (event) => held.delete(event.code));
    window.addEventListener('blur', () => held.clear());
    /** Fingers or the mouse on the surface: one drags the camera, two pinch to zoom. */
    /** @type {Map<number, {x: number, y: number}>} */
    const pointers = new Map();
    const spread = () => {
        const [a, b] = [...pointers.values()];
        return Math.hypot(a.x - b.x, a.y - b.y);
    };
    surface.addEventListener('pointerdown', (event) => {
        pointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
        surface.setPointerCapture(event.pointerId);
    });
    const lift = (/** @type {PointerEvent} */ event) => {
        pointers.delete(event.pointerId);
        if (surface.hasPointerCapture(event.pointerId)) {
            surface.releasePointerCapture(event.pointerId);
        }
    };
    surface.addEventListener('pointerup', lift);
    surface.addEventListener('pointercancel', lift);
    surface.addEventListener('pointermove', (event) => {
        const last = pointers.get(event.pointerId);
        if (!last) {
            return;
        }
        if (pointers.size === 2) {
            const before = spread();
            last.x = event.clientX;
            last.y = event.clientY;
            wheel += (before - spread()) * PINCH_ZOOM;
            return;
        }
        dragX += event.clientX - last.x;
        dragY += event.clientY - last.y;
        last.x = event.clientX;
        last.y = event.clientY;
    });
    surface.addEventListener(
        'wheel',
        (event) => {
            wheel += event.deltaY;
            event.preventDefault();
        },
        {passive: false},
    );

    /** @param {string} code */
    const axis = (code) => (held.has(code) ? 1 : 0);
    /** @param {string} code */
    const once = (code) => pressed.has(code);
    /** @returns {number | null} */
    const digitKey = () => {
        for (let d = 0; d <= 9; d++) {
            if (once(`Digit${d}`)) {
                return d;
            }
        }
        return null;
    };

    return {
        /** @returns {Controls} */
        read() {
            const pad = readGamepad(padState);
            // Shift turns the rotation keys into RCS translation: W S up and down, A D left and right, R F fore and aft.
            const shift = held.has('ShiftLeft') || held.has('ShiftRight');
            const turn = shift ? 0 : 1;
            /** @type {Controls} */
            const controls = {
                // Body axes: +z nose, +y up, +x left. W pitches the nose down, A yaws it left, E rolls right.
                pitch: (axis('KeyW') - axis('KeyS')) * turn,
                yaw: (axis('KeyA') - axis('KeyD')) * turn,
                roll: (axis('KeyE') - axis('KeyQ')) * turn,
                throttleUp: !shift && held.has('KeyR'),
                throttleDown: !shift && held.has('KeyF'),
                throttleFull: once('KeyZ'),
                throttleCut: once('KeyX'),
                toggleSas: once('KeyT'),
                warpUp: once('Period'),
                warpDown: once('Comma'),
                focusNext: once('BracketRight'),
                focusPrev: once('BracketLeft'),
                toggleView: once('KeyV'),
                pause: !shift && once('KeyP'),
                respawn: once('Enter'),
                orbitDx: -dragX * DRAG_SPEED,
                orbitDy: dragY * DRAG_SPEED,
                zoom: WHEEL_ZOOM ** wheel,
                start: once('Digit1') ? 'earth' : once('Digit2') ? 'mars' : null,
                cycleClass: once('KeyC'),
                digit: digitKey(),
                flip: once('Digit9'),
                targetNext: !shift && once('Tab'),
                targetPrev: shift && once('Tab'),
                autopilot: once('KeyB'),
                accelNext: once('KeyN'),
                stretchNext: once('KeyY'),
                map: !shift && once('KeyM'),
                radiators: once('KeyK'),
                translate: shift ? [axis('KeyA') - axis('KeyD'), axis('KeyW') - axis('KeyS'), axis('KeyR') - axis('KeyF')] : [0, 0, 0],
                gear: once('KeyG'),
                anchor: once('KeyU'),
                land: once('KeyL'),
                dock: once('Space'),
                comms: once('KeyC'),
                mine: once('Slash'),
                save: shift && once('KeyP'),
                resume: once('Digit3'),
                help: once('KeyH'),
                fireMissile: once('KeyJ'),
                fireGun: once('KeyI'),
            };
            if (pad) {
                mergeGamepad(controls, pad);
            }
            muteRequested = muteRequested || (shift && once('KeyM'));
            pressed.clear();
            dragX = 0;
            dragY = 0;
            wheel = 0;
            return controls;
        },
        /** Whether the pilot asked to mute or unmute since the last call. */
        takeMute() {
            const asked = muteRequested;
            muteRequested = false;
            return asked;
        },
    };
}

/** Stick deflections under this are noise. */
const DEAD_ZONE = 0.15;

/**
 * The first connected gamepad's sticks and newly pressed buttons (standard mapping), or null.
 * @param {{held: boolean[]}} state
 */
function readGamepad(state) {
    const pad = navigator.getGamepads?.().find((p) => p?.connected);
    if (!pad) {
        return null;
    }
    const stick = (/** @type {number} */ i) => (Math.abs(pad.axes[i] ?? 0) < DEAD_ZONE ? 0 : (pad.axes[i] ?? 0));
    const down = pad.buttons.map((b) => b.pressed);
    const pressed = down.map((d, i) => d && !state.held[i]);
    state.held = down;
    return {stick, pressed, value: (/** @type {number} */ i) => pad.buttons[i]?.value ?? 0};
}

/**
 * Adds a gamepad's input to the keyboard's: left stick pitch and yaw, bumpers roll, triggers throttle, face buttons
 * autopilot, dock, autoland and comms, d-pad targets and warp, right stick the camera, view and menu buttons.
 * @param {Controls} controls
 * @param {NonNullable<ReturnType<typeof readGamepad>>} pad
 */
function mergeGamepad(controls, pad) {
    controls.pitch = controls.pitch || pad.stick(1);
    controls.yaw = controls.yaw || -pad.stick(0);
    controls.roll = controls.roll || (pad.value(5) > 0.5 ? 1 : pad.value(4) > 0.5 ? -1 : 0);
    controls.throttleUp = controls.throttleUp || pad.value(7) > 0.3;
    controls.throttleDown = controls.throttleDown || pad.value(6) > 0.3;
    controls.autopilot = controls.autopilot || pad.pressed[0];
    controls.dock = controls.dock || pad.pressed[1];
    controls.land = controls.land || pad.pressed[2];
    controls.comms = controls.comms || pad.pressed[3];
    controls.toggleView = controls.toggleView || pad.pressed[8];
    controls.pause = controls.pause || pad.pressed[9];
    controls.warpUp = controls.warpUp || pad.pressed[15];
    controls.warpDown = controls.warpDown || pad.pressed[14];
    controls.targetNext = controls.targetNext || pad.pressed[13];
    controls.targetPrev = controls.targetPrev || pad.pressed[12];
    controls.orbitDx += -pad.stick(2) * 0.03;
    controls.orbitDy += pad.stick(3) * 0.03;
}
