// What the HUD shows this frame, as finished strings and screen markers.

import {alarms} from './alarms.js';
import {cameraPose, pixelRadius, project, SHIP_FOCUS} from './camera.js';
import {feetAltitude, surfaceVelocity} from './contact.js';
import {describe} from './contracts.js';
import {BLACKOUT_STRAIN} from './crew.js';
import {SHIP_CLASSES} from './drives.js';
import {treeOf} from './ephemeris.js';
import {BURN_WARP, RAILS_WARP, SHIP_LOSS_PENALTY} from './game.js';
import {altitude, dominantBody, effectiveMu, sphereOfInfluence} from './gravity.js';
import {guidePanel} from './guide.js';
import {elementsFromState} from './kepler.js';
import {orbitPath} from './map.js';
import {priceOf, refuelQuote, repairQuote, SHIP_PRICES, UPGRADES} from './market.js';
import {mulVecTransposed} from './math/mat.js';
import {SURVEY_TIME} from './mining.js';
import {deltaV, jetPower, thrustG} from './ship.js';
import {STATIONS} from './stations.js';
import {targetName, targetRadius, targetTrack} from './targets.js';
import {DAMAGE_TEMPERATURE} from './thermal.js';
import {formatDate, formatDuration, WARP_LEVELS} from './time.js';
import {AU, DEG, G0} from './units.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').Hud} Hud
 * @typedef {import('../types.js').Marker} Marker
 */

/** Bodies drawn larger than this many pixels need no bracket. */
const BRACKET_LIMIT = 6;
/** Marker labels: offset right of the bracket, a character's width and the two lines' height, px (10 px monospace). */
const LABEL_OFFSET = 10;
const LABEL_CHAR = 6.2;
const LABEL_TOP = 16;
const LABEL_BOTTOM = 9;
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
                    `C  Ship: ${SHIP_CLASSES[game.shipClass].name}`,
                    '',
                    '1  Start at Tsiolkovsky Yard, Earth',
                    '2  Start at Hall Dock, Mars',
                    ...(game.saveAvailable ? ['3  Continue the saved career'] : []),
                ],
                help: [],
            },
            panels: [],
            markers: declutter(bodyMarkers(game, pose)),
            paths: [],
            view: game.camera.view,
            alert: false,
            screen: null,
        };
    }
    const ship = game.ship;
    const cls = SHIP_CLASSES[ship.classId];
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
        cls.name.toUpperCase(),
        `SOI    ${body.name.toUpperCase()}`,
        `ALT    ${formatDistance(altitude(body, state, ship.position))}`,
        `SPD    ${formatSpeed(speed)}`,
        `PE     ${formatDistance(orbit.periapsis - body.radius)}`,
        `AP     ${Number.isFinite(orbit.apoapsis) ? formatDistance(orbit.apoapsis - body.radius) : 'ESCAPE'}`,
        `ECC    ${orbit.e.toFixed(4)}   INC ${(orbit.i / DEG).toFixed(2)}°`,
        `PERIOD ${Number.isFinite(orbit.period) ? formatDuration(orbit.period) : '--'}`,
        '',
        `THR    ${(ship.throttle * 100).toFixed(0).padStart(3)}%   ${thrustG(ship).toFixed(2)} g`,
        `JET    ${formatPower(jetPower(ship))}`,
        `DV     ${formatSpeed(deltaV(ship))}`,
        `REACT  ${(ship.reactionMass / 1000).toFixed(1)} t${cls.drive === 'fusion' ? `   FUEL ${(ship.fusionFuel / 1000).toFixed(2)} t` : ''}`,
        `RCS    ${ship.rcsGas.toFixed(0)} kg   HOLD ${ship.hold.toUpperCase()}${ship.sas ? '' : '  SAS OFF'}`,
    ];
    const focus = game.camera.focus === SHIP_FOCUS ? 'SHIP' : game.bodies[game.camera.focus].name.toUpperCase();
    const viewName =
        game.camera.view === 'external'
            ? game.camera.focus === SHIP_FOCUS
                ? game.camera.chase
                    ? 'CHASE'
                    : 'ORBIT'
                : ''
            : game.camera.view.toUpperCase();
    const right = [
        `CAM    ${focus} ${viewName}`.trimEnd(),
        `RANGE  ${formatDistance(game.camera.distance)}`,
        `SUN    ${(Math.hypot(...ship.position) / AU).toFixed(4)} AU`,
        '',
        `POINTS ${game.career.points}`,
        `LOST   ${game.career.shipsLost}`,
    ];
    const caution = alarms(game);
    const guide = guidePanel(game);
    const panels = [
        ...(caution.length > 0
            ? [{title: caution.some((a) => a.level === 'warning') ? 'MASTER WARNING' : 'MASTER CAUTION', lines: caution.map((a) => a.text)}]
            : []),
        ...(guide ? [guide] : []),
        careerPanel(game),
        systemsPanel(game),
        ...surfacePanel(game),
        ...targetPanels(game),
    ];
    const center = [...game.notices.map((n) => n.text), ...game.events];
    if (ship.crashed) {
        center.unshift(
            `SHIP LOST: ${ship.crashed.toUpperCase()}`,
            `-${SHIP_LOSS_PENALTY} standing points`,
            '',
            'Press Enter for a replacement ship',
        );
    }
    if (ship.blackout) {
        center.unshift('PILOT BLACKED OUT: AUTOPILOT HOLDING');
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
    if (game.target) {
        const p = [0, 0, 0];
        targetTrack(game, game.target)(game.time, p, [0, 0, 0]);
        const at = project(pose, view, p);
        if (
            at &&
            (game.target.kind === 'station' ||
                game.target.kind === 'wreck' ||
                (game.target.kind === 'body' && game.bodies[game.target.index].kind === 'asteroid'))
        ) {
            markers.push({
                x: at.x,
                y: at.y,
                label: targetName(game, game.target).toUpperCase(),
                detail: formatDistance(at.depth),
                kind: 'ship',
            });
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
    return {
        lines: {
            top: [`${formatDate(game.time)}`, `WARP ${warp.toLocaleString('en-US')}x ${mode}`],
            left,
            right,
            center,
            help: HELP_LINES,
        },
        panels,
        markers: declutter(markers),
        paths: game.camera.view === 'map' ? mapPaths(game, pose) : [],
        view: game.camera.view,
        alert: Boolean(ship.crashed) || caution.some((a) => a.level === 'warning'),
        screen: screenOf(game),
    };
}

const HELP_LINES = [
    'TAB target · B autopilot · N accel · Y plan · 1-8 holds · F flip · T SAS · R radiators · V cockpit · M map · , . warp',
    'IJKL HN RCS translate · P autoland · G gear · U anchor · / sample and drill · SPACE dock · O comms · F2 save · F1 guide · F4 mute',
];

/**
 * Money, the lease, the hold and the mining state.
 * @param {Game} game
 */
function careerPanel(game) {
    const career = game.career;
    const ship = game.ship;
    const mining = career.mining;
    const hold = ['water', 'nickel-iron', 'pgm', 'freight']
        .filter((k) => ship.cargo[/** @type {keyof import('../types.js').Cargo} */ (k)] > 0)
        .map((k) => `${k} ${formatMass(ship.cargo[/** @type {keyof import('../types.js').Cargo} */ (k)])}`)
        .join(', ');
    const drill = mining.drilling
        ? 'DRILLING'
        : mining.sample
          ? `sample ${mining.sample.body} grade ${mining.sample.grade.toFixed(2)}`
          : 'no sample';
    const survey = mining.survey ? `   survey ${Math.round((100 * mining.survey.progress) / SURVEY_TIME)}%` : '';
    return {
        title: 'CAREER',
        lines: [
            `CREDITS ${career.credits.toLocaleString('en-US')} cr   DEBT ${career.debt.toLocaleString('en-US')} cr`,
            career.debt > 0 ? `LEASE   next payment ${formatDate(career.nextPayment).slice(0, 10)}` : 'LEASE   paid off: the ship is yours',
            `HOLD    ${formatMass(ship.cargoMass)} of ${formatMass(ship.kit.cargoCapacity)}${hold ? `: ${hold}` : ''}`,
            ...(ship.towMass > 0 ? [`TOW     ${formatMass(ship.towMass)} in tow`] : []),
            `MINING  ${drill}${survey}   CONTRACTS ${career.contracts.length}`,
        ],
    };
}

/**
 * The comms board or the docked station's market, as a central screen.
 * @param {Game} game
 * @returns {{title: string, lines: string[]} | null}
 */
function screenOf(game) {
    const career = game.career;
    if (game.overlay === 'comms') {
        const heard = career.offers.filter((o) => o.arrives <= game.time);
        const coming = career.offers.length - heard.length;
        return {
            title: 'COMMS BOARD',
            lines: [
                'HELD',
                ...(career.contracts.length > 0
                    ? career.contracts.map((c) => `   ${describe(c)}: due ${formatDuration(c.deadline - game.time)}`)
                    : ['   none']),
                '',
                'OFFERS (number key to accept)',
                ...heard
                    .slice(0, 9)
                    .map(
                        (o, i) =>
                            `${i + 1}  ${describe(o)}: ${o.pay.toLocaleString('en-US')} cr, ${o.points} pts, ${formatDuration(o.deadline - game.time)}`,
                    ),
                ...(coming > 0 ? [`   ${coming} more on their way at the speed of light`] : []),
                '',
                'O close',
            ],
        };
    }
    const station = game.ship.docked;
    if (game.overlay !== 'market' || station === null) {
        return null;
    }
    const s = STATIONS[station];
    if (game.page === 'upgrades') {
        return {
            title: `${s.name.toUpperCase()}: UPGRADES`,
            lines: [
                ...UPGRADES.map(
                    (u, i) =>
                        `${i + 1}  ${u.name}: ${game.ship.upgrades.includes(u.id) ? 'fitted' : `${u.price.toLocaleString('en-US')} cr`}`,
                ),
                '',
                '0 back',
            ],
        };
    }
    if (game.page === 'ships') {
        return {
            title: `${s.name.toUpperCase()}: SHIPYARD`,
            lines: [
                .../** @type {const} */ (['tug', 'hauler', 'torch']).map(
                    (id, i) => `${i + 1}  ${SHIP_CLASSES[id].name}: ${SHIP_PRICES[id].toLocaleString('en-US')} cr`,
                ),
                career.debt > 0 ? '   Pay off the lease before buying a ship' : '',
                '',
                '0 back',
            ].filter((line) => line !== ''),
        };
    }
    const refuel = refuelQuote(game);
    return {
        title: s.name.toUpperCase(),
        lines: [
            s.role,
            `Prices: water ${priceOf(game, station, 'water')} cr/t, nickel-iron ${priceOf(game, station, 'nickel-iron')} cr/t, PGM ${Math.round(priceOf(game, station, 'pgm') / 1000).toLocaleString('en-US')} cr/kg`,
            '',
            `1  Sell the hold (${formatMass(game.ship.cargoMass - game.ship.cargo.freight)})`,
            `2  Refuel and resupply: ${refuel.cost.toLocaleString('en-US')} cr`,
            `3  Repair everything: ${repairQuote(game).toLocaleString('en-US')} cr`,
            '4  Upgrades',
            ...(s.shipyard ? ['5  Shipyard'] : []),
            `6  Pay off debt (${career.debt.toLocaleString('en-US')} cr)`,
            '',
            'SPACE undock · O comms board · ESC close',
        ],
    };
}

/** @param {number} kg */
function formatMass(kg) {
    return kg >= 1000 ? `${(kg / 1000).toFixed(1)} t` : `${kg.toFixed(1)} kg`;
}

/**
 * Hull heat, crew and life support.
 * @param {Game} game
 */
function systemsPanel(game) {
    const ship = game.ship;
    const heat = ship.hullTemperature > DAMAGE_TEMPERATURE ? '  DAMAGE' : '';
    return {
        title: 'SYSTEMS',
        lines: [
            `HULL   ${ship.hullTemperature.toFixed(0)} K${heat}   RAD ${ship.radiators ? 'OUT' : 'STOWED'}`,
            `CREW   ${(Math.min(ship.strain / BLACKOUT_STRAIN, 9.99) * 100).toFixed(0)}% strain${ship.blackout ? '  BLACKOUT' : ''}`,
            `LIFE   ${formatDuration(ship.lifeSupport)}`,
            `COND   drive ${pct(ship.condition.drive)} hull ${pct(ship.condition.hull)} rad ${pct(ship.condition.radiators)}`,
        ],
    };
}

/**
 * Height, sink and drift over a small body's turning surface, and the landing state. Only near one.
 * @param {Game} game
 */
function surfacePanel(game) {
    const ship = game.ship;
    const c = ship.landed ? ship.landed.body : dominantBody(game.bodies, game.states, ship.position);
    const body = game.bodies[c];
    if (!body.look.shape) {
        return [];
    }
    const state = game.states[c];
    const {height, normal, feet} = feetAltitude(body, state, ship);
    const surface = surfaceVelocity(body, state, feet);
    const rel = ship.velocity.map((v, k) => v - surface[k]);
    const sink = -(rel[0] * normal[0] + rel[1] * normal[1] + rel[2] * normal[2]);
    const drift = Math.hypot(...rel.map((v, k) => v + sink * normal[k]));
    const r = Math.hypot(...ship.position.map((x, k) => x - state.position[k]));
    const status = ship.landed ? (ship.anchored ? 'LANDED, ANCHORED' : 'LANDED') : `GEAR ${ship.gear ? 'DOWN' : 'UP'}`;
    return [
        {
            title: `SURFACE ${body.name.toUpperCase()}`,
            lines: [
                `HEIGHT ${formatDistance(Math.max(0, height))}   ${status}`,
                `SINK   ${formatSpeed(sink)}   DRIFT ${formatSpeed(drift)}`,
                `GRAV   ${((body.mu / (r * r)) * 1000).toFixed(3)} mm/s²`,
            ],
        },
    ];
}

/**
 * The target's range and relative motion, and the autopilot's plan.
 * @param {Game} game
 */
function targetPanels(game) {
    const pilot = game.autopilot;
    const planLabel = pilot.stretch === 0 ? 'ECONOMY' : pilot.stretch === 1 ? 'FASTEST' : `${pilot.stretch}x TIME`;
    const autopilot = {
        title: 'AUTOPILOT',
        lines: [
            `MODE   ${pilot.mode.toUpperCase()}   ACCEL ${(pilot.accel / G0).toFixed(1)} g   PLAN ${planLabel}`,
            pilot.mode === 'transfer'
                ? `TGO    ${formatDuration(pilot.tgo)}   ETA ${formatDate(game.time + pilot.tgo).slice(0, 16)}`
                : `       ${pilot.status || 'Select a target and press B'}`,
            pilot.mode === 'transfer' ? `DV     ${formatSpeed(pilot.deltaV)} needed of ${formatSpeed(deltaV(game.ship))}` : '',
            pilot.mode === 'transfer' ? pilot.status : '',
        ].filter((line) => line !== ''),
    };
    if (!game.target) {
        return [autopilot];
    }
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    targetTrack(game, game.target)(game.time, p, v);
    const r = p.map((x, k) => x - game.ship.position[k]);
    const dv = v.map((x, k) => x - game.ship.velocity[k]);
    const range = Math.hypot(r[0], r[1], r[2]);
    const closing = -(r[0] * dv[0] + r[1] * dv[1] + r[2] * dv[2]) / Math.max(range, 1);
    const speed2 = dv[0] ** 2 + dv[1] ** 2 + dv[2] ** 2;
    // Closest approach on straight lines: fine at close range, where it matters.
    const when = speed2 > 0 ? (r[0] * dv[0] + r[1] * dv[1] + r[2] * dv[2]) / -speed2 : 0;
    const miss = when > 0 ? Math.hypot(...r.map((x, k) => x + dv[k] * when)) : range;
    const target = {
        title: `TARGET ${targetName(game, game.target).toUpperCase()}`,
        lines: [
            `RANGE  ${formatDistance(game.target.kind === 'body' ? altitude(game.bodies[game.target.index], game.states[game.target.index], game.ship.position) : range - targetRadius(game, game.target))} to surface`,
            `REL V  ${formatSpeed(Math.sqrt(speed2))}   CLOSING ${formatSpeed(closing)}`,
            when > 0 ? `CPA    ${formatDistance(miss)} in ${formatDuration(when)}` : 'CPA    opening',
        ],
    };
    return [target, autopilot];
}

/** @param {number} x */
function pct(x) {
    return `${Math.round(x * 100)}%`;
}

/**
 * Orbit lines for the map: every planet, the moons of whatever is close, the ship's path and the target's.
 * @param {Game} game
 * @param {import('../types.js').CameraPose} pose
 */
function mapPaths(game, pose) {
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

/**
 * Markers whose labels would overlap one already placed lose their text but keep their bracket. The ship and the
 * target are placed first, then the rest in order (planets before their moons).
 * @param {Marker[]} markers
 * @returns {Marker[]}
 */
export function declutter(markers) {
    /** @type {number[][]} */
    const placed = [];
    const order = [...markers.keys()].sort((a, b) => Number(markers[b].kind === 'ship') - Number(markers[a].kind === 'ship'));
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
