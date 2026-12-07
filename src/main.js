// Entry point: opens WebGPU, wires input, the game and the renderer, and runs the loop.

import {soundscape} from './core/alarms.js';
import {createGame, stepGame} from './core/game.js';
import {buildHud} from './core/hud.js';
import {buildSave, restoreGame} from './core/save.js';
import {createInput} from './input.js';
import {createAudio} from './platform/audio.js';
import {startLoop} from './platform/frame.js';
import {openGpu, reportShader} from './platform/gpu.js';
import {loadSave, storeSave} from './platform/storage.js';
import {createTouchControls} from './touch.js';
import {drawHud} from './ui/hud.js';
import {createRenderer} from './ui/renderer.js';

/** Screen space kept clear for on-screen controls, CSS px: none without touch controls. */
const NO_INSET = {top: 0, bottom: 0};

/** Autosave at least this often, real seconds. */
const AUTOSAVE_INTERVAL = 600;
/** Highest device pixel ratio rendered, to keep the per-pixel shading affordable on very dense screens. */
const MAX_PIXEL_RATIO = 2;
/** The 3D scene renders at this fraction of the canvas resolution, adapting between the limits to hold the frame rate. */
const START_SCALE = 0.75;
const MIN_SCALE = 0.5;
const MAX_SCALE = 1;
/** Frames slower than the display's refresh by this factor make the scale drop; within this one, rise. */
const BEHIND = 1.3;
const KEEPING_UP = 1.1;

let smoothed = 1 / 60;
/** The display's refresh interval, s: the fastest recent frame, drifting up slowly so a new display is learned. */
let refresh = 1 / 60;

/**
 * Nudges the render scale toward the display's own frame rate, whatever it is (30, 60, 120 Hz or variable): it
 * drops when frames fall well behind the refresh and rises while they keep up.
 * @param {number} scale
 * @param {number} dt
 */
function adaptScale(scale, dt) {
    if (!(dt > 0 && dt < 0.5)) {
        return scale;
    }
    refresh = Math.min(refresh * 1.002, Math.max(dt, 1 / 360));
    smoothed += (dt - smoothed) * 0.05;
    if (smoothed > refresh * BEHIND) {
        return Math.max(MIN_SCALE, scale * 0.98);
    }
    if (smoothed < refresh * KEEPING_UP) {
        return Math.min(MAX_SCALE, scale * 1.005);
    }
    return scale;
}

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('scene'));
const overlay = /** @type {HTMLCanvasElement} */ (document.getElementById('hud'));
const message = /** @type {HTMLElement} */ (document.getElementById('message'));

try {
    const gpu = await openGpu(canvas);
    const renderer = createRenderer(gpu, (module, label) => {
        reportShader(module, label);
    });
    let game = createGame();
    game.saveAvailable = loadSave() !== null;
    let lastSave = 0;
    const audio = createAudio();
    const heard = {alarmCount: 0};
    const input = createInput(overlay);
    const touchInset = createTouchControls();
    // Canvas text uses a web font only once it has loaded; until then the fallback monospace draws.
    for (const weight of [400, 500, 600]) {
        document.fonts.load(`${weight} 12px "JetBrains Mono"`).catch((error) => console.error('Font failed to load:', error));
    }
    const hud = /** @type {CanvasRenderingContext2D} */ (overlay.getContext('2d'));
    let clock = 0;
    let scale = START_SCALE;
    let lost = false;
    // The browser can take the device back (a backgrounded page, a GPU reset): every later frame would throw. Keep the
    // career, stop drawing, and say how to go on.
    gpu.device.lost.then((info) => {
        lost = true;
        if (game.started) {
            storeSave(buildSave(game));
        }
        message.hidden = false;
        message.textContent = `The graphics device was lost (${info.reason}). Reload the page to go on${game.started ? '; your career is saved: press 3 to continue' : ''}.`;
    });
    /**
     * @param {number} dt
     * @param {number} seconds
     */
    const frame = (dt, seconds) => {
        if (lost) {
            return;
        }
        clock = seconds;
        const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
        const width = window.innerWidth;
        const height = window.innerHeight;
        const pixels = {width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio))};
        for (const c of [canvas, overlay]) {
            if (c.width !== pixels.width || c.height !== pixels.height) {
                c.width = pixels.width;
                c.height = pixels.height;
            }
        }
        const controls = input.read();
        if (controls.resume && !game.started) {
            const saved = loadSave();
            if (saved) {
                try {
                    game = restoreGame(saved);
                    exposeForDevelopment();
                } catch (error) {
                    message.hidden = false;
                    message.textContent = `The saved career could not be loaded: ${error.message}`;
                }
            }
        }
        game.view = {width, height};
        stepGame(game, controls, dt);
        if (input.takeMute()) {
            game.events.push(audio.toggleMute() ? 'Sound off' : 'Sound on');
        }
        audio.play(soundscape(game, heard));
        if (game.started && (game.saveRequested || seconds - lastSave > AUTOSAVE_INTERVAL)) {
            storeSave(buildSave(game));
            game.saveRequested = false;
            lastSave = seconds;
        }
        scale = adaptScale(scale, dt);
        renderer.render(game, pixels, scale, seconds, dt);
        hud.setTransform(ratio, 0, 0, ratio, 0, 0);
        drawHud(hud, buildHud(game), width, height, touchInset?.() ?? NO_INSET);
    };
    const exposeForDevelopment = () => {
        if (location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
            return;
        }
        // Development only: the game state, and stepping frames by hand while the page is hidden and the browser has
        // paused animation frames (as it does under automation).
        Object.assign(window, {
            __game: game,
            __device: gpu.device,
            __frame: (/** @type {number} */ count = 1, /** @type {number} */ dt = 1 / 60) => {
                for (let i = 0; i < count; i++) {
                    frame(dt, clock + dt);
                }
            },
        });
    };
    exposeForDevelopment();
    startLoop(frame);
} catch (error) {
    message.hidden = false;
    message.textContent = `${error.message} This game needs WebGPU: Safari 26 or later, or Chrome and Edge 113 or later.`;
    console.error(error);
}
