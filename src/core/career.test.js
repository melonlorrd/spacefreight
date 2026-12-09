import assert from 'node:assert/strict';
import {test} from 'node:test';

import {noControls, orbiting} from '../testing.js';
import {alarms} from './alarms.js';
import {LEASE_PAYMENT, START_CREDITS} from './career.js';
import {postOffers} from './contracts.js';
import {createGame, stepGame} from './game.js';
import {nextStep, STEPS} from './guide.js';
import {priceOf, UPGRADES, voyageCost} from './market.js';
import {between} from './math/quat.js';
import {voyage} from './reach.js';
import {claimJumped, foulFuel} from './rivals.js';
import {buildSave, restoreGame} from './save.js';
import {shapeModel} from './shapes.js';
import {createShip, deltaV} from './ship.js';
import {STATIONS, stationState} from './stations.js';
import {targetList} from './targets.js';
import {SECONDS_PER_DAY} from './units.js';
import {makeWreck, wreckState} from './wrecks.js';

const FRAME = 1 / 60;

/**
 * A career at Earth with its ship docked at Tsiolkovsky Yard: a torch, unless another class is given.
 * @param {import('../types.js').ShipClassId} [shipClass]
 */
function docked(shipClass = 'torch') {
    const game = createGame();
    game.shipClass = shipClass;
    stepGame(game, noControls({start: 'earth'}), FRAME);
    stepGame(game, noControls(), FRAME);
    return game;
}

/**
 * Steps a frame with one control.
 * @param {import('../types.js').Game} game
 * @param {Partial<import('../types.js').Controls>} controls
 */
function press(game, controls) {
    stepGame(game, noControls(controls), FRAME);
}

test('offers arrive after light-time and can be accepted', () => {
    const game = docked('freighter');
    const far = game.career.offers.filter((o) => o.arrives > game.time);
    assert.ok(far.length > 0, 'offers from the outer stations are still on their way');
    const heard = game.career.offers.filter((o) => o.arrives <= game.time).length;
    press(game, {digit: 1});
    assert.equal(game.career.contracts.length, 1);
    assert.equal(game.career.offers.filter((o) => o.arrives <= game.time).length, heard - 1);
});

test('repairing a sound ship says there is nothing to repair, and charges nothing', () => {
    const game = docked();
    game.overlay = 'market';
    const credits = game.career.credits;
    press(game, {digit: 3});
    assert.ok([...game.notices.map((n) => n.text), ...game.events].includes('Nothing needs repair'));
    assert.equal(game.career.credits, credits);
});

test('the lease is paid monthly, and a missed payment costs a fee and points', () => {
    const game = docked();
    game.career.nextPayment = game.time;
    press(game, {});
    assert.equal(game.career.credits, START_CREDITS - LEASE_PAYMENT);
    game.career.credits = 0;
    const debt = game.career.debt;
    game.career.nextPayment = game.time;
    press(game, {});
    assert.ok(game.career.debt > debt, 'late fee added');
    assert.ok(game.career.points < 0, 'points lost');
});

test('prices drift within bounds and fall when a station is flooded', () => {
    const game = docked();
    const before = priceOf(game, 2, 'water');
    game.time += 400 * SECONDS_PER_DAY;
    press(game, {});
    for (const row of game.career.market.drift) {
        for (const x of row) {
            assert.ok(x >= 0.7 && x <= 1.4, `drift ${x}`);
        }
    }
    game.career.market.glut[2][0] = 500;
    assert.ok(priceOf(game, 2, 'water') < before * 1.4 * 0.6, 'a 500 t glut about halves the price');
});

test('the whole loop: contract, land, sample, drill, deliver, get paid, upgrade, save and reload', () => {
    const game = docked();
    game.overlay = null;
    game.career.offers = [];
    game.career.nextOffers = game.time + 1e9;
    // A contract for 1 t of water from Ryugu to Tsiolkovsky Yard, and a survey of it.
    const common = {rush: false, client: 0, body: 'Ryugu', destination: null, offered: game.time, arrives: game.time, loaded: false};
    game.career.contracts.push(
        {
            ...common,
            id: 1,
            kind: 'extract',
            ore: 'water',
            mass: 1000,
            pay: 2_000_000,
            points: 60,
            deadline: game.time + 90 * SECONDS_PER_DAY,
        },
        {...common, id: 2, kind: 'survey', ore: null, mass: 0, pay: 500_000, points: 40, deadline: game.time + 90 * SECONDS_PER_DAY},
    );
    // Put the ship 1 km over Ryugu and let the autoland set it down.
    orbiting(game);
    const index = game.bodies.findIndex((b) => b.name === 'Ryugu');
    const state = game.states[index];
    const up = [state.axes[0], state.axes[1], state.axes[2]];
    const r = shapeModel(/** @type {any} */ (game.bodies[index].look.shape)).radiusAt([1, 0, 0]);
    game.ship.position = state.position.map((p, k) => p + up[k] * (r + 1000));
    game.ship.velocity = [...state.velocity];
    game.ship.attitude = between([0, 0, 1], up);
    press(game, {land: true});
    for (let i = 0; i < 20_000 && !game.ship.landed && !game.ship.crashed; i++) {
        stepGame(game, noControls({warpUp: i % 30 === 0}), 0.1);
    }
    assert.ok(game.ship.landed, game.ship.crashed ?? game.autopilot.status);
    press(game, {mine: true});
    assert.equal(game.career.mining.sample, null, 'no sample without anchors');
    press(game, {anchor: true});
    assert.ok(game.ship.anchored);
    const points0 = game.career.points;
    press(game, {mine: true});
    assert.ok(game.career.mining.sample, 'core sample taken');
    const said = [...game.notices.map((n) => n.text), ...game.events];
    const sampled = said.findIndex((t) => t.startsWith('Core sample'));
    const completed = said.findIndex((t) => t.startsWith('Contract complete'));
    assert.ok(sampled >= 0 && completed > sampled, `in the order they happened: ${said.join(' | ')}`);
    assert.equal(game.career.contracts.length, 1, 'the survey is done');
    assert.ok(game.career.points > points0);
    press(game, {mine: true});
    assert.ok(game.career.mining.drilling);
    for (let i = 0; i < 2000 && game.ship.cargo.water < 1000; i++) {
        stepGame(game, noControls({warpUp: i % 20 === 0}), 0.1);
    }
    assert.ok(game.ship.cargo.water >= 1000, `water ${game.ship.cargo.water} kg`);
    assert.ok(game.ship.condition.rig < 1, 'the rig wears');
    // Fly home by fiat (the transfer is tested elsewhere) and dock: the contract pays out.
    press(game, {mine: true, anchor: true});
    game.ship.landed = null;
    const p = [0, 0, 0];
    const v = [0, 0, 0];
    stationState(game.bodies, game.states, STATIONS[0], game.time, p, v);
    game.ship.position = p.map((x) => x + 400);
    game.ship.velocity = v;
    const credits = game.career.credits;
    press(game, {dock: true});
    assert.equal(game.ship.docked, 0);
    assert.equal(game.career.contracts.length, 0, 'extract delivered');
    assert.ok(game.career.credits >= credits + 2_000_000, `paid: ${game.career.credits - credits}`);
    // Spend some of it.
    const thrust = game.ship.thrust;
    press(game, {digit: 4});
    press(game, {digit: 1});
    assert.ok(game.ship.thrust > thrust, 'drive upgrade fitted');
    assert.ok(game.ship.upgrades.includes(UPGRADES[0].id));
    // Save, reload, and get the same career back.
    const doc = JSON.parse(JSON.stringify(buildSave(game)));
    const restored = restoreGame(doc);
    assert.deepEqual(restored.career, game.career);
    assert.deepEqual(restored.ship, game.ship);
    assert.equal(restored.time, game.time);
    stepGame(restored, noControls(), FRAME);
    assert.equal(restored.ship.docked, 0);
});

test('the guide ticks off steps as they happen, and alarms stay quiet when docked', () => {
    const game = docked();
    assert.deepEqual(alarms(game), []);
    press(game, {digit: 1});
    assert.ok(game.career.guide.done.includes(0), 'accepting a contract ticks the first step');
    press(game, {dock: true});
    assert.ok(game.career.guide.done.includes(1), 'undocking ticks the second');
    assert.equal(nextStep(game), STEPS[2].text, 'the hint names the next step');
    press(game, {help: true});
    assert.equal(game.overlay, 'help');
    press(game, {digit: 1});
    assert.equal(nextStep(game), null, 'the controls card hides it');
});

test('rescue and tow: come alongside, take the crew or the tow, deliver to the client', async (t) => {
    for (const kind of /** @type {const} */ (['rescue', 'tow'])) {
        await t.test(kind, () => {
            const game = docked();
            game.career.offers = [];
            game.career.nextOffers = game.time + 1e9;
            const wreck = makeWreck(game, 0, kind);
            const mass = kind === 'tow' ? wreck.mass : 0;
            const contract = {
                id: 99,
                kind,
                rush: false,
                client: 0,
                body: null,
                ore: null,
                mass,
                destination: null,
                pay: 1_000_000,
                points: 100,
                deadline: game.time + 5 * SECONDS_PER_DAY,
                offered: game.time,
                arrives: game.time,
                loaded: false,
                wreck,
            };
            game.career.contracts.push(contract);
            assert.ok(
                targetList(game).some((r) => r.kind === 'wreck' && r.index === 99),
                'the hulk is a target',
            );
            press(game, {dock: true});
            const p = [0, 0, 0];
            const v = [0, 0, 0];
            wreckState(game.bodies, game.states, wreck, game.time, p, v);
            game.ship.position = p.map((x) => x + 300);
            game.ship.velocity = v.map((x) => x + 5);
            press(game, {dock: true});
            assert.equal(contract.loaded, false, 'too fast to come alongside');
            game.ship.velocity = [...v];
            press(game, {dock: true});
            assert.ok(contract.loaded);
            assert.equal(game.ship.towMass, mass);
            assert.ok(!targetList(game).some((r) => r.kind === 'wreck'), 'no longer a target');
            stationState(game.bodies, game.states, STATIONS[0], game.time, p, v);
            game.ship.position = p.map((x) => x + 400);
            game.ship.velocity = [...v];
            const credits = game.career.credits;
            press(game, {dock: true});
            assert.equal(game.ship.docked, 0);
            assert.equal(game.career.contracts.length, 0, 'delivered');
            assert.equal(game.ship.towMass, 0);
            assert.ok(game.career.credits >= credits + 1_000_000);
        });
    }
});

test('a hulk in tow costs Δv', () => {
    const game = docked();
    const before = deltaV(game.ship);
    game.ship.towMass = 1_000_000;
    assert.ok(deltaV(game.ship) < before);
});

test('bad saves are rejected with a reason', async (t) => {
    const good = buildSave(docked());
    const cases = [
        ['not an object', null],
        ['wrong version', {...good, version: 99}],
        ['unknown mode', {...good, career: {...good.career, mode: 'sandbox'}}],
        ['no time', {...good, time: 'soon'}],
        ['unknown class', {...good, shipClass: 'yacht'}],
        ['fractional credits', {...good, career: {...good.career, credits: 1.5}}],
        ['broken position', {...good, ship: {...good.ship, position: [1, 2]}}],
        ['unknown body', {...good, loaded: 'Nowhere'}],
        ['no tow mass', {...good, ship: {...good.ship, towMass: undefined}}],
        ['no guide', {...good, career: {...good.career, guide: undefined}}],
    ];
    for (const [name, doc] of cases) {
        await t.test(String(name), () => assert.throws(() => restoreGame(doc)));
    }
    assert.doesNotThrow(() => restoreGame(good));
});

test('exploration: start anywhere, free berth, no penalty, a logbook, and saves that keep it', () => {
    const game = createGame();
    press(game, {digit: 4});
    assert.equal(game.menu, 'explore');
    press(game, {digit: 3});
    assert.ok(game.started);
    assert.equal(game.career.mode, 'explore');
    assert.equal(game.ship.docked, 2, 'docked at Piazzi Port, Ceres');
    assert.equal(game.overlay, 'market');
    press(game, {});
    assert.ok(game.career.visited.includes('Ceres'), 'Ceres is logged on arrival');
    game.ship.reactionMass = 0;
    press(game, {digit: 1});
    assert.equal(game.ship.reactionMass, game.ship.kit.reactionCapacity, 'free refuel');
    press(game, {digit: 2});
    assert.equal(game.ship.classId, 'tug', 'a different ship, free');
    const points = game.career.points;
    game.ship.docked = null;
    game.ship.crashed = 'Impact on Ceres';
    press(game, {});
    assert.equal(game.career.points, points, 'no penalty for a loss');
    press(game, {respawn: true});
    assert.equal(game.ship.docked, 2, 'back at the base station');
    const restored = restoreGame(JSON.parse(JSON.stringify(buildSave(game))));
    assert.equal(restored.career.mode, 'explore');
    assert.deepEqual(restored.career.visited, game.career.visited);
});

test('a version-1 save is upgraded step by step to the current version', () => {
    const doc = JSON.parse(JSON.stringify(buildSave(docked())));
    doc.version = 1;
    delete doc.career.mode;
    delete doc.career.base;
    delete doc.career.visited;
    delete doc.career.rivals;
    delete doc.ship.weapons;
    const game = restoreGame(doc);
    assert.equal(game.ship.weapons.missiles, 8, 'and through version 3: the torch gets its missiles');
    assert.equal(game.career.mode, 'career');
    assert.equal(game.career.base, 0);
    assert.deepEqual(game.career.visited, []);
    assert.equal(typeof game.career.rivals.next, 'number', 'and on through version 2: rivals start');
});

test('rivals take offers over time, jump some claims, and foul fuel only where you are disliked', () => {
    const game = docked();
    game.career.nextOffers = game.time + 1e9;
    const offers = game.career.offers.length;
    for (let day = 0; day < 14; day++) {
        game.time += 86_400;
        game.career.offers.forEach((o) => {
            o.arrives = Math.min(o.arrives, game.time);
            o.offered = game.time;
        });
        press(game, {});
    }
    assert.ok(game.career.offers.length < offers, `${game.career.offers.length} of ${offers} offers left after a fortnight`);
    assert.equal(claimJumped('Ryugu', 7), claimJumped('Ryugu', 7), 'the same site, the same answer');
    const jumped = Array.from({length: 200}, (_, i) => claimJumped('Ryugu', i)).filter(Boolean).length;
    assert.ok(jumped > 25 && jumped < 80, `${jumped} of 200 sites jumped`);
    game.career.reputation[0] = 1;
    game.ship.docked = 0;
    for (let i = 0; i < 50; i++) {
        assert.equal(foulFuel(game), null, 'no fouling where you are liked');
    }
    game.career.reputation[0] = -3;
    const fouled = Array.from({length: 200}, () => foulFuel(game)).filter(Boolean).length;
    assert.ok(fouled > 5 && fouled < 45, `${fouled} of 200 refuels fouled`);
});

test('every class finds work on its board that pays it and that the torch cannot fly, or flies at a loss', async (t) => {
    // [class, home]: the torch only needs work that pays it; the others need work the torch cannot take as well.
    const rows = [
        ['tug', 'mars'],
        ['clipper', 'mars'],
        ['freighter', 'mars'],
        ['pulse', 'earth'],
        ['torch', 'earth'],
    ];
    for (const [classId, home] of rows) {
        await t.test(classId, () => {
            const game = createGame();
            for (let i = 0; i < 5 && game.shipClass !== classId; i++) {
                press(game, {cycleClass: true});
            }
            press(game, {start: home});
            const torch = createShip(game.bodies, game.states, 0, 'torch');
            torch.docked = game.ship.docked;
            const profit = (/** @type {import('../types.js').Ship} */ ship, /** @type {import('../types.js').Contract} */ offer) => {
                const trip = voyage(game, ship, offer);
                return trip.fits ? offer.pay - voyageCost(ship, trip, offer.client) : null;
            };
            let found = null;
            for (let week = 0; week < 6 && !found; week++) {
                game.career.offers = [];
                game.career.nextOffers = game.time;
                postOffers(game, Infinity);
                found = game.career.offers.find((offer) => {
                    const mine = /** @type {number} */ (profit(game.ship, offer));
                    const theirs = profit(torch, offer);
                    return mine > 0 && (classId === 'torch' || theirs === null || theirs < 0);
                });
                game.time += 7 * SECONDS_PER_DAY;
            }
            assert.ok(found, `no such work for the ${classId}`);
        });
    }
});
