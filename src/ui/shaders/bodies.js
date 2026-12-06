// WGSL for the Sun, planets and moons: ray-traced oblate spheroids drawn on camera-facing quads, with procedural
// surfaces, single-scattering atmospheres and Saturn's ring shadow. Far bodies become flux-conserving points.

import {FRAME_WGSL, NOISE_WGSL} from './common.js';

/** Floats per body instance; must match BODY_WGSL's Body struct. */
export const BODY_FLOATS = 48;

/** Style numbers shared with ui/passes/bodies.js. */
export const STYLES = {sun: 0, rocky: 1, venus: 2, earth: 3, mars: 4, gas: 5, 'ice-giant': 6, io: 7, icy: 8, titan: 9, asteroid: 1};

const BODY_STRUCT = /* wgsl */ `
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
    pad: vec4f,
};
@group(1) @binding(0) var<storage, read> bodies: array<Body>;
`;

export const BODY_WGSL = /* wgsl */ `
${FRAME_WGSL}
${NOISE_WGSL}
${BODY_STRUCT}

struct Varyings {
    @builtin(position) position: vec4f,
    @location(0) @interpolate(flat) index: u32,
};

struct Output {
    @location(0) color: vec4f,
    @builtin(frag_depth) depth: f32,
};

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
const SUN_RADIANCE = 2.009e7;
/** Point sprites are this many pixels wide (Gaussian sigma). */
const POINT_SIGMA = 0.7;

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Varyings {
    let body = bodies[instance];
    let corner = vec2f(f32(vertex & 1u), f32((vertex >> 1u) & 1u)) * 2.0 - 1.0;
    var out: Varyings;
    out.index = instance;
    if (body.mie.w > 0.5) {
        // Inside the bounding sphere: cover the screen and let every pixel trace.
        out.position = vec4f(corner, 0.5, 1.0);
        return out;
    }
    let c = (frame.view * vec4f(body.centre.xyz, 0.0)).xyz;
    let d = length(c);
    let dir = c / d;
    let helper = select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(dir.y) > 0.9);
    let u = normalize(cross(helper, dir));
    let v = cross(dir, u);
    let half = body.axisY.w;
    let p = c + (u * corner.x + v * corner.y) * half;
    out.position = frame.proj * vec4f(p, 1.0);
    return out;
}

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

/** Henyey–Greenstein phase function. */
fn henyey(cosTheta: f32, g: f32) -> f32 {
    let g2 = g * g;
    return (1.0 - g2) / (4.0 * PI * pow(1.0 + g2 - 2.0 * g * cosTheta, 1.5));
}

/** Ring optical depth at radius r in m, Saturn's main rings with procedural ringlets. */
fn ringTau(r: f32, seed: u32) -> f32 {
    let km = r / 1000.0;
    var tau = 0.0;
    if (km > 66900.0 && km < 74500.0) { tau = 0.002; }
    else if (km < 92000.0 && km >= 74500.0) { tau = 0.08 + 0.06 * smoothstep(84000.0, 92000.0, km); }
    else if (km < 117580.0 && km >= 92000.0) { tau = mix(1.1, 2.6, smoothstep(95000.0, 112000.0, km)); }
    else if (km < 122170.0 && km >= 117580.0) { tau = select(0.12, 0.01, km < 117900.0); }
    else if (km < 136775.0 && km >= 122170.0) {
        tau = mix(0.55, 0.4, smoothstep(122170.0, 136000.0, km));
        if (abs(km - 133589.0) < 162.0 || abs(km - 136505.0) < 21.0) { tau = 0.002; }
    }
    else if (abs(km - 140220.0) < 25.0) { tau = 0.3; }
    let ringlets = 0.7 + 0.6 * (0.5 + 0.5 * gnoise(vec3f(km / 180.0, 0.5, 0.5), seed + 90u)) * (0.8 + 0.4 * gnoise(vec3f(km / 23.0, 0.5, 0.5), seed + 91u));
    return tau * ringlets;
}

/**
 * Single-scattering atmosphere along a ray in the body's scaled frame (planet radius 1). Returns in-scattered radiance
 * per unit solar irradiance (rgb) and the transmittance to the surface (a, grey average).
 */
fn atmosphere(body: Body, o: vec3f, d: vec3f, tEnd: f32, sunDir: vec3f, hitSurface: bool) -> vec4f {
    let radius = body.centre.w;
    let top = 1.0 + body.air.x / radius;
    let b = dot(o, d);
    let c = dot(o, o) - top * top;
    let disc = b * b - c;
    if (disc <= 0.0) {
        return vec4f(0.0, 0.0, 0.0, 1.0);
    }
    let root = sqrt(disc);
    let t0 = max(-b - root, 0.0);
    let t1 = select(-b + root, tEnd, hitSurface);
    if (t1 <= t0) {
        return vec4f(0.0, 0.0, 0.0, 1.0);
    }
    let steps = 8;
    let ds = (t1 - t0) / f32(steps);
    let scaleHeight = body.air.y;
    let betaR = body.rayleigh.rgb;
    let betaM = body.air.z;
    let cosTheta = dot(d, sunDir);
    let phaseR = 3.0 / (16.0 * PI) * (1.0 + cosTheta * cosTheta);
    let phaseM = henyey(cosTheta, 0.76);
    var depth = vec3f(0.0);
    var light = vec3f(0.0);
    for (var i = 0; i < steps; i++) {
        let p = o + d * (t0 + (f32(i) + 0.5) * ds);
        let r = length(p);
        let h = max((r - 1.0) * radius, 0.0);
        let rho = exp(-h / scaleHeight);
        let rhoM = exp(-h / (scaleHeight * 0.25));
        let stepMetres = ds * radius;
        let extinction = (betaR * rho + vec3f(betaM * rhoM * 1.1)) * stepMetres;
        // Light from the Sun: blocked by the planet, otherwise dimmed along the Kasten–Young air mass.
        let up = p / r;
        let cosChi = dot(up, sunDir);
        let behind = dot(p, sunDir) < 0.0 && length(p - sunDir * dot(p, sunDir)) < 1.0;
        let chi = degrees(acos(clamp(cosChi, -1.0, 1.0)));
        let airMass = 1.0 / max(cosChi + 0.50572 * pow(max(96.07995 - chi, 0.1), -1.6364), 0.02);
        let sunDepth = (betaR * rho + vec3f(betaM * rhoM * 1.1)) * scaleHeight * airMass;
        let transmitted = select(exp(-(depth + extinction * 0.5 + sunDepth)), vec3f(0.0), behind);
        light += transmitted * (betaR * rho * phaseR + vec3f(betaM * rhoM * phaseM)) * body.mie.rgb * stepMetres;
        depth += extinction;
    }
    let transmittance = exp(-depth);
    return vec4f(light, dot(transmittance, vec3f(0.3333)));
}

/** Taps across a pixel's footprint for the rings' shadow on the planet. */
const SHADOW_TAPS = 6;
/** The nearest-to-infinity depth that still passes a greater-than test against the cleared 0 (reversed Z). */
const FAR_DEPTH = 1e-30;

@fragment
fn fragmentMain(in: Varyings) -> Output {
    let body = bodies[in.index];
    let style = u32(body.accent.w);
    let ray = viewRay(in.position.xy);
    var out: Output;
    let centre = body.centre.xyz;
    let distance = length(centre);
    if (body.rayleigh.w > 0.5) {
        // Too small to resolve: a point whose total flux is the disc's.
        let toCentre = centre / distance;
        let off = length(cross(ray, toCentre));
        let sigma = POINT_SIGMA / frame.pixel.y;
        let solid = PI * pow(body.centre.w / distance, 2.0);
        var discRadiance = vec3f(SUN_RADIANCE);
        if (style != STYLE_SUN) {
            let phase = acos(clamp(dot(body.sun.xyz, -toCentre), -1.0, 1.0));
            let lambert = (sin(phase) + (PI - phase) * cos(phase)) / PI;
            discRadiance = body.base.rgb / max(luminance(body.base.rgb), 1e-3) * body.axisZ.w * body.sun.w / PI * lambert;
        }
        let weight = exp(-off * off / (2.0 * sigma * sigma)) / (2.0 * PI * sigma * sigma);
        if (weight * solid < 1e-12 || dot(ray, toCentre) < 0.0) {
            discard;
        }
        out.color = vec4f(preExpose(discRadiance * solid * weight), 1.0);
        out.depth = depthAt(ray, distance);
        return out;
    }
    // Into the body frame, scaled so the planet is the unit sphere.
    let radius = body.centre.w;
    let polar = body.axisX.w;
    let toBody = transpose(mat3x3f(body.axisX.xyz, body.axisY.xyz, body.axisZ.xyz));
    let squash = vec3f(1.0 / radius, 1.0 / radius, 1.0 / polar);
    let o = (toBody * -centre) * squash;
    let dRaw = (toBody * ray) * squash;
    let dLen = length(dRaw);
    let d = dRaw / dLen;
    let sunDir = normalize((toBody * body.sun.xyz) * vec3f(1.0, 1.0, polar / radius));
    // Closest approach first, then the chord: stable when the planet is small on screen.
    let along = -dot(o, d);
    let closest = o + d * along;
    let miss2 = dot(closest, closest);
    // How much of this pixel the disc covers, from how far inside the limb the ray passes in pixels: the limb is
    // smooth however the hit is sampled, which MSAA cannot give a shape found in the fragment shader.
    let pixelAtLimb = max(along, 0.0) / dLen / frame.pixel.y / radius;
    let coverage = clamp(0.5 + (1.0 - sqrt(miss2)) / max(pixelAtLimb, 1e-9), 0.0, 1.0);
    let hit = coverage > 0.0 && along > 0.0;
    var tHit = 1e30;
    if (hit) {
        let half = sqrt(max(1.0 - miss2, 0.0));
        tHit = along - half;
        if (tHit < 0.0) {
            tHit = along + half;
        }
    }
    let hasAir = body.air.x > 0.0;
    if (!hit && !hasAir && style != STYLE_SUN) {
        discard;
    }
    var radiance = vec3f(0.0);
    var subject = 1.0;
    let solar = body.sun.w;
    if (style == STYLE_SUN) {
        if (!hit) {
            discard;
        }
        let mu = sqrt(max(1.0 - miss2, 0.0));
        let limb = 1.0 - 0.6 * (1.0 - mu) - 0.2 * (1.0 - mu) * (1.0 - mu);
        let granules = 1.0 + 0.04 * gnoise(normalize(closest + d * (along - tHit)) * 220.0, 77u);
        radiance = vec3f(1.0, 0.96, 0.9) * SUN_RADIANCE * limb * granules * coverage;
        out.color = vec4f(preExpose(radiance), 0.0);
        out.depth = depthAt(ray, tHit / dLen);
        return out;
    }
    if (hit) {
        let p = o + d * tHit;
        let footprint = tHit / dLen / frame.pixel.y / radius;
        let s = surfaceOf(body, normalize(p), footprint, dot(normalize(p), sunDir) < 0.15);
        // The spheroid's true normal, tilted by the surface detail.
        let geometric = normalize(p * vec3f(1.0, 1.0, radius / polar));
        let n = normalize(s.normal + (geometric - normalize(p)));
        let mu0 = dot(n, sunDir);
        let mu = max(dot(n, -d), 1e-3);
        var lit = 0.0;
        if (mu0 > 0.0) {
            // Lambert, blended toward Lommel–Seeliger for dusty regolith, with an opposition surge.
            let lommel = 2.0 * mu0 / (mu0 + mu);
            let phase = acos(clamp(dot(sunDir, -d), -1.0, 1.0));
            let surge = 1.0 + s.regolith * 0.35 * exp(-phase / 0.06);
            lit = mix(mu0, lommel, s.regolith) * surge;
        }
        var shadow = 1.0;
        if (body.rings.y > 0.0 && sunDir.z * p.z < 0.0) {
            let tPlane = -p.z / sunDir.z;
            let q = (p + sunDir * tPlane) * radius;
            // Averaged over the pixel's footprint projected along the sunlight onto the rings, so thin gaps and
            // ringlets shade softly instead of breaking into dotted lines.
            let pixelSize = tHit / dLen / frame.pixel.y;
            let span = max(pixelSize / max(abs(sunDir.z), 0.05), 1.0);
            let rq = length(q.xy);
            var tau = 0.0;
            for (var k = 0; k < SHADOW_TAPS; k++) {
                tau += ringTau(rq + span * ((f32(k) + 0.5) / f32(SHADOW_TAPS) - 0.5), 6u);
            }
            shadow = exp(-(tau / f32(SHADOW_TAPS)) / abs(sunDir.z));
        }
        radiance = s.albedo * solar / PI * lit * shadow;
        if (s.specular > 0.0 && mu0 > 0.0) {
            let h = normalize(sunDir - d);
            let nh = max(dot(geometric, h), 0.0);
            let alpha = 0.06;
            let ggx = alpha * alpha / (PI * pow(nh * nh * (alpha * alpha - 1.0) + 1.0, 2.0));
            let fresnel = 0.02 + 0.98 * pow(clamp(1.0 - dot(h, -d), 0.0, 1.0), 5.0);
            radiance += vec3f(ggx * fresnel / (4.0 * mu) * mu0) * solar * s.specular * shadow;
        }
        if (mu0 < 0.1) {
            radiance += s.emission * smoothstep(0.1, -0.1, mu0);
        }

        if (style == STYLE_EARTH || style == STYLE_VENUS || style == STYLE_TITAN || style == STYLE_GAS) {
            // A cloud deck: a second noise layer, lit like the ground.
            let cloudy = style == STYLE_EARTH;
            if (cloudy) {
                let q = normalize(p);
                let drift = body.air.w * 0.3;
                let spinQ = vec3f(q.x * cos(drift) - q.y * sin(drift), q.x * sin(drift) + q.y * cos(drift), q.z);
                let warp = fbm(spinQ * 2.0, 21u, 3.0);
                let cover = smoothstep(0.02, 0.3, fbm(spinQ * 3.0 + warp, 22u, min(log2(0.25 / max(footprint, 1e-7)), 6.0)) + 0.12 * cos(latitudeOf(q) * 6.0));
                let cloudLight = max(dot(geometric, sunDir), 0.0);
                radiance = mix(radiance, vec3f(0.92) * solar / PI * cloudLight, cover * 0.9);
            }
        }
        radiance *= coverage;
        subject = coverage;
    } else {
        subject = 0.0;
    }
    if (hasAir) {
        let air = atmosphere(body, o, d, tHit, sunDir, hit);
        radiance = radiance * air.a + air.rgb * solar;
        if (!hit) {
            if (max(air.r, max(air.g, air.b)) * solar < 1e-6) {
                discard;
            }
            subject = 0.0;
        }
    }
    out.color = vec4f(preExpose(radiance), subject);
    let tWorld = select(along / dLen, tHit / dLen, hit);
    // A limb pixel less than half covered does not hide what lies behind (Saturn's far rings): it writes a depth
    // just this side of the far plane (which is the cleared 0, and would fail the depth test), so the rings still
    // draw there and no dark fringe outlines the planet against them.
    let behind = hit && coverage < 0.5;
    out.depth = select(depthAt(ray, max(tWorld, 0.0)), FAR_DEPTH, behind);
    return out;
}
`;

/** Saturn's rings: a quad in the ring plane, each pixel finds its radius, optical depth and scattered light. */
export const RING_WGSL = /* wgsl */ `
const RING_TAPS = 6;
${FRAME_WGSL}
${NOISE_WGSL}
${BODY_STRUCT}

struct Varyings {
    @builtin(position) position: vec4f,
    @location(0) @interpolate(flat) index: u32,
};

struct Output {
    @location(0) color: vec4f,
    @builtin(frag_depth) depth: f32,
};

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Varyings {
    let body = bodies[instance];
    let corner = vec2f(f32(vertex & 1u), f32((vertex >> 1u) & 1u)) * 2.0 - 1.0;
    let outer = body.rings.y;
    let p = body.centre.xyz + (body.axisX.xyz * corner.x + body.axisY.xyz * corner.y) * outer;
    var out: Varyings;
    out.index = instance;
    out.position = frame.proj * frame.view * vec4f(p, 1.0);
    return out;
}

${
    /* wgsl */ `
fn henyey(cosTheta: f32, g: f32) -> f32 {
    let g2 = g * g;
    return (1.0 - g2) / (4.0 * PI * pow(1.0 + g2 - 2.0 * g * cosTheta, 1.5));
}
`
}

${BODY_WGSL.slice(BODY_WGSL.indexOf('/** Ring optical depth'), BODY_WGSL.indexOf('/**\n * Single-scattering'))}

@fragment
fn fragmentMain(in: Varyings) -> Output {
    let body = bodies[in.index];
    let ray = viewRay(in.position.xy);
    let n = body.axisZ.xyz;
    let centre = body.centre.xyz;
    let denom = dot(ray, n);
    if (abs(denom) < 1e-7) {
        discard;
    }
    let t = dot(centre, n) / denom;
    if (t <= 0.0) {
        discard;
    }
    let p = ray * t - centre;
    let r = length(p);
    // A pixel spans many kilometres of ring: average the optical depth across its radial footprint, so ringlets,
    // gaps and the edges blend instead of shimmering.
    let span = max(fwidth(r), 1.0);
    if (r < body.rings.x - span || r > body.rings.y + span) {
        discard;
    }
    var tau = 0.0;
    for (var k = 0; k < RING_TAPS; k++) {
        let rk = r + span * ((f32(k) + 0.5) / f32(RING_TAPS) - 0.5);
        tau += select(0.0, ringTau(rk, 6u), rk >= body.rings.x && rk <= body.rings.y);
    }
    tau /= f32(RING_TAPS);
    if (tau < 1e-4) {
        discard;
    }
    let sun = body.sun.xyz;
    let mu0 = abs(dot(sun, n));
    let mu = max(abs(denom), 1e-4);
    let litSide = sign(dot(sun, n)) == sign(-denom);
    let cosPhase = dot(sun, -ray);
    // Ring particles are rough macroscopic bodies: strongly backscattering, with a small forward lobe from dust.
    let phase = henyey(-cosPhase, -0.55) * 0.85 + henyey(-cosPhase, 0.75) * 0.15;
    let km = r / 1000.0;
    let colour = select(vec3f(0.55, 0.52, 0.48), vec3f(0.9, 0.82, 0.68), km > 92000.0 && km < 117580.0) * select(1.0, 0.9, km > 122170.0);
    let albedo = 0.55;
    var radiance = vec3f(0.0);
    if (litSide) {
        radiance = colour * albedo * phase * mu0 / (mu0 + mu) * (1.0 - exp(-tau * (1.0 / mu0 + 1.0 / mu)));
    } else {
        let diff = mu0 - mu;
        let k = select((exp(-tau / mu0) - exp(-tau / mu)) * mu0 / diff, tau / mu * exp(-tau / mu), abs(diff) < 1e-4);
        radiance = colour * albedo * phase * k;
    }
    // Single scattering from a slab (Chandrasekhar), phase normalised over the sphere, times solar irradiance.
    // Bend: multiple scattering is approximated by brightening optically thick ring up to 2.2x, which brings the
    // B ring near Cassini's measured I/F of about 0.5.
    radiance *= body.sun.w * (1.0 + 0.6 * min(tau, 2.0));
    // The planet's shadow across the rings.
    let polar = body.axisX.w;
    let radius = body.centre.w;
    let toBody = transpose(mat3x3f(body.axisX.xyz, body.axisY.xyz, body.axisZ.xyz));
    let squash = vec3f(1.0 / radius, 1.0 / radius, 1.0 / polar);
    let ps = (toBody * p) * squash;
    let ls = normalize((toBody * sun) * squash);
    let along = -dot(ps, ls);
    let closest = ps + ls * along;
    if (along > 0.0) {
        let edge = span / radius;
        radiance *= smoothstep(1.0 - edge, 1.0 + edge, length(closest));
    }
    let alpha = 1.0 - exp(-tau / mu);
    var out: Output;
    out.color = vec4f(preExpose(radiance), alpha);
    out.depth = depthAt(ray, t);
    return out;
}
`;
