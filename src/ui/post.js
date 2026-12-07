// After the scene: resolve the multisampled HDR image, meter and adapt exposure, bloom, and tonemap to the canvas.

import {DEPTH_FORMAT, HDR_FORMAT, SAMPLES} from './gpukit.js';
import {BINS, DOWNSAMPLE_WGSL, EXPOSURE_WGSL, RESOLVE_WGSL, TONEMAP_WGSL, UPSAMPLE_WGSL} from './shaders/post.js';

const BLOOM_LEVELS = 6;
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
 * @param {GPUDevice} device
 * @param {(code: string, label: string) => GPUShaderModule} shader
 * @param {GPUTextureFormat} format the canvas format
 */
export function createPost(device, shader, format) {
    const uniform = (/** @type {number} */ size, /** @type {string} */ label) =>
        device.createBuffer({size, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label});
    const exposureBuffer = device.createBuffer({size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, label: 'exposure'});
    device.queue.writeBuffer(exposureBuffer, 0, Float32Array.of(1e-2, 0, 0, 0));
    const shared = {
        exposureBuffer,
        histogramBuffer: device.createBuffer({size: (BINS + 1) * 4, usage: GPUBufferUsage.STORAGE, label: 'histogram'}),
        meteringBuffer: uniform(16, 'metering'),
        gradeBuffer: uniform(16, 'grade'),
        linear: device.createSampler({
            magFilter: 'linear',
            minFilter: 'linear',
            addressModeU: 'clamp-to-edge',
            addressModeV: 'clamp-to-edge',
        }),
    };
    const exposureModule = shader(EXPOSURE_WGSL, 'exposure');
    /** @param {string} code @param {string} label @param {GPUTextureFormat} target @param {GPUBlendState} [blend] */
    const fullscreen = (code, label, target, blend) => {
        const module = shader(code, label);
        return device.createRenderPipeline({
            layout: 'auto',
            vertex: {module, entryPoint: 'vertexMain'},
            fragment: {module, entryPoint: 'fragmentMain', targets: [{format: target, blend}]},
            label,
        });
    };
    const pipelines = {
        meterPipeline: device.createComputePipeline({
            layout: 'auto',
            compute: {module: exposureModule, entryPoint: 'meter'},
            label: 'meter',
        }),
        adaptPipeline: device.createComputePipeline({
            layout: 'auto',
            compute: {module: exposureModule, entryPoint: 'adapt'},
            label: 'adapt',
        }),
        downPipeline: fullscreen(DOWNSAMPLE_WGSL, 'downsample', HDR_FORMAT),
        resolvePipeline: fullscreen(RESOLVE_WGSL, 'resolve', HDR_FORMAT),
        upPipeline: fullscreen(UPSAMPLE_WGSL, 'upsample', HDR_FORMAT, {
            color: {srcFactor: 'one', dstFactor: 'one'},
            alpha: {srcFactor: 'one', dstFactor: 'one'},
        }),
        tonePipeline: fullscreen(TONEMAP_WGSL, 'tonemap', format),
    };
    /** @type {ReturnType<typeof createTargets> | null} */
    let targets = null;

    return {
        exposureBuffer,
        /**
         * The render targets for a scene of this size, remade when it changes.
         * @param {{width: number, height: number}} size
         */
        targetsFor(size) {
            if (!targets || targets.width !== size.width || targets.height !== size.height) {
                targets?.destroy();
                targets = createTargets(device, size, pipelines, shared);
            }
            return targets;
        },
        /**
         * Records everything after the scene pass, ending on the canvas.
         * @param {GPUCommandEncoder} encoder
         * @param {ReturnType<typeof createTargets>} t
         * @param {GPUTextureView} canvas
         * @param {{dt: number, seconds: number, cockpit: boolean}} frame
         */
        encode(encoder, t, canvas, {dt, seconds, cockpit}) {
            device.queue.writeBuffer(
                shared.meteringBuffer,
                0,
                Float32Array.of(Math.min(dt, 0.25), SKY_KEY, SUBJECT_WHITE, cockpit ? CABIN_KEY : 0),
            );
            device.queue.writeBuffer(
                shared.gradeBuffer,
                0,
                Float32Array.of(BLOOM_STRENGTH / BLOOM_LEVELS, GRAIN, seconds % 1000, VIGNETTE),
            );
            const resolve = encoder.beginRenderPass({colorAttachments: [{view: t.hdrView, loadOp: 'clear', storeOp: 'store'}]});
            resolve.setPipeline(pipelines.resolvePipeline);
            resolve.setBindGroup(0, t.resolveGroup);
            resolve.draw(3);
            resolve.end();

            const compute = encoder.beginComputePass();
            compute.setPipeline(pipelines.meterPipeline);
            compute.setBindGroup(0, t.meterGroup);
            compute.dispatchWorkgroups(Math.ceil(t.width / 32), Math.ceil(t.height / 32));
            compute.setPipeline(pipelines.adaptPipeline);
            compute.setBindGroup(0, t.adaptGroup);
            compute.dispatchWorkgroups(1);
            compute.end();

            for (let level = 0; level < BLOOM_LEVELS; level++) {
                const pass = encoder.beginRenderPass({colorAttachments: [{view: t.bloomViews[level], loadOp: 'clear', storeOp: 'store'}]});
                pass.setPipeline(pipelines.downPipeline);
                pass.setBindGroup(0, t.downGroups[level]);
                pass.draw(3);
                pass.end();
            }
            for (let level = BLOOM_LEVELS - 1; level > 0; level--) {
                const pass = encoder.beginRenderPass({
                    colorAttachments: [{view: t.bloomViews[level - 1], loadOp: 'load', storeOp: 'store'}],
                });
                pass.setPipeline(pipelines.upPipeline);
                pass.setBindGroup(0, t.upGroups[level]);
                pass.draw(3);
                pass.end();
            }
            const tone = encoder.beginRenderPass({
                colorAttachments: [{view: canvas, loadOp: 'clear', storeOp: 'store', clearValue: {r: 0, g: 0, b: 0, a: 1}}],
            });
            tone.setPipeline(pipelines.tonePipeline);
            tone.setBindGroup(0, t.toneGroup);
            tone.draw(3);
            tone.end();
        },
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
