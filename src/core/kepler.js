// Two-body orbits: Kepler's equation, elements and state vectors, and universal-variable propagation.
//
// Sources: H. D. Curtis, "Orbital Mechanics for Engineering Students" (algorithms 3.1, 3.4, 4.2, 4.5); D. A. Vallado,
// "Fundamentals of Astrodynamics and Applications" (Stumpff functions); B. A. Conway, "An improved algorithm due to
// Laguerre for the solution of Kepler's equation" (1986).

/**
 * @typedef {import('../types.js').Vec3} Vec3
 * @typedef {import('../types.js').Elements} Elements
 */

const TWO_PI = 2 * Math.PI;
const KEPLER_TOLERANCE = 1e-14;
const MAX_ITERATIONS = 50;
/** Below this, an orbit counts as circular or equatorial and the undefined angle is set to 0. */
const SMALL = 1e-11;
/** Orbits with -r/a beyond this use the hyperbolic Kepler equation, which stays well conditioned at any time. */
const HYPERBOLIC_LIMIT = 0.05;
/** Below this |z| the Stumpff functions use their series: the closed forms lose digits to cancellation. */
const SERIES_LIMIT = 0.1;

/**
 * Eccentric anomaly E for mean anomaly M on an ellipse: E - e sin E = M, by Newton's method.
 * @param {number} meanAnomaly rad
 * @param {number} e 0 <= e < 1
 */
export function solveKepler(meanAnomaly, e) {
    if (!(e >= 0 && e < 1)) {
        throw new Error(`solveKepler needs 0 <= e < 1, got ${e}`);
    }
    const m = wrapPi(meanAnomaly);
    let E = e < 0.8 ? m + e * Math.sin(m) : Math.PI * Math.sign(m || 1);
    for (let k = 0; k < MAX_ITERATIONS; k++) {
        const delta = (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
        E -= delta;
        if (Math.abs(delta) < KEPLER_TOLERANCE) {
            break;
        }
    }
    return E;
}

/**
 * Position and velocity on an elliptic orbit from its elements, in the frame the elements are measured in.
 * @param {Elements} el
 * @param {number} mu
 * @param {Vec3} outPosition
 * @param {Vec3} outVelocity
 */
export function stateFromElements(el, mu, outPosition, outVelocity) {
    const {a, e} = el;
    const E = solveKepler(el.meanAnomaly, e);
    const cosE = Math.cos(E);
    const sinE = Math.sin(E);
    const b = Math.sqrt(1 - e * e);
    const xp = a * (cosE - e);
    const yp = a * b * sinE;
    const r = a * (1 - e * cosE);
    const vScale = Math.sqrt(mu * a) / r;
    const vxp = -vScale * sinE;
    const vyp = vScale * b * cosE;
    perifocalToFrame(el, xp, yp, outPosition);
    perifocalToFrame(el, vxp, vyp, outVelocity);
}

/**
 * Classical elements of the orbit through a state, plus periapsis, apoapsis, period and true anomaly. Elliptic orbits
 * have a > 0; hyperbolic ones a < 0, infinite apoapsis and period. Circular orbits get peri = 0 and equatorial ones
 * node = 0, with the angles measured from the reference x axis instead.
 * @param {Vec3} r
 * @param {Vec3} v
 * @param {number} mu
 */
export function elementsFromState(r, v, mu) {
    const rLen = Math.hypot(r[0], r[1], r[2]);
    const v2 = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
    const rv = r[0] * v[0] + r[1] * v[1] + r[2] * v[2];
    const h = [r[1] * v[2] - r[2] * v[1], r[2] * v[0] - r[0] * v[2], r[0] * v[1] - r[1] * v[0]];
    const hLen = Math.hypot(h[0], h[1], h[2]);
    const ev = [0, 1, 2].map((k) => ((v2 - mu / rLen) * r[k] - rv * v[k]) / mu);
    const e = Math.hypot(ev[0], ev[1], ev[2]);
    const energy = v2 / 2 - mu / rLen;
    const a = Math.abs(energy) < SMALL * (mu / rLen) ? Infinity : -mu / (2 * energy);
    const i = Math.acos(clamp(h[2] / hLen, -1, 1));
    const nLen = Math.hypot(h[0], h[1]);
    const equatorial = nLen < SMALL * hLen;
    const node = equatorial ? 0 : wrap2Pi(Math.atan2(h[0], -h[1]));
    const circular = e < SMALL;
    /** Unit vector of the line of nodes, or the x axis for an equatorial orbit. */
    const nx = equatorial ? 1 : -h[1] / nLen;
    const ny = equatorial ? 0 : h[0] / nLen;
    const retrograde = h[2] < 0;
    let peri = 0;
    if (!circular) {
        const cosW = clamp((nx * ev[0] + ny * ev[1]) / e, -1, 1);
        peri = Math.acos(cosW);
        const sign = equatorial ? (retrograde ? -1 : 1) * (nx * ev[1] - ny * ev[0]) : ev[2];
        if (sign < 0) {
            peri = TWO_PI - peri;
        }
    }
    let trueAnomaly;
    if (!circular) {
        trueAnomaly = Math.acos(clamp((ev[0] * r[0] + ev[1] * r[1] + ev[2] * r[2]) / (e * rLen), -1, 1));
        if (rv < 0) {
            trueAnomaly = TWO_PI - trueAnomaly;
        }
    } else if (!equatorial) {
        // Argument of latitude: past the ascending node the position has climbed above the reference plane.
        trueAnomaly = Math.acos(clamp((nx * r[0] + ny * r[1]) / rLen, -1, 1));
        if (r[2] < 0) {
            trueAnomaly = TWO_PI - trueAnomaly;
        }
    } else {
        // True longitude, counted in the direction of motion.
        trueAnomaly = wrap2Pi((retrograde ? -1 : 1) * Math.atan2(r[1], r[0]));
    }
    const meanAnomaly = meanFromTrue(trueAnomaly, e);
    const periapsis = (hLen * hLen) / mu / (1 + e);
    const apoapsis = e < 1 ? (hLen * hLen) / mu / (1 - e) : Infinity;
    const period = e < 1 ? TWO_PI * Math.sqrt(a ** 3 / mu) : Infinity;
    return {a, e, i, node, peri, meanAnomaly, trueAnomaly, periapsis, apoapsis, period};
}

/**
 * Moves a two-body state forward by dt with universal variables, exactly for any conic. Writes into outR and outV,
 * which may be r0 and v0.
 * @param {Vec3} r0
 * @param {Vec3} v0
 * @param {number} dt
 * @param {number} mu
 * @param {Vec3} outR
 * @param {Vec3} outV
 */
export function propagate(r0, v0, dt, mu, outR, outV) {
    const r0Len = Math.hypot(r0[0], r0[1], r0[2]);
    const v0Sq = v0[0] * v0[0] + v0[1] * v0[1] + v0[2] * v0[2];
    const alpha = 2 / r0Len - v0Sq / mu;
    if (alpha * r0Len < -HYPERBOLIC_LIMIT) {
        propagateHyperbolic(r0, v0, dt, mu, outR, outV);
        return;
    }
    let t = dt;
    if (alpha > 0) {
        // A whole number of periods changes nothing, and a short dt keeps the iteration well conditioned.
        const period = TWO_PI / Math.sqrt(mu * alpha ** 3);
        t = dt - period * Math.trunc(dt / period);
    }
    const sqrtMu = Math.sqrt(mu);
    const rv = (r0[0] * v0[0] + r0[1] * v0[1] + r0[2] * v0[2]) / sqrtMu;
    const chi = solveUniversal(r0Len, rv, alpha, sqrtMu * t);
    const z = alpha * chi * chi;
    const c = stumpffC(z);
    const s = stumpffS(z);
    const f = 1 - ((chi * chi) / r0Len) * c;
    const g = t - (chi ** 3 * s) / sqrtMu;
    const x = f * r0[0] + g * v0[0];
    const y = f * r0[1] + g * v0[1];
    const w = f * r0[2] + g * v0[2];
    const rLen = Math.hypot(x, y, w);
    const fDot = (sqrtMu / (rLen * r0Len)) * (z * chi * s - chi);
    const gDot = 1 - ((chi * chi) / rLen) * c;
    const vx = fDot * r0[0] + gDot * v0[0];
    const vy = fDot * r0[1] + gDot * v0[1];
    const vz = fDot * r0[2] + gDot * v0[2];
    outR[0] = x;
    outR[1] = y;
    outR[2] = w;
    outV[0] = vx;
    outV[1] = vy;
    outV[2] = vz;
}

/**
 * Seconds until an orbit next comes down through radius target, or Infinity if its periapsis stays above it.
 * @param {ReturnType<typeof elementsFromState>} orbit
 * @param {number} target
 * @param {number} mu
 */
export function timeToRadius(orbit, target, mu) {
    const {e, a, trueAnomaly} = orbit;
    if (orbit.periapsis >= target) {
        return Infinity;
    }
    const p = orbit.periapsis * (1 + e);
    if (e < SMALL) {
        return 0;
    }
    // The crossing on the way in, at a negative true anomaly.
    const crossing = -Math.acos(clamp((p / target - 1) / e, -1, 1));
    const n = Math.sqrt(mu / Math.abs(a) ** 3);
    if (e < 1) {
        if (Number.isFinite(orbit.apoapsis) && orbit.apoapsis <= target) {
            return 0;
        }
        return wrap2Pi(meanFromTrue(crossing, e) - meanFromTrue(trueAnomaly, e)) / n;
    }
    const now = wrapPi(trueAnomaly);
    const remaining = meanFromTrue(crossing, e) - meanFromTrue(now, e);
    if (remaining > 0) {
        return remaining / n;
    }
    // Past the inbound crossing: below the radius until the outbound one, and never back after it.
    return now < -crossing ? 0 : Infinity;
}

/** @param {number} z */
export function stumpffC(z) {
    if (Math.abs(z) < SERIES_LIMIT) {
        return series(z, 2);
    }
    if (z > 0) {
        return (1 - Math.cos(Math.sqrt(z))) / z;
    }
    return (Math.cosh(Math.sqrt(-z)) - 1) / -z;
}

/** @param {number} z */
export function stumpffS(z) {
    if (Math.abs(z) < SERIES_LIMIT) {
        return series(z, 3);
    }
    if (z > 0) {
        const q = Math.sqrt(z);
        return (q - Math.sin(q)) / q ** 3;
    }
    const q = Math.sqrt(-z);
    return (Math.sinh(q) - q) / q ** 3;
}

/**
 * Mean anomaly from true anomaly: elliptic M = E - e sin E, hyperbolic M = e sinh H - H.
 * @param {number} nu
 * @param {number} e
 */
export function meanFromTrue(nu, e) {
    if (e < 1) {
        const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2), Math.sqrt(1 + e) * Math.cos(nu / 2));
        return wrap2Pi(E - e * Math.sin(E));
    }
    const H = 2 * Math.atanh(Math.sqrt((e - 1) / (e + 1)) * Math.tan(nu / 2));
    return e * Math.sinh(H) - H;
}

/** @param {number} angle */
export function wrap2Pi(angle) {
    const w = angle % TWO_PI;
    return w < 0 ? w + TWO_PI : w;
}

/** @param {number} angle */
export function wrapPi(angle) {
    const w = wrap2Pi(angle);
    return w > Math.PI ? w - TWO_PI : w;
}

/**
 * Solves the universal Kepler equation for chi with Laguerre's method, which converges from a rough start for every
 * conic. sqrtMuT is sqrt(mu) times the time of flight.
 * @param {number} r0
 * @param {number} rv r0·v0 / sqrt(mu)
 * @param {number} alpha 1 / a
 * @param {number} sqrtMuT
 */
function solveUniversal(r0, rv, alpha, sqrtMuT) {
    const n = 5;
    let chi = alpha > 0 ? sqrtMuT * alpha : hyperbolicGuess(r0, rv, alpha, sqrtMuT);
    for (let k = 0; k < 200; k++) {
        const z = alpha * chi * chi;
        const c = stumpffC(z);
        const s = stumpffS(z);
        const F = rv * chi * chi * c + (1 - alpha * r0) * chi ** 3 * s + r0 * chi - sqrtMuT;
        const dF = rv * chi * (1 - z * s) + (1 - alpha * r0) * chi * chi * c + r0;
        const ddF = rv * (1 - z * c) + (1 - alpha * r0) * chi * (1 - z * s);
        const root = Math.sqrt(Math.abs((n - 1) ** 2 * dF * dF - n * (n - 1) * F * ddF));
        const denominator = dF + Math.sign(dF) * root;
        const delta = (n * F) / denominator;
        chi -= delta;
        if (Math.abs(delta) <= 1e-13 * Math.max(1, Math.abs(chi))) {
            return chi;
        }
    }
    return bisectUniversal(r0, rv, alpha, sqrtMuT);
}

/**
 * The universal Kepler equation by bisection, for the rare case Laguerre's iteration stalls at the limit of float
 * precision (near-radial orbits). F(χ) rises strictly, since dF/dχ = r > 0, so a bracket always closes on the root.
 * @param {number} r0
 * @param {number} rv
 * @param {number} alpha
 * @param {number} sqrtMuT
 */
function bisectUniversal(r0, rv, alpha, sqrtMuT) {
    const F = (/** @type {number} */ chi) => {
        const z = alpha * chi * chi;
        return rv * chi * chi * stumpffC(z) + (1 - alpha * r0) * chi ** 3 * stumpffS(z) + r0 * chi - sqrtMuT;
    };
    let lo = 0;
    let hi = Math.sign(sqrtMuT) || 1;
    while (F(hi) * Math.sign(hi) < 0 && Math.abs(hi) < 1e30) {
        lo = hi;
        hi *= 2;
    }
    for (let k = 0; k < 400; k++) {
        const mid = (lo + hi) / 2;
        if (mid === lo || mid === hi) {
            return mid;
        }
        if (F(mid) * Math.sign(hi) < 0) {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    throw new Error(`universal Kepler equation did not converge (r0=${r0}, alpha=${alpha}, t=${sqrtMuT})`);
}

/**
 * Two-body propagation on a clear hyperbola through its own Kepler equation, e sinh H − H = M, which Newton's method
 * solves from H = asinh(M / e) for any time without overflow. Orientation comes from the eccentricity and angular
 * momentum vectors, so no angles are involved.
 * @param {Vec3} r0
 * @param {Vec3} v0
 * @param {number} dt
 * @param {number} mu
 * @param {Vec3} outR
 * @param {Vec3} outV
 */
function propagateHyperbolic(r0, v0, dt, mu, outR, outV) {
    const r = Math.hypot(r0[0], r0[1], r0[2]);
    const v2 = v0[0] * v0[0] + v0[1] * v0[1] + v0[2] * v0[2];
    const rv = r0[0] * v0[0] + r0[1] * v0[1] + r0[2] * v0[2];
    const h = [r0[1] * v0[2] - r0[2] * v0[1], r0[2] * v0[0] - r0[0] * v0[2], r0[0] * v0[1] - r0[1] * v0[0]];
    const ev = [0, 1, 2].map((k) => ((v2 - mu / r) * r0[k] - rv * v0[k]) / mu);
    const e = Math.hypot(ev[0], ev[1], ev[2]);
    const a = 1 / (2 / r - v2 / mu);
    const P = ev.map((x) => x / e);
    const hLen = Math.hypot(h[0], h[1], h[2]);
    const Q = [(h[1] * P[2] - h[2] * P[1]) / hLen, (h[2] * P[0] - h[0] * P[2]) / hLen, (h[0] * P[1] - h[1] * P[0]) / hLen];
    // Current hyperbolic anomaly from r = a (1 − e cosh H) and the sign of r·v.
    const coshH0 = Math.max(1, (1 - r / a) / e);
    const H0 = Math.sign(rv || 1) * Math.acosh(coshH0);
    const n = Math.sqrt(mu / (-a) ** 3);
    const M = e * Math.sinh(H0) - H0 + n * dt;
    let H = Math.asinh(M / e);
    for (let i = 0; i < MAX_ITERATIONS; i++) {
        const delta = (e * Math.sinh(H) - H - M) / (e * Math.cosh(H) - 1);
        H -= delta;
        if (Math.abs(delta) < 1e-13 * Math.max(1, Math.abs(H))) {
            break;
        }
    }
    const absA = -a;
    const b = absA * Math.sqrt(e * e - 1);
    const x = absA * (e - Math.cosh(H));
    const y = b * Math.sinh(H);
    const scale = Math.sqrt(mu / absA) / (e * Math.cosh(H) - 1);
    const vx = -scale * Math.sinh(H);
    const vy = scale * Math.sqrt(e * e - 1) * Math.cosh(H);
    for (let k = 0; k < 3; k++) {
        outR[k] = x * P[k] + y * Q[k];
        outV[k] = vx * P[k] + vy * Q[k];
    }
}

/**
 * Starting chi for a hyperbola, from the asymptotic solution (Vallado, algorithm 8). Near t = 0 it falls back to the
 * straight-line guess.
 * @param {number} r0
 * @param {number} rv
 * @param {number} alpha
 * @param {number} sqrtMuT
 */
function hyperbolicGuess(r0, rv, alpha, sqrtMuT) {
    if (alpha === 0) {
        return sqrtMuT / r0;
    }
    const a = 1 / alpha;
    const sign = Math.sign(sqrtMuT) || 1;
    const argument = (-2 * alpha * sqrtMuT) / (rv + sign * Math.sqrt(-a) * (1 - r0 * alpha));
    const guess = sign * Math.sqrt(-a) * Math.log(argument);
    return Number.isFinite(guess) && Math.abs(guess) > Math.abs(sqrtMuT / r0) * 1e-3 ? guess : sqrtMuT / r0;
}

/**
 * The Stumpff series sum over k of (-z)^k / (2k + first)!, which avoids cancellation near z = 0.
 * @param {number} z
 * @param {number} first 2 for C, 3 for S
 */
function series(z, first) {
    let term = 1;
    for (let n = 2; n <= first; n++) {
        term /= n;
    }
    let sum = term;
    for (let k = 1; k < 10; k++) {
        term *= -z / ((2 * k + first - 1) * (2 * k + first));
        sum += term;
    }
    return sum;
}

/**
 * Rotates a perifocal (x toward periapsis) vector into the reference frame by node, inclination and argument of
 * periapsis: R_z(node) R_x(i) R_z(peri).
 * @param {Elements} el
 * @param {number} xp
 * @param {number} yp
 * @param {Vec3} out
 */
function perifocalToFrame(el, xp, yp, out) {
    const cO = Math.cos(el.node);
    const sO = Math.sin(el.node);
    const cw = Math.cos(el.peri);
    const sw = Math.sin(el.peri);
    const ci = Math.cos(el.i);
    const si = Math.sin(el.i);
    const x1 = cw * xp - sw * yp;
    const y1 = sw * xp + cw * yp;
    const y2 = ci * y1;
    const z2 = si * y1;
    out[0] = cO * x1 - sO * y2;
    out[1] = sO * x1 + cO * y2;
    out[2] = z2;
}

/**
 * @param {number} x
 * @param {number} lo
 * @param {number} hi
 */
function clamp(x, lo, hi) {
    return Math.min(hi, Math.max(lo, x));
}
