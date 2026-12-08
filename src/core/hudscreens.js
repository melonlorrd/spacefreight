// HUD modal screens: the start screen, station comms, market, berth and shipyard, and the fleet.

import {describe} from './contracts.js';
import {CLASS_IDS, SHIP_CLASSES} from './drives.js';
import {BERTH_FEE, canSend} from './fleet.js';
import {STEPS} from './guide.js';
import {formatMass} from './hudformat.js';
import {priceOf, refuelQuote, repairQuote, SHIP_PRICES, UPGRADES} from './market.js';
import {STATIONS} from './stations.js';
import {formatDate, formatDuration} from './time.js';
import {SECONDS_PER_DAY} from './units.js';
import {boardWindows} from './windows.js';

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
 * The start menu.
 * @param {Game} game
 * @returns {Screen}
 */
export function startScreen(game) {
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
export function screenOf(game) {
    const career = game.career;
    if (game.overlay === 'help') {
        return {
            title: 'CONTROLS',
            subtitle: 'Keyboard and mouse; a gamepad works too',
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
                ...windowRows(game),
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

/**
 * The comms board's WINDOWS rows: for the ship flown now, each station at another body and when its economy plan
 * there fits (docs/career.md, Contracts).
 * @param {Game} game
 */
function windowRows(game) {
    const answers = boardWindows(game);
    if (!answers || answers.size === 0) {
        return [];
    }
    return [
        {section: 'WINDOWS  ·  ECONOMY PLAN'},
        ...[...answers].map(([i, when]) => {
            if (when === undefined) {
                return {text: STATIONS[i].name, detail: 'working out', tone: /** @type {Tone} */ ('dim')};
            }
            if (when === null) {
                return {text: STATIONS[i].name, detail: 'none within 26 months', tone: /** @type {Tone} */ ('dim')};
            }
            const days = Math.round((when - game.time) / SECONDS_PER_DAY);
            return days <= 0
                ? {text: STATIONS[i].name, detail: 'open now', tone: /** @type {Tone} */ ('good')}
                : {
                      text: STATIONS[i].name,
                      detail: `in ${days} days · ${formatDate(when).slice(0, 10)}`,
                      tone: /** @type {Tone} */ ('normal'),
                  };
        }),
    ];
}
