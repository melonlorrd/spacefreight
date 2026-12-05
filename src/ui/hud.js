// Draws the HUD overlay on a 2D canvas: text panels and screen markers, all prepared by core/hud.js.

/**
 * @typedef {import('../types.js').Hud} Hud
 * @typedef {import('../types.js').Marker} Marker
 */

const INK = 'rgba(214, 226, 222, 0.88)';
const DIM = 'rgba(160, 178, 172, 0.6)';
const ACCENT = 'rgba(232, 176, 92, 0.95)';
const FONT = '12px "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace';
const LINE = 16;
const MARGIN = 20;

/**
 * Draws the HUD at CSS pixel size width x height on a context already scaled for the device pixel ratio.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Hud} hud
 * @param {number} width
 * @param {number} height
 */
export function drawHud(ctx, hud, width, height) {
    ctx.clearRect(0, 0, width, height);
    ctx.font = FONT;
    ctx.textBaseline = 'top';
    for (const marker of hud.markers) {
        drawMarker(ctx, marker);
    }
    ctx.fillStyle = INK;
    ctx.textAlign = 'left';
    for (const [i, line] of hud.lines.top.entries()) {
        ctx.fillText(line, MARGIN, MARGIN + i * LINE);
    }
    const leftTop = height - MARGIN - hud.lines.left.length * LINE;
    panel(ctx, MARGIN - 8, leftTop - 8, 250, hud.lines.left.length * LINE + 12);
    ctx.fillStyle = INK;
    for (const [i, line] of hud.lines.left.entries()) {
        ctx.fillText(line, MARGIN, leftTop + i * LINE);
    }
    ctx.textAlign = 'right';
    for (const [i, line] of hud.lines.right.entries()) {
        ctx.fillText(line, width - MARGIN, MARGIN + i * LINE);
    }
    ctx.textAlign = 'center';
    for (const [i, line] of hud.lines.center.entries()) {
        ctx.fillStyle = i === 0 ? ACCENT : INK;
        ctx.fillText(line, width / 2, height * 0.3 + i * (LINE + 4));
    }
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 */
function panel(ctx, x, y, w, h) {
    ctx.fillStyle = 'rgba(6, 9, 10, 0.35)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(160, 178, 172, 0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {Marker} marker
 */
function drawMarker(ctx, marker) {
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
    ctx.strokeStyle = marker.kind === 'ship' ? ACCENT : DIM;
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
    ctx.fillStyle = marker.kind === 'ship' ? ACCENT : DIM;
    ctx.textAlign = 'left';
    ctx.fillText(marker.label, x + 10, y - 6);
    ctx.fillStyle = 'rgba(160, 178, 172, 0.45)';
    ctx.fillText(marker.detail, x + 10, y + 7);
}
