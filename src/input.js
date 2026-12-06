// Keyboard and mouse to the pilot's controls: held keys are axes, pressed keys fire once per press.

/**
 * @typedef {import('./types.js').Controls} Controls
 */

/** Radians the camera turns per pixel dragged. */
const DRAG_SPEED = 0.005;
/** Zoom factor per wheel pixel. */
const WHEEL_ZOOM = 1.0015;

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
    let dragging = false;

    window.addEventListener('keydown', (event) => {
        if (event.metaKey) {
            return;
        }
        if (!event.repeat) {
            pressed.add(event.code);
        }
        held.add(event.code);
        if (
            event.code === 'Tab' ||
            event.code.startsWith('Arrow') ||
            event.code === 'Space' ||
            event.code === 'F2' ||
            event.code === 'Slash'
        ) {
            event.preventDefault();
        }
    });
    window.addEventListener('keyup', (event) => held.delete(event.code));
    window.addEventListener('blur', () => held.clear());
    surface.addEventListener('pointerdown', (event) => {
        dragging = true;
        surface.setPointerCapture(event.pointerId);
    });
    surface.addEventListener('pointerup', (event) => {
        dragging = false;
        surface.releasePointerCapture(event.pointerId);
    });
    surface.addEventListener('pointermove', (event) => {
        if (dragging) {
            dragX += event.movementX;
            dragY += event.movementY;
        }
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
            /** @type {Controls} */
            const controls = {
                // Body axes: +z nose, +y up, +x left. W pitches the nose down, A yaws it left, E rolls right.
                pitch: axis('KeyW') - axis('KeyS'),
                yaw: axis('KeyA') - axis('KeyD'),
                roll: axis('KeyE') - axis('KeyQ'),
                throttleUp: held.has('ShiftLeft') || held.has('ShiftRight'),
                throttleDown: held.has('ControlLeft') || held.has('ControlRight'),
                throttleFull: once('KeyZ'),
                throttleCut: once('KeyX'),
                toggleSas: once('KeyT'),
                warpUp: once('Period'),
                warpDown: once('Comma'),
                focusNext: once('BracketRight'),
                focusPrev: once('BracketLeft'),
                toggleView: once('KeyV'),
                pause: once('Escape'),
                respawn: once('Enter'),
                orbitDx: -dragX * DRAG_SPEED,
                orbitDy: dragY * DRAG_SPEED,
                zoom: WHEEL_ZOOM ** wheel,
                start: once('Digit1') ? 'earth' : once('Digit2') ? 'mars' : null,
                cycleClass: once('KeyC'),
                digit: digitKey(),
                flip: once('KeyF'),
                targetNext: once('Tab'),
                targetPrev: once('Backquote'),
                autopilot: once('KeyB'),
                accelNext: once('KeyN'),
                stretchNext: once('KeyY'),
                map: once('KeyM'),
                radiators: once('KeyR'),
                // RCS translation in the body frame: J/L left and right (+x is left), H/N up and down, I/K fore and aft.
                translate: [axis('KeyJ') - axis('KeyL'), axis('KeyH') - axis('KeyN'), axis('KeyI') - axis('KeyK')],
                gear: once('KeyG'),
                anchor: once('KeyU'),
                land: once('KeyP'),
                dock: once('Space'),
                comms: once('KeyO'),
                mine: once('Slash'),
                save: once('F2'),
                resume: once('Digit3'),
            };
            pressed.clear();
            dragX = 0;
            dragY = 0;
            wheel = 0;
            return controls;
        },
    };
}
