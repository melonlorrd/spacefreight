import assert from 'node:assert/strict';
import {test} from 'node:test';

import {noControls} from '../testing.js';
import {arrivalFor} from './arrival.js';
import {NO_BURN_RANGE} from './drives.js';
import {createGame, stepGame} from './game.js';
import {engageLanding} from './landing.js';
import {SHIP_PRICES} from './market.js';
import {edgeDistance, edgeTrack, NO_BURN_EDGE, noBurnZone} from './noburn.js';
import {allCharted} from './populations.js';
import {voyage} from './reach.js';
import {STATIONS} from './stations.js';
import {nearestCharted, selectTarget, targetTrack} from './targets.js';
import {KM} from './units.js';

const FRAME = 1 / 60;

/**
 * A career started in a ship class at a home station, undocked, with raiders held off.
 * @param {import('../types.js').ShipClassId} shipClass
 * @param {'earth' | 'mars'} [home]
 */
function undocked(shipClass, home = 'earth') {
    const game = createGame();
    while (game.shipClass !== shipClass) {
        stepGame(game, noControls({cycleClass: true}), FRAME);
    }
    stepGame(game, noControls({start: home}), FRAME);
    game.combat.next = Infinity;
    stepGame(game, noControls({dock: true}), FRAME);
    game.overlay = null;
    return game;
}

/**
 * Puts the ship at rest relative to a body, this far above its surface.
 * @param {import('../types.js').Game} game
 * @param {string} name
 * @param {number} height
 */
function above(game, name, height) {
    const i = game.bodies.findIndex((b) => b.name === name);
    const s = game.states[i];
    game.ship.position = s.position.map((x, k) => x + (k === 0 ? game.bodies[i].radius + height : 0));
    game.ship.velocity = [...s.velocity];
}

test('the torch refuses to burn inside the no-burn zone; other classes burn', async (t) => {
    /** @type {[string, import('../types.js').ShipClassId, number, boolean][]} */
    const cases = [
        ['torch beside the Yard', 'torch', 0, false],
        ['torch 900 km from the Yard', 'torch', 900 * KM, false],
        ['torch 1,100 km from the Yard', 'torch', 1_100 * KM, true],
        ['tug beside the Yard', 'tug', 0, true],
        ['pulse freighter beside the Yard', 'pulse', 0, true],
    ];
    for (const [name, shipClass, offset, burns] of cases) {
        await t.test(name, () => {
            const game = undocked(shipClass);
            const p = [0, 0, 0];
            const v = [0, 0, 0];
            targetTrack(game, {kind: 'station', index: 0})(game.time, p, v);
            game.ship.position = p.map((x, k) => x + (k === 2 ? offset : 0));
            game.ship.velocity = v;
            stepGame(game, noControls({throttleFull: true}), FRAME);
            assert.equal(game.ship.throttle > 0, burns, `throttle ${game.ship.throttle}`);
            if (!burns) {
                stepGame(game, noControls(), FRAME);
                assert.ok(
                    game.notices.some((n) => n.text.startsWith('Drive locked')),
                    game.notices.map((n) => n.text).join(' / '),
                );
            }
        });
    }
});

test('what the zone protects: hubs, surfaces, and raiders only once they stop fighting', async (t) => {
    /** @type {[string, (g: import('../types.js').Game) => void, string | null][]} */
    const cases = [
        ['500 km above the Moon', (g) => above(g, 'Moon', 500 * KM), 'Moon'],
        ['1,200 km above the Moon', (g) => above(g, 'Moon', 1_200 * KM), null],
        ['50 km above Vesta', (g) => above(g, 'Vesta', 50 * KM), 'Vesta'],
        ['an attacking raider 20 km off', (g) => raider(g, 'hostile'), null],
        ['a hailing raider 20 km off', (g) => raider(g, 'hail'), null],
        ['a surrendered raider 20 km off', (g) => raider(g, 'surrendered'), 'the raider'],
    ];
    for (const [name, place, want] of cases) {
        await t.test(name, () => {
            const game = undocked('torch');
            place(game);
            assert.equal(noBurnZone(game)?.name ?? null, want);
        });
    }
});

/**
 * Puts the torch in deep space, between Earth and Mars, with a raider 20 km off in a stance.
 * @param {import('../types.js').Game} game
 * @param {import('../types.js').Raider['stance']} stance
 */
function raider(game, stance) {
    above(game, 'Sun', 1.3 * 1.496e11 - game.bodies[0].radius);
    game.combat.raider = {
        position: [20 * KM, 0, 0],
        velocity: [0, 0, 0],
        heading: [1, 0, 0],
        throttle: 0,
        deltaV: 1e6,
        stance,
        hull: 1,
        drive: 1,
        missiles: 0,
        slugs: 0,
        cooldown: 0,
        launch: 0,
        hailed: 0,
    };
}

test('edge points lie just outside the target zone, and outside the host zone', async (t) => {
    /** @type {[string, import('../types.js').TargetRef][]} */
    const cases = [
        ['Tsiolkovsky Yard, on a line', {kind: 'station', index: 0}],
        ['Hall Dock, on its orbit', {kind: 'station', index: 1}],
        ['Piazzi Port, raised above Ceres', {kind: 'station', index: 2}],
        ['Olbers Depot, on its orbit', {kind: 'station', index: 3}],
    ];
    for (const [name, ref] of cases) {
        await t.test(name, () => {
            const game = undocked('torch');
            for (const end of [1, -1]) {
                const e = [0, 0, 0];
                const p = [0, 0, 0];
                edgeTrack(game, ref, [end, 0, 0])(game.time, e, [0, 0, 0]);
                targetTrack(game, ref)(game.time, p, [0, 0, 0]);
                const d = Math.hypot(...e.map((x, k) => x - p[k]));
                assert.ok(Math.abs(d - edgeDistance(game, ref)) < KM, `${d} m from the hub`);
                const host = game.bodies.findIndex((b) => b.name === STATIONS[ref.index].host);
                const above = Math.hypot(...e.map((x, k) => x - game.states[host].position[k])) - game.bodies[host].radius;
                assert.ok(above > NO_BURN_RANGE, `${above} m above ${game.bodies[host].name}`);
            }
        });
    }
    assert.equal(NO_BURN_EDGE > NO_BURN_RANGE, true);
});

test('the torch lands only where RCS can hold it up', async (t) => {
    /** @type {[string, string, boolean][]} */
    const cases = [
        ['Eros', 'Eros', true],
        ['Phobos, a moon', 'Phobos', false],
        ['Vesta', 'Vesta', false],
        ['Ceres', 'Ceres', false],
    ];
    for (const [name, body, lands] of cases) {
        await t.test(name, () => {
            const game = undocked('torch');
            above(game, body, 2 * KM);
            engageLanding(game);
            assert.equal(game.autopilot.mode === 'landing', lands, game.autopilot.status);
        });
    }
});

test('the torch is the dear ship: 250,000,000 cr, and He-3 five times dearer away from the gas giants', () => {
    assert.equal(SHIP_PRICES.torch, 250_000_000);
    const cheap = Math.max(...STATIONS.filter((s) => s.host === 'Ganymede' || s.host === 'Titan').map((s) => s.helium));
    for (const station of STATIONS.filter((s) => s.host !== 'Ganymede' && s.host !== 'Titan')) {
        assert.ok(station.helium >= 4.5 * cheap, `${station.name}: ${station.helium}`);
    }
});

test('a torch is not offered surface work where it cannot land', () => {
    const game = undocked('torch');
    /** @param {string} body */
    const survey = (body) => voyage(game, game.ship, {kind: 'survey', client: 0, body, destination: null, mass: 0, ore: null, wreck: null});
    assert.equal(survey('Vesta').fits, false);
    assert.equal(survey('Ceres').fits, false);
    assert.equal(survey('Phobos').fits, false);
    assert.equal(survey(allCharted()[nearestCharted(game, 1)[0]].name).fits, true);
});

test('a torch just unbound from Mars and bound away from the Yard turns once, then burns, and never climbs again', () => {
    const game = undocked('torch', 'mars');
    const mars = game.bodies.findIndex((b) => b.name === 'Mars');
    const m = game.states[mars];
    const yard = [0, 0, 0];
    targetTrack(game, {kind: 'station', index: 0})(game.time, yard, [0, 0, 0]);
    const toward = yard.map((x, k) => x - m.position[k]);
    const u = toward.map((x) => x / Math.hypot(...toward));
    const across = [-u[1], u[0], 0].map((x) => x / Math.hypot(u[0], u[1]));
    const r = game.bodies[mars].radius + 20_000 * KM;
    const escapeSpeed = Math.sqrt((2 * game.bodies[mars].mu) / r);
    // Just over escape speed, heading away from the Yard: the cruise's burn takes the energy back below zero.
    game.ship.position = m.position.map((x, k) => x + across[k] * r);
    game.ship.velocity = m.velocity.map((x, k) => x - u[k] * escapeSpeed * 1.001);
    selectTarget(game, {kind: 'station', index: 0});
    stepGame(game, noControls({autopilot: true}), FRAME);
    /** @type {string[]} */
    const seen = [];
    for (let i = 0; i < 6000 && game.autopilot.mode === 'transfer'; i++) {
        stepGame(game, noControls({warpUp: i % 30 === 0}), FRAME);
        const word = game.autopilot.status.split(' ')[0];
        if (seen.at(-1) !== word) {
            seen.push(word);
        }
    }
    assert.ok(!seen.includes('Departing'), seen.join(', '));
});

test('a torch flies Hall Dock to Deimos and back to dock on one tank of RCS', () => {
    const game = undocked('torch', 'mars');
    /** @param {() => boolean} done */
    const fly = (done) => {
        for (let i = 0; i < 200_000 && !done() && !game.ship.crashed; i++) {
            stepGame(game, noControls({warpUp: i % 30 === 0}), 0.1);
        }
        assert.equal(game.ship.crashed, null, game.ship.crashed ?? '');
    };
    selectTarget(game, {kind: 'body', index: game.bodies.findIndex((b) => b.name === 'Deimos')});
    stepGame(game, noControls({autopilot: true}), FRAME);
    fly(() => game.autopilot.mode !== 'transfer');
    assert.equal(game.autopilot.mode, 'holding', game.autopilot.status);
    // Holding: the first press hands the ship back, the second engages on the new target.
    selectTarget(game, {kind: 'station', index: 1});
    stepGame(game, noControls({autopilot: true}), FRAME);
    stepGame(game, noControls({autopilot: true}), FRAME);
    fly(() => game.autopilot.mode !== 'transfer');
    assert.equal(game.autopilot.mode, 'holding', game.autopilot.status);
    stepGame(game, noControls({dock: true}), FRAME);
    assert.equal(game.ship.docked, 1);
    assert.ok(game.ship.rcsGas > 0.05 * 70_000, `${game.ship.rcsGas} kg of RCS left`);
});

test('the torch declines to hold by Phobos, whose L-points lie a few kilometres above the ground', () => {
    const game = undocked('torch', 'mars');
    selectTarget(game, {kind: 'body', index: game.bodies.findIndex((b) => b.name === 'Phobos')});
    stepGame(game, noControls({autopilot: true}), FRAME);
    assert.equal(game.autopilot.mode, 'off');
    assert.match(game.autopilot.status, /cannot hold by Phobos/);
});

test('on the 2x plan from Hall Dock, a torch handed over far out by the Yard still stops at the edge and holds', () => {
    const game = undocked('torch', 'mars');
    selectTarget(game, {kind: 'station', index: 0});
    game.autopilot.stretch = 2;
    stepGame(game, noControls({autopilot: true}), FRAME);
    for (let i = 0; i < 200_000 && game.autopilot.mode === 'transfer' && !game.ship.crashed; i++) {
        stepGame(game, noControls({warpUp: i % 30 === 0}), 0.1);
    }
    assert.equal(game.ship.crashed, null, game.ship.crashed ?? '');
    assert.equal(game.autopilot.mode, 'holding', game.autopilot.status);
    assert.ok(game.ship.rcsGas > 0.1 * 70_000, `${game.ship.rcsGas} kg of RCS left`);
});

test('from the Yard on the 2x plan a torch reaches Marius Station by Jupiter and holds, its radiators deployed on the way', () => {
    const game = undocked('torch');
    selectTarget(game, {kind: 'station', index: STATIONS.findIndex((s) => s.name === 'Marius Station')});
    game.autopilot.stretch = 2;
    stepGame(game, noControls({autopilot: true}), FRAME);
    for (let i = 0; i < 300_000 && game.autopilot.mode === 'transfer' && !game.ship.crashed; i++) {
        stepGame(game, noControls({warpUp: i % 30 === 0}), 0.1);
    }
    assert.equal(game.ship.crashed, null, game.ship.crashed ?? '');
    assert.equal(game.autopilot.mode, 'holding', game.autopilot.status);
    assert.ok(game.ship.radiators, 'the autopilot deployed the radiators');
});

test('a torch parks clear of every station zone about the body it orbits', async (t) => {
    /** @type {[string, string][]} */
    const cases = [
        ['Vesta, past Olbers Depot', 'Vesta'],
        ['Ceres, past Piazzi Port', 'Ceres'],
        ['Ganymede, past Marius Station', 'Ganymede'],
        ['Titan, past Huygens Landing', 'Titan'],
    ];
    for (const [name, body] of cases) {
        await t.test(name, () => {
            const game = undocked('torch');
            const ref = {kind: /** @type {const} */ ('body'), index: game.bodies.findIndex((b) => b.name === body)};
            game.target = ref;
            const parking = arrivalFor(game, ref, game.autopilot.accel).standoff;
            assert.ok(parking > game.bodies[ref.index].radius + NO_BURN_RANGE, `${parking} m`);
            for (const station of STATIONS.filter((s) => s.host === body)) {
                assert.ok(Math.abs(parking - station.radius) >= NO_BURN_EDGE, `${parking} m against ${station.name}`);
            }
        });
    }
});
