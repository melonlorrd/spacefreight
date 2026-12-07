// WGSL for a body's surface: the Body record, the procedural surface and cloud deck, and reading them back from the
// surface bake (a cube map of the body that covers most of the screen, see ui/surfaces.js).

/** Cube face size of the surface bake in texels. */
export const BAKE_SIZE = 1024;

export const BODY_STRUCT = /* wgsl */ `
struct Body {
    // camera-relative centre (xyz), equatorial radius in m (w)
    centre: vec4f,
    // body-fixed axes in world space (xyz); polar radius (axisX.w), quad half-size factor (axisY.w), albedo (axisZ.w)
    axisX: vec4f,
    axisY: vec4f,
    axisZ: vec4f,
    // unit direction from the body to the Sun (xyz), solar irradiance at the body in W/m^2 (w)
    sun: vec4f,
    // base colour (rgb), seed (w)
    base: vec4f,
    // accent colour (rgb), style (w)
    accent: vec4f,
    // atmosphere thickness m (x), scale height m (y), Mie coefficient per m (z), planet clock in days (w)
    air: vec4f,
    // Rayleigh coefficients per m (rgb), 1 when drawn as a point (w)
    rayleigh: vec4f,
    // Mie tint (rgb), 1 when the camera is inside the bounding sphere (w)
    mie: vec4f,
    // ring inner and outer radius in m (xy), apparent radius in pixels (z)
    rings: vec4f,
    // 1 when the surface bake holds this body (x)
    baked: vec4f,
};
@group(1) @binding(0) var<storage, read> bodies: array<Body>;
`;

/**
 * The procedural surface and clouds of a unit sphere in the body frame, and the baked surface read back. A pixel's
 * footprint (its size in planet radii) sets how many octaves are worth computing.
 */
export const SURFACE_WGSL = /* wgsl */ `
const STYLE_SUN = 0u;
const STYLE_ROCKY = 1u;
const STYLE_VENUS = 2u;
const STYLE_EARTH = 3u;
const STYLE_MARS = 4u;
const STYLE_GAS = 5u;
const STYLE_ICE_GIANT = 6u;
const STYLE_IO = 7u;
const STYLE_ICY = 8u;
const STYLE_TITAN = 9u;
struct Surface {
    albedo: vec3f,
    normal: vec3f,
    emission: vec3f,
    specular: f32,
    regolith: f32,
};

/**
 * Normal of a cratered unit sphere at p: crater octaves (each with its analytic gradient) plus a fine fbm relief, the
 * gradient projected onto the tangent plane. Octaves finer than the pixel footprint are skipped.
 */
fn crateredNormal(p: vec3f, seed: u32, detail: f32, density: f32, strength: f32, footprint: f32) -> vec3f {
    var gradient = vec3f(0.0);
    var scale = 3.0;
    var amplitude = 0.05;
    for (var o = 0; o < 6; o++) {
        if (f32(o) > detail) {
            break;
        }
        let c = craterFieldGradient(p * scale, seed + u32(o) * 17u, density);
        // Height is amplitude / scale * 3 * h(p * scale), so its gradient is amplitude * 3 * h'(p * scale).
        gradient += c.xyz * amplitude * 3.0;
        scale *= 2.2;
        amplitude *= 0.75;
    }
    let tangent = gradient - p * dot(gradient, p);
    return normalize(p - tangent * strength);
}

fn latitudeOf(p: vec3f) -> f32 {
    return asin(clamp(p.z, -1.0, 1.0));
}

fn surfaceOf(body: Body, p: vec3f, footprint: f32, night: bool) -> Surface {
    let style = u32(body.accent.w);
    let seed = u32(body.base.w);
    let detail = clamp(log2(0.25 / max(footprint, 1e-7)) - 1.0, 0.0, 9.0);
    var s: Surface;
    s.albedo = body.base.rgb;
    s.normal = p;
    s.emission = vec3f(0.0);
    s.specular = 0.0;
    s.regolith = 0.0;
    let lat = latitudeOf(p);
    switch style {
        case STYLE_ROCKY: {
            let maria = smoothstep(0.05, 0.2, fbm(p * 1.6, seed + 40u, 4.0));
            let tone = 0.85 + 0.3 * fbm(p * 8.0, seed + 41u, min(detail, 5.0));
            s.albedo = mix(body.base.rgb, body.accent.rgb, maria) * tone;
            s.normal = crateredNormal(p, seed, detail, 0.55, 0.9, footprint);
            s.regolith = 1.0;
        }
        case STYLE_ICY: {
            let terrain = smoothstep(-0.1, 0.25, fbm(p * 2.2, seed + 50u, 5.0));
            let lines = smoothstep(0.82, 0.97, ridged(p * 3.0, seed + 51u, min(detail, 6.0)));
            s.albedo = mix(body.base.rgb, body.accent.rgb, max(lines * 0.85, (1.0 - terrain) * 0.35));
            s.normal = crateredNormal(p, seed, detail, 0.18, 0.5, footprint);
            s.regolith = 0.6;
        }
        case STYLE_IO: {
            let plains = fbm(p * 2.5, seed + 60u, min(detail, 7.0));
            let patera = 1.0 - smoothstep(0.0, 0.08, craterField(p * 7.0, seed + 61u, 0.25) + 0.05);
            let frost = smoothstep(0.25, 0.45, fbm(p * 4.0, seed + 62u, 5.0));
            var c = mix(body.base.rgb, body.accent.rgb, smoothstep(-0.2, 0.4, plains));
            c = mix(c, vec3f(0.92, 0.9, 0.82), frost * 0.6);
            s.albedo = mix(c, vec3f(0.03, 0.025, 0.02), patera);
            s.emission = vec3f(1.0, 0.35, 0.08) * patera * smoothstep(0.85, 1.0, hash31(vec3i(p * 7.0), seed)) * 0.02;
            s.normal = crateredNormal(p, seed, min(detail, 3.0), 0.05, 0.3, footprint);
            s.regolith = 0.3;
        }
        case STYLE_MARS: {
            let dark = smoothstep(-0.05, 0.3, fbm(p * 1.8 + vec3f(0.0, 0.0, 3.0), seed + 70u, 6.0));
            let dust = 0.85 + 0.3 * fbm(p * 12.0, seed + 71u, min(detail, 6.0));
            var c = mix(body.base.rgb, body.accent.rgb, dark * 0.75) * dust;
            let cap = smoothstep(1.32, 1.42, abs(lat) + 0.06 * fbm(p * 6.0, seed + 72u, 4.0));
            c = mix(c, vec3f(0.92, 0.9, 0.88), cap);
            let canyon = smoothstep(0.93, 0.99, 1.0 - abs(p.z + 0.12 + 0.05 * gnoise(p * 6.0, seed + 73u))) * smoothstep(-0.2, 0.4, p.x);
            s.albedo = c * (1.0 - canyon * 0.35);
            s.normal = crateredNormal(p, seed, detail, 0.3, 0.6, footprint);
            s.regolith = 0.4;
        }
        case STYLE_EARTH: {
            let warp = p.yzx * fbm(p * 1.5, seed + 1u, 4.0) * 0.9;
            let continent = fbm(p * 1.3 + warp, seed + 4u, min(detail + 2.0, 9.0));
            let mountains = ridged(p * 6.0 + warp, seed + 5u, min(detail, 7.0));
            let land = smoothstep(0.03, 0.06, continent);
            let polar = smoothstep(1.15, 1.3, abs(lat) + 0.08 * fbm(p * 5.0, seed + 6u, 4.0));
            let arid = smoothstep(0.1, 0.35, fbm(p * 2.5, seed + 7u, 5.0)) * (1.0 - smoothstep(0.35, 0.75, abs(lat)));
            let forest = vec3f(0.035, 0.06, 0.025);
            let steppe = vec3f(0.17, 0.15, 0.08);
            let desert = vec3f(0.42, 0.33, 0.2);
            var ground = mix(mix(forest, steppe, smoothstep(0.0, 0.6, abs(lat) + mountains * 0.3)), desert, arid);
            ground = mix(ground, vec3f(0.3, 0.29, 0.28), smoothstep(0.35, 0.6, mountains) * 0.5);
            let ocean = mix(body.base.rgb, vec3f(0.01, 0.04, 0.07), smoothstep(-0.2, 0.03, continent));
            var c = mix(ocean, ground, land);
            c = mix(c, vec3f(0.85, 0.88, 0.92), polar);
            s.albedo = c;
            s.specular = (1.0 - land) * (1.0 - polar);
            // Night lights: clusters near coasts and along low ground, physical radiance in W m^-2 sr^-1. Only the
            // night side needs them.
            if (!night) {
                break;
            }
            let coast = 1.0 - smoothstep(0.0, 0.08, abs(continent - 0.06));
            let clusters = smoothstep(0.22, 0.45, fbm(p * 18.0, seed + 9u, 4.0) + coast * 0.3);
            let towns = clusters * smoothstep(0.6, 0.85, gnoise(p * 420.0, seed + 8u) * 0.5 + 0.5);
            s.emission = vec3f(1.0, 0.62, 0.3) * towns * land * (1.0 - polar) * (1.0 - arid * 0.7) * 3e-3;
        }
        case STYLE_GAS, STYLE_ICE_GIANT, STYLE_VENUS, STYLE_TITAN: {
            let giant = style == STYLE_GAS;
            let spin = body.air.w;
            let flow = vec3f(fbm(p * 3.0 + vec3f(spin * 0.002, 0.0, 0.0), seed + 80u, 5.0), fbm(p * 3.0, seed + 81u, 5.0), 0.0);
            let warped = lat + flow.x * select(0.04, 0.08, giant) + fbm(p * vec3f(14.0, 14.0, 40.0), seed + 82u, min(detail, 6.0)) * select(0.01, 0.025, giant);
            let bands = 0.5 + 0.5 * sin(warped * select(9.0, 22.0, giant) + gnoise(vec3f(lat * 3.0, 0.0, 0.0), seed + 83u) * 2.0);
            let shade = 0.88 + 0.12 * fbm(p * 30.0, seed + 84u, min(detail, 6.0));
            var c = mix(body.base.rgb, body.accent.rgb, bands * select(0.35, 0.8, giant)) * shade;
            if (giant && seed == 5u) {
                // A great storm in the southern tropics: an oval vortex.
                let storm = vec3f(cos(-0.39) * cos(1.2), cos(-0.39) * sin(1.2), sin(-0.39));
                let q = (p - storm) * vec3f(1.0, 1.0, 1.8);
                let oval = 1.0 - smoothstep(0.06, 0.11, length(q));
                c = mix(c, vec3f(0.72, 0.36, 0.22), oval * 0.8);
            }
            if (giant && seed == 6u && lat > 1.2) {
                // A six-sided jet around the north pole.
                let angle = atan2(p.y, p.x);
                let hex = cos(PI / 6.0) / cos(((angle % (PI / 3.0)) + PI / 3.0) % (PI / 3.0) - PI / 6.0);
                let ring = 1.0 - smoothstep(0.0, 0.02, abs((PI / 2.0 - lat) - 0.26 * hex));
                c = mix(c, body.accent.rgb * 0.8, ring * 0.6);
            }
            s.albedo = c;
        }
        default: {}
    }
    return s;
}

/** Earth's cloud cover at q, in the frame that drifts with the clouds. */
fn cloudCover(q: vec3f, footprint: f32) -> f32 {
    let warp = fbm(q * 2.0, 21u, 3.0);
    return smoothstep(0.02, 0.3, fbm(q * 3.0 + warp, 22u, min(log2(0.25 / max(footprint, 1e-7)), 6.0)) + 0.12 * cos(latitudeOf(q) * 6.0));
}

/** A bake texel's footprint at the centre of a face, in planet radii. */
const BAKE_TEXEL = 2.0 / f32(${BAKE_SIZE});
/** Slopes are kept to this range and square-root companded, so gentle relief keeps its precision in 8 bits. */
const SLOPE_RANGE = 4.0;
/** Emission is kept to this range, W m^-2 sr^-1 in red, square-root companded likewise. */
const EMISSION_RANGE = 0.02;

/** Unit vector east of q on the sphere, any tangent at the poles. */
fn eastOf(q: vec3f) -> vec3f {
    let e = vec3f(-q.y, q.x, 0.0);
    let l = length(e);
    return select(e / l, vec3f(1.0, 0.0, 0.0), l < 1e-6);
}

/**
 * A surface as the bake stores it: albedo and specular; slope east and north, emission and regolith. Each is in
 * [0, 1], slopes and emission square-root companded.
 */
fn bakeSurface(s: Surface, q: vec3f) -> array<vec4f, 2> {
    let east = eastOf(q);
    let up = max(dot(s.normal, q), 1e-3);
    let slope = vec2f(dot(s.normal, east), dot(s.normal, cross(q, east))) / up;
    let emission = sqrt(clamp(s.emission.r / EMISSION_RANGE, 0.0, 1.0));
    return array<vec4f, 2>(
        vec4f(s.albedo, s.specular),
        vec4f(compand(slope.x), compand(slope.y), emission, s.regolith),
    );
}

fn compand(x: f32) -> f32 {
    return 0.5 + 0.5 * sign(x) * sqrt(min(abs(x) / SLOPE_RANGE, 1.0));
}
`;

/** Reading the bake back in the body pass: its textures, and the surface they hold at a point. */
export const BAKED_WGSL = /* wgsl */ `
@group(2) @binding(0) var bakedAlbedo: texture_cube<f32>;
@group(2) @binding(1) var bakedDetail: texture_cube<f32>;
@group(2) @binding(2) var bakedClouds: texture_cube<f32>;
@group(2) @binding(3) var bakeSampler: sampler;
/** Which surfaces a body pipeline can draw: 0 procedural only, 1 both and blended, 2 baked only. The path a pipeline
 * cannot take is compiled out, so the shader needs fewer registers and more pixels run at once. */
override BAKE_MODE: u32 = 1u;
const PROCEDURAL_ONLY = 0u;
const BAKED_ONLY = 2u;

/** The baked surface at q, from mip level lod. */
fn bakedSurface(style: u32, q: vec3f, lod: f32) -> Surface {
    let a = textureSampleLevel(bakedAlbedo, bakeSampler, q, lod);
    let x = textureSampleLevel(bakedDetail, bakeSampler, q, lod);
    let east = eastOf(q);
    var s: Surface;
    s.albedo = a.rgb;
    s.specular = a.a;
    s.normal = normalize(q + east * expand(x.x) + cross(q, east) * expand(x.y));
    s.emission = emissionTint(style) * x.z * x.z * EMISSION_RANGE;
    s.regolith = x.w;
    return s;
}

fn expand(x: f32) -> f32 {
    let t = x * 2.0 - 1.0;
    return sign(t) * t * t * SLOPE_RANGE;
}

/** The colour of a style's own light per unit of red: city lights on Earth, hot paterae on Io. */
fn emissionTint(style: u32) -> vec3f {
    return select(vec3f(1.0, 0.62, 0.3), vec3f(1.0, 0.35, 0.08), style == STYLE_IO);
}

/** Baked cloud cover at q in the clouds' frame. */
fn bakedCloud(q: vec3f, lod: f32) -> f32 {
    return textureSampleLevel(bakedClouds, bakeSampler, q, lod).r;
}

/** How much of a pixel this footprint across comes from the bake: all of it unless the bake would be magnified. */
fn bakeWeight(body: Body, footprint: f32) -> f32 {
    if (BAKE_MODE == PROCEDURAL_ONLY) {
        return 0.0;
    }
    if (BAKE_MODE == BAKED_ONLY) {
        return 1.0;
    }
    return select(0.0, smoothstep(BAKE_TEXEL * 0.35, BAKE_TEXEL * 0.5, footprint), body.baked.x > 0.5);
}

fn bakeLod(footprint: f32) -> f32 {
    return max(log2(footprint / BAKE_TEXEL), 0.0);
}

fn mixSurface(a: Surface, b: Surface, t: f32) -> Surface {
    var s: Surface;
    s.albedo = mix(a.albedo, b.albedo, t);
    s.normal = normalize(mix(a.normal, b.normal, t));
    s.emission = mix(a.emission, b.emission, t);
    s.specular = mix(a.specular, b.specular, t);
    s.regolith = mix(a.regolith, b.regolith, t);
    return s;
}
`;
