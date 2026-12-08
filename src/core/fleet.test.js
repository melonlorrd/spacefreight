import assert from 'node:assert/strict';
import {test} from 'node:test';

import {noControls} from '../testing.js';
import {SHIP_CLASSES} from './drives.js';
import {BERTH_FEE, stepFleet} from './fleet.js';
import {createGame, stepGame} from './game.js';
import {buildHud} from './hud.js';
import {SHIP_PRICES} from './market.js';
import {buildSave, restoreGame} from './save.js';
import {SECONDS_PER_DAY} from './units.js';

const FRAME = 1 / 60;

/**
 * A career at Earth, docked at Tsiolkovsky Yard with the lease paid, plenty of credits, and one ship bought.
 * @param {number} pick 1 tug, 2 fusion freighter, 3 torch
 */
function withFleet(pick) {
    const game = createGame();
    game.shipClass = 'torch';
    stepGame(game, noControls({start: 'earth'}), FRAME);
    game.career.debt = 0;
    game.career.credits = 400_000_000;
    game.overlay = 'market';
    game.page = 'main';
    press(game, {digit: 5});
    press(game, {digit: pick});
    game.page = 'main';
    return game;
}

/**
 * @param {import('../types.js').Game} game
 * @param {Partial<import('../types.js').Controls>} controls
 */
function press(game, controls) {
    stepGame(game, noControls(controls), FRAME);
}

/**
 * A haul from the Yard to Hall Dock, due in 200 days.
 * @param {import('../types.js').Game} game
 * @returns {import('../types.js').Contract}
 */
function haul(game) {
    return {
        id: 900,
        kind: 'haul',
        rush: false,
        client: 0,
        body: null,
        ore: null,
        mass: 40_000,
        destination: 1,
        pay: 1_000_000,
        points: 50,
        deadline: game.time + 200 * SECONDS_PER_DAY,
        offered: game.time,
        arrives: game.time,
        loaded: false,
        wreck: null,
    };
}

/**
 * Sends the first fleet ship on the first held contract from the fleet screen.
 * @param {import('../types.js').Game} game
 */
function send(game) {
    press(game, {digit: 7});
    press(game, {digit: 1});
    press(game, {digit: 2});
}

test('a ship bought at the Yard is berthed there, full, and pays berth fees daily; the pilot keeps their ship', () => {
    const game = withFleet(1);
    assert.equal(game.ship.classId, 'torch');
    assert.equal(game.career.fleet.length, 1);
    const [entry] = game.career.fleet;
    assert.equal(entry.ship.classId, 'tug');
    assert.equal(entry.berth, 0);
    assert.equal(entry.ship.reactionMass, entry.ship.kit.reactionCapacity);
    assert.equal(game.career.credits, 400_000_000 - SHIP_PRICES.tug);
    const credits = game.career.credits;
    game.time = game.career.berthDue + 2 * SECONDS_PER_DAY;
    stepFleet(game);
    assert.equal(game.career.credits, credits - 3 * BERTH_FEE, 'three days due');
});

test('a fleet ship sent on a contract completes it and is paid on schedule, then comes home and berths', () => {
    const game = withFleet(3);
    game.career.contracts.push(haul(game));
    send(game);
    const job = game.career.fleet[0].job;
    assert.ok(job, 'it left');
    assert.equal(game.career.contracts.length, 0, 'the contract went with it');
    assert.ok(job.done > game.time && job.done <= job.contract.deadline, 'scheduled within the deadline');
    const points = game.career.points;
    game.time = job.done - 1;
    stepFleet(game);
    assert.equal(game.career.points, points, 'not yet');
    game.time = job.done;
    stepFleet(game);
    assert.equal(game.career.points, points + 50, 'paid on schedule');
    assert.ok(game.events.some((e) => e.includes('Contract complete')));
    const back = job.arrivals[job.arrivals.length - 1];
    assert.ok(back > job.done, 'the way home takes time');
    game.time = back;
    stepFleet(game);
    assert.equal(game.career.fleet[0].job, null);
    assert.equal(game.career.fleet[0].berth, 0, 'berthed where it set out from');
});

test('a fleet ship whose schedule overruns the deadline fails the contract', () => {
    const game = withFleet(3);
    game.career.contracts.push(haul(game));
    send(game);
    const job = /** @type {import('../types.js').FleetJob} */ (game.career.fleet[0].job);
    job.contract.deadline = job.done - SECONDS_PER_DAY;
    const points = game.career.points;
    game.time = job.contract.deadline + 1;
    stepFleet(game);
    assert.ok(game.career.points < points, 'points lost');
    assert.ok(game.events.some((e) => e.includes('contract failed')));
});

test('a ship that cannot make a contract in time is not sent', () => {
    const game = withFleet(1);
    game.career.contracts.push(haul(game));
    send(game);
    assert.equal(game.career.fleet[0].job, null, 'a tug cannot haul to Mars');
    assert.equal(game.career.contracts.length, 1);
});

test('switching at a station: the pilot flies the berthed ship, and the one left behind stays berthed', () => {
    const game = withFleet(1);
    press(game, {digit: 7});
    press(game, {digit: 1});
    press(game, {digit: 1});
    assert.equal(game.ship.classId, 'tug');
    assert.equal(game.shipClass, 'tug');
    assert.equal(game.ship.docked, 0);
    assert.equal(game.career.fleet[0].ship.classId, 'torch');
    assert.equal(game.career.fleet[0].berth, 0);
});

test('losing the ship flown takes over a berthed fleet ship instead of a replacement', () => {
    const game = withFleet(1);
    game.overlay = null;
    game.ship.docked = null;
    game.ship.crashed = 'Impact on Earth';
    press(game, {});
    press(game, {respawn: true});
    assert.equal(game.ship.classId, 'tug');
    assert.equal(game.ship.docked, 0);
    assert.equal(game.career.fleet.length, 0);
});

test('a save round-trips a fleet, and a version-5 save migrates to an empty one', () => {
    const game = withFleet(3);
    game.career.contracts.push(haul(game));
    send(game);
    const restored = restoreGame(JSON.parse(JSON.stringify(buildSave(game))));
    assert.deepEqual(restored.career.fleet, game.career.fleet);
    assert.equal(restored.career.berthDue, game.career.berthDue);
    const old = JSON.parse(JSON.stringify(buildSave(game)));
    old.version = 5;
    delete old.career.fleet;
    delete old.career.berthDue;
    const migrated = restoreGame(old);
    assert.deepEqual(migrated.career.fleet, []);
    assert.equal(migrated.career.berthDue, old.time + SECONDS_PER_DAY);
    const broken = JSON.parse(JSON.stringify(buildSave(game)));
    broken.career.fleet[0].berth = 99;
    assert.throws(() => restoreGame(broken), /fleet/);
});

test('the fleet screens and the map read cleanly: a ship away, a ship berthed, a contract to send on', () => {
    const game = withFleet(3);
    game.career.contracts.push(haul(game));
    send(game);
    press(game, {digit: 0});
    press(game, {digit: 0});
    press(game, {digit: 5});
    press(game, {digit: 1});
    game.page = 'main';
    game.career.contracts.push({...haul(game), id: 901});
    const pages = [];
    press(game, {digit: 7});
    pages.push(JSON.stringify(buildHud(game).screen));
    press(game, {digit: 2});
    assert.equal(game.page, 'fleet-ship');
    pages.push(JSON.stringify(buildHud(game).screen));
    game.overlay = null;
    game.camera.view = 'map';
    const hud = buildHud(game);
    assert.ok(
        hud.paths.some((p) => p.kind === 'fleet'),
        'the job is drawn',
    );
    pages.push(JSON.stringify(hud.markers));
    for (const page of pages) {
        assert.doesNotMatch(page, /NaN|undefined|null cr|\[object Object\]/, page);
    }
    assert.match(pages[0], /FLEET/);
    assert.match(pages[0], /back 22/);
    assert.match(pages[1], /Fly this ship/);
});

test('a version-6 save refits a hauler as a fusion freighter and a runner as a pulse freighter, upgrades and all', () => {
    const game = withFleet(3);
    const old = JSON.parse(JSON.stringify(buildSave(game)));
    old.version = 6;
    old.shipClass = 'hauler';
    Object.assign(old.ship, {classId: 'hauler', exhaustVelocity: 40_000, thrust: 200, upgrades: ['pods', 'couch']});
    old.ship.kit.couch = 3;
    old.career.fleet[0].ship.classId = 'runner';
    const migrated = restoreGame(old);
    assert.equal(migrated.shipClass, 'freighter');
    assert.equal(migrated.ship.classId, 'freighter');
    assert.equal(migrated.ship.exhaustVelocity, SHIP_CLASSES.freighter.exhaustVelocity);
    assert.equal(migrated.ship.kit.cargoCapacity, SHIP_CLASSES.freighter.cargoCapacity * 1.5);
    assert.equal(migrated.ship.kit.couch, 3, 'each upgrade fitted once');
    assert.equal(migrated.career.fleet[0].ship.classId, 'pulse');
    assert.equal(migrated.career.fleet[0].ship.thrust, SHIP_CLASSES.pulse.thrust);
});
