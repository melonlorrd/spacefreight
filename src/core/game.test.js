import assert from 'node:assert/strict';
import {test} from 'node:test';

import {noControls, orbiting} from '../testing.js';
import {cameraPose, project, SHIP_FOCUS} from './camera.js';
import {BURN_WARP, createGame, SHIP_LOSS_PENALTY, stepGame, warpLimit} from './game.js';
import {buildHud} from './hud.js';
import {formatDistance, formatPower, formatSpeed} from './hudformat.js';
import {DESIGNS, RING_RADIUS, STATIONS, stationState} from './stations.js';
import {WARP_LEVELS} from './time.js';
import {AU} from './units.js';

const FRAME = 1 / 60;

/**
 * @param {'earth' | 'mars'} home
 * @param {import('../types.js').ShipClassId} shipClass
 */
function started(home = 'earth', shipClass = 'torch') {
    const game = createGame();
    while (game.shipClass !== shipClass) {
        stepGame(game, noControls({cycleClass: true}), FRAME);
    }
    stepGame(game, noControls({start: home}), FRAME);
    return orbiting(game);
}

/**
 * Every string the HUD would draw.
 * @param {import('../types.js').Hud} hud
 */
function allText(hud) {
    const rows = [...hud.left, ...hud.right].flatMap((p) => [p.title, ...p.rows.map((r) => JSON.stringify(r))]);
    return [
        ...hud.status.left.map((s) => `${s.label} ${s.value}`),
        ...hud.status.right.map((s) => `${s.label} ${s.value}`),
        hud.hint ?? '',
        ...hud.notices.map((n) => n.text),
        ...(hud.banner ? [hud.banner.title, ...hud.banner.lines] : []),
        ...rows,
        ...(hud.screen
            ? [hud.screen.title, hud.screen.subtitle ?? '', hud.screen.footer, ...hud.screen.rows.map((r) => JSON.stringify(r))]
            : []),
        ...hud.markers.flatMap((m) => [m.label, m.detail]),
    ].join('\n');
}

test('a new career starts docked at the home station with a lease', () => {
    const game = createGame();
    stepGame(game, noControls({start: 'mars'}), FRAME);
    assert.equal(game.ship.docked, 1);
    assert.equal(game.career.credits, 1_000_000);
    assert.equal(game.career.debt, 25_000_000);
});

test('the career starts at the chosen home', async (t) => {
    for (const [home, name] of /** @type {const} */ ([
        ['earth', 'Earth'],
        ['mars', 'Mars'],
    ])) {
        await t.test(home, () => {
            const game = started(home);
            assert.ok(game.started);
            const i = game.bodies.findIndex((b) => b.name === name);
            const d = Math.hypot(...game.ship.position.map((p, k) => p - game.states[i].position[k]));
            // A torch parks 1,100 km up, above its no-burn zone.
            assert.ok(Math.abs(d - game.bodies[i].radius - 1_100e3) < 10e3, `${d}`);
        });
    }
});

test('nothing moves before the career starts', () => {
    const game = createGame();
    const t0 = game.time;
    stepGame(game, noControls({warpUp: true}), FRAME);
    assert.equal(game.time, t0);
    assert.equal(game.started, false);
});

test('warp climbs to the top in a safe parking orbit', () => {
    const game = started();
    for (let i = 0; i < 10; i++) {
        stepGame(game, noControls({warpUp: true}), FRAME);
    }
    assert.equal(WARP_LEVELS[game.warpIndex], WARP_LEVELS[WARP_LEVELS.length - 1]);
    assert.equal(game.ship.crashed, null);
});

test('burning caps warp', () => {
    const game = started();
    game.ship.throttle = 0.1;
    assert.equal(WARP_LEVELS[warpLimit(game)], BURN_WARP);
    for (let i = 0; i < 10; i++) {
        stepGame(game, noControls({warpUp: true}), FRAME);
    }
    assert.equal(WARP_LEVELS[game.warpIndex], BURN_WARP);
});

test('a falling ship gets no warp', () => {
    const game = started('earth', 'tug');
    game.ship.velocity = game.ship.velocity.map((v, k) => game.states[3].velocity[k] + (v - game.states[3].velocity[k]) * 0.3);
    for (let i = 0; i < 30; i++) {
        stepGame(game, noControls(), FRAME);
    }
    assert.ok(warpLimit(game) <= 2, `limit ${warpLimit(game)}`);
});

test('turning at high warp drops to 10x', () => {
    const game = started();
    game.warpIndex = 4;
    stepGame(game, noControls({pitch: 1}), FRAME);
    assert.equal(WARP_LEVELS[game.warpIndex], 10);
});

test('throttle and SAS controls', () => {
    const game = started();
    stepGame(game, noControls({throttleFull: true}), FRAME);
    assert.equal(game.ship.throttle, 1);
    stepGame(game, noControls({throttleCut: true}), FRAME);
    assert.equal(game.ship.throttle, 0);
    stepGame(game, noControls({throttleUp: true}), 0.1);
    assert.ok(Math.abs(game.ship.throttle - 0.05) < 1e-12);
    stepGame(game, noControls({toggleSas: true}), FRAME);
    assert.equal(game.ship.sas, false);
});

test('pause stops the clock', () => {
    const game = started();
    stepGame(game, noControls({pause: true}), FRAME);
    const t0 = game.time;
    stepGame(game, noControls(), FRAME);
    assert.equal(game.time, t0);
    stepGame(game, noControls({pause: true}), FRAME);
    assert.ok(game.time > t0);
});

test('camera focus cycles through the ship and every body', () => {
    const game = started();
    const seen = new Set([game.camera.focus]);
    for (let i = 0; i < game.bodies.length + 1; i++) {
        stepGame(game, noControls({focusNext: true}), FRAME);
        seen.add(game.camera.focus);
    }
    assert.equal(seen.size, game.bodies.length + 1);
    assert.equal(game.camera.focus, SHIP_FOCUS);
    stepGame(game, noControls({focusPrev: true}), FRAME);
    assert.equal(game.camera.focus, game.bodies.length - 1);
});

test('the camera never goes inside its focus', () => {
    const game = started();
    stepGame(game, noControls({focusNext: true}), FRAME);
    stepGame(game, noControls({zoom: 1e-9}), FRAME);
    assert.ok(game.camera.distance >= game.bodies[0].radius);
});

test('projecting the focus lands mid-screen', () => {
    const game = started();
    const pose = cameraPose(game);
    const at = project(pose, game.view, game.ship.position);
    // Float64 at 1 AU from the Sun resolves about 1e-4 px at this range.
    assert.ok(at && Math.abs(at.x - 640) < 0.01 && Math.abs(at.y - 400) < 0.01, JSON.stringify(at));
    const behind = pose.eye.map((e, k) => e - pose.forward[k] * 10);
    assert.equal(project(pose, game.view, behind), null);
});

test('the HUD has no broken values in any state', async (t) => {
    const cases = [
        ['menu', () => createGame()],
        ['earth orbit', () => started()],
        ['mars orbit', () => started('mars')],
        [
            'crashed and paused',
            () => {
                const game = started();
                game.ship.crashed = 'Impact on Earth';
                game.paused = true;
                return game;
            },
        ],
        [
            'escaping, burning, focused on Saturn',
            () => {
                const game = started();
                game.ship.velocity = game.ship.velocity.map((v) => v * 1.01 + 2e4);
                game.ship.throttle = 1;
                game.camera.focus = 6;
                return game;
            },
        ],
        ...['help', 'comms', 'market'].map((overlay) => [
            `${overlay} screen`,
            () => {
                const game = createGame();
                stepGame(game, noControls({start: 'earth'}), FRAME);
                game.overlay = /** @type {any} */ (overlay);
                return game;
            },
        ]),
        [
            'worn, laden, towing, under contract',
            () => {
                const game = started();
                game.ship.condition.drive = 0.4;
                game.ship.cargo.water = 5000;
                game.ship.cargoMass = 5000;
                game.ship.towMass = 300_000;
                stepGame(game, noControls({comms: true}), FRAME);
                stepGame(game, noControls({digit: 1}), FRAME);
                return game;
            },
        ],
    ];
    for (const [name, make] of cases) {
        await t.test(String(name), () => {
            const text = allText(buildHud(/** @type {() => any} */ (make)()));
            for (const bad of ['NaN', 'undefined', 'null', '[object Object]', 'Infinity']) {
                assert.ok(!text.includes(bad), `"${bad}" in HUD:\n${text}`);
            }
        });
    }
});

test('formatting', async (t) => {
    const cases = [
        ['metres', formatDistance(12.34), '12.3 m'],
        ['km', formatDistance(4567), '4.57 km'],
        ['big km', formatDistance(384_400_000), '384,400 km'],
        ['AU', formatDistance(1.5 * AU), '1.500 AU'],
        ['not finite', formatDistance(Number.NaN), '--'],
        ['slow', formatSpeed(12.25), '12.3 m/s'],
        ['fast', formatSpeed(7672.6), '7.673 km/s'],
        ['power', formatPower(2.9e12), '2.9 TW'],
        ['watts', formatPower(0), '0.0 W'],
    ];
    for (const [name, got, want] of cases) {
        await t.test(String(name), () => assert.equal(got, want));
    }
});

test('losing the ship costs points and Enter brings a replacement', () => {
    const game = started('mars');
    game.ship.velocity = game.ship.velocity.map((v, k) => game.states[4].velocity[k] + (v - game.states[4].velocity[k]) * 0.2);
    for (let i = 0; i < 20_000 && !game.ship.crashed; i++) {
        stepGame(game, noControls(), 0.1);
    }
    assert.equal(game.ship.crashed, 'Impact on Mars');
    assert.equal(game.career.points, -SHIP_LOSS_PENALTY);
    assert.equal(game.career.shipsLost, 1);
    stepGame(game, noControls(), 0.1);
    assert.equal(game.career.points, -SHIP_LOSS_PENALTY, 'the loss is charged once');
    stepGame(game, noControls({respawn: true}), FRAME);
    assert.equal(game.ship.crashed, null);
    assert.equal(game.career.home, 'mars');
    // The replacement waits docked at the home station, Hall Dock.
    assert.equal(game.ship.docked, 1);
});

test('the flight does not depend on the display frame rate', () => {
    const run = (/** @type {number} */ hz) => {
        const game = started();
        const t0 = game.time;
        for (let i = 0; i < 200 * hz; i++) {
            stepGame(game, noControls(), 1 / hz);
        }
        const earth = game.states[game.bodies.findIndex((b) => b.name === 'Earth')];
        return {
            elapsed: game.time - t0,
            r: game.ship.position.map((x, k) => x - earth.position[k]),
            v: game.ship.velocity.map((x, k) => x - earth.velocity[k]),
        };
    };
    const slow = run(30);
    const fast = run(144);
    // The two clocks round differently by a few milliseconds over the run; compare at the same instant.
    const skew = fast.elapsed - slow.elapsed;
    assert.ok(Math.abs(skew) < 0.01, `clocks differ by ${skew} s`);
    const apart = Math.hypot(...slow.r.map((x, k) => x + slow.v[k] * skew - fast.r[k]));
    assert.ok(apart < 0.05, `30 Hz and 144 Hz differ by ${apart} m after 200 s`);
});

test('the chase camera never sits inside a station: docked at each, swung all round, it stays clear of its solids', async (t) => {
    for (const [index, station] of STATIONS.entries()) {
        await t.test(station.name, () => {
            const game = createGame();
            stepGame(game, noControls({start: 'earth'}), 1 / 60);
            game.overlay = null;
            const host = game.bodies.findIndex((b) => b.name === station.host);
            game.ship.docked = index;
            game.ship.position = [...game.states[host].position];
            stepGame(game, noControls(), 1 / 60);
            const centre = [0, 0, 0];
            stationState(game.bodies, game.states, station, game.time, centre, [0, 0, 0]);
            const axes = game.states[host].axes;
            const axis = [axes[6], axes[7], axes[8]];
            const ring = RING_RADIUS[index];
            const design = DESIGNS[station.design];
            for (let yaw = 0; yaw < 2 * Math.PI; yaw += 0.25) {
                for (const pitch of [-1.2, -0.6, 0, 0.6, 1.2]) {
                    for (const distance of [100, 300, 600]) {
                        Object.assign(game.camera, {yaw, pitch, distance});
                        const p = cameraPose(game).eye.map((x, k) => x - centre[k]);
                        const h = (p[0] * axis[0] + p[1] * axis[1] + p[2] * axis[2]) / ring;
                        const r = Math.hypot(p[0] - h * ring * axis[0], p[1] - h * ring * axis[1], p[2] - h * ring * axis[2]) / ring;
                        const inBand = design.bands.some(([r0, r1, z0, z1]) => r > r0 && r < r1 && h > z0 && h < z1);
                        const inTorus = design.tori.some(
                            ([radius, tube, z]) => ((r - radius) / tube) ** 2 + ((h - z) / (1.4 * tube)) ** 2 < 1,
                        );
                        assert.ok(!inBand && !inTorus, `yaw ${yaw.toFixed(2)} pitch ${pitch} distance ${distance}`);
                    }
                }
            }
        });
    }
});
