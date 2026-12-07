// Small GPU helpers shared by the renderer's parts: target formats, mesh upload and drawing, and scene pipelines.

export const HDR_FORMAT = 'rgba16float';
export const DEPTH_FORMAT = 'depth32float';
/** Samples a pixel for the 3D scene: 4x MSAA smooths every edge of hulls, rocks and stations. */
export const SAMPLES = 4;

/** Light that adds to what is behind it: plumes, jets, dust, sparks and the belt. */
export const ADD = /** @type {GPUBlendState} */ ({
    color: {srcFactor: 'one', dstFactor: 'one'},
    alpha: {srcFactor: 'zero', dstFactor: 'one'},
});
/** Premultiplied colour over what is behind it: bodies and rings. */
export const OVER = /** @type {GPUBlendState} */ ({
    color: {srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add'},
    alpha: {srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add'},
});

/** Vertex layouts: the hull meshes' positions, normals, materials and wires; the rock meshes' positions and normals. */
export const HULL_BUFFERS = /** @type {GPUVertexBufferLayout[]} */ ([
    {arrayStride: 12, attributes: [{shaderLocation: 0, offset: 0, format: 'float32x3'}]},
    {arrayStride: 12, attributes: [{shaderLocation: 1, offset: 0, format: 'float32x3'}]},
    {arrayStride: 4, attributes: [{shaderLocation: 2, offset: 0, format: 'float32'}]},
    {arrayStride: 4, attributes: [{shaderLocation: 3, offset: 0, format: 'float32'}]},
]);
export const ROCK_BUFFERS = HULL_BUFFERS.slice(0, 2);

/**
 * A pipeline drawing into the multisampled HDR scene with reversed-Z depth.
 * @param {GPUDevice} device
 * @param {GPUShaderModule} module
 * @param {string} label
 * @param {{blend?: GPUBlendState, topology?: GPUPrimitiveTopology, cullMode?: GPUCullMode, depthWrite?: boolean,
 *   depthCompare?: GPUCompareFunction, buffers?: GPUVertexBufferLayout[], alphaToCoverage?: boolean,
 *   constants?: Record<string, number>}} [options]
 */
export function scenePipeline(device, module, label, options = {}) {
    const {
        blend,
        topology = 'triangle-strip',
        cullMode,
        depthWrite = false,
        depthCompare = 'greater',
        buffers,
        alphaToCoverage,
        constants,
    } = options;
    return device.createRenderPipeline({
        layout: 'auto',
        vertex: {module, entryPoint: 'vertexMain', buffers},
        fragment: {module, entryPoint: 'fragmentMain', targets: [{format: HDR_FORMAT, blend}], constants},
        primitive: {topology, cullMode, frontFace: 'ccw'},
        depthStencil: {format: DEPTH_FORMAT, depthWriteEnabled: depthWrite, depthCompare},
        multisample: {count: SAMPLES, alphaToCoverageEnabled: alphaToCoverage},
        label,
    });
}

/**
 * @param {GPUDevice} device
 * @param {import('../core/meshkit.js').Mesh} mesh
 */
export function uploadMesh(device, mesh) {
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

/** @typedef {ReturnType<typeof uploadMesh>} GpuMesh */

/**
 * Draws a hull mesh with the ship pipeline already set.
 * @param {GPURenderPassEncoder} pass
 * @param {GpuMesh} mesh
 */
export function drawHull(pass, mesh) {
    pass.setVertexBuffer(0, mesh.positions);
    pass.setVertexBuffer(1, mesh.normals);
    pass.setVertexBuffer(2, mesh.materials);
    pass.setVertexBuffer(3, mesh.wires);
    pass.setIndexBuffer(mesh.indices, 'uint32');
    pass.drawIndexed(mesh.count);
}
