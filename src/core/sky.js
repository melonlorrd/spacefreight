// The fixed sky: where the Milky Way lies, as unit vectors in the ecliptic J2000 frame.

import {mulVec, rotX} from './math/mat.js';
import {DEG, OBLIQUITY_J2000} from './units.js';

/** Galactic north pole and centre in ICRS right ascension and declination (Reid & Brunthaler 2004; IAU 1958 frame). */
const GALACTIC_POLE = {ra: 192.85948, dec: 27.12825};
const GALACTIC_CENTRE = {ra: 266.40499, dec: -28.93617};

/** The galactic north pole and centre as ecliptic unit vectors. */
export function galacticFrame() {
    return {pole: eclipticDirection(GALACTIC_POLE), centre: eclipticDirection(GALACTIC_CENTRE)};
}

/**
 * @param {{ra: number, dec: number}} at degrees
 */
function eclipticDirection({ra, dec}) {
    const a = ra * DEG;
    const d = dec * DEG;
    const equatorial = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
    return mulVec([0, 0, 0], rotX(-OBLIQUITY_J2000), equatorial);
}
