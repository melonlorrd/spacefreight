// WGSL for the camera: metering and auto-exposure, bloom, and the filmic tonemap with grain, vignette and fringing.

/** Histogram bins over log2 radiance. Bin 0 holds pixels too dark to matter. */
export const BINS = 128;
const MIN_LOG = -24;
const MAX_LOG = 28;

/**
 * Metering. Only "subject" pixels (alpha 1: lit bodies and ships) are counted. A high percentile of their radiance
 * sets exposure, as a camera operator exposes for the subject; with no subject in view the sky key is used, like a
 * long exposure of the stars.
 */
export const EXPOSURE_WGSL = /* wgsl */ `
struct Metering {
    // seconds since the last frame (x), sky key radiance (y), subject brightness that maps near white (z), and the
    // brightest the subject may meter as, or 0 for no limit (w): from the couch the eye adapts to the cabin
    params: vec4f,
};
@group(0) @binding(0) var hdr: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> histogram: array<atomic<u32>, ${BINS + 1}>;
@group(0) @binding(2) var<storage, read_write> exposure: array<f32>;
@group(0) @binding(3) var<uniform> metering: Metering;

const BINS = ${BINS}u;
const MIN_LOG = ${MIN_LOG}.0;
const MAX_LOG = ${MAX_LOG}.0;
const STRIDE = 2u;
/** The subject's brightest few percent set exposure: a lit ship over a night-side planet is exposed for the ship. */
const PERCENTILE = 0.985;
/** Fraction of metered pixels that must show a subject before it drives exposure. */
const SUBJECT_FRACTION = 0.0004;
/** Seconds for the exposure to adapt most of the way, like a camera's iris. */
const ADAPT_TIME = 0.6;

@compute @workgroup_size(16, 16, 1)
fn meter(@builtin(global_invocation_id) id: vec3u) {
    let size = textureDimensions(hdr);
    let p = id.xy * STRIDE;
    if (p.x >= size.x || p.y >= size.y) {
        return;
    }
    let texel = textureLoad(hdr, p, 0);
    if (texel.a < 0.5) {
        return;
    }
    let radiance = dot(texel.rgb, vec3f(0.2126, 0.7152, 0.0722)) / exposure[0];
    var bin = 0u;
    if (radiance > exp2(MIN_LOG)) {
        bin = 1u + u32(clamp((log2(radiance) - MIN_LOG) / (MAX_LOG - MIN_LOG), 0.0, 0.9999) * f32(BINS - 1u));
    }
    atomicAdd(&histogram[bin], 1u);
    atomicAdd(&histogram[BINS], 1u);
}

@compute @workgroup_size(1, 1, 1)
fn adapt() {
    let size = textureDimensions(hdr);
    let metered = f32((size.x / STRIDE) * (size.y / STRIDE));
    let subjects = f32(atomicLoad(&histogram[BINS]));
    var key = metering.params.y;
    if (subjects > metered * SUBJECT_FRACTION) {
        let wanted = subjects * PERCENTILE;
        var running = 0.0;
        for (var b = 0u; b < BINS; b++) {
            running += f32(atomicLoad(&histogram[b]));
            if (running >= wanted) {
                let logL = MIN_LOG + (f32(max(b, 1u)) - 0.5) / f32(BINS - 1u) * (MAX_LOG - MIN_LOG);
                key = max(exp2(logL), metering.params.y * 1e-3);
                break;
            }
        }
    }
    if (metering.params.w > 0.0) {
        key = min(key, metering.params.w);
    }
    let goal = log2(metering.params.z / key);
    let current = log2(exposure[0]);
    let blend = 1.0 - exp(-metering.params.x / ADAPT_TIME);
    exposure[0] = exp2(mix(current, goal, blend));
    for (var b = 0u; b <= BINS; b++) {
        atomicStore(&histogram[b], 0u);
    }
}
`;

const FULLSCREEN_WGSL = /* wgsl */ `
struct Varyings {
    @builtin(position) position: vec4f,
    @location(0) uv: vec2f,
};

@vertex
fn vertexMain(@builtin(vertex_index) index: u32) -> Varyings {
    let xy = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
    var out: Varyings;
    out.position = vec4f(xy * 2.0 - 1.0, 0.0, 1.0);
    out.uv = vec2f(xy.x, 1.0 - xy.y);
    return out;
}
`;

/**
 * MSAA resolve weighted by 1 / (1 + luma) (Karis, "High Quality Temporal Supersampling", 2014), so an edge between
 * a bright rim and black space blends as it will look after the tonemap, not as raw radiance.
 */
export const RESOLVE_WGSL = /* wgsl */ `
${FULLSCREEN_WGSL}
@group(0) @binding(0) var scene: texture_multisampled_2d<f32>;

@fragment
fn fragmentMain(in: Varyings) -> @location(0) vec4f {
    let p = vec2i(in.position.xy);
    let samples = i32(textureNumSamples(scene));
    var sum = vec3f(0.0);
    var weights = 0.0;
    var alpha = 0.0;
    for (var i = 0; i < samples; i++) {
        let s = textureLoad(scene, p, i);
        let w = 1.0 / (1.0 + dot(s.rgb, vec3f(0.2126, 0.7152, 0.0722)));
        sum += s.rgb * w;
        weights += w;
        alpha += s.a;
    }
    return vec4f(sum / weights, alpha / f32(samples));
}
`;

/** 13-tap downsample (Jimenez, "Next Generation Post Processing in Call of Duty", 2014). */
export const DOWNSAMPLE_WGSL = /* wgsl */ `
${FULLSCREEN_WGSL}
const GLARE_LIMIT = 24.0;
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var linearSampler: sampler;

@fragment
fn fragmentMain(in: Varyings) -> @location(0) vec4f {
    let t = 1.0 / vec2f(textureDimensions(source));
    let uv = in.uv;
    let a = textureSampleLevel(source, linearSampler, uv + t * vec2f(-2.0, -2.0), 0.0).rgb;
    let b = textureSampleLevel(source, linearSampler, uv + t * vec2f(0.0, -2.0), 0.0).rgb;
    let c = textureSampleLevel(source, linearSampler, uv + t * vec2f(2.0, -2.0), 0.0).rgb;
    let d = textureSampleLevel(source, linearSampler, uv + t * vec2f(-2.0, 0.0), 0.0).rgb;
    let e = textureSampleLevel(source, linearSampler, uv, 0.0).rgb;
    let f = textureSampleLevel(source, linearSampler, uv + t * vec2f(2.0, 0.0), 0.0).rgb;
    let g = textureSampleLevel(source, linearSampler, uv + t * vec2f(-2.0, 2.0), 0.0).rgb;
    let h = textureSampleLevel(source, linearSampler, uv + t * vec2f(0.0, 2.0), 0.0).rgb;
    let i = textureSampleLevel(source, linearSampler, uv + t * vec2f(2.0, 2.0), 0.0).rgb;
    let j = textureSampleLevel(source, linearSampler, uv + t * vec2f(-1.0, -1.0), 0.0).rgb;
    let k = textureSampleLevel(source, linearSampler, uv + t * vec2f(1.0, -1.0), 0.0).rgb;
    let l = textureSampleLevel(source, linearSampler, uv + t * vec2f(-1.0, 1.0), 0.0).rgb;
    let m = textureSampleLevel(source, linearSampler, uv + t * vec2f(1.0, 1.0), 0.0).rgb;
    var color = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
    // Glare saturates: past a few times white, more light makes the halo no wider (Karis-style soft clamp).
    let peak = max(color.r, max(color.g, color.b));
    color *= GLARE_LIMIT / max(GLARE_LIMIT, peak);
    return vec4f(color, 1.0);
}
`;

/** 3x3 tent upsample, added onto the next finer level. */
export const UPSAMPLE_WGSL = /* wgsl */ `
${FULLSCREEN_WGSL}
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var linearSampler: sampler;

@fragment
fn fragmentMain(in: Varyings) -> @location(0) vec4f {
    let t = 1.0 / vec2f(textureDimensions(source));
    let uv = in.uv;
    var color = textureSampleLevel(source, linearSampler, uv, 0.0).rgb * 4.0;
    color += (textureSampleLevel(source, linearSampler, uv + vec2f(-t.x, 0.0), 0.0).rgb
        + textureSampleLevel(source, linearSampler, uv + vec2f(t.x, 0.0), 0.0).rgb
        + textureSampleLevel(source, linearSampler, uv + vec2f(0.0, -t.y), 0.0).rgb
        + textureSampleLevel(source, linearSampler, uv + vec2f(0.0, t.y), 0.0).rgb) * 2.0;
    color += textureSampleLevel(source, linearSampler, uv + vec2f(-t.x, -t.y), 0.0).rgb
        + textureSampleLevel(source, linearSampler, uv + vec2f(t.x, -t.y), 0.0).rgb
        + textureSampleLevel(source, linearSampler, uv + vec2f(-t.x, t.y), 0.0).rgb
        + textureSampleLevel(source, linearSampler, uv + vec2f(t.x, t.y), 0.0).rgb;
    return vec4f(color / 16.0, 1.0);
}
`;

/**
 * Tonemap to the canvas: bloom mixed in, the ACES filmic curve (Stephen Hill's fit), sRGB encoding, and the lens: a
 * little chromatic fringing at the edges, vignette and film grain.
 */
export const TONEMAP_WGSL = /* wgsl */ `
${FULLSCREEN_WGSL}
struct Grade {
    // bloom strength (x), grain strength (y), seconds (z), vignette (w)
    params: vec4f,
};
@group(0) @binding(0) var hdr: texture_2d<f32>;
@group(0) @binding(1) var bloom: texture_2d<f32>;
@group(0) @binding(2) var linearSampler: sampler;
@group(0) @binding(3) var<uniform> grade: Grade;

const ACES_IN = mat3x3f(
    vec3f(0.59719, 0.07600, 0.02840),
    vec3f(0.35458, 0.90834, 0.13383),
    vec3f(0.04823, 0.01566, 0.83777),
);
const ACES_OUT = mat3x3f(
    vec3f(1.60475, -0.10208, -0.00327),
    vec3f(-0.53108, 1.10813, -0.07276),
    vec3f(-0.07367, -0.00605, 1.07602),
);

fn aces(color: vec3f) -> vec3f {
    let v = ACES_IN * color;
    let a = v * (v + 0.0245786) - 0.000090537;
    let b = v * (0.983729 * v + 0.4329510) + 0.238081;
    return clamp(ACES_OUT * (a / b), vec3f(0.0), vec3f(1.0));
}

fn toSrgb(c: vec3f) -> vec3f {
    return select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308));
}

fn grain(p: vec2f, t: f32) -> f32 {
    let h = fract(sin(dot(p + fract(t * 7.13) * 91.7, vec2f(12.9898, 78.233))) * 43758.5453);
    return h - 0.5;
}

fn scene(uv: vec2f) -> vec3f {
    let base = textureSampleLevel(hdr, linearSampler, uv, 0.0).rgb;
    let glow = textureSampleLevel(bloom, linearSampler, uv, 0.0).rgb;
    return mix(base, glow, grade.params.x);
}

@fragment
fn fragmentMain(in: Varyings) -> @location(0) vec4f {
    let centred = in.uv - 0.5;
    let fringe = centred * dot(centred, centred) * 0.006;
    let color = vec3f(scene(in.uv - fringe).r, scene(in.uv).g, scene(in.uv + fringe).b);
    var mapped = aces(color);
    let vignette = 1.0 - grade.params.w * smoothstep(0.25, 0.85, length(centred * vec2f(1.0, 0.8)));
    mapped *= vignette;
    var display = toSrgb(mapped);
    display += grain(in.position.xy, grade.params.z) * grade.params.y;
    return vec4f(display, 1.0);
}
`;
