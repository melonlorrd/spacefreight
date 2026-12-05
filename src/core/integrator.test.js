import assert from 'node:assert/strict';
import {test} from 'node:test';

import {integrate} from './integrator.js';

/**
 * @param {number} n
 * @param {number} value
 */
function tolerance(n, value) {
    return new Float64Array(n).fill(value);
}

test("integrate solves y' = y exactly enough", async (t) => {
    const cases = [
        ['forward', 0, 2, Math.exp(2)],
        ['backward', 0, -3, Math.exp(-3)],
        ['zero span', 5, 0, 1],
    ];
    for (const [name, t0, dt, want] of cases) {
        await t.test(String(name), () => {
            const y = new Float64Array([1]);
            integrate(
                (_, s, out) => {
                    out[0] = s[0];
                },
                Number(t0),
                y,
                Number(dt),
                0.1,
                {tolerance: tolerance(1, 1e-12), maxStep: 1, maxSteps: 10_000},
            );
            assert.ok(Math.abs(y[0] - Number(want)) < 1e-9 * Number(want), `${y[0]} vs ${want}`);
        });
    }
});

test('integrate keeps a harmonic oscillator on its circle', () => {
    const y = new Float64Array([1, 0]);
    const f = (/** @type {number} */ _, /** @type {Float64Array} */ s, /** @type {Float64Array} */ out) => {
        out[0] = s[1];
        out[1] = -s[0];
    };
    let h = 0.1;
    for (let i = 0; i < 100; i++) {
        h = integrate(f, i * 2 * Math.PI, y, 2 * Math.PI, h, {tolerance: tolerance(2, 1e-12), maxStep: 10, maxSteps: 10_000});
    }
    assert.ok(Math.abs(y[0] - 1) < 1e-8 && Math.abs(y[1]) < 1e-8, `${y[0]}, ${y[1]}`);
});

test('integrate refuses to run past its step budget', () => {
    const y = new Float64Array([1]);
    assert.throws(() =>
        integrate(
            (_, s, out) => {
                out[0] = s[0];
            },
            0,
            y,
            100,
            1,
            {tolerance: tolerance(1, 1e-12), maxStep: 1e-3, maxSteps: 10},
        ),
    );
});
