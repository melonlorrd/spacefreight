// WGSL for ships: PBR shading under hard sunlight and planetshine, with procedural panel seams, wear and lit ports.

import {FRAME_WGSL, NOISE_WGSL} from './common.js';
import {SHADOW_WGSL} from './shadow.js';

export const SHIP_WGSL = /* wgsl */ `
${FRAME_WGSL}
${NOISE_WGSL}
${SHADOW_WGSL}

struct Ship {
    // body to world rotation with camera-relative translation
    model: mat4x4f,
    // unit direction to the Sun (xyz), irradiance after eclipses in W/m^2 (w)
    sun: vec4f,
    // direction to the brightest planet (xyz), its reflected irradiance (w)
    shine: vec4f,
    // planetshine colour (rgb), seed (w)
    shineColor: vec4f,
    // company livery colour (rgb), 1 to use it, 0 for the default (w)
    livery: vec4f,
};
@group(1) @binding(0) var<uniform> ship: Ship;

/** Material ids from here up are inside the cabin; must match INTERIOR in core/shipgen.js. */
const INTERIOR = 8u;
/** The most octaves of wear, grime and foil noise inside the cabin. */
const INTERIOR_OCTAVES = 1.0;
/** Cabin lamp irradiance and its bounce, W/m^2 (sunlight's 1361 W/m^2 is about 120,000 lux). */
const CABIN_IRRADIANCE = 4.0;
const CABIN_BOUNCE = 1.0;
/** The canopy's opening, centred ahead and above the pilot, in the ship's frame. */
const CANOPY_AXIS = vec3f(0.0, 0.5, 0.866);

struct VertexIn {
    @location(0) position: vec3f,
    @location(1) normal: vec3f,
    @location(2) material: f32,
    @location(3) wire: f32,
};

struct Varyings {
    @builtin(position) position: vec4f,
    @location(0) world: vec3f,
    @location(1) normal: vec3f,
    @location(2) local: vec3f,
    @location(3) localNormal: vec3f,
    @location(4) @interpolate(flat) material: u32,
    @location(5) coverage: f32,
};

/** Pixel footprint, m, over which the plate bump fades from full to none. */
const DETAIL_FADE = vec2f(0.015, 0.05);
/** Width of the sunlight terminator on the true surface, in cos(angle to the Sun). */
const TERMINATOR = 0.08;
/** Least radius a wire is drawn at, in pixels. */
const WIRE_PIXELS = 0.7;

@vertex
fn vertexMain(in: VertexIn) -> Varyings {
    // Thin wires (Persson, "Phone-wire AA", 2013): a tube under WIRE_PIXELS in radius is drawn that wide, and its
    // coverage scaled down to match, so struts and antennas fade with distance instead of breaking into dots.
    var position = in.position;
    var coverage = 1.0;
    if (in.wire > 0.0) {
        let axis = ship.model * vec4f(in.position - in.normal * in.wire, 1.0);
        let least = length(axis.xyz) / frame.pixel.y * WIRE_PIXELS;
        if (in.wire < least) {
            position = in.position + in.normal * (least - in.wire);
            coverage = in.wire / least;
        }
    }
    let world = ship.model * vec4f(position, 1.0);
    var out: Varyings;
    out.coverage = coverage;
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

/**
 * Hull plating, in metres on the hull: plates 2.4 m by 1.6 m wrapped round the axis in staggered rows (flat ends get a
 * plain grid). Returns the seam (x, 1 on a seam), the plate's own height and tint (y, -1 to 1), a rivet (z, 1 on a
 * rivet head) and a hatch outline (w, 1 on the outline of the odd plate that is a hatch).
 */
fn plating(p: vec3f, n: vec3f) -> vec4f {
    let angle = atan2(p.y, p.x);
    let radius = length(p.xy);
    var uv = vec2f(angle * radius, p.z);
    if (abs(n.z) > 0.7) {
        uv = p.xy;
    }
    let plate = vec2f(2.4, 1.6);
    let cell = uv / plate;
    let offset = floor(cell.y) * 0.5;
    let id = floor(vec2f(cell.x + offset, cell.y));
    let f = fract(vec2f(cell.x + offset, cell.y));
    let local = f * plate;
    let edge = min(min(local.x, plate.x - local.x), min(local.y, plate.y - local.y));
    let seam = 1.0 - smoothstep(0.015, 0.05, edge);
    let h = hash33(vec3i(vec2i(id), 7), 911u);
    // Rivets every 0.2 m along each seam, 3 cm in from it.
    let along = select(local.y, local.x, min(local.y, plate.y - local.y) < min(local.x, plate.x - local.x));
    let pitch = abs(fract(along / 0.2) - 0.5) * 0.2;
    let rivet = (1.0 - smoothstep(0.008, 0.014, length(vec2f(pitch, edge - 0.03)))) * step(0.02, edge);
    // About one plate in twelve is an access hatch: a thin outline inset 12 cm.
    let hatch = select(0.0, 1.0 - smoothstep(0.006, 0.014, abs(edge - 0.12)), h.x < 0.08);
    return vec4f(seam, h.y * 2.0 - 1.0, rivet, hatch);
}

/**
 * Bends a normal by the screen-space slope of a height field (Mikkelsen 2010): bump lighting without a texture.
 * Must run in uniform control flow, as it takes derivatives.
 */
fn bump(n: vec3f, world: vec3f, height: f32) -> vec3f {
    let dp1 = dpdx(world);
    let dp2 = dpdy(world);
    let dh1 = dpdx(height);
    let dh2 = dpdy(height);
    let r1 = cross(dp2, n);
    let r2 = cross(n, dp1);
    let det = dot(dp1, r1);
    let gradient = sign(det) * (dh1 * r1 + dh2 * r2);
    return normalize(abs(det) * n - gradient);
}

/**
 * Octaves of noise at base frequency f (per m) that a pixel covering footprint m can show: each octave doubles the
 * frequency, and those finer than two pixels would only sparkle.
 */
fn octaves(f: f32, footprint: f32, most: f32) -> f32 {
    return clamp(log2(0.5 / max(f * footprint, 1e-6)), 0.0, most);
}

fn materialOf(id: u32, p: vec3f, n: vec3f, detail: f32, footprint: f32, most: f32) -> Material {
    let seed = u32(ship.shineColor.w);
    let wear = fbm(p * 0.35, seed + 3u, octaves(0.35, footprint, min(4.0, most)));
    let grime = smoothstep(-0.1, 0.6, fbm(p * 1.3, seed + 4u, octaves(1.3, footprint, min(5.0, most))));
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
            let crinkle = fbm(p * 3.0, seed + 9u, octaves(3.0, footprint, min(4.0, most)));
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
            let colour = select(vec3f(0.55, 0.16, 0.06), ship.livery.rgb, ship.livery.w > 0.5);
            m.albedo = colour * (0.85 + 0.15 * wear) * (1.0 - 0.2 * grime);
            m.metallic = 0.05;
            m.roughness = 0.5;
        }
    }
    if ((id == 0u || id == 5u) && most > INTERIOR_OCTAVES) {
        // Seams, hatch outlines and rivets are fine lines: faded by detail as a pixel grows past them.
        let plates = plating(p, n) * vec4f(detail, 1.0, detail, detail);
        // Seams and hatch outlines dark; each plate a shade of its own; grime streaked along the thrust axis.
        let streak = smoothstep(0.1, 0.7, fbm(vec3f(p.x * 3.0, p.y * 3.0, p.z * 0.25), seed + 6u, octaves(3.0, footprint, min(4.0, most))));
        m.albedo *= (1.0 - 0.45 * plates.x) * (1.0 - 0.5 * plates.w) * (1.0 + 0.05 * plates.y) * (1.0 - 0.18 * streak);
        m.roughness = clamp(m.roughness + 0.08 * plates.y - 0.15 * plates.z, 0.05, 1.0);
        m.metallic = mix(m.metallic, 0.9, plates.z);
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
    let surface = n;
    // Raised plates, sunken seams and domed rivets as a bump; only the hull plating has it. Seams and rivets are a few
    // centimetres across, so the bump fades out once a pixel covers more than that, far off or at a grazing view;
    // otherwise each plate lights or not on its own and edges break into dashes.
    let plates = plating(in.local, in.localNormal);
    let id = in.material % INTERIOR;
    let footprint = length(fwidth(in.world));
    let detail = smoothstep(DETAIL_FADE.y, DETAIL_FADE.x, footprint);
    // Only the outer hull is plated: the cabin's lining is plain.
    let plated = select(0.0, 1.0, (id == 0u || id == 5u) && in.material < INTERIOR) * detail;
    let height = plated * (0.004 * (1.0 - plates.x) * (1.0 + 0.5 * plates.y) - 0.004 * plates.w + 0.006 * plates.z);
    n = bump(n, in.world, height);
    let v = normalize(-in.world);
    // The cabin fills the screen at arm's length: a couple of octaves of noise there, or it costs a full screen of them.
    let most = select(5.0, INTERIOR_OCTAVES, in.material >= INTERIOR);
    var m = materialOf(in.material % INTERIOR, in.local, in.localNormal, detail, footprint, most);
    // Specular AA (Tokuyoshi and Kaplanyan 2019): where the normal turns fast across a pixel, widen the highlight
    // so curved metal shows a smooth sheen instead of sparkling.
    let variance = 0.25 * (dot(dpdx(n), dpdx(n)) + dot(dpdy(n), dpdy(n)));
    m.roughness = sqrt(sqrt(min(pow(m.roughness, 4.0) + min(2.0 * variance, 0.18), 1.0)));
    var sunlit = ship.sun.w;
    if (in.material >= INTERIOR) {
        // Sunlight reaches the cabin only through the canopy, which opens ahead and above.
        let rotation = mat3x3f(ship.model[0].xyz, ship.model[1].xyz, ship.model[2].xyz);
        let sunInCabin = transpose(rotation) * ship.sun.xyz;
        sunlit *= smoothstep(0.25, 0.55, dot(sunInCabin, CANOPY_AXIS));
    }
    if (in.material < INTERIOR) {
        sunlit *= sunVisible(in.world, n);
    }
    // The bump never lights a surface that faces away from the Sun: a soft terminator on the true surface.
    sunlit *= smoothstep(0.0, TERMINATOR, dot(surface, ship.sun.xyz));
    var radiance = brdf(m, n, v, ship.sun.xyz) * sunlit;
    if (in.material >= INTERIOR) {
        // Cabin lamps overhead and ahead, about 400 lux, and their light bounced off the walls.
        let lamp = normalize((ship.model * vec4f(0.0, 1.0, 0.35, 0.0)).xyz);
        radiance += brdf(m, n, v, lamp) * CABIN_IRRADIANCE;
        radiance += m.albedo * (1.0 - 0.5 * m.metallic) * CABIN_BOUNCE / PI;
    }
    radiance += brdf(m, n, v, ship.shine.xyz) * ship.shine.w * ship.shineColor.rgb;
    radiance += m.emission;
    return vec4f(preExpose(radiance), in.coverage);
}
`;
