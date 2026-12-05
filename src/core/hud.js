// What the HUD shows this frame, as finished strings and screen markers.

import {cameraPose, pixelRadius, project, SHIP_FOCUS} from './camera.js';
import {BURN_WARP, RAILS_WARP, SHIP_LOSS_PENALTY} from './game.js';
import {altitude, dominantBody, effectiveMu} from './gravity.js';
import {elementsFromState} from './kepler.js';
import {mulVecTransposed} from './math/mat.js';
import {deltaV, jetPower, thrustG} from './ship.js';
import {formatDate, formatDuration, WARP_LEVELS} from './time.js';
import {AU, DEG} from './units.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').Hud} Hud
 * @typedef {import('../types.js').Marker} Marker
 */

/** Bodies drawn larger than this many pixels need no bracket. */
const BRACKET_LIMIT = 6;
/** A moon closer than this many pixels to its planet on screen is left unlabelled. */
const MOON_SEPARATION = 24;

/**
 * @param {Game} game
 * @returns {Hud}
 */
export function buildHud(game) {
    const pose = cameraPose(game);
    const view = game.view;
    if (!game.started) {
        return {
            lines: {
                top: [formatDate(game.time)],
                left: [],
                right: [],
                center: [
                    'KESSLER-VARGA EXTRACTION COMBINE',
                    'CONTRACT PILOT ASSIGNMENT',
                    '',
                    '1  Depart from Earth orbit',
                    '2  Depart from Mars orbit',
                ],
            },
            markers: bodyMarkers(game, pose),
        };
    }
    const ship = game.ship;
    const central = dominantBody(game.bodies, game.states, ship.position);
    const body = game.bodies[central];
    const state = game.states[central];
    const r = ship.position.map((p, k) => p - state.position[k]);
    const v = ship.velocity.map((x, k) => x - state.velocity[k]);
    const mu = effectiveMu(game.bodies, game.states, central, ship.position);
    // Inclination is measured to the central body's equator; the Sun's is close enough to the ecliptic.
    const orbit = elementsFromState(mulVecTransposed([0, 0, 0], state.axes, r), mulVecTransposed([0, 0, 0], state.axes, v), mu);
    const speed = Math.hypot(v[0], v[1], v[2]);
    const warp = WARP_LEVELS[game.warpIndex];
    const mode = ship.throttle > 0 && warp > 1 ? 'BURN' : warp >= RAILS_WARP ? 'RAILS' : warp > 1 ? 'WARP' : '';
    const left = [
        `SOI    ${body.name.toUpperCase()}`,
        `ALT    ${formatDistance(altitude(body, state, ship.position))}`,
        `SPD    ${formatSpeed(speed)}`,
        `PE     ${formatDistance(orbit.periapsis - body.radius)}`,
        `AP     ${Number.isFinite(orbit.apoapsis) ? formatDistance(orbit.apoapsis - body.radius) : 'ESCAPE'}`,
        `ECC    ${orbit.e.toFixed(4)}`,
        `INC    ${(orbit.i / DEG).toFixed(2)}°`,
        `PERIOD ${Number.isFinite(orbit.period) ? formatDuration(orbit.period) : '--'}`,
        '',
        `THR    ${(ship.throttle * 100).toFixed(0).padStart(3)}%   ${thrustG(ship).toFixed(2)} g`,
        `JET    ${formatPower(jetPower(ship))}`,
        `DV     ${formatSpeed(deltaV(ship))}`,
        `MASS   ${(ship.reactionMass / 1000).toFixed(1)} t reaction`,
        `SAS    ${ship.sas ? 'ON' : 'OFF'}`,
    ];
    const focus = game.camera.focus === SHIP_FOCUS ? 'SHIP' : game.bodies[game.camera.focus].name.toUpperCase();
    const right = [
        `CAM    ${focus}${game.camera.focus === SHIP_FOCUS ? (game.camera.chase ? ' CHASE' : ' ORBIT') : ''}`,
        `RANGE  ${formatDistance(game.camera.distance)}`,
        `SUN    ${(Math.hypot(...ship.position) / AU).toFixed(4)} AU`,
        '',
        `POINTS ${game.career.points}`,
        `LOST   ${game.career.shipsLost}`,
    ];
    const center = [...game.events];
    if (ship.crashed) {
        center.unshift(
            `SHIP LOST: IMPACT ON ${ship.crashed.toUpperCase()}`,
            `-${SHIP_LOSS_PENALTY} standing points`,
            '',
            'Press Enter for a replacement ship',
        );
    }
    if (game.paused) {
        center.unshift('PAUSED');
    }
    if (warp >= BURN_WARP && ship.throttle > 0) {
        center.push('Long burn under warp');
    }
    const markers = bodyMarkers(game, pose);
    const shipOnScreen = project(pose, view, ship.position);
    if (shipOnScreen && game.camera.focus !== SHIP_FOCUS) {
        markers.push({x: shipOnScreen.x, y: shipOnScreen.y, label: 'SHIP', detail: formatDistance(shipOnScreen.depth), kind: 'ship'});
    }
    if (speed > 0) {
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
    return {
        lines: {top: [`${formatDate(game.time)}`, `WARP ${warp.toLocaleString('en-US')}x ${mode}`], left, right, center},
        markers,
    };
}

/**
 * Distance with a sensible unit: m, km, or AU beyond a hundredth of one.
 * @param {number} metres
 */
export function formatDistance(metres) {
    if (!Number.isFinite(metres)) {
        return '--';
    }
    const a = Math.abs(metres);
    if (a >= 0.01 * AU) {
        return `${(metres / AU).toFixed(3)} AU`;
    }
    if (a >= 10_000) {
        return `${Math.round(metres / 1000).toLocaleString('en-US')} km`;
    }
    if (a >= 1000) {
        return `${(metres / 1000).toFixed(2)} km`;
    }
    return `${metres.toFixed(1)} m`;
}

/** @param {number} metresPerSecond */
export function formatSpeed(metresPerSecond) {
    if (!Number.isFinite(metresPerSecond)) {
        return '--';
    }
    return Math.abs(metresPerSecond) >= 1000 ? `${(metresPerSecond / 1000).toFixed(3)} km/s` : `${metresPerSecond.toFixed(1)} m/s`;
}

/** @param {number} watts */
export function formatPower(watts) {
    const units = ['W', 'kW', 'MW', 'GW', 'TW'];
    let value = watts;
    let unit = 0;
    while (Math.abs(value) >= 1000 && unit < units.length - 1) {
        value /= 1000;
        unit++;
    }
    return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[unit]}`;
}

/**
 * Brackets for bodies too small to see, with name and distance.
 * @param {Game} game
 * @param {import('../types.js').CameraPose} pose
 * @returns {Marker[]}
 */
function bodyMarkers(game, pose) {
    /** @type {Marker[]} */
    const markers = [];
    for (const [i, body] of game.bodies.entries()) {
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
        markers.push({x: at.x, y: at.y, label: body.name.toUpperCase(), detail: formatDistance(at.depth), kind: 'body'});
    }
    return markers;
}
