// WGSL for RCS jets: each firing nozzle draws a short cone of soft sprites along its exhaust, faint hot gas that
// also scatters sunlight, flickering as the thrusters pulse. Additive, after the hull.

import {FRAME_WGSL} from './common.js';

/** Jets drawn at most, sprites per jet, and floats in the uniform block; must match RCS_WGSL. */
export const MAX_JETS = 32;
export const JET_SPRITES = 6;
export const RCS_FLOATS = 24 + MAX_JETS * 8;

export const RCS_WGSL = /* wgsl */ `
${FRAME_WGSL}

const MAX_JETS = ${MAX_JETS}u;
const SPRITES = ${JET_SPRITES}u;

struct Jet {
    // nozzle mouth in the body frame (xyz), strength 0..1 (w)
    mouth: vec4f,
    // exhaust direction in the body frame (xyz), jet length m (w)
    exhaust: vec4f,
};

struct Rcs {
    // body to world rotation with camera-relative translation
    model: mat4x4f,
    // unit direction to the Sun (xyz), irradiance W/m^2 (w)
    sun: vec4f,
    // seconds (x) for the flicker
    clock: vec4f,
    jets: array<Jet, MAX_JETS>,
};
@group(1) @binding(0) var<uniform> rcs: Rcs;

struct Varyings {
    @builtin(position) position: vec4f,
    @location(0) offset: vec2f,
    @location(1) radiance: f32,
};

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Varyings {
    let jet = rcs.jets[instance / SPRITES];
    let k = f32(instance % SPRITES);
    let along = (k + 0.5) / f32(SPRITES);
    let length = jet.exhaust.w;
    let local = jet.mouth.xyz + jet.exhaust.xyz * length * along;
    let centre = (rcs.model * vec4f(local, 1.0)).xyz;
    // The cone widens as it leaves the nozzle; each sprite is a soft disc facing the camera.
    let size = length * (0.08 + 0.32 * along);
    let corner = vec2f(f32(vertex & 1u), f32((vertex >> 1u) & 1u)) * 2.0 - 1.0;
    let right = vec3f(frame.view[0][0], frame.view[1][0], frame.view[2][0]);
    let up = vec3f(frame.view[0][1], frame.view[1][1], frame.view[2][1]);
    let world = centre + (right * corner.x + up * corner.y) * size;
    var out: Varyings;
    out.position = frame.proj * frame.view * vec4f(world, 1.0);
    out.offset = corner;
    // Hot gas glows faintly near the mouth; the whole jet scatters some sunlight. A pulse flicker on top.
    let flicker = 0.7 + 0.3 * sin(rcs.clock.x * 37.0 + f32(instance / SPRITES) * 12.9898 + along * 9.0);
    let glow = 60.0 * (1.0 - along) * (1.0 - along);
    let scatter = 0.6 * rcs.sun.w / 3.14159265;
    out.radiance = jet.mouth.w * (glow + scatter) * (1.0 - along) * flicker;
    if (jet.mouth.w <= 0.0) {
        out.position = vec4f(2.0, 2.0, 2.0, 1.0);
    }
    return out;
}

@fragment
fn fragmentMain(in: Varyings) -> @location(0) vec4f {
    let weight = exp(-dot(in.offset, in.offset) * 2.5);
    return vec4f(preExpose(vec3f(1.0, 0.93, 0.84) * in.radiance * weight * 0.35), 0.0);
}
`;
