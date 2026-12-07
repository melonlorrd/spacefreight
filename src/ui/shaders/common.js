// WGSL shared by every pass: the frame uniforms, view rays, noise and colour helpers.

/** Size of the Frame uniform block in bytes; must match FRAME_WGSL and ui/renderer.js. */
export const FRAME_BYTES = 256;

/**
 * Frame uniforms. Everything is camera-relative: the camera sits at the origin and only its rotation is in view.
 * exposure[0] is the current pre-exposure multiplier: shaders write radiance times exposure so float16 never
 * overflows (Frostbite-style pre-exposure).
 */
export const FRAME_WGSL = /* wgsl */ `
struct Frame {
    view: mat4x4f,
    proj: mat4x4f,
    invView: mat4x4f,
    // width, height, 1 / width, 1 / height in render pixels
    viewport: vec4f,
    // near plane, tan(fovY / 2), aspect, seconds of real time
    camera: vec4f,
    // camera-relative direction to the Sun (xyz), irradiance at the camera in W/m^2 (w)
    sun: vec4f,
    // solid angle of one pixel at the centre (x), pixels per radian (y)
    pixel: vec4f,
};
@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<storage, read> exposure: array<f32>;

const PI = 3.14159265358979;
const MAX_HALF = 60000.0;

fn preExpose(radiance: vec3f) -> vec3f {
    return min(radiance * exposure[0], vec3f(MAX_HALF));
}

/** World-space (camera-relative) unit ray through a fragment. */
fn viewRay(fragCoord: vec2f) -> vec3f {
    let ndc = vec2f(fragCoord.x * frame.viewport.z * 2.0 - 1.0, 1.0 - fragCoord.y * frame.viewport.w * 2.0);
    let v = normalize(vec3f(ndc.x * frame.camera.y * frame.camera.z, ndc.y * frame.camera.y, -1.0));
    return (frame.invView * vec4f(v, 0.0)).xyz;
}

/** Reversed-Z infinite-far depth of a point at distance t along a world ray. */
fn depthAt(ray: vec3f, t: f32) -> f32 {
    let forward = -frame.invView[2].xyz;
    return frame.camera.x / max(t * dot(ray, forward), frame.camera.x);
}
`;

export const NOISE_WGSL = /* wgsl */ `
fn pcg3(input: vec3u) -> vec3u {
    var v = input * 1664525u + 1013904223u;
    v.x += v.y * v.z;
    v.y += v.z * v.x;
    v.z += v.x * v.y;
    v ^= v >> vec3u(16u);
    v.x += v.y * v.z;
    v.y += v.z * v.x;
    v.z += v.x * v.y;
    return v;
}

fn hash33(p: vec3i, seed: u32) -> vec3f {
    let h = pcg3(bitcast<vec3u>(p) ^ vec3u(seed * 747796405u, seed * 2891336453u, seed * 277803737u));
    return vec3f(h) * (1.0 / 4294967295.0);
}

fn hash31(p: vec3i, seed: u32) -> f32 {
    return hash33(p, seed).x;
}

/** Gradient noise in about [-1, 1]. */
fn gnoise(p: vec3f, seed: u32) -> f32 {
    let i = vec3i(floor(p));
    let f = fract(p);
    let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    var result = 0.0;
    var corners: array<f32, 8>;
    for (var k = 0; k < 8; k++) {
        let o = vec3i(k & 1, (k >> 1) & 1, (k >> 2) & 1);
        let g = hash33(i + o, seed) * 2.0 - 1.0;
        corners[k] = dot(g, f - vec3f(o));
    }
    let x00 = mix(corners[0], corners[1], u.x);
    let x10 = mix(corners[2], corners[3], u.x);
    let x01 = mix(corners[4], corners[5], u.x);
    let x11 = mix(corners[6], corners[7], u.x);
    result = mix(mix(x00, x10, u.y), mix(x01, x11, u.y), u.z);
    return result * 1.6;
}

/** Fractal gradient noise in about [-1, 1], with fractional octave counts fading the finest one in. */
fn fbm(p: vec3f, seed: u32, octaves: f32) -> f32 {
    var sum = 0.0;
    var amplitude = 0.5;
    var q = p;
    let whole = i32(floor(octaves));
    // The last, partial octave only when it has weight: a whole number of octaves would otherwise sample one more for nothing.
    let last = select(whole - 1, whole, fract(octaves) > 0.0);
    for (var o = 0; o <= last && o < 12; o++) {
        let weight = select(1.0, fract(octaves), o == whole);
        sum += gnoise(q, seed + u32(o) * 101u) * amplitude * weight;
        amplitude *= 0.5;
        q = q * 2.03 + vec3f(1.7, 9.2, 4.1);
    }
    return sum;
}

/** Ridged fractal noise in [0, 1]: sharp crests, for mountain chains and cracks. */
fn ridged(p: vec3f, seed: u32, octaves: f32) -> f32 {
    var sum = 0.0;
    var amplitude = 0.5;
    var q = p;
    let whole = i32(floor(octaves));
    // The last, partial octave only when it has weight: a whole number of octaves would otherwise sample one more for nothing.
    let last = select(whole - 1, whole, fract(octaves) > 0.0);
    for (var o = 0; o <= last && o < 10; o++) {
        let weight = select(1.0, fract(octaves), o == whole);
        let n = 1.0 - abs(gnoise(q, seed + u32(o) * 131u));
        sum += n * n * amplitude * weight;
        amplitude *= 0.5;
        q = q * 2.1 + vec3f(3.1, 1.3, 7.7);
    }
    return sum;
}

/**
 * Crater field height at p: in each unit cell, perhaps one crater with a bowl, a raised rim and a soft ejecta skirt.
 * Searches the 2x2x2 nearest cells, so radii stay under half a cell.
 */
fn craterField(p: vec3f, seed: u32, density: f32) -> f32 {
    let base = vec3i(floor(p - 0.5));
    var h = 0.0;
    for (var k = 0; k < 8; k++) {
        let cell = base + vec3i(k & 1, (k >> 1) & 1, (k >> 2) & 1);
        let r = hash33(cell, seed);
        if (r.x > density) {
            continue;
        }
        let centre = vec3f(cell) + 0.25 + 0.5 * hash33(cell, seed + 7u);
        let radius = 0.12 + 0.33 * r.y * r.y;
        let d = length(p - centre) / radius;
        if (d < 1.6) {
            let fresh = 0.4 + 0.6 * r.z;
            let bowl = select(0.0, (d * d - 1.0) * 0.55, d < 1.0);
            let rim = exp(-pow((d - 1.0) / 0.22, 2.0)) * 0.22;
            h += (bowl + rim) * radius * fresh;
        }
    }
    return h;
}

/**
 * The crater field's height and its gradient in one pass (xyz gradient, w height). Each crater's profile is a bowl
 * 0.55 (d² − 1) inside the rim and a Gaussian rim 0.22 exp(−((d − 1) / 0.22)²), scaled by its radius.
 */
fn craterFieldGradient(p: vec3f, seed: u32, density: f32) -> vec4f {
    let base = vec3i(floor(p - 0.5));
    var out = vec4f(0.0);
    for (var k = 0; k < 8; k++) {
        let cell = base + vec3i(k & 1, (k >> 1) & 1, (k >> 2) & 1);
        let r = hash33(cell, seed);
        if (r.x > density) {
            continue;
        }
        let centre = vec3f(cell) + 0.25 + 0.5 * hash33(cell, seed + 7u);
        let radius = 0.12 + 0.33 * r.y * r.y;
        let offset = p - centre;
        let distance = length(offset);
        let d = distance / radius;
        if (d < 1.6 && distance > 1e-6) {
            let fresh = 0.4 + 0.6 * r.z;
            let s = (d - 1.0) / 0.22;
            let rim = exp(-s * s);
            var h = rim * 0.22;
            var dh = rim * 0.22 * (-2.0 * s / 0.22);
            if (d < 1.0) {
                h += (d * d - 1.0) * 0.55;
                dh += 1.1 * d;
            }
            out.w += h * radius * fresh;
            // d(h * radius)/dp = h'(d) * radius * (offset / distance) / radius.
            out = vec4f(out.xyz + dh * fresh * offset / distance, out.w);
        }
    }
    return out;
}

/** Approximate linear-RGB colour of a blackbody at kelvin, normalised to unit luminance. */
fn blackbody(kelvin: f32) -> vec3f {
    let lambda = vec3f(610e-9, 550e-9, 465e-9);
    let c2 = 1.4388e-2;
    let planck = 1.0 / (pow(lambda, vec3f(5.0)) * (exp(c2 / (lambda * kelvin)) - 1.0));
    let luminance = dot(planck, vec3f(0.2126, 0.7152, 0.0722));
    return planck / luminance;
}

fn luminance(c: vec3f) -> f32 {
    return dot(c, vec3f(0.2126, 0.7152, 0.0722));
}
`;
