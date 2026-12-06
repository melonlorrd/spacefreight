import assert from 'node:assert/strict';
import {test} from 'node:test';

import {
    elementsFromState,
    meanFromTrue,
    propagate,
    solveKepler,
    stateFromElements,
    stumpffC,
    stumpffS,
    timeToRadius,
    wrap2Pi,
    wrapPi,
} from './kepler.js';

const MU_EARTH = 3.986004418e14;

/**
 * @param {number} a
 * @param {number} b
 * @param {number} tolerance
 * @param {string} [message]
 */
function near(a, b, tolerance, message = '') {
    assert.ok(Math.abs(a - b) <= tolerance, `${message} ${a} vs ${b} (tolerance ${tolerance})`);
}

/** @param {number} angleA @param {number} angleB */
function angleGap(angleA, angleB) {
    return Math.abs(wrapPi(angleA - angleB));
}

test('solveKepler satisfies E - e sin E = M', async (t) => {
    for (const e of [0, 0.01, 0.3, 0.7, 0.9, 0.99, 0.999]) {
        await t.test(`e = ${e}`, () => {
            for (let k = -12; k <= 12; k++) {
                const m = (k / 12) * Math.PI * 1.7;
                const E = solveKepler(m, e);
                near(wrapPi(E - e * Math.sin(E)), wrapPi(m), 1e-12, `M=${m}`);
            }
        });
    }
});

test('solveKepler rejects non-elliptic eccentricity', async (t) => {
    const cases = [
        ['negative', -0.1],
        ['parabolic', 1],
        ['hyperbolic', 2],
        ['NaN', Number.NaN],
    ];
    for (const [name, e] of cases) {
        await t.test(String(name), () => {
            assert.throws(() => solveKepler(1, Number(e)));
        });
    }
});

test('elements round trip through a state vector', async (t) => {
    const cases = [
        ['LEO inclined', {a: 6.78e6, e: 0.001, i: 0.9, node: 1.2, peri: 2.0, meanAnomaly: 0.5}],
        ['Molniya', {a: 26.6e6, e: 0.74, i: 1.1, node: 4.0, peri: 4.71, meanAnomaly: 3.0}],
        ['near polar', {a: 8e6, e: 0.2, i: 1.55, node: 0.3, peri: 5.9, meanAnomaly: 6.0}],
        ['retrograde', {a: 9e6, e: 0.3, i: 2.6, node: 2.2, peri: 1.0, meanAnomaly: 1.4}],
    ];
    for (const [name, el] of cases) {
        await t.test(String(name), () => {
            const elements = /** @type {any} */ (el);
            const r = [0, 0, 0];
            const v = [0, 0, 0];
            stateFromElements(elements, MU_EARTH, r, v);
            const back = elementsFromState(r, v, MU_EARTH);
            near(back.a, elements.a, elements.a * 1e-10, 'a');
            near(back.e, elements.e, 1e-10, 'e');
            near(back.i, elements.i, 1e-10, 'i');
            near(angleGap(back.node, elements.node), 0, 1e-9, 'node');
            near(angleGap(back.peri, elements.peri), 0, 1e-7, 'peri');
            near(angleGap(back.meanAnomaly, elements.meanAnomaly), 0, 1e-7, 'M');
        });
    }
});

test('elementsFromState handles circular and equatorial orbits', async (t) => {
    const r0 = 7e6;
    const vc = Math.sqrt(MU_EARTH / r0);
    const cases = [
        ['circular equatorial prograde', [r0, 0, 0], [0, vc, 0], 0, 0],
        ['circular equatorial retrograde', [r0, 0, 0], [0, -vc, 0], Math.PI, 0],
        ['circular polar', [r0, 0, 0], [0, 0, vc], Math.PI / 2, 0],
    ];
    for (const [name, r, v, wantI, wantE] of cases) {
        await t.test(String(name), () => {
            const el = elementsFromState(/** @type {number[]} */ (r), /** @type {number[]} */ (v), MU_EARTH);
            near(el.i, Number(wantI), 1e-12, 'i');
            near(el.e, Number(wantE), 1e-12, 'e');
            near(el.periapsis, r0, 1e-3, 'periapsis');
            near(el.apoapsis, r0, 1e-3, 'apoapsis');
            near(el.period, 2 * Math.PI * Math.sqrt(r0 ** 3 / MU_EARTH), 1e-6, 'period');
            assert.ok(Number.isFinite(el.trueAnomaly) && Number.isFinite(el.meanAnomaly));
        });
    }
});

test('elementsFromState reports a hyperbolic escape', () => {
    const r = [7e6, 0, 0];
    const v = [0, 1.2 * Math.sqrt((2 * MU_EARTH) / 7e6), 0];
    const el = elementsFromState(r, v, MU_EARTH);
    assert.ok(el.e > 1);
    assert.ok(el.a < 0);
    assert.equal(el.apoapsis, Infinity);
    assert.equal(el.period, Infinity);
    near(el.periapsis, 7e6, 1e-3);
});

test('propagate matches Kepler motion on ellipses', async (t) => {
    const cases = [
        ['LEO quarter orbit', {a: 6.78e6, e: 0.001, i: 0.9, node: 1.2, peri: 2.0, meanAnomaly: 0.5}, 1400],
        ['Molniya long', {a: 26.6e6, e: 0.74, i: 1.1, node: 4.0, peri: 4.71, meanAnomaly: 3.0}, 1e6],
        ['backwards', {a: 1e7, e: 0.4, i: 0.2, node: 0.1, peri: 0.3, meanAnomaly: 1.0}, -5e4],
        ['zero time', {a: 1e7, e: 0.4, i: 0.2, node: 0.1, peri: 0.3, meanAnomaly: 1.0}, 0],
        ['many periods', {a: 7e6, e: 0.05, i: 0.4, node: 0.2, peri: 0.3, meanAnomaly: 2.0}, 3.7e8],
    ];
    for (const [name, el, dt] of cases) {
        await t.test(String(name), () => {
            const elements = /** @type {any} */ (el);
            const r = [0, 0, 0];
            const v = [0, 0, 0];
            stateFromElements(elements, MU_EARTH, r, v);
            propagate(r, v, Number(dt), MU_EARTH, r, v);
            const n = Math.sqrt(MU_EARTH / elements.a ** 3);
            const want = {...elements, meanAnomaly: elements.meanAnomaly + n * Number(dt)};
            const wr = [0, 0, 0];
            const wv = [0, 0, 0];
            stateFromElements(want, MU_EARTH, wr, wv);
            for (let k = 0; k < 3; k++) {
                near(r[k], wr[k], 1e-6 * elements.a, `r${k}`);
                near(v[k], wv[k], 1e-6 * Math.sqrt(MU_EARTH / elements.a), `v${k}`);
            }
        });
    }
});

test('propagate conserves energy and angular momentum on a hyperbola', () => {
    const r = [7e6, 0, 0];
    const v = [0, 1.5 * Math.sqrt((2 * MU_EARTH) / 7e6), 300];
    const before = elementsFromState(r, v, MU_EARTH);
    propagate(r, v, 2e5, MU_EARTH, r, v);
    const after = elementsFromState(r, v, MU_EARTH);
    near(after.a, before.a, Math.abs(before.a) * 1e-9, 'a');
    near(after.e, before.e, 1e-9, 'e');
    near(after.periapsis, before.periapsis, 1e-3, 'periapsis');
    propagate(r, v, -2e5, MU_EARTH, r, v);
    near(r[0], 7e6, 1e-2, 'returns');
});

test('Stumpff series agrees with the closed forms', async (t) => {
    const cases = [
        [
            'elliptic edge',
            0.0999,
            (1 - Math.cos(Math.sqrt(0.0999))) / 0.0999,
            (Math.sqrt(0.0999) - Math.sin(Math.sqrt(0.0999))) / 0.0999 ** 1.5,
        ],
        [
            'hyperbolic edge',
            -0.0999,
            (Math.cosh(Math.sqrt(0.0999)) - 1) / 0.0999,
            (Math.sinh(Math.sqrt(0.0999)) - Math.sqrt(0.0999)) / 0.0999 ** 1.5,
        ],
        ['zero', 0, 0.5, 1 / 6],
    ];
    for (const [name, z, wantC, wantS] of cases) {
        await t.test(String(name), () => {
            near(stumpffC(Number(z)), Number(wantC), 1e-13);
            near(stumpffS(Number(z)), Number(wantS), 1e-13);
        });
    }
});

test('meanFromTrue and wrapping', () => {
    near(meanFromTrue(0, 0.5), 0, 1e-15);
    near(meanFromTrue(Math.PI, 0.5), Math.PI, 1e-12);
    near(meanFromTrue(1, 0), 1, 1e-12);
    near(wrap2Pi(-0.5), 2 * Math.PI - 0.5, 1e-15);
    near(wrapPi(3 * Math.PI + 0.25), -Math.PI + 0.25, 1e-12);
});

test('timeToRadius finds the next inbound crossing', async (t) => {
    const r0 = 7e6;
    const vc = Math.sqrt(MU_EARTH / r0);
    const cases = [
        ['circular above target', [r0, 0, 0], [0, vc, 0], 6.5e6, Infinity],
        ['dropped from apoapsis', [r0, 0, 0], [0, 0.5 * vc, 0], 6.4e6, null],
        ['already below', [6e6, 0, 0], [0, 0.1 * vc, 0], 6.4e6, 0],
        ['hyperbolic flyby leaving', [r0, 0, 0], [3e3, 2 * vc, 0], 6.4e6, Infinity],
        ['hyperbola outbound after a grazing pass', [r0, 0, 0], [3 * vc, 0.2 * vc, 0], 6.4e6, Infinity],
    ];
    for (const [name, r, v, target, want] of cases) {
        await t.test(String(name), () => {
            const orbit = elementsFromState(/** @type {number[]} */ (r), /** @type {number[]} */ (v), MU_EARTH);
            const got = timeToRadius(orbit, Number(target), MU_EARTH);
            if (want === null) {
                // Check by propagating: at the predicted time the radius is the target and falling.
                const pr = [.../** @type {number[]} */ (r)];
                const pv = [.../** @type {number[]} */ (v)];
                propagate(pr, pv, got, MU_EARTH, pr, pv);
                near(Math.hypot(...pr), Number(target), 1, 'radius');
                assert.ok(pr[0] * pv[0] + pr[1] * pv[1] + pr[2] * pv[2] < 0, 'falling');
            } else {
                assert.equal(got, want);
            }
        });
    }
});

test('propagate handles fast hyperbolas over very long times', async (t) => {
    const MU_SUN = 1.32712440041e20;
    const cases = [
        ['torch-ship speed, 20 years', [2.2e11, 0, 0], [0, 1.5e6, 2e5], 6.3e8],
        ['modest escape, a week back', [7e6, 0, 0], [0, 15_000, 500], -6e5],
    ];
    for (const [name, r0, v0, dt] of cases) {
        await t.test(String(name), () => {
            const mu = Number(dt) > 0 ? MU_SUN : MU_EARTH;
            const r = [.../** @type {number[]} */ (r0)];
            const v = [.../** @type {number[]} */ (v0)];
            const before = elementsFromState(r, v, mu);
            propagate(r, v, Number(dt), mu, r, v);
            const after = elementsFromState(r, v, mu);
            near(after.e, before.e, 1e-9 * before.e, 'e');
            near(after.a, before.a, 1e-9 * Math.abs(before.a), 'a');
            propagate(r, v, -Number(dt), mu, r, v);
            near(
                Math.hypot(...r.map((x, k) => x - /** @type {number[]} */ (r0)[k])),
                0,
                1e-6 * Math.hypot(.../** @type {number[]} */ (r0)),
                'round trip',
            );
        });
    }
});
