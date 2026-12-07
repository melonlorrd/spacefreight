// Draws the HUD's orbit paths and screen markers, leaving out any marker that would sit under a panel.

import {EDGE, FLIGHT, MARKER_FONT} from './hudstyle.js';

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

const PATH_COLOURS = {
    orbit: 'rgba(150, 170, 190, 0.35)',
    moon: 'rgba(150, 170, 190, 0.2)',
    ship: 'rgba(236, 184, 104, 0.85)',
    target: 'rgba(120, 200, 230, 0.7)',
    fleet: 'rgba(140, 210, 150, 0.6)',
};

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {Hud} hud
 */
export function drawPaths(ctx, hud) {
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
 * Brackets and labels for bodies, the ship and the target, and the velocity markers. One whose bracket would sit
 * under a panel or pill is not drawn; one whose label would, loses its label.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Marker[]} markers
 * @param {Rect[]} taken
 * @param {number} width
 */
export function drawMarkers(ctx, markers, taken, width) {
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
