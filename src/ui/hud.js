// Draws the HUD overlay on a 2D canvas from what core/hud.js prepared. Everything has a zone and nothing overlaps:
// the status strip across the top, the next-step hint and notices at the top centre, a column of panels on each side,
// a banner in the middle for loss or pause, and modal screens over a dimmed view. Orbit paths and markers lie
// beneath, and a marker that would sit under a panel is not drawn. From the cockpit the panels become console MFDs.

import {drawMarkers, drawPaths} from './hudmarkers.js';
import {drawScreen} from './hudscreen.js';
import {
    BANNER_FONT,
    drawRow,
    EDGE,
    FLIGHT,
    fit,
    GAP,
    GAUGE_ROW,
    LABEL_FONT,
    MFD,
    PAD,
    ROW,
    roundedBox,
    SECTION_FONT,
    SECTION_ROW,
    TITLE_FONT,
    TITLE_HEIGHT,
    toneColour,
    VALUE_FONT,
} from './hudstyle.js';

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

/** Column width, and the least room left between the columns for markers and notices. */
const COLUMN = 272;

const CENTRE_MIN = 240;

/** Greatest width of the hint and notices box, px. */
const PILL_WIDTH = 560;

/**
 * Draws the HUD at CSS pixel size width x height on a context already scaled for the device pixel ratio.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Hud} hud
 * @param {number} width
 * @param {number} height
 */
export function drawHud(ctx, hud, width, height) {
    ctx.clearRect(0, 0, width, height);
    ctx.textBaseline = 'alphabetic';
    drawPaths(ctx, hud);
    if (hud.screen) {
        // Dim the whole view behind a screen, evenly; the status strip is drawn on top afterwards.
        ctx.fillStyle = 'rgba(2, 4, 6, 0.45)';
        ctx.fillRect(0, 0, width, height);
    }
    const top = EDGE;
    const bottom = height - EDGE - 18;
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
    // The corner hint is placed first, so a marker's label keeps clear of it as of every panel.
    ctx.font = LABEL_FONT;
    const hint = 'H  CONTROLS';
    const hintWidth = ctx.measureText(hint).width;
    taken.push({x: width - EDGE - hintWidth, y: height - EDGE - 14, w: hintWidth, h: 18});
    drawMarkers(ctx, hud.markers, taken, width);
    ctx.font = LABEL_FONT;
    ctx.fillStyle = FLIGHT.faint;
    ctx.textAlign = 'right';
    ctx.fillText(hint, width - EDGE, height - EDGE);
    if (hud.alert) {
        ctx.strokeStyle = 'rgba(246, 98, 78, 0.55)';
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, width - 2, height - 2);
    }
}

/**
 * The status strip: date and warp on the left, money, standing and camera on the right, each a small label over a
 * value. The right side's items come most important first; where they do not all fit, the last are left out, so a
 * narrow window keeps the credits and loses the camera.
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
    const shown = [...hud.status.right];
    const span = () => shown.reduce((sum, it) => sum + item(it) + 22, -22);
    while (shown.length > 0 && width - EDGE - PAD - span() < leftEnd + 60) {
        shown.pop();
    }
    const right = [];
    let r = width - EDGE - PAD;
    for (const it of shown.reverse()) {
        right.push({it, x: r});
        r -= item(it) + 22;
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
