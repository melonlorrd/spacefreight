// WGSL for the small bright things of a fight: missile motors, coilgun tracers and the flash of a hit. Each is a
// soft additive sprite at a camera-relative position with a size and a radiance.

import {FRAME_WGSL} from './common.js';

/** Sprites drawn at most; floats per sprite. */
export const MAX_SPARKS = 64;
export const SPARK_FLOATS = 8;

export const SPARKS_WGSL = /* wgsl */ `
${FRAME_WGSL}

struct Spark {
    // camera-relative position (xyz), radius in m (w)
    at: vec4f,
    // colour (rgb), radiance (w)
    light: vec4f,
};
@group(1) @binding(0) var<storage, read> sparks: array<Spark>;

struct Varyings {
    @builtin(position) position: vec4f,
    @location(0) offset: vec2f,
    @location(1) colour: vec3f,
};

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) i: u32) -> Varyings {
    let spark = sparks[i];
    let corner = vec2f(f32(vertex & 1u), f32((vertex >> 1u) & 1u)) * 2.0 - 1.0;
    let right = vec3f(frame.view[0][0], frame.view[1][0], frame.view[2][0]);
    let up = vec3f(frame.view[0][1], frame.view[1][1], frame.view[2][1]);
    // Never smaller than about two pixels, so a far missile still shows as a point.
    let distance = length(spark.at.xyz);
    let radius = max(spark.at.w, distance * 2.0 / frame.pixel.y);
    let world = spark.at.xyz + (right * corner.x + up * corner.y) * radius;
    var out: Varyings;
    out.position = frame.proj * frame.view * vec4f(world, 1.0);
    out.offset = corner;
    // A sprite grown to stay visible keeps its total light: dimmer as it spreads.
    let spread = (spark.at.w / radius) * (spark.at.w / radius);
    out.colour = spark.light.rgb * spark.light.w * spread;
    return out;
}

@fragment
fn fragmentMain(in: Varyings) -> @location(0) vec4f {
    let weight = exp(-dot(in.offset, in.offset) * 3.0);
    return vec4f(preExpose(in.colour * weight), 0.0);
}
`;
