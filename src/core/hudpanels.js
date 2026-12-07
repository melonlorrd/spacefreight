// HUD panels: flight, systems, surface, target, contracts, logbook and combat.

import {feetAltitude, surfaceVelocity} from './contact.js';
import {BLACKOUT_STRAIN} from './crew.js';
import {PD_ROUNDS, SHIP_CLASSES} from './drives.js';
import {altitude, dominantBody, effectiveMu, smallBodyNear} from './gravity.js';
import {conditionRows, formatAccel, formatDistance, formatMass, formatPower, formatSpeed, measure, splitUnit, toneOf} from './hudformat.js';
import {elementsFromState} from './kepler.js';
import {mulVecTransposed} from './math/mat.js';
import {SURVEY_TIME} from './mining.js';
import {deltaV, jetPower, maxAcceleration, thrustG} from './ship.js';
import {STATIONS} from './stations.js';
import {targetName, targetRadius, targetTrack} from './targets.js';
import {DAMAGE_TEMPERATURE} from './thermal.js';
import {formatDate, formatDuration} from './time.js';
import {DEG} from './units.js';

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

/**
 * The orbit, and the drive with its propellants.
 * @param {Game} game
 * @returns {Panel[]}
 */
export function flightPanels(game) {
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
                ...(cls.fuelEnergy > 0 ? [{label: 'FUSION FUEL', value: (ship.fusionFuel / 1000).toFixed(2), unit: 't'}] : []),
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
                ...(game.noBurn
                    ? [
                          {label: 'NO-BURN ZONE', value: game.noBurn.name, tone: /** @type {const} */ ('caution')},
                          measure('TO ITS EDGE', formatDistance(game.noBurn.edge)),
                      ]
                    : []),
            ],
        },
    ];
}

/**
 * Heat, crew, condition, cargo and mining.
 * @param {Game} game
 * @returns {Panel}
 */
export function systemsPanel(game) {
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
export function surfacePanel(game) {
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
export function targetPanels(game) {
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
        if (pilot.flyby && !pilot.flyby.passed) {
            rows.push({label: 'FLYBY', value: `${game.bodies[pilot.flyby.body].name} in ${formatDuration(pilot.flyby.time - game.time)}`});
        }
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
export function contractsPanel(game) {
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
export function logbookPanel(game) {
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
export function combatPanel(game) {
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
 * Whether the RCS thrusters are firing this frame, to turn or to translate.
 * @param {import('../types.js').Ship} ship
 */
function rcsFiring(ship) {
    return Math.hypot(...ship.firing.torque) > 0.02 || Math.hypot(...ship.firing.translate) > 0.02;
}
