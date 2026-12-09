// The game state and its frame step: controls, time warp and its limits, the ship and its systems, the autopilot,
// the planets and the camera.

import {SOLAR_SYSTEM} from './asteroids.js';
import {
    ACCEL_CHOICES,
    autopilotFrameLimit,
    createAutopilot,
    disengage,
    engage,
    holdDirection,
    STRETCH_CHOICES,
    stepAutopilot,
} from './autopilot.js';
import {bodyIndex} from './bodies.js';
import {createRig, minDistance, moveRig, SHIP_FOCUS} from './camera.js';
import {createCareer, deliverAtHome, mineAction, rideStation, screenChoice, stepCareer, toggleDock} from './career.js';
import {answerHail, createCombat, fireCoilgun, fireMissile, stepCombat} from './combat.js';
import {postOffers} from './contracts.js';
import {updateCrew} from './crew.js';
import {CLASS_ORDER, SHIP_CLASSES} from './drives.js';
import {createStates, updateStates} from './ephemeris.js';
import {takeOverAnywhere} from './fleet.js';
import {advanceShip} from './flight.js';
import {dominantBody, effectiveMu} from './gravity.js';
import {elementsFromState, timeToRadius} from './kepler.js';
import {engageLanding, finishLanding, stepLanding} from './landing.js';
import {sunlight} from './light.js';
import {rotate} from './math/quat.js';
import {noBurnZone} from './noburn.js';
import {flying} from './pilot.js';
import {createShip, jetPower, thrustAcceleration} from './ship.js';
import {homeStation, STATIONS} from './stations.js';
import {canonicalTarget, loadTarget, sameTarget, selectTarget, targetList, targetName} from './targets.js';
import {updateHeat} from './thermal.js';
import {START_DATE, secondsSinceJ2000, WARP_LEVELS} from './time.js';
import {G0} from './units.js';
import {stepBoardWindows, stepWindowSearch} from './windows.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').Controls} Controls
 */

/** Longest real frame the game will step, s: a stalled tab must not become a jump through a planet. */
const MAX_FRAME = 0.1;
/** Throttle change per real second while held. */
const THROTTLE_RATE = 0.5;
/** Coasting at or above this warp runs on rails. */
export const RAILS_WARP = 1_000;
/** The start of the notice when the no-burn interlock holds the drive. */
const DRIVE_LOCKED = 'Drive locked';
/** Highest warp while the drive burns under the pilot's hand. */
export const BURN_WARP = 10_000;
/** Highest warp for an autopilot burn in interplanetary space. */
export const CRUISE_WARP = 100_000;
/** Above this warp the ship holds its attitude, and turning drops warp to it. */
export const ROTATION_WARP = 10;
/** A frame at warp may cover at most this fraction of the time to reach the surface. */
const IMPACT_FRACTION = 0.05;
const NOMINAL_FRAME = 1 / 60;
/** Number keys 1 to 8 pick these attitude holds when no screen is open. */
const HOLD_KEYS = /** @type {const} */ (['prograde', 'retrograde', 'normal', 'antinormal', 'radial', 'antiradial', 'target', 'antitarget']);
/** Inside this range a fight is flown at 10x at most, m. */
const COMBAT_CLOSE = 5_000_000;
/** Notices stay this many real seconds, and at most this many at once. */
const NOTICE_TIME = 5;
const MAX_NOTICES = 5;
/** Standing points lost with a company ship. */
export const SHIP_LOSS_PENALTY = 500;

/**
 * A new game showing the home system. The career starts when the pilot picks Earth or Mars.
 * @param {{time?: number, seed?: number}} [options] seed drives markets and contract offers
 * @returns {Game}
 */
export function createGame({time = secondsSinceJ2000(START_DATE), seed = 2210} = {}) {
    const bodies = SOLAR_SYSTEM;
    const states = updateStates(bodies, time, createStates(bodies));
    const ship = createShip(bodies, states, bodyIndex(bodies, 'Earth'));
    return {
        bodies,
        states,
        time,
        warpIndex: 0,
        paused: false,
        started: false,
        shipClass: 'freighter',
        ship,
        career: createCareer('earth', time),
        camera: createRig(),
        target: null,
        autopilot: createAutopilot(),
        events: [],
        view: {width: 1280, height: 800},
        rng: seed >>> 0,
        overlay: null,
        page: 'main',
        fleetPick: 0,
        saveRequested: false,
        planning: null,
        noBurn: null,
        saveAvailable: false,
        notices: [],
        menu: 'main',
        combat: createCombat(time),
    };
}

/**
 * Advances the game by one real frame of realDt seconds.
 * @param {Game} game
 * @param {Controls} controls
 * @param {number} realDt
 */
export function stepGame(game, controls, realDt) {
    keepNotices(game, realDt);
    if (!game.started) {
        if (controls.cycleClass) {
            game.shipClass = CLASS_ORDER[(CLASS_ORDER.indexOf(game.shipClass) + 1) % CLASS_ORDER.length];
        }
        if (game.menu === 'explore') {
            // Exploration: choose the station to start from, or 0 to go back.
            if (controls.digit === 0) {
                game.menu = 'main';
            } else if (controls.digit !== null && controls.digit <= STATIONS.length) {
                begin(game, 'earth', 'explore', controls.digit - 1);
            }
        } else if (controls.digit === 4) {
            game.menu = 'explore';
        } else if (controls.start) {
            begin(game, controls.start);
        }
        stepCamera(game, controls);
        return;
    }
    if (controls.pause) {
        game.paused = !game.paused;
    }
    if (controls.help) {
        game.overlay = game.overlay === 'help' ? (game.ship.docked !== null ? 'market' : null) : 'help';
    }
    if (controls.save) {
        game.saveRequested = true;
        game.events.push('Saved');
    }
    // Enter takes a replacement ship after a loss; otherwise it closes an open screen.
    if (controls.respawn && game.ship.crashed) {
        game.overlay = null;
        respawn(game);
    } else if (controls.respawn && game.overlay) {
        game.overlay = null;
    }
    stepCamera(game, controls);
    if (game.paused) {
        return;
    }
    const dt = Math.min(Math.max(realDt, 0), MAX_FRAME);
    game.noBurn = noBurnZone(game);
    finishLanding(game);
    stepPilot(game, controls, dt);
    const trim = stepAutopilot(game);
    const landing = stepLanding(game);
    if (game.noBurn) {
        // The interlock: inside a torch's no-burn zone the drive does not light, whatever the throttle says.
        game.ship.throttle = 0;
    }
    stepWarp(game, controls, dt);
    const warp = WARP_LEVELS[game.warpIndex];
    // The step the clock really takes: near 7e9 s a float64 holds about a microsecond, so (t + dt) - t differs from
    // dt. Integrating by it keeps the ship and the ephemeris on the same clock at every frame rate.
    const simDt = game.time + dt * warp - game.time;
    const ship = game.ship;
    const command = ship.blackout ? [0, 0, 0] : [controls.pitch, controls.yaw, controls.roll];
    const flown = game.autopilot.mode === 'landing' ? landing : flying(game) ? trim : null;
    const translate = flown ?? (ship.blackout ? [0, 0, 0] : controls.translate);
    const intact = !ship.crashed;
    const acceleration = thrustAcceleration(ship);
    const power = jetPower(ship);
    if (ship.docked === null) {
        advanceShip(game.bodies, game.states, ship, game.time, simDt, {
            command,
            rails: warp >= RAILS_WARP,
            holdAttitude: warp > ROTATION_WARP,
            aim: holdDirection(game, ship.hold),
            translate,
        });
    }
    stepCombat(game, simDt);
    game.time += simDt;
    updateStates(game.bodies, game.time, game.states);
    rideStation(game);
    const rig = game.started ? stepCareer(game, simDt) : 0;
    if (!ship.crashed) {
        stepSystems(game, acceleration, power, simDt, rig);
    }
    if (intact && ship.crashed) {
        loseShip(game);
    }
}

/**
 * Last frame's events become notices that stay on screen a few real seconds; old ones fade out.
 * @param {Game} game
 * @param {number} realDt
 */
function keepNotices(game, realDt) {
    for (const text of game.events) {
        game.notices.push({text, age: 0});
    }
    game.events = [];
    for (const notice of game.notices) {
        notice.age += Math.max(0, realDt);
    }
    game.notices = game.notices.filter((n) => n.age < NOTICE_TIME).slice(-MAX_NOTICES);
}

/**
 * The highest warp level the situation allows: burns, the autopilot's endgame, low passes over a surface, and a lost
 * ship all hold it down. Time limits are on the simulated step, warp times the real frame, so a slow frame rate
 * gets a lower warp rather than coarser steps.
 * @param {Game} game
 * @param {number} [frame] the real frame length, s
 */
export function warpLimit(game, frame = NOMINAL_FRAME) {
    const levelFor = (/** @type {number} */ seconds) => stepLevel(seconds, frame);
    const ship = game.ship;
    if (ship.crashed) {
        return 0;
    }
    let limit = WARP_LEVELS.length - 1;
    const central = dominantBody(game.bodies, game.states, ship.position);
    if (ship.throttle > 0 && ship.reactionMass > 0) {
        const cruising = game.autopilot.mode === 'transfer' && central === 0;
        limit = Math.min(limit, WARP_LEVELS.indexOf(cruising ? CRUISE_WARP : BURN_WARP));
    }
    limit = Math.min(limit, levelFor(autopilotFrameLimit(game)));
    // A fight is flown at 100x at most, and at 10x once it is close.
    const raider = game.combat.raider;
    if (raider && raider.stance !== 'destroyed' && raider.stance !== 'surrendered') {
        const range = Math.hypot(...raider.position);
        limit = Math.min(limit, WARP_LEVELS.indexOf(range < COMBAT_CLOSE ? 10 : 100));
    }
    if (game.combat.missiles.length > 0) {
        limit = Math.min(limit, WARP_LEVELS.indexOf(10));
    }
    const body = game.bodies[central];
    const state = game.states[central];
    const r = ship.position.map((p, k) => p - state.position[k]);
    const v = ship.velocity.map((x, k) => x - state.velocity[k]);
    const mu = effectiveMu(game.bodies, game.states, central, ship.position);
    const orbit = elementsFromState(r, v, mu);
    const surface = body.radius + (body.look.atmosphere?.height ?? 0);
    const timeToSurface = ship.landed ? Infinity : timeToRadius(orbit, surface, mu);
    if (Number.isFinite(timeToSurface)) {
        limit = Math.min(limit, levelFor(IMPACT_FRACTION * timeToSurface));
    }
    // Flying by hand toward a small target inside another's sphere (Phobos, a rock near a planet): its gravity is
    // negligible, so a line through it is the collision course. The autopilot brakes on such lines on purpose and
    // limits its own frames.
    const target = game.target;
    if (target?.kind === 'body' && target.index !== central && !ship.landed && game.autopilot.mode !== 'transfer') {
        const t = game.states[target.index];
        const rt = t.position.map((p, k) => p - ship.position[k]);
        const vt = ship.velocity.map((x, k) => x - t.velocity[k]);
        const speed2 = vt[0] ** 2 + vt[1] ** 2 + vt[2] ** 2;
        const when = speed2 > 0 ? (rt[0] * vt[0] + rt[1] * vt[1] + rt[2] * vt[2]) / speed2 : 0;
        const miss = Math.hypot(...rt.map((x, k) => x - vt[k] * when));
        if (when > 0 && miss < game.bodies[target.index].radius) {
            limit = Math.min(limit, levelFor(IMPACT_FRACTION * when));
        }
    }
    return limit;
}

/**
 * The highest warp level whose step, warp times the frame (never shorter than nominal), lasts no longer than seconds.
 * @param {number} seconds
 * @param {number} frame
 */
function stepLevel(seconds, frame) {
    const allowed = seconds / Math.max(frame, NOMINAL_FRAME);
    let level = 0;
    while (level + 1 < WARP_LEVELS.length && WARP_LEVELS[level + 1] <= allowed) {
        level++;
    }
    return level;
}

/**
 * Heat, crew and life support after the ship has moved.
 * @param {Game} game
 * @param {number} acceleration proper acceleration felt during the frame, m/s^2
 * @param {number} power jet power during the frame, W
 * @param {number} dt
 * @param {number} extra other waste heat, W
 */
function stepSystems(game, acceleration, power, dt, extra) {
    const ship = game.ship;
    const cls = SHIP_CLASSES[ship.classId];
    const light = sunlight(game.bodies, game.states, ship.position);
    if (updateHeat(cls, ship, light.irradiance, power, dt, extra)) {
        ship.crashed = 'Hull failed from overheating';
    } else if (updateCrew(ship, acceleration, dt)) {
        ship.crashed = 'Crew lost to sustained g-load';
    }
    ship.lifeSupport = Math.max(0, ship.lifeSupport - dt);
    if (ship.lifeSupport === 0 && !ship.crashed) {
        ship.crashed = 'Life support exhausted';
    }
    if (ship.crashed) {
        ship.throttle = 0;
    }
    if (ship.blackout && acceleration / G0 > 1) {
        game.events.push('PILOT BLACKED OUT');
    }
}

/**
 * Starts a career at home, or an exploration from the station base.
 * @param {Game} game
 * @param {import('../types.js').Home} home
 * @param {import('../types.js').GameMode} [mode]
 * @param {number} [base]
 */
function begin(game, home, mode = /** @type {import('../types.js').GameMode} */ ('career'), base = homeStation(home)) {
    game.career = createCareer(home, game.time, mode, base);
    game.started = true;
    deliverShip(game);
    game.overlay = mode === 'career' ? 'comms' : 'market';
    if (mode === 'career') {
        // The board opens at once, so the first week is drafted whole rather than a station a frame.
        postOffers(game, Infinity);
    }
}

/**
 * The company ship is gone: the journey fails and the loss costs standing points.
 * @param {Game} game
 */
function loseShip(game) {
    if (game.career.mode === 'career') {
        game.career.points -= SHIP_LOSS_PENALTY;
    }
    game.career.shipsLost += 1;
    game.warpIndex = 0;
    game.autopilot.mode = 'off';
}

/**
 * A replacement ship at the home port, on the same parking orbit as a new career.
 * @param {Game} game
 */
function respawn(game) {
    // A ship berthed anywhere in the fleet is taken over before the Combine delivers a replacement.
    const berthed = game.career.mode === 'career' && takeOverAnywhere(game);
    deliverShip(game, berthed);
    if (!berthed) {
        game.events.push('Replacement ship delivered');
    }
}

/**
 * @param {Game} game
 * @param {boolean} [ready] the ship to fly is already set and berthed
 */
function deliverShip(game, ready = false) {
    if (ready) {
        rideStation(game);
    } else {
        deliverAtHome(game);
    }
    game.combat = createCombat(game.time);
    if (game.target?.kind === 'raider') {
        game.target = null;
    }
    game.camera = createRig();
    game.autopilot = {...createAutopilot(), accel: game.autopilot.accel, stretch: game.autopilot.stretch};
    game.warpIndex = 0;
}

/**
 * @param {Game} game
 * @param {Controls} controls
 * @param {number} dt
 */
function stepPilot(game, controls, dt) {
    const ship = game.ship;
    const pilot = game.autopilot;
    if (controls.targetNext || controls.targetPrev) {
        const list = targetList(game);
        const current = canonicalTarget(game, game.target);
        const at = list.findIndex((t) => sameTarget(t, current));
        const next =
            at < 0 ? (controls.targetNext ? 0 : list.length - 1) : (at + (controls.targetNext ? 1 : -1) + list.length) % list.length;
        selectTarget(game, list[next]);
        if (pilot.mode !== 'off') {
            disengage(game);
        }
        game.events.push(`Target: ${targetName(game, /** @type {import('../types.js').TargetRef} */ (game.target))}`);
    }
    loadTarget(game);
    stepWindowSearch(game);
    stepBoardWindows(game);
    if (!game.target && (ship.hold === 'target' || ship.hold === 'antitarget')) {
        ship.hold = 'kill';
    }
    if (controls.accelNext) {
        const g = pilot.accel / G0;
        const next = ACCEL_CHOICES[(ACCEL_CHOICES.findIndex((x) => Math.abs(x - g) < 1e-9) + 1) % ACCEL_CHOICES.length];
        pilot.accel = next * G0;
    }
    if (controls.stretchNext) {
        pilot.stretch = STRETCH_CHOICES[(STRETCH_CHOICES.indexOf(pilot.stretch) + 1) % STRETCH_CHOICES.length];
    }
    if (ship.crashed || ship.blackout) {
        return;
    }
    if (controls.autopilot && ship.docked !== null) {
        game.events.push(toggleDock(game));
    }
    if (controls.autopilot) {
        if (flying(game)) {
            disengage(game);
            game.events.push('Autopilot off');
        } else {
            engage(game);
            game.events.push(pilot.status);
        }
    }
    if (controls.toggleSas) {
        ship.sas = !ship.sas;
    }
    if (controls.radiators) {
        ship.radiators = !ship.radiators;
    }
    if (controls.dock) {
        if (pilot.mode === 'holding') {
            disengage(game);
        }
        game.events.push(toggleDock(game));
    }
    if (controls.comms && game.career.mode === 'explore') {
        game.events.push('No contracts while exploring');
    } else if (controls.comms) {
        game.overlay = game.overlay === 'comms' ? (ship.docked !== null ? 'market' : null) : 'comms';
        game.page = 'main';
    }
    if (controls.digit !== null && game.overlay === 'hail') {
        const message = answerHail(game, controls.digit);
        if (message) {
            game.overlay = null;
            game.events.push(message);
        }
    } else if (controls.digit !== null && game.overlay) {
        const message = screenChoice(game, controls.digit);
        if (message) {
            game.events.push(message);
        }
    }
    if (controls.fireMissile) {
        game.events.push(fireMissile(game));
    }
    if (controls.fireGun) {
        game.events.push(fireCoilgun(game));
    }
    if (controls.mine) {
        game.events.push(mineAction(game));
    }
    if (controls.gear) {
        ship.gear = !ship.gear;
    }
    if (controls.anchor) {
        if (ship.landed) {
            ship.anchored = !ship.anchored;
            game.events.push(ship.anchored ? 'Anchored' : 'Anchors released');
        } else {
            game.events.push('Anchors need the ship down on a surface');
        }
    }
    if (controls.land) {
        if (pilot.mode === 'landing') {
            pilot.mode = 'off';
            game.events.push('Landing aborted');
        } else {
            if (flying(game)) {
                disengage(game);
            }
            engageLanding(game);
            game.events.push(pilot.status);
        }
    }
    const hold = controls.digit !== null && !game.overlay ? HOLD_KEYS[controls.digit - 1] : undefined;
    if (hold) {
        if (flying(game)) {
            disengage(game);
        }
        ship.hold = hold;
    }
    if (controls.flip && !game.overlay) {
        if (flying(game)) {
            disengage(game);
        }
        pilot.burn = rotate([0, 0, 0], ship.attitude, [0, 0, -1]);
        ship.hold = 'burn';
    }
    const manualThrottle =
        controls.throttleFull ||
        controls.throttleCut ||
        controls.throttleUp ||
        controls.throttleDown ||
        controls.translate.some((x) => x !== 0);
    if (manualThrottle && (flying(game) || pilot.mode === 'landing')) {
        disengage(game);
        game.events.push('Autopilot off');
    }
    // Held throttle keys would repeat the notice every frame: once while it shows is enough.
    const told = game.notices.some((n) => n.text.startsWith(DRIVE_LOCKED));
    if (game.noBurn && (controls.throttleFull || controls.throttleUp) && !told) {
        game.events.push(`${DRIVE_LOCKED} near ${game.noBurn.name}`);
    }
    if (controls.throttleFull) {
        ship.throttle = 1;
    }
    if (controls.throttleCut) {
        ship.throttle = 0;
    }
    if (controls.throttleUp) {
        ship.throttle = Math.min(1, ship.throttle + THROTTLE_RATE * dt);
    }
    if (controls.throttleDown) {
        ship.throttle = Math.max(0, ship.throttle - THROTTLE_RATE * dt);
    }
    const turning = controls.pitch !== 0 || controls.yaw !== 0 || controls.roll !== 0;
    if (turning) {
        ship.hold = 'kill';
        if (WARP_LEVELS[game.warpIndex] > ROTATION_WARP) {
            game.warpIndex = WARP_LEVELS.indexOf(ROTATION_WARP);
            game.events.push('Warp reduced to turn');
        }
    }
}

/**
 * @param {Game} game
 * @param {Controls} controls
 * @param {number} frame the real frame length, s
 */
function stepWarp(game, controls, frame) {
    const limit = warpLimit(game, frame);
    if (controls.warpUp) {
        if (game.warpIndex >= limit) {
            game.events.push(
                limit < WARP_LEVELS.length - 1 ? `Warp limited to ${WARP_LEVELS[limit].toLocaleString('en-US')}x here` : 'Maximum warp',
            );
        }
        game.warpIndex = Math.min(limit, game.warpIndex + 1);
    }
    if (controls.warpDown) {
        if (game.warpIndex === 0) {
            game.events.push('Minimum warp: real time');
        }
        game.warpIndex = Math.max(0, game.warpIndex - 1);
    }
    if (game.warpIndex > limit) {
        game.warpIndex = limit;
    }
}

/**
 * @param {Game} game
 * @param {Controls} controls
 */
function stepCamera(game, controls) {
    const rig = game.camera;
    if (controls.map) {
        rig.view = rig.view === 'map' ? 'external' : 'map';
        if (rig.view === 'map') {
            rig.focus = 0;
            rig.distance = 4e11;
            rig.pitch = 1.1;
        } else {
            Object.assign(rig, {...createRig(), view: 'external'});
        }
    }
    if (controls.toggleView && rig.view !== 'map') {
        rig.view = rig.view === 'cockpit' ? 'external' : 'cockpit';
        rig.focus = SHIP_FOCUS;
    }
    if (controls.focusNext || controls.focusPrev) {
        const order = [SHIP_FOCUS, ...game.bodies.keys()];
        const at = order.indexOf(rig.focus);
        const next = order[(at + (controls.focusNext ? 1 : -1) + order.length) % order.length];
        rig.focus = next;
        if (rig.view === 'cockpit') {
            rig.view = 'external';
        }
        if (rig.view !== 'map') {
            rig.distance = next === SHIP_FOCUS ? 180 : game.bodies[next].radius * 4;
        }
    }
    if (rig.view === 'cockpit') {
        // The cabin is closed all round, so the head turns all the way: yaw wraps at half a turn either way.
        const yaw = rig.lookYaw + controls.orbitDx;
        rig.lookYaw = yaw - 2 * Math.PI * Math.round(yaw / (2 * Math.PI));
        rig.lookPitch = Math.max(-1.2, Math.min(1.2, rig.lookPitch - controls.orbitDy));
        rig.shake = Math.min(1, thrustAcceleration(game.ship) / (3 * G0));
        return;
    }
    rig.shake = 0;
    moveRig(rig, controls.orbitDx, controls.orbitDy, controls.zoom, minDistance(game));
}
