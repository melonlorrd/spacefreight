// The cockpit cabin round the pilot's seat: a closed shell with framed windows, racks, panels and the hatch.

import {builder, INTERIOR, MATERIAL, orientedBox} from './meshkit.js';

/** @typedef {import('./meshkit.js').Mesh} Mesh */

/** The cabin shell round the pilot's eye, closed all round, m. */
const CABIN_RADIUS = 1.75;

/** Cockpit windows by azimuth (+ is left) and elevation, rad: centre, half-width at the sill and at the head, sill, head. */
const COCKPIT_WINDOWS = [
    ...[-0.84, -0.42, 0, 0.42, 0.84].map((az) => ({az, low: 0.17, high: 0.14, from: -0.14, to: 0.3})),
    {az: -0.2, low: 0.16, high: 0.13, from: 0.5, to: 0.78},
    {az: 0.2, low: 0.16, high: 0.13, from: 0.5, to: 0.78},
    {az: -1.38, low: 0.11, high: 0.11, from: -0.05, to: 0.24},
    {az: 1.38, low: 0.11, high: 0.11, from: -0.05, to: 0.24},
];

/**
 * Whether a direction from the pilot's eye looks out through a window.
 * @param {number} az
 * @param {number} el
 */
function inWindow(az, el) {
    return COCKPIT_WINDOWS.some((w) => {
        if (el < w.from || el > w.to) {
            return false;
        }
        const half = w.low + ((w.high - w.low) * (el - w.from)) / (w.to - w.from);
        return Math.abs(az - w.az) < half;
    });
}

/**
 * A point on a window's edge: u across (0 right, 1 left), v up (0 sill, 1 head), as azimuth and elevation.
 * @param {(typeof COCKPIT_WINDOWS)[number]} w
 * @param {number} u
 * @param {number} v
 */
function windowEdge(w, u, v) {
    const el = w.from + (w.to - w.from) * v;
    const half = w.low + (w.high - w.low) * v;
    return [w.az - half + 2 * half * u, el];
}

/**
 * The pilot's surroundings in the nose: canopy struts framing the view, a console below with lit displays and side
 * bulkheads, in body coordinates around the seat at seat (x, y, z).
 * @param {number[]} seat
 * @returns {Mesh}
 */
export function cockpitMesh(seat) {
    const b = builder();
    const [x, y, z] = seat;
    const at = (/** @type {number} */ dx, /** @type {number} */ dy, /** @type {number} */ dz) => [x + dx, y + dy, z + dz];
    const dark = MATERIAL.dark + INTERIOR;
    const metal = MATERIAL.metal + INTERIOR;
    const hull = MATERIAL.hull + INTERIOR;
    const livery = MATERIAL.livery + INTERIOR;
    const screen = MATERIAL.screen + INTERIOR;
    const lamp = MATERIAL.port + INTERIOR;
    const toward = (/** @type {number} */ az, /** @type {number} */ el) => [
        Math.sin(az) * Math.cos(el),
        Math.sin(el),
        Math.cos(az) * Math.cos(el),
    ];
    const point = (/** @type {number} */ az, /** @type {number} */ el, /** @type {number} */ r) => {
        const d = toward(az, el);
        return at(d[0] * r, d[1] * r, d[2] * r);
    };
    /**
     * A box against the shell at (az, el): width along the wall, height up it, depth out of it, standing off the
     * shell by inset.
     */
    const onWall = (
        /** @type {number} */ az,
        /** @type {number} */ el,
        /** @type {number} */ inset,
        /** @type {number} */ width,
        /** @type {number} */ height,
        /** @type {number} */ depth,
        /** @type {number} */ material,
    ) => {
        const out = toward(az, el);
        const across = [Math.cos(az), 0, -Math.sin(az)];
        const up = [-Math.sin(az) * Math.sin(el), Math.cos(el), -Math.cos(az) * Math.sin(el)];
        orientedBox(b, point(az, el, CABIN_RADIUS - inset - depth / 2), [across, up, out], [width / 2, height / 2, depth / 2], material);
    };
    /** A panel of switches on the wall: a backing plate with a grid of toggles, some lit, and a display above. */
    const switchPanel = (
        /** @type {number} */ az,
        /** @type {number} */ el,
        /** @type {number} */ columns,
        /** @type {number} */ rows,
        /** @type {number} */ seed,
        /** @type {boolean} */ display,
    ) => {
        const pitch = 0.085;
        const width = columns * pitch + 0.08;
        const height = rows * pitch + 0.08 + (display ? 0.24 : 0);
        onWall(az, el, 0.04, width, height, 0.05, dark);
        const r = CABIN_RADIUS - 0.09;
        for (let row = 0; row < rows; row++) {
            for (let c = 0; c < columns; c++) {
                const du = (c - (columns - 1) / 2) * pitch;
                const dv = -height / 2 + 0.04 + (row + 0.5) * pitch;
                const k = (seed * 7 + row * 5 + c * 3) % 11;
                onWall(az + du / r, el + dv / r, 0.09, 0.035, 0.035, 0.03, k === 0 ? lamp : k < 3 ? livery : metal);
            }
        }
        if (display) {
            onWall(az, el + (height / 2 - 0.14) / r, 0.09, width - 0.1, 0.18, 0.01, screen);
        }
    };

    // Window frames: heavy, two layers.
    for (const pane of COCKPIT_WINDOWS) {
        const rim = [];
        for (let k = 0; k <= 6; k++) {
            rim.push(windowEdge(pane, k / 6, 0));
        }
        for (let k = 0; k <= 6; k++) {
            rim.push(windowEdge(pane, 1, k / 6));
        }
        for (let k = 0; k <= 6; k++) {
            rim.push(windowEdge(pane, 1 - k / 6, 1));
        }
        for (let k = 0; k <= 6; k++) {
            rim.push(windowEdge(pane, 0, 1 - k / 6));
        }
        for (let k = 0; k + 1 < rim.length; k++) {
            b.tube(
                point(rim[k][0], rim[k][1], CABIN_RADIUS - 0.04),
                point(rim[k + 1][0], rim[k + 1][1], CABIN_RADIUS - 0.04),
                0.045,
                metal,
            );
            b.tube(point(rim[k][0], rim[k][1], CABIN_RADIUS - 0.12), point(rim[k + 1][0], rim[k + 1][1], CABIN_RADIUS - 0.12), 0.03, dark);
        }
    }
    // Ribs from deck to roof between the racks, cable trays round the sides, and handholds.
    for (const az of [-2.4, -1.95, -1.2, 1.2, 1.95, 2.4]) {
        for (let j = 0; j < 12; j++) {
            const el0 = -1.0 + (2.3 * j) / 12;
            const el1 = -1.0 + (2.3 * (j + 1)) / 12;
            b.tube(point(az, el0, CABIN_RADIUS - 0.05), point(az, el1, CABIN_RADIUS - 0.05), 0.05, metal);
        }
    }
    for (const side of [-1, 1]) {
        for (const el of [-0.62, 0.86]) {
            for (let k = 0; k < 10; k++) {
                const az0 = side * (0.95 + (1.5 * k) / 10);
                const az1 = side * (0.95 + (1.5 * (k + 1)) / 10);
                b.tube(point(az0, el, CABIN_RADIUS - 0.1), point(az1, el, CABIN_RADIUS - 0.1), 0.035, dark);
            }
        }
        b.tube(point(side * 1.5, 0.35, CABIN_RADIUS - 0.12), point(side * 1.9, 0.35, CABIN_RADIUS - 0.12), 0.03, livery);
        // Two equipment racks on each side wall: switch panels and breaker rows with a display, floor to shoulder.
        switchPanel(side * 1.75, 0.0, 5, 6, 1 + side, true);
        switchPanel(side * 1.75, -0.48, 5, 3, 4 + side, false);
        switchPanel(side * 2.17, 0.1, 5, 5, 7 + side, true);
        switchPanel(side * 2.17, -0.45, 5, 4, 9 + side, false);
        // Overhead band of switch panels.
        for (const [k, az] of [0.85, 1.45, 2.05].entries()) {
            switchPanel(side * az, 1.02, 6, 2, 12 + k * 3 + side, false);
        }
        // Lockers either side of the hatch aft, with handles and a stowage display above.
        onWall(side * 2.66, -0.2, 0.0, 0.6, 1.5, 0.3, metal);
        for (const dy of [-0.35, 0.05, 0.45]) {
            onWall(side * 2.66, -0.2 + dy / CABIN_RADIUS, 0.3, 0.56, 0.01, 0.02, dark);
        }
        onWall(side * 2.5, -0.2, 0.34, 0.03, 0.2, 0.03, livery);
        switchPanel(side * 2.66, 0.62, 4, 1, 20 + side, true);
    }
    // The hatch aft: a round frame, the door with its handwheel, and handrails beside it.
    const hatch = (/** @type {number} */ angle, /** @type {number} */ radius, /** @type {number} */ r) => {
        const e = -0.1 + (radius * Math.sin(angle)) / r;
        const a = Math.PI + (radius * Math.cos(angle)) / r;
        return point(a, e, r);
    };
    for (let k = 0; k < 16; k++) {
        const a0 = (2 * Math.PI * k) / 16;
        const a1 = (2 * Math.PI * (k + 1)) / 16;
        b.tube(hatch(a0, 0.48, CABIN_RADIUS - 0.06), hatch(a1, 0.48, CABIN_RADIUS - 0.06), 0.06, metal);
        b.tube(hatch(a0, 0.16, CABIN_RADIUS - 0.16), hatch(a1, 0.16, CABIN_RADIUS - 0.16), 0.02, livery);
    }
    onWall(Math.PI, -0.1, 0.03, 0.8, 0.8, 0.04, dark);
    for (const a of [0, Math.PI / 2]) {
        b.tube(hatch(a, 0.16, CABIN_RADIUS - 0.16), hatch(a + Math.PI, 0.16, CABIN_RADIUS - 0.16), 0.015, livery);
    }
    for (const side of [-1, 1]) {
        b.tube(
            point(Math.PI + side * 0.36, -0.45, CABIN_RADIUS - 0.12),
            point(Math.PI + side * 0.36, 0.25, CABIN_RADIUS - 0.12),
            0.02,
            livery,
        );
    }
    // Main console: a slanted face with three displays under a glare shield.
    b.box(at(0, -0.95, 1.15), [2.4, 0.5, 0.7], 0, dark);
    const face = [at(1.15, -0.72, 0.8), at(-1.15, -0.72, 0.8), at(-1.15, -0.4, 1.32), at(1.15, -0.4, 1.32)];
    b.plate(face, metal);
    for (const dx of [-0.72, 0, 0.72]) {
        b.plate(
            [at(dx + 0.3, -0.66, 0.9), at(dx - 0.3, -0.66, 0.9), at(dx - 0.3, -0.45, 1.24), at(dx + 0.3, -0.45, 1.24)].map((p) =>
                p.map((c, k) => c + [0, 0.012, -0.008][k]),
            ),
            screen,
        );
    }
    b.box(at(0, -0.33, 1.38), [2.3, 0.06, 0.22], 0, dark);
    for (let k = 0; k < 9; k++) {
        b.box(at(-0.8 + k * 0.2, -0.76, 0.86), [0.05, 0.02, 0.05], 0, k % 3 === 0 ? lamp : dark);
    }
    // Side consoles at the pilot's hands: a sidestick to the right, the throttle to the left (+x is left).
    for (const side of [-1, 1]) {
        b.box(at(side * 0.78, -0.82, 0.3), [0.42, 0.18, 1.0], 0, dark);
        for (let k = 0; k < 4; k++) {
            b.box(at(side * 0.78, -0.72, 0.0 + k * 0.2), [0.3, 0.02, 0.06], 0, k === 1 ? screen : metal);
        }
    }
    b.strut(at(-0.78, -0.72, 0.45), at(-0.76, -0.5, 0.5), 0.05, dark);
    b.box(at(-0.76, -0.47, 0.5), [0.08, 0.1, 0.09], 0, dark);
    b.strut(at(0.78, -0.72, 0.35), at(0.78, -0.58, 0.48), 0.06, dark);
    b.box(at(0.78, -0.56, 0.49), [0.16, 0.06, 0.08], 0, livery);
    // The crash couch: seat pan, leg rest, side bolsters, a reclined back and a headrest below the eye.
    b.box(at(0, -1.0, 0.2), [0.62, 0.16, 0.7], 0, dark);
    b.plate([at(0.3, -0.95, 0.55), at(-0.3, -0.95, 0.55), at(-0.3, -1.05, 1.0), at(0.3, -1.05, 1.0)], hull);
    for (const side of [-1, 1]) {
        b.box(at(side * 0.38, -0.85, 0.15), [0.1, 0.2, 0.8], 0, hull);
    }
    b.plate([at(-0.3, -0.92, -0.12), at(0.3, -0.92, -0.12), at(0.27, -0.35, -0.32), at(-0.27, -0.35, -0.32)], hull);
    b.box(at(0, -0.27, -0.36), [0.3, 0.16, 0.1], 0, dark);
    // Deck grating, and the overhead panel above the couch.
    b.box(at(0, -1.25, 0.0), [2.4, 0.06, 2.4], 0, dark);
    for (let k = -5; k <= 5; k++) {
        b.box(at(k * 0.2, -1.21, 0.0), [0.02, 0.02, 2.3], 0, metal);
    }
    b.plate([at(0.6, 1.36, 0.0), at(-0.6, 1.36, 0.0), at(-0.6, 1.2, 0.55), at(0.6, 1.2, 0.55)], dark);
    for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 6; c++) {
            b.box(at(-0.45 + c * 0.18, 1.3 - r * 0.08, 0.15 + r * 0.25), [0.04, 0.03, 0.04], 0, (r + c) % 4 === 0 ? lamp : metal);
        }
    }
    // The pressure shell, closed all round; only the windows are open. Built last, so the equipment in front of it
    // is drawn first and the shell behind fails the depth test unshaded.
    const columns = 64;
    const rows = 32;
    for (let i = 0; i < columns; i++) {
        for (let j = 0; j < rows; j++) {
            const az0 = -Math.PI + (2 * Math.PI * i) / columns;
            const az1 = -Math.PI + (2 * Math.PI * (i + 1)) / columns;
            const el0 = -Math.PI / 2 + (Math.PI * j) / rows;
            const el1 = -Math.PI / 2 + (Math.PI * (j + 1)) / rows;
            if (inWindow((az0 + az1) / 2, (el0 + el1) / 2)) {
                continue;
            }
            b.plate(
                [
                    point(az0, el0, CABIN_RADIUS),
                    point(az1, el0, CABIN_RADIUS),
                    point(az1, el1, CABIN_RADIUS),
                    point(az0, el1, CABIN_RADIUS),
                ],
                hull,
            );
        }
    }
    return b.build();
}
