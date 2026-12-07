// The HUD's look: type, spacing, the flight and cockpit palettes, and small drawing helpers shared by its parts.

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

export const VALUE_FONT = `400 12px ${FAMILY}`;

export const LABEL_FONT = `500 10.5px ${FAMILY}`;

export const TITLE_FONT = `600 11px ${FAMILY}`;

export const SECTION_FONT = `600 9.5px ${FAMILY}`;

export const MARKER_FONT = `500 11px ${FAMILY}`;

export const BANNER_FONT = `600 17px ${FAMILY}`;

export const SCREEN_TITLE_FONT = `600 14px ${FAMILY}`;

/** Space around the screen's edge, between panels, and inside them, px. */
export const EDGE = 16;

export const GAP = 10;

export const PAD = 12;

const RADIUS = 8;

/** Row heights: a title, a value, a value with a gauge, a section heading, a line of text. */
export const TITLE_HEIGHT = 28;

export const ROW = 18;

export const GAUGE_ROW = 22;

export const SECTION_ROW = 22;

/** @type {Palette} */
export const FLIGHT = {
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
export const MFD = {
    ...FLIGHT,
    ink: 'rgba(160, 240, 196, 0.95)',
    dim: 'rgba(120, 200, 156, 0.62)',
    faint: 'rgba(120, 200, 156, 0.34)',
    title: 'rgba(190, 255, 214, 0.98)',
    fill: 'rgba(4, 14, 9, 0.86)',
    edge: 'rgba(120, 220, 160, 0.3)',
    track: 'rgba(120, 220, 160, 0.16)',
};

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {Row} row
 * @param {number} x
 * @param {number} y top of the row
 * @param {number} w
 * @param {Palette} palette
 */
export function drawRow(ctx, row, x, y, w, palette) {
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
export function roundedBox(ctx, x, y, w, h, fill, edge, radius = RADIUS) {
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
export function fit(ctx, text, width) {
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
export function toneColour(palette, tone) {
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
