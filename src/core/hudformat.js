// HUD formatting: distances, speeds, powers, masses and accelerations as text, and gauge tones.

import {AU, G0} from './units.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').Hud} Hud
 * @typedef {import('../types.js').Marker} Marker
 * @typedef {import('../types.js').Panel} Panel
 * @typedef {import('../types.js').Row} Row
 * @typedef {import('../types.js').Screen} Screen
 * @typedef {import('../types.js').ScreenRow} ScreenRow
 * @typedef {import('../types.js').Tone} Tone
 */

/** Gauges warn past these fractions. */
const CAUTION_AT = 0.85;

/**
 * A labelled value split from its unit, such as "54,254" and "km".
 * @param {string} label
 * @param {string} text
 * @returns {Row}
 */
export function measure(label, text) {
    const {value, unit} = splitUnit(text);
    return {label, value, unit};
}

/** @param {string} text */
export function splitUnit(text) {
    const space = text.lastIndexOf(' ');
    return space > 0 ? {value: text.slice(0, space), unit: text.slice(space + 1)} : {value: text, unit: ''};
}

/**
 * Worn systems, each as a gauge that reads worse as it falls; one line when all are sound.
 * @param {import('../types.js').Ship['condition']} condition
 * @returns {Row[]}
 */
export function conditionRows(condition) {
    const names = {drive: 'DRIVE', hull: 'HULL', radiators: 'RADIATORS', rig: 'DRILL RIG'};
    const worn = /** @type {(keyof typeof names)[]} */ (Object.keys(names)).filter((k) => condition[k] < 0.995);
    if (worn.length === 0) {
        return [{label: 'CONDITION', value: 'ALL NOMINAL', tone: 'good'}];
    }
    return worn.map((k) => ({
        label: names[k],
        value: String(Math.round(condition[k] * 100)),
        unit: '%',
        gauge: condition[k],
        tone: /** @type {Tone} */ (condition[k] < 0.25 ? 'warning' : condition[k] < 0.6 ? 'caution' : 'normal'),
    }));
}

/**
 * Tone for a load that is bad as it rises toward 1.
 * @param {number} fraction
 * @returns {Tone}
 */
export function toneOf(fraction) {
    return fraction >= 1 ? 'warning' : fraction >= CAUTION_AT ? 'caution' : 'normal';
}

/**
 * An acceleration in g, to two places below a tenth of one, or in milli-g for a weak drive.
 * @param {number} metresPerSecond2
 */
export function formatAccel(metresPerSecond2) {
    const g = metresPerSecond2 / G0;
    if (g >= 0.095) {
        return `${g.toFixed(1)} g`;
    }
    return g >= 0.0095 ? `${g.toFixed(2)} g` : `${(g * 1000).toFixed(2)} milli-g`;
}

/** @param {number} kg */
export function formatMass(kg) {
    return kg >= 1000 ? `${(kg / 1000).toFixed(1)} t` : `${kg.toFixed(1)} kg`;
}

/**
 * Distance with a sensible unit: m, km, or AU beyond a hundredth of one.
 * @param {number} metres
 */
export function formatDistance(metres) {
    if (!Number.isFinite(metres)) {
        return '--';
    }
    const a = Math.abs(metres);
    if (a >= 0.01 * AU) {
        return `${(metres / AU).toFixed(3)} AU`;
    }
    if (a >= 10_000) {
        return `${Math.round(metres / 1000).toLocaleString('en-US')} km`;
    }
    if (a >= 1000) {
        return `${(metres / 1000).toFixed(2)} km`;
    }
    return `${metres.toFixed(1)} m`;
}

/** @param {number} metresPerSecond */
export function formatSpeed(metresPerSecond) {
    if (!Number.isFinite(metresPerSecond)) {
        return '--';
    }
    return Math.abs(metresPerSecond) >= 1000 ? `${(metresPerSecond / 1000).toFixed(3)} km/s` : `${metresPerSecond.toFixed(1)} m/s`;
}

/** @param {number} watts */
export function formatPower(watts) {
    const units = ['W', 'kW', 'MW', 'GW', 'TW'];
    let value = watts;
    let unit = 0;
    while (Math.abs(value) >= 1000 && unit < units.length - 1) {
        value /= 1000;
        unit++;
    }
    return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[unit]}`;
}
