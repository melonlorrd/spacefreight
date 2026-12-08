import assert from 'node:assert/strict';
import {test} from 'node:test';

import {noControls} from '../testing.js';
import {updateStates} from './ephemeris.js';
import {flybyFloor, flybyTurn, poweredFlyby} from './flyby.js';
import {createGame, stepGame} from './game.js';
import {targetPanels} from './hudpanels.js';
import {propagate} from './kepler.js';
import {buildSave, restoreGame} from './save.js';
import {deltaV} from './ship.js';
import {STATIONS} from './stations.js';
import {selectTarget} from './targets.js';

/** Earth's GM, m³/s² (IAU 2015 nominal). */
const MU = 3.986004418e14;

test('an unpowered pass turns v∞ by the closed-form angle and keeps its energy about the planet', async (t) => {
    const rows = [
        ['a close, slow pass', 7_000_000, 3_000],
        ['a close, fast pass', 7_000_000, 12_000],
        ['a wide pass', 50_000_000, 5_000],
    ];
    for (const [name, rp, vinf] of rows) {
        await t.test(/** @type {string} */ (name), () => {
            const r = [/** @type {number} */ (rp), 0, 0];
            const v = [0, Math.sqrt(/** @type {number} */ (vinf) ** 2 + (2 * MU) / /** @type {number} */ (rp)), 0];
            const far = 2e7;
            const before = [
                [0, 0, 0],
                [0, 0, 0],
            ];
            const after = [
                [0, 0, 0],
                [0, 0, 0],
            ];
            propagate(r, v, -far, MU, before[0], before[1]);
            propagate(r, v, far, MU, after[0], after[1]);
            for (const [p, w] of [before, after]) {
                const energy = Math.hypot(...w) ** 2 - (2 * MU) / Math.hypot(...p);
                assert.ok(Math.abs(energy - /** @type {number} */ (vinf) ** 2) < 1e-6 * /** @type {number} */ (vinf) ** 2, `${energy}`);
            }
            const cos = before[1].reduce((s, x, k) => s + x * after[1][k], 0) / (Math.hypot(...before[1]) * Math.hypot(...after[1]));
            const want = flybyTurn(/** @type {number} */ (vinf), /** @type {number} */ (vinf), /** @type {number} */ (rp), MU);
            // Far out but not at infinity, the path is still bending a little: about b/r, under a thousandth here.
            assert.ok(Math.abs(Math.acos(cos) - want) < 2e-3, `turned ${Math.acos(cos)}, want ${want}`);
        });
    }
});

test('the flyby finds the periapsis that turns v∞,in onto v∞,out, and costs what the closed forms say', async (t) => {
    const floor = 7_000_000;
    const turned = (/** @type {number} */ speed, /** @type {number} */ angle) => [speed * Math.cos(angle), speed * Math.sin(angle), 0];
    const rows = [
        // [name, |v∞,in|, |v∞,out|, turn, wantFree]: a pass with equal speeds that the planet can turn costs nothing.
        ['unpowered', 5_000, 5_000, 0.6, true],
        ['powered: the speeds differ', 5_000, 6_000, 0.6, false],
        ['too sharp a turn for the lowest pass', 9_000, 9_000, 2.5, false],
    ];
    for (const [name, a, b, angle, free] of rows) {
        await t.test(/** @type {string} */ (name), () => {
            const pass = poweredFlyby(
                turned(/** @type {number} */ (a), 0),
                turned(/** @type {number} */ (b), /** @type {number} */ (angle)),
                MU,
                floor,
            );
            const most = flybyTurn(/** @type {number} */ (a), /** @type {number} */ (b), floor, MU);
            const burn = Math.abs(
                Math.sqrt(/** @type {number} */ (b) ** 2 + (2 * MU) / pass.rp) -
                    Math.sqrt(/** @type {number} */ (a) ** 2 + (2 * MU) / pass.rp),
            );
            if (/** @type {number} */ (angle) <= most) {
                assert.ok(pass.rp >= floor);
                assert.ok(
                    Math.abs(flybyTurn(/** @type {number} */ (a), /** @type {number} */ (b), pass.rp, MU) - /** @type {number} */ (angle)) <
                        1e-9,
                );
                assert.ok(Math.abs(pass.deltaV - burn) < 1e-6);
            } else {
                assert.equal(pass.rp, floor);
                const rest = 2 * /** @type {number} */ (b) * Math.sin(/** @type {number} */ (angle - most) / 2);
                assert.ok(Math.abs(pass.deltaV - (burn + rest)) < 1e-6);
            }
            assert.equal(pass.deltaV < 1e-6, free);
        });
    }
});

/**
 * A career at a home, in a class, undocked, with an economy plan engaged to a body.
 * @param {'earth' | 'mars'} home
 * @param {import('../types.js').ShipClassId} classId
 * @param {string} target
 */
function economyTo(home, classId, target) {
    const game = createGame();
    for (let i = 0; i < 5 && game.shipClass !== classId; i++) {
        stepGame(game, noControls({cycleClass: true}), 1 / 60);
    }
    stepGame(game, noControls({start: home}), 1 / 60);
    game.combat.next = Infinity;
    stepGame(game, noControls({dock: true}), 1 / 60);
    game.overlay = null;
    selectTarget(game, {kind: 'body', index: game.bodies.findIndex((b) => b.name === target)});
    game.autopilot.stretch = 0;
    stepGame(game, noControls({autopilot: true}), 1 / 60);
    return game;
}

/**
 * Flies the transfer to its end with warp stepped up, noting the closest pass by the flyby planet.
 * @param {import('../types.js').Game} game
 */
function flyOut(game) {
    const start = deltaV(game.ship);
    const flyby = game.autopilot.flyby ? {...game.autopilot.flyby} : null;
    let closest = {distance: Infinity, time: 0};
    for (let i = 0; i < 400_000 && game.autopilot.mode === 'transfer' && !game.ship.crashed; i++) {
        stepGame(game, noControls({warpUp: i % 30 === 0}), 0.1);
        if (flyby) {
            const d = Math.hypot(...game.ship.position.map((x, k) => x - game.states[flyby.body].position[k]));
            if (d < closest.distance) {
                closest = {distance: d, time: game.time};
            }
        }
    }
    return {used: start - deltaV(game.ship), flyby, closest};
}

test('the economy search is spread over frames, and the plan waits for it', () => {
    const game = economyTo('earth', 'freighter', 'Ceres');
    let frames = 0;
    while (game.autopilot.status.startsWith('Planning') && frames < 1000) {
        assert.equal(game.ship.throttle, 0);
        stepGame(game, noControls(), 1 / 60);
        frames++;
    }
    // About 5,000 Lambert solutions at 128 a frame (under 2 ms, measured).
    assert.ok(frames > 20 && frames < 100, `${frames} frames`);
});

test('the fusion freighter flies to Ceres by Mercury for less Δv than direct, and settles in orbit', () => {
    const game = economyTo('earth', 'freighter', 'Ceres');
    const life = game.ship.lifeSupport;
    for (let i = 0; i < 200 && !game.autopilot.flyby; i++) {
        stepGame(game, noControls(), 1 / 60);
    }
    const mercury = game.bodies.findIndex((b) => b.name === 'Mercury');
    assert.equal(game.autopilot.flyby?.body, mercury);
    assert.ok(
        targetPanels(game).some(
            (panel) => panel.title === 'AUTOPILOT' && panel.rows.some((row) => 'label' in row && row.label === 'FLYBY'),
        ),
        'the autopilot panel names the flyby',
    );
    const flown = flyOut(game);
    assert.equal(game.ship.crashed, null, game.ship.crashed ?? '');
    assert.equal(game.autopilot.mode, 'arrived', game.autopilot.status);
    assert.ok(game.ship.lifeSupport > 0.05 * life);
    // The pass is at the planned periapsis, the lowest allowed here, at the planned time.
    const floor = flybyFloor(game, mercury);
    assert.ok(flown.closest.distance > 0.99 * floor && flown.closest.distance < 1.05 * floor, `${flown.closest.distance}`);
    assert.ok(Math.abs(flown.closest.time - /** @type {{time: number}} */ (flown.flyby).time) < 3600);
    // The same trip with no search to find the flyby (as after a save made mid-search) flies direct.
    const direct = economyTo('earth', 'freighter', 'Ceres');
    direct.autopilot = {...direct.autopilot};
    const straight = flyOut(direct);
    assert.equal(straight.flyby, null);
    assert.equal(direct.autopilot.mode, 'arrived', direct.autopilot.status);
    assert.ok(flown.used < 0.75 * straight.used, `${flown.used} by Mercury, ${straight.used} direct`);
});

test('an economy plan the ship cannot afford is refused with the reason', () => {
    const game = economyTo('earth', 'pulse', 'Mars');
    for (let i = 0; i < 200 && game.autopilot.mode === 'transfer'; i++) {
        stepGame(game, noControls(), 1 / 60);
    }
    assert.equal(game.autopilot.mode, 'off');
    assert.match(game.autopilot.status, /Not enough Δv for the economy plan: it needs about [\d.]+ km\/s/);
});

test('a save keeps the flyby plan, and a malformed one is refused', () => {
    const game = economyTo('earth', 'freighter', 'Ceres');
    for (let i = 0; i < 200 && !game.autopilot.flyby; i++) {
        stepGame(game, noControls(), 1 / 60);
    }
    const save = buildSave(game);
    assert.deepEqual(restoreGame(save).autopilot.flyby, game.autopilot.flyby);
    assert.throws(
        () => restoreGame({...save, autopilot: {...save.autopilot, flyby: {body: 0, time: 1, passed: false}}}),
        /malformed flyby/,
    );
});

test('a refused economy plan says when the next window opens, and on that date the plan is flown', () => {
    const atYard = () => {
        const game = createGame();
        for (let i = 0; i < 5 && game.shipClass !== 'clipper'; i++) {
            stepGame(game, noControls({cycleClass: true}), 1 / 60);
        }
        stepGame(game, noControls({start: 'earth'}), 1 / 60);
        game.combat.next = Infinity;
        stepGame(game, noControls({dock: true}), 1 / 60);
        game.overlay = null;
        selectTarget(game, {kind: 'station', index: STATIONS.findIndex((s) => s.name === 'Hall Dock')});
        game.autopilot.stretch = 0;
        return game;
    };
    const game = atYard();
    stepGame(game, noControls({autopilot: true}), 1 / 60);
    for (let i = 0; i < 400 && !/opens in|no window/.test(game.autopilot.status); i++) {
        stepGame(game, noControls(), 1 / 60);
    }
    const days = Number(game.autopilot.status.match(/opens in about (\d+) days/)?.[1]);
    assert.ok(days > 0 && days < 780, game.autopilot.status);
    // Waiting docked till then, the same plan is flown.
    const later = atYard();
    later.time += days * 86_400;
    later.states = updateStates(later.bodies, later.time, later.states);
    later.ship.docked = null;
    stepGame(later, noControls({dock: true}), 1 / 60);
    stepGame(later, noControls({autopilot: true}), 1 / 60);
    for (let i = 0; i < 200 && later.autopilot.status.startsWith('Planning'); i++) {
        stepGame(later, noControls(), 1 / 60);
    }
    assert.equal(later.autopilot.mode, 'transfer', later.autopilot.status);
});
