// Packs one frame of the game into the float32 layouts the shaders read: camera-relative, so float64 positions are
// subtracted before they lose precision.

import {cameraPose, pixelRadius} from '../core/camera.js';
import {feetAltitude} from '../core/contact.js';
import {SHIP_CLASSES} from '../core/drives.js';
import {dominantBody} from '../core/gravity.js';
import {planetshine, sunlight} from '../core/light.js';
import {perspectiveReversedInfinite} from '../core/math/mat.js';
import {between, fromAxisAngle, toMat3} from '../core/math/quat.js';
import {allCharted, CATALOGUE_EPOCH, elementsOf} from '../core/populations.js';
import {thrustAcceleration} from '../core/ship.js';
import {firingJets} from '../core/shipgen.js';
import {DESIGNS, RING_GRAVITY, RING_RADIUS, STATIONS, stationState} from '../core/stations.js';
import {COMPANIES, trafficShips} from '../core/traffic.js';
import {AU, SOLAR_CONSTANT} from '../core/units.js';
import {wreckState} from '../core/wrecks.js';
import {ORBIT_FLOATS} from './shaders/belt.js';
import {BODY_FLOATS, STYLES} from './shaders/bodies.js';
import {DUST_FLOATS} from './shaders/dust.js';
import {PLUME_FLOATS} from './shaders/plume.js';
import {MAX_JETS, RCS_FLOATS} from './shaders/rcs.js';
import {ROCK_FLOATS} from './shaders/rock.js';
import {SHADOW_SIZE} from './shaders/shadow.js';
import {MAX_SPARKS, SPARK_FLOATS} from './shaders/sparks.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').CameraPose} CameraPose
 */

export const NEAR_PLANE = 0.05;
/** Bodies smaller than this many pixels in radius are drawn as points. */
const POINT_RADIUS = 1.5;
/** Point sprites reach this many Gaussian sigmas, in pixels. */
const POINT_REACH = 5;

/**
 * Frame uniforms: view, projection, inverse view, viewport, camera, Sun, pixel size.
 * @param {Game} game
 * @param {CameraPose} pose
 * @param {{width: number, height: number}} target render-target size in pixels
 * @param {number} seconds real time
 */
export function frameUniforms(game, pose, target, seconds) {
    const data = new Float32Array(64);
    const {right: r, up: u, forward: f} = pose;
    data.set([r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, 0, 0, 0, 1], 0);
    const aspect = target.width / target.height;
    data.set(perspectiveReversedInfinite(pose.fovY, aspect, NEAR_PLANE), 16);
    data.set([r[0], r[1], r[2], 0, u[0], u[1], u[2], 0, -f[0], -f[1], -f[2], 0, 0, 0, 0, 1], 32);
    data.set([target.width, target.height, 1 / target.width, 1 / target.height], 48);
    const tanHalf = Math.tan(pose.fovY / 2);
    data.set([NEAR_PLANE, tanHalf, aspect, seconds % 10_000], 52);
    const sun = game.states[0].position.map((p, k) => p - pose.eye[k]);
    const d = Math.hypot(sun[0], sun[1], sun[2]);
    data.set([sun[0] / d, sun[1] / d, sun[2] / d, SOLAR_CONSTANT * (AU / d) ** 2], 56);
    const pixelsPerRadian = target.height / 2 / tanHalf;
    data.set([1 / pixelsPerRadian ** 2, pixelsPerRadian, 0, 0], 60);
    return data;
}

/**
 * One Body record per visible body, and which of them carry rings.
 * @param {Game} game
 * @param {CameraPose} pose
 * @param {{width: number, height: number}} target
 */
export function bodyInstances(game, pose, target) {
    const records = [];
    /** The body each record draws: its index in game.bodies. */
    const indices = [];
    const ringed = [];
    /** Small bodies big enough on screen to draw as their shape mesh instead. */
    const rocks = [];
    const pixelsPerRadian = target.height / 2 / Math.tan(pose.fovY / 2);
    for (const [i, body] of game.bodies.entries()) {
        const state = game.states[i];
        const rel = state.position.map((p, k) => p - pose.eye[k]);
        const d = Math.hypot(rel[0], rel[1], rel[2]);
        const air = body.look.atmosphere;
        const bound = body.radius + (air?.height ?? 0);
        const ahead = rel[0] * pose.forward[0] + rel[1] * pose.forward[1] + rel[2] * pose.forward[2];
        const inside = d < bound * 1.0005;
        if (!inside && ahead < -bound) {
            continue;
        }
        const pixels = pixelRadius(pose, target, body.radius, d);
        const point = !inside && pixels < POINT_RADIUS;
        if (!point && body.look.shape && body.look.shape.form !== 'spheroid') {
            rocks.push(i);
            continue;
        }
        let half = inside ? 0 : (bound * d) / Math.sqrt(Math.max(d * d - bound * bound, 1e-6 * d * d));
        if (point) {
            half = Math.max(half, ((POINT_REACH * 0.7) / pixelsPerRadian) * d);
        }
        const r = Math.hypot(...state.position);
        const sunDir = r > 0 ? state.position.map((x) => -x / r) : [0, 0, 1];
        const a = state.axes;
        const record = new Float32Array(BODY_FLOATS);
        record.set([rel[0], rel[1], rel[2], body.radius], 0);
        record.set([a[0], a[1], a[2], body.polarRadius], 4);
        record.set([a[3], a[4], a[5], half], 8);
        record.set([a[6], a[7], a[8], body.look.albedo], 12);
        record.set([sunDir[0], sunDir[1], sunDir[2], r > 0 ? SOLAR_CONSTANT * (AU / r) ** 2 : 0], 16);
        record.set([...body.look.base, body.look.seed], 20);
        record.set([...body.look.accent, STYLES[body.look.style]], 24);
        record.set([air?.height ?? 0, air?.scaleHeight ?? 1, air?.mie ?? 0, (game.time / 86_400) % 1000], 28);
        record.set([...(air?.rayleigh ?? [0, 0, 0]), point ? 1 : 0], 32);
        record.set([...(air?.mieColor ?? [1, 1, 1]), inside ? 1 : 0], 36);
        record.set([body.look.rings?.inner ?? 0, body.look.rings?.outer ?? 0, pixels, 0], 40);
        records.push(record);
        indices.push(i);
        if (body.look.rings && !point && !inside) {
            ringed.push(records.length - 1);
        }
    }
    const data = new Float32Array(Math.max(records.length, 1) * BODY_FLOATS);
    for (const [k, r] of records.entries()) {
        data.set(r, k * BODY_FLOATS);
    }
    return {data, count: records.length, indices, ringed, rocks};
}

/**
 * Ship uniforms: model matrix (rotation and camera-relative position), sunlight after eclipses, and planetshine.
 * @param {Game} game
 * @param {CameraPose} pose
 */
export function shipUniforms(game, pose) {
    const ship = game.ship;
    const m = toMat3(ship.attitude);
    const rel = ship.position.map((p, k) => p - pose.eye[k]);
    const data = new Float32Array(32);
    data.set([m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, rel[0], rel[1], rel[2], 1], 0);
    const sun = sunlight(game.bodies, game.states, ship.position);
    data.set([...sun.direction, sun.irradiance], 16);
    const shine = planetshine(game.bodies, game.states, ship.position);
    const colour = shine.index >= 0 ? game.bodies[shine.index].look.base : [1, 1, 1];
    const lum = 0.2126 * colour[0] + 0.7152 * colour[1] + 0.0722 * colour[2] || 1;
    data.set([...shine.direction, shine.irradiance], 20);
    data.set([colour[0] / lum, colour[1] / lum, colour[2] / lum, 7], 24);
    data.set([...COMPANIES[0].livery, 1], 28);
    return data;
}

export {cameraPose};

/** How each drive's jet looks: length and width in m, brightness, colour, shock spacing, and pulses a second (0 for
 * a steady jet). Hydrogen from a solid core at 2,700 K is faint; a gas core's exhaust, tens of thousands of kelvin, is
 * not; a pulse drive is a flash behind the plate each second. */
const PLUMES = {
    fusion: {length: 700, radius: 2.6, spread: 0.03, decay: 110, diamonds: 22, radiance: 3e3, kelvin: 25_000, tint: [0.85, 0.92, 1.1]},
    chemical: {length: 90, radius: 2.4, spread: 0.16, decay: 18, diamonds: 4.5, radiance: 1.5e3, kelvin: 3300, tint: [1, 0.9, 0.8]},
    ion: {length: 90, radius: 0.9, spread: 0.02, decay: 45, diamonds: 1e6, radiance: 60, kelvin: 12_000, tint: [0.6, 0.35, 1.2]},
    thermal: {length: 120, radius: 2.6, spread: 0.06, decay: 30, diamonds: 7, radiance: 40, kelvin: 2700, tint: [1.1, 0.85, 0.95]},
    gascore: {length: 420, radius: 3.0, spread: 0.04, decay: 90, diamonds: 14, radiance: 2.2e3, kelvin: 20_000, tint: [0.95, 0.85, 1.2]},
    pulse: {length: 260, radius: 10, spread: 0.35, decay: 70, diamonds: 1e6, radiance: 1.5e4, kelvin: 15_000, tint: [1, 0.95, 0.9]},
};
/** Pulses a second, per drive. */
const PULSE_RATE = {chemical: 0, ion: 0, fusion: 0, thermal: 0, gascore: 0, pulse: 1};

/**
 * Plume uniforms for the ship's drive, or null when it is not firing.
 * @param {Game} game
 * @param {CameraPose} pose
 * @param {number} seconds
 */
export function plumeUniforms(game, pose, seconds) {
    const ship = game.ship;
    if (ship.throttle <= 0 || ship.crashed) {
        return null;
    }
    return plumeFor(ship, pose, seconds);
}

/**
 * Plume uniforms for any ship by class, attitude, position and throttle.
 * @param {{classId: import('../types.js').ShipClassId, attitude: number[], position: number[], throttle: number}} ship
 * @param {CameraPose} pose
 * @param {number} seconds
 */
function plumeFor(ship, pose, seconds) {
    const cls = SHIP_CLASSES[ship.classId];
    const plume = PLUMES[cls.drive];
    const m = toMat3(ship.attitude);
    const rel = ship.position.map((p, k) => p - pose.eye[k]);
    const data = new Float32Array(PLUME_FLOATS);
    data.set([m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, rel[0], rel[1], rel[2], 1], 0);
    data.set([-cls.length / 2, plume.length, plume.radius, plume.spread], 16);
    data.set([plume.decay, plume.diamonds, ship.throttle, plume.radiance], 20);
    data.set([...plume.tint, plume.kelvin], 24);
    data.set([PULSE_RATE[cls.drive], seconds % 1000, 0, 0], 28);
    return data;
}

/**
 * Rock uniforms for a small body drawn as its mesh: model matrix from its axes, light, colour and size.
 * @param {Game} game
 * @param {CameraPose} pose
 * @param {number} index
 */
export function rockUniforms(game, pose, index) {
    const body = game.bodies[index];
    const state = game.states[index];
    const m = state.axes;
    const rel = state.position.map((p, k) => p - pose.eye[k]);
    const data = new Float32Array(ROCK_FLOATS);
    data.set([m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, rel[0], rel[1], rel[2], 1], 0);
    const sun = sunlight(game.bodies, game.states, state.position);
    data.set([...sun.direction, sun.irradiance], 16);
    const shine = planetshine(game.bodies, game.states, state.position);
    data.set([...shine.direction, shine.index === index ? 0 : shine.irradiance], 20);
    data.set([...body.look.base, body.look.albedo], 24);
    data.set([...body.look.accent, body.look.seed], 28);
    const [a, b, c] = body.look.shape?.extent ?? [body.radius, body.radius, body.radius];
    data.set([Math.cbrt(a * b * c), 0, 0, 0], 32);
    return data;
}

/** Bodies brighter than this magnitude are drawn no fainter within the reach below. */
const BELT_FLOOR_MAGNITUDE = 7.5;
const BELT_FLOOR_REACH = 0.3 * AU;

/**
 * The charted catalogue as orbits for the GPU: elements, mean motion and absolute magnitude H, from the diameter and
 * albedo by D = 1329 km / sqrt(p) · 10^(-H/5).
 */
export function beltOrbits() {
    const list = allCharted();
    const data = new Float32Array(list.length * ORBIT_FLOATS);
    for (const [k, body] of list.entries()) {
        const el = elementsOf(body);
        const n = Math.sqrt(1.32712440041e20 / el.a ** 3);
        const h = 5 * Math.log10(1329 / (body.diameter * Math.sqrt(body.albedo)));
        data.set([el.a, el.e, el.i, el.node, el.peri, el.meanAnomaly, n, h], k * ORBIT_FLOATS);
    }
    return {data, count: list.length};
}

/**
 * The belt pass's uniforms: where the camera is and how long since the catalogue epoch.
 * @param {Game} game
 * @param {CameraPose} pose
 */
export function beltUniforms(game, pose) {
    return Float32Array.of(...pose.eye, game.time - CATALOGUE_EPOCH, BELT_FLOOR_MAGNITUDE, BELT_FLOOR_REACH, 0, 0);
}

/** Stations farther than this from the camera are not drawn, m: they would be under a pixel. */
const STATION_DRAW_RANGE = 3e6;

/**
 * Ship-shader uniforms for each station near enough to see: its ring turns about its host's pole for spin gravity.
 * @param {Game} game
 * @param {CameraPose} pose
 * @returns {{index: number, data: Float32Array<ArrayBuffer>}[]}
 */
export function stationUniforms(game, pose) {
    const out = [];
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    for (const [index, station] of STATIONS.entries()) {
        stationState(game.bodies, game.states, station, game.time, p, v);
        const rel = p.map((x, k) => x - pose.eye[k]);
        if (Math.hypot(rel[0], rel[1], rel[2]) > STATION_DRAW_RANGE) {
            continue;
        }
        const host = game.states[game.bodies.findIndex((b) => b.name === station.host)];
        const z = [host.axes[6], host.axes[7], host.axes[8]];
        const helper = Math.abs(z[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
        const x0 = unit3(cross3(helper, z));
        const y0 = cross3(z, x0);
        const spin = DESIGNS[station.design].spins ? Math.sqrt(RING_GRAVITY / RING_RADIUS[index]) * (game.time % 100_000) : 0;
        const c = Math.cos(spin);
        const sn = Math.sin(spin);
        const x = x0.map((a, k) => a * c + y0[k] * sn);
        const y = y0.map((a, k) => -x0[k] * sn + a * c);
        const data = new Float32Array(28);
        data.set([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, rel[0], rel[1], rel[2], 1], 0);
        const sun = sunlight(game.bodies, game.states, p);
        data.set([...sun.direction, sun.irradiance], 16);
        const shine = planetshine(game.bodies, game.states, p);
        data.set([...shine.direction, shine.irradiance], 20);
        data.set([1, 1, 1, 11 + index], 24);
        out.push({index, data});
    }
    return out;
}

/**
 * @param {number[]} a
 * @param {number[]} b
 */
function cross3(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** @param {number[]} v */
function unit3(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return v.map((x) => x / l);
}

/** Dust rises within this height of the ground, m. */
const DUST_HEIGHT = 300;

/**
 * The two regolith emitters, thruster dust and drill tailings, as Dust uniform blocks. Strength 0 hides one.
 * @param {Game} game
 * @param {CameraPose} pose
 * @param {number} seconds
 * @returns {Float32Array<ArrayBuffer>[]}
 */
export function dustUniforms(game, pose, seconds) {
    const ship = game.ship;
    const blank = () => new Float32Array(DUST_FLOATS);
    if (!game.started || ship.crashed || ship.docked !== null) {
        return [blank(), blank()];
    }
    const index = ship.landed ? ship.landed.body : dominantBody(game.bodies, game.states, ship.position);
    const body = game.bodies[index];
    if (!body.look.shape) {
        return [blank(), blank()];
    }
    const state = game.states[index];
    const {height, normal, feet} = feetAltitude(body, state, ship);
    if (height > DUST_HEIGHT) {
        return [blank(), blank()];
    }
    const r = Math.hypot(...feet.map((x, k) => x - state.position[k]));
    const g = body.mu / (r * r);
    const sun = sunlight(game.bodies, game.states, feet);
    // Sunlit regolith in a thin cloud: a fraction of the radiance of the ground itself.
    const lit = (body.look.albedo * sun.irradiance) / Math.PI;
    const ground = feet.map((x, k) => x - normal[k] * Math.max(0, height) - pose.eye[k]);
    const blowing =
        Math.min(1, thrustAcceleration(ship) / 0.02 + (game.autopilot.mode === 'landing' ? 0.4 : 0)) *
        (1 - Math.max(0, height) / DUST_HEIGHT);
    const thruster = new Float32Array(DUST_FLOATS);
    thruster.set([...ground, blowing], 0);
    thruster.set([...normal, Math.cos(1.2)], 4);
    thruster.set([...normal.map((x) => -x * g), 12], 8);
    thruster.set([25, seconds % 10_000, lit * 0.6, 0], 12);
    thruster.set([...sun.direction, 0], 16);
    const tailings = new Float32Array(DUST_FLOATS);
    const vent = feet.map((x, k) => x - pose.eye[k]);
    tailings.set([...vent, game.career.mining.drilling ? 1 : 0], 0);
    tailings.set([...normal, Math.cos(0.45)], 4);
    tailings.set([...normal.map((x) => -x * g), 3], 8);
    tailings.set([90, seconds % 10_000, lit * 0.9, 0], 12);
    tailings.set([...sun.direction, 0], 16);
    return [thruster, tailings];
}

/** At most this many hulks are under contract at once. */
export const MAX_WRECKS = 3;
/** A hulk in tow trails this far behind the ship's tail, m. */
const TOW_LENGTH = 120;
/** Hulks tumble slowly, rad/s. */
const WRECK_TUMBLE = 0.01;

/**
 * Ship-shader uniforms for each disabled ship under contract that is near enough to see: adrift and tumbling, or in
 * tow behind the ship. The crew's ship is left behind once they are aboard.
 * @param {Game} game
 * @param {CameraPose} pose
 * @returns {Float32Array<ArrayBuffer>[]}
 */
export function wreckUniforms(game, pose) {
    const out = [];
    const ship = game.ship;
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    for (const contract of game.career.contracts) {
        const wreck = contract.wreck;
        if (!wreck || out.length >= MAX_WRECKS || (contract.loaded && contract.kind === 'rescue')) {
            continue;
        }
        /** @type {number[]} */
        let m;
        if (contract.loaded) {
            m = toMat3(ship.attitude);
            const reach = ship.length / 2 + TOW_LENGTH + HULK_LENGTH / 2;
            for (let k = 0; k < 3; k++) {
                p[k] = ship.position[k] - m[6 + k] * reach;
            }
        } else {
            wreckState(game.bodies, game.states, wreck, game.time, p, v);
            const a = WRECK_TUMBLE * (game.time % 1e6) + contract.id;
            const axis = unit3([Math.sin(contract.id), Math.cos(contract.id * 1.7), 0.5]);
            m = toMat3(fromAxisAngle(axis, a));
        }
        const rel = p.map((x, k) => x - pose.eye[k]);
        if (Math.hypot(rel[0], rel[1], rel[2]) > STATION_DRAW_RANGE) {
            continue;
        }
        const data = new Float32Array(28);
        data.set([m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, rel[0], rel[1], rel[2], 1], 0);
        const sun = sunlight(game.bodies, game.states, p);
        data.set([...sun.direction, sun.irradiance], 16);
        const shine = planetshine(game.bodies, game.states, p);
        data.set([...shine.direction, shine.irradiance], 20);
        data.set([1, 1, 1, 21 + contract.id], 24);
        out.push(data);
    }
    return out;
}

/** The hulks are haulers, this long, m. */
const HULK_LENGTH = 120;

/** RCS jets are this long at full strength, as a share of the ship's radius. */
const JET_LENGTH = 0.9;

/**
 * Uniforms for the RCS jets firing now, or null when none are.
 * @param {Game} game
 * @param {CameraPose} pose
 * @param {number} seconds
 * @returns {{data: Float32Array<ArrayBuffer>, count: number} | null}
 */
export function rcsUniforms(game, pose, seconds) {
    const ship = game.ship;
    if (!game.started || ship.crashed || ship.docked !== null || ship.rcsGas <= 0) {
        return null;
    }
    const jets = firingJets(ship.classId, ship.firing).slice(0, MAX_JETS);
    if (jets.length === 0) {
        return null;
    }
    const data = new Float32Array(RCS_FLOATS);
    data.set(shipUniforms(game, pose).subarray(0, 20), 0);
    data.set([seconds % 1000, 0, 0, 0], 20);
    const length = SHIP_CLASSES[ship.classId].radius * JET_LENGTH;
    for (const [i, jet] of jets.entries()) {
        data.set([...jet.position, jet.strength, ...jet.exhaust, length * (0.5 + 0.5 * jet.strength)], 24 + i * 8);
    }
    return {data, count: jets.length};
}

/** The shadow box's half-width round the ship, as a share of its length, and near a station, m. */
const SHADOW_REACH = 0.85;
const STATION_SHADOW_REACH = 450;

/**
 * The sun's shadow camera: an orthographic box round the ship, looking along the sunlight, as a Shadow uniform block
 * (view-projection matrix, then texel size, depth bias and whether shadows are on). Camera-relative, like everything.
 * @param {Game} game
 * @param {CameraPose} pose
 * @param {boolean} nearStation
 */
export function shadowUniforms(game, pose, nearStation) {
    const data = new Float32Array(20);
    const ship = game.ship;
    if (!game.started || game.camera.view === 'cockpit') {
        return data;
    }
    const sun = sunlight(game.bodies, game.states, ship.position).direction;
    const reach = nearStation ? STATION_SHADOW_REACH : Math.max(30, ship.length * SHADOW_REACH);
    const centre = ship.position.map((p, k) => p - pose.eye[k]);
    // Light axes: z toward the Sun, x and y across the beam.
    const z = sun;
    const helper = Math.abs(z[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const x = unit3(cross3(helper, z));
    const y = cross3(z, x);
    const dot = (/** @type {number[]} */ a, /** @type {number[]} */ b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    // Orthographic: x and y to [-1, 1] over ±reach about the centre; depth 0 nearest the Sun, 1 at 4·reach.
    const s = 1 / reach;
    const depth = 1 / (4 * reach);
    const toward = 2 * reach;
    const m = [
        x[0] * s,
        y[0] * s,
        -z[0] * depth,
        0,
        x[1] * s,
        y[1] * s,
        -z[1] * depth,
        0,
        x[2] * s,
        y[2] * s,
        -z[2] * depth,
        0,
        -dot(x, centre) * s,
        -dot(y, centre) * s,
        (dot(z, centre) + toward) * depth,
        1,
    ];
    data.set(m, 0);
    data.set([(2 * reach) / SHADOW_SIZE, 0.0015, 1, 0], 16);
    return data;
}

/** Traffic nearer than this is drawn, m, at most this many ships, nearest first. */
const TRAFFIC_DRAW_RANGE = 3e6;
export const MAX_TRAFFIC = 12;

/**
 * Ship and plume uniforms for the traffic near enough to see.
 * @param {Game} game
 * @param {CameraPose} pose
 * @param {number} seconds
 * @returns {{classId: import('../types.js').ShipClassId, ship: Float32Array<ArrayBuffer>, plume: Float32Array<ArrayBuffer> | null}[]}
 */
export function trafficUniforms(game, pose, seconds) {
    if (!game.started) {
        return [];
    }
    const near = trafficShips(game)
        .map((t) => ({t, d: Math.hypot(...t.position.map((x, k) => x - pose.eye[k]))}))
        .filter(({d}) => d < TRAFFIC_DRAW_RANGE)
        .sort((a, b) => a.d - b.d)
        .slice(0, MAX_TRAFFIC);
    return near.map(({t}) => {
        const m = toMat3(t.attitude);
        const rel = t.position.map((x, k) => x - pose.eye[k]);
        const data = new Float32Array(32);
        data.set([m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, rel[0], rel[1], rel[2], 1], 0);
        const sun = sunlight(game.bodies, game.states, t.position);
        data.set([...sun.direction, sun.irradiance], 16);
        const shine = planetshine(game.bodies, game.states, t.position);
        data.set([...shine.direction, shine.irradiance], 20);
        data.set([1, 1, 1, 31 + (t.id % 97)], 24);
        data.set([...COMPANIES[t.company].livery, 1], 28);
        return {classId: t.classId, ship: data, plume: t.throttle > 0 ? plumeFor(t, pose, seconds) : null};
    });
}

/** The raider's livery: dark red. */
const RAIDER_LIVERY = [0.16, 0.03, 0.03];

/**
 * The raider as a ship to draw (torch hull, dark livery) with its plume, or null without one in sight.
 * @param {Game} game
 * @param {CameraPose} pose
 * @param {number} seconds
 */
export function raiderUniforms(game, pose, seconds) {
    const raider = game.combat.raider;
    if (!raider || raider.stance === 'destroyed' || !game.started) {
        return null;
    }
    const position = game.ship.position.map((x, k) => x + raider.position[k]);
    if (Math.hypot(...position.map((x, k) => x - pose.eye[k])) > TRAFFIC_DRAW_RANGE) {
        return null;
    }
    const attitude = between([0, 0, 1], raider.heading);
    const m = toMat3(attitude);
    const rel = position.map((x, k) => x - pose.eye[k]);
    const data = new Float32Array(32);
    data.set([m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, rel[0], rel[1], rel[2], 1], 0);
    const sun = sunlight(game.bodies, game.states, position);
    data.set([...sun.direction, sun.irradiance], 16);
    const shine = planetshine(game.bodies, game.states, position);
    data.set([...shine.direction, shine.irradiance], 20);
    data.set([1, 1, 1, 13], 24);
    data.set([...RAIDER_LIVERY, 1], 28);
    const plume = raider.throttle > 0 ? plumeFor({classId: 'torch', attitude, position, throttle: raider.throttle}, pose, seconds) : null;
    return {ship: data, plume};
}

/**
 * The sprites of a fight: missile motors burning, coilgun tracers and the flashes of hits, as SPARK_FLOATS each.
 * Bend: slugs are drawn as faint tracers; a real 2 kg slug would be invisible.
 * @param {Game} game
 * @param {CameraPose} pose
 * @returns {{data: Float32Array<ArrayBuffer>, count: number}}
 */
export function sparkUniforms(game, pose) {
    const data = new Float32Array(MAX_SPARKS * SPARK_FLOATS);
    let count = 0;
    const put = (
        /** @type {number[]} */ rel,
        /** @type {number} */ radius,
        /** @type {number[]} */ colour,
        /** @type {number} */ radiance,
    ) => {
        if (count >= MAX_SPARKS) {
            return;
        }
        const at = game.ship.position.map((x, k) => x + rel[k] - pose.eye[k]);
        data.set([...at, radius, ...colour, radiance], count * SPARK_FLOATS);
        count++;
    };
    for (const missile of game.combat.missiles) {
        put(missile.position, 3, [1, 0.8, 0.55], missile.deltaV > 0 ? 4e4 : 50);
    }
    for (const slug of game.combat.slugs) {
        put(slug.position, 1.5, [0.75, 0.85, 1], 2e3);
    }
    for (const flash of game.combat.flashes) {
        const fade = Math.max(0, 1 - flash.age / 3);
        put(flash.position, flash.size * (0.4 + flash.age), [1, 0.7, 0.4], 2e5 * fade * fade);
    }
    return {data, count};
}
