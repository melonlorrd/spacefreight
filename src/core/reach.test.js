import assert from 'node:assert/strict';
import {test} from 'node:test';

import {noControls} from '../testing.js';
import {postOffers} from './contracts.js';
import {createGame, stepGame} from './game.js';
import {voyage} from './reach.js';

/**
 * A career at a home station in a ship class, docked, with the week's offers posted.
 * @param {'earth' | 'mars'} home
 * @param {string} shipClass
 */
function boardFor(home, shipClass) {
    const game = createGame();
    for (let i = 0; i < 4 && game.shipClass !== shipClass; i++) {
        stepGame(game, noControls({cycleClass: true}), 1 / 60);
    }
    stepGame(game, noControls({start: home}), 1 / 60);
    // Finish any week's drafting under way, then draft afresh for every station at once.
    postOffers(game, Infinity);
    game.career.offers = [];
    game.career.nextOffers = 0;
    postOffers(game, Infinity);
    return game;
}

test('every offer fits the ship flown: propellant, life support and a deadline it can make', async (t) => {
    const cases = [
        ['torch from Earth', 'earth', 'torch'],
        ['torch from Mars', 'mars', 'torch'],
        ['tug from Earth', 'earth', 'tug'],
        ['tug from Mars', 'mars', 'tug'],
        ['hauler from Earth', 'earth', 'hauler'],
        ['hauler from Mars', 'mars', 'hauler'],
    ];
    for (const [name, home, shipClass] of cases) {
        await t.test(name, () => {
            const game = boardFor(/** @type {'earth' | 'mars'} */ (home), shipClass);
            assert.equal(game.shipClass, shipClass);
            for (const offer of game.career.offers) {
                const trip = voyage(game, game.ship, offer);
                assert.ok(trip.fits, `${offer.kind} ${offer.body ?? offer.destination}: does not fit`);
                assert.ok(offer.deadline - game.time >= trip.time, `${offer.kind}: deadline shorter than the trip`);
            }
        });
    }
});

test('the torch is offered plenty at both homes; a tug at Mars gets local work on Phobos and Deimos', () => {
    for (const home of /** @type {const} */ (['earth', 'mars'])) {
        assert.ok(boardFor(home, 'torch').career.offers.length >= 6, `torch at ${home}`);
    }
    const tug = boardFor('mars', 'tug').career.offers;
    assert.ok(tug.length >= 1, 'tug at Mars');
    assert.ok(
        tug.every((o) => o.client === 1),
        `only Hall Dock's own jobs: ${tug.map((o) => `${o.kind}:${o.body ?? o.destination}`).join(' ')}`,
    );
});

test("estimates follow the drives: a torch hauls Earth to Mars; a tug cannot, nor a hauler, which stays in a planet's system", () => {
    const job = {kind: /** @type {const} */ ('haul'), client: 0, destination: 1, body: null, mass: 40_000, ore: null, wreck: null};
    const trips = Object.fromEntries(
        ['torch', 'tug', 'hauler'].map((c) => {
            const game = boardFor('earth', c);
            return [c, voyage(game, game.ship, job)];
        }),
    );
    assert.ok(trips.torch.fits, JSON.stringify(trips));
    assert.ok(!trips.tug.fits, 'a chemical tug cannot cross to Mars in its 90 days');
    assert.ok(!trips.hauler.fits, "the autopilot spirals the hauler within a planet's system only");
});
