import assert from 'node:assert/strict';
import {test} from 'node:test';

import {noControls} from '../testing.js';
import {postOffers} from './contracts.js';
import {createStates, updateStates} from './ephemeris.js';
import {createGame, stepGame} from './game.js';
import {voyageCost} from './market.js';
import {voyage} from './reach.js';

/**
 * A career at a home station in a ship class, docked, with the week's offers posted.
 * @param {'earth' | 'mars'} home
 * @param {string} shipClass
 */
function boardFor(home, shipClass) {
    const game = createGame();
    for (let i = 0; i < 6 && game.shipClass !== shipClass; i++) {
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

test('hauls are about their share of the board, every one loading where the ship is', async (t) => {
    // [name, home, want home station index]
    const rows = [
        ['freighter at Earth', 'earth', 0],
        ['freighter at Mars', 'mars', 1],
    ];
    for (const [name, home, station] of rows) {
        await t.test(/** @type {string} */ (name), () => {
            const game = boardFor(/** @type {'earth' | 'mars'} */ (home), 'freighter');
            /** @type {import('../types.js').Contract[]} */
            const seen = [];
            for (let week = 0; week < 12; week++) {
                seen.push(...game.career.offers);
                game.career.offers = [];
                game.career.nextOffers = 0;
                game.time += 7 * 86_400;
                postOffers(game, Infinity);
            }
            const hauls = seen.filter((o) => o.kind === 'haul');
            // 17% of drafts are hauls (docs/career.md); they nearly always fit, so about that share of the board.
            assert.ok(hauls.length > 0.08 * seen.length && hauls.length < 0.3 * seen.length, `${hauls.length} of ${seen.length}`);
            for (const h of hauls) {
                assert.equal(h.client, station, `${h.client} to ${h.destination}`);
                assert.notEqual(h.destination, station);
            }
        });
    }
});

test('every offer fits the ship flown: propellant, life support and a deadline it can make', async (t) => {
    const cases = [
        ['torch from Earth', 'earth', 'torch'],
        ['torch from Mars', 'mars', 'torch'],
        ['tug from Earth', 'earth', 'tug'],
        ['tug from Mars', 'mars', 'tug'],
        ['fusion freighter from Earth', 'earth', 'freighter'],
        ['fusion freighter from Mars', 'mars', 'freighter'],
        ['clipper from Earth', 'earth', 'clipper'],
        ['clipper from Mars', 'mars', 'clipper'],
        ['pulse freighter from Earth', 'earth', 'pulse'],
        ['pulse freighter from Mars', 'mars', 'pulse'],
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

test('the freighter is offered plenty at both homes, the torch only what pays its fuel; a tug at Mars gets local work', () => {
    for (const home of /** @type {const} */ (['earth', 'mars'])) {
        assert.ok(boardFor(home, 'freighter').career.offers.length >= 4, `freighter at ${home}`);
        const torch = boardFor(home, 'torch');
        for (const o of torch.career.offers) {
            assert.ok(o.pay >= voyageCost(torch.ship, voyage(torch, torch.ship, o), o.client), `torch at ${home}: ${o.kind} pays ${o.pay}`);
        }
    }
    const tug = boardFor('mars', 'tug').career.offers;
    assert.ok(tug.length >= 1, 'tug at Mars');
    assert.ok(
        tug.every((o) => o.client === 1),
        `only Hall Dock's own jobs: ${tug.map((o) => `${o.kind}:${o.body ?? o.destination}`).join(' ')}`,
    );
});

test('estimates follow the drives: a torch hauls Earth to Mars, the fusion freighter too but in months; a tug cannot', () => {
    const job = {kind: /** @type {const} */ ('haul'), client: 0, destination: 1, body: null, mass: 40_000, ore: null, wreck: null};
    const trips = Object.fromEntries(
        ['torch', 'tug', 'freighter'].map((c) => {
            const game = boardFor('earth', c);
            return [c, voyage(game, game.ship, job)];
        }),
    );
    assert.ok(trips.torch.fits, JSON.stringify(trips));
    assert.ok(!trips.tug.fits, 'a chemical tug cannot cross to Mars in its 90 days');
    assert.ok(trips.freighter.fits, JSON.stringify(trips.freighter));
    assert.ok(trips.freighter.time > 10 * trips.torch.time, 'the freighter takes months where the torch takes days');
});

test('the nuclear classes cross from Earth to Mars in a launch window, where the tug cannot', async (t) => {
    const job = {kind: /** @type {const} */ ('haul'), client: 0, destination: 1, body: null, mass: 40_000, ore: null, wreck: null};
    for (const shipClass of ['clipper', 'pulse', 'tug']) {
        await t.test(shipClass, () => {
            const game = boardFor('earth', shipClass);
            const start = game.time;
            let fits = false;
            // Seven months on from the start date, Earth and Mars line up for a crossing.
            for (let day = 200; day <= 240 && !fits; day += 10) {
                game.time = start + day * 86_400;
                game.states = updateStates(game.bodies, game.time, createStates(game.bodies));
                fits = voyage(game, game.ship, job).fits;
            }
            assert.equal(fits, shipClass !== 'tug');
        });
    }
});
