import assert from 'node:assert/strict';
import {test} from 'node:test';

import {flybyTurn, poweredFlyby} from './flyby.js';
import {propagate} from './kepler.js';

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
                const rest = 2 * /** @type {number} */ (b) * Math.sin(/** @type {number} */ ((angle) - most) / 2);
                assert.ok(Math.abs(pass.deltaV - (burn + rest)) < 1e-6);
            }
            assert.equal(pass.deltaV < 1e-6, free);
        });
    }
});
