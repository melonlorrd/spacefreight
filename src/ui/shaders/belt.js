// WGSL for the charted small bodies seen from afar: each instance solves Kepler's equation in the vertex shader and
// becomes a point of light whose brightness follows the H magnitude system.

import {FRAME_WGSL} from './common.js';

/** Floats per charted body in the storage buffer; must match BELT_WGSL's Orbit struct. */
export const ORBIT_FLOATS = 8;
/** Floats in the Belt uniform block. */
export const BELT_FLOATS = 8;

export const BELT_WGSL = /* wgsl */ `
${FRAME_WGSL}

struct Orbit {
    // a in m, e, i, node (rad)
    shape: vec4f,
    // argument of periapsis, mean anomaly at the catalogue epoch (rad), mean motion (rad/s), absolute magnitude H
    phase: vec4f,
};
struct Belt {
    // camera position relative to the Sun (xyz, m), seconds since the catalogue epoch (w)
    eye: vec4f,
    // brightest magnitude any point is drawn at within reach (x), that reach in m (y)
    floor: vec4f,
};
@group(1) @binding(0) var<storage, read> orbits: array<Orbit>;
@group(1) @binding(1) var<uniform> belt: Belt;

struct Varyings {
    @builtin(position) position: vec4f,
    @location(0) offset: vec2f,
    @location(1) radiance: f32,
};

const SIGMA = 0.8;
/** Irradiance of a magnitude-0 source, W/m^2. */
const ZERO_MAG = 2.5e-8;
const AU = 1.495978707e11;

fn heliocentric(o: Orbit, t: f32) -> vec3f {
    let e = o.shape.y;
    let m = o.phase.y + o.phase.z * t;
    let mw = m - 6.2831853 * floor(m / 6.2831853 + 0.5);
    var ea = mw + e * sin(mw);
    for (var k = 0; k < 6; k++) {
        ea -= (ea - e * sin(ea) - mw) / (1.0 - e * cos(ea));
    }
    let a = o.shape.x;
    let xp = a * (cos(ea) - e);
    let yp = a * sqrt(1.0 - e * e) * sin(ea);
    let cw = cos(o.phase.x);
    let sw = sin(o.phase.x);
    let ci = cos(o.shape.z);
    let si = sin(o.shape.z);
    let co = cos(o.shape.w);
    let so = sin(o.shape.w);
    let x1 = cw * xp - sw * yp;
    let y1 = sw * xp + cw * yp;
    return vec3f(co * x1 - so * ci * y1, so * x1 + co * ci * y1, si * y1);
}

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Varyings {
    let o = orbits[instance];
    let p = heliocentric(o, belt.eye.w);
    let rel = p - belt.eye.xyz;
    let delta = length(rel);
    let r = length(p);
    // Apparent magnitude: H + 5 log10(r Δ / AU²), plus a linear phase darkening.
    let cosPhase = dot(p, rel) / max(r * delta, 1.0);
    let phase = degrees(acos(clamp(cosPhase, -1.0, 1.0)));
    var magnitude = o.phase.w + 5.0 * log(r * delta / (AU * AU)) / log(10.0) + 0.03 * phase;
    // Bend: within reach a body is drawn no fainter than the floor magnitude, so the belt shows as a sparse field
    // around the ship as a long exposure would, not as the near-empty black it is to the eye.
    if (delta < belt.floor.y) {
        magnitude = min(magnitude, belt.floor.x);
    }
    let irradiance = ZERO_MAG * pow(10.0, -0.4 * magnitude);
    let corner = vec2f(f32(vertex & 1u), f32((vertex >> 1u) & 1u)) * 2.0 - 1.0;
    let clip = frame.proj * frame.view * vec4f(rel, 1.0);
    var out: Varyings;
    let reach = SIGMA * 4.0;
    out.position = clip + vec4f(corner * reach * 2.0 * frame.viewport.zw * clip.w, 0.0, 0.0);
    out.offset = corner * reach;
    // Peak radiance of a Gaussian spot of this flux, sigma in pixels converted to radians.
    let sigma = SIGMA / frame.pixel.y;
    out.radiance = irradiance / (2.0 * PI * sigma * sigma);
    if (clip.w <= 0.0) {
        out.position = vec4f(2.0, 2.0, 2.0, 1.0);
    }
    return out;
}

@fragment
fn fragmentMain(in: Varyings) -> @location(0) vec4f {
    let d2 = dot(in.offset, in.offset);
    let weight = exp(-d2 / (2.0 * SIGMA * SIGMA));
    return vec4f(preExpose(vec3f(0.85, 0.82, 0.78) * in.radiance * weight), 0.0);
}
`;
