// WGSL that bakes one body's surface into cube maps (ui/surfaces.js): one face a pass, then a mip chain.

import {FRAME_WGSL, NOISE_WGSL} from './common.js';
import {BAKE_SIZE, BODY_STRUCT, SURFACE_WGSL} from './surface.js';

/** The procedural surface of bodies[bake.index] on one cube face, at the detail of a texel. */
export const SURFACE_BAKE_WGSL = /* wgsl */ `
${FRAME_WGSL}
${NOISE_WGSL}
${BODY_STRUCT}
${SURFACE_WGSL}

struct Bake {
    index: u32,
    face: u32,
};
@group(2) @binding(0) var<uniform> bake: Bake;

struct Output {
    @location(0) albedo: vec4f,
    @location(1) detail: vec4f,
    @location(2) clouds: vec4f,
};

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32) -> @builtin(position) vec4f {
    let corner = vec2f(f32((vertex << 1u) & 2u), f32(vertex & 2u));
    return vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
}

/** The direction through uv in [-1, 1] on a cube face, in WebGPU's face order and orientation. */
fn faceDirection(face: u32, uv: vec2f) -> vec3f {
    switch face {
        case 0u: { return vec3f(1.0, -uv.y, -uv.x); }
        case 1u: { return vec3f(-1.0, -uv.y, uv.x); }
        case 2u: { return vec3f(uv.x, 1.0, uv.y); }
        case 3u: { return vec3f(uv.x, -1.0, -uv.y); }
        case 4u: { return vec3f(uv.x, -uv.y, 1.0); }
        default: { return vec3f(-uv.x, -uv.y, -1.0); }
    }
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> Output {
    let body = bodies[bake.index];
    let q = normalize(faceDirection(bake.face, position.xy / f32(${BAKE_SIZE}) * 2.0 - 1.0));
    let stored = bakeSurface(surfaceOf(body, q, BAKE_TEXEL, true), q);
    var out: Output;
    out.albedo = stored[0];
    out.detail = stored[1];
    out.clouds = vec4f(select(0.0, cloudCover(q, BAKE_TEXEL), u32(body.accent.w) == STYLE_EARTH), 0.0, 0.0, 1.0);
    return out;
}
`;

/** One mip level of the three bake textures from the level above: each texel the mean of the four beneath it. */
export const BAKE_MIP_WGSL = /* wgsl */ `
@group(0) @binding(0) var albedo: texture_2d<f32>;
@group(0) @binding(1) var detail: texture_2d<f32>;
@group(0) @binding(2) var clouds: texture_2d<f32>;
@group(0) @binding(3) var linearSampler: sampler;

struct Output {
    @location(0) albedo: vec4f,
    @location(1) detail: vec4f,
    @location(2) clouds: vec4f,
};

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32) -> @builtin(position) vec4f {
    let corner = vec2f(f32((vertex << 1u) & 2u), f32(vertex & 2u));
    return vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> Output {
    let uv = position.xy * 2.0 / vec2f(textureDimensions(albedo));
    var out: Output;
    out.albedo = textureSampleLevel(albedo, linearSampler, uv, 0.0);
    out.detail = textureSampleLevel(detail, linearSampler, uv, 0.0);
    out.clouds = textureSampleLevel(clouds, linearSampler, uv, 0.0);
    return out;
}
`;
