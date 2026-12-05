// The game clock: seconds since J2000 (TDB), Gregorian calendar conversion and time warp levels.

import {JD_J2000, SECONDS_PER_DAY} from './units.js';

export const WARP_LEVELS = [1, 10, 100, 1_000, 10_000, 100_000, 1_000_000];
/** The default start of a new career. */
export const START_DATE = {year: 2210, month: 1, day: 1};

/**
 * Julian date of a Gregorian calendar date, fractional day allowed (Meeus, Astronomical Algorithms, ch. 7).
 * @param {number} year
 * @param {number} month 1 to 12
 * @param {number} day 1 to 31, may be fractional
 */
export function julianDate(year, month, day) {
    if (!Number.isInteger(month) || month < 1 || month > 12) {
        throw new Error(`invalid month ${month}`);
    }
    let y = year;
    let m = month;
    if (m <= 2) {
        y -= 1;
        m += 12;
    }
    const a = Math.floor(y / 100);
    const b = 2 - a + Math.floor(a / 4);
    return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + day + b - 1524.5;
}

/**
 * Gregorian calendar date of a Julian date (Meeus, ch. 7), with the time of day.
 * @param {number} jd
 */
export function calendarDate(jd) {
    const z = Math.floor(jd + 0.5);
    const f = jd + 0.5 - z;
    const alpha = Math.floor((z - 1867216.25) / 36524.25);
    const a = z + 1 + alpha - Math.floor(alpha / 4);
    const b = a + 1524;
    const c = Math.floor((b - 122.1) / 365.25);
    const d = Math.floor(365.25 * c);
    const e = Math.floor((b - d) / 30.6001);
    const day = b - d - Math.floor(30.6001 * e);
    const month = e < 14 ? e - 1 : e - 13;
    const year = month > 2 ? c - 4716 : c - 4715;
    const seconds = Math.min(SECONDS_PER_DAY - 1, Math.floor(f * SECONDS_PER_DAY));
    return {
        year,
        month,
        day,
        hour: Math.floor(seconds / 3600),
        minute: Math.floor((seconds % 3600) / 60),
        second: seconds % 60,
    };
}

/**
 * Game seconds since J2000 for a calendar date at midnight.
 * @param {{year: number, month: number, day: number}} date
 */
export function secondsSinceJ2000(date) {
    return (julianDate(date.year, date.month, date.day) - JD_J2000) * SECONDS_PER_DAY;
}

/** @param {number} t seconds since J2000 */
export function julianDateAt(t) {
    return JD_J2000 + t / SECONDS_PER_DAY;
}

/**
 * The clock as "2210-01-01 00:00:00".
 * @param {number} t seconds since J2000
 */
export function formatDate(t) {
    const d = calendarDate(julianDateAt(t));
    return `${d.year}-${pad(d.month)}-${pad(d.day)} ${pad(d.hour)}:${pad(d.minute)}:${pad(d.second)}`;
}

/**
 * A duration as its two largest units, such as "3d 04h" or "12m 05s".
 * @param {number} seconds
 */
export function formatDuration(seconds) {
    if (!Number.isFinite(seconds)) {
        return '--';
    }
    const sign = seconds < 0 ? '-' : '';
    let s = Math.round(Math.abs(seconds));
    const days = Math.floor(s / SECONDS_PER_DAY);
    s -= days * SECONDS_PER_DAY;
    const hours = Math.floor(s / 3600);
    s -= hours * 3600;
    const minutes = Math.floor(s / 60);
    s -= minutes * 60;
    if (days >= 365) {
        return `${sign}${(days / 365.25).toFixed(1)}y`;
    }
    if (days > 0) {
        return `${sign}${days}d ${pad(hours)}h`;
    }
    if (hours > 0) {
        return `${sign}${hours}h ${pad(minutes)}m`;
    }
    return `${sign}${minutes}m ${pad(s)}s`;
}

/** @param {number} n */
function pad(n) {
    return String(n).padStart(2, '0');
}
