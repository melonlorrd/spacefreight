// WGSL for the sky: a compute shader bakes stars and the Milky Way into a cube map once, and a fullscreen pass draws it.

import {FRAME_WGSL, NOISE_WGSL} from './common.js';

/** Cube face size in texels. */
export const SKY_SIZE = 2048;

/**
 * Bake: one thread per texel of the six faces. Galaxy holds the galactic north pole and centre as ecliptic unit
 * vectors. Radiance is in W m^-2 sr^-1, not pre-exposed: the draw pass applies exposure.
 */
export const SKY_BAKE_WGSL = /* wgsl */ `
${NOISE_WGSL}

struct Galaxy {
    pole: vec4f,
    centre: vec4f,
};
@group(0) @binding(0) var sky: texture_storage_2d_array<rgba16float, write>;
@group(0) @binding(1) var<uniform> galaxy: Galaxy;

const SIZE = ${SKY_SIZE}u;
const CELL = 4u;
const LIMIT_MAG = 9.5;
/** Probability that a 4x4-texel cell holds a star brighter than LIMIT_MAG, before galactic concentration. */
const STAR_CHANCE = 0.09;
/** Irradiance of a magnitude-0 star, W/m^2 (visual band, roughly Vega). */
const ZERO_MAG = 2.5e-8;
const SEED = 1987u;
const PI = 3.14159265358979;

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

fn galacticLatitude(dir: vec3f) -> f32 {
    return asin(clamp(dot(dir, galaxy.pole.xyz), -1.0, 1.0));
}

/** Galactic longitude in [-pi, pi], 0 toward the centre. */
fn galacticLongitude(dir: vec3f) -> f32 {
    let x = galaxy.centre.xyz;
    let y = cross(galaxy.pole.xyz, x);
    return atan2(dot(dir, y), dot(dir, x));
}

/** Diffuse Milky Way radiance: a thin disc, a bulge toward the centre, star clouds and dark dust lanes. */
fn milkyWay(dir: vec3f) -> vec3f {
    let b = galacticLatitude(dir);
    let l = galacticLongitude(dir);
    let thickness = radians(5.0) + radians(4.0) * (1.0 - cos(l)) * 0.5;
    let disc = exp(-abs(b) / thickness) * (0.35 + 0.65 * pow(max(cos(l * 0.5), 0.0), 2.0));
    let bulge = exp(-(l * l + b * b * 2.5) / (radians(14.0) * radians(14.0))) * 1.4;
    let clouds = 0.55 + 0.9 * max(fbm(dir * 9.0, SEED + 3u, 6.0), -0.4);
    let lanes = smoothstep(0.35, 0.8, ridged(dir * vec3f(6.0, 6.0, 6.0) + vec3f(2.0), SEED + 5u, 5.0));
    let dust = 1.0 - 0.85 * lanes * exp(-abs(b) / radians(4.0));
    let warm = vec3f(1.0, 0.82, 0.62);
    let cool = vec3f(0.78, 0.85, 1.0);
    let tint = mix(cool, warm, clamp(bulge * 1.5 + 0.2, 0.0, 1.0));
    return tint * (disc * clouds * dust + bulge * dust) * 2.2e-5;
}

/** Star colour temperature, weighted toward what a magnitude-limited sky really shows. */
fn starTemperature(u: f32) -> f32 {
    if (u < 0.12) { return mix(3100.0, 3900.0, u / 0.12); }
    if (u < 0.45) { return mix(3900.0, 5300.0, (u - 0.12) / 0.33); }
    if (u < 0.7) { return mix(5300.0, 6500.0, (u - 0.45) / 0.25); }
    if (u < 0.9) { return mix(6500.0, 9500.0, (u - 0.7) / 0.2); }
    return mix(9500.0, 25000.0, (u - 0.9) / 0.1);
}

fn blackbodyColour(kelvin: f32) -> vec3f {
    let lambda = vec3f(610e-9, 550e-9, 465e-9);
    let planck = 1.0 / (pow(lambda, vec3f(5.0)) * (exp(1.4388e-2 / (lambda * kelvin)) - 1.0));
    return planck / dot(planck, vec3f(0.2126, 0.7152, 0.0722));
}

@compute @workgroup_size(8, 8, 1)
fn bake(@builtin(global_invocation_id) id: vec3u) {
    if (id.x >= SIZE || id.y >= SIZE) {
        return;
    }
    let face = id.z;
    let texel = vec2f(id.xy) + 0.5;
    let uv = texel / f32(SIZE) * 2.0 - 1.0;
    let dir = normalize(faceDirection(face, uv));
    // Solid angle of this texel: (2 / size)^2 / (1 + u^2 + v^2)^(3/2).
    let omega = pow(2.0 / f32(SIZE), 2.0) / pow(1.0 + dot(uv, uv), 1.5);
    var radiance = milkyWay(dir) + vec3f(1.2e-7);
    let cell = vec2i(id.xy / CELL);
    let sigma = 0.55;
    for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
            let c = cell + vec2i(dx, dy);
            let r = hash33(vec3i(c, i32(face)), SEED);
            let centreDir = normalize(faceDirection(face, (vec2f(c) + 0.5) * f32(CELL) / f32(SIZE) * 2.0 - 1.0));
            let plane = exp(-abs(galacticLatitude(centreDir)) / radians(18.0));
            if (r.x > STAR_CHANCE * (0.45 + 1.6 * plane)) {
                continue;
            }
            let more = hash33(vec3i(c, i32(face) + 16), SEED);
            let at = (vec2f(c) + more.xy) * f32(CELL);
            let d = texel - at;
            let weight = exp(-dot(d, d) / (2.0 * sigma * sigma)) / (2.0 * PI * sigma * sigma);
            if (weight < 1e-6) {
                continue;
            }
            let magnitude = LIMIT_MAG + log(max(r.y, 1e-7)) / log(10.0) / 0.47;
            let irradiance = ZERO_MAG * pow(10.0, -0.4 * magnitude);
            radiance += blackbodyColour(starTemperature(r.z)) * irradiance / omega * weight;
        }
    }
    textureStore(sky, vec2i(id.xy), face, vec4f(radiance, 1.0));
}
`;

/**
 * Draws the baked sky behind everything, alpha 0 so metering ignores it.
 *
 * Bend: the stars are shown as a dark-adapted eye sees them, not as the scene's camera exposure would. The sky has its
 * own exposure, dimmed only as the fourth root of how far a bright subject pulls the camera's exposure down (glare).
 * Its brightness is compressed as L^0.55, as perception compresses it, so sixth-magnitude stars show beside first.
 * Physically a camera exposed for a sunlit hull records no stars at all; here they stay, 10 to 100 times too bright
 * against the hull.
 */
export const SKY_DRAW_WGSL = /* wgsl */ `
${FRAME_WGSL}

/** The eye's exposure for the night sky; glare from bright subjects scales it by (exposure / this)^GLARE_POWER. */
const STAR_EXPOSURE = 600.0;
const GLARE_POWER = 0.2;
const STAR_GAMMA = 0.5;

@group(1) @binding(0) var skyMap: texture_cube<f32>;
@group(1) @binding(1) var skySampler: sampler;

@vertex
fn vertexMain(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
    let xy = vec2f(f32((index << 1u) & 2u), f32(index & 2u)) * 2.0 - 1.0;
    return vec4f(xy, 0.0, 1.0);
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let dir = viewRay(position.xy);
    let radiance = textureSampleLevel(skyMap, skySampler, dir, 0.0).rgb;
    let glare = pow(clamp(exposure[0] / STAR_EXPOSURE, 1e-4, 1.0), GLARE_POWER);
    let seen = radiance * STAR_EXPOSURE * glare;
    let luminance = max(dot(seen, vec3f(0.2126, 0.7152, 0.0722)), 1e-12);
    // Compress brightness, keep colour.
    let shown = seen * (pow(luminance, STAR_GAMMA) / luminance);
    return vec4f(min(shown, vec3f(MAX_HALF)), 0.0);
}
`;
