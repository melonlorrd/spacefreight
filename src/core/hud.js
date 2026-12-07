// What the HUD shows this frame, as finished strings and screen markers, sorted into the places they belong.

import {alarms} from './alarms.js';
import {SOLAR_SYSTEM} from './asteroids.js';
import {cameraPose, SHIP_FOCUS} from './camera.js';
import {BURN_WARP, RAILS_WARP, SHIP_LOSS_PENALTY, warpLimit} from './game.js';
import {nextStep} from './guide.js';
import {bodyMarkers, combatMarkers, declutter, fleetMarkers, mapPaths, shipMarkers, trafficMarkers} from './hudmarkers.js';
import {combatPanel, contractsPanel, flightPanels, logbookPanel, surfacePanel, systemsPanel, targetPanels} from './hudpanels.js';
import {screenOf, startScreen} from './hudscreens.js';
import {formatDate, WARP_LEVELS} from './time.js';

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
