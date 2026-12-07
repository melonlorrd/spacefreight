// What the HUD shows this frame, as finished strings and screen markers, sorted into the places they belong.

import {alarms} from './alarms.js';
import {SOLAR_SYSTEM} from './asteroids.js';
import {cameraPose, pixelRadius, project, SHIP_FOCUS} from './camera.js';
import {leadPoint} from './combat.js';
import {feetAltitude, surfaceVelocity} from './contact.js';
import {describe} from './contracts.js';
import {BLACKOUT_STRAIN} from './crew.js';
import {CLASS_IDS, PD_ROUNDS, SHIP_CLASSES} from './drives.js';
import {treeOf} from './ephemeris.js';
import {BERTH_FEE, canSend, fleetPosition} from './fleet.js';
import {BURN_WARP, RAILS_WARP, SHIP_LOSS_PENALTY, warpLimit} from './game.js';
import {altitude, dominantBody, effectiveMu, smallBodyNear, sphereOfInfluence} from './gravity.js';
import {nextStep, STEPS} from './guide.js';
import {elementsFromState} from './kepler.js';
import {orbitPath} from './map.js';
import {priceOf, refuelQuote, repairQuote, SHIP_PRICES, UPGRADES} from './market.js';
import {mulVecTransposed} from './math/mat.js';
import {rotate} from './math/quat.js';
import {SURVEY_TIME} from './mining.js';
import {deltaV, jetPower, maxAcceleration, thrustG} from './ship.js';
import {STATIONS} from './stations.js';
import {targetName, targetRadius, targetTrack} from './targets.js';
import {DAMAGE_TEMPERATURE} from './thermal.js';
import {formatDate, formatDuration, WARP_LEVELS} from './time.js';
import {COMPANIES, trafficShips} from './traffic.js';
import {AU, DEG, G0} from './units.js';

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
/** Gauges warn past these fractions. */
const CAUTION_AT = 0.85;

/** The controls card: one action a row, its key on the left, grouped by what it is for. */
const CONTROLS = [
    [
        'FLYING',
        [
            ['W  S', 'pitch: nose down, up'],
            ['A  D', 'yaw: left, right'],
            ['Q  E', 'roll: left, right'],
            ['R  F', 'throttle up, down (hold)'],
            ['Z  X', 'full throttle, cut'],
            ['Shift', '+ W S A D R F: RCS translate'],
            ['T', 'SAS on, off'],
            ['1 – 8', 'attitude holds (prograde first)'],
            ['9', 'flip: point the drive the other way'],
            ['G', 'landing gear'],
            ['K', 'radiators out, in'],
        ],
    ],
    [
        'NAVIGATING',
        [
            ['Tab', 'next target (Shift + Tab: previous)'],
            ['B', 'autopilot to the target, on or off'],
            ['N', 'autopilot acceleration'],
            ['Y', 'autopilot plan: fastest, longer, economy'],
            ['L', 'autoland on the small body below'],
            ['U', 'anchor to the surface, or let go'],
        ],
    ],
    [
        'COMBAT',
        [
            ['J', 'fire a missile at the raider'],
            ['I', 'fire the coilgun along the nose'],
            ['Tab  7', 'target the raider, hold on its lead'],
        ],
    ],
    [
        'WORK',
        [
            ['Space', 'dock, undock, or come alongside a disabled ship'],
            ['C', 'comms board: offers and contracts'],
            ['/', 'core sample, then drill on, off'],
        ],
    ],
    [
        'VIEW AND GAME',
        [
            [',  .', 'time warp down, up'],
            ['V', 'cockpit or outside view'],
            ['M', 'nav map'],
            ['[  ]', 'camera focus: previous, next body'],
            ['Drag', 'turn the camera, or look around the cockpit'],
            ['Scroll', 'zoom the camera'],
            ['P', 'pause'],
            ['Shift P', 'save'],
            ['Shift M', 'sound on, off'],
            ['H', 'this card'],
            ['Enter', 'close a screen, or take a replacement ship'],
        ],
    ],
];

/**
 * @param {Game} game
 * @returns {Hud}
 */
export function buildHud(game) {
    const pose = cameraPose(game);
    if (!game.started) {
        return {
            status: {left: [{label: '', value: formatDate(game.time)}], right: []},
            hint: null,
            notices: [],
            banner: null,
            left: [],
            right: [],
            markers: declutter(bodyMarkers(game, pose)),
            paths: [],
            view: game.camera.view,
            alert: false,
            screen: startScreen(game),
        };
    }
    const ship = game.ship;
    const warp = WARP_LEVELS[game.warpIndex];
    const mode = ship.throttle > 0 && warp > 1 ? 'BURN' : warp >= RAILS_WARP ? 'RAILS' : warp > 1 ? 'WARP' : '';
    const caution = alarms(game);
    const explore = game.career.mode === 'explore';
    const warning = caution.some((a) => a.level === 'warning');
    const right = [
        ...(caution.length > 0
            ? [
                  {
                      title: warning ? 'MASTER WARNING' : 'MASTER CAUTION',
                      tone: /** @type {Tone} */ (warning ? 'warning' : 'caution'),
                      rows: caution.map((a) => ({text: a.text, tone: /** @type {Tone} */ (a.level)})),
                  },
              ]
            : []),
        ...combatPanel(game),
        ...targetPanels(game),
        ...surfacePanel(game),
        ...(explore ? logbookPanel(game) : contractsPanel(game)),
    ];
    const markers = [
        ...bodyMarkers(game, pose),
        ...trafficMarkers(game, pose),
        ...fleetMarkers(game, pose),
        ...combatMarkers(game, pose),
        ...shipMarkers(game, pose),
    ];
    const career = game.career;
    return {
        status: {
            left: [
                {label: '', value: formatDate(game.time)},
                {
                    label: `WARP  ${WARP_LEVELS[0]}x–${WARP_LEVELS[warpLimit(game)].toLocaleString('en-US')}x`,
                    value: `${warp.toLocaleString('en-US')}x${mode ? ` ${mode}` : ''}`,
                    tone: mode === 'BURN' ? 'caution' : 'normal',
                },
            ],
            right: explore
                ? [
                      {label: 'MODE', value: 'EXPLORATION', tone: 'good'},
                      {
                          label: 'VISITED',
                          // Of the named bodies; charted rocks go in the logbook too but are not counted here.
                          value: `${SOLAR_SYSTEM.slice(1).filter((b) => career.visited.includes(b.name)).length} of ${SOLAR_SYSTEM.length - 1}`,
                      },
                      {label: 'CAM', value: cameraName(game)},
                  ]
                : [
                      {label: 'CREDITS', value: `${career.credits.toLocaleString('en-US')} cr`},
                      {
                          label: 'DEBT',
                          value: career.debt > 0 ? `${career.debt.toLocaleString('en-US')} cr` : 'paid off',
                          tone: career.debt > 0 ? 'normal' : 'good',
                      },
                      {label: 'POINTS', value: String(career.points), tone: career.points < 0 ? 'caution' : 'normal'},
                      {label: 'LOST', value: String(career.shipsLost)},
                      {label: 'CAM', value: cameraName(game)},
                  ],
        },
        hint: ship.crashed || explore ? null : nextStep(game),
        notices: game.notices
            .map((n) => ({text: n.text, tone: /** @type {Tone} */ ('normal')}))
            .concat(warp >= BURN_WARP && ship.throttle > 0 ? [{text: 'Long burn under warp', tone: 'caution'}] : []),
        banner: bannerOf(game),
        left: [...flightPanels(game), systemsPanel(game)],
        right,
        markers: declutter(markers),
        paths: game.camera.view === 'map' ? mapPaths(game, pose) : [],
        view: game.camera.view,
        alert: Boolean(ship.crashed) || warning,
        screen: screenOf(game),
    };
}

/**
 * A large message across the middle for things that stop the flight: a lost ship, a blackout, a pause.
 * @param {Game} game
 * @returns {Hud['banner']}
 */
function bannerOf(game) {
    const ship = game.ship;
    if (ship.crashed) {
        return {
            title: 'SHIP LOST',
            lines: [
                ship.crashed,
                `-${SHIP_LOSS_PENALTY} standing points`,
                game.career.fleet.some((f) => f.job === null)
                    ? 'Enter: take over a ship berthed in the fleet'
                    : 'Enter: take a replacement ship',
            ],
            tone: 'warning',
        };
    }
    if (ship.blackout) {
        return {title: 'PILOT BLACKED OUT', lines: ['The autopilot is holding'], tone: 'warning'};
    }
    if (game.paused) {
        return {title: 'PAUSED', lines: ['P to resume'], tone: 'normal'};
    }
    return null;
}

/** @param {Game} game */
function cameraName(game) {
    const focus = game.camera.focus === SHIP_FOCUS ? 'SHIP' : game.bodies[game.camera.focus].name.toUpperCase();
    const view =
        game.camera.view === 'external'
            ? game.camera.focus === SHIP_FOCUS
                ? game.camera.chase
                    ? 'CHASE'
                    : 'ORBIT'
                : ''
            : game.camera.view.toUpperCase();
    return `${focus} ${view}`.trim();
}

/**
 * The orbit, and the drive with its propellants.
 * @param {Game} game
 * @returns {Panel[]}
 */
function flightPanels(game) {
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
    const full = ship.exhaustVelocity * Math.log((ship.dryMass + ship.kit.reactionCapacity) / ship.dryMass);
    const dv = deltaV(ship);
    return [
        {
            title: `ORBIT  ·  ${body.name.toUpperCase()}`,
            rows: [
                measure('ALTITUDE', formatDistance(altitude(body, state, ship.position))),
                measure('SPEED', formatSpeed(Math.hypot(v[0], v[1], v[2]))),
                measure('PERIAPSIS', formatDistance(orbit.periapsis - body.radius)),
                Number.isFinite(orbit.apoapsis)
                    ? measure('APOAPSIS', formatDistance(orbit.apoapsis - body.radius))
                    : {label: 'APOAPSIS', value: 'ESCAPE', tone: 'caution'},
                {
                    label: 'ECC / INC',
                    // A ship at rest on the surface (or wrecked there) has no orbital plane.
                    value: Number.isFinite(orbit.i) ? `${orbit.e.toFixed(4)} / ${(orbit.i / DEG).toFixed(2)}°` : '--',
                },
                {label: 'PERIOD', value: Number.isFinite(orbit.period) ? formatDuration(orbit.period) : '--'},
            ],
        },
        {
            title: `DRIVE  ·  ${cls.name.toUpperCase()}`,
            rows: [
                {label: 'THROTTLE', value: (ship.throttle * 100).toFixed(0), unit: '%', gauge: ship.throttle},
                {label: 'ACCEL', value: thrustG(ship).toFixed(2), unit: 'g'},
                measure('JET POWER', formatPower(jetPower(ship))),
                {...measure('DELTA-V', formatSpeed(dv)), gauge: dv / full, tone: dv < 0.1 * full ? 'caution' : 'normal'},
                {
                    label: 'REACTION',
                    value: (ship.reactionMass / 1000).toFixed(1),
                    unit: 't',
                    gauge: ship.reactionMass / ship.kit.reactionCapacity,
                },
                ...(cls.drive === 'fusion' ? [{label: 'FUSION FUEL', value: (ship.fusionFuel / 1000).toFixed(2), unit: 't'}] : []),
                {
                    label: 'RCS',
                    value: ship.rcsGas.toLocaleString('en-US', {maximumFractionDigits: 0}),
                    unit: 'kg',
                    gauge: ship.rcsGas / cls.rcsGas,
                    tone: ship.rcsGas < 0.1 * cls.rcsGas ? 'caution' : 'normal',
                },
                {
                    label: 'RCS JETS',
                    value: rcsFiring(ship) ? 'FIRING' : 'idle',
                    tone: rcsFiring(ship) ? 'good' : 'dim',
                },
                {label: 'ATTITUDE', value: `${ship.hold.toUpperCase()}${ship.sas ? '' : ' · SAS OFF'}`, tone: ship.sas ? 'normal' : 'dim'},
            ],
        },
    ];
}

/**
 * Heat, crew, condition, cargo and mining.
 * @param {Game} game
 * @returns {Panel}
 */
function systemsPanel(game) {
    const ship = game.ship;
    const mining = game.career.mining;
    const heat = ship.hullTemperature / DAMAGE_TEMPERATURE;
    const strain = Math.min(ship.strain / BLACKOUT_STRAIN, 1);
    /** @type {Row[]} */
    const rows = [
        {label: 'HULL', value: ship.hullTemperature.toFixed(0), unit: 'K', gauge: heat, tone: toneOf(heat)},
        {label: 'RADIATORS', value: ship.radiators ? 'DEPLOYED' : 'STOWED', tone: ship.radiators ? 'good' : 'normal'},
        {
            label: 'CREW STRAIN',
            value: (strain * 100).toFixed(0),
            unit: '%',
            gauge: strain,
            tone: ship.blackout ? 'warning' : toneOf(strain),
        },
        {label: 'LIFE SUPPORT', value: formatDuration(ship.lifeSupport), tone: ship.lifeSupport < 3 * 86_400 ? 'caution' : 'normal'},
        ...conditionRows(ship.condition),
        {section: 'CARGO'},
        {
            label: 'HOLD',
            value: `${formatMass(ship.cargoMass)} / ${formatMass(ship.kit.cargoCapacity)}`,
            gauge: ship.cargoMass / ship.kit.cargoCapacity,
        },
    ];
    for (const key of /** @type {const} */ (['water', 'nickel-iron', 'pgm', 'freight'])) {
        if (ship.cargo[key] > 0) {
            rows.push({label: `  ${key.toUpperCase()}`, value: formatMass(ship.cargo[key]), tone: 'dim'});
        }
    }
    if (ship.towMass > 0) {
        rows.push({label: 'IN TOW', value: formatMass(ship.towMass), tone: 'caution'});
    }
    if (mining.drilling || mining.sample || mining.survey) {
        rows.push({
            label: 'MINING',
            value: mining.drilling
                ? 'DRILLING'
                : mining.survey
                  ? `SURVEY ${Math.round((100 * mining.survey.progress) / SURVEY_TIME)}%`
                  : `GRADE ${mining.sample?.grade.toFixed(2)}`,
            tone: mining.drilling ? 'good' : 'normal',
        });
    }
    return {title: 'SYSTEMS', rows};
}

/**
 * Height, sink and drift over a small body's turning surface, and the landing state. Only near one.
 * @param {Game} game
 * @returns {Panel[]}
 */
function surfacePanel(game) {
    const ship = game.ship;
    const c = ship.landed ? ship.landed.body : smallBodyNear(game.bodies, game.states, ship.position);
    if (c < 0) {
        return [];
    }
    const body = game.bodies[c];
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
            title: `SURFACE  ${body.name.toUpperCase()}`,
            rows: [
                measure('HEIGHT', formatDistance(Math.max(0, height))),
                {...measure('SINK', formatSpeed(sink)), tone: sink > 2 ? 'warning' : sink > 1 ? 'caution' : 'normal'},
                {...measure('DRIFT', formatSpeed(drift)), tone: drift > 0.5 ? 'caution' : 'normal'},
                {label: 'GRAVITY', value: ((body.mu / (r * r)) * 1000).toFixed(3), unit: 'mm/s²'},
                {label: 'STATUS', value: status, tone: ship.landed ? 'good' : 'normal'},
            ],
        },
    ];
}

/**
 * The target's range and relative motion, and the autopilot's plan.
 * @param {Game} game
 * @returns {Panel[]}
 */
function targetPanels(game) {
    const pilot = game.autopilot;
    const planLabel = pilot.stretch === 0 ? 'ECONOMY' : pilot.stretch === 1 ? 'FASTEST' : `${pilot.stretch}x TIME`;
    /** @type {Row[]} */
    const rows = [
        {label: 'MODE', value: pilot.mode.toUpperCase(), tone: pilot.mode === 'off' ? 'dim' : 'good'},
        {label: 'ACCEL / PLAN', value: `${formatAccel(Math.min(pilot.accel, maxAcceleration(game.ship)))} / ${planLabel}`},
    ];
    if (pilot.mode === 'transfer') {
        rows.push(
            {label: 'TIME TO GO', value: formatDuration(pilot.tgo)},
            {label: 'ARRIVAL', value: formatDate(game.time + pilot.tgo).slice(0, 16)},
            {...measure('DELTA-V NEEDED', formatSpeed(pilot.deltaV)), tone: pilot.deltaV > deltaV(game.ship) ? 'warning' : 'normal'},
        );
    }
    const status = pilot.status || (game.target ? 'Press B to engage' : 'Select a target (Tab)');
    rows.push({text: status, tone: 'dim'});
    const autopilot = {title: 'AUTOPILOT', rows};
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
    const radius = targetRadius(game, game.target);
    const surface = Math.max(
        0,
        game.target.kind === 'body'
            ? altitude(game.bodies[game.target.index], game.states[game.target.index], game.ship.position)
            : range - radius,
    );
    // Like RANGE, the closest approach is to the surface; a line through the body is an impact.
    const clearance = miss - radius;
    /** @type {Row} */
    let closest = {label: 'CLOSEST', value: 'opening', tone: 'dim'};
    if (game.ship.landed && game.target.kind === 'body' && game.ship.landed.body === game.target.index) {
        closest = {label: 'CLOSEST', value: 'landed', tone: 'dim'};
    } else if (when > 0 && clearance <= 0) {
        closest = {label: 'CLOSEST', value: `IMPACT in ${formatDuration(when)}`, tone: 'warning'};
    } else if (when > 0) {
        closest = {
            ...measure('CLOSEST', formatDistance(clearance)),
            unit: `${splitUnit(formatDistance(clearance)).unit} in ${formatDuration(when)}`,
        };
    }
    const target = {
        title: `TARGET  ${targetName(game, game.target).toUpperCase()}`,
        rows: [
            measure('RANGE', formatDistance(surface)),
            measure('RELATIVE V', formatSpeed(Math.sqrt(speed2))),
            measure('CLOSING', formatSpeed(closing)),
            closest,
        ],
    };
    return [target, autopilot];
}

/**
 * Contracts held, each with the time left.
 * @param {Game} game
 * @returns {Panel[]}
 */
function contractsPanel(game) {
    const contracts = game.career.contracts;
    if (contracts.length === 0) {
        return [];
    }
    return [
        {
            title: 'CONTRACTS',
            rows: contracts.flatMap((c) => {
                const left = c.deadline - game.time;
                return [
                    {text: brief(c)},
                    {
                        label: `  TO ${STATIONS[c.kind === 'haul' ? (c.destination ?? c.client) : c.client].name.toUpperCase()}`,
                        value: formatDuration(left),
                        tone: /** @type {Tone} */ (left < 86_400 ? 'warning' : left < 3 * 86_400 ? 'caution' : 'dim'),
                    },
                ];
            }),
        },
    ];
}

/**
 * The bodies visited so far, most recent first.
 * @param {Game} game
 * @returns {Panel[]}
 */
function logbookPanel(game) {
    const visited = game.career.visited;
    return [
        {
            title: `LOGBOOK  ·  ${visited.length} VISITED`,
            rows:
                visited.length > 0
                    ? [...visited]
                          .reverse()
                          .slice(0, 6)
                          .map((name) => ({text: name}))
                    : [{text: 'Fly within ten radii of a body to log it', tone: /** @type {Tone} */ ('dim')}],
        },
    ];
}

/**
 * A contract in a few words: what, and where from.
 * @param {import('../types.js').Contract} c
 */
function brief(c) {
    const tonnes = (/** @type {number} */ kg) => `${(kg / 1000).toFixed(0)} t`;
    switch (c.kind) {
        case 'survey':
            return `Survey ${c.body}`;
        case 'extract':
            return `${c.ore === 'pgm' ? `${c.mass.toFixed(0)} kg` : tonnes(c.mass)} ${c.ore} · ${c.body}`;
        case 'haul':
            return `Haul ${tonnes(c.mass)} freight${c.loaded ? ' (aboard)' : ` from ${STATIONS[c.client].name}`}`;
        case 'rescue':
            return `Rescue the ${c.wreck?.name} crew${c.loaded ? ' (aboard)' : ''}`;
        default:
            return `Tow ${c.wreck?.name}, ${tonnes(c.mass)}${c.loaded ? ' (in tow)' : ''}`;
    }
}

/**
 * The start menu.
 * @param {Game} game
 * @returns {Screen}
 */
function startScreen(game) {
    if (game.menu === 'explore') {
        return {
            title: 'EXPLORATION',
            subtitle: 'Free flight: no contracts, free fuel at every dock',
            rows: [
                {key: 'C', text: 'Ship', detail: SHIP_CLASSES[game.shipClass].name},
                {section: 'START FROM'},
                ...STATIONS.map((s, i) => ({key: String(i + 1), text: s.name, detail: s.host})),
            ],
            footer: '0 back',
        };
    }
    return {
        title: 'SPACEFREIGHT',
        subtitle: 'Kessler-Varga Extraction Combine · contract pilot assignment',
        rows: [
            {key: 'C', text: 'Ship', detail: SHIP_CLASSES[game.shipClass].name},
            {section: 'CAREER'},
            {key: '1', text: 'Start at Tsiolkovsky Yard', detail: 'Earth'},
            {key: '2', text: 'Start at Hall Dock', detail: 'Mars'},
            ...(game.saveAvailable ? [{key: '3', text: 'Continue the saved game'}] : []),
            {section: 'EXPLORATION'},
            {key: '4', text: 'Explore the solar system', detail: 'free flight'},
        ],
        footer: 'H in flight shows every control',
    };
}

/**
 * The modal screen open now: controls card, comms board or the docked station's market.
 * @param {Game} game
 * @returns {Screen | null}
 */
function screenOf(game) {
    const career = game.career;
    if (game.overlay === 'help') {
        return {
            title: 'CONTROLS',
            subtitle: 'Keyboard; a gamepad and touch work too',
            rows: [
                ...CONTROLS.flatMap(([section, keys]) => [
                    {section: /** @type {string} */ (section)},
                    .../** @type {string[][]} */ (keys).map(([key, text]) => ({key, text})),
                ]),
                {section: 'FIRST JOURNEY'},
                {
                    text: `${career.guide.done.length} of ${STEPS.length} steps done${career.guide.done.length === STEPS.length ? ': well flown' : ''}`,
                    tone: /** @type {Tone} */ (career.guide.done.length === STEPS.length ? 'good' : 'normal'),
                },
                {gap: true},
                {key: '1', text: career.guide.hidden ? 'Show the next-step hint' : 'Hide the next-step hint'},
            ],
            footer: 'H or Enter close',
        };
    }
    if (game.overlay === 'hail' && game.combat.raider?.stance === 'hail') {
        const raider = game.combat.raider;
        const held = game.ship.cargoMass - game.ship.cargo.freight;
        return {
            title: 'HAIL  ·  RAIDER',
            subtitle: '"Cut your drive and hand over your cargo."',
            rows: [
                {key: '1', text: 'Comply: jettison the hold', detail: formatMass(held)},
                {key: '2', text: 'Pay them off', detail: `${Math.floor(career.credits / 5).toLocaleString('en-US')} cr`},
                {key: '3', text: 'Refuse', detail: 'they attack'},
                {gap: true},
                {text: `Burning away counts as refusing · ${formatDuration(Math.max(0, raider.hailed))} to answer`, tone: 'caution'},
            ],
            footer: 'A number to answer',
        };
    }
    if (game.overlay === 'comms') {
        const heard = career.offers.filter((o) => o.arrives <= game.time);
        const coming = career.offers.length - heard.length;
        return {
            title: 'COMMS BOARD',
            subtitle: `${career.contracts.length} of 3 contracts held`,
            rows: [
                {section: 'HELD'},
                ...(career.contracts.length > 0
                    ? career.contracts.map((c) => ({text: describe(c), tone: /** @type {Tone} */ ('normal')}))
                    : [{text: 'None yet', tone: /** @type {Tone} */ ('dim')}]),
                {section: 'OFFERS'},
                ...heard.slice(0, 9).map((o, i) => ({
                    key: String(i + 1),
                    text: describe(o),
                    detail: `${o.pay.toLocaleString('en-US')} cr · ${o.points} pts · ${formatDuration(o.deadline - game.time)}`,
                })),
                ...(heard.length === 0 && coming === 0
                    ? [
                          {
                              // Offers are drawn for what this ship can do; a tug at Earth can reach no rock in its 90 days.
                              text: `No work a ${SHIP_CLASSES[game.ship.classId].name.toLowerCase()} can reach from here this week`,
                              tone: /** @type {Tone} */ ('dim'),
                          },
                      ]
                    : heard.length === 0
                      ? [{text: 'Nothing heard yet', tone: /** @type {Tone} */ ('dim')}]
                      : []),
                ...(coming > 0 ? [{text: `${coming} more on their way at the speed of light`, tone: /** @type {Tone} */ ('dim')}] : []),
            ],
            footer: 'Number to accept · C or Enter close',
        };
    }
    const station = game.ship.docked;
    if (game.overlay !== 'market' || station === null) {
        return null;
    }
    const s = STATIONS[station];
    if (career.mode === 'explore') {
        return {
            title: `${s.name.toUpperCase()}  ·  BERTH`,
            subtitle: `${s.host} · refuelled and repaired on docking`,
            rows: [
                {key: '1', text: 'Refuel and repair again', detail: 'free'},
                {section: 'TAKE A DIFFERENT SHIP'},
                ...CLASS_IDS.map((id, i) => ({
                    key: String(i + 2),
                    text: SHIP_CLASSES[id].name,
                    detail: game.ship.classId === id ? 'flying now' : SHIP_CLASSES[id].drive,
                    tone: /** @type {Tone} */ (game.ship.classId === id ? 'good' : 'normal'),
                })),
            ],
            footer: 'Space undock · Enter close',
        };
    }
    if (game.page === 'upgrades') {
        return {
            title: `${s.name.toUpperCase()}  ·  UPGRADES`,
            subtitle: `${career.credits.toLocaleString('en-US')} cr available`,
            rows: UPGRADES.map((u, i) => ({
                key: String(i + 1),
                text: u.name,
                detail: game.ship.upgrades.includes(u.id) ? 'fitted' : `${u.price.toLocaleString('en-US')} cr`,
                tone: /** @type {Tone} */ (game.ship.upgrades.includes(u.id) ? 'good' : 'normal'),
            })),
            footer: '0 back',
        };
    }
    if (game.page === 'ships') {
        return {
            title: `${s.name.toUpperCase()}  ·  SHIPYARD`,
            subtitle: career.debt > 0 ? 'Pay off the lease before buying a ship' : `${career.credits.toLocaleString('en-US')} cr available`,
            rows: CLASS_IDS.map((id, i) => ({
                key: String(i + 1),
                text: SHIP_CLASSES[id].name,
                detail: `${SHIP_PRICES[id].toLocaleString('en-US')} cr`,
            })),
            footer: '0 back',
        };
    }
    if (game.page === 'fleet') {
        return fleetScreen(game, station);
    }
    if (game.page === 'fleet-ship') {
        return fleetShipScreen(game);
    }
    const refuel = refuelQuote(game);
    return {
        title: s.name.toUpperCase(),
        subtitle: s.role,
        rows: [
            {section: 'PRICES'},
            {
                text: `Water ${priceOf(game, station, 'water')} cr/t  ·  Nickel-iron ${priceOf(game, station, 'nickel-iron')} cr/t  ·  PGM ${Math.round(priceOf(game, station, 'pgm') / 1000).toLocaleString('en-US')} cr/kg`,
            },
            {section: 'SERVICES'},
            {key: '1', text: 'Sell the hold', detail: formatMass(game.ship.cargoMass - game.ship.cargo.freight)},
            {key: '2', text: 'Refuel, resupply and rearm', detail: `${refuel.cost.toLocaleString('en-US')} cr`},
            {key: '3', text: 'Repair everything', detail: `${repairQuote(game).toLocaleString('en-US')} cr`},
            {key: '4', text: 'Upgrades'},
            ...(s.shipyard ? [{key: '5', text: 'Shipyard'}] : []),
            {key: '6', text: 'Pay off debt', detail: `${career.debt.toLocaleString('en-US')} cr`},
            {key: '7', text: 'Fleet', detail: career.fleet.length > 0 ? `${career.fleet.length} more ships` : 'none yet'},
        ],
        footer: 'Space undock · C comms board · Enter close',
    };
}

/**
 * The company's other ships: where each is berthed, or the job it is away on and when it is due back.
 * @param {Game} game
 * @param {number} station
 * @returns {Screen}
 */
function fleetScreen(game, station) {
    const career = game.career;
    const days = career.fleet.filter((f) => f.job === null).length * BERTH_FEE;
    return {
        title: `${STATIONS[station].name.toUpperCase()}  ·  FLEET`,
        subtitle: `Berth fees ${days.toLocaleString('en-US')} cr a day`,
        rows:
            career.fleet.length === 0
                ? [{text: 'No other ships: buy one at the Tsiolkovsky Yard shipyard once the lease is paid', tone: 'dim'}]
                : career.fleet.map((f, i) => ({
                      key: String(i + 1),
                      text: SHIP_CLASSES[f.ship.classId].name,
                      detail: f.job
                          ? `${describe(f.job.contract)} · back ${formatDate(f.job.arrivals[f.job.arrivals.length - 1]).slice(0, 10)}`
                          : `berthed at ${STATIONS[f.berth].name}`,
                      tone: /** @type {Tone} */ (f.job ? 'dim' : f.berth === station ? 'good' : 'normal'),
                  })),
        footer: 'Number picks a ship berthed here · 0 back',
    };
}

/**
 * A fleet ship berthed here: fly it, or send it on one of the held contracts it can do in time.
 * @param {Game} game
 * @returns {Screen}
 */
function fleetShipScreen(game) {
    const entry = game.career.fleet[game.fleetPick];
    const name = entry ? SHIP_CLASSES[entry.ship.classId].name : '';
    return {
        title: `FLEET  ·  ${name.toUpperCase()}`,
        subtitle: 'Berthed here',
        rows: [
            {key: '1', text: 'Fly this ship', detail: `the ${SHIP_CLASSES[game.ship.classId].name} stays berthed here`},
            {section: 'SEND ON A HELD CONTRACT'},
            ...(game.career.contracts.length === 0 ? [{text: 'No contracts held', tone: /** @type {Tone} */ ('dim')}] : []),
            ...game.career.contracts.map((c, i) => {
                const able = entry ? canSend(game, entry, c) : false;
                return {
                    key: String(i + 2),
                    text: describe(c),
                    detail: able ? `due ${formatDate(c.deadline).slice(0, 10)}` : 'cannot make it in time',
                    tone: /** @type {Tone} */ (able ? 'normal' : 'dim'),
                };
            }),
        ],
        footer: '0 back',
    };
}

/** What a raider is doing, in words. */
const STANCES = {
    approach: 'CLOSING TO HAIL',
    hail: 'HAILING',
    hostile: 'ATTACKING',
    leaving: 'LEAVING',
    broken: 'BREAKING OFF',
    surrendered: 'SURRENDERED',
    destroyed: 'DESTROYED',
};

/**
 * The fight, when there is one: the raider's range, closing speed and what it is doing, the damage it shows,
 * missiles coming in, and your own weapons.
 * @param {Game} game
 * @returns {Panel[]}
 */
function combatPanel(game) {
    const combat = game.combat;
    const raider = combat.raider;
    const incoming = combat.missiles.filter((m) => m.owner === 'raider');
    if (!raider && incoming.length === 0) {
        return [];
    }
    /** @type {Row[]} */
    const rows = [];
    if (raider) {
        const range = Math.hypot(...raider.position);
        const closing =
            -(raider.position[0] * raider.velocity[0] + raider.position[1] * raider.velocity[1] + raider.position[2] * raider.velocity[2]) /
            Math.max(range, 1);
        rows.push(
            {
                label: 'STANCE',
                value: STANCES[raider.stance],
                tone:
                    raider.stance === 'hostile'
                        ? 'warning'
                        : raider.stance === 'surrendered' || raider.stance === 'destroyed'
                          ? 'good'
                          : 'caution',
            },
            measure('RANGE', formatDistance(range)),
            {...measure('CLOSING', formatSpeed(closing)), tone: closing > 0 ? 'caution' : 'normal'},
            {label: 'ITS HULL', value: String(Math.round(raider.hull * 100)), unit: '%', gauge: raider.hull},
            {label: 'ITS DRIVE', value: String(Math.round(raider.drive * 100)), unit: '%', gauge: raider.drive},
        );
    }
    if (incoming.length > 0) {
        const eta = Math.min(
            ...incoming.map((m) => {
                const d = Math.hypot(...m.position);
                const closing =
                    -(m.position[0] * m.velocity[0] + m.position[1] * m.velocity[1] + m.position[2] * m.velocity[2]) / Math.max(d, 1);
                return closing > 0 ? d / closing : Infinity;
            }),
        );
        rows.push({
            label: 'INCOMING',
            value: `${incoming.length} missile${incoming.length > 1 ? 's' : ''}${Number.isFinite(eta) ? ` · ${formatDuration(eta)}` : ''}`,
            tone: 'warning',
        });
    }
    const ship = game.ship;
    rows.push(
        {section: 'WEAPONS'},
        {label: 'MISSILES (J)', value: String(ship.weapons.missiles), tone: ship.weapons.missiles > 0 ? 'normal' : 'dim'},
        {
            label: 'COILGUN (I)',
            value: ship.weapons.slugs > 0 ? `${ship.weapons.slugs}${combat.cooldown > 0 ? ' · charging' : ' · ready'}` : 'none',
            tone: ship.weapons.slugs > 0 && combat.cooldown === 0 ? 'good' : 'dim',
        },
        {
            label: 'DEFENCE GUNS',
            value: Math.round(ship.weapons.rounds).toLocaleString('en-US'),
            unit: 'rds',
            gauge: ship.weapons.rounds / PD_ROUNDS,
        },
    );
    const hostile = raider?.stance === 'hostile' || incoming.length > 0;
    return [{title: 'CONTACT  ·  RAIDER', tone: hostile ? 'warning' : 'caution', rows}];
}

/**
 * Markers for a fight: the raider in red, missiles (theirs red, yours amber), and where to aim the coilgun.
 * @param {Game} game
 * @param {import('../types.js').CameraPose} pose
 * @returns {Marker[]}
 */
function combatMarkers(game, pose) {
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
function trafficMarkers(game, pose) {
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
function fleetMarkers(game, pose) {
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
function shipMarkers(game, pose) {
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
 * Whether the RCS thrusters are firing this frame, to turn or to translate.
 * @param {import('../types.js').Ship} ship
 */
function rcsFiring(ship) {
    return Math.hypot(...ship.firing.torque) > 0.02 || Math.hypot(...ship.firing.translate) > 0.02;
}

/**
 * A labelled value split from its unit, such as "54,254" and "km".
 * @param {string} label
 * @param {string} text
 * @returns {Row}
 */
function measure(label, text) {
    const {value, unit} = splitUnit(text);
    return {label, value, unit};
}

/** @param {string} text */
function splitUnit(text) {
    const space = text.lastIndexOf(' ');
    return space > 0 ? {value: text.slice(0, space), unit: text.slice(space + 1)} : {value: text, unit: ''};
}

/**
 * Worn systems, each as a gauge that reads worse as it falls; one line when all are sound.
 * @param {import('../types.js').Ship['condition']} condition
 * @returns {Row[]}
 */
function conditionRows(condition) {
    const names = {drive: 'DRIVE', hull: 'HULL', radiators: 'RADIATORS', rig: 'DRILL RIG'};
    const worn = /** @type {(keyof typeof names)[]} */ (Object.keys(names)).filter((k) => condition[k] < 0.995);
    if (worn.length === 0) {
        return [{label: 'CONDITION', value: 'ALL NOMINAL', tone: 'good'}];
    }
    return worn.map((k) => ({
        label: names[k],
        value: String(Math.round(condition[k] * 100)),
        unit: '%',
        gauge: condition[k],
        tone: /** @type {Tone} */ (condition[k] < 0.25 ? 'warning' : condition[k] < 0.6 ? 'caution' : 'normal'),
    }));
}

/**
 * Tone for a load that is bad as it rises toward 1.
 * @param {number} fraction
 * @returns {Tone}
 */
function toneOf(fraction) {
    return fraction >= 1 ? 'warning' : fraction >= CAUTION_AT ? 'caution' : 'normal';
}

/**
 * An acceleration in g, to two places below a tenth of one, or in milli-g for a weak drive.
 * @param {number} metresPerSecond2
 */
function formatAccel(metresPerSecond2) {
    const g = metresPerSecond2 / G0;
    if (g >= 0.095) {
        return `${g.toFixed(1)} g`;
    }
    return g >= 0.0095 ? `${g.toFixed(2)} g` : `${(g * 1000).toFixed(2)} milli-g`;
}

/** @param {number} kg */
function formatMass(kg) {
    return kg >= 1000 ? `${(kg / 1000).toFixed(1)} t` : `${kg.toFixed(1)} kg`;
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
        // The target has a marker of its own.
        if (game.target?.kind === 'body' && game.target.index === i) {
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
