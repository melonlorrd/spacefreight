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
 * A tumbling body (torque-free precession) adds its nutation angle in deg and the precession rate in deg per day; ra
 * and dec are then its angular momentum's direction, and w and wRate its turn about its own short axis.
 * @typedef {{ra: number, raRate?: number, dec: number, decRate?: number, w: number, wRate: number,
 *   tumble?: {nutation: number, precessionRate: number, phase: number}}} Pole
 *
 * How a body is drawn. style picks the shader family; colors are linear RGB.
 * @typedef {'sun' | 'rocky' | 'venus' | 'earth' | 'mars' | 'gas' | 'ice-giant' | 'io' | 'icy' | 'titan' | 'asteroid'} SurfaceStyle
 *
 * A procedural small-body shape: semi-axes in m, the form it takes, and whether a fast spin raised an equatorial
 * ridge. Spectral class sets colour, albedo, density and ore.
 * @typedef {{seed: number, extent: Vec3, form: 'rubble' | 'monolith' | 'binary' | 'spheroid', topShaped: boolean,
 *   spectral: string}} Shape
 *
 * @typedef {{height: number, scaleHeight: number, rayleigh: Vec3, mie: number, mieColor?: Vec3}} Atmosphere
 *
 * Ring radii in m.
 * @typedef {{inner: number, outer: number}} Rings
 *
 * @typedef {{style: SurfaceStyle, albedo: number, base: Vec3, accent: Vec3, seed: number,
 *   atmosphere?: Atmosphere, rings?: Rings, shape?: Shape}} Look
 *
 * Heliocentric osculating elements at an epoch (s since J2000): a in m, angles in rad.
 * @typedef {{kind: 'kepler', a: number, e: number, i: number, node: number, peri: number, meanAnomaly: number,
 *   epoch: number}} KeplerOrbit
 *
 * A body of the solar system: physics, orbit and look. mu is the body alone; muSystem adds its moons, used when the
 * moons are too far away to count one by one.
 * @typedef {{name: string, kind: 'star' | 'planet' | 'dwarf' | 'moon' | 'asteroid', parent: string | null, mu: number,
 *   muSystem: number, radius: number, polarRadius: number, j2: number, orbit: StandishOrbit | MeanOrbit | KeplerOrbit | null,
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
 *   zoom: number, start: Home | null, cycleClass: boolean, digit: number | null, flip: boolean, targetNext: boolean,
 *   targetPrev: boolean, autopilot: boolean, accelNext: boolean, stretchNext: boolean, map: boolean,
 *   radiators: boolean, translate: Vec3, gear: boolean, anchor: boolean, land: boolean, dock: boolean, comms: boolean,
 *   mine: boolean, save: boolean, resume: boolean, help: boolean, fireMissile: boolean, fireGun: boolean}} Controls
 *
 * Where a career starts and where replacement ships are delivered.
 * @typedef {'earth' | 'mars'} Home
 *
 * A contract: survey a body (land and take a core sample), extract tonnes of a product to the client station, or
 * haul freight from the client to another station; all by a deadline. Masses in kg, times in s since J2000, pay in
 * integer credits. arrives is when the offer's signal reaches the ship.
 * Rescue takes the crew off a disabled ship and brings them to the client; tow hauls a hulk there. loaded is true once
 * freight is aboard, the crew is aboard, or the tow is fast.
 * @typedef {{id: number, kind: 'survey' | 'extract' | 'haul' | 'rescue' | 'tow', rush: boolean, client: number,
 *   body: string | null, ore: Ore | null, mass: number, destination: number | null, pay: number, points: number,
 *   deadline: number, offered: number, arrives: number, loaded: boolean, wreck?: Wreck | null}} Contract
 *
 * A disabled ship on a circular equatorial orbit about a body: radius m, phase rad, mass kg.
 * @typedef {{name: string, host: string, radius: number, phase: number, mass: number}} Wreck
 *
 * Price state per station and product: a random walk factor and a glut of recent sales in tonnes.
 * @typedef {{drift: number[][], glut: number[][], day: number}} Market
 *
 * Mining progress: bodies surveyed, a spectrometer pass under way, the last core sample, and whether the rig runs.
 * @typedef {{surveyed: string[], survey: {body: string, progress: number} | null,
 *   sample: {body: string, grade: number} | null, drilling: boolean}} Mining
 *
 * The pilot's record with the Combine: standing points (the score), ships lost, home port, money and the lease
 * debt in integer credits, when the next lease payment falls due, reputation per station, contracts held and
 * offered, the markets and mining.
 * @typedef {{home: Home, points: number, shipsLost: number, credits: number, debt: number, nextPayment: number,
 *   reputation: number[], contracts: Contract[], offers: Contract[], nextOffers: number, nextId: number,
 *   market: Market, mining: Mining, guide: {done: number[], hidden: boolean}, mode: GameMode, base: number,
 *   visited: string[], rivals: {next: number}, fleet: FleetShip[], berthDue: number}} Career
 *
 * A place on a job's way: a station, a body by name (charted or not), or a hulk.
 * @typedef {{kind: 'station', index: number} | {kind: 'body', name: string} | {kind: 'wreck', wreck: Wreck}} Stop
 *
 * A fleet ship's job, scheduled from its estimate (docs/career.md, Fleet): the contract, the station it set out
 * from, when it left, when it reaches each stop (the last is home), and when the contract is done there (paid once).
 * @typedef {{contract: Contract, home: number, left: number, arrivals: number[], done: number, paid: boolean,
 *   propellant: number}} FleetJob
 *
 * A ship the company owns but the pilot does not fly: berthed at a station, or away on a job.
 * @typedef {{ship: Ship, berth: number, job: FleetJob | null}} FleetShip
 *
 * Career: contracts, money and the lease. Explore: free flight from any station, with a logbook of bodies visited.
 * @typedef {'career' | 'explore'} GameMode
 *
 * A named small body: JPL SBDB osculating elements (a in AU, angles in deg) at epoch (JD TDB), with physical data.
 * @typedef {{name: string, a: number, e: number, i: number, node: number, peri: number, meanAnomaly: number,
 *   epoch: number, extent: Vec3, mu: number, albedo: number, rotationHours: number, spectral: string,
 *   group: string}} NamedAsteroid
 *
 * A product a station trades.
 * @typedef {'water' | 'nickel-iron' | 'pgm'} Ore
 *
 * What the hold carries, kg: mined products and contract freight.
 * @typedef {Record<Ore | 'freight', number>} Cargo
 *
 * The ship's upgradable capacities: reaction mass and cargo in kg, and factors on radiator area, crash-couch g
 * tolerance (in g), drill rate and spectrometer range.
 * @typedef {{reactionCapacity: number, cargoCapacity: number, radiatorScale: number, couch: number, drill: number,
 *   sensor: number}} Kit
 *
 * A station: its host body and placement (Earth–Moon L1 or a circular orbit of radius m), its market's price factors
 * on the base prices, and factors for reaction mass and helium-3 fuel.
 * @typedef {{name: string, host: string, placement: 'L1' | 'orbit', radius: number, role: string,
 *   prices: Record<Ore, number>, fuel: number, helium: number, shipyard: boolean, design: StationDesign}} Station
 *
 * How a station is built (docs/world.md, Stations).
 * @typedef {'yard' | 'twin' | 'tanks' | 'refinery' | 'drum' | 'tower' | 'outpost'} StationDesign
 *
 * @typedef {'tug' | 'freighter' | 'torch' | 'clipper' | 'pulse'} ShipClassId
 *
 * How a drive makes thrust (docs/ships.md).
 * @typedef {'chemical' | 'deuterium' | 'fusion' | 'thermal' | 'pulse'} DriveKind
 *
 * A ship class: its drive and the mass budget and systems it is built with. Masses in kg, power in W, areas in m^2,
 * heat capacity in J/K. wasteFraction is the share of jet power that ends up as heat in the ship; fuelEnergy is the
 * energy a kilogram of fusion fuel gives the jet, J/kg (0 without fusion fuel).
 * @typedef {{id: ShipClassId, name: string, drive: DriveKind, exhaustVelocity: number,
 *   thrust: number, dryMass: number, reactionMass: number, fusionFuel: number, fuelEnergy: number, rcsGas: number,
 *   cargoCapacity: number,
 *   length: number, radius: number, rcsForce: number, crew: number, lifeSupportDays: number, wasteFraction: number,
 *   hotelPower: number, hullArea: number, radiatorArea: number, heatCapacity: number}} ShipClass
 *
 * How worn each system is, 1 (new) to 0 (dead).
 * @typedef {{drive: number, rcs: number, radiators: number, sensors: number, gear: number, hull: number, rig: number}} Condition
 *
 * What the attitude controller points the nose at, or 'kill' to just stop rotation.
 * @typedef {'kill' | 'prograde' | 'retrograde' | 'normal' | 'antinormal' | 'radial' | 'antiradial' | 'target' |
 *   'antitarget' | 'burn'} HoldMode
 *
 * The ship: heliocentric state, attitude (body +z is the nose and the thrust direction), mass budget, drive and the
 * state of its crew and systems. step is the integrator's next step size; lost is why the ship was lost, if it was.
 * @typedef {{classId: ShipClassId, position: Vec3, velocity: Vec3, attitude: Quat, omega: Vec3, dryMass: number,
 *   reactionMass: number, fusionFuel: number, rcsGas: number, cargoMass: number, towMass: number,
 *   firing: {torque: Vec3, translate: Vec3}, weapons: {missiles: number, slugs: number, rounds: number}, cargo: Cargo, kit: Kit,
 *   upgrades: string[], docked: number | null, thrust: number,
 *   exhaustVelocity: number, throttle: number, sas: boolean, hold: HoldMode, inertia: Vec3, rcsTorque: Vec3,
 *   length: number, radius: number, hullTemperature: number, radiators: boolean, strain: number, blackout: boolean,
 *   lifeSupport: number, condition: Condition, step: number, crashed: string | null, gear: boolean, anchored: boolean,
 *   landed: {body: number, offset: Vec3, attitude: Quat} | null}} Ship
 *
 * Something the ship can fly to: a body of the game (planet, moon, named or loaded charted asteroid), a charted body
 * not yet loaded (an index into the charted catalogue), or a station.
 * A wreck's index is its contract's id.
 * @typedef {{kind: 'body' | 'charted' | 'station' | 'wreck' | 'raider', index: number}} TargetRef
 *
 * The transfer autopilot. accel is the most it may push, m/s^2; stretch trades time for Δv (1 = fastest); tgo is
 * the time to go and eta the arrival time, both from the last guidance update.
 * side and along fix the arrival point at engagement: the parking-orbit position offset and its velocity direction.
 * departed: the climb out of the starting well is done for this transfer. local: the transfer was engaged inside a
 * planet's system (absent in saves from before it was recorded). flyby: the planet an economy trip passes on the way, when
 * (its periapsis time) and whether that is past (docs/physics.md, Gravity assists); absent in older saves. matching: an
 * economy crossing to a body's orbit has handed over from its Lambert arc to velocity-matching guidance.
 * @typedef {{mode: 'off' | 'transfer' | 'arrived' | 'holding' | 'landing', accel: number, stretch: number, tgo: number,
 *   eta: number, deltaV: number, lastUpdate: number, burn: Vec3, side: Vec3, along: Vec3,
 *   phase: 'cruise' | 'descent' | 'trim' | 'drift' | 'spiral' | 'clear' | 'edge' | 'approach', depart: number, departed: boolean,
 *   local?: boolean, flyby?: {body: number, time: number, passed: boolean} | null, matching?: boolean, status: string, resumeWarp: number}} Autopilot
 *
 * Camera: orbit angles around the focus, distance, and which body (or the ship, -1) it looks at.
 * @typedef {{focus: number, yaw: number, pitch: number, distance: number, chase: boolean, fovY: number,
 *   view: 'external' | 'cockpit' | 'map', lookYaw: number, lookPitch: number, shake: number}} CameraRig
 *
 * The camera's resolved pose for one frame: heliocentric eye position and orientation.
 * @typedef {{eye: Vec3, right: Vec3, up: Vec3, forward: Vec3, fovY: number}} CameraPose
 *
 * A HUD marker at a screen position.
 * @typedef {{x: number, y: number, label: string, detail: string, kind: 'body' | 'ship' | 'prograde' | 'retrograde' | 'thrust' | 'traffic' | 'hostile' | 'missile' | 'own-missile' | 'lead' | 'fleet'}} Marker
 *
 * A polyline on screen in CSS pixels, already split where it passes behind the camera.
 * @typedef {{segments: number[][][], kind: 'orbit' | 'moon' | 'ship' | 'target' | 'fleet'}} ScreenPath
 *
 * How a HUD element reads: plain, dimmed, good, needing care, or wrong.
 * @typedef {'normal' | 'dim' | 'good' | 'caution' | 'warning'} Tone
 *
 * One row of a HUD panel: a labelled value with its unit, a gauge fill from 0 to 1 and a tone; a section heading; or
 * a line of text.
 * @typedef {{label: string, value: string, unit?: string, gauge?: number, tone?: Tone} | {section: string} |
 *   {text: string, tone?: Tone}} Row
 *
 * A titled block of rows.
 * @typedef {{title: string, rows: Row[], tone?: Tone}} Panel
 *
 * A modal screen's row: a choice with its key, a section heading, a line of text (with a detail on its right), or a gap.
 * @typedef {{key: string, text: string, detail?: string, tone?: Tone} | {section: string} | {text: string, detail?: string, tone?: Tone} |
 *   {gap: true}} ScreenRow
 *
 * A modal screen over a dimmed view: the start menu, the comms board, a station's market, the controls card.
 * @typedef {{title: string, subtitle?: string, rows: ScreenRow[], footer: string}} Screen
 *
 * Everything the HUD draws this frame, as finished strings, markers and paths, sorted into the places they belong:
 * the status strip across the top, a next-step hint and notices at the top centre, a banner for loss or pause, the
 * left and right columns of panels, and one modal screen.
 * @typedef {{status: {left: {label: string, value: string, tone?: Tone}[], right: {label: string, value: string, tone?: Tone}[]},
 *   hint: string | null, notices: {text: string, tone: Tone}[], banner: {title: string, lines: string[], tone: Tone} | null,
 *   left: Panel[], right: Panel[], markers: Marker[], paths: ScreenPath[], view: 'external' | 'cockpit' | 'map',
 *   alert: boolean, screen: Screen | null}} Hud
 *
 * An economy search inside a planet's system, spread over frames from the moment it began (t0, with the ship's
 * position and velocity then about planet c): the next departure sample to try and the best arc so far. Not saved.
 * @typedef {{t0: number, c: number, r: Vec3, v: Vec3, orbit: number, longest: number, floor: number, next: number,
 *   best: {tof: number, deltaV: number, depart: number, delay: number}}} Planning
 *
 * @typedef {{bodies: BodyDef[], states: BodyState[], time: number, warpIndex: number, paused: boolean,
 *   started: boolean, shipClass: ShipClassId, ship: Ship, career: Career, camera: CameraRig, target: TargetRef | null,
 *   autopilot: Autopilot, events: string[], view: {width: number, height: number}, rng: number,
 *   overlay: 'comms' | 'market' | 'help' | 'hail' | null, page: 'main' | 'upgrades' | 'ships' | 'fleet' | 'fleet-ship', fleetPick: number, saveRequested: boolean,
 *   saveAvailable: boolean, notices: {text: string, age: number}[], menu: 'main' | 'explore', combat: Combat,
 *   planning: Planning | null, noBurn: NoBurn | null}} Game
 *
 * The no-burn zone the ship is inside now (docs/physics.md, The torch's no-burn zone): what it protects, as a target,
 * and the distance to its edge, m. Worked out each frame; not saved.
 * @typedef {{name: string, ref: TargetRef, edge: number}} NoBurn
 *
 * A raider, a missile and a coilgun slug in a fight, all relative to the player in the player's free-fall frame.
 * stance: closing to hail, hailing, attacking, leaving after being paid, breaking off, surrendered or destroyed.
 * @typedef {{position: Vec3, velocity: Vec3, heading: Vec3, throttle: number, deltaV: number,
 *   stance: 'approach' | 'hail' | 'hostile' | 'leaving' | 'broken' | 'surrendered' | 'destroyed', hull: number,
 *   drive: number, missiles: number, slugs: number, cooldown: number, launch: number, hailed: number}} Raider
 * @typedef {{owner: 'player' | 'raider', position: Vec3, velocity: Vec3, deltaV: number}} Missile
 * @typedef {{owner: 'player' | 'raider', position: Vec3, velocity: Vec3, age: number}} Slug
 * The state of a fight, and when the next chance of one comes; flashes are explosions and hits, fading.
 * @typedef {{raider: Raider | null, missiles: Missile[], slugs: Slug[], flashes: {position: Vec3, age: number,
 *   size: number}[], next: number, cooldown: number}} Combat
 */

export {};
