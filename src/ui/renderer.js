// The WebGPU renderer: owns the GPU resources and records each frame's passes, from sky to tonemapped canvas.

import {cockpitOffset} from '../core/camera.js';
import {cockpitMesh} from '../core/cockpit.js';
import {CLASS_IDS, CLASS_ORDER, SHIP_CLASSES} from '../core/drives.js';
import {shapeModel} from '../core/shapes.js';
import {shipMesh} from '../core/shipgen.js';
import {galacticFrame} from '../core/sky.js';
import {stationMesh} from '../core/stationgen.js';
import {RING_RADIUS, STATIONS} from '../core/stations.js';
import {
    beltOrbits,
    beltUniforms,
    bodyInstances,
    cameraPose,
    dustUniforms,
    frameUniforms,
    MAX_TRAFFIC,
    MAX_WRECKS,
    plumeUniforms,
    raiderUniforms,
    rcsUniforms,
    rockUniforms,
    shadowUniforms,
    shipUniforms,
    sparkUniforms,
    stationUniforms,
    trafficUniforms,
    wreckUniforms,
} from './scene.js';
import {BELT_FLOATS, BELT_WGSL} from './shaders/belt.js';
import {BODY_FLOATS, BODY_WGSL, RING_WGSL} from './shaders/bodies.js';
import {FRAME_BYTES} from './shaders/common.js';
import {DUST_COUNT, DUST_FLOATS, DUST_WGSL} from './shaders/dust.js';
import {PLUME_FLOATS, PLUME_WGSL} from './shaders/plume.js';
import {BINS, DOWNSAMPLE_WGSL, EXPOSURE_WGSL, RESOLVE_WGSL, TONEMAP_WGSL, UPSAMPLE_WGSL} from './shaders/post.js';
import {JET_SPRITES, RCS_FLOATS, RCS_WGSL} from './shaders/rcs.js';
import {ROCK_FLOATS, ROCK_WGSL} from './shaders/rock.js';
import {SHADOW_BYTES, SHADOW_CASTER_WGSL, SHADOW_SIZE} from './shaders/shadow.js';
import {SHIP_WGSL} from './shaders/ship.js';
import {SKY_BAKE_WGSL, SKY_DRAW_WGSL, SKY_SIZE} from './shaders/sky.js';
import {MAX_SPARKS, SPARK_FLOATS, SPARKS_WGSL} from './shaders/sparks.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {(module: GPUShaderModule, label: string) => void} ShaderReporter
 */

const HDR_FORMAT = 'rgba16float';
const DEPTH_FORMAT = 'depth32float';
/** Samples a pixel for the 3D scene: 4x MSAA smooths every edge of hulls, rocks and stations. */
const SAMPLES = 4;
const BLOOM_LEVELS = 6;
const MAX_BODIES = 64;
/** Radiance that should land near white when a subject fills the frame's brightest tenth. */
const SUBJECT_WHITE = 0.9;
/** Metering key with no subject in view: exposes the sky like a long photograph of the stars. */
const SKY_KEY = 0.03;
/** From the couch, exposure is set for the cabin: a pale panel under the 4 W/m² lamps and their bounce, about 0.9 W/m²/sr,
 * meters as the brightest subject, and anything outside brighter than it burns out. */
const CABIN_KEY = 0.9;
const BLOOM_STRENGTH = 0.045;
const GRAIN = 0.012;
const VIGNETTE = 0.28;

/**
 * @param {{device: GPUDevice, context: GPUCanvasContext, format: GPUTextureFormat}} gpu
 * @param {ShaderReporter} report
 */
export function createRenderer({device, context, format}, report) {
    /** @param {string} code @param {string} label */
    const shader = (code, label) => {
        const module = device.createShaderModule({code, label});
        report(module, label);
        return module;
    };
    const uniform = (/** @type {number} */ size, /** @type {string} */ label) =>
        device.createBuffer({size, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label});

    const frameBuffer = uniform(FRAME_BYTES, 'frame');
    const exposureBuffer = device.createBuffer({size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, label: 'exposure'});
    device.queue.writeBuffer(exposureBuffer, 0, Float32Array.of(1e-2, 0, 0, 0));
    const histogramBuffer = device.createBuffer({size: (BINS + 1) * 4, usage: GPUBufferUsage.STORAGE, label: 'histogram'});
    const meteringBuffer = uniform(16, 'metering');
    const gradeBuffer = uniform(16, 'grade');
    const bodyBuffer = device.createBuffer({
        size: MAX_BODIES * BODY_FLOATS * 4,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        label: 'bodies',
    });
    const shipBuffer = uniform(128, 'ship');
    const linear = device.createSampler({
        magFilter: 'linear',
        minFilter: 'linear',
        addressModeU: 'clamp-to-edge',
        addressModeV: 'clamp-to-edge',
    });

    const skyMap = bakeSky(device, shader);
    /** Hull meshes by class and fitted upgrades, built when first seen. */
    /** @type {Map<string, ReturnType<typeof uploadMesh>>} */
    const hulls = new Map();
    /** @param {import('../types.js').Ship} ship */
    const hullFor = (ship) => {
        const key = `${ship.classId}:${[...ship.upgrades].sort().join(',')}`;
        let mesh = hulls.get(key);
        if (!mesh) {
            mesh = uploadMesh(device, shipMesh(ship.classId, ship.upgrades));
            hulls.set(key, mesh);
        }
        return mesh;
    };
    const stationMeshes = STATIONS.map((station, i) => uploadMesh(device, stationMesh(station.design, RING_RADIUS[i])));
    const stationBuffers = RING_RADIUS.map((_, i) => uniform(128, `station ${i}`));
    const hulkMesh = uploadMesh(device, shipMesh('hauler'));
    const wreckBuffers = Array.from({length: MAX_WRECKS}, (_, i) => uniform(128, `wreck ${i}`));
    const cockpits = Object.fromEntries(
        CLASS_ORDER.map((id) => {
            const cls = SHIP_CLASSES[id];
            return [id, uploadMesh(device, cockpitMesh(cockpitOffset({length: cls.length, radius: cls.radius})))];
        }),
    );
    const plumeBuffer = uniform(PLUME_FLOATS * 4, 'plume');

    const additive = /** @type {GPUBlendState} */ ({
        color: {srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add'},
        alpha: {srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add'},
    });
    const skyModule = shader(SKY_DRAW_WGSL, 'sky');
    const skyPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: {module: skyModule, entryPoint: 'vertexMain'},
        fragment: {module: skyModule, entryPoint: 'fragmentMain', targets: [{format: HDR_FORMAT}]},
        depthStencil: {format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'always'},
        multisample: {count: SAMPLES},
        label: 'sky',
    });
    const bodyModule = shader(BODY_WGSL, 'bodies');
    const bodyPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: {module: bodyModule, entryPoint: 'vertexMain'},
        fragment: {module: bodyModule, entryPoint: 'fragmentMain', targets: [{format: HDR_FORMAT, blend: additive}]},
        primitive: {topology: 'triangle-strip'},
        depthStencil: {format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'greater'},
        multisample: {count: SAMPLES},
        label: 'bodies',
    });
    const ringModule = shader(RING_WGSL, 'rings');
    const ringPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: {module: ringModule, entryPoint: 'vertexMain'},
        fragment: {module: ringModule, entryPoint: 'fragmentMain', targets: [{format: HDR_FORMAT, blend: additive}]},
        primitive: {topology: 'triangle-strip'},
        depthStencil: {format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'greater'},
        multisample: {count: SAMPLES},
        label: 'rings',
    });
    const shipModule = shader(SHIP_WGSL, 'ship');
    const shipPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: {
            module: shipModule,
            entryPoint: 'vertexMain',
            buffers: [
                {arrayStride: 12, attributes: [{shaderLocation: 0, offset: 0, format: 'float32x3'}]},
                {arrayStride: 12, attributes: [{shaderLocation: 1, offset: 0, format: 'float32x3'}]},
                {arrayStride: 4, attributes: [{shaderLocation: 2, offset: 0, format: 'float32'}]},
                {arrayStride: 4, attributes: [{shaderLocation: 3, offset: 0, format: 'float32'}]},
            ],
        },
        fragment: {module: shipModule, entryPoint: 'fragmentMain', targets: [{format: HDR_FORMAT}]},
        primitive: {topology: 'triangle-list', cullMode: 'none'},
        depthStencil: {format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'greater'},
        // Thin wires write partial coverage as alpha.
        multisample: {count: SAMPLES, alphaToCoverageEnabled: true},
        label: 'ship',
    });
    const plumeModule = shader(PLUME_WGSL, 'plume');
    const plumePipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: {module: plumeModule, entryPoint: 'vertexMain'},
        fragment: {
            module: plumeModule,
            entryPoint: 'fragmentMain',
            targets: [
                {format: HDR_FORMAT, blend: {color: {srcFactor: 'one', dstFactor: 'one'}, alpha: {srcFactor: 'zero', dstFactor: 'one'}}},
            ],
        },
        primitive: {topology: 'triangle-list', cullMode: 'none'},
        depthStencil: {format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'greater'},
        multisample: {count: SAMPLES},
        label: 'plume',
    });
    const rockModule = shader(ROCK_WGSL, 'rock');
    const rockPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: {
            module: rockModule,
            entryPoint: 'vertexMain',
            buffers: [
                {arrayStride: 12, attributes: [{shaderLocation: 0, offset: 0, format: 'float32x3'}]},
                {arrayStride: 12, attributes: [{shaderLocation: 1, offset: 0, format: 'float32x3'}]},
            ],
        },
        fragment: {module: rockModule, entryPoint: 'fragmentMain', targets: [{format: HDR_FORMAT}]},
        primitive: {topology: 'triangle-list', cullMode: 'back', frontFace: 'ccw'},
        depthStencil: {format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'greater'},
        multisample: {count: SAMPLES},
        label: 'rock',
    });
    const beltModule = shader(BELT_WGSL, 'belt');
    const beltPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: {module: beltModule, entryPoint: 'vertexMain'},
        fragment: {
            module: beltModule,
            entryPoint: 'fragmentMain',
            targets: [
                {format: HDR_FORMAT, blend: {color: {srcFactor: 'one', dstFactor: 'one'}, alpha: {srcFactor: 'zero', dstFactor: 'one'}}},
            ],
        },
        primitive: {topology: 'triangle-strip'},
        depthStencil: {format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'greater'},
        multisample: {count: SAMPLES},
        label: 'belt',
    });
    const dustModule = shader(DUST_WGSL, 'dust');
    const dustPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: {module: dustModule, entryPoint: 'vertexMain'},
        fragment: {
            module: dustModule,
            entryPoint: 'fragmentMain',
            targets: [
                {format: HDR_FORMAT, blend: {color: {srcFactor: 'one', dstFactor: 'one'}, alpha: {srcFactor: 'zero', dstFactor: 'one'}}},
            ],
        },
        primitive: {topology: 'triangle-strip'},
        depthStencil: {format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'greater'},
        multisample: {count: SAMPLES},
        label: 'dust',
    });
    const dustBuffers = [uniform(DUST_FLOATS * 4, 'thruster dust'), uniform(DUST_FLOATS * 4, 'tailings')];
    const rcsModule = shader(RCS_WGSL, 'rcs');
    const rcsPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: {module: rcsModule, entryPoint: 'vertexMain'},
        fragment: {
            module: rcsModule,
            entryPoint: 'fragmentMain',
            targets: [
                {format: HDR_FORMAT, blend: {color: {srcFactor: 'one', dstFactor: 'one'}, alpha: {srcFactor: 'zero', dstFactor: 'one'}}},
            ],
        },
        primitive: {topology: 'triangle-strip'},
        depthStencil: {format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'greater'},
        multisample: {count: SAMPLES},
        label: 'rcs',
    });
    const rcsBuffer = uniform(RCS_FLOATS * 4, 'rcs jets');
    // Sun shadows: a depth-only pass of the hulls from the Sun into a fixed-size map that ships and rocks sample.
    const casterModule = shader(SHADOW_CASTER_WGSL, 'shadow caster');
    const casterPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: {
            module: casterModule,
            entryPoint: 'vertexMain',
            buffers: [{arrayStride: 12, attributes: [{shaderLocation: 0, offset: 0, format: 'float32x3'}]}],
        },
        primitive: {topology: 'triangle-list', cullMode: 'none'},
        depthStencil: {format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less'},
        label: 'shadow caster',
    });
    const shadowMap = device.createTexture({
        size: [SHADOW_SIZE, SHADOW_SIZE],
        format: 'depth32float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        label: 'shadow map',
    });
    const shadowView = shadowMap.createView();
    const shadowSampler = device.createSampler({compare: 'less', magFilter: 'linear', minFilter: 'linear', label: 'shadow'});
    const shadowBuffer = uniform(SHADOW_BYTES, 'shadow');
    const casterLight = device.createBindGroup({
        layout: casterPipeline.getBindGroupLayout(0),
        entries: [{binding: 0, resource: {buffer: shadowBuffer}}],
    });
    /** @param {GPUBuffer} buffer */
    const casterGroup = (buffer) =>
        device.createBindGroup({layout: casterPipeline.getBindGroupLayout(1), entries: [{binding: 0, resource: {buffer}}]});
    /** @param {GPURenderPipeline} pipeline */
    const receiverGroup = (pipeline) =>
        device.createBindGroup({
            layout: pipeline.getBindGroupLayout(2),
            entries: [
                {binding: 0, resource: shadowView},
                {binding: 1, resource: shadowSampler},
                {binding: 2, resource: {buffer: shadowBuffer}},
            ],
        });
    const orbits = beltOrbits();
    const orbitBuffer = device.createBuffer({
        size: orbits.data.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        label: 'belt orbits',
    });
    device.queue.writeBuffer(orbitBuffer, 0, orbits.data);
    const beltBuffer = uniform(BELT_FLOATS * 4, 'belt');
    /** Each small body drawn as a mesh keeps its buffers, made on first sight. */
    /** @type {Map<string, {mesh: ReturnType<typeof uploadMesh>, uniforms: GPUBuffer, group: GPUBindGroup}>} */
    const rocks = new Map();
    const exposureModule = shader(EXPOSURE_WGSL, 'exposure');
    const meterPipeline = device.createComputePipeline({
        layout: 'auto',
        compute: {module: exposureModule, entryPoint: 'meter'},
        label: 'meter',
    });
    const adaptPipeline = device.createComputePipeline({
        layout: 'auto',
        compute: {module: exposureModule, entryPoint: 'adapt'},
        label: 'adapt',
    });
    const downModule = shader(DOWNSAMPLE_WGSL, 'downsample');
    const downPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: {module: downModule, entryPoint: 'vertexMain'},
        fragment: {module: downModule, entryPoint: 'fragmentMain', targets: [{format: HDR_FORMAT}]},
        label: 'downsample',
    });
    const resolveModule = shader(RESOLVE_WGSL, 'resolve');
    const resolvePipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: {module: resolveModule, entryPoint: 'vertexMain'},
        fragment: {module: resolveModule, entryPoint: 'fragmentMain', targets: [{format: HDR_FORMAT}]},
        label: 'resolve',
    });
    const upModule = shader(UPSAMPLE_WGSL, 'upsample');
    const upPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: {module: upModule, entryPoint: 'vertexMain'},
        fragment: {
            module: upModule,
            entryPoint: 'fragmentMain',
            targets: [
                {format: HDR_FORMAT, blend: {color: {srcFactor: 'one', dstFactor: 'one'}, alpha: {srcFactor: 'one', dstFactor: 'one'}}},
            ],
        },
        label: 'upsample',
    });
    const toneModule = shader(TONEMAP_WGSL, 'tonemap');
    const tonePipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: {module: toneModule, entryPoint: 'vertexMain'},
        fragment: {module: toneModule, entryPoint: 'fragmentMain', targets: [{format}]},
        label: 'tonemap',
    });

    /** @param {GPURenderPipeline} pipeline */
    const frameGroup = (pipeline) =>
        device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [
                {binding: 0, resource: {buffer: frameBuffer}},
                {binding: 1, resource: {buffer: exposureBuffer}},
            ],
        });
    const skyFrame = frameGroup(skyPipeline);
    const skyTextures = device.createBindGroup({
        layout: skyPipeline.getBindGroupLayout(1),
        entries: [
            {binding: 0, resource: skyMap.createView({dimension: 'cube'})},
            {binding: 1, resource: linear},
        ],
    });
    const bodyFrame = frameGroup(bodyPipeline);
    const bodyData = device.createBindGroup({
        layout: bodyPipeline.getBindGroupLayout(1),
        entries: [{binding: 0, resource: {buffer: bodyBuffer}}],
    });
    const ringFrame = frameGroup(ringPipeline);
    const ringData = device.createBindGroup({
        layout: ringPipeline.getBindGroupLayout(1),
        entries: [{binding: 0, resource: {buffer: bodyBuffer}}],
    });
    const shipFrame = frameGroup(shipPipeline);
    const shipShadow = receiverGroup(shipPipeline);
    const rockShadow = receiverGroup(rockPipeline);
    const shipCaster = casterGroup(shipBuffer);
    const stationCasters = stationBuffers.map(casterGroup);
    const wreckCasters = wreckBuffers.map(casterGroup);
    const shipData = device.createBindGroup({
        layout: shipPipeline.getBindGroupLayout(1),
        entries: [{binding: 0, resource: {buffer: shipBuffer}}],
    });
    const plumeFrame = frameGroup(plumePipeline);
    const wreckGroups = wreckBuffers.map((buffer) =>
        device.createBindGroup({layout: shipPipeline.getBindGroupLayout(1), entries: [{binding: 0, resource: {buffer}}]}),
    );
    const stationGroups = stationBuffers.map((buffer) =>
        device.createBindGroup({layout: shipPipeline.getBindGroupLayout(1), entries: [{binding: 0, resource: {buffer}}]}),
    );
    const rockFrame = frameGroup(rockPipeline);
    const beltFrame = frameGroup(beltPipeline);
    const dustFrame = frameGroup(dustPipeline);
    const rcsFrame = frameGroup(rcsPipeline);
    const rcsGroup = device.createBindGroup({
        layout: rcsPipeline.getBindGroupLayout(1),
        entries: [{binding: 0, resource: {buffer: rcsBuffer}}],
    });
    const dustGroups = dustBuffers.map((buffer) =>
        device.createBindGroup({layout: dustPipeline.getBindGroupLayout(1), entries: [{binding: 0, resource: {buffer}}]}),
    );
    const beltData = device.createBindGroup({
        layout: beltPipeline.getBindGroupLayout(1),
        entries: [
            {binding: 0, resource: {buffer: orbitBuffer}},
            {binding: 1, resource: {buffer: beltBuffer}},
        ],
    });
    /** @param {import('../types.js').BodyDef} body */
    const rockFor = (body) => {
        let entry = rocks.get(body.name);
        if (!entry) {
            const mesh = uploadMesh(device, shapeModel(/** @type {import('../types.js').Shape} */ (body.look.shape)).mesh);
            const uniforms = uniform(ROCK_FLOATS * 4, `rock ${body.name}`);
            const group = device.createBindGroup({
                layout: rockPipeline.getBindGroupLayout(1),
                entries: [{binding: 0, resource: {buffer: uniforms}}],
            });
            entry = {mesh, uniforms, group};
            rocks.set(body.name, entry);
        }
        return entry;
    };
    const sparkModule = shader(SPARKS_WGSL, 'sparks');
    const sparkPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: {module: sparkModule, entryPoint: 'vertexMain'},
        fragment: {
            module: sparkModule,
            entryPoint: 'fragmentMain',
            targets: [
                {format: HDR_FORMAT, blend: {color: {srcFactor: 'one', dstFactor: 'one'}, alpha: {srcFactor: 'zero', dstFactor: 'one'}}},
            ],
        },
        primitive: {topology: 'triangle-strip'},
        depthStencil: {format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'greater'},
        multisample: {count: SAMPLES},
        label: 'sparks',
    });
    const sparkBuffer = device.createBuffer({
        size: MAX_SPARKS * SPARK_FLOATS * 4,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        label: 'sparks',
    });
    const sparkFrame = frameGroup(sparkPipeline);
    const sparkData = device.createBindGroup({
        layout: sparkPipeline.getBindGroupLayout(1),
        entries: [{binding: 0, resource: {buffer: sparkBuffer}}],
    });
    const raiderBuffer = uniform(128, 'raider');
    const raiderPlumeBuffer = uniform(PLUME_FLOATS * 4, 'raider plume');
    const raiderGroup = device.createBindGroup({
        layout: shipPipeline.getBindGroupLayout(1),
        entries: [{binding: 0, resource: {buffer: raiderBuffer}}],
    });
    const raiderPlumeGroup = device.createBindGroup({
        layout: plumePipeline.getBindGroupLayout(1),
        entries: [{binding: 0, resource: {buffer: raiderPlumeBuffer}}],
    });
    const trafficMeshes = Object.fromEntries(CLASS_IDS.map((id) => [id, uploadMesh(device, shipMesh(id))]));
    const trafficBuffers = Array.from({length: MAX_TRAFFIC}, (_, i) => uniform(128, `traffic ${i}`));
    const trafficPlumeBuffers = Array.from({length: MAX_TRAFFIC}, (_, i) => uniform(PLUME_FLOATS * 4, `traffic plume ${i}`));
    const trafficGroups = trafficBuffers.map((buffer) =>
        device.createBindGroup({layout: shipPipeline.getBindGroupLayout(1), entries: [{binding: 0, resource: {buffer}}]}),
    );
    const trafficPlumeGroups = trafficPlumeBuffers.map((buffer) =>
        device.createBindGroup({layout: plumePipeline.getBindGroupLayout(1), entries: [{binding: 0, resource: {buffer}}]}),
    );
    const plumeData = device.createBindGroup({
        layout: plumePipeline.getBindGroupLayout(1),
        entries: [{binding: 0, resource: {buffer: plumeBuffer}}],
    });

    /** @type {ReturnType<typeof createTargets> | null} */
    let targets = null;

    /**
     * Draws one frame. canvas is the canvas size in device pixels; the scene renders at scale times that and the
     * tonemap pass upsamples it.
     * @param {Game} game
     * @param {{width: number, height: number}} canvas
     * @param {number} scale
     * @param {number} seconds real time
     * @param {number} dt real seconds since the last frame
     */
    function render(game, canvas, scale, seconds, dt) {
        const size = {width: Math.max(1, Math.round(canvas.width * scale)), height: Math.max(1, Math.round(canvas.height * scale))};
        if (!targets || targets.width !== size.width || targets.height !== size.height) {
            targets?.destroy();
            targets = createTargets(
                device,
                size,
                {meterPipeline, adaptPipeline, downPipeline, upPipeline, tonePipeline, resolvePipeline},
                {
                    exposureBuffer,
                    histogramBuffer,
                    meteringBuffer,
                    gradeBuffer,
                    linear,
                },
            );
        }
        const pose = cameraPose(game);
        device.queue.writeBuffer(frameBuffer, 0, frameUniforms(game, pose, size, seconds));
        const bodies = bodyInstances(game, pose, size);
        device.queue.writeBuffer(bodyBuffer, 0, bodies.data.subarray(0, Math.min(bodies.count, MAX_BODIES) * BODY_FLOATS));
        const shipBlock = shipUniforms(game, pose);
        device.queue.writeBuffer(shipBuffer, 0, shipBlock);
        device.queue.writeBuffer(beltBuffer, 0, beltUniforms(game, pose));
        const jets = game.camera.view === 'cockpit' ? null : rcsUniforms(game, pose, seconds);
        if (jets) {
            device.queue.writeBuffer(rcsBuffer, 0, jets.data);
        }
        const dust = dustUniforms(game, pose, seconds);
        for (const [k, data] of dust.entries()) {
            device.queue.writeBuffer(dustBuffers[k], 0, data);
        }
        const stations = game.started ? stationUniforms(game, pose) : [];
        const wrecks = game.started ? wreckUniforms(game, pose) : [];
        for (const [k, data] of wrecks.entries()) {
            device.queue.writeBuffer(wreckBuffers[k], 0, data);
        }
        for (const {index, data} of stations) {
            device.queue.writeBuffer(stationBuffers[index], 0, data);
        }
        for (const index of bodies.rocks) {
            device.queue.writeBuffer(rockFor(game.bodies[index]).uniforms, 0, rockUniforms(game, pose, index));
        }
        const traffic = trafficUniforms(game, pose, seconds);
        for (const [k, t] of traffic.entries()) {
            device.queue.writeBuffer(trafficBuffers[k], 0, t.ship);
            if (t.plume) {
                device.queue.writeBuffer(trafficPlumeBuffers[k], 0, t.plume);
            }
        }
        const raider = raiderUniforms(game, pose, seconds);
        if (raider) {
            device.queue.writeBuffer(raiderBuffer, 0, raider.ship);
            if (raider.plume) {
                device.queue.writeBuffer(raiderPlumeBuffer, 0, raider.plume);
            }
        }
        const sparks = sparkUniforms(game, pose);
        if (sparks.count > 0) {
            device.queue.writeBuffer(sparkBuffer, 0, sparks.data.subarray(0, sparks.count * SPARK_FLOATS));
        }
        const plume = plumeUniforms(game, pose, seconds);
        if (plume) {
            device.queue.writeBuffer(plumeBuffer, 0, plume);
        }
        const cabin = game.camera.view === 'cockpit' ? CABIN_KEY : 0;
        device.queue.writeBuffer(meteringBuffer, 0, Float32Array.of(Math.min(dt, 0.25), SKY_KEY, SUBJECT_WHITE, cabin));
        device.queue.writeBuffer(gradeBuffer, 0, Float32Array.of(BLOOM_STRENGTH / BLOOM_LEVELS, GRAIN, seconds % 1000, VIGNETTE));

        const shipAt = [shipBlock[12], shipBlock[13], shipBlock[14]];
        const nearStation = stations.some(({data}) => Math.hypot(data[12] - shipAt[0], data[13] - shipAt[1], data[14] - shipAt[2]) < 1500);
        const light = shadowUniforms(game, pose, nearStation);
        device.queue.writeBuffer(shadowBuffer, 0, light);
        const encoder = device.createCommandEncoder();
        const caster = encoder.beginRenderPass({
            colorAttachments: [],
            depthStencilAttachment: {view: shadowView, depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 1},
        });
        if (light[18] > 0) {
            caster.setPipeline(casterPipeline);
            caster.setBindGroup(0, casterLight);
            /** @param {ReturnType<typeof uploadMesh>} mesh @param {GPUBindGroup} group */
            const cast = (mesh, group) => {
                caster.setBindGroup(1, group);
                caster.setVertexBuffer(0, mesh.positions);
                caster.setIndexBuffer(mesh.indices, 'uint32');
                caster.drawIndexed(mesh.count);
            };
            cast(hullFor(game.ship), shipCaster);
            for (const {index} of stations) {
                cast(stationMeshes[index], stationCasters[index]);
            }
            for (const k of wrecks.keys()) {
                cast(hulkMesh, wreckCasters[k]);
            }
        }
        caster.end();
        const scene = encoder.beginRenderPass({
            colorAttachments: [
                {
                    view: targets.msaaView,
                    loadOp: 'clear',
                    storeOp: 'store',
                    clearValue: {r: 0, g: 0, b: 0, a: 0},
                },
            ],
            depthStencilAttachment: {view: targets.depthView, depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 0},
        });
        scene.setPipeline(skyPipeline);
        scene.setBindGroup(0, skyFrame);
        scene.setBindGroup(1, skyTextures);
        scene.draw(3);
        if (game.started) {
            // The player's ship first: nearest of all, so whatever it hides fails the depth test before it is shaded.
            // From the pilot's seat the hull is all around; draw the cockpit instead.
            const mesh = game.camera.view === 'cockpit' ? cockpits[game.ship.classId] : hullFor(game.ship);
            scene.setPipeline(shipPipeline);
            scene.setBindGroup(0, shipFrame);
            scene.setBindGroup(2, shipShadow);
            scene.setBindGroup(1, shipData);
            scene.setVertexBuffer(0, mesh.positions);
            scene.setVertexBuffer(1, mesh.normals);
            scene.setVertexBuffer(2, mesh.materials);
            scene.setVertexBuffer(3, mesh.wires);
            scene.setIndexBuffer(mesh.indices, 'uint32');
            scene.drawIndexed(mesh.count);
        }
        scene.setPipeline(beltPipeline);
        scene.setBindGroup(0, beltFrame);
        scene.setBindGroup(1, beltData);
        scene.draw(4, orbits.count);
        if (wrecks.length > 0) {
            scene.setPipeline(shipPipeline);
            scene.setBindGroup(0, shipFrame);
            scene.setBindGroup(2, shipShadow);
            scene.setVertexBuffer(0, hulkMesh.positions);
            scene.setVertexBuffer(1, hulkMesh.normals);
            scene.setVertexBuffer(2, hulkMesh.materials);
            scene.setVertexBuffer(3, hulkMesh.wires);
            scene.setIndexBuffer(hulkMesh.indices, 'uint32');
            for (const k of wrecks.keys()) {
                scene.setBindGroup(1, wreckGroups[k]);
                scene.drawIndexed(hulkMesh.count);
            }
        }
        if (raider) {
            const mesh = trafficMeshes.torch;
            scene.setPipeline(shipPipeline);
            scene.setBindGroup(0, shipFrame);
            scene.setBindGroup(2, shipShadow);
            scene.setBindGroup(1, raiderGroup);
            scene.setVertexBuffer(0, mesh.positions);
            scene.setVertexBuffer(1, mesh.normals);
            scene.setVertexBuffer(2, mesh.materials);
            scene.setVertexBuffer(3, mesh.wires);
            scene.setIndexBuffer(mesh.indices, 'uint32');
            scene.drawIndexed(mesh.count);
            if (raider.plume) {
                scene.setPipeline(plumePipeline);
                scene.setBindGroup(0, plumeFrame);
                scene.setBindGroup(1, raiderPlumeGroup);
                scene.draw(36);
            }
        }
        if (sparks.count > 0) {
            scene.setPipeline(sparkPipeline);
            scene.setBindGroup(0, sparkFrame);
            scene.setBindGroup(1, sparkData);
            scene.draw(4, sparks.count);
        }
        if (traffic.length > 0) {
            scene.setPipeline(shipPipeline);
            scene.setBindGroup(0, shipFrame);
            scene.setBindGroup(2, shipShadow);
            for (const [k, t] of traffic.entries()) {
                const mesh = trafficMeshes[t.classId];
                scene.setBindGroup(1, trafficGroups[k]);
                scene.setVertexBuffer(0, mesh.positions);
                scene.setVertexBuffer(1, mesh.normals);
                scene.setVertexBuffer(2, mesh.materials);
                scene.setVertexBuffer(3, mesh.wires);
                scene.setIndexBuffer(mesh.indices, 'uint32');
                scene.drawIndexed(mesh.count);
            }
            scene.setPipeline(plumePipeline);
            scene.setBindGroup(0, plumeFrame);
            for (const [k, t] of traffic.entries()) {
                if (t.plume) {
                    scene.setBindGroup(1, trafficPlumeGroups[k]);
                    scene.draw(36);
                }
            }
        }
        if (stations.length > 0) {
            scene.setPipeline(shipPipeline);
            scene.setBindGroup(0, shipFrame);
            scene.setBindGroup(2, shipShadow);
            for (const {index} of stations) {
                const mesh = stationMeshes[index];
                scene.setBindGroup(1, stationGroups[index]);
                scene.setVertexBuffer(0, mesh.positions);
                scene.setVertexBuffer(1, mesh.normals);
                scene.setVertexBuffer(2, mesh.materials);
                scene.setVertexBuffer(3, mesh.wires);
                scene.setIndexBuffer(mesh.indices, 'uint32');
                scene.drawIndexed(mesh.count);
            }
        }
        if (bodies.rocks.length > 0) {
            scene.setPipeline(rockPipeline);
            scene.setBindGroup(0, rockFrame);
            scene.setBindGroup(2, rockShadow);
            for (const index of bodies.rocks) {
                const entry = rockFor(game.bodies[index]);
                scene.setBindGroup(1, entry.group);
                scene.setVertexBuffer(0, entry.mesh.positions);
                scene.setVertexBuffer(1, entry.mesh.normals);
                scene.setIndexBuffer(entry.mesh.indices, 'uint32');
                scene.drawIndexed(entry.mesh.count);
            }
        }
        if (bodies.count > 0) {
            scene.setPipeline(bodyPipeline);
            scene.setBindGroup(0, bodyFrame);
            scene.setBindGroup(1, bodyData);
            scene.draw(4, Math.min(bodies.count, MAX_BODIES));
            scene.setPipeline(ringPipeline);
            scene.setBindGroup(0, ringFrame);
            scene.setBindGroup(1, ringData);
            for (const index of bodies.ringed) {
                scene.draw(4, 1, 0, index);
            }
        }
        if (game.started) {
            if (jets) {
                scene.setPipeline(rcsPipeline);
                scene.setBindGroup(0, rcsFrame);
                scene.setBindGroup(1, rcsGroup);
                scene.draw(4, jets.count * JET_SPRITES);
            }
            if (dust.some((d) => d[3] > 0)) {
                scene.setPipeline(dustPipeline);
                scene.setBindGroup(0, dustFrame);
                for (const [k, d] of dust.entries()) {
                    if (d[3] > 0) {
                        scene.setBindGroup(1, dustGroups[k]);
                        scene.draw(4, DUST_COUNT);
                    }
                }
            }
            if (plume) {
                scene.setPipeline(plumePipeline);
                scene.setBindGroup(0, plumeFrame);
                scene.setBindGroup(1, plumeData);
                scene.draw(36);
            }
        }
        scene.end();
        const resolve = encoder.beginRenderPass({colorAttachments: [{view: targets.hdrView, loadOp: 'clear', storeOp: 'store'}]});
        resolve.setPipeline(resolvePipeline);
        resolve.setBindGroup(0, targets.resolveGroup);
        resolve.draw(3);
        resolve.end();

        const compute = encoder.beginComputePass();
        compute.setPipeline(meterPipeline);
        compute.setBindGroup(0, targets.meterGroup);
        compute.dispatchWorkgroups(Math.ceil(size.width / 32), Math.ceil(size.height / 32));
        compute.setPipeline(adaptPipeline);
        compute.setBindGroup(0, targets.adaptGroup);
        compute.dispatchWorkgroups(1);
        compute.end();

        for (let level = 0; level < BLOOM_LEVELS; level++) {
            const pass = encoder.beginRenderPass({
                colorAttachments: [{view: targets.bloomViews[level], loadOp: 'clear', storeOp: 'store'}],
            });
            pass.setPipeline(downPipeline);
            pass.setBindGroup(0, targets.downGroups[level]);
            pass.draw(3);
            pass.end();
        }
        for (let level = BLOOM_LEVELS - 1; level > 0; level--) {
            const pass = encoder.beginRenderPass({
                colorAttachments: [{view: targets.bloomViews[level - 1], loadOp: 'load', storeOp: 'store'}],
            });
            pass.setPipeline(upPipeline);
            pass.setBindGroup(0, targets.upGroups[level]);
            pass.draw(3);
            pass.end();
        }
        const tone = encoder.beginRenderPass({
            colorAttachments: [
                {view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: {r: 0, g: 0, b: 0, a: 1}},
            ],
        });
        tone.setPipeline(tonePipeline);
        tone.setBindGroup(0, targets.toneGroup);
        tone.draw(3);
        tone.end();
        device.queue.submit([encoder.finish()]);
    }

    return {render};
}

/**
 * Bakes the starfield and Milky Way into a cube map with one compute dispatch.
 * @param {GPUDevice} device
 * @param {(code: string, label: string) => GPUShaderModule} shader
 */
function bakeSky(device, shader) {
    const texture = device.createTexture({
        size: [SKY_SIZE, SKY_SIZE, 6],
        format: HDR_FORMAT,
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
        label: 'sky',
    });
    const pipeline = device.createComputePipeline({
        layout: 'auto',
        compute: {module: shader(SKY_BAKE_WGSL, 'sky bake'), entryPoint: 'bake'},
    });
    const galaxy = galacticFrame();
    const galaxyBuffer = device.createBuffer({size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST});
    device.queue.writeBuffer(galaxyBuffer, 0, Float32Array.of(...galaxy.pole, 0, ...galaxy.centre, 0));
    const group = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
            {binding: 0, resource: texture.createView({dimension: '2d-array'})},
            {binding: 1, resource: {buffer: galaxyBuffer}},
        ],
    });
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(SKY_SIZE / 8, SKY_SIZE / 8, 6);
    pass.end();
    device.queue.submit([encoder.finish()]);
    return texture;
}

/**
 * @param {GPUDevice} device
 * @param {import('../core/meshkit.js').Mesh} mesh
 */
function uploadMesh(device, mesh) {
    /** @param {Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer>} data @param {number} usage */
    const buffer = (data, usage) => {
        const b = device.createBuffer({size: Math.ceil(data.byteLength / 4) * 4, usage: usage | GPUBufferUsage.COPY_DST});
        device.queue.writeBuffer(b, 0, data);
        return b;
    };
    return {
        positions: buffer(mesh.positions, GPUBufferUsage.VERTEX),
        normals: buffer(mesh.normals, GPUBufferUsage.VERTEX),
        materials: buffer(mesh.materials, GPUBufferUsage.VERTEX),
        wires: buffer(mesh.wires, GPUBufferUsage.VERTEX),
        indices: buffer(mesh.indices, GPUBufferUsage.INDEX),
        count: mesh.indices.length,
    };
}

/**
 * Size-dependent targets and the bind groups that read them.
 * @param {GPUDevice} device
 * @param {{width: number, height: number}} size
 * @param {{meterPipeline: GPUComputePipeline, adaptPipeline: GPUComputePipeline, downPipeline: GPURenderPipeline,
 *   upPipeline: GPURenderPipeline, tonePipeline: GPURenderPipeline, resolvePipeline: GPURenderPipeline}} pipelines
 * @param {{exposureBuffer: GPUBuffer, histogramBuffer: GPUBuffer, meteringBuffer: GPUBuffer, gradeBuffer: GPUBuffer,
 *   linear: GPUSampler}} shared
 */
function createTargets(device, size, pipelines, shared) {
    const hdr = device.createTexture({
        size: [size.width, size.height],
        format: HDR_FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        label: 'hdr',
    });
    const depth = device.createTexture({
        size: [size.width, size.height],
        format: DEPTH_FORMAT,
        sampleCount: SAMPLES,
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
        label: 'depth',
    });
    // The scene renders multisampled here and is resolved (tonemap-weighted) into hdr, which metering, bloom and the tonemap read.
    const msaa = device.createTexture({
        size: [size.width, size.height],
        format: HDR_FORMAT,
        sampleCount: SAMPLES,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        label: 'hdr msaa',
    });
    const bloom = device.createTexture({
        size: [Math.max(1, size.width >> 1), Math.max(1, size.height >> 1)],
        format: HDR_FORMAT,
        mipLevelCount: BLOOM_LEVELS,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        label: 'bloom',
    });
    const hdrView = hdr.createView();
    const bloomViews = Array.from({length: BLOOM_LEVELS}, (_, level) => bloom.createView({baseMipLevel: level, mipLevelCount: 1}));
    const {meterPipeline, adaptPipeline, downPipeline, upPipeline, tonePipeline, resolvePipeline} = pipelines;
    const msaaView = msaa.createView();
    const resolveGroup = device.createBindGroup({
        layout: resolvePipeline.getBindGroupLayout(0),
        entries: [{binding: 0, resource: msaaView}],
    });
    const meterGroup = device.createBindGroup({
        layout: meterPipeline.getBindGroupLayout(0),
        entries: [
            {binding: 0, resource: hdrView},
            {binding: 1, resource: {buffer: shared.histogramBuffer}},
            {binding: 2, resource: {buffer: shared.exposureBuffer}},
        ],
    });
    const adaptGroup = device.createBindGroup({
        layout: adaptPipeline.getBindGroupLayout(0),
        entries: [
            {binding: 0, resource: hdrView},
            {binding: 1, resource: {buffer: shared.histogramBuffer}},
            {binding: 2, resource: {buffer: shared.exposureBuffer}},
            {binding: 3, resource: {buffer: shared.meteringBuffer}},
        ],
    });
    const downGroups = bloomViews.map((_, level) =>
        device.createBindGroup({
            layout: downPipeline.getBindGroupLayout(0),
            entries: [
                {binding: 0, resource: level === 0 ? hdrView : bloomViews[level - 1]},
                {binding: 1, resource: shared.linear},
            ],
        }),
    );
    const upGroups = bloomViews.map((view) =>
        device.createBindGroup({
            layout: upPipeline.getBindGroupLayout(0),
            entries: [
                {binding: 0, resource: view},
                {binding: 1, resource: shared.linear},
            ],
        }),
    );
    const toneGroup = device.createBindGroup({
        layout: tonePipeline.getBindGroupLayout(0),
        entries: [
            {binding: 0, resource: hdrView},
            {binding: 1, resource: bloomViews[0]},
            {binding: 2, resource: shared.linear},
            {binding: 3, resource: {buffer: shared.gradeBuffer}},
        ],
    });
    return {
        width: size.width,
        height: size.height,
        hdrView,
        msaaView,
        resolveGroup,
        depthView: depth.createView(),
        bloomViews,
        meterGroup,
        adaptGroup,
        downGroups,
        upGroups,
        toneGroup,
        destroy() {
            hdr.destroy();
            msaa.destroy();
            depth.destroy();
            bloom.destroy();
        },
    };
}
