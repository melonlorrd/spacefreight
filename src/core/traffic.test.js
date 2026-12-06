import assert from 'node:assert/strict';
import {test} from 'node:test';

import {noControls} from '../testing.js';
import {createGame, stepGame} from './game.js';
import {STATIONS, stationState} from './stations.js';
import {trafficShips} from './traffic.js';
import {G0} from './units.js';

function started() {
    const game = createGame();
    stepGame(game, noControls({start: 'earth'}), 1 / 60);
    return game;
}

test('traffic is worked out from the time: the same time gives the same ships', () => {
    const a = trafficShips(started());
    const b = trafficShips(started());
    assert.deepEqual(a, b);
    assert.equal(a.length, STATIONS.length * 4 + 12);
});

test('station traffic stays near its station, lane traffic flies a brachistochrone', () => {
    const game = started();
    const ships = trafficShips(game);
    const p = [0, 0, 0];
    for (const [s, station] of STATIONS.entries()) {
        stationState(game.bodies, game.states, station, game.time, p, [0, 0, 0]);
        for (const ship of ships.filter((t) => Math.floor(t.id / 10) === s && t.id < 1000)) {
            const d = Math.hypot(...ship.position.map((x, k) => x - p[k]));
            assert.ok(d < 45_000, `${station.name} ship ${ship.id} is ${d} m out`);
        }
    }
    // Lane ships never outrun the brachistochrone across the widest lane at 0.3 g.
    for (const ship of ships.filter((t) => t.id >= 1000)) {
        const speed = Math.hypot(...ship.velocity);
        assert.ok(speed < Math.sqrt(0.3 * G0 * 60 * 1.496e11) + 1, `lane ship ${ship.id} at ${speed} m/s`);
    }
});

test('lane ships move continuously', () => {
    const game = started();
    const before = trafficShips(game).filter((t) => t.id >= 1000);
    game.time += 1;
    const after = trafficShips(game).filter((t) => t.id >= 1000);
    for (const [i, ship] of before.entries()) {
        const moved = Math.hypot(...ship.position.map((x, k) => x - after[i].position[k]));
        // Its own speed for a second, plus up to 100 km/s for the stations at the lane's ends moving.
        assert.ok(moved < Math.hypot(...ship.velocity) + 1e5, `ship ${ship.id} jumped ${moved} m in a second`);
    }
});
