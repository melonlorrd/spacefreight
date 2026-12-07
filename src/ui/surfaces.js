// The surface bake: the body that covers most of the screen has its procedural surface and clouds baked into cube
// maps, one face a frame and then the mips, so the body pass samples them instead of evaluating noise every pixel.

import {BAKE_MIP_WGSL, SURFACE_BAKE_WGSL} from './shaders/bake.js';
import {BODY_FLOATS, STYLES} from './shaders/bodies.js';
import {BAKE_SIZE} from './shaders/surface.js';

const FORMATS = /** @type {GPUTextureFormat[]} */ (['rgba8unorm-srgb', 'rgba8unorm', 'r8unorm']);
const MIPS = Math.log2(BAKE_SIZE) + 1;
/** A body is baked once its disc is this many render pixels in radius; the bake moves to another only once that one
 * is this many times larger, so two similar bodies do not trade it back and forth. */
const BAKE_PIXELS = 200;
const SWITCH_FACTOR = 1.5;
/** Gas and cloud-deck styles move with the planet clock (core: the body record's day count); their bake is redone
 * after this many days. */
const MOVING_DAYS = 10;
const MOVING = new Set([STYLES.gas, STYLES['ice-giant'], STYLES.venus, STYLES.titan]);
/** Offsets in a body record (ui/shaders/surface.js, Body). */
const PIXELS = 42;
const STYLE = 27;
const CLOCK = 31;
const POINT = 35;
const BAKED = 44;
const RADIUS = 3;
const INSIDE = 39;
/** The footprints, in planet radii, between which the body shader blends from procedural to baked (BAKE_TEXEL × 0.35
 * and × 0.5 in ui/shaders/surface.js). */
const BLEND_FROM = 0.7 / BAKE_SIZE;
const BLEND_TO = 1 / BAKE_SIZE;
/** Body pipeline modes (BAKE_MODE in ui/shaders/surface.js). */
export const PROCEDURAL_ONLY = 0;
export const BLENDED = 1;
export const BAKED_ONLY = 2;

/**
 * @param {GPUDevice} device
 * @param {(code: string, label: string) => GPUShaderModule} shader
 * @param {GPUBuffer} bodyBuffer
 */
export function createSurfaces(device, shader, bodyBuffer) {
    const textures = FORMATS.map((format, k) =>
        device.createTexture({
            size: [BAKE_SIZE, BAKE_SIZE, 6],
            format,
            mipLevelCount: MIPS,
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
            label: `surface bake ${k}`,
        }),
    );
    /** @param {GPUTexture} texture @param {number} face @param {number} mip */
    const faceView = (texture, face, mip) =>
        texture.createView({dimension: '2d', baseArrayLayer: face, arrayLayerCount: 1, baseMipLevel: mip, mipLevelCount: 1});
    const linear = device.createSampler({magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', label: 'surface bake'});

    const bakeModule = shader(SURFACE_BAKE_WGSL, 'surface bake');
    const bakePipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: {module: bakeModule, entryPoint: 'vertexMain'},
        fragment: {module: bakeModule, entryPoint: 'fragmentMain', targets: FORMATS.map((format) => ({format}))},
        label: 'surface bake',
    });
    const params = device.createBuffer({size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label: 'surface bake'});
    const bakeBodies = device.createBindGroup({
        layout: bakePipeline.getBindGroupLayout(1),
        entries: [{binding: 0, resource: {buffer: bodyBuffer}}],
    });
    const bakeParams = device.createBindGroup({
        layout: bakePipeline.getBindGroupLayout(2),
        entries: [{binding: 0, resource: {buffer: params}}],
    });

    const mipModule = shader(BAKE_MIP_WGSL, 'surface bake mips');
    const mipPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: {module: mipModule, entryPoint: 'vertexMain'},
        fragment: {module: mipModule, entryPoint: 'fragmentMain', targets: FORMATS.map((format) => ({format}))},
        label: 'surface bake mips',
    });
    /** Per face and mip: the views rendered into, and for mips past the first, the bind group reading the level above. */
    const levels = Array.from({length: 6}, (_, face) =>
        Array.from({length: MIPS}, (_, mip) => ({
            targets: textures.map((t) => faceView(t, face, mip)),
            source:
                mip === 0
                    ? null
                    : device.createBindGroup({
                          layout: mipPipeline.getBindGroupLayout(0),
                          entries: [
                              ...textures.map((t, k) => ({binding: k, resource: faceView(t, face, mip - 1)})),
                              {binding: 3, resource: linear},
                          ],
                      }),
        })),
    );

    /** The body baked (index into game.bodies), the next step (faces 0 to 5, then 6 for the mips), and when. */
    const state = {body: -1, step: 0, clock: 0, ready: false};
    let instance = -1;

    return {
        /** Bind group entries for the body pass's bake textures. */
        entries: () => [
            ...textures.map((t, k) => ({binding: k, resource: t.createView({dimension: 'cube'})})),
            {binding: 3, resource: linear},
        ],
        /**
         * Picks the body to bake from this frame's body records and marks its record when the bake is ready. Call
         * before the records are uploaded. Returns that record and the body pipeline mode it needs, from the
         * footprints at its nearest point and its horizon; every other record is drawn procedurally.
         * @param {{data: Float32Array, count: number, indices: number[]}} bodies
         * @param {number} pixelsPerRadian
         */
        prepare(bodies, pixelsPerRadian) {
            instance = -1;
            let best = -1;
            let current = -1;
            for (let k = 0; k < bodies.count; k++) {
                const r = k * BODY_FLOATS;
                if (bodies.data[r + POINT] > 0.5 || bodies.data[r + STYLE] === STYLES.sun) {
                    continue;
                }
                if (bodies.indices[k] === state.body) {
                    current = k;
                }
                if (best < 0 || bodies.data[r + PIXELS] > bodies.data[best * BODY_FLOATS + PIXELS]) {
                    best = k;
                }
            }
            const pixels = (/** @type {number} */ k) => (k < 0 ? 0 : bodies.data[k * BODY_FLOATS + PIXELS]);
            if (pixels(best) >= BAKE_PIXELS && (current < 0 || pixels(best) > pixels(current) * SWITCH_FACTOR)) {
                if (bodies.indices[best] !== state.body) {
                    Object.assign(state, {body: bodies.indices[best], step: 0, ready: false});
                }
                current = best;
            }
            if (current < 0) {
                return null;
            }
            const r = current * BODY_FLOATS;
            const clock = bodies.data[r + CLOCK];
            if (state.ready && MOVING.has(bodies.data[r + STYLE]) && Math.abs(clock - state.clock) > MOVING_DAYS) {
                Object.assign(state, {step: 0, ready: false});
            }
            if (state.step === 0) {
                state.clock = clock;
            }
            instance = current;
            if (!state.ready) {
                return null;
            }
            bodies.data[r + BAKED] = 1;
            const radius = bodies.data[r + RADIUS];
            const d = Math.hypot(bodies.data[r], bodies.data[r + 1], bodies.data[r + 2]);
            const finest = (d - radius) / (radius * pixelsPerRadian);
            const coarsest = Math.sqrt(Math.max(d * d - radius * radius, 0)) / (radius * pixelsPerRadian);
            const inside = bodies.data[r + INSIDE] > 0.5;
            const mode = !inside && finest >= BLEND_TO ? BAKED_ONLY : coarsest < BLEND_FROM ? PROCEDURAL_ONLY : BLENDED;
            return {record: current, mode};
        },
        /**
         * Records this frame's share of the bake: a face, or the mips.
         * @param {GPUCommandEncoder} encoder
         */
        encode(encoder) {
            if (instance < 0 || state.ready) {
                return;
            }
            if (state.step < 6) {
                device.queue.writeBuffer(params, 0, Uint32Array.of(instance, state.step, 0, 0));
                const pass = encoder.beginRenderPass({
                    colorAttachments: levels[state.step][0].targets.map((view) => ({view, loadOp: 'clear', storeOp: 'store'})),
                });
                pass.setPipeline(bakePipeline);
                pass.setBindGroup(1, bakeBodies);
                pass.setBindGroup(2, bakeParams);
                pass.draw(3);
                pass.end();
                state.step++;
                return;
            }
            for (const face of levels) {
                for (let mip = 1; mip < MIPS; mip++) {
                    const pass = encoder.beginRenderPass({
                        colorAttachments: face[mip].targets.map((view) => ({view, loadOp: 'clear', storeOp: 'store'})),
                    });
                    pass.setPipeline(mipPipeline);
                    pass.setBindGroup(0, /** @type {GPUBindGroup} */ (face[mip].source));
                    pass.draw(3);
                    pass.end();
                }
            }
            state.ready = true;
        },
    };
}
