// WGSL for regolith in motion: dust blown off the ground by the drive and RCS near a small body, and the tailings a
// working drill throws out. Each particle's path is ballistic in the body's feeble gravity, worked out from its
// index and the time alone, so there is no particle state to keep.

import {FRAME_WGSL} from './common.js';

/** Floats in the Dust uniform block; must match DUST_WGSL. */
export const DUST_FLOATS = 20;
/** Particles per emitter. */
export const DUST_COUNT = 3000;

export const DUST_WGSL = /* wgsl */ `
${FRAME_WGSL}

struct Dust {
    // camera-relative emitter position (xyz), strength 0..1 (w)
    origin: vec4f,
    // unit up from the ground (xyz), cosine of the cone's half-angle (w)
    up: vec4f,
    // gravity, m/s^2 (xyz), fastest launch speed m/s (w)
    gravity: vec4f,
    // longest life s (x), seconds (y), sunlit radiance of a dense grain cloud (z), unused (w)
    timing: vec4f,
    // unit direction to the Sun (xyz), unused (w)
    sun: vec4f,
};
@group(1) @binding(0) var<uniform> dust: Dust;

struct Varyings {
    @builtin(position) position: vec4f,
    @location(0) offset: vec2f,
    @location(1) radiance: f32,
};

fn hash(n: u32) -> f32 {
    var x = n * 747796405u + 2891336453u;
    x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
    return f32((x >> 22u) ^ x) / 4294967295.0;
}

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) i: u32) -> Varyings {
    let up = dust.up.xyz;
    let helper = select(vec3f(0.0, 0.0, 1.0), vec3f(1.0, 0.0, 0.0), abs(up.z) > 0.9);
    let t = normalize(cross(helper, up));
    let b = cross(up, t);
    let c = mix(dust.up.w, 1.0, hash(i * 4u));
    let s = sqrt(max(1.0 - c * c, 0.0));
    let phi = hash(i * 4u + 1u) * 6.2831853;
    let dir = up * c + (t * cos(phi) + b * sin(phi)) * s;
    let speed = dust.gravity.w * (0.15 + 0.85 * hash(i * 4u + 2u));
    let life = dust.timing.x * (0.4 + 0.6 * hash(i * 4u + 3u));
    let age = fract(dust.timing.y / life + hash(i * 7u + 5u)) * life;
    let p = dust.origin.xyz + dir * speed * age + 0.5 * dust.gravity.xyz * age * age;
    let fade = (1.0 - age / life) * (1.0 - age / life) * dust.origin.w;
    let corner = vec2f(f32(vertex & 1u), f32((vertex >> 1u) & 1u)) * 2.0 - 1.0;
    let clip = frame.proj * frame.view * vec4f(p, 1.0);
    var out: Varyings;
    out.position = clip + vec4f(corner * 2.5 * 2.0 * frame.viewport.zw * clip.w, 0.0, 0.0);
    out.offset = corner;
    // Grains lit by the Sun, forward-scattering a little more when backlit.
    let backlit = 1.0 + 1.5 * max(dot(normalize(p), dust.sun.xyz), 0.0);
    out.radiance = dust.timing.z * fade * backlit;
    if (clip.w <= 0.0 || dust.origin.w <= 0.0) {
        out.position = vec4f(2.0, 2.0, 2.0, 1.0);
    }
    return out;
}

@fragment
fn fragmentMain(in: Varyings) -> @location(0) vec4f {
    let weight = exp(-dot(in.offset, in.offset) * 2.0);
    return vec4f(preExpose(vec3f(0.62, 0.58, 0.52) * in.radiance * weight), 0.0);
}
`;
