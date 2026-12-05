// WebGPU setup: adapter, device and canvas context, with validation errors reported to the console.

/**
 * @typedef {{device: GPUDevice, context: GPUCanvasContext, format: GPUTextureFormat}} Gpu
 */

/**
 * Opens WebGPU on a canvas. Throws an Error with a reader-facing message when the browser cannot.
 * @param {HTMLCanvasElement} canvas
 * @returns {Promise<Gpu>}
 */
export async function openGpu(canvas) {
    if (!('gpu' in navigator)) {
        throw new Error('This browser does not support WebGPU.');
    }
    const adapter = await navigator.gpu.requestAdapter({powerPreference: 'high-performance'});
    if (!adapter) {
        throw new Error('WebGPU is available, but no graphics adapter was found.');
    }
    const device = await adapter.requestDevice();
    device.addEventListener('uncapturederror', (event) => {
        console.error('WebGPU error:', /** @type {GPUUncapturedErrorEvent} */ (event).error.message);
    });
    device.lost.then((info) => {
        console.error(`WebGPU device lost (${info.reason}): ${info.message}`);
    });
    const context = canvas.getContext('webgpu');
    if (!context) {
        throw new Error('Could not create a WebGPU canvas context.');
    }
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({device, format, alphaMode: 'opaque'});
    return {device, context, format};
}

/**
 * Logs every compilation message of a shader module, so WGSL warnings show up in the console during development.
 * @param {GPUShaderModule} module
 * @param {string} label
 */
export async function reportShader(module, label) {
    const info = await module.getCompilationInfo();
    for (const message of info.messages) {
        const log = message.type === 'error' ? console.error : console.warn;
        log(`WGSL ${message.type} in ${label} at ${message.lineNum}:${message.linePos}: ${message.message}`);
    }
}
