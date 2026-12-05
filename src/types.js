// Shapes shared across the codebase, as JSDoc types for the type checker. This file has no code.

/**
 * A 3-vector in SI units, float64.
 * @typedef {number[]} Vec3
 *
 * A unit quaternion [x, y, z, w].
 * @typedef {number[]} Quat
 *
 * A column-major 3x3 matrix.
 * @typedef {number[]} Mat3
 *
 * Keplerian elements: semi-major axis in m, angles in rad, mean anomaly at the element epoch.
 * @typedef {{a: number, e: number, i: number, node: number, peri: number, meanAnomaly: number}} Elements
 *
 * Standish's table entry: a (AU), e, I, L, long. peri, long. node (deg), each with a rate per Julian century, plus
 * the b, c, s, f mean-anomaly correction terms for the outer planets.
 * @typedef {{kind: 'standish', at: number[], rate: number[], extra?: number[]}} StandishOrbit
 *
 * Mean elements about a parent, in the ecliptic or the parent's equatorial frame. Angles in deg, rates in deg per
 * Julian century, a in km. meanLongitude is at J2000.
 * @typedef {{kind: 'mean', frame: 'ecliptic' | 'equator', a: number, e: number, i: number, node: number, nodeRate?: number,
 *   longPeri: number, longPeriRate?: number, meanLongitude: number, meanLongitudeRate?: number}} MeanOrbit
 *
 * IAU rotation model: pole right ascension and declination in deg (rates per century), prime meridian W in deg
 * (rate per day), all in the ICRF equatorial frame.
 * @typedef {{ra: number, raRate?: number, dec: number, decRate?: number, w: number, wRate: number}} Pole
 *
 * How a body is drawn. style picks the shader family; colors are linear RGB.
 * @typedef {'sun' | 'rocky' | 'venus' | 'earth' | 'mars' | 'gas' | 'ice-giant' | 'io' | 'icy' | 'titan'} SurfaceStyle
 *
 * @typedef {{height: number, scaleHeight: number, rayleigh: Vec3, mie: number, mieColor?: Vec3}} Atmosphere
 *
 * Ring radii in m.
 * @typedef {{inner: number, outer: number}} Rings
 *
 * @typedef {{style: SurfaceStyle, albedo: number, base: Vec3, accent: Vec3, seed: number,
 *   atmosphere?: Atmosphere, rings?: Rings}} Look
 *
 * A body of the solar system: physics, orbit and look. mu is the body alone; muSystem adds its moons, used when the
 * moons are too far away to count one by one.
 * @typedef {{name: string, kind: 'star' | 'planet' | 'dwarf' | 'moon', parent: string | null, mu: number,
 *   muSystem: number, radius: number, polarRadius: number, j2: number, orbit: StandishOrbit | MeanOrbit | null,
 *   pole: Pole | null, locked: boolean, look: Look}} BodyDef
 *
 * Where a body is at one instant: heliocentric ecliptic J2000 position and velocity, and its body-fixed axes as the
 * columns of a rotation matrix.
 * @typedef {{position: Vec3, velocity: Vec3, axes: Mat3}} BodyState
 *
 * The pilot's inputs for one frame. Axes are -1 to 1.
 * @typedef {{pitch: number, yaw: number, roll: number, throttleUp: boolean, throttleDown: boolean, throttleFull: boolean,
 *   throttleCut: boolean, toggleSas: boolean, warpUp: boolean, warpDown: boolean, focusNext: boolean,
 *   focusPrev: boolean, toggleView: boolean, pause: boolean, respawn: boolean, orbitDx: number, orbitDy: number,
 *   zoom: number, start: Home | null}} Controls
 *
 * Where a career starts and where replacement ships are delivered.
 * @typedef {'earth' | 'mars'} Home
 *
 * The pilot's record with the Combine: standing points (the score), ships lost, and the home port.
 * @typedef {{home: Home, points: number, shipsLost: number}} Career
 *
 * The ship: heliocentric state, attitude (body +z is the nose and the thrust direction), mass budget and drive.
 * step is the integrator's next step size.
 * @typedef {{position: Vec3, velocity: Vec3, attitude: Quat, omega: Vec3, dryMass: number, reactionMass: number,
 *   thrust: number, exhaustVelocity: number, throttle: number, sas: boolean, inertia: Vec3, rcsTorque: Vec3,
 *   length: number, radius: number, step: number, crashed: string | null}} Ship
 *
 * Camera: orbit angles around the focus, distance, and which body (or the ship, -1) it looks at.
 * @typedef {{focus: number, yaw: number, pitch: number, distance: number, chase: boolean, fovY: number}} CameraRig
 *
 * The camera's resolved pose for one frame: heliocentric eye position and orientation.
 * @typedef {{eye: Vec3, right: Vec3, up: Vec3, forward: Vec3, fovY: number}} CameraPose
 *
 * A HUD marker at a screen position.
 * @typedef {{x: number, y: number, label: string, detail: string, kind: 'body' | 'ship' | 'prograde' | 'retrograde'}} Marker
 *
 * Everything the HUD draws this frame, as finished strings.
 * @typedef {{lines: {left: string[], right: string[], top: string[], center: string[]}, markers: Marker[]}} Hud
 *
 * @typedef {{bodies: BodyDef[], states: BodyState[], time: number, warpIndex: number, paused: boolean,
 *   started: boolean, ship: Ship, career: Career, camera: CameraRig, events: string[],
 *   view: {width: number, height: number}}} Game
 */

export {};
