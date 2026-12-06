// Draws the HUD overlay on a 2D canvas: text panels, orbit paths and screen markers, all prepared by core/hud.js.
// From the cockpit the panels become the console's MFD screens.

/**
 * @typedef {import('../types.js').Hud} Hud
 * @typedef {import('../types.js').Marker} Marker
 */

const INK = 'rgba(214, 226, 222, 0.88)';
const DIM = 'rgba(160, 178, 172, 0.6)';
const ACCENT = 'rgba(232, 176, 92, 0.95)';
const ALERT = 'rgba(236, 96, 72, 0.95)';
const MFD_INK = 'rgba(150, 236, 188, 0.92)';
const FONT = '12px "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace';
const SMALL = '10px "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace';
const LINE = 16;
const MARGIN = 20;
const PANEL_WIDTH = 330;
const PATH_COLOURS = {
    orbit: 'rgba(150, 170, 190, 0.35)',
    moon: 'rgba(150, 170, 190, 0.2)',
    ship: 'rgba(232, 176, 92, 0.85)',
    target: 'rgba(120, 200, 230, 0.7)',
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
    const top = Math.max(MARGIN, inset.top + 8);
    const bottom = height - Math.max(0, inset.bottom);
    ctx.clearRect(0, 0, width, height);
    ctx.font = FONT;
    ctx.textBaseline = 'top';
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
    for (const marker of hud.markers) {
        drawMarker(ctx, marker);
    }
    ctx.fillStyle = INK;
    ctx.textAlign = 'left';
    for (const [i, line] of hud.lines.top.entries()) {
        ctx.fillText(line, MARGIN, top + i * LINE);
    }
    ctx.textAlign = 'right';
    for (const [i, line] of hud.lines.right.entries()) {
        ctx.fillText(line, width - MARGIN, top + i * LINE);
    }
    if (hud.view === 'cockpit') {
        drawConsole(ctx, hud, width, bottom);
    } else {
        // The flight readout sits above the bottom controls and below the top lines, cut short if it cannot fit.
        const floor = top + (hud.lines.top.length + 1) * LINE;
        const room = Math.max(0, Math.floor((bottom - MARGIN - 24 - floor) / LINE));
        const left = hud.lines.left.slice(0, room);
        const leftTop = bottom - MARGIN - 24 - left.length * LINE;
        if (left.length > 0) {
            panel(ctx, MARGIN - 8, leftTop - 8, 290, left.length * LINE + 12, false);
        }
        ctx.fillStyle = INK;
        ctx.textAlign = 'left';
        for (const [i, line] of left.entries()) {
            ctx.fillText(line, MARGIN, leftTop + i * LINE);
        }
        // Panels stack down the right, and any that would run into the controls below are left out.
        let y = top + (hud.lines.right.length + 1) * LINE;
        for (const block of hud.panels) {
            if (y + (block.lines.length + 1) * LINE + 16 > bottom - MARGIN) {
                break;
            }
            y += drawPanel(ctx, block, width - MARGIN - PANEL_WIDTH, y, false) + 10;
        }
    }
    ctx.font = SMALL;
    ctx.fillStyle = DIM;
    ctx.textAlign = 'right';
    // Key help is for keyboards; with on-screen controls the buttons are labelled.
    const help = inset.bottom > 0 ? [] : hud.lines.help;
    for (const [i, line] of help.entries()) {
        ctx.fillText(line, width - MARGIN, height - MARGIN - 12 - i * 13);
    }
    if (hud.screen) {
        drawScreen(ctx, hud.screen, width, height);
    }
    ctx.font = FONT;
    ctx.textAlign = 'center';
    for (const [i, line] of hud.lines.center.entries()) {
        ctx.fillStyle = i === 0 ? (hud.alert ? ALERT : ACCENT) : INK;
        ctx.fillText(line, width / 2, height * 0.3 + i * (LINE + 4));
    }
}

/**
 * A central screen: the comms board or a station's market.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{title: string, lines: string[]}} screen
 * @param {number} width
 * @param {number} height
 */
function drawScreen(ctx, screen, width, height) {
    ctx.font = FONT;
    const w = Math.min(width - 2 * MARGIN, Math.max(420, ...screen.lines.map((l) => ctx.measureText(l).width + 40)));
    const h = (screen.lines.length + 2) * LINE + 16;
    drawPanel(ctx, screen, (width - w) / 2, Math.max(MARGIN, (height - h) / 2 - 60), true, w, h);
}

/**
 * The cockpit console: the ship readout and each panel on its own green-on-black display along the bottom.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Hud} hud
 * @param {number} width
 * @param {number} height
 */
function drawConsole(ctx, hud, width, height) {
    const blocks = [{title: 'FLIGHT', lines: hud.lines.left}, ...hud.panels];
    const gap = 12;
    // As many displays a row as fit, up to four; each row as tall as its tallest display.
    const fit = Math.floor((width - 2 * MARGIN + gap) / (PANEL_WIDTH + gap));
    const columns = Math.max(1, Math.min(blocks.length, 4, fit));
    const w = Math.min(PANEL_WIDTH + 30, (width - 2 * MARGIN - gap * (columns - 1)) / columns);
    const rows = [];
    for (let i = 0; i < blocks.length; i += columns) {
        rows.push(blocks.slice(i, i + columns));
    }
    const heights = rows.map((row) => (Math.max(...row.map((b) => b.lines.length)) + 1) * LINE + 16);
    let y = height - MARGIN - 24 - heights.reduce((sum, h) => sum + h + gap, 0);
    for (const [r, row] of rows.entries()) {
        const left = (width - (row.length * w + (row.length - 1) * gap)) / 2;
        for (const [c, block] of row.entries()) {
            drawPanel(ctx, block, left + c * (w + gap), y, true, w, heights[r]);
        }
        y += heights[r] + gap;
    }
}

/**
 * A titled block of text; returns its height.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{title: string, lines: string[]}} block
 * @param {number} x
 * @param {number} y
 * @param {boolean} screen drawn as a cockpit display
 * @param {number} [w]
 * @param {number} [h]
 */
function drawPanel(ctx, block, x, y, screen, w = PANEL_WIDTH, h = (block.lines.length + 1) * LINE + 12) {
    panel(ctx, x, y, w, h, screen);
    ctx.textAlign = 'left';
    ctx.fillStyle = screen ? MFD_INK : ACCENT;
    ctx.fillText(block.title, x + 10, y + 6);
    ctx.fillStyle = screen ? MFD_INK : INK;
    for (const [i, line] of block.lines.entries()) {
        ctx.fillText(line, x + 10, y + 6 + (i + 1) * LINE);
    }
    return h;
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {boolean} screen
 */
function panel(ctx, x, y, w, h, screen) {
    ctx.fillStyle = screen ? 'rgba(2, 10, 6, 0.86)' : 'rgba(6, 9, 10, 0.35)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = screen ? 'rgba(120, 200, 150, 0.35)' : 'rgba(160, 178, 172, 0.25)';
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
