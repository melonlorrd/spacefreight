// WGSL for ships: PBR shading under hard sunlight and planetshine, with procedural panel seams, wear and lit ports.

import {FRAME_WGSL, NOISE_WGSL} from './common.js';

export const SHIP_WGSL = /* wgsl */ `
${FRAME_WGSL}
${NOISE_WGSL}

struct Ship {
    // body to world rotation with camera-relative translation
    model: mat4x4f,
    // unit direction to the Sun (xyz), irradiance after eclipses in W/m^2 (w)
    sun: vec4f,
    // direction to the brightest planet (xyz), its reflected irradiance (w)
    shine: vec4f,
    // planetshine colour (rgb), seed (w)
    shineColor: vec4f,
};
@group(1) @binding(0) var<uniform> ship: Ship;

/** Material ids from here up are inside the cabin; must match INTERIOR in core/shipgen.js. */
const INTERIOR = 8u;
/** Cabin lamp irradiance and its bounce, W/m^2 (sunlight's 1361 W/m^2 is about 120,000 lux). */
const CABIN_IRRADIANCE = 4.0;
const CABIN_BOUNCE = 1.0;
/** The canopy's opening, centred ahead and above the pilot, in the ship's frame. */
const CANOPY_AXIS = vec3f(0.0, 0.5, 0.866);

struct VertexIn {
    @location(0) position: vec3f,
    @location(1) normal: vec3f,
    @location(2) material: f32,
};

struct Varyings {
    @builtin(position) position: vec4f,
    @location(0) world: vec3f,
    @location(1) normal: vec3f,
    @location(2) local: vec3f,
    @location(3) localNormal: vec3f,
    @location(4) @interpolate(flat) material: u32,
};

@vertex
fn vertexMain(in: VertexIn) -> Varyings {
    let world = ship.model * vec4f(in.position, 1.0);
    var out: Varyings;
    out.world = world.xyz;
    out.position = frame.proj * frame.view * world;
    out.normal = (ship.model * vec4f(in.normal, 0.0)).xyz;
    out.local = in.position;
    out.localNormal = in.normal;
    out.material = u32(in.material + 0.5);
    return out;
}

struct Material {
    albedo: vec3f,
    metallic: f32,
    roughness: f32,
    emission: vec3f,
};

/** Panel seams: a grid wrapped around the hull, cut by cellular breaks so plates differ in size. */
fn seams(p: vec3f, n: vec3f) -> f32 {
    let angle = atan2(p.y, p.x);
    let radius = length(p.xy);
    var uv = vec2f(angle * radius, p.z);
    if (abs(n.z) > 0.7) {
        uv = p.xy;
    }
    let plate = vec2f(2.4, 1.6);
    let cell = uv / plate;
    let offset = floor(cell.y) * 0.5;
    let f = fract(vec2f(cell.x + offset, cell.y));
    let edge = min(min(f.x, 1.0 - f.x) * plate.x, min(f.y, 1.0 - f.y) * plate.y);
    return 1.0 - smoothstep(0.015, 0.05, edge);
}

fn materialOf(id: u32, p: vec3f, n: vec3f) -> Material {
    let seed = u32(ship.shineColor.w);
    let wear = fbm(p * 0.35, seed + 3u, 4.0);
    let grime = smoothstep(-0.1, 0.6, fbm(p * 1.3, seed + 4u, 5.0));
    let soot = smoothstep(-8.0, -32.0, p.z);
    var m: Material;
    m.emission = vec3f(0.0);
    switch id {
        case 0u: {
            m.albedo = vec3f(0.62, 0.62, 0.6) * (0.88 + 0.12 * wear) * (1.0 - 0.25 * grime) * (1.0 - 0.7 * soot);
            m.metallic = 0.1;
            m.roughness = 0.55 + 0.2 * grime;
        }
        case 1u: {
            m.albedo = vec3f(0.08, 0.08, 0.085) * (0.8 + 0.3 * wear);
            m.metallic = 0.4;
            m.roughness = 0.45;
        }
        case 2u: {
            m.albedo = vec3f(0.56, 0.55, 0.53) * (0.85 + 0.15 * wear);
            m.metallic = 1.0;
            m.roughness = 0.32 + 0.2 * grime;
        }
        case 3u: {
            m.albedo = vec3f(0.12, 0.12, 0.13);
            m.metallic = 0.2;
            m.roughness = 0.6;
            let tubes = 1.0 - smoothstep(0.03, 0.08, abs(fract(p.z * 1.25) - 0.5));
            m.albedo = mix(m.albedo, vec3f(0.3), tubes * 0.5);
        }
        case 4u: {
            m.albedo = vec3f(0.02);
            m.metallic = 0.0;
            m.roughness = 0.1;
            m.emission = vec3f(1.0, 0.78, 0.52) * 4.0;
        }
        case 7u: {
            // Multilayer insulation: crinkled gold foil, bright and patchy in sunlight.
            let crinkle = fbm(p * 3.0, seed + 9u, 4.0);
            m.albedo = vec3f(0.88, 0.66, 0.30) * (0.72 + 0.28 * crinkle);
            // Crinkles face every way, so the foil scatters broadly: part diffuse, rough, rather than a mirror.
            m.metallic = 0.55;
            m.roughness = 0.42 + 0.2 * abs(crinkle);
        }
        case 6u: {
            // A display: dark glass with a faint green glow and scan lines.
            m.albedo = vec3f(0.01);
            m.metallic = 0.0;
            m.roughness = 0.05;
            let lines = 0.8 + 0.2 * step(0.5, fract(p.y * 180.0));
            m.emission = vec3f(0.25, 0.9, 0.55) * 0.6 * lines;
        }
        default: {
            m.albedo = vec3f(0.55, 0.16, 0.06) * (0.85 + 0.15 * wear) * (1.0 - 0.2 * grime);
            m.metallic = 0.05;
            m.roughness = 0.5;
        }
    }
    if (id == 0u || id == 5u) {
        m.albedo *= 1.0 - 0.45 * seams(p, n);
    }
    return m;
}

/** Cook–Torrance with GGX, Smith–Schlick visibility and Schlick Fresnel; returns radiance per unit irradiance. */
fn brdf(m: Material, n: vec3f, v: vec3f, l: vec3f) -> vec3f {
    let nl = dot(n, l);
    if (nl <= 0.0) {
        return vec3f(0.0);
    }
    let h = normalize(v + l);
    let nv = max(dot(n, v), 1e-3);
    let nh = max(dot(n, h), 0.0);
    let a = m.roughness * m.roughness;
    let a2 = a * a;
    let d = a2 / (PI * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0));
    let k = a / 2.0;
    let vis = 1.0 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k) * 4.0);
    let f0 = mix(vec3f(0.04), m.albedo, m.metallic);
    let f = f0 + (1.0 - f0) * pow(clamp(1.0 - dot(h, v), 0.0, 1.0), 5.0);
    let diffuse = (1.0 - f) * (1.0 - m.metallic) * m.albedo / PI;
    return (diffuse + d * vis * f) * nl;
}

@fragment
fn fragmentMain(in: Varyings, @builtin(front_facing) front: bool) -> @location(0) vec4f {
    var n = normalize(in.normal);
    if (!front) {
        n = -n;
    }
    let v = normalize(-in.world);
    let m = materialOf(in.material % INTERIOR, in.local, in.localNormal);
    var sunlit = ship.sun.w;
    if (in.material >= INTERIOR) {
        // Sunlight reaches the cabin only through the canopy, which opens ahead and above.
        let rotation = mat3x3f(ship.model[0].xyz, ship.model[1].xyz, ship.model[2].xyz);
        let sunInCabin = transpose(rotation) * ship.sun.xyz;
        sunlit *= smoothstep(0.25, 0.55, dot(sunInCabin, CANOPY_AXIS));
    }
    var radiance = brdf(m, n, v, ship.sun.xyz) * sunlit;
    if (in.material >= INTERIOR) {
        // Cabin lamps overhead and ahead, about 400 lux, and their light bounced off the walls.
        let lamp = normalize((ship.model * vec4f(0.0, 1.0, 0.35, 0.0)).xyz);
        radiance += brdf(m, n, v, lamp) * CABIN_IRRADIANCE;
        radiance += m.albedo * (1.0 - 0.5 * m.metallic) * CABIN_BOUNCE / PI;
    }
    radiance += brdf(m, n, v, ship.shine.xyz) * ship.shine.w * ship.shineColor.rgb;
    radiance += m.emission;
    return vec4f(preExpose(radiance), 1.0);
}
`;
