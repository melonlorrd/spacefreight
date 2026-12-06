// WGSL for sun shadows. A depth-only pass draws the hulls from the Sun's direction into a shadow map; ships, stations
// and rocks then look it up to learn whether the Sun reaches each point. An orthographic box round the ship, a few
// centimetres a texel, so the hull shadows itself crisply.

/** Shadow map size in texels, and the bytes of the Shadow uniform block; must match SHADOW_WGSL. */
export const SHADOW_SIZE = 2048;
export const SHADOW_BYTES = 80;

/** The depth-only pass: a hull's positions through its model matrix and the light's view-projection. */
export const SHADOW_CASTER_WGSL = /* wgsl */ `
struct Shadow {
    matrix: mat4x4f,
    // texel size in m (x), depth bias (y), enabled (z), unused (w)
    params: vec4f,
};
@group(0) @binding(0) var<uniform> shadow: Shadow;

struct Caster {
    model: mat4x4f,
};
@group(1) @binding(0) var<uniform> caster: Caster;

@vertex
fn vertexMain(@location(0) position: vec3f) -> @builtin(position) vec4f {
    return shadow.matrix * (caster.model * vec4f(position, 1.0));
}
`;

/** Shadow lookups for receivers, at group 2. sunVisible gives 0 in shadow, 1 in sunlight, soft at the edge. */
export const SHADOW_WGSL = /* wgsl */ `
struct Shadow {
    matrix: mat4x4f,
    params: vec4f,
};
@group(2) @binding(0) var shadowMap: texture_depth_2d;
@group(2) @binding(1) var shadowSampler: sampler_comparison;
@group(2) @binding(2) var<uniform> shadow: Shadow;

fn sunVisible(world: vec3f, normal: vec3f) -> f32 {
    if (shadow.params.z < 0.5) {
        return 1.0;
    }
    // Offset along the normal past the filter's reach (taps up to 2.25 texels out) so a surface does not shadow itself.
    let p = shadow.matrix * vec4f(world + normal * shadow.params.x * 3.5, 1.0);
    let uv = vec2f(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
    if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0)) || p.z > 1.0) {
        return 1.0;
    }
    let texel = 1.0 / ${SHADOW_SIZE}.0;
    // 4x4 bilinear PCF taps 1.5 texels apart: a soft edge about six texels wide, so the map's texels never show as
    // steps, even across a station where one texel is half a metre.
    var lit = 0.0;
    for (var y = 0; y < 4; y++) {
        for (var x = 0; x < 4; x++) {
            let offset = (vec2f(f32(x), f32(y)) - 1.5) * 1.5 * texel;
            lit += textureSampleCompareLevel(shadowMap, shadowSampler, uv + offset, p.z - shadow.params.y);
        }
    }
    return lit / 16.0;
}
`;
