// Light on a point in space: direct sunlight with eclipses by bodies, and the reflected light of the brightest body.

import {AU, SOLAR_CONSTANT} from './units.js';

/**
 * @typedef {import('../types.js').BodyDef} BodyDef
 * @typedef {import('../types.js').BodyState} BodyState
 * @typedef {import('../types.js').Vec3} Vec3
 */

/**
 * Sunlight at a point: the unit direction to the Sun, the fraction of the solar disc not hidden by any body (with a
 * real penumbra from the disc's size), and the irradiance in W/m^2.
 * @param {BodyDef[]} bodies
 * @param {BodyState[]} states
 * @param {Vec3} point
 */
export function sunlight(bodies, states, point) {
    const sun = states[0].position;
    const toSun = [sun[0] - point[0], sun[1] - point[1], sun[2] - point[2]];
    const distance = Math.hypot(toSun[0], toSun[1], toSun[2]);
    const direction = toSun.map((x) => x / distance);
    const sunAngle = Math.asin(Math.min(1, bodies[0].radius / distance));
    let visible = 1;
    for (let i = 1; i < bodies.length; i++) {
        const p = states[i].position;
        const to = [p[0] - point[0], p[1] - point[1], p[2] - point[2]];
        const d = Math.hypot(to[0], to[1], to[2]);
        if (d >= distance || d <= bodies[i].radius) {
            continue;
        }
        const bodyAngle = Math.asin(bodies[i].radius / d);
        const cos = (to[0] * direction[0] + to[1] * direction[1] + to[2] * direction[2]) / d;
        const separation = Math.acos(Math.max(-1, Math.min(1, cos)));
        if (separation >= sunAngle + bodyAngle) {
            continue;
        }
        visible = Math.min(visible, 1 - discOverlap(sunAngle, bodyAngle, separation) / (Math.PI * sunAngle * sunAngle));
    }
    visible = Math.max(0, visible);
    const irradiance = SOLAR_CONSTANT * (AU / distance) ** 2 * visible;
    return {direction, visible, irradiance};
}

/**
 * The light reflected onto a point by the body that sends the most: a Lambert sphere of geometric albedo p sends
 * p · E · (R/d)^2 · Φ(α), Φ(α) = (sin α + (π − α) cos α) / π. Returns its direction, irradiance and body index.
 * @param {BodyDef[]} bodies
 * @param {BodyState[]} states
 * @param {Vec3} point
 */
export function planetshine(bodies, states, point) {
    let best = {index: -1, irradiance: 0, direction: [0, 0, 1]};
    for (let i = 1; i < bodies.length; i++) {
        const p = states[i].position;
        const to = [p[0] - point[0], p[1] - point[1], p[2] - point[2]];
        const d = Math.hypot(to[0], to[1], to[2]);
        if (d <= bodies[i].radius) {
            continue;
        }
        const r = Math.hypot(p[0], p[1], p[2]);
        const fromBodyToSun = p.map((x) => -x / r);
        const fromBodyToPoint = to.map((x) => -x / d);
        const cos = fromBodyToSun[0] * fromBodyToPoint[0] + fromBodyToSun[1] * fromBodyToPoint[1] + fromBodyToSun[2] * fromBodyToPoint[2];
        const phase = Math.acos(Math.max(-1, Math.min(1, cos)));
        const lambert = (Math.sin(phase) + (Math.PI - phase) * Math.cos(phase)) / Math.PI;
        const irradiance = bodies[i].look.albedo * SOLAR_CONSTANT * (AU / r) ** 2 * (bodies[i].radius / d) ** 2 * lambert;
        if (irradiance > best.irradiance) {
            best = {index: i, irradiance, direction: to.map((x) => x / d)};
        }
    }
    return best;
}

/**
 * Area of overlap of two discs of radii a and b whose centres are c apart (small angles, so the sky is flat).
 * @param {number} a
 * @param {number} b
 * @param {number} c
 */
export function discOverlap(a, b, c) {
    if (c >= a + b) {
        return 0;
    }
    if (c <= Math.abs(a - b)) {
        return Math.PI * Math.min(a, b) ** 2;
    }
    const alpha = Math.acos((c * c + a * a - b * b) / (2 * c * a));
    const beta = Math.acos((c * c + b * b - a * a) / (2 * c * b));
    return a * a * (alpha - Math.sin(2 * alpha) / 2) + b * b * (beta - Math.sin(2 * beta) / 2);
}
