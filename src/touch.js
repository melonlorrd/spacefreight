// On-screen controls for touch screens: a stick and buttons that send the same key presses as a keyboard, so the
// game has one set of controls. Built from plain elements, shown only on devices with a coarse pointer.

/** Buttons: label, key code, and whether holding it holds the key (throttle) rather than tapping. */
const BUTTONS = [
    [
        ['WARP-', 'Comma'],
        ['WARP+', 'Period'],
        ['1', 'Digit1'],
        ['2', 'Digit2'],
        ['3', 'Digit3'],
        ['4', 'Digit4'],
        ['5', 'Digit5'],
        ['6', 'Digit6'],
        ['OK', 'Enter'],
        ['PAUSE', 'KeyP'],
        ['HELP', 'KeyH'],
    ],
    [
        ['THR+', 'KeyR', true],
        ['THR-', 'KeyF', true],
        ['FULL', 'KeyZ'],
        ['CUT', 'KeyX'],
    ],
    [
        ['TARGET', 'Tab'],
        ['AUTO', 'KeyB'],
        ['LAND', 'KeyL'],
        ['SAS', 'KeyT'],
    ],
    [
        ['DOCK', 'Space'],
        ['COMMS', 'KeyC'],
        ['DRILL', 'Slash'],
        ['ANCHOR', 'KeyU'],
    ],
    [
        ['GEAR', 'KeyG'],
        ['VIEW', 'KeyV'],
        ['MAP', 'KeyM'],
        ['FLIP', 'Digit9'],
    ],
    [
        ['MISSILE', 'KeyJ'],
        ['GUN', 'KeyI'],
        ['HOLD TGT', 'Digit7'],
        ['RADS', 'KeyK'],
    ],
];
/** Stick deflection past this share of its throw presses the key; the throw is this share of the stick's width. */
const STICK_THRESHOLD = 0.35;
const STICK_THROW = 0.4;

/**
 * Adds the touch controls to the page if this device's main pointer is a finger. Returns a function giving the
 * screen space they take, in CSS pixels from the top and the bottom, so the HUD can keep clear; null without them.
 * @returns {(() => {top: number, bottom: number}) | null}
 */
export function createTouchControls() {
    if (!window.matchMedia('(pointer: coarse)').matches) {
        return null;
    }
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.append(style);
    const [top, ...grid] = BUTTONS;
    const bar = element('div', 'touch-bar');
    for (const spec of top) {
        bar.append(button(spec));
    }
    const pad = element('div', 'touch-pad');
    for (const row of grid) {
        for (const spec of row) {
            pad.append(button(spec));
        }
    }
    const left = element('div', 'touch-left');
    left.append(stick(), button(['ROLL L', 'KeyQ', true]), button(['ROLL R', 'KeyE', true]));
    document.body.append(bar, pad, left);
    return () => ({
        top: bar.getBoundingClientRect().bottom,
        bottom: window.innerHeight - Math.min(pad.getBoundingClientRect().top, left.getBoundingClientRect().top),
    });
}

/**
 * @param {string} tag
 * @param {string} className
 */
function element(tag, className) {
    const el = document.createElement(tag);
    el.className = className;
    return el;
}

/**
 * @param {string} code
 * @param {boolean} down
 */
function key(code, down) {
    window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', {code}));
}

/** @param {(string | boolean)[]} spec */
function button([label, code, hold = false]) {
    const el = element('button', 'touch-button');
    el.textContent = String(label);
    const release = () => {
        if (el.classList.contains('down')) {
            el.classList.remove('down');
            key(String(code), false);
        }
    };
    el.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        el.classList.add('down');
        key(String(code), true);
        if (!hold) {
            release();
        }
    });
    for (const name of ['pointerup', 'pointercancel', 'pointerleave']) {
        el.addEventListener(name, release);
    }
    return el;
}

/** A thumb stick for pitch (W/S) and yaw (A/D). */
function stick() {
    const base = element('div', 'touch-stick');
    const knob = element('div', 'touch-knob');
    base.append(knob);
    /** @type {Set<string>} */
    const down = new Set();
    const set = (/** @type {Set<string>} */ want) => {
        for (const code of down) {
            if (!want.has(code)) {
                key(code, false);
            }
        }
        for (const code of want) {
            if (!down.has(code)) {
                key(code, true);
            }
        }
        down.clear();
        for (const code of want) {
            down.add(code);
        }
    };
    const move = (/** @type {PointerEvent} */ event) => {
        const rect = base.getBoundingClientRect();
        const throw_ = rect.width * STICK_THROW;
        let dx = (event.clientX - rect.left - rect.width / 2) / throw_;
        let dy = (event.clientY - rect.top - rect.height / 2) / throw_;
        const length = Math.hypot(dx, dy);
        if (length > 1) {
            dx /= length;
            dy /= length;
        }
        knob.style.transform = `translate(${dx * throw_}px, ${dy * throw_}px)`;
        const want = new Set();
        // Pushing up lowers the nose, as W does.
        if (dy < -STICK_THRESHOLD) want.add('KeyW');
        if (dy > STICK_THRESHOLD) want.add('KeyS');
        if (dx < -STICK_THRESHOLD) want.add('KeyA');
        if (dx > STICK_THRESHOLD) want.add('KeyD');
        set(want);
    };
    base.addEventListener('pointerdown', (event) => {
        base.setPointerCapture(event.pointerId);
        move(event);
    });
    base.addEventListener('pointermove', (event) => {
        if (base.hasPointerCapture(event.pointerId)) {
            move(event);
        }
    });
    const end = () => {
        knob.style.transform = '';
        set(new Set());
    };
    base.addEventListener('pointerup', end);
    base.addEventListener('pointercancel', end);
    return base;
}

const STYLE = `
.touch-bar, .touch-pad, .touch-left {
    position: fixed;
    display: grid;
    gap: 6px;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
}
.touch-bar { top: max(8px, env(safe-area-inset-top)); left: 50%; transform: translateX(-50%); display: flex; flex-wrap: wrap; justify-content: center; width: max-content; max-width: calc(100vw - 24px); }
.touch-pad { right: max(12px, env(safe-area-inset-right)); bottom: max(12px, env(safe-area-inset-bottom)); grid-template-columns: repeat(4, 64px); }
.touch-left { left: max(12px, env(safe-area-inset-left)); bottom: max(12px, env(safe-area-inset-bottom)); grid-template-columns: 1fr 1fr; justify-items: center; }
.touch-left .touch-stick { grid-column: 1 / 3; }
.touch-button {
    min-width: 44px;
    height: 44px;
    padding: 0 8px;
    border: 1px solid rgba(160, 178, 172, 0.35);
    border-radius: 4px;
    background: rgba(8, 12, 12, 0.55);
    color: #d6e2de;
    font: 11px "SF Mono", Menlo, Consolas, monospace;
    touch-action: none;
}
.touch-button.down { background: rgba(120, 200, 150, 0.35); }
.touch-stick {
    position: relative;
    width: 150px;
    height: 150px;
    border: 1px solid rgba(160, 178, 172, 0.35);
    border-radius: 50%;
    background: rgba(8, 12, 12, 0.35);
    touch-action: none;
}
.touch-knob {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 56px;
    height: 56px;
    margin: -28px 0 0 -28px;
    border-radius: 50%;
    background: rgba(214, 226, 222, 0.3);
    pointer-events: none;
}
@media (max-height: 520px) {
    .touch-bar, .touch-pad, .touch-left { gap: 4px; }
    .touch-button { height: 32px; min-width: 36px; padding: 0 5px; font-size: 10px; }
    .touch-pad { grid-template-columns: repeat(4, 52px); }
    .touch-stick { width: 104px; height: 104px; }
    .touch-knob { width: 40px; height: 40px; margin: -20px 0 0 -20px; }
}
`;
