import assert from 'node:assert/strict';
import {test} from 'node:test';

import {noControls} from '../testing.js';
import {answerHail, BOUNTY, fireCoilgun, fireMissile, leadPoint, spawnRaider, stepCombat, sweptMiss} from './combat.js';
import {createGame, stepGame} from './game.js';
import {between} from './math/quat.js';
import {AU} from './units.js';

/** A career with the ship out in the Belt, far from any station, coasting. */
function outInTheBelt() {
    const game = createGame();
    game.shipClass = 'torch';
    stepGame(game, noControls({start: 'earth'}), 1 / 60);
    game.overlay = null;
    game.ship.docked = null;
    game.ship.position = [2.8 * AU, 0, 0];
    game.ship.velocity = [0, 17_800, 0];
    game.combat.next = Infinity;
    return game;
}

/**
 * Steps the fight only, dt at a time, until done says so or the time runs out. Returns the seconds taken.
 * @param {import('../types.js').Game} game
 * @param {number} seconds
 * @param {() => boolean} done
 * @param {number} [dt]
 */
function fight(game, seconds, done, dt = 0.5) {
    let t = 0;
    while (t < seconds && !done()) {
        stepCombat(game, dt);
        game.time += dt;
        t += dt;
    }
    return t;
}

test('swept miss: the closest two straight paths come in a step', async (t) => {
    const cases = [
        ['head on through', [-100, 0, 0], [100, 0, 0], [0, 0, 0], [0, 0, 0], 0],
        ['passing 5 m off', [-100, 5, 0], [100, 5, 0], [0, 0, 0], [0, 0, 0], 5],
        ['short of it', [-100, 0, 0], [-50, 0, 0], [0, 0, 0], [0, 0, 0], 50],
        ['both moving, crossing', [-10, 0, 0], [10, 0, 0], [0, -10, 0], [0, 10, 0], 0],
    ];
    for (const [name, a0, a1, b0, b1, want] of cases) {
        await t.test(String(name), () => {
            assert.ok(
                Math.abs(
                    sweptMiss(/** @type {any} */ (a0), /** @type {any} */ (a1), /** @type {any} */ (b0), /** @type {any} */ (b1)) -
                        Number(want),
                ) < 1e-9,
            );
        });
    }
});

test('a missile catches a coasting raider; one chasing a faster ship burns dry and drifts', () => {
    const game = outInTheBelt();
    spawnRaider(game, 1_500_000);
    const raider = /** @type {import('../types.js').Raider} */ (game.combat.raider);
    raider.stance = 'surrendered';
    raider.hull = 1;
    raider.drive = 1;
    raider.velocity = [300, -200, 100];
    fireMissile(game);
    fight(game, 600, () => game.combat.missiles.length === 0);
    assert.equal(game.combat.missiles.length, 0, 'the missile is spent');
    assert.ok(raider.hull < 1 || raider.drive < 1, 'and it hit');
    // A target running at 20 km/s: more than a missile's whole Δv.
    raider.velocity = raider.position.map((x) => (x / Math.hypot(...raider.position)) * 20_000);
    fireMissile(game);
    fight(game, 120, () => false);
    assert.equal(game.combat.missiles[0]?.deltaV, 0, 'burned dry chasing');
});

test('defence guns shoot down some incoming missiles; with no rounds, they all get through', () => {
    const shotDown = (/** @type {number} */ rounds) => {
        let down = 0;
        for (let i = 0; i < 20; i++) {
            const game = outInTheBelt();
            game.rng = 1000 + i;
            spawnRaider(game, 400_000);
            const raider = /** @type {import('../types.js').Raider} */ (game.combat.raider);
            raider.stance = 'surrendered';
            game.ship.weapons.rounds = rounds;
            game.combat.missiles.push({
                owner: 'raider',
                position: [...raider.position],
                velocity: raider.position.map((x) => (-x / 400_000) * 3000),
                deltaV: 12_000,
            });
            const hull = game.ship.condition.hull + game.ship.condition.drive + game.ship.condition.radiators;
            fight(game, 400, () => game.combat.missiles.length === 0);
            if (game.ship.condition.hull + game.ship.condition.drive + game.ship.condition.radiators === hull) {
                down++;
            }
        }
        return down;
    };
    const armed = shotDown(6000);
    assert.ok(armed >= 2 && armed <= 19, `${armed} of 20 shot down with the guns`);
    assert.equal(shotDown(0), 0, 'none without rounds');
});

test('a raider closes, hails, and leaves when paid off; refusing or burning makes it attack', async (t) => {
    await t.test('closes and hails', () => {
        const game = outInTheBelt();
        spawnRaider(game, 50_000_000);
        const seconds = fight(game, 6 * 3600, () => game.combat.raider?.stance === 'hail', 2);
        assert.equal(game.combat.raider?.stance, 'hail', `still ${game.combat.raider?.stance} after ${seconds} s`);
        assert.equal(game.overlay, 'hail');
        assert.ok(Math.hypot(...(game.combat.raider?.position ?? [0, 0, 0])) < 30_000);
    });
    const hailing = () => {
        const game = outInTheBelt();
        spawnRaider(game, 20_000);
        const raider = /** @type {import('../types.js').Raider} */ (game.combat.raider);
        raider.stance = 'hail';
        raider.hailed = 120;
        return game;
    };
    await t.test('comply: the hold goes, the raider goes', () => {
        const game = hailing();
        game.ship.cargo.water = 5000;
        game.ship.cargoMass = 5000;
        answerHail(game, 1);
        assert.equal(game.ship.cargo.water, 0);
        assert.equal(game.combat.raider?.stance, 'leaving');
    });
    await t.test('pay: a fifth of the credits', () => {
        const game = hailing();
        const credits = game.career.credits;
        answerHail(game, 2);
        assert.equal(game.career.credits, credits - Math.floor(credits / 5));
    });
    await t.test('refuse, or burn away: hostile', () => {
        const refused = hailing();
        answerHail(refused, 3);
        assert.equal(refused.combat.raider?.stance, 'hostile');
        const ran = hailing();
        ran.ship.throttle = 0.5;
        stepCombat(ran, 0.5);
        assert.equal(ran.combat.raider?.stance, 'hostile');
    });
});

test('no raiders while exploring, or near a station', () => {
    const exploring = outInTheBelt();
    exploring.career.mode = 'explore';
    exploring.combat.next = 0;
    for (let day = 0; day < 200; day++) {
        stepCombat(exploring, 1);
        exploring.combat.next = 0;
    }
    assert.equal(exploring.combat.raider, null);
    const docked = createGame();
    docked.shipClass = 'torch';
    stepGame(docked, noControls({start: 'earth'}), 1 / 60);
    docked.ship.docked = null;
    for (let day = 0; day < 200; day++) {
        docked.combat.next = 0;
        stepCombat(docked, 1);
    }
    assert.equal(docked.combat.raider, null, 'not at Earth');
});

test('a fight with coilgun and missiles ends with the raider surrendering or destroyed, and a bounty', () => {
    const game = outInTheBelt();
    spawnRaider(game, 150_000);
    const raider = /** @type {import('../types.js').Raider} */ (game.combat.raider);
    raider.stance = 'hostile';
    const credits = game.career.credits;
    let t = 0;
    while (t < 1800 && !['surrendered', 'destroyed'].includes(raider.stance) && !game.ship.crashed) {
        // Point at the lead and shoot whenever the coilgun is ready; a missile now and then.
        const lead = leadPoint(game);
        if (lead) {
            game.ship.attitude = between(
                [0, 0, 1],
                lead.map((x) => x / Math.hypot(...lead)),
            );
        }
        fireCoilgun(game);
        if (t % 60 === 0) {
            fireMissile(game);
        }
        stepCombat(game, 0.5);
        game.time += 0.5;
        t += 0.5;
    }
    assert.ok(
        ['surrendered', 'destroyed'].includes(raider.stance),
        `raider ${raider.stance}, hull ${raider.hull}, drive ${raider.drive}; ship ${game.ship.crashed}`,
    );
    assert.equal(game.career.credits, credits + BOUNTY);
});
