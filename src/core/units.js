// Physical constants in SI units, each with its source.

/** Newtonian constant of gravitation, m^3 kg^-1 s^-2 (CODATA 2018). */
export const G = 6.6743e-11;
/** Speed of light, m/s (SI, exact). */
export const C = 299_792_458;
/** Astronomical unit, m (IAU 2012 Resolution B2, exact). */
export const AU = 149_597_870_700;
/** Standard gravity, m/s^2 (exact). */
export const G0 = 9.80665;
/** Stefan–Boltzmann constant, W m^-2 K^-4 (CODATA 2018). */
export const SIGMA = 5.670374419e-8;
/** Total solar irradiance at 1 AU, W/m^2 (IAU 2015 Resolution B3, nominal). */
export const SOLAR_CONSTANT = 1361;
/** Effective temperature of the Sun, K (IAU 2015 Resolution B3, nominal). */
export const SUN_TEMPERATURE = 5772;

export const SECONDS_PER_DAY = 86_400;
/** Julian century, s. */
export const SECONDS_PER_CENTURY = 36_525 * SECONDS_PER_DAY;
/** Julian date of the J2000.0 epoch, 2000-01-01 12:00 TDB. */
export const JD_J2000 = 2_451_545;
/** Obliquity of the ecliptic at J2000, rad (IAU 2006: 84381.406 arcsec). */
export const OBLIQUITY_J2000 = (84_381.406 / 3600) * (Math.PI / 180);

export const DEG = Math.PI / 180;
export const KM = 1000;
