// Draws the HUD overlay on a 2D canvas from what core/hud.js prepared. Everything has a zone and nothing overlaps:
// the status strip across the top, the next-step hint and notices at the top centre, a column of panels on each side,
// a banner in the middle for loss or pause, and modal screens over a dimmed view. Orbit paths and markers lie
// beneath, and a marker that would sit under a panel is not drawn. From the cockpit the panels become console MFDs.

/**
 * @typedef {import('../types.js').Hud} Hud
 * @typedef {import('../types.js').Marker} Marker
 * @typedef {import('../types.js').Panel} Panel
 * @typedef {import('../types.js').Row} Row
 * @typedef {import('../types.js').Screen} Screen
 * @typedef {import('../types.js').Tone} Tone
 * @typedef {{x: number, y: number, w: number, h: number}} Rect
 * @typedef {{ink: string, dim: string, faint: string, title: string, fill: string, edge: string, track: string,
 *   good: string, caution: string, warning: string}} Palette
 */

const FAMILY = '"JetBrains Mono", "SF Mono", Menlo, Consolas, monospace';
const VALUE_FONT = `400 12px ${FAMILY}`;
const LABEL_FONT = `500 10.5px ${FAMILY}`;
const TITLE_FONT = `600 11px ${FAMILY}`;
const SECTION_FONT = `600 9.5px ${FAMILY}`;
const MARKER_FONT = `500 11px ${FAMILY}`;
const BANNER_FONT = `600 17px ${FAMILY}`;
const SCREEN_TITLE_FONT = `600 14px ${FAMILY}`;

/** Space around the screen's edge, between panels, and inside them, px. */
const EDGE = 16;
const GAP = 10;
const PAD = 12;
const RADIUS = 8;
/** Column width, and the least room left between the columns for markers and notices. */
const COLUMN = 272;
const CENTRE_MIN = 240;
/** Greatest width of the hint and notices box, px. */
const PILL_WIDTH = 560;
/** Row heights: a title, a value, a value with a gauge, a section heading, a line of text. */
const TITLE_HEIGHT = 28;
const ROW = 18;
const GAUGE_ROW = 22;
const SECTION_ROW = 22;

/** @type {Palette} */
const FLIGHT = {
    ink: 'rgba(222, 232, 228, 0.94)',
    dim: 'rgba(168, 186, 182, 0.66)',
    faint: 'rgba(168, 186, 182, 0.38)',
    title: 'rgba(236, 184, 104, 0.96)',
    fill: 'rgba(8, 12, 14, 0.78)',
    edge: 'rgba(176, 196, 192, 0.16)',
    track: 'rgba(176, 196, 192, 0.14)',
    good: 'rgba(132, 220, 166, 0.96)',
    caution: 'rgba(244, 192, 92, 0.98)',
    warning: 'rgba(246, 98, 78, 0.98)',
};

/** The cockpit's displays: green on black glass. */
/** @type {Palette} */
const MFD = {
    ...FLIGHT,
    ink: 'rgba(160, 240, 196, 0.95)',
    dim: 'rgba(120, 200, 156, 0.62)',
    faint: 'rgba(120, 200, 156, 0.34)',
    title: 'rgba(190, 255, 214, 0.98)',
    fill: 'rgba(4, 14, 9, 0.86)',
    edge: 'rgba(120, 220, 160, 0.3)',
    track: 'rgba(120, 220, 160, 0.16)',
};

const PATH_COLOURS = {
    orbit: 'rgba(150, 170, 190, 0.35)',
    moon: 'rgba(150, 170, 190, 0.2)',
    ship: 'rgba(236, 184, 104, 0.85)',
    target: 'rgba(120, 200, 230, 0.7)',
    fleet: 'rgba(140, 210, 150, 0.6)',
};

/**
 * Draws the HUD at CSS pixel size width x height on a context already scaled for the device pixel ratio.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Hud} hud
 * @param {number} width
 * @param {number} height
 * @param {{top: number, bottom: number}} [inset] space taken by on-screen controls, kept clear
 */
export function drawHud(ctx, hud, width, height, inset = {top: 0, bottom: 0}) {
    ctx.clearRect(0, 0, width, height);
    ctx.textBaseline = 'alphabetic';
    drawPaths(ctx, hud);
    if (hud.screen) {
        // Dim the whole view behind a screen, evenly; the status strip is drawn on top afterwards.
        ctx.fillStyle = 'rgba(2, 4, 6, 0.45)';
        ctx.fillRect(0, 0, width, height);
    }
    const touch = inset.bottom > 0;
    const top = Math.max(EDGE, inset.top + 8);
    const bottom = height - Math.max(EDGE, inset.bottom + 8) - (touch ? 0 : 18);
    /** @type {Rect[]} */
    const taken = [];
    taken.push(...drawStatus(ctx, hud, width, top));
    const columnsTop = top + 46;
    if (hud.screen) {
        // A modal screen stands alone over the view: only the status strip stays behind it.
        drawScreen(ctx, hud.screen, width, height, columnsTop, bottom);
        return;
    }
    let centre = {left: EDGE, right: width - EDGE};
    if (hud.view === 'cockpit') {
        taken.push(...drawConsole(ctx, [...hud.left, ...hud.right], width, bottom, columnsTop));
    } else {
        const placed = drawColumns(ctx, hud, width, columnsTop, bottom);
        taken.push(...placed.rects);
        centre = placed.centre;
    }
    taken.push(...drawCentre(ctx, hud, centre, columnsTop));
    if (hud.banner) {
        taken.push(drawBanner(ctx, hud.banner, width, height));
    }
    drawMarkers(ctx, hud.markers, taken, width);
    if (!touch) {
        ctx.font = LABEL_FONT;
        ctx.fillStyle = FLIGHT.faint;
        ctx.textAlign = 'right';
        ctx.fillText('H  CONTROLS', width - EDGE, height - EDGE);
    }
    if (hud.alert) {
        ctx.strokeStyle = 'rgba(246, 98, 78, 0.55)';
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, width - 2, height - 2);
    }
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {Hud} hud
 */
function drawPaths(ctx, hud) {
    for (const path of hud.paths) {
        ctx.strokeStyle = PATH_COLOURS[path.kind];
        ctx.lineWidth = path.kind === 'ship' ? 1.5 : 1;
        for (const segment of path.segments) {
            ctx.beginPath();
            ctx.moveTo(segment[0][0], segment[0][1]);
            for (let i = 1; i < segment.length; i++) {
                ctx.lineTo(segment[i][0], segment[i][1]);
            }
            ctx.stroke();
        }
    }
}

/**
 * The status strip: date and warp on the left, money, standing and camera on the right, each a small label over a
 * value. Items that do not fit are left out from the right.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Hud} hud
 * @param {number} width
 * @param {number} top
 * @returns {Rect[]}
 */
function drawStatus(ctx, hud, width, top) {
    /** @type {Rect[]} */
    const rects = [];
    const item = (/** @type {{label: string, value: string, tone?: Tone}} */ it) => {
        ctx.font = VALUE_FONT;
        const valueWidth = ctx.measureText(it.value).width;
        ctx.font = LABEL_FONT;
        return Math.max(valueWidth, ctx.measureText(it.label).width);
    };
    // Measure first, then back each side with glass so the strip reads over a sunlit hull.
    const left = [];
    let x = EDGE + PAD;
    for (const it of hud.status.left) {
        left.push({it, x});
        x += item(it) + 22;
    }
    const leftEnd = x - 22 + PAD;
    const right = [];
    let r = width - EDGE - PAD;
    for (const it of [...hud.status.right].reverse()) {
        const w = item(it);
        if (r - w < leftEnd + 60) {
            break;
        }
        right.push({it, x: r});
        r -= w + 22;
    }
    const rightStart = r + 22 - PAD;
    if (left.length > 0) {
        roundedBox(ctx, EDGE, top - 4, leftEnd - EDGE, 40, FLIGHT.fill, FLIGHT.edge);
        rects.push({x: EDGE, y: top - 4, w: leftEnd - EDGE, h: 40});
    }
    if (right.length > 0) {
        roundedBox(ctx, rightStart, top - 4, width - EDGE - rightStart, 40, FLIGHT.fill, FLIGHT.edge);
        rects.push({x: rightStart, y: top - 4, w: width - EDGE - rightStart, h: 40});
    }
    for (const {it, x: at} of left) {
        drawStatusItem(ctx, it, at, top + 2, 'left');
    }
    for (const {it, x: at} of right) {
        drawStatusItem(ctx, it, at, top + 2, 'right');
    }
    return rects;
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {{label: string, value: string, tone?: Tone}} it
 * @param {number} x
 * @param {number} top
 * @param {CanvasTextAlign} align
 */
function drawStatusItem(ctx, it, x, top, align) {
    ctx.textAlign = align;
    if (it.label) {
        ctx.font = SECTION_FONT;
        ctx.fillStyle = FLIGHT.faint;
        ctx.fillText(it.label, x, top + 9);
    }
    ctx.font = VALUE_FONT;
    ctx.fillStyle = toneColour(FLIGHT, it.tone);
    ctx.fillText(it.value, x, top + (it.label ? 25 : 17));
}

/**
 * The two columns of panels. A panel that does not fit shows only its title; one that cannot even do that is left
 * out. On a narrow screen everything goes in one column, most urgent first.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Hud} hud
 * @param {number} width
 * @param {number} top
 * @param {number} bottom
 */
function drawColumns(ctx, hud, width, top, bottom) {
    const w = Math.min(COLUMN, (width - 2 * EDGE - 2 * GAP - CENTRE_MIN) / 2);
    /** @type {Rect[]} */
    const rects = [];
    if (w < 200) {
        const single = Math.min(COLUMN, width - 2 * EDGE);
        const urgent = hud.right.filter((p) => p.tone);
        const rest = hud.right.filter((p) => !p.tone);
        const panels = [...urgent, ...hud.left.slice(0, 1), ...rest, ...hud.left.slice(1)];
        rects.push(...stack(ctx, panels, EDGE, top, bottom, single));
        return {rects, centre: {left: EDGE + single + GAP, right: width - EDGE}};
    }
    // The right column goes first, so caution, target and autopilot keep their places; a left panel that does not fit
    // its own column goes under the right one's panels if there is room there.
    const columns = [
        {x: EDGE, y: top},
        {x: width - EDGE - w, y: top},
    ];
    for (const [side, panels] of /** @type {const} */ ([
        [1, hud.right],
        [0, hud.left],
    ])) {
        for (const panel of panels) {
            const full = panelHeight(panel);
            const own = columns[side];
            const other = columns[1 - side];
            const into = own.y + full <= bottom ? own : other.y + full <= bottom ? other : null;
            if (into) {
                rects.push(drawPanel(ctx, panel, into.x, into.y, w, FLIGHT, false));
                into.y += full + GAP;
            } else if (own.y + TITLE_HEIGHT <= bottom) {
                rects.push(drawPanel(ctx, panel, own.x, own.y, w, FLIGHT, true));
                own.y += TITLE_HEIGHT + GAP;
            }
        }
    }
    return {rects, centre: {left: EDGE + w + GAP, right: width - EDGE - w - GAP}};
}

/**
 * Panels one under another from top, as many as fit above bottom.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Panel[]} panels
 * @param {number} x
 * @param {number} top
 * @param {number} bottom
 * @param {number} w
 * @returns {Rect[]}
 */
function stack(ctx, panels, x, top, bottom, w) {
    /** @type {Rect[]} */
    const rects = [];
    let y = top;
    for (const panel of panels) {
        const full = panelHeight(panel);
        if (y + full <= bottom) {
            rects.push(drawPanel(ctx, panel, x, y, w, FLIGHT, false));
            y += full + GAP;
        } else if (y + TITLE_HEIGHT <= bottom) {
            rects.push(drawPanel(ctx, panel, x, y, w, FLIGHT, true));
            y += TITLE_HEIGHT + GAP;
        }
    }
    return rects;
}

/**
 * The cockpit console: every panel on its own display along the bottom, as many to a row as fit, each row as tall as
 * its tallest display. Rows that would rise above the top are left out.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Panel[]} panels
 * @param {number} width
 * @param {number} bottom
 * @param {number} top
 * @returns {Rect[]}
 */
function drawConsole(ctx, panels, width, bottom, top) {
    const columns = Math.max(1, Math.min(panels.length, 4, Math.floor((width - 2 * EDGE + GAP) / (COLUMN + GAP))));
    const w = Math.min(COLUMN + 40, (width - 2 * EDGE - GAP * (columns - 1)) / columns);
    const rows = [];
    for (let i = 0; i < panels.length; i += columns) {
        rows.push(panels.slice(i, i + columns));
    }
    const heights = rows.map((row) => Math.max(...row.map(panelHeight)));
    let y = bottom;
    const placed = [];
    for (let r = rows.length - 1; r >= 0; r--) {
        y -= heights[r];
        placed.unshift({row: rows[r], y, h: heights[r]});
        y -= GAP;
    }
    /** @type {Rect[]} */
    const rects = [];
    for (const {row, y: rowY, h} of placed) {
        if (rowY < top) {
            continue;
        }
        const left = (width - (row.length * w + (row.length - 1) * GAP)) / 2;
        for (const [c, panel] of row.entries()) {
            rects.push(drawPanel(ctx, panel, left + c * (w + GAP), rowY, w, MFD, false, h));
        }
    }
    return rects;
}

/** @param {Panel} panel */
function panelHeight(panel) {
    let h = TITLE_HEIGHT + PAD - 4;
    for (const row of panel.rows) {
        h += rowHeight(row);
    }
    return h;
}

/** @param {Row} row */
function rowHeight(row) {
    if ('section' in row) {
        return SECTION_ROW;
    }
    return 'gauge' in row && row.gauge !== undefined ? GAUGE_ROW : ROW;
}

/**
 * A panel: rounded glass, a title over a hairline, then its rows.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Panel} panel
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {Palette} palette
 * @param {boolean} collapsed only the title
 * @param {number} [fixedHeight]
 * @returns {Rect}
 */
function drawPanel(ctx, panel, x, y, w, palette, collapsed, fixedHeight) {
    const h = collapsed ? TITLE_HEIGHT : (fixedHeight ?? panelHeight(panel));
    const tone = panel.tone ? toneColour(palette, panel.tone) : null;
    roundedBox(ctx, x, y, w, h, palette.fill, tone ?? palette.edge);
    ctx.textAlign = 'left';
    ctx.font = TITLE_FONT;
    ctx.fillStyle = tone ?? palette.title;
    ctx.fillText(fit(ctx, panel.title + (collapsed ? '  ···' : ''), w - 2 * PAD), x + PAD, y + 18);
    if (collapsed) {
        return {x, y, w, h};
    }
    ctx.fillStyle = palette.edge;
    ctx.fillRect(x + PAD, y + TITLE_HEIGHT - 4, w - 2 * PAD, 1);
    let rowY = y + TITLE_HEIGHT;
    for (const row of panel.rows) {
        drawRow(ctx, row, x + PAD, rowY, w - 2 * PAD, palette);
        rowY += rowHeight(row);
    }
    return {x, y, w, h};
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {Row} row
 * @param {number} x
 * @param {number} y top of the row
 * @param {number} w
 * @param {Palette} palette
 */
function drawRow(ctx, row, x, y, w, palette) {
    if ('section' in row) {
        ctx.font = SECTION_FONT;
        ctx.fillStyle = palette.faint;
        ctx.textAlign = 'left';
        ctx.fillText(row.section, x, y + 15);
        const end = x + ctx.measureText(row.section).width + 8;
        ctx.fillStyle = palette.track;
        ctx.fillRect(end, y + 11, x + w - end, 1);
        return;
    }
    if ('text' in row) {
        ctx.font = VALUE_FONT;
        ctx.fillStyle = toneColour(palette, row.tone);
        ctx.textAlign = 'left';
        ctx.fillText(fit(ctx, row.text, w), x, y + 13);
        return;
    }
    const colour = toneColour(palette, row.tone);
    ctx.font = LABEL_FONT;
    ctx.fillStyle = palette.dim;
    ctx.textAlign = 'left';
    const label = fit(ctx, row.label, w * 0.62);
    ctx.fillText(label, x, y + 13);
    const labelWidth = ctx.measureText(label).width + 10;
    let right = x + w;
    ctx.textAlign = 'right';
    if (row.unit) {
        ctx.font = LABEL_FONT;
        ctx.fillStyle = palette.dim;
        ctx.fillText(row.unit, right, y + 13);
        right -= ctx.measureText(row.unit).width + 5;
    }
    ctx.font = VALUE_FONT;
    ctx.fillStyle = colour;
    ctx.fillText(fit(ctx, row.value, right - x - labelWidth), right, y + 13);
    if (row.gauge !== undefined) {
        const g = Math.max(0, Math.min(1, row.gauge));
        ctx.fillStyle = palette.track;
        ctx.fillRect(x, y + 17, w, 2);
        ctx.fillStyle = row.tone && row.tone !== 'normal' && row.tone !== 'dim' ? colour : palette.dim;
        ctx.fillRect(x, y + 17, w * g, 2);
    }
}

/**
 * The next-step hint and the notices in one box, centred between the columns: as wide as its longest line, up to
 * PILL_WIDTH, with the hint on top and the notices under a hairline.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Hud} hud
 * @param {{left: number, right: number}} centre
 * @param {number} top
 * @returns {Rect[]}
 */
function drawCentre(ctx, hud, centre, top) {
    const notices = hud.notices.slice(-4);
    if (!hud.hint && notices.length === 0) {
        return [];
    }
    ctx.font = SECTION_FONT;
    const tag = 'NEXT';
    const tagWidth = ctx.measureText(tag).width + 10;
    ctx.font = VALUE_FONT;
    const room = Math.min(centre.right - centre.left, PILL_WIDTH);
    const widest = Math.max(
        hud.hint ? ctx.measureText(hud.hint).width + tagWidth : 0,
        ...notices.map((n) => ctx.measureText(n.text).width),
    );
    const w = Math.min(room, widest + 2 * PAD);
    const rows = (hud.hint ? 1 : 0) + notices.length;
    const gap = hud.hint && notices.length > 0 ? 7 : 0;
    const h = rows * 22 + gap + 10;
    const x = (centre.left + centre.right) / 2 - w / 2;
    roundedBox(ctx, x, top, w, h, FLIGHT.fill, FLIGHT.edge);
    ctx.textAlign = 'left';
    let y = top + 21;
    if (hud.hint) {
        ctx.font = SECTION_FONT;
        ctx.fillStyle = FLIGHT.title;
        ctx.fillText(tag, x + PAD, y);
        ctx.font = VALUE_FONT;
        ctx.fillStyle = FLIGHT.ink;
        ctx.fillText(fit(ctx, hud.hint, w - 2 * PAD - tagWidth), x + PAD + tagWidth, y);
        y += 22;
        if (notices.length > 0) {
            ctx.fillStyle = FLIGHT.edge;
            ctx.fillRect(x + PAD, y - 13, w - 2 * PAD, 1);
            y += gap;
        }
    }
    ctx.font = VALUE_FONT;
    for (const notice of notices) {
        ctx.fillStyle = toneColour(FLIGHT, notice.tone);
        ctx.fillText(fit(ctx, notice.text, w - 2 * PAD), x + PAD, y);
        y += 22;
    }
    return [{x, y: top, w, h}];
}

/**
 * A banner across the middle: a lost ship, a blackout, a pause.
 * @param {CanvasRenderingContext2D} ctx
 * @param {NonNullable<Hud['banner']>} banner
 * @param {number} width
 * @param {number} height
 * @returns {Rect}
 */
function drawBanner(ctx, banner, width, height) {
    ctx.font = BANNER_FONT;
    const titleWidth = ctx.measureText(banner.title).width;
    ctx.font = VALUE_FONT;
    const w = Math.min(width - 2 * EDGE, Math.max(titleWidth, ...banner.lines.map((l) => ctx.measureText(l).width)) + 4 * PAD);
    const h = 44 + banner.lines.length * ROW + PAD;
    const x = (width - w) / 2;
    const y = height * 0.42 - h / 2;
    const colour = toneColour(FLIGHT, banner.tone);
    roundedBox(ctx, x, y, w, h, 'rgba(6, 8, 10, 0.82)', colour);
    ctx.textAlign = 'center';
    ctx.font = BANNER_FONT;
    ctx.fillStyle = banner.tone === 'normal' ? FLIGHT.title : colour;
    ctx.fillText(banner.title, width / 2, y + 30);
    ctx.font = VALUE_FONT;
    for (const [i, line] of banner.lines.entries()) {
        ctx.fillStyle = i === banner.lines.length - 1 ? FLIGHT.ink : FLIGHT.dim;
        ctx.fillText(fit(ctx, line, w - 2 * PAD), width / 2, y + 52 + i * ROW);
    }
    return {x, y, w, h};
}

/**
 * Brackets and labels for bodies, the ship and the target, and the velocity markers. One whose bracket would sit
 * under a panel or pill is not drawn; one whose label would, loses its label.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Marker[]} markers
 * @param {Rect[]} taken
 * @param {number} width
 */
function drawMarkers(ctx, markers, taken, width) {
    const hits = (/** @type {Rect} */ r) => taken.some((t) => r.x < t.x + t.w && t.x < r.x + r.w && r.y < t.y + t.h && t.y < r.y + r.h);
    ctx.font = MARKER_FONT;
    for (const marker of markers) {
        if (hits({x: marker.x - 13, y: marker.y - 13, w: 26, h: 26})) {
            continue;
        }
        const labelWidth = Math.max(ctx.measureText(marker.label).width, ctx.measureText(marker.detail).width);
        // Near the right edge the label goes on the bracket's left.
        const flip = marker.x + 10 + labelWidth > width - EDGE;
        const labelX = flip ? marker.x - 10 - labelWidth : marker.x + 10;
        const labelled = marker.label !== '' && !hits({x: labelX, y: marker.y - 16, w: labelWidth, h: 28});
        drawMarker(ctx, marker, labelled, flip);
    }
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {Marker} marker
 * @param {boolean} labelled
 * @param {boolean} flip label on the left
 */
function drawMarker(ctx, marker, labelled, flip) {
    const {x, y} = marker;
    ctx.lineWidth = 1;
    if (marker.kind === 'prograde' || marker.kind === 'retrograde') {
        ctx.strokeStyle = marker.kind === 'prograde' ? 'rgba(170, 230, 150, 0.85)' : 'rgba(230, 170, 120, 0.85)';
        ctx.beginPath();
        ctx.arc(x, y, 7, 0, Math.PI * 2);
        if (marker.kind === 'prograde') {
            ctx.moveTo(x, y - 7);
            ctx.lineTo(x, y - 12);
            ctx.moveTo(x - 7, y);
            ctx.lineTo(x - 12, y);
            ctx.moveTo(x + 7, y);
            ctx.lineTo(x + 12, y);
        } else {
            ctx.moveTo(x - 5, y - 5);
            ctx.lineTo(x + 5, y + 5);
            ctx.moveTo(x + 5, y - 5);
            ctx.lineTo(x - 5, y + 5);
        }
        ctx.stroke();
        return;
    }
    if (marker.kind === 'thrust') {
        // A chevron pointing the way the drive pushes.
        ctx.strokeStyle = FLIGHT.caution;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x - 8, y + 5);
        ctx.lineTo(x, y - 5);
        ctx.lineTo(x + 8, y + 5);
        ctx.moveTo(x - 8, y + 10);
        ctx.lineTo(x, y);
        ctx.lineTo(x + 8, y + 10);
        ctx.stroke();
        if (labelled) {
            ctx.font = MARKER_FONT;
            ctx.textAlign = flip ? 'right' : 'left';
            ctx.fillStyle = FLIGHT.caution;
            ctx.fillText(marker.label, flip ? x - 12 : x + 12, y - 3);
            ctx.fillStyle = FLIGHT.faint;
            ctx.fillText(marker.detail, flip ? x - 12 : x + 12, y + 10);
        }
        return;
    }
    if (marker.kind === 'missile' || marker.kind === 'own-missile') {
        // A small filled diamond: red for theirs, amber for yours.
        ctx.fillStyle = marker.kind === 'missile' ? FLIGHT.warning : FLIGHT.caution;
        ctx.beginPath();
        ctx.moveTo(x, y - 4);
        ctx.lineTo(x + 4, y);
        ctx.lineTo(x, y + 4);
        ctx.lineTo(x - 4, y);
        ctx.closePath();
        ctx.fill();
        return;
    }
    if (marker.kind === 'lead') {
        // Where to aim the coilgun: a ring with a dot.
        ctx.strokeStyle = FLIGHT.warning;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, 9, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = FLIGHT.warning;
        ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
        ctx.font = MARKER_FONT;
        ctx.textAlign = 'left';
        ctx.fillText('LEAD', x + 13, y + 4);
        return;
    }
    if (marker.kind === 'traffic') {
        // A small diamond: another ship's drive, seen from afar.
        ctx.strokeStyle = 'rgba(150, 200, 230, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, y - 4);
        ctx.lineTo(x + 4, y);
        ctx.lineTo(x, y + 4);
        ctx.lineTo(x - 4, y);
        ctx.closePath();
        ctx.stroke();
        if (labelled) {
            ctx.font = MARKER_FONT;
            ctx.textAlign = flip ? 'right' : 'left';
            ctx.fillStyle = 'rgba(150, 200, 230, 0.6)';
            ctx.fillText(marker.label, flip ? x - 9 : x + 9, y - 3);
            ctx.fillStyle = FLIGHT.faint;
            ctx.fillText(marker.detail, flip ? x - 9 : x + 9, y + 10);
        }
        return;
    }
    const colour =
        marker.kind === 'hostile'
            ? FLIGHT.warning
            : marker.kind === 'ship'
              ? FLIGHT.title
              : marker.kind === 'fleet'
                ? PATH_COLOURS.fleet
                : FLIGHT.dim;
    ctx.strokeStyle = colour;
    const s = 6;
    const k = 3;
    ctx.beginPath();
    for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
    ]) {
        ctx.moveTo(x + sx * s, y + sy * (s - k));
        ctx.lineTo(x + sx * s, y + sy * s);
        ctx.lineTo(x + sx * (s - k), y + sy * s);
    }
    ctx.stroke();
    if (!labelled) {
        return;
    }
    ctx.font = MARKER_FONT;
    ctx.textAlign = flip ? 'right' : 'left';
    const tx = flip ? x - 10 : x + 10;
    ctx.fillStyle = colour;
    ctx.fillText(marker.label, tx, y - 3);
    ctx.fillStyle = FLIGHT.faint;
    ctx.fillText(marker.detail, tx, y + 10);
}

/**
 * A modal screen over a dimmed view: title, subtitle, rows of choices with key chips, and a footer. Rows that do not
 * fit are cut, with a note saying so.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Screen} screen
 * @param {number} width
 * @param {number} height
 * @param {number} top
 * @param {number} bottom
 */
function drawScreen(ctx, screen, width, height, top, bottom) {
    // Key chips fit their keys; the text column starts after the widest chip.
    ctx.font = LABEL_FONT;
    const chip = Math.max(22, ...screen.rows.map((row) => ('key' in row ? ctx.measureText(row.key).width + 14 : 0)));
    const keyWidth = chip + 10;
    ctx.font = VALUE_FONT;
    let columnWidth = Math.max(340, screen.subtitle ? ctx.measureText(screen.subtitle).width : 0);
    for (const row of screen.rows) {
        if ('text' in row) {
            const detail = 'detail' in row && row.detail ? ctx.measureText(row.detail).width + 24 : 0;
            columnWidth = Math.max(columnWidth, ctx.measureText(row.text).width + ('key' in row ? keyWidth : 0) + detail);
        }
    }
    const rowHeights = screen.rows.map((row) => ('gap' in row ? 10 : 'section' in row ? SECTION_ROW + 2 : 'key' in row ? 24 : ROW + 2));
    const total = rowHeights.reduce((a, b) => a + b, 0);
    const head = screen.subtitle ? 58 : 42;
    const foot = 34;
    const room = bottom - top - head - foot;
    const gutter = 3 * PAD;
    // Too tall for one column and wide enough for two: split at the section heading nearest the middle.
    let split = screen.rows.length;
    const available = width - 2 * EDGE - 4 * PAD;
    if (total > room && available >= 2 * 360 + gutter) {
        columnWidth = Math.min(columnWidth, (available - gutter) / 2);
        let best = Infinity;
        let run = 0;
        for (const [i, row] of screen.rows.entries()) {
            if ('section' in row && i > 0 && Math.abs(run - total / 2) < best) {
                best = Math.abs(run - total / 2);
                split = i;
            }
            run += rowHeights[i];
        }
    }
    const columns = split < screen.rows.length ? [screen.rows.slice(0, split), screen.rows.slice(split)] : [screen.rows];
    const heightsOf = columns.map((_, c) => (c === 0 ? rowHeights.slice(0, split) : rowHeights.slice(split)));
    let hidden = 0;
    const shownCounts = heightsOf.map((hs) => {
        let used = 0;
        let n = 0;
        while (n < hs.length && used + hs[n] <= room) {
            used += hs[n];
            n++;
        }
        hidden += hs.length - n;
        return {n, used};
    });
    const innerWidth = Math.min(width - 2 * EDGE - 4 * PAD, columns.length * columnWidth + (columns.length - 1) * gutter);
    const colWidth = (innerWidth - (columns.length - 1) * gutter) / columns.length;
    const w = innerWidth + 4 * PAD;
    const h = head + Math.max(...shownCounts.map((c) => c.used)) + foot;
    const x = (width - w) / 2;
    const y = Math.max(top, (height - h) / 2);
    roundedBox(ctx, x, y, w, h, 'rgba(8, 12, 14, 0.94)', 'rgba(176, 196, 192, 0.28)', 10);
    const inner = x + 2 * PAD;
    ctx.textAlign = 'left';
    ctx.font = SCREEN_TITLE_FONT;
    ctx.fillStyle = FLIGHT.title;
    ctx.fillText(fit(ctx, screen.title, innerWidth), inner, y + 28);
    if (screen.subtitle) {
        ctx.font = VALUE_FONT;
        ctx.fillStyle = FLIGHT.dim;
        ctx.fillText(fit(ctx, screen.subtitle, innerWidth), inner, y + 47);
    }
    for (const [c, rows] of columns.entries()) {
        const left = inner + c * (colWidth + gutter);
        let rowY = y + head;
        for (let i = 0; i < shownCounts[c].n; i++) {
            drawScreenRow(ctx, rows[i], left, rowY, colWidth, chip, keyWidth);
            rowY += heightsOf[c][i];
        }
    }
    ctx.font = LABEL_FONT;
    ctx.fillStyle = FLIGHT.faint;
    ctx.textAlign = 'left';
    const more = hidden > 0 ? `${hidden} more not shown  ·  ` : '';
    ctx.fillText(fit(ctx, more + screen.footer, innerWidth), inner, y + h - 14);
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {import('../types.js').ScreenRow} row
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} chip key chip width
 * @param {number} keyWidth where the text starts
 */
function drawScreenRow(ctx, row, x, y, w, chip, keyWidth) {
    if ('section' in row) {
        drawRow(ctx, {section: row.section}, x, y, w, FLIGHT);
    } else if ('key' in row) {
        roundedBox(ctx, x, y + 3, chip, 18, 'rgba(236, 184, 104, 0.12)', 'rgba(236, 184, 104, 0.5)', 4);
        ctx.font = LABEL_FONT;
        ctx.fillStyle = FLIGHT.title;
        ctx.textAlign = 'center';
        ctx.fillText(row.key, x + chip / 2, y + 16);
        ctx.font = VALUE_FONT;
        let detailWidth = 0;
        if (row.detail) {
            ctx.textAlign = 'right';
            ctx.fillStyle = FLIGHT.dim;
            ctx.fillText(row.detail, x + w, y + 16);
            detailWidth = ctx.measureText(row.detail).width + 16;
        }
        ctx.textAlign = 'left';
        ctx.fillStyle = toneColour(FLIGHT, row.tone);
        ctx.fillText(fit(ctx, row.text, w - keyWidth - detailWidth), x + keyWidth, y + 16);
    } else if ('text' in row) {
        ctx.font = VALUE_FONT;
        ctx.textAlign = 'left';
        ctx.fillStyle = toneColour(FLIGHT, row.tone);
        ctx.fillText(fit(ctx, row.text, w), x, y + 14);
    }
}

/**
 * A rounded rectangle, filled and edged.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {string} fill
 * @param {string} edge
 * @param {number} [radius]
 */
function roundedBox(ctx, x, y, w, h, fill, edge, radius = RADIUS) {
    ctx.beginPath();
    ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, radius);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1;
    ctx.stroke();
}

/**
 * Text cut with an ellipsis to fit a width in the current font.
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} width
 */
function fit(ctx, text, width) {
    if (ctx.measureText(text).width <= width) {
        return text;
    }
    let n = text.length;
    while (n > 1 && ctx.measureText(`${text.slice(0, n)}…`).width > width) {
        n--;
    }
    return `${text.slice(0, n)}…`;
}

/**
 * @param {Palette} palette
 * @param {Tone | undefined} tone
 */
function toneColour(palette, tone) {
    switch (tone) {
        case 'dim':
            return palette.dim;
        case 'good':
            return palette.good;
        case 'caution':
            return palette.caution;
        case 'warning':
            return palette.warning;
        default:
            return palette.ink;
    }
}
