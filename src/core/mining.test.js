import assert from 'node:assert/strict';
import {test} from 'node:test';

import {noControls} from '../testing.js';
import {postOffers} from './contracts.js';
import {createGame, stepGame} from './game.js';
import {refuel, refuelQuote} from './market.js';
import {BY_VALUE, compositionOf, dig, RIG_LIFE} from './mining.js';

/** @param {string} name */
function bodyOf(name) {
    const game = createGame();
    const body = game.bodies.find((b) => b.name === name);
    assert.ok(body, name);
    return {game, body};
}

test('the processor keeps the products given, up to the hold', async (t) => {
    // [name, body, products kept, want more water than nickel-iron]
    const rows = [
        ['by value, a stony rock fills with nickel-iron', 'Eros', BY_VALUE, false],
        ['only water kept, the hold takes water', 'Eros', ['water'], true],
    ];
    for (const [name, rock, order, wantWater] of rows) {
        await t.test(/** @type {string} */ (name), () => {
            const {game, body} = bodyOf(/** @type {string} */ (rock));
            const ship = game.ship;
            ship.kit = {...ship.kit, cargoCapacity: 5000};
            for (let i = 0; i < 400 && ship.cargoMass < 4999; i++) {
                dig(ship, body, 1, 600, /** @type {import('../types.js').Ore[]} */ (order));
            }
            assert.equal(ship.cargo.water > ship.cargo['nickel-iron'], wantWater, JSON.stringify(ship.cargo));
        });
    }
});

test('short of credits, refuelling buys the share they cover and never goes below zero', async (t) => {
    // [name, credits as a share of the bill, want share bought]
    const rows = [
        ['enough', 2, 1],
        ['half', 0.5, 0.5],
        ['none', 0, 0],
    ];
    for (const [name, part, want] of rows) {
        await t.test(/** @type {string} */ (name), () => {
            const game = createGame();
            stepGame(game, noControls({start: 'earth'}), 1 / 60);
            game.ship.reactionMass = 0;
            const bill = refuelQuote(game).cost;
            assert.ok(bill > 0);
            game.career.credits = Math.floor(bill * /** @type {number} */ (part));
            const share = refuel(game);
            assert.ok(Math.abs(share - /** @type {number} */ (want)) < 1e-6, `${share}`);
            assert.ok(game.career.credits >= 0 && Number.isInteger(game.career.credits), `${game.career.credits}`);
            const reaction = game.ship.reactionMass / game.ship.kit.reactionCapacity;
            assert.ok(Math.abs(reaction - Math.min(1, /** @type {number} */ (want))) < 1e-3, `${reaction}`);
        });
    }
});

test('every extraction offered is one a rig can dig from that rock', () => {
    for (const home of /** @type {const} */ (['earth', 'mars'])) {
        for (const shipClass of ['torch', 'freighter']) {
            const game = createGame();
            for (let i = 0; i < 6 && game.shipClass !== shipClass; i++) {
                stepGame(game, noControls({cycleClass: true}), 1 / 60);
            }
            stepGame(game, noControls({start: home}), 1 / 60);
            for (let week = 0; week < 4; week++) {
                game.career.offers = [];
                game.career.nextOffers = 0;
                game.time += 7 * 86_400;
                postOffers(game, Infinity);
                for (const o of game.career.offers.filter((offer) => offer.kind === 'extract')) {
                    const body = game.bodies.find((b) => b.name === o.body);
                    if (!body) {
                        continue;
                    }
                    const share = compositionOf(body)[/** @type {import('../types.js').Ore} */ (o.ore)];
                    assert.ok(share > 0 && o.mass / share <= 0.75 * RIG_LIFE, `${o.mass} kg of ${o.ore} from ${o.body}`);
                }
            }
        }
    }
});
