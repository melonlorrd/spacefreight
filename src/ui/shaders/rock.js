// WGSL for small bodies up close: their procedural shape mesh, shaded as regolith under hard sunlight and planetshine,
// with crater detail finer than the mesh added per pixel.

import {FRAME_WGSL, NOISE_WGSL} from './common.js';
import {SHADOW_WGSL} from './shadow.js';

/** Floats in the Rock uniform block; must match ROCK_WGSL. */
export const ROCK_FLOATS = 36;

export const ROCK_WGSL = /* wgsl */ `
${FRAME_WGSL}
${NOISE_WGSL}
${SHADOW_WGSL}

struct Rock {
    // body to world rotation with camera-relative translation
    model: mat4x4f,
    // unit direction to the Sun (xyz), irradiance after eclipses W/m^2 (w)
    sun: vec4f,
    // direction to the brightest planet (xyz), its irradiance (w)
    shine: vec4f,
    // base colour (rgb), geometric albedo (w)
    base: vec4f,
    // accent colour (rgb), seed (w)
    accent: vec4f,
    // mean radius m (x), unused (yzw)
    size: vec4f,
};
@group(1) @binding(0) var<uniform> rock: Rock;

struct VertexIn {
    @location(0) position: vec3f,
    @location(1) normal: vec3f,
};

struct Varyings {
    @builtin(position) position: vec4f,
    @location(0) world: vec3f,
    @location(1) normal: vec3f,
    @location(2) local: vec3f,
};

@vertex
fn vertexMain(in: VertexIn) -> Varyings {
    let world = rock.model * vec4f(in.position, 1.0);
    var out: Varyings;
    out.world = world.xyz;
    out.position = frame.proj * frame.view * world;
    out.normal = (rock.model * vec4f(in.normal, 0.0)).xyz;
    out.local = in.position;
    return out;
}

@fragment
fn fragmentMain(in: Varyings) -> @location(0) vec4f {
    let seed = u32(rock.accent.w);
    let size = rock.size.x;
    // Detail finer than the mesh: two octaves of craters and a grain, in units of the body's size.
    let p = in.local / size * 24.0;
    let footprint = length(in.world) / frame.pixel.y / size * 24.0;
    var gradient = vec3f(0.0);
    var scale = 1.0;
    for (var o = 0; o < 3; o++) {
        if (scale * footprint > 0.5) {
            break;
        }
        gradient += craterFieldGradient(p * scale, seed + u32(o) * 31u, 0.5).xyz * 0.6;
        scale *= 3.0;
    }
    let rotation = mat3x3f(rock.model[0].xyz, rock.model[1].xyz, rock.model[2].xyz);
    var n = normalize(in.normal);
    let g = rotation * gradient;
    n = normalize(n - (g - n * dot(g, n)) * 0.35);
    let v = normalize(-in.world);
    let mottling = 0.5 + 0.5 * fbm(p * 0.5, seed + 9u, 4.0);
    let albedo = mix(rock.accent.rgb, rock.base.rgb, mottling) / max(dot(rock.base.rgb, vec3f(0.2126, 0.7152, 0.0722)), 1e-3) * rock.base.w;
    // Lommel–Seeliger regolith with an opposition surge: the dusty, flat look of airless rock.
    let l = rock.sun.xyz;
    let mu0 = max(dot(n, l), 0.0);
    let mu = max(dot(n, v), 1e-3);
    let phase = acos(clamp(dot(l, v), -1.0, 1.0));
    let surge = 1.0 + 0.4 * exp(-phase / 0.06);
    var radiance = albedo / PI * rock.sun.w * (2.0 * mu0 / (mu0 + mu)) * surge * sunVisible(in.world, normalize(in.normal));
    let mus = max(dot(n, rock.shine.xyz), 0.0);
    radiance += albedo / PI * rock.shine.w * 2.0 * mus / (mus + mu);
    return vec4f(preExpose(radiance), 1.0);
}
`;
