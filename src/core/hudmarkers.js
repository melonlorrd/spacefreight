// HUD screen markers: bodies, ships, traffic, the fleet and combat contacts, nav map paths, and decluttering.

import {pixelRadius, project, SHIP_FOCUS} from './camera.js';
import {leadPoint} from './combat.js';
import {SHIP_CLASSES} from './drives.js';
import {treeOf} from './ephemeris.js';
import {fleetPosition} from './fleet.js';
import {dominantBody, effectiveMu, sphereOfInfluence} from './gravity.js';
import {formatDistance} from './hudformat.js';
import {orbitPath} from './map.js';
import {rotate} from './math/quat.js';
import {thrustG} from './ship.js';
import {targetName, targetTrack} from './targets.js';
import {formatDate, formatDuration} from './time.js';
import {COMPANIES, trafficShips} from './traffic.js';
import {AU} from './units.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').Hud} Hud
 * @typedef {import('../types.js').Marker} Marker
 * @typedef {import('../types.js').Panel} Panel
 * @typedef {import('../types.js').Row} Row
 * @typedef {import('../types.js').Screen} Screen
 * @typedef {import('../types.js').ScreenRow} ScreenRow
 * @typedef {import('../types.js').Tone} Tone
 */

/** Bodies drawn larger than this many pixels need no bracket. */
const BRACKET_LIMIT = 6;

/** Marker labels: offset right of the bracket, a character's width and the two lines' height, px (11 px monospace). */
const LABEL_OFFSET = 10;

const LABEL_CHAR = 6.8;

const LABEL_TOP = 16;

const LABEL_BOTTOM = 10;

/** A moon closer than this many pixels to its planet on screen is left unlabelled. */
const MOON_SEPARATION = 24;

/**
 * Markers for a fight: the raider in red, missiles (theirs red, yours amber), and where to aim the coilgun.
 * @param {Game} game
 * @param {import('../types.js').CameraPose} pose
 * @returns {Marker[]}
 */
export function combatMarkers(game, pose) {
    const combat = game.combat;
    const ship = game.ship;
    /** @type {Marker[]} */
    const markers = [];
    const place = (/** @type {number[]} */ rel) =>
        project(
            pose,
            game.view,
            ship.position.map((x, k) => x + rel[k]),
        );
    if (combat.raider && combat.raider.stance !== 'destroyed') {
        const at = place(combat.raider.position);
        if (at) {
            markers.push({
                x: at.x,
                y: at.y,
                label: 'RAIDER',
                detail: formatDistance(Math.hypot(...combat.raider.position)),
                kind: 'hostile',
            });
        }
        const lead = leadPoint(game);
        const leadAt = lead && game.target?.kind === 'raider' ? place(lead) : null;
        if (leadAt && game.camera.view !== 'map') {
            markers.push({x: leadAt.x, y: leadAt.y, label: '', detail: '', kind: 'lead'});
        }
    }
    for (const missile of combat.missiles) {
        const at = place(missile.position);
        if (at) {
            markers.push({x: at.x, y: at.y, label: '', detail: '', kind: missile.owner === 'raider' ? 'missile' : 'own-missile'});
        }
    }
    return markers;
}

/** Traffic closer than this is seen directly and not marked, m. */
const TRAFFIC_UNMARKED = 50_000;

/**
 * Small markers for other ships with their drives lit: visible across the system, as real drives would be.
 * @param {Game} game
 * @param {import('../types.js').CameraPose} pose
 * @returns {Marker[]}
 */
export function trafficMarkers(game, pose) {
    /** @type {Marker[]} */
    const markers = [];
    for (const t of trafficShips(game)) {
        const distance = Math.hypot(...t.position.map((x, k) => x - game.ship.position[k]));
        if (t.throttle <= 0 || distance < TRAFFIC_UNMARKED) {
            continue;
        }
        const at = project(pose, game.view, t.position);
        if (at && at.x >= 0 && at.y >= 0 && at.x <= game.view.width && at.y <= game.view.height) {
            markers.push({
                x: at.x,
                y: at.y,
                label: COMPANIES[t.company].name.split(' ')[0].toUpperCase(),
                detail: formatDistance(distance),
                kind: 'traffic',
            });
        }
    }
    return markers;
}

/**
 * On the nav map, the company's ships away on jobs, labelled by class.
 * @param {Game} game
 * @param {import('../types.js').CameraPose} pose
 * @returns {Marker[]}
 */
export function fleetMarkers(game, pose) {
    if (game.camera.view !== 'map') {
        return [];
    }
    /** @type {Marker[]} */
    const markers = [];
    for (const entry of game.career.fleet) {
        const at = fleetPosition(game, entry);
        const screen = at && project(pose, game.view, at.position);
        if (screen && entry.job) {
            markers.push({
                x: screen.x,
                y: screen.y,
                label: SHIP_CLASSES[entry.ship.classId].name.toUpperCase(),
                detail: `back ${formatDate(entry.job.arrivals[entry.job.arrivals.length - 1]).slice(0, 10)}`,
                kind: 'fleet',
            });
        }
    }
    return markers;
}

/**
 * Markers for the ship when the camera looks elsewhere, and for a target too small to see.
 * @param {Game} game
 * @param {import('../types.js').CameraPose} pose
 * @returns {Marker[]}
 */
export function shipMarkers(game, pose) {
    const ship = game.ship;
    const view = game.view;
    /** @type {Marker[]} */
    const markers = [];
    const shipOnScreen = project(pose, view, ship.position);
    if (shipOnScreen && game.camera.focus !== SHIP_FOCUS) {
        markers.push({x: shipOnScreen.x, y: shipOnScreen.y, label: 'SHIP', detail: formatDistance(shipOnScreen.depth), kind: 'ship'});
    }
    if (game.target) {
        const p = [0, 0, 0];
        targetTrack(game, game.target)(game.time, p, [0, 0, 0]);
        const at = project(pose, view, p);
        // Every target is marked but the raider (its own marker) and a body too big on screen for a bracket.
        const body = game.target.kind === 'body' ? game.bodies[game.target.index] : null;
        const bracketed = !body || (at && pixelRadius(pose, view, body.radius, at.depth) <= BRACKET_LIMIT);
        if (at && game.target.kind !== 'raider' && bracketed) {
            markers.push({
                x: at.x,
                y: at.y,
                label: targetName(game, game.target).toUpperCase(),
                detail: formatDistance(Math.hypot(...p.map((x, k) => x - ship.position[k]))),
                kind: 'ship',
            });
        }
    }
    const flyby = upcomingFlyby(game);
    if (flyby !== null) {
        const at = project(pose, view, game.states[flyby.body].position);
        if (at) {
            markers.push({
                x: at.x,
                y: at.y,
                label: `FLYBY · ${game.bodies[flyby.body].name.toUpperCase()}`,
                detail: formatDuration(flyby.time - game.time),
                kind: 'ship',
            });
        }
    }
    const c = dominantBody(game.bodies, game.states, ship.position);
    const v = ship.velocity.map((x, k) => x - game.states[c].velocity[k]);
    const speed = Math.hypot(v[0], v[1], v[2]);
    if (ship.throttle > 0 && !ship.crashed && game.camera.view !== 'map') {
        // Where the drive is pushing: along the nose.
        const nose = rotate([0, 0, 0], ship.attitude, [0, 0, 1]);
        const at = project(
            pose,
            view,
            pose.eye.map((e, k) => e + nose[k] * 1e9),
        );
        if (at) {
            markers.push({x: at.x, y: at.y, label: 'THRUST', detail: `${thrustG(ship).toFixed(2)} g`, kind: 'thrust'});
        }
    }
    if (speed > 0 && game.camera.view !== 'map') {
        for (const [sign, kind] of /** @type {const} */ ([
            [1, 'prograde'],
            [-1, 'retrograde'],
        ])) {
            const far = pose.eye.map((e, k) => e + ((sign * v[k]) / speed) * 1e9);
            const at = project(pose, view, far);
            if (at) {
                markers.push({x: at.x, y: at.y, label: '', detail: '', kind});
            }
        }
    }
    return markers;
}

/**
 * Orbit lines for the map: every planet, the moons of whatever is close, the ship's path and the target's.
 * @param {Game} game
 * @param {import('../types.js').CameraPose} pose
 */
export function mapPaths(game, pose) {
    /** @type {import('../types.js').ScreenPath[]} */
    const paths = [];
    const tree = treeOf(game.bodies);
    const range = game.camera.distance;
    for (let i = 1; i < game.bodies.length; i++) {
        const parent = tree.parent[i];
        const pState = game.states[parent];
        const s = game.states[i];
        const r = s.position.map((x, k) => x - pState.position[k]);
        const orbitSize = Math.hypot(r[0], r[1], r[2]);
        const isMoon = game.bodies[i].kind === 'moon';
        if (isMoon && orbitSize < range * 0.004) {
            continue;
        }
        const v = s.velocity.map((x, k) => x - pState.velocity[k]);
        const mu = game.bodies[parent].mu + game.bodies[i].muSystem;
        paths.push(screenPath(pose, game.view, orbitPath(pState.position, r, v, mu, orbitSize * 3), isMoon ? 'moon' : 'orbit'));
    }
    const ship = game.ship;
    const c = dominantBody(game.bodies, game.states, ship.position);
    const centre = game.states[c].position;
    const r = ship.position.map((x, k) => x - centre[k]);
    const v = ship.velocity.map((x, k) => x - game.states[c].velocity[k]);
    const reach = c === 0 ? 60 * AU : sphereOfInfluence(game.bodies, game.states, c, tree.parent[c]);
    paths.push(
        screenPath(pose, game.view, orbitPath(centre, r, v, effectiveMu(game.bodies, game.states, c, ship.position), reach), 'ship'),
    );
    if (game.target && game.target.kind === 'body' && game.bodies[game.target.index].kind === 'asteroid') {
        const p = [0, 0, 0];
        const tv = [0, 0, 0];
        targetTrack(game, game.target)(game.time, p, tv);
        paths.push(screenPath(pose, game.view, orbitPath([0, 0, 0], p, tv, game.bodies[0].mu, 60 * AU), 'target'));
    }
    for (const entry of game.career.fleet) {
        const at = fleetPosition(game, entry);
        if (at) {
            paths.push(screenPath(pose, game.view, at.stops, 'fleet'));
        }
    }
    return paths;
}

/**
 * Projects a path, splitting it where points fall behind the camera.
 * @param {import('../types.js').CameraPose} pose
 * @param {{width: number, height: number}} view
 * @param {number[][]} points
 * @param {import('../types.js').ScreenPath['kind']} kind
 * @returns {import('../types.js').ScreenPath}
 */
function screenPath(pose, view, points, kind) {
    /** @type {number[][][]} */
    const segments = [];
    /** @type {number[][]} */
    let current = [];
    for (const point of points) {
        const at = project(pose, view, point);
        if (at) {
            current.push([at.x, at.y]);
        } else if (current.length > 1) {
            segments.push(current);
            current = [];
        } else {
            current = [];
        }
    }
    if (current.length > 1) {
        segments.push(current);
    }
    return {segments, kind};
}

/**
 * Brackets for bodies too small to see, with name and distance.
 * @param {Game} game
 * @param {import('../types.js').CameraPose} pose
 * @returns {Marker[]}
 */
export function bodyMarkers(game, pose) {
    /** @type {Marker[]} */
    const markers = [];
    for (const [i, body] of game.bodies.entries()) {
        // The target, and a planet to be passed on the way, have markers of their own.
        if ((game.target?.kind === 'body' && game.target.index === i) || upcomingFlyby(game)?.body === i) {
            continue;
        }
        const at = project(pose, game.view, game.states[i].position);
        if (!at || pixelRadius(pose, game.view, body.radius, at.depth) > BRACKET_LIMIT) {
            continue;
        }
        if (at.x < 0 || at.y < 0 || at.x > game.view.width || at.y > game.view.height) {
            continue;
        }
        const parent = body.parent === null ? -1 : game.bodies.findIndex((b) => b.name === body.parent);
        const parentAt = body.kind === 'moon' && parent >= 0 ? project(pose, game.view, game.states[parent].position) : null;
        if (parentAt && Math.hypot(parentAt.x - at.x, parentAt.y - at.y) < MOON_SEPARATION) {
            continue;
        }
        // Distance from the ship once flying (the map's camera is far away); from the camera on the start screen.
        const from = game.started ? game.ship.position : pose.eye;
        const distance = Math.hypot(...game.states[i].position.map((x, k) => x - from[k]));
        markers.push({x: at.x, y: at.y, label: body.name.toUpperCase(), detail: formatDistance(distance), kind: 'body'});
    }
    return markers;
}

/**
 * The planet the autopilot's transfer is still to pass, or null.
 * @param {Game} game
 */
function upcomingFlyby(game) {
    const flyby = game.autopilot.flyby;
    return game.autopilot.mode === 'transfer' && flyby && !flyby.passed ? flyby : null;
}

/**
 * Markers whose labels would overlap one already placed lose their text but keep their bracket. The ship and the
 * target are placed first, then the rest in order (planets before their moons).
 * @param {Marker[]} markers
 * @returns {Marker[]}
 */
export function declutter(markers) {
    /** @type {number[][]} */
    const placed = [];
    // The ship and target first, then the company's own ships away, then everything else.
    const rank = (/** @type {number} */ i) => (markers[i].kind === 'ship' ? 2 : markers[i].kind === 'fleet' ? 1 : 0);
    const order = [...markers.keys()].sort((a, b) => rank(b) - rank(a));
    const out = [...markers];
    for (const i of order) {
        const m = markers[i];
        if (!m.label) {
            continue;
        }
        const width = Math.max(m.label.length, m.detail.length) * LABEL_CHAR;
        const box = [m.x + LABEL_OFFSET, m.y - LABEL_TOP, m.x + LABEL_OFFSET + width, m.y + LABEL_BOTTOM];
        if (placed.some((p) => box[0] < p[2] && p[0] < box[2] && box[1] < p[3] && p[1] < box[3])) {
            out[i] = {...m, label: '', detail: ''};
        } else {
            placed.push(box);
        }
    }
    return out;
}
