// The WebGPU renderer: owns the GPU resources and records each frame's passes, from sky to tonemapped canvas.

import {cockpitOffset} from '../core/camera.js';
import {cockpitMesh} from '../core/cockpit.js';
import {CLASS_IDS, CLASS_ORDER, SHIP_CLASSES} from '../core/drives.js';
import {shapeModel} from '../core/shapes.js';
import {shipMesh} from '../core/shipgen.js';
import {galacticFrame} from '../core/sky.js';
import {stationMesh} from '../core/stationgen.js';
import {RING_RADIUS, STATIONS} from '../core/stations.js';
import {ADD, drawHull, HDR_FORMAT, HULL_BUFFERS, OVER, ROCK_BUFFERS, scenePipeline, uploadMesh} from './gpukit.js';
import {createPost} from './post.js';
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
import {JET_SPRITES, RCS_FLOATS, RCS_WGSL} from './shaders/rcs.js';
import {ROCK_FLOATS, ROCK_WGSL} from './shaders/rock.js';
import {SHADOW_BYTES, SHADOW_CASTER_WGSL, SHADOW_SIZE} from './shaders/shadow.js';
import {SHIP_WGSL} from './shaders/ship.js';
import {SKY_BAKE_WGSL, SKY_DRAW_WGSL, SKY_SIZE} from './shaders/sky.js';
import {MAX_SPARKS, SPARK_FLOATS, SPARKS_WGSL} from './shaders/sparks.js';
import {createSurfaces, PROCEDURAL_ONLY} from './surfaces.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {(module: GPUShaderModule, label: string) => void} ShaderReporter
 * @typedef {import('./gpukit.js').GpuMesh} GpuMesh
 */

const MAX_BODIES = 64;
/** A station within this distance of the ship, m, shares its shadow map. */
const STATION_SHADOW_RANGE = 1500;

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
    const storage = (/** @type {number} */ size, /** @type {string} */ label) =>
        device.createBuffer({size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, label});
    /** @param {GPURenderPipeline} pipeline @param {number} index @param {GPUBuffer[]} buffers */
    const groupOf = (pipeline, index, ...buffers) =>
        device.createBindGroup({
            layout: pipeline.getBindGroupLayout(index),
            entries: buffers.map((buffer, binding) => ({binding, resource: {buffer}})),
        });

    const post = createPost(device, shader, format);
    const frameBuffer = uniform(FRAME_BYTES, 'frame');
    const bodyBuffer = storage(MAX_BODIES * BODY_FLOATS * 4, 'bodies');
    const surfaces = createSurfaces(device, shader, bodyBuffer);
    const shipBuffer = uniform(128, 'ship');
    const plumeBuffer = uniform(PLUME_FLOATS * 4, 'plume');
    const rcsBuffer = uniform(RCS_FLOATS * 4, 'rcs jets');
    const dustBuffers = [uniform(DUST_FLOATS * 4, 'thruster dust'), uniform(DUST_FLOATS * 4, 'tailings')];
    const beltBuffer = uniform(BELT_FLOATS * 4, 'belt');
    const sparkBuffer = storage(MAX_SPARKS * SPARK_FLOATS * 4, 'sparks');
    const raiderBuffer = uniform(128, 'raider');
    const raiderPlumeBuffer = uniform(PLUME_FLOATS * 4, 'raider plume');
    const stationBuffers = RING_RADIUS.map((_, i) => uniform(128, `station ${i}`));
    const wreckBuffers = Array.from({length: MAX_WRECKS}, (_, i) => uniform(128, `wreck ${i}`));
    const trafficBuffers = Array.from({length: MAX_TRAFFIC}, (_, i) => uniform(128, `traffic ${i}`));
    const trafficPlumeBuffers = Array.from({length: MAX_TRAFFIC}, (_, i) => uniform(PLUME_FLOATS * 4, `traffic plume ${i}`));
    const orbits = beltOrbits();
    const orbitBuffer = storage(orbits.data.byteLength, 'belt orbits');
    device.queue.writeBuffer(orbitBuffer, 0, orbits.data);

    /** Hull meshes by class and fitted upgrades, built when first seen. */
    /** @type {Map<string, GpuMesh>} */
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
    const hulkMesh = uploadMesh(device, shipMesh('freighter'));
    const trafficMeshes = Object.fromEntries(CLASS_IDS.map((id) => [id, uploadMesh(device, shipMesh(id))]));
    const cockpits = Object.fromEntries(
        CLASS_ORDER.map((id) => {
            const cls = SHIP_CLASSES[id];
            return [id, uploadMesh(device, cockpitMesh(cockpitOffset({length: cls.length, radius: cls.radius})))];
        }),
    );

    const skyPipeline = scenePipeline(device, shader(SKY_DRAW_WGSL, 'sky'), 'sky', {topology: 'triangle-list', depthCompare: 'always'});
    const bodyModule = shader(BODY_WGSL, 'bodies');
    /** One body pipeline per bake mode (ui/surfaces.js), each with the paths it cannot take compiled out. */
    const bodyPipelines = ['procedural bodies', 'blended body', 'baked body'].map((label, mode) =>
        scenePipeline(device, bodyModule, label, {blend: OVER, depthWrite: true, constants: {BAKE_MODE: mode}}),
    );
    const ringPipeline = scenePipeline(device, shader(RING_WGSL, 'rings'), 'rings', {blend: OVER});
    const shipPipeline = scenePipeline(device, shader(SHIP_WGSL, 'ship'), 'ship', {
        topology: 'triangle-list',
        cullMode: 'none',
        depthWrite: true,
        buffers: HULL_BUFFERS,
        // Thin wires write partial coverage as alpha.
        alphaToCoverage: true,
    });
    const plumePipeline = scenePipeline(device, shader(PLUME_WGSL, 'plume'), 'plume', {
        blend: ADD,
        topology: 'triangle-list',
        cullMode: 'none',
    });
    const rockPipeline = scenePipeline(device, shader(ROCK_WGSL, 'rock'), 'rock', {
        topology: 'triangle-list',
        cullMode: 'back',
        depthWrite: true,
        buffers: ROCK_BUFFERS,
    });
    const beltPipeline = scenePipeline(device, shader(BELT_WGSL, 'belt'), 'belt', {blend: ADD});
    const dustPipeline = scenePipeline(device, shader(DUST_WGSL, 'dust'), 'dust', {blend: ADD});
    const rcsPipeline = scenePipeline(device, shader(RCS_WGSL, 'rcs'), 'rcs', {blend: ADD});
    const sparkPipeline = scenePipeline(device, shader(SPARKS_WGSL, 'sparks'), 'sparks', {blend: ADD});

    // Sun shadows: a depth-only pass of the hulls from the Sun into a fixed-size map that ships and rocks sample.
    const casterModule = shader(SHADOW_CASTER_WGSL, 'shadow caster');
    const casterPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: {module: casterModule, entryPoint: 'vertexMain', buffers: [HULL_BUFFERS[0]]},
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

    /** @param {GPURenderPipeline} pipeline */
    const frameGroup = (pipeline) => groupOf(pipeline, 0, frameBuffer, post.exposureBuffer);
    const sky = {
        frame: frameGroup(skyPipeline),
        textures: device.createBindGroup({
            layout: skyPipeline.getBindGroupLayout(1),
            entries: [
                {binding: 0, resource: bakeSky(device, shader).createView({dimension: 'cube'})},
                {
                    binding: 1,
                    resource: device.createSampler({
                        magFilter: 'linear',
                        minFilter: 'linear',
                        addressModeU: 'clamp-to-edge',
                        addressModeV: 'clamp-to-edge',
                    }),
                },
            ],
        }),
    };
    /** @param {GPURenderPipeline} pipeline */
    const bodyGroups = (pipeline) => ({
        pipeline,
        frame: frameGroup(pipeline),
        data: groupOf(pipeline, 1, bodyBuffer),
        baked: device.createBindGroup({layout: pipeline.getBindGroupLayout(2), entries: surfaces.entries()}),
    });
    const bodyModes = bodyPipelines.map(bodyGroups);
    const ring = {frame: frameGroup(ringPipeline), data: groupOf(ringPipeline, 1, bodyBuffer)};
    const ship = {
        frame: frameGroup(shipPipeline),
        shadow: receiverGroup(shipPipeline),
        data: groupOf(shipPipeline, 1, shipBuffer),
        caster: casterGroup(shipBuffer),
        raider: groupOf(shipPipeline, 1, raiderBuffer),
        wrecks: wreckBuffers.map((buffer) => groupOf(shipPipeline, 1, buffer)),
        wreckCasters: wreckBuffers.map(casterGroup),
        stations: stationBuffers.map((buffer) => groupOf(shipPipeline, 1, buffer)),
        stationCasters: stationBuffers.map(casterGroup),
        traffic: trafficBuffers.map((buffer) => groupOf(shipPipeline, 1, buffer)),
    };
    const plume = {
        frame: frameGroup(plumePipeline),
        data: groupOf(plumePipeline, 1, plumeBuffer),
        raider: groupOf(plumePipeline, 1, raiderPlumeBuffer),
        traffic: trafficPlumeBuffers.map((buffer) => groupOf(plumePipeline, 1, buffer)),
    };
    const rock = {frame: frameGroup(rockPipeline), shadow: receiverGroup(rockPipeline)};
    const belt = {frame: frameGroup(beltPipeline), data: groupOf(beltPipeline, 1, orbitBuffer, beltBuffer)};
    const dust = {frame: frameGroup(dustPipeline), data: dustBuffers.map((buffer) => groupOf(dustPipeline, 1, buffer))};
    const rcs = {frame: frameGroup(rcsPipeline), data: groupOf(rcsPipeline, 1, rcsBuffer)};
    const spark = {frame: frameGroup(sparkPipeline), data: groupOf(sparkPipeline, 1, sparkBuffer)};

    /** Each small body drawn as a mesh keeps its buffers, made on first sight. */
    /** @type {Map<string, {mesh: GpuMesh, uniforms: GPUBuffer, group: GPUBindGroup}>} */
    const rocks = new Map();
    /** @param {import('../types.js').BodyDef} def */
    const rockFor = (def) => {
        let entry = rocks.get(def.name);
        if (!entry) {
            const mesh = uploadMesh(device, shapeModel(/** @type {import('../types.js').Shape} */ (def.look.shape)).mesh);
            const uniforms = uniform(ROCK_FLOATS * 4, `rock ${def.name}`);
            entry = {mesh, uniforms, group: groupOf(rockPipeline, 1, uniforms)};
            rocks.set(def.name, entry);
        }
        return entry;
    };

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
        const targets = post.targetsFor(size);
        const pose = cameraPose(game);
        const cockpit = game.camera.view === 'cockpit';
        device.queue.writeBuffer(frameBuffer, 0, frameUniforms(game, pose, size, seconds));
        const bodies = bodyInstances(game, pose, size);
        const baked = surfaces.prepare(bodies, size.height / 2 / Math.tan(pose.fovY / 2));
        device.queue.writeBuffer(bodyBuffer, 0, bodies.data.subarray(0, Math.min(bodies.count, MAX_BODIES) * BODY_FLOATS));
        const shipBlock = shipUniforms(game, pose);
        device.queue.writeBuffer(shipBuffer, 0, shipBlock);
        device.queue.writeBuffer(beltBuffer, 0, beltUniforms(game, pose));
        const jets = cockpit ? null : rcsUniforms(game, pose, seconds);
        if (jets) {
            device.queue.writeBuffer(rcsBuffer, 0, jets.data);
        }
        const dusts = dustUniforms(game, pose, seconds);
        for (const [k, data] of dusts.entries()) {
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
        const exhaust = plumeUniforms(game, pose, seconds);
        if (exhaust) {
            device.queue.writeBuffer(plumeBuffer, 0, exhaust);
        }
        const shipAt = [shipBlock[12], shipBlock[13], shipBlock[14]];
        const nearStation = stations.some(
            ({data}) => Math.hypot(data[12] - shipAt[0], data[13] - shipAt[1], data[14] - shipAt[2]) < STATION_SHADOW_RANGE,
        );
        const light = shadowUniforms(game, pose, nearStation);
        device.queue.writeBuffer(shadowBuffer, 0, light);

        const encoder = device.createCommandEncoder();
        surfaces.encode(encoder);
        const caster = encoder.beginRenderPass({
            colorAttachments: [],
            depthStencilAttachment: {view: shadowView, depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 1},
        });
        if (light[18] > 0) {
            caster.setPipeline(casterPipeline);
            caster.setBindGroup(0, casterLight);
            /** @param {GpuMesh} mesh @param {GPUBindGroup} group */
            const cast = (mesh, group) => {
                caster.setBindGroup(1, group);
                caster.setVertexBuffer(0, mesh.positions);
                caster.setIndexBuffer(mesh.indices, 'uint32');
                caster.drawIndexed(mesh.count);
            };
            cast(hullFor(game.ship), ship.caster);
            for (const {index} of stations) {
                cast(stationMeshes[index], ship.stationCasters[index]);
            }
            for (const k of wrecks.keys()) {
                cast(hulkMesh, ship.wreckCasters[k]);
            }
        }
        caster.end();

        const scene = encoder.beginRenderPass({
            colorAttachments: [{view: targets.msaaView, loadOp: 'clear', storeOp: 'store', clearValue: {r: 0, g: 0, b: 0, a: 0}}],
            depthStencilAttachment: {view: targets.depthView, depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 0},
        });
        scene.setPipeline(skyPipeline);
        scene.setBindGroup(0, sky.frame);
        scene.setBindGroup(1, sky.textures);
        scene.draw(3);
        /** Sets the ship pipeline with the frame and shadow groups every hull shares. */
        const hullPass = () => {
            scene.setPipeline(shipPipeline);
            scene.setBindGroup(0, ship.frame);
            scene.setBindGroup(2, ship.shadow);
        };
        if (game.started) {
            // The player's ship first: nearest of all, so whatever it hides fails the depth test before it is shaded.
            // From the pilot's seat the hull is all around; draw the cockpit instead.
            hullPass();
            scene.setBindGroup(1, ship.data);
            drawHull(scene, cockpit ? cockpits[game.ship.classId] : hullFor(game.ship));
        }
        scene.setPipeline(beltPipeline);
        scene.setBindGroup(0, belt.frame);
        scene.setBindGroup(1, belt.data);
        scene.draw(4, orbits.count);
        if (wrecks.length > 0) {
            hullPass();
            for (const k of wrecks.keys()) {
                scene.setBindGroup(1, ship.wrecks[k]);
                drawHull(scene, hulkMesh);
            }
        }
        if (raider) {
            hullPass();
            scene.setBindGroup(1, ship.raider);
            drawHull(scene, trafficMeshes.torch);
            if (raider.plume) {
                scene.setPipeline(plumePipeline);
                scene.setBindGroup(0, plume.frame);
                scene.setBindGroup(1, plume.raider);
                scene.draw(36);
            }
        }
        if (sparks.count > 0) {
            scene.setPipeline(sparkPipeline);
            scene.setBindGroup(0, spark.frame);
            scene.setBindGroup(1, spark.data);
            scene.draw(4, sparks.count);
        }
        if (traffic.length > 0) {
            hullPass();
            for (const [k, t] of traffic.entries()) {
                scene.setBindGroup(1, ship.traffic[k]);
                drawHull(scene, trafficMeshes[t.classId]);
            }
            scene.setPipeline(plumePipeline);
            scene.setBindGroup(0, plume.frame);
            for (const [k, t] of traffic.entries()) {
                if (t.plume) {
                    scene.setBindGroup(1, plume.traffic[k]);
                    scene.draw(36);
                }
            }
        }
        if (stations.length > 0) {
            hullPass();
            for (const {index} of stations) {
                scene.setBindGroup(1, ship.stations[index]);
                drawHull(scene, stationMeshes[index]);
            }
        }
        if (bodies.rocks.length > 0) {
            scene.setPipeline(rockPipeline);
            scene.setBindGroup(0, rock.frame);
            scene.setBindGroup(2, rock.shadow);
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
            const count = Math.min(bodies.count, MAX_BODIES);
            // In record order: the baked body with the pipeline its mode needs, the rest procedurally.
            const modeOf = (/** @type {number} */ k) => (k === baked?.record ? baked.mode : PROCEDURAL_ONLY);
            for (let from = 0; from < count; ) {
                let to = from + 1;
                while (to < count && modeOf(to) === modeOf(from)) {
                    to++;
                }
                const groups = bodyModes[modeOf(from)];
                scene.setPipeline(groups.pipeline);
                scene.setBindGroup(0, groups.frame);
                scene.setBindGroup(1, groups.data);
                scene.setBindGroup(2, groups.baked);
                scene.draw(4, to - from, 0, from);
                from = to;
            }
            scene.setPipeline(ringPipeline);
            scene.setBindGroup(0, ring.frame);
            scene.setBindGroup(1, ring.data);
            for (const index of bodies.ringed) {
                scene.draw(4, 1, 0, index);
            }
        }
        if (game.started) {
            if (jets) {
                scene.setPipeline(rcsPipeline);
                scene.setBindGroup(0, rcs.frame);
                scene.setBindGroup(1, rcs.data);
                scene.draw(4, jets.count * JET_SPRITES);
            }
            if (dusts.some((d) => d[3] > 0)) {
                scene.setPipeline(dustPipeline);
                scene.setBindGroup(0, dust.frame);
                for (const [k, d] of dusts.entries()) {
                    if (d[3] > 0) {
                        scene.setBindGroup(1, dust.data[k]);
                        scene.draw(4, DUST_COUNT);
                    }
                }
            }
            if (exhaust) {
                scene.setPipeline(plumePipeline);
                scene.setBindGroup(0, plume.frame);
                scene.setBindGroup(1, plume.data);
                scene.draw(36);
            }
        }
        scene.end();
        post.encode(encoder, targets, context.getCurrentTexture().createView(), {dt, seconds, cockpit});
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
