// Draws a modal HUD screen over a dimmed view: its title, rows and choices.

import {
    drawRow,
    EDGE,
    FLIGHT,
    fit,
    LABEL_FONT,
    PAD,
    ROW,
    roundedBox,
    SCREEN_TITLE_FONT,
    SECTION_ROW,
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
export function drawScreen(ctx, screen, width, height, top, bottom) {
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
        let detailWidth = 0;
        if (row.detail) {
            ctx.textAlign = 'right';
            ctx.fillStyle = FLIGHT.dim;
            ctx.fillText(row.detail, x + w, y + 14);
            detailWidth = ctx.measureText(row.detail).width + 16;
        }
        ctx.textAlign = 'left';
        ctx.fillStyle = toneColour(FLIGHT, row.tone);
        ctx.fillText(fit(ctx, row.text, w - detailWidth), x, y + 14);
    }
}
