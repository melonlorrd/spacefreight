// The camera rig: orbiting a focus (the ship or a body) in a chase or free frame, and projecting points to the screen.

import {rotate} from './math/quat.js';
import {DESIGNS, RING_RADIUS, STATIONS, stationState} from './stations.js';

/**
 * @typedef {import('../types.js').CameraRig} CameraRig
 * @typedef {import('../types.js').CameraPose} CameraPose
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').Vec3} Vec3
 */

export const SHIP_FOCUS = -1;
const MAX_PITCH = (89 * Math.PI) / 180;
const MAX_DISTANCE = 2e13;
/** The camera stays at least this far outside the focus, as a fraction of its radius. */
const SURFACE_MARGIN = 0.02;
const MIN_SHIP_DISTANCE_FACTOR = 0.8;
/** The camera arm is sampled this many times for a station in the way, and stops this share of the ring's radius
 * short of it. */
const ARM_SAMPLES = 64;
const ARM_MARGIN = 0.03;
const SCRATCH = [0, 0, 0];

/** @returns {CameraRig} */
export function createRig() {
    return {
        focus: SHIP_FOCUS,
        yaw: 0.5,
        pitch: 0.25,
        distance: 180,
        chase: true,
        fovY: (50 * Math.PI) / 180,
        view: 'external',
        lookYaw: 0,
        lookPitch: 0,
        shake: 0,
    };
}

/**
 * Turns and zooms the rig: dx and dy in radians, zoom as a distance factor.
 * @param {CameraRig} rig
 * @param {number} dx
 * @param {number} dy
 * @param {number} zoom
 * @param {number} minDistance
 */
export function moveRig(rig, dx, dy, zoom, minDistance) {
    rig.yaw += dx;
    rig.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, rig.pitch + dy));
    rig.distance = Math.max(minDistance, Math.min(MAX_DISTANCE, rig.distance * zoom));
}

/**
 * Nearest the camera may come to the focus.
 * @param {Game} game
 */
export function minDistance(game) {
    const focus = game.camera.focus;
    if (focus === SHIP_FOCUS) {
        return game.ship.length * MIN_SHIP_DISTANCE_FACTOR;
    }
    return game.bodies[focus].radius * (1 + SURFACE_MARGIN);
}

/**
 * Where the focus is, heliocentric.
 * @param {Game} game
 */
export function focusPosition(game) {
    const focus = game.camera.focus;
    return focus === SHIP_FOCUS ? game.ship.position : game.states[focus].position;
}

/**
 * The camera's eye and axes this frame. In chase mode the rig turns with the ship: yaw and pitch 0 sit straight
 * behind it, above its back. In free mode the frame is the ecliptic, with ecliptic north up.
 * @param {Game} game
 * @returns {CameraPose}
 */
export function cameraPose(game) {
    const rig = game.camera;
    if (rig.view === 'cockpit') {
        return cockpitPose(game);
    }
    const chase = rig.chase && rig.focus === SHIP_FOCUS;
    const q = game.ship.attitude;
    const side = chase ? rotate([0, 0, 0], q, [1, 0, 0]) : [1, 0, 0];
    const up = chase ? rotate([0, 0, 0], q, [0, 1, 0]) : [0, 0, 1];
    const back = chase ? rotate([0, 0, 0], q, [0, 0, -1]) : [0, -1, 0];
    const cp = Math.cos(rig.pitch);
    const dir = [0, 1, 2].map((k) => cp * Math.cos(rig.yaw) * back[k] + cp * Math.sin(rig.yaw) * side[k] + Math.sin(rig.pitch) * up[k]);
    const focus = focusPosition(game);
    const distance = rig.focus === SHIP_FOCUS ? clearOfStations(game, focus, dir, rig.distance) : rig.distance;
    const eye = focus.map((p, k) => p + dir[k] * distance);
    const forward = dir.map((x) => -x);
    const right = normalized(cross(forward, up));
    return {eye, right, up: cross(right, forward), forward, fovY: rig.fovY};
}

/**
 * How far out along dir the camera may sit from the ship, up to distance, without going inside a station's hub or
 * ring: like a spring arm, it is pulled in toward the ship until clear, so the station is never seen from inside.
 * @param {Game} game
 * @param {Vec3} focus
 * @param {Vec3} dir unit, from the focus toward the eye
 * @param {number} distance
 */
function clearOfStations(game, focus, dir, distance) {
    if (!game.started) {
        return distance;
    }
    const centre = [0, 0, 0];
    let allowed = distance;
    for (const [index, station] of STATIONS.entries()) {
        stationState(game.bodies, game.states, station, game.time, centre, SCRATCH);
        const ring = RING_RADIUS[index];
        const offset = Math.hypot(centre[0] - focus[0], centre[1] - focus[1], centre[2] - focus[2]);
        if (offset > allowed + ring * 1.5) {
            continue;
        }
        const host = game.states[game.bodies.findIndex((b) => b.name === station.host)];
        const axis = [host.axes[6], host.axes[7], host.axes[8]];
        let clear = 0;
        for (let k = 1; k <= ARM_SAMPLES; k++) {
            const d = (allowed * k) / ARM_SAMPLES;
            const p = [0, 1, 2].map((i) => focus[i] + dir[i] * d - centre[i]);
            if (insideStation(p, axis, ring, DESIGNS[station.design])) {
                allowed = clear;
                break;
            }
            clear = d - ARM_MARGIN * ring;
        }
        allowed = Math.max(0, allowed);
    }
    return allowed;
}

/**
 * Whether a point relative to a station's centre lies within one of its design's solid parts, with a margin.
 * @param {number[]} p
 * @param {number[]} axis
 * @param {number} ring the ring's radius, m: the design's unit
 * @param {(typeof DESIGNS)[keyof typeof DESIGNS]} design
 */
function insideStation(p, axis, ring, design) {
    const h = (p[0] * axis[0] + p[1] * axis[1] + p[2] * axis[2]) / ring;
    const r = Math.hypot(p[0] - h * ring * axis[0], p[1] - h * ring * axis[1], p[2] - h * ring * axis[2]) / ring;
    const m = ARM_MARGIN;
    if (design.bands.some(([r0, r1, z0, z1]) => r > r0 - m && r < r1 + m && h > z0 - m && h < z1 + m)) {
        return true;
    }
    return design.tori.some(([radius, tube, z]) => ((r - radius) / (tube + m)) ** 2 + ((h - z) / (1.4 * tube + m)) ** 2 < 1);
}

/** Field of view from the pilot's seat: wide, as a person sees, not a telephoto chase camera. */
const COCKPIT_FOV = (75 * Math.PI) / 180;

/**
 * Where the pilot sits, in body coordinates: high in the nose, a little above the axis.
 * @param {{length: number, radius: number}} ship
 */
export function cockpitOffset(ship) {
    return [0, ship.radius * 0.25, ship.length * 0.42];
}

/**
 * The pilot's eye: in the nose, looking where the pilot turns their head, shaken by a hard burn.
 * @param {Game} game
 * @returns {CameraPose}
 */
function cockpitPose(game) {
    const rig = game.camera;
    const q = game.ship.attitude;
    const seat = rotate([0, 0, 0], q, cockpitOffset(game.ship));
    const t = game.time;
    const jitter = rig.shake * 0.004;
    const yaw = rig.lookYaw + jitter * Math.sin(t * 31.7) * Math.cos(t * 7.3);
    const pitch = rig.lookPitch + jitter * Math.sin(t * 27.1 + 1.3);
    const look = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
    const forward = rotate([0, 0, 0], q, look);
    const shipUp = rotate([0, 0, 0], q, [0, 1, 0]);
    const right = normalized(cross(forward, shipUp));
    return {
        eye: game.ship.position.map((p, k) => p + seat[k]),
        right,
        up: cross(right, forward),
        forward,
        fovY: COCKPIT_FOV,
    };
}

/**
 * Screen position in CSS pixels of a heliocentric point, or null when it is behind the camera.
 * @param {CameraPose} pose
 * @param {{width: number, height: number}} view
 * @param {Vec3} point
 */
export function project(pose, view, point) {
    const d = [point[0] - pose.eye[0], point[1] - pose.eye[1], point[2] - pose.eye[2]];
    const z = dot(d, pose.forward);
    if (z <= 0) {
        return null;
    }
    const f = 1 / Math.tan(pose.fovY / 2);
    const aspect = view.width / view.height;
    const x = (dot(d, pose.right) / z) * (f / aspect);
    const y = (dot(d, pose.up) / z) * f;
    return {x: ((x + 1) / 2) * view.width, y: ((1 - y) / 2) * view.height, depth: z};
}

/**
 * Apparent radius in CSS pixels of a sphere of radius r at distance d.
 * @param {CameraPose} pose
 * @param {{width: number, height: number}} view
 * @param {number} r
 * @param {number} d
 */
export function pixelRadius(pose, view, r, d) {
    const angle = Math.asin(Math.min(1, r / Math.max(d, r)));
    return (Math.tan(angle) / Math.tan(pose.fovY / 2)) * (view.height / 2);
}

/**
 * @param {Vec3} a
 * @param {Vec3} b
 */
function dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * @param {Vec3} a
 * @param {Vec3} b
 */
function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** @param {Vec3} a */
function normalized(a) {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
}
