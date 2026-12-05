// Entry point: opens WebGPU, wires input, the game and the renderer, and runs the loop.

import {createGame, stepGame} from './core/game.js';
import {buildHud} from './core/hud.js';
import {createInput} from './input.js';
import {startLoop} from './platform/frame.js';
import {openGpu, reportShader} from './platform/gpu.js';
import {drawHud} from './ui/hud.js';
import {createRenderer} from './ui/renderer.js';

/** Highest device pixel ratio rendered, to keep the per-pixel shading affordable on very dense screens. */
const MAX_PIXEL_RATIO = 2;

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('scene'));
const overlay = /** @type {HTMLCanvasElement} */ (document.getElementById('hud'));
const message = /** @type {HTMLElement} */ (document.getElementById('message'));

try {
    const gpu = await openGpu(canvas);
    const renderer = createRenderer(gpu, (module, label) => {
        reportShader(module, label);
    });
    const game = createGame();
    const input = createInput(overlay);
    const hud = /** @type {CanvasRenderingContext2D} */ (overlay.getContext('2d'));
    let clock = 0;
    /**
     * @param {number} dt
     * @param {number} seconds
     */
    const frame = (dt, seconds) => {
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
        game.view = {width, height};
        stepGame(game, input.read(), dt);
        renderer.render(game, pixels, seconds, dt);
        hud.setTransform(ratio, 0, 0, ratio, 0, 0);
        drawHud(hud, buildHud(game), width, height);
    };
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
        // Development only: the game state, and stepping frames by hand while the page is hidden and the browser has
        // paused animation frames (as it does under automation).
        Object.assign(window, {
            __game: game,
            __frame: (/** @type {number} */ count = 1, /** @type {number} */ dt = 1 / 60) => {
                for (let i = 0; i < count; i++) {
                    frame(dt, clock + dt);
                }
            },
        });
    }
    startLoop(frame);
} catch (error) {
    message.hidden = false;
    message.textContent = `${error.message} This game needs WebGPU: Safari 26 or later, or Chrome and Edge 113 or later.`;
    console.error(error);
}
