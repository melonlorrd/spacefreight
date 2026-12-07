// WGSL for drive plumes: an optically thin glowing jet ray-marched inside a box behind the ship, added onto the scene.

import {FRAME_WGSL} from './common.js';

/** Floats in the Plume uniform block; must match PLUME_WGSL. */
export const PLUME_FLOATS = 32;

/**
 * The jet leaves the nozzle at z = start (ship coordinates) heading to -z. Its width grows linearly, its brightness
 * falls exponentially along it, and standing shock diamonds band it near the nozzle. Colour is a blackbody that cools
 * along the jet, tinted for line emission (a fusion plasma's blue-white).
 */
export const PLUME_WGSL = /* wgsl */ `
${FRAME_WGSL}

struct Plume {
    // ship body to camera-relative world
    model: mat4x4f,
    // nozzle z (x), length (y), nozzle radius (z), spread per metre (w)
    shape: vec4f,
    // brightness decay length m (x), shock diamond spacing m (y), throttle 0..1 (z), peak radiance W m^-2 sr^-1 (w)
    light: vec4f,
    // tint (rgb), exit temperature K (w)
    colour: vec4f,
    // pulses a second, 0 for a steady jet (x), seconds (y)
    time: vec4f,
};
@group(1) @binding(0) var<uniform> plume: Plume;

struct Varyings {
    @builtin(position) position: vec4f,
};

const STEPS = 40;

fn halfSize() -> vec3f {
    let width = plume.shape.z + plume.shape.w * plume.shape.y;
    return vec3f(width, width, plume.shape.y * 0.5);
}

fn boxCentre() -> vec3f {
    return vec3f(0.0, 0.0, plume.shape.x - plume.shape.y * 0.5);
}

@vertex
fn vertexMain(@builtin(vertex_index) index: u32) -> Varyings {
    // 36 vertices of a cube, two triangles per face.
    var faces = array<vec3f, 8>(
        vec3f(-1.0, -1.0, -1.0), vec3f(1.0, -1.0, -1.0), vec3f(1.0, 1.0, -1.0), vec3f(-1.0, 1.0, -1.0),
        vec3f(-1.0, -1.0, 1.0), vec3f(1.0, -1.0, 1.0), vec3f(1.0, 1.0, 1.0), vec3f(-1.0, 1.0, 1.0),
    );
    var order = array<u32, 36>(0u, 1u, 2u, 0u, 2u, 3u, 4u, 6u, 5u, 4u, 7u, 6u, 0u, 4u, 5u, 0u, 5u, 1u,
        3u, 2u, 6u, 3u, 6u, 7u, 0u, 3u, 7u, 0u, 7u, 4u, 1u, 5u, 6u, 1u, 6u, 2u);
    let local = boxCentre() + faces[order[index]] * halfSize();
    var out: Varyings;
    out.position = frame.proj * frame.view * (plume.model * vec4f(local, 1.0));
    return out;
}

fn blackbodyColour(kelvin: f32) -> vec3f {
    let lambda = vec3f(610e-9, 550e-9, 465e-9);
    let planck = 1.0 / (pow(lambda, vec3f(5.0)) * (exp(1.4388e-2 / (lambda * kelvin)) - 1.0));
    return planck / dot(planck, vec3f(0.2126, 0.7152, 0.0722));
}

/**
 * A pulse drive's flash: each detonation a shell of plasma racing aft from the plate and fading; 1 for a steady jet.
 */
fn burst(along: f32) -> f32 {
    if (plume.time.x <= 0.0) {
        return 1.0;
    }
    let phase = fract(plume.time.y * plume.time.x);
    let front = phase * plume.shape.y * 3.0;
    let shell = exp(-pow((along - front) / (0.12 * plume.shape.y), 2.0));
    return 6.0 * shell * exp(-phase * 5.0);
}

@fragment
fn fragmentMain(in: Varyings) -> @location(0) vec4f {
    let ray = viewRay(in.position.xy);
    let rotation = mat3x3f(plume.model[0].xyz, plume.model[1].xyz, plume.model[2].xyz);
    let toLocal = transpose(rotation);
    let origin = toLocal * (-plume.model[3].xyz) - boxCentre();
    let direction = toLocal * ray;
    let size = halfSize();
    // Slab intersection with the box.
    let inverse = 1.0 / direction;
    let a = (-size - origin) * inverse;
    let b = (size - origin) * inverse;
    let entry = max(max(min(a.x, b.x), min(a.y, b.y)), min(a.z, b.z));
    let exit = min(min(max(a.x, b.x), max(a.y, b.y)), max(a.z, b.z));
    let start = max(entry, 0.0);
    if (exit <= start) {
        discard;
    }
    let ds = (exit - start) / f32(STEPS);
    var light = vec3f(0.0);
    let jitter = fract(sin(dot(in.position.xy, vec2f(12.9898, 78.233))) * 43758.5453);
    for (var i = 0; i < STEPS; i++) {
        let p = origin + direction * (start + (f32(i) + jitter) * ds) + boxCentre();
        let along = plume.shape.x - p.z;
        if (along < 0.0 || along > plume.shape.y) {
            continue;
        }
        let width = plume.shape.z + plume.shape.w * along;
        let r = length(p.xy) / width;
        let core = exp(-r * r * 3.0);
        let fade = exp(-along / plume.light.x) * smoothstep(plume.shape.y, plume.shape.y * 0.5, along);
        let diamonds = 1.0 + 0.8 * pow(sin(along / plume.light.y * 3.14159), 8.0) * exp(-along / (plume.light.y * 6.0));
        let flicker = 1.0 + 0.05 * sin(plume.time.y * 61.0 + along * 0.7);
        let kelvin = plume.colour.w * (0.35 + 0.65 * exp(-along / (plume.light.x * 1.5)));
        light += blackbodyColour(kelvin) * plume.colour.rgb * core * fade * diamonds * flicker * burst(along) * ds;
    }
    let radiance = light * plume.light.w * plume.light.z / max(plume.shape.z, 1.0);
    return vec4f(preExpose(radiance), 0.0);
}
`;
