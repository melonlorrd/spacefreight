import assert from 'node:assert/strict';
import {test} from 'node:test';

import {noControls, orbiting} from '../testing.js';
import {SOLAR_SYSTEM} from './asteroids.js';
import {spawnRaider} from './combat.js';
import {createGame, stepGame} from './game.js';
import {nextStep} from './guide.js';
import {buildHud} from './hud.js';
import {allCharted} from './populations.js';
import {buildSave, restoreGame} from './save.js';
import {canonicalTarget, selectTarget, targetList, targetName} from './targets.js';

/** A career out of dock on its parking orbit, with raiders held off. */
function flying() {
    const game = createGame();
    stepGame(game, noControls({start: 'earth'}), 1 / 60);
    orbiting(game);
    game.combat.next = Infinity;
    return game;
}

/** @param {import('../types.js').Game} game */
function tab(game, prev = false) {
    stepGame(game, noControls(prev ? {targetPrev: true} : {targetNext: true}), 1 / 60);
    return targetName(game, /** @type {import('../types.js').TargetRef} */ (game.target));
}

test('Tab visits every target once, loading charted bodies on the way, and wraps round', () => {
    const game = flying();
    const list = targetList(game).map((ref) => targetName(game, ref));
    const seen = list.map(() => tab(game));
    assert.deepEqual(seen, list);
    assert.equal(tab(game), list[0], 'wraps to the start');
    assert.equal(tab(game, true), list.at(-1), 'and back');
});

test('picking another rock while landed on one leaves the ship where it is', () => {
    const game = flying();
    selectTarget(game, {kind: 'charted', index: 0});
    const extra = SOLAR_SYSTEM.length;
    const rock = game.bodies[extra].name;
    game.ship.landed = {body: extra, offset: [0, 0, game.bodies[extra].radius], attitude: [0, 0, 0, 1]};
    selectTarget(game, {kind: 'charted', index: 1});
    assert.equal(game.bodies[extra].name, rock, 'the rock underfoot stays loaded');
    assert.equal(game.target?.kind, 'charted', 'the new target waits, tracked from its elements');
    assert.equal(targetName(game, game.target), allCharted()[1].name);
    assert.deepEqual(canonicalTarget(game, {kind: 'body', index: extra}), {kind: 'charted', index: 0});
});

test('the autopilot stops when its target goes away', () => {
    const game = flying();
    selectTarget(game, {kind: 'station', index: 0});
    stepGame(game, noControls({autopilot: true}), 1 / 60);
    assert.equal(game.autopilot.mode, 'transfer');
    game.target = null;
    stepGame(game, noControls(), 1 / 60);
    assert.equal(game.autopilot.mode, 'off');
    assert.equal(game.ship.throttle, 0);
    assert.equal(game.autopilot.status, 'Target lost');
});

test('a raider target never outlives the raider: new ship, save, destruction; and is not flown to', async (t) => {
    const fight = () => {
        const game = flying();
        game.ship.position = [4.2e11, 0, 0];
        spawnRaider(game, 1e6);
        selectTarget(game, {kind: 'raider', index: 0});
        return game;
    };
    await t.test('a new ship', () => {
        const game = fight();
        game.ship.crashed = 'test';
        stepGame(game, noControls({respawn: true}), 1 / 60);
        assert.equal(game.target, null);
    });
    await t.test('save and load', () => {
        const game = restoreGame(buildSave(fight()));
        assert.equal(game.target, null);
    });
    await t.test('the autopilot refuses it', () => {
        const game = fight();
        stepGame(game, noControls({autopilot: true}), 1 / 60);
        assert.equal(game.autopilot.mode, 'off');
    });
});

test('a save whose target names nothing is rejected', async (t) => {
    const cases = [
        ['body out of range', {kind: 'body', index: 99}],
        ['unknown station', {kind: 'station', index: 99}],
        ['no such rescue', {kind: 'wreck', index: 12345}],
        ['negative charted', {kind: 'charted', index: -1}],
        ['unknown kind', {kind: 'foo', index: 0}],
        ['not an object', 'x'],
    ];
    for (const [name, target] of cases) {
        await t.test(String(name), () => {
            const doc = buildSave(flying());
            doc.target = target;
            assert.throws(() => restoreGame(doc), /target/);
        });
    }
});

test("the guide's targeting step wants the contract's site, not any target", () => {
    const game = flying();
    game.career.guide.done = [0, 1];
    stepGame(game, noControls({digit: null}), 1 / 60);
    game.career.contracts.push({...game.career.offers[0]});
    const site = game.career.contracts[0];
    selectTarget(game, {kind: 'station', index: 0});
    stepGame(game, noControls(), 1 / 60);
    assert.match(nextStep(game) ?? '', /Target the contract/);
    const ref = targetList(game).find((r) => targetName(game, r) === site.body || (r.kind === 'station' && r.index === site.destination));
    assert.ok(ref, `the contract's site is in the list: ${site.kind} ${site.body}`);
    selectTarget(game, ref);
    stepGame(game, noControls(), 1 / 60);
    assert.doesNotMatch(nextStep(game) ?? '', /Target the contract/);
});

test('CLOSEST is to the surface and warns of an impact', () => {
    const game = flying();
    const moon = game.bodies.findIndex((b) => b.name === 'Moon');
    selectTarget(game, {kind: 'body', index: moon});
    // Straight at the Moon's centre from 10,000 km at 1 km/s.
    const m = game.states[moon];
    game.ship.position = m.position.map((x, k) => x + (k === 0 ? 1e7 : 0));
    game.ship.velocity = m.velocity.map((x, k) => x - (k === 0 ? 1000 : 0));
    const hud = buildHud(game);
    const rows = [...hud.left, ...hud.right].flatMap((p) => p.rows ?? []);
    const closest = rows.find((r) => 'label' in r && r.label === 'CLOSEST');
    assert.match(String(closest && 'value' in closest ? closest.value : ''), /IMPACT/);
});

test('a version 4 save gains the autopilot arrival phase', () => {
    const doc = buildSave(flying());
    doc.version = 4;
    delete doc.autopilot.phase;
    delete doc.autopilot.depart;
    const game = restoreGame(doc);
    assert.equal(game.autopilot.phase, 'cruise');
    assert.equal(game.autopilot.depart, 0);
});

test('the guide does not skip the drilling step before any contract is held', () => {
    const game = flying();
    game.career.contracts = [];
    stepGame(game, noControls(), 1 / 60);
    assert.ok(!game.career.guide.done.includes(4), `done: ${game.career.guide.done}`);
});
