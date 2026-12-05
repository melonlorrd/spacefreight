// Adaptive Dormand–Prince RK5(4): integrates y' = f(t, y) over an interval with error-controlled substeps.
//
// Source: J. R. Dormand and P. J. Prince, "A family of embedded Runge–Kutta formulae" (1980); step control after
// Hairer, Nørsett and Wanner, "Solving Ordinary Differential Equations I", section II.4.

const C = [0, 1 / 5, 3 / 10, 4 / 5, 8 / 9, 1, 1];
const A = [
    [],
    [1 / 5],
    [3 / 40, 9 / 40],
    [44 / 45, -56 / 15, 32 / 9],
    [19372 / 6561, -25360 / 2187, 64448 / 6561, -212 / 729],
    [9017 / 3168, -355 / 33, 46732 / 5247, 49 / 176, -5103 / 18656],
    [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84],
];
/** Fifth-order weights minus the embedded fourth-order ones: the local error estimate. */
const E = [71 / 57600, 0, -71 / 16695, 71 / 1920, -17253 / 339200, 22 / 525, -1 / 40];
const SAFETY = 0.9;
const MIN_FACTOR = 0.2;
const MAX_FACTOR = 5;

/**
 * @typedef {(t: number, y: Float64Array, out: Float64Array) => void} Derivative
 * @typedef {{tolerance: Float64Array, maxStep: number, maxSteps: number}} IntegratorOptions
 */

/**
 * Advances y from t over dt (which may be negative) in place. h is the step size to try first, typically the one the
 * previous call returned; the return value is the step size to try next. Throws if dt cannot be covered within
 * maxSteps, rather than silently returning a wrong state.
 * @param {Derivative} f
 * @param {number} t
 * @param {Float64Array} y
 * @param {number} dt
 * @param {number} h
 * @param {IntegratorOptions} options tolerance holds an absolute error allowance per component
 */
export function integrate(f, t, y, dt, h, options) {
    if (dt === 0) {
        return h;
    }
    const n = y.length;
    const direction = Math.sign(dt);
    const k = Array.from({length: 7}, () => new Float64Array(n));
    const stage = new Float64Array(n);
    const next = new Float64Array(n);
    const end = t + dt;
    let time = t;
    let step = Math.min(Math.abs(h) || Math.abs(dt), options.maxStep, Math.abs(dt));
    f(time, y, k[0]);
    for (let count = 0; ; count++) {
        if (count >= options.maxSteps) {
            throw new Error(`integrator needed more than ${options.maxSteps} steps for dt=${dt} (last step ${step})`);
        }
        const remaining = Math.abs(end - time);
        const last = step >= remaining;
        const hSigned = direction * (last ? remaining : step);
        for (let s = 1; s < 7; s++) {
            for (let i = 0; i < n; i++) {
                let sum = 0;
                for (let j = 0; j < s; j++) {
                    sum += A[s][j] * k[j][i];
                }
                stage[i] = y[i] + hSigned * sum;
            }
            f(time + C[s] * hSigned, stage, k[s]);
        }
        // Stage 7 is evaluated at the fifth-order solution, so stage holds next.
        let error = 0;
        for (let i = 0; i < n; i++) {
            next[i] = stage[i];
            let e = 0;
            for (let j = 0; j < 7; j++) {
                e += E[j] * k[j][i];
            }
            error = Math.max(error, Math.abs(hSigned * e) / options.tolerance[i]);
        }
        const factor = error === 0 ? MAX_FACTOR : Math.min(MAX_FACTOR, Math.max(MIN_FACTOR, SAFETY * error ** -0.2));
        if (error <= 1) {
            y.set(next);
            time = last ? end : time + hSigned;
            // First same as last: the seventh stage is the next step's first.
            const first = k[0];
            k[0] = k[6];
            k[6] = first;
            const proposed = Math.min(options.maxStep, Math.abs(hSigned) * factor);
            if (last) {
                return Math.max(proposed, step);
            }
            step = proposed;
        } else {
            step = Math.abs(hSigned) * factor;
        }
    }
}
