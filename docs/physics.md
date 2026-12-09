# Physics

The simulation runs in SI units (m, s, kg, K, W) and float64. Every constant and equation here is real unless it is marked Bend. A bend says what was changed, why, and how large the error is.

## Frames and time

- Inertial frame: heliocentric ecliptic and equinox of J2000 (ICRF-aligned). The x axis points to the vernal equinox and z to the ecliptic north pole. All state vectors live here.
- Body-fixed frames: each planet, moon and asteroid rotates by its IAU pole (right ascension α₀, declination δ₀) and prime meridian W(t) = W₀ + Ẇ·d, where d is days since J2000. The source is the IAU WGCCRE report (Archinal et al. 2018). Contact and landing use the body-fixed frame.
- Proximity frame (Encke): within 50 km of a small body, the ship's state is kept relative to that body's centre. This avoids subtracting two nearly equal heliocentric vectors when centimetres matter.
- Time: the simulation clock is TDB seconds since J2000.0 (JD 2451545.0). UTC/TDB differences (about 69 s) are ignored, because nothing in the game needs them. The calendar shown on the HUD is derived from the Julian date. The default start epoch is 2210-01-01. Near 7×10⁹ s a float64 holds the clock to about a microsecond, so each frame's step is taken as (t + Δt) − t, the step the clock really makes. The ship and the ephemeris then share one clock at any frame rate.

## Constants

| Symbol | Value                     | Source                                                  |
| ------ | ------------------------- | ------------------------------------------------------- |
| G      | 6.67430e-11 m³ kg⁻¹ s⁻²   | CODATA 2018                                             |
| c      | 299,792,458 m/s (exact)   | SI                                                      |
| AU     | 149,597,870,700 m (exact) | IAU 2012 Resolution B2                                  |
| g₀     | 9.80665 m/s² (exact)      | standard gravity                                        |
| σ      | 5.670374419e-8 W m⁻² K⁻⁴  | CODATA 2018                                             |
| S₀     | 1361 W/m² at 1 AU         | IAU 2015 Resolution B3 (nominal total solar irradiance) |
| R☉     | 695,700 km                | IAU 2015 Resolution B3                                  |

Gravitational parameters μ = GM are used directly and never recomputed as G·M, because μ is known about a million times more precisely than G. Every value below was checked against the official source on 2026-12-05.

| Body                    | μ (m³/s²)                            | Equatorial / polar radius (km) | J₂         | Geometric albedo |
| ----------------------- | ------------------------------------ | ------------------------------ | ---------- | ---------------- |
| Sun                     | 1.32712440041e20                     | 695,700                        |            |                  |
| Mercury                 | 2.2031868551e13                      | 2,440.53 / 2,438.26 †          |            | 0.142 †          |
| Venus                   | 3.24858592e14                        | 6,051.8                        |            | 0.689            |
| Earth                   | 3.98600435507e14                     | 6,378.1366 / 6,356.752         | 1.08263e-3 | 0.434            |
| Moon                    | 4.902800118e12                       | 1,737.4 (mean)                 |            | 0.12             |
| Mars system / planet    | 4.2828375816e13 / 4.2828375011e13    | 3,396.19 / 3,376.2             | 1.96045e-3 | 0.170            |
| Jupiter system / planet | 1.267127641e17 / 1.2668653435628e17  | 71,492 / 66,854                | 1.4736e-2  | 0.538            |
| Saturn system / planet  | 3.79405848418e16 / 3.793120764959e16 | 60,268 / 54,364                | 1.6298e-2  | 0.499            |
| Uranus system           | 5.7945564e15                         | 25,559 / 24,973                | 3.34343e-3 | 0.488            |
| Neptune system / planet | 6.83652710058e15 / 6.83509860512e15  | 24,764 / 24,341 †              | 3.411e-3 † | 0.442 †          |
| Pluto system / planet   | 9.755e11 / 8.694e11                  | 1,188.3                        |            | 0.52             |

Sources:

- μ: JPL DE440 (https://ssd.jpl.nasa.gov/astro_par.html). DE440 gives the Mars, Jupiter, Saturn, Uranus, Neptune and Pluto systems; the planet alone is the system minus the GM of its moons from https://ssd.jpl.nasa.gov/sats/phys_par/.
- Equatorial radii: https://ssd.jpl.nasa.gov/planets/phys_par.html. The Sun's is the IAU 2015 B3 nominal value.
- Polar radii, J₂ and geometric albedo: the NASA NSSDC planetary fact sheets. J₂ is unnormalised, at the fact sheet's reference radius.
- Moons: GM and mean radius from https://ssd.jpl.nasa.gov/sats/phys_par/.
- † The Mercury and Neptune fact sheets could not be fetched; these values are from memory of the same sources and are not verified.

## Planet and moon positions

The planets follow E. M. Standish, _Keplerian Elements for Approximate Positions of the Major Planets_ (JPL), Tables 2a and 2b, valid 3000 BC to 3000 AD. These tables are chosen over Table 1 (1800 to 2050) because the game is set in the 23rd century.

For centuries T since J2000, each element is x(T) = x₀ + ẋ·T, giving a, e, I, L, ϖ and Ω. Jupiter to Neptune add the correction b·T² + c·cos(f·T) + s·sin(f·T) to the mean anomaly. Then:

```
ω = ϖ − Ω                   argument of perihelion
M = L − ϖ (+ corrections)   mean anomaly, wrapped to [−π, π]
E − e·sin E = M             Kepler's equation, solved by Newton's method from E₀ = M + e·sin M
x' = a(cos E − e),   y' = a·√(1 − e²)·sin E
r = R_z(Ω) · R_x(I) · R_z(ω) · (x', y', 0)
```

The velocity comes from the same anomaly: v' = (√(μa)/r)·(−sin E, √(1−e²)·cos E, 0), rotated the same way.

- Earth: Standish gives the Earth–Moon barycentre. Earth is at r_EMB − (μ_Moon / (μ_Earth + μ_Moon)) · r_Moon,geo, and the Moon at the same point plus r_Moon,geo. The mass fraction is about 0.01215.
- Moon: mean elements a = 384,400 km and e = 0.0549, with i = 5.145° to the ecliptic. The node regresses with an 18.61-year period and perigee advances with an 8.85-year period. This is good to a few thousand km, which is fine for a backdrop and for flybys. The velocity is the true derivative of that position: the ellipse moves at the mean-anomaly rate L̇ − ϖ̇, and the node and the periapsis turn, so it agrees with the motion to a few mm/s (the mean-longitude rate alone was off by about 1 m/s, which a ship holding station by the Moon could not settle against).
- Other moons: Phobos, Deimos, Io, Europa, Ganymede, Callisto, Enceladus, Rhea, Titan, Iapetus, Triton and Charon use JPL's mean elements at J2000 (a, e, ω, M, i, node; https://ssd.jpl.nasa.gov/sats/elem/), so they are near their real places. The mean motion follows from GM and a.
    - Bend: the elements are given in each moon's Laplace plane, taken here as the planet's equator. That is close for inner moons, but about 15° off for Iapetus. JPL notes that mean elements are not meant for precise ephemerides; they drift from the true positions over decades.
- The Moon's Meeus longitudes are of date; general precession (5029.0966"/century) is subtracted to refer them to the fixed J2000 equinox.
- Planet velocities are the central difference (±1 h) of the tabulated positions, so they include the slow turning of each orbit and match how the position really moves.
- Tidally locked moons keep their body x axis toward their planet.
- Accuracy: about arcminutes for the planets, which is thousands of km at Jupiter. That is far below anything a player can see without instruments. Planets are on rails, so their motion is exact with respect to the game's own physics.

## Gravity on the ship

The acceleration is a sum of point masses plus J₂ near the oblate giants and Earth:

```
a_grav = Σ −μᵢ · (r − rᵢ) / |r − rᵢ|³
a_J2   = −(3/2) J₂ μ R² / ρ⁵ · [ (1 − 5 z²/ρ²) x,  (1 − 5 z²/ρ²) y,  (3 − 5 z²/ρ²) z ]
```

The J₂ term is computed in the body's equatorial frame, with ρ = |r − r_body|. It is included within 20 body radii of the planet.

- Sources: the Sun, the 8 planets, Pluto, the Moon, the major moons and the four largest asteroids (Ceres, Vesta, Pallas, Hygiea).
- Pruning: a source is skipped when its acceleration falls below 1e-9 of the total. For example, Saturn's moons do not matter at Ceres.
- Spheres of influence (r_SOI = a·(m/M)^(2/5)): Earth 0.924 million km, Mars 0.577 million km, Jupiter 48.2 million km, Saturn 54.8 million km. They are used only for the on-rails switch and for HUD labels.

### Small bodies

An asteroid's own field comes from its procedural shape:

- Far away (more than 3 shape radii): a point mass with μ = G·ρ·V. Here G·ρ·V is used because there is no measured μ for a procedural rock.
- Near: mascons. The shape's interior is sampled on a grid, and each cell becomes a point mass G·ρ·V_cell. This reproduces lumpy, non-radial gravity near the surface. That matters on an elongated or contact-binary rock, where "down" is not toward the centre.

Example. A 1 km rock with ρ = 2000 kg/m³ has μ ≈ 70 m³/s². Surface gravity is 2.8e-4 m/s² (0.03 milli-g), and escape velocity is about 0.53 m/s. A careless bump at 1 m/s leaves for good.

Spin. Asteroids spin at realistic periods. Rubble piles over about 200 m stay above the roughly 2.2 h spin barrier. Some rocks tumble in non-principal-axis rotation, integrated with Euler's torque-free equations. On the surface, the centrifugal and Coriolis effects arise naturally, because the ship is integrated inertially and contact is resolved in the rotating body frame.

## Integration

- Relative to the dominant body. The ship is integrated relative to the body whose sphere of influence holds it (the central body c). Every other body j acts as a third body (Vallado, section 8.6.3):

    ```
    a = −μ_c r / |r|³ + J₂_c + Σ_j μ_j [ (r_j − r_ship) / |r_j − r_ship|³ − (r_j − r_c) / |r_j − r_c|³ ]
    ```

    A pull that moves the ship and its planet alike then has no effect on the orbit between them. This keeps a parking orbit consistent with the on-rails planet, which a heliocentric integration would not (Jupiter's pull alone would drift a low Earth orbit by hundreds of metres a day).
- Adaptive Dormand–Prince RK5(4) with thrust and mass flow in the derivative. The per-step error allowance is 10 µm in position, 10 nm/s in velocity and 1 g in mass. With it, a coasting orbit keeps its energy to 1e-9 over 100 orbits; that is a test.
- On rails. At warp of 1,000x or more with the engine off, the ship switches to analytic two-body propagation about the dominant body using universal variables (Stumpff functions C(z) and S(z), Laguerre iteration on χ). It moves in chunks of at most 1/64 of an orbit, so a change of dominant body is noticed. This is exact for the two-body problem and costs O(1) per chunk at any warp.
    - Bend: on rails ignores third-body perturbations. Over one high-warp coast, the drift against full n-body is typically under 0.1% of the distance travelled.
- Warp limits.
    - While the drive burns, warp is capped at 10,000x.
    - When the orbit dips into a body or its atmosphere, a frame may cover at most 5% of the time until the ship reaches it, computed exactly from Kepler's equation. Landed, there is no such limit.
    - Flying by hand toward a small target inside another body's sphere (Phobos, a rock near a planet), a straight line through it limits warp the same way.
    - Losing the ship drops warp to 1x.
    - Every limit is on the simulated step, warp times the real frame, so a slow frame rate gets a lower warp rather than coarser steps.
- Attitude is integrated separately (below) with RK4 in 20 ms substeps and renormalisation of the quaternion.
    - Bend: above 10x warp the ship holds its attitude (its spin is stopped), as an always-on attitude hold would. Turning drops warp to 10x.

## Attitude

The ship is a rigid body. Its principal moments of inertia are those of a solid cylinder of the class's length, radius and full mass:

```
q̇ = ½ · q ⊗ (0, ω)
I·ω̇ + ω × (I·ω) = τ
```

- RCS: two thrusters per axis couple, at half the ship's length for pitch and yaw and at the hull radius for roll. A long ship therefore pitches slowly and a squat one fast.
    - The RCS is bipropellant (MMH/NTO, v_e ≈ 2.8 km/s, like the Shuttle's).
    - Propellant is spent in proportion to the average torque used: 2 F / v_e per second at full effort. An empty tank or dead thrusters give no torque.
- SAS damps the spin with a saturated rate loop.
- Attitude holds slew the nose onto a direction.
    - The commanded rate is ω = min(0.6·√(2 α θ), θ / 4 s): time-optimal for large errors, linear for small ones, because √ alone has unbounded gain at zero and chatters.
    - Within ±0.5° of the target the thrusters rest and the ship drifts until a short pulse brings it back. This is the deadband limit cycle real spacecraft use; holding an orbit-relative attitude costs almost no propellant.
    - A 90° slew of the 600 t torch ship takes about half a minute and about 150 kg of RCS propellant.
- Flip-and-burn is a hold onto the opposite of the current nose direction.
- Bend: above 10x warp the ship does not rotate dynamically. It points straight at its hold direction each frame, since a slew of under a minute fits inside one warped frame. Turning by hand drops warp to 10x.

## Propulsion

- Rocket equation: Δv = v_e · ln(m₀ / m_f), with mass flow ṁ = F / v_e. m_f keeps everything aboard except the reaction mass.
- Jet power: P_jet = ½ · F · v_e = ½ · ṁ · v_e². This is why high exhaust velocity needs enormous power.
- Burns reduce mass continuously during integration, so acceleration rises as reaction mass burns off, F / m(t).
- Fusion fuel: each kilogram of reaction mass expelled carries ½·v_e², fed by fusion at the fuel's energy reaching the jet. With no fuel the drive gives no thrust.
    - The torch burns D-He3 at 3.53e14 J/kg (18.35 MeV per 5 amu), every product charged. At 5,000 km/s, ½·v_e² = 1.25e13 J/kg, so the fuel is about 3.5% of the reaction mass.
    - The freighter burns deuterium alone, at 5.81e13 J/kg reaching the jet (below). At 300 km/s, ½·v_e² = 4.5e10 J/kg, so the fuel is about 0.08% of the reaction mass.
- Bend: every drive throttles smoothly from full thrust down to nothing. Real engines have a floor: deep-throttling landing engines reach about 10% (the Apollo descent engine), most far less deep, and a reactor's power and flow cannot drop far. The error matters only where a drive must give less than its floor for long, chiefly hovering on the drive over a large asteroid, where a tug needs 3% of its thrust against Ceres's pull. Floors of 10% to 30%, with the drive pulsing below them and the autoland reworked around that, were built and measured: across the landing matrix they landed 77 to 79 times where full throttling lands 88, and crashed 11 to 15 times against 3, so the bend stays.
- Drive figures per class are in [ships.md](ships.md).

### The fusion torch

At v_e = 5,000 km/s (1.7% of c), a 400 t ship at 0.3 g has F ≈ 1.18 MN and P_jet ≈ 2.9 TW.

Bend: a real reactor this powerful would need radiators of square kilometres to reject even 1% losses. The game assumes a magnetic nozzle that carries almost all losses out with the exhaust. Only a fraction f_w = 1e-6 of jet power reaches the hull as waste heat, about 3 MW in this example. This keeps heat a resource the player manages rather than an impossibility. It is the game's main deliberate engineering fiction; the other is the drives' throttling all the way down (see Propulsion).

### Nuclear thermal

A solid-core reactor heats liquid hydrogen to about 2,700 K and expands it through a nozzle. The Rover/NERVA programme ran such engines on the ground in the 1960s (Koenig 1986, LA-10062-H); Pewee reached a vacuum Isp of about 850 s in 1968, and flight designs aimed at 900 s. The clipper's three engines give 334 kN each at Isp 900 s (v_e 8.8 km/s), the NERVA-2 thrust class.

- Bend: the reactor's own fuel burn-up (grams of uranium an hour) is not tracked; only hydrogen is a consumable.
- About 0.05% of jet power is lost into the structure as waste heat, 2 MW at full thrust.

### D–D fusion

Deuterium fuses with itself by two branches of nearly equal rate: D + D → T (1.01 MeV) + p (3.02 MeV), and D + D → He-3 (0.82 MeV) + n (2.45 MeV) (Bosch and Hale 1992, Nuclear Fusion 32, 611). On average 3.65 MeV a reaction, 8.74e13 J per kilogram of deuterium.

- The neutron carries 2.45 MeV in half the reactions: 34% of the energy, which no magnetic field can turn. The other 66%, in charged particles, heats the exhaust: 5.81e13 J/kg reaches the jet.
- The neutrons are stopped in a shield and their heat rejected by the drive's own radiators at about 1,500 K. At full thrust (15 GW of jet) that is 7.6 GW, needing about 15,600 m² of radiator counting both faces (εσT⁴ with ε = 0.85). These radiators belong to the drive; the hull's heat budget (below) sees only a small share of the losses.
- Deuterium is one hydrogen atom in 6,400 in ordinary water (VSMOW, 155.76 ppm), so the freighter refuels wherever water is sold.
- Bend: as for the torch, all charged-particle power is taken to reach the jet, and the tritium and He-3 that the reactions breed are not burned. A real nozzle would lose tens of percent more to the radiators; burning the bred fuel would add up to a third more energy.

### Nuclear pulse

Small nuclear charges are detonated behind a pusher plate; the plate and its shock absorbers turn each blast into a push. General Atomics' Orion studies (1958 to 1965; Dyson 2002) gave effective Isp of about 2,000 to 6,000 s for ships of hundreds to thousands of tonnes. The freighter uses 2,000 s (v_e 20 km/s) and 8 MN averaged over one pulse a second.

- Bend: thrust is applied as its average. Each pulse is really a kick of about 4 m/s spread by the absorbers over a fraction of a second; the plume flashes once a second to show it. The path differs from the averaged one by under 2 m per pulse.

### Relativity

Kuiper-belt trips at 1 g peak around 5% of c, where γ − 1 ≈ 0.00125. The simulation stays Newtonian. The HUD shows the ship-clock time dilation γ for flavour, and that value is computed exactly.

## Trajectory planning

- Hohmann between circular coplanar orbits r₁ and r₂:
    - Δv₁ = √(μ/r₁)·(√(2r₂/(r₁+r₂)) − 1)
    - Δv₂ = √(μ/r₂)·(1 − √(2r₁/(r₁+r₂)))
    - t = π·√((r₁+r₂)³ / (8μ))
- Brachistochrone (straight line, no gravity): for constant acceleration a, accelerate to the midpoint, flip and decelerate. Then t = 2·√(d/a), peak speed v = √(a·d) and Δv = 2·√(a·d). This is the quick estimate in [design.md](design.md).
- Lambert: the universal-variable formulation (Curtis, algorithm 5.2), solved by bisection on z, which cannot wander off.
    - It is single-revolution, short or long way by the sense of motion. It finds the conic joining two positions in a given time.
    - The economy planner scans Lambert transfers to the target over the next three years, or 90% of the life support aboard if that is shorter, and picks the arrival time that needs the least impulsive Δv.
- Transfer guidance: generalised zero-effort-miss / zero-effort-velocity feedback (Guo, Hawkins and Wie, 2011).
    - Each update coasts the ship and the target, unpowered, to the arrival time along their real paths:

    ```
    ZEM = r_target(t_f) − r_coast(t_f)
    ZEV = v_target(t_f) − v_coast(t_f)
    a(now)    = 6 ZEM / t_go² − 2 ZEV / t_go
    a(arrive) = −6 ZEM / t_go² + 4 ZEV / t_go
    ```

    - This is the energy-optimal command; it varies linearly in time between the two ends. Gravity enters through the coasting paths: two-body about the dominant body, or about the Sun once the ship is unbound.
    - Re-solving every frame closes the loop on all errors, including the n-body pull the coast leaves out.
    - Fastest: flip-and-burn. Away from the target the fastest plan flies a true brachistochrone.
        - Velocity-to-be-gained guidance: the wanted velocity points at the arrival point, at the speed the ship can still brake from, √(2·0.85·a·d). The drive thrusts at the chosen acceleration a toward the difference between that and the actual relative velocity.
        - The flight: the ship burns straight at the target, flips once when it is going faster than it can stop, and brakes retrograde at full thrust. Sideways drift is cancelled along the way.
        - The flip on screen: a burn direction more than 30° off the nose is a flip. Warp drops to 10x while the ship turns, then returns, so the 180° slew is flown and seen rather than snapped.
        - Δv still needed: with v₀ the closing speed and b = 0.85·a, it is (2·v_p − v₀) plus any sideways speed, where v_p² = (2·a·d + v₀²)·b/(a + b) is the peak speed.
        - Hand-over: inside the last 15 minutes, ZEM/ZEV takes over for a precise arrival. t_go there is the shortest for which both ends fit within the chosen acceleration.
    - Longer plans (1.5x, 2x, 3x the fastest time, or the economy arrival time) fix the arrival date. The command then stays below the limit and spends less Δv.
    - Terminal phase: in the last 15 minutes the arrival time is fixed and the guidance counts down to it, so re-solving cannot chase the target forever.
    - The longer plans' energy-optimal profile ramps thrust down to zero at the midpoint and up again, spending less Δv than flip-and-burn.
- Economy crossings: once out of the starting well, a trip to another planet's system follows its Lambert arc about the Sun, as it was planned; an arc about the body the ship happens to be in (the Moon, from Tsiolkovsky Yard) would ignore the Sun and Earth that shape a months-long path, and flew ships into the Moon. A trip within one planet's system keeps its arcs about the body the ship is in.
    - The arc meets the target's position, not its velocity. For an arrival in orbit about a body, once the time left is within 1.5 times the fastest arrival that also matches velocity, the fixed-time guidance takes over for good, as the timed plans arrive, with the arrival time put back to allow it. Without it the ship met the gate at the hyperbolic excess speed, and the well bent the arc into the planet.
- Departure: from deep in a planet's or moon's well, the autopilot first burns prograde until the body pulls with under a tenth of the planned acceleration. Guidance steering at the target from there would otherwise thrust partly downhill for half of every orbit, and fall when the well pulls harder than the drive.
    - For a target outside the system it burns on until the orbit is unbound and the ship is three radii out.
    - A target inside the same system (the Moon from Earth orbit, Deimos from Mars orbit) is flown to once the ship is out of the strong part of the well, or at once if the target lies deeper in it than the ship.
- Kepler propagation uses universal variables (Laguerre iteration on χ, falling back to bisection on near-radial orbits where it stalls at the limit of float precision; F(χ) rises strictly since dF/dχ = r), except on clearly hyperbolic orbits (−r/a > 0.05). Those use the hyperbolic Kepler equation e sinh H − H = M by Newton's method from H = asinh(M/e). That stays well conditioned for a torch ship at a thousand kilometres a second over years, where the universal-variable iteration diverges.

### Gravity assists

An economy trip about the Sun may pass one planet on the way, letting its gravity turn the ship's path for free, with a burn at closest approach where that helps.

- Patched conics: the route is two Lambert arcs about the Sun, from the ship to the flyby planet and from there to the target, joined by a hyperbola about the planet. The hyperbolic excess velocities in and out, v∞ = v_ship − v_planet, are what the planet sees.
- The flyby: a hyperbola with periapsis r_p bends v∞ by asin(1/e_in) + asin(1/e_out), where e = 1 + r_p·v∞²/μ for each leg (Vallado, "Fundamentals of Astrodynamics and Applications", section 12.4). A pass turns the path for free; only |v∞| changes need fuel.
    - Powered flyby: when the two |v∞| differ, the burn is made at periapsis, where it costs Δv = |√(v∞,out² + 2μ/r_p) − √(v∞,in² + 2μ/r_p)|, far less than the same change made away from the planet (the Oberth effect).
    - The periapsis r_p is solved by bisection so the hyperbola turns v∞,in onto v∞,out. It is kept at or above the clearance that keeps cruises clear of planets (1.5 radii plus any air), and outside a planet's rings. If even that pass cannot turn far enough, the rest of the turn is paid for as a burn on v∞,out, 2·v∞,out·sin(shortfall/2).
- The route's cost is the departure burn, the flyby's, and the arrival's: |v₁ − v_ship| + Δv_flyby + |v₂ − v_target|, the same measure as the direct economy plan.
- The search, when an economy trip about the Sun is engaged: every planet but the one the ship departs and the target's own, a 24 × 24 grid of flyby time and arrival time within the horizon, then a pattern search about the best. It costs about 5,000 Lambert solutions (30 ms), so it is spread over frames, about 128 a frame (under 1 ms). The ship waits where it is meanwhile, about a second.
    - The horizon is the economy planner's three years, but at most 90% of the life support aboard: a route the crew do not live through is no saving.
    - The flyby route is taken when it costs at most 90% of the direct one (a longer trip for a marginal saving is no bargain), or when only it arrives within the life support and the ship carries its Δv.
    - Measured from 2210-01-01: Earth to Ceres within 600 days, 47 km/s direct, 21.5 km/s via Venus; Earth to Saturn within three years, 49 km/s direct, 34 km/s via Venus. Many trips gain nothing, as the planets stand.
- An economy trip about the Sun waits for the search before it leaves its well. If the route it settles on, flyby or direct, needs more than 90% of the Δv aboard, the plan is refused with the reason: the rest covers what finite burns and guidance lose against the impulsive plan. Flown with no margin, a pulse freighter ran dry over Mars and fell in.
    - The refusal says when the next window opens: departure dates are tried every 10 days for 26 months (one Earth–Mars synodic period), with the ship's offset from the body it would depart carried along, until the direct economy route fits the Δv aboard by the same margin. The search costs about 6,000 Lambert solutions and is spread over frames like the flyby search; until it is done the status says it is looking. A flyby route might open a window sooner; only the direct route is tried. Measured, a thermal clipper at Tsiolkovsky Yard can reach Hall Dock about seven months in every 26, a pulse freighter about thirteen.
- Flying it: the cruise re-solves every frame, as the direct plan does.
    - Before the flyby, about the Sun, the arc aims at the B-plane point: the planet's position at the flyby time plus b·B̂, where b = r_p·√(1 + 2μ/(r_p·v∞²)) is the impact parameter and B̂ = v̂∞,in × ĥ, ĥ along v∞,in × v∞,out. The Sun-centred arc ignores the planet's pull; aiming the straight asymptote there is what the pull then bends onto the planned hyperbola.
    - Inside the planet's sphere of influence, the arc is solved about the planet, to the planned periapsis point at the flyby time, from the ship's own v∞,in.
    - From the flyby time, while still inside the sphere, the drive matches the speed the outgoing arc needs, √(v∞,out² + 2μ/r) along the ship's motion: the periapsis burn, spread over the pass for a weak drive. Then it coasts out.
    - Once outside, the economy plan's arc about the Sun takes it to the target as usual.
    - Cruises do not steer clear of the flyby planet while passing it: the planned pass already keeps the clearance.
- Flown by the fusion freighter, each pass within a kilometre of its planned periapsis and at the planned minute, against the same trip flown direct (a direct plan settled in orbit every time):

    | Start          | Trip           | By      | Days | Δv by the flyby | Δv direct |
    | -------------- | -------------- | ------- | ---- | --------------- | --------- |
    | 2210-01-01     | Earth to Ceres | Mercury | 360  | 31.9 km/s       | 67.8 km/s |
    | 200 days later | Earth to Vesta | Venus   | 360  | 41.1 km/s       | 48.2 km/s |
    | 200 days later | Mars to Vesta  | Mercury | 343  | 33.5 km/s       | 50.5 km/s |
    | 600 days later | Mars to Pallas | Venus   | 360  | 31.6 km/s       | 41.4 km/s |
    - Measured in Node, a frame of the search costs under 2 ms in all, and engaging about 2.3 ms.

### Arrival

How the autopilot ends a transfer depends on what the target is. Each kind of arrival has a point and velocity the ship can actually hold, so the guidance always has a reachable goal. The torch ends its arrivals by way of the edge of its no-burn zone ([below](#the-torchs-no-burn-zone)).

| Target                   | Arrival                                | Example                      |
| ------------------------ | -------------------------------------- | ---------------------------- |
| Station or disabled ship | Holds station 1 km off                 | Tsiolkovsky Yard             |     | Small body: its sphere of influence is under three parking radii, or circular speed there is under 20 m/s | Holds station beside it | a charted rock, Phobos, Deimos |
| Large body               | Captures into a circular parking orbit | Ceres, the Moon, Mars, Titan |

Geometry:

- Parking orbit radius r_p: 1.25 radii plus any atmosphere.
- Station-keeping point:
    - Stations and disabled ships: 1 km from the hub.
    - Small bodies: one radius above the surface, but no farther out than halfway to the edge of the sphere of influence, so the body's own gravity is the one that counts there.
    - Moons too small to orbit (Phobos, Deimos): their L1 or L2 point, on the line to the planet at the Hill radius r_H = a·(m/3M)^(1/3) (Murray and Dermott 1999, §3.9). Which end is chosen once, from the ship's approach, since the line itself turns with the moon. There the moon's pull, the planet's tide and the turning balance, so holding costs little; anywhere closer, the moon's own pull (about 5 mm/s² beside Phobos) has to be held off all the time. For Phobos r_H is about 16.6 km from the centre, some 5 km above the surface.
- Approach side: the point sits on the side the ship comes from. While the target is more than 50 standoffs (or gate radii) away and the end is not yet near, the side follows the line of sight at each update, then it is fixed. A path that curves on the way in never ends on the far side, through the body.

The cruise:

- Fastest plan, outside a planet's system: flip-and-burn to the station-keeping point or the gate's position, then the fixed-time ZEM/ZEV phase over the last 15 minutes, which takes the gate's velocity too. A fixed point demanding a velocity cannot be held, and straight-line guidance would hover short of it.
- Longer plans outside a planet's system: fixed-time ZEM/ZEV all the way.
- Economy plans, and every trip inside a planet's system: velocity-to-be-gained on a Lambert arc (Battin 1999, §14), below. The energy-optimal guidance assumes gravity that does not change with where the thrust moves the ship, which fails deep in a well.

Holding station (stations and small bodies):

- Cruise to the station-keeping point, which moves with the target. In the last stretch (or at any time on a Lambert arc, which matches position but not velocity), the trim takes over as soon as the ship closes faster than it could stop at the planned acceleration.
- Trim: a wanted velocity that closes the distance at d/20 s, but never faster than it can brake from at half the planned acceleration, and a velocity loop on top over 5 s (never quicker than three steps, so long steps at high warp cannot ring). The drive gives the part along the nose and RCS the rest, as in the autoland. The drive fires only with the nose within 10° of its aim; a command too big for RCS waits for the turn.
- Velocities and accelerations of the point are differences of its position (over 10 s and 60 s), so the trim agrees with its own goal and the ephemerides' fine-grained noise stays out of it.
- Arrived: within 2% of the standoff (at least 5 m) and 2 cm/s, or 1% of the circular speed, whichever is more.
- Hold: then the ship holds the point until the pilot takes over.
    - It drifts while within twice the arrival tolerance and corrects once outside, gently (distance over 5 minutes, velocity over 1 minute).
    - The steady pull on the point (its motion less the gravity there) is fed forward. Where it is larger than RCS can give, it is flown on the drive with the nose held on it; smaller commands (under half what RCS can give, never over 0.01 m/s², and never over 2% of the drive) go on RCS with the nose held still, since turning a big ship costs more than the correction. The cap matters for heavy ships with strong RCS: translating on RCS costs gas in proportion to the ship's mass. The share of the drive matters for a weak one: under the fusion freighter's 0.1 m/s² the small corrections of a descent to Ceres lasted hours and emptied its RCS, and with no gas the hull tumbled. Below a fifth of its RCS gas, a ship with a drive also translates on the drive only, keeping the rest for turning.
    - About 1 t of RCS gas in six hours beside Phobos or Deimos, a few hundred kilograms by a station or a rock.
- The hold ends when the pilot:
    - flies by hand: throttle, a hold, or translation
    - presses L to land, Space to dock, Tab or B
- Warp: the trim and the hold fly frames of under 1.7 s, which is 100x at 60 frames a second.

Orbit capture (large bodies):

- Gate: the cruise flies not to the parking orbit but to a gate state outside the strong part of the well:
    - Gate radius: r_g = max(2·r_p, √(μ / (0.1·a))), with a the planned acceleration. There the body pulls with under a tenth of the drive, so the straight-line braking of flip-and-burn holds.
    - The gate is the apoapsis of a descent ellipse with periapsis r_p, on the approach side, moving with the target plus the apoapsis speed v_g = √(2μ·r_p / (r_g·(r_g + r_p))) across the line of sight. That is a state on a real orbit, so it can be met.
- Descent: velocity-to-be-gained along the descent ellipse.
    - Each update takes the ellipse's own velocity at the ship's true anomaly, √(μ/p)·(−sin ν·p̂ + (e + cos ν)·q̂). Gentle corrections pull the ship back onto the ellipse and into its plane over 2 minutes, and the drive closes the difference over 10 s.
    - Gravity is the ellipse's, so nothing is predicted far ahead. A fixed-time energy-optimal descent was tried and fails here: over half an orbit in a curved field its assumptions break.
    - Its half-period is about 2.3 h at the Moon, 3 h at Mars and Ceres, and 17 h at Jupiter.
- Entering orbit: past periapsis (or within 2% of r_p), the same law flies the circular orbit at r_p at the ship's place in the plane.
- Arrived: the osculating orbit about the target has its periapsis above the surface and any atmosphere by 5% of the radius, its apoapsis under 1.5·r_p, and the velocity within 2% of circular. A captured orbit needs no hold.

For every arrival:

- Never on a collision course: holding needs the ship settled at centimetres per second on its point, and capture needs a periapsis above the surface.
- Giving up: a trim that has not settled after 2 hours stops the autopilot with the reason (killing 6 km/s at 0.3 g alone takes 35 minutes).

Departure:

- Leaving a planet or moon for a target outside its system, the autopilot first burns prograde until the orbit is unbound and the ship is three radii out. The climb is done once per transfer: the cruise's own burn may take the energy back below zero, and a climb that switched on again would turn the ship to and fro between the two burns every frame, spending its RCS on the turns.
- For a target inside the system on a fastest or longer plan, it climbs out of the strong part of the well (where the body pulls with over a tenth of the drive) or up to the target's own distance, whichever comes first, once. Economy trips do not climb: the Lambert arc leaves the parking orbit directly.
- Far out at a moon's edge (beyond half its Hill radius: Tsiolkovsky Yard, by the Earth–Moon L1 point), the ship departs from the planet, not the moon.

Lambert guidance (economy plans, and trips inside a planet's system):

- Which trips: those engaged inside a planet's system, and a crossing from outside once it reaches where the planet pulls with over a tenth of the planned acceleration (the fusion freighter by Mars). A fast crossing to a gas giant's station keeps its fixed-time guidance, which brakes, until then: switched to arcs on entering Jupiter's sphere of influence, it handed over 7 million km out at 130 km/s and overshot. Saves from before this was recorded go by the ship's place alone.
- Each update solves Lambert from where the ship is to the goal at the fixed arrival time, about the body that dominates here, and the drive closes the difference to that velocity.
- Economy inside a system: the scan solves Lambert about the shared planet, up to twice the Hohmann time between the two radii; longer single-revolution arcs reach out of the system, where two-body Lambert no longer holds. It also scans the departure moment over one parking orbit, as a real transfer waits for its moment, and the ship coasts until then. Arcs that pass within 1.05 radii of the planet are refused.
- The in-system economy scan is about 1,900 Lambert solves. It runs three departure moments a frame (planning, over eight frames) from the moment it began, so the plan is the same as if it ran at once and no frame stalls.
- Longer and fastest plans inside a system: the time is stretched in steps of 25% until the arc clears the planet.
- Economy about the Sun: as before, a Lambert scan over three years from where the ship is once departed.

Weak drives:

- If r_g would lie beyond half the sphere of influence, the drive is too weak to capture by gate and descent. The fusion freighter deep in a well is an example: at 0.005 g it pushes with under a tenth of the pull inside about 28,500 km of Earth and 9,400 km of Mars.
- Such drives spiral instead (below).
- A weak drive's RCS turns its hull about once in a trip, so its arrival at a rock or station spends turns sparingly. Coasting in on an economy arc, it turns to brake (against its motion relative to the goal) while it has hours to do it slowly. In the trim it never asks to close faster than it already does, holds the nose on the brake with the drive giving only the command along it, and below 5 m/s holds the nose still and finishes on RCS. Before, a freighter handed a 6 km/s arrival swung its hull three times, emptied its RCS and flew past the rock.
- Known limit: a loaded fusion freighter on a timed plan to a station circling a big asteroid (Olbers Depot with 60 t aboard, on the 2x plan) can still empty its RCS in the trim and stop short, "Could not settle". The turn off the steer-clear heading onto the brake costs most of the gas, and the slow approach after it drifts. Empty, the same trip holds station.

Before engaging:

- The autopilot estimates the Δv and the trip time for the chosen plan: a straight-line trip at the planned acceleration, stretched by the plan, plus the relative velocity to match.
- It warns when either is more than the ship has. The estimate errs high, so it warns rather than refuses.

Bodies in the way:

- At each update of the cruise, every planet and moon but the target, and every small body over 100 km in radius (Ceres, Vesta, Pallas, Hygiea, Psyche), is checked against the ship's path relative to it, as a straight coast: when and how close it would pass. Before the big asteroids were added, a loaded fusion freighter bound for Olbers Depot flew into Vesta. The torch checks every small body.
- A pass closer than a clearance (1.5 radii plus any atmosphere, at least 200 km above the surface) within the time to go is a threat. The nearest threat in time is steered round: a push across the line of sight, away from the body, sized to move the closest approach out to the clearance in the time left, 2·(clearance − miss) / t², added to the cruise's command.
- This bends the path round the body; it does not plan a new route. The Yard-to-rock trip that passed through the Moon now clears it.

Low-thrust spirals (the fusion freighter deep in a well):

- A drive under a tenth of the planet's pull where it works cannot fly the gate and descent or the Lambert arc. It spirals instead, by tangential thrust (Edelbaum 1961): prograde raises the orbit, retrograde lowers it, and between circular orbits it costs |v₁ − v₂|.
- The law: velocity-to-be-gained toward the circular speed at the ship's own radius, along its motion (which keeps the orbit round), plus a radial drift toward a wanted radius r*, no faster than 80% of what the drive can climb at (dr/dt ≈ 2a·√(r³/μ)) and closing over six hours. The drive, weak as it is, flies the difference at full strength: mostly tangential thrust, as a spiral should.
- To a target circling the planet (a moon's L-point, a station): r* = a_t·(1 − k·θ), with a_t the target's radius, θ the angle the target leads the ship by, and k = 0.2 per radian, clamped to ±5%. A lagging ship drops to a lower, faster orbit and gains, a leading one rises and falls back; as θ closes, r* returns to a_t. Within 20 km (or two standoffs) and 0.5% of the radius, the trim takes over.
- To the planet itself: r* is the parking radius, and the ship is in orbit once captured near circular (eccentricity under 0.05).
- The spiral flies in the target's orbital plane (a moon's is tilted from a station's), pulling the position into it gently; a weak drive changes plane as it goes.
- Beside a small moon, a weak drive holds not at its L-point but on the moon's own orbit, three Hill radii ahead of or behind it, on the side it approaches from. There the moon's pull (0.3 mm/s² at Phobos) is under the freighter's thrust, and an approach along the orbit never crosses the moon; at the L-point, on the line to the planet, the approach would skim it.
- The spiral hands over to the trim only when the ship could stop in the distance left (v² < a·d).
- Close to a moon, what moves a ship relative to it grows as n²·L (n the moon's orbital rate, L the distance): the tide and the coupling of the orbit (Clohessy and Wiltshire 1960). A weak drive can only manoeuvre there if it pushes harder than that at the hold distance. Deimos, with a 30-hour orbit, asks 0.14 mm/s² at 64 km; Phobos, with 7.6 hours, asks 2.6 mm/s² at 50 km. The freighter's 49 mm/s² covers both. The autopilot declines a drive too weak for such a moon, with the reason, and the contract board does not offer the job.
- Leaving a planet: the prograde departure burn is already a spiral at low thrust.
- Between planets, a weak drive flies in legs. It leaves by the prograde departure burn, cruises between the planets like any other drive (at 0.005 g the freighter pushes eight times harder than the Sun pulls at 1 AU), and arrives at a station or high point in the target planet's system. A target deep in the well is a second leg, which spirals down.
- Where the planet pulls harder at the target than a tenth of the drive (Hall Dock, where Mars pulls with 0.08 m/s² against the freighter's 0.05 to 0.1), the crossing does not aim at the target itself: Mars's pull adds about 1.4 km/s on the way in, and aimed straight at Hall Dock the freighter met Mars's system at 2.8 km/s 44,000 km out, more than it could stop. It ends instead at a staging orbit, where the planet pulls with 8% of the drive (about 93,000 km from Mars loaded), in the target's plane on the side it comes from, at circular speed: a state on a real orbit the crossing can meet. The spiral flies on from there to the target, and no braking hand-over comes before.
- The spiral's time to go counts at least the distance left at the speed it closes with, so its frames stay long (high warp, where the attitude is set, not turned by RCS) through the hours of phasing near the end.
- A weak drive's trim closes over at least an hour: hurried, the freighter fired drive and RCS flat out from 20 km, overshot and emptied its RCS in minutes. Engaged on such a target from outside its system, the autopilot declines with the reason and names the second leg.
- A drive far weaker than the freighter's, under about 1 milli-g, could not shed the speed it arrives with in the day or two it takes to fall in; it would need low-thrust trajectory optimisation (thrust shaped over months, as Sims–Flanagan or Q-law methods do), which the autopilot does not do. No class is that weak.
- At 0.005 g, the spiral from Hall Dock down into Mars orbit takes about half a day.

### The torch's no-burn zone

The torch's exhaust carries 20 TW at 5,000 km/s. Anything in its path for hundreds of kilometres would be cut apart, so its drive must not fire within 1,000 km of what it could harm. The rule is enforced by an interlock, not by a fine: inside the zone the drive does not light, whatever the throttle says.

Protected:

- every station's hub
- the surface of every body: planets, moons and small bodies alike
- other ships: disabled ships, and raiders that have surrendered, broken off or are leaving

Not protected:

- a raider that is approaching, hailing or attacking. A ship that cannot burn near an attacker would only lose fights. Bend: the exhaust is not modelled as a weapon, so burning toward a raider does it no harm. Real exhaust would wreck it, which would make the torch the best warship as well.
- a hulk in tow, which rides with the ship
- traffic, which is scenery that never interacts ([combat.md](combat.md#traffic))

The HUD's DRIVE panel shows NO-BURN ZONE, what it protects, and the distance to the edge. Throttle pressed inside the zone does nothing, and a notice says why.

Arrival beside a station, a small body or a ship:

- The cruise ends not at the station-keeping point but at an edge point 1,050 km out (from the hub, or from the surface of a body), outside the zone. The drive trims onto it and stops there.
- Where the target circles a planet or moon (a station, a small moon's L-point, a disabled ship), the edge point lies on the target's own orbit, ahead of it or behind it, whichever is nearer the ship as it comes in, and turns with it. There the host's tide does not pull the ship off it. Where that orbit lies inside the host's own zone, the point is raised to 1,050 km above the host and turned along until it is 1,050 km from the target: by 20 km at Piazzi Port.
- Handed over by the cruise faster than the trim could stop at the planned acceleration (inside a planet's system it hands over as late as it can still brake), the ship first stops relative to the edge point on the whole drive: an overshoot would carry it into a zone, where the drive locks.
- Inside a planet's system the cruise hands over once it must brake, which can be far out: 390,000 km from Tsiolkovsky Yard on the 2x plan. The stop then has time in proportion, 2·√(d/a) plus twice the time to kill the speed it comes in at; while farther than two edge distances it leaves the work to the drive and fires no RCS to translate; and while farther than twenty it takes frames of a fortieth of its time to go, as the cruise does, so the hull is not turned by RCS for a day.
- Coming in from straight above or below the target, the line to the edge point would pass through the target's zone, where the drive locks mid-brake. The trim then aims first at the point above the edge point at the ship's own distance from the host, then comes straight down to it.
- From the edge, RCS flies the last leg. About the Sun, or at Tsiolkovsky Yard (by the Earth–Moon L1 point, turning once a month), it is a straight trim closing at no more than 25 m/s.
- About a planet or moon a straight line would cost 2·n·L in Coriolis push alone (Clohessy and Wiltshire 1960): 480 m/s at Phobos. So the leg uses the orbit instead:
    - Phasing while far: relative to the goal, a ship whose guiding centre is a radius offset x_c below drifts ahead at 1.5·n·x_c, and its speed along the orbit sets that centre, x_c = 4x + 2·v_t/n. The law sets the speed along the orbit for the centre it wants, for a drift of at most 25 m/s, closing no faster than over one orbit (faster rings). It leaves the radial swing about the centre to the orbit's own motion and damps it gently.
    - Offsets are counted from the radius a free orbit turning at the goal's rate would have. A moon's L-point turns with the moon a Hill radius off its orbit (64 km at Deimos); counted from the L-point itself, the drift stalled from one side.
    - A hop once it is cheap: a hop over L in at most half an orbit costs about n·L/4 at each end. Once that is under 20 m/s, the Clohessy–Wiltshire two-impulse transfer to the goal at a fixed arrival time is re-solved each step as velocity-to-be-gained: [x; y](t) = Φrr·[x₀; y₀] + Φrv·[ẋ₀; ẏ₀], with Φrr = [[4 − 3c, 0], [6(s − τ), 1]] and Φrv = [[s, 2(1 − c)], [−2(1 − c), 4s − 3τ]]/n, s and c of τ = n·t. Φrv is regular for τ between 0 and 2π. Across the plane it closes in a straight line.
    - Beside a moon, a push across the line of sight keeps the closest approach two radii from its centre, as the cruise steers round bodies in the way.
    - The trim takes over at the end of the hop, or once it must brake.
- The trim then settles on the station-keeping point as before, on RCS alone, closing over at least ten minutes near the end.
- Warp: the leg flies frames of up to a minute (at most a thousandth of the distance to go, in metres), and the trim's as before.
- Phobos is declined, with the reason: its L-points lie 5 km above the ground, too close for a leg flown without the drive (measured, the approach ran dry or ended on the surface). The autopilot declines a torch at any small moon whose L-point is within one radius of its surface.

Measured, the last leg on RCS from the edge point (from either side), and clearing a zone from the dock:

| Leg                         | Time on RCS | RCS gas |
| --------------------------- | ----------- | ------- |
| Clearing Hall Dock          | 11 h        | 3–4 t   |
| Clearing Tsiolkovsky Yard   | 11 h        | 14 t    |
| Closing on Tsiolkovsky Yard | 13 h        | 14 t    |
| Closing on a charted rock   | 13 h        | 9 t     |
| Closing on Hall Dock        | 22 h        | 15 t    |
| Closing on Deimos           | 22 h        | 16–28 t |
| Closing on Piazzi Port      | 12–23 h     | 18–19 t |
| Closing on Olbers Depot     | 19–21 h     | 18–19 t |
| Closing on Marius Station   | 14–17 h     | 26 t    |
| Closing on Huygens Landing  | 16 h        | 19–20 t |
| Closing on Tombaugh Outpost | 18 h        | 16 t    |

Orbit capture: the torch's parking orbit is 1,050 km above the surface (or 1.25 radii, if that is higher), so capture and the orbit itself stay outside the zone. Where that comes within 1,050 km of a station's orbit about the same body, it parks 1,050 km above the station's orbit instead: at Vesta, Ceres, Ganymede and Titan. Measured before, the descent into Vesta's orbit met Olbers Depot's zone and spent 47 t of RCS. The torch cannot land on a planet or a large moon: the drive would have to burn all the way down. A new torch placed on a parking orbit (in tests) is put 1,100 km up, above its zone.

Landing: the autoland flies on RCS alone inside the zone, and waits to touch down until the ship stands within 5° of the local slope: a long hull swings its feet across the ground as it turns. The torch lands only on bodies circling the Sun whose surface pulls with under half its RCS acceleration: rocks and small asteroids such as Eros, not Ceres or Vesta. It does not land on moons at all: measured, a round trip from Hall Dock to Phobos's surface and back costs about 80 t of RCS, more than the torch carries. Elsewhere the autoland declines with the reason, and the contract board offers the torch no such surface work.

Departure from inside a zone (docked, holding, landed):

- Landed on a small body, the autopilot first lifts straight off on RCS at 2 m/s with the turning ground, out to two radii from the body's centre, so the ship neither slides nor falls back.
- It then clears the zone on RCS, toward an edge point of whatever the ship is deepest inside: straight out at 25 m/s, or about a host by a steady drift along the orbit, toward the side nearer the destination, chosen once. Leaving needs no stop: one push of about 8 m/s sets a 25 m/s drift that carries the ship out past the edge.
- Once outside every zone it plans the transfer from there, as if engaged afresh. A plan refused then (not enough Δv) stops the autopilot with the reason; the plan is checked before clearing too.
- Engaged inside the target's own zone, it goes straight to the last leg.
- A goal in the same system nearer than a quarter of the ship's distance from the planet (a station's edge point, a few kilometres off) is flown to without the climb out of the well, which would only carry the ship past it into the zone.

RCS budget: the torch carries 70 t of bipropellant, about 230 m/s with full cargo. Measured, a round trip from Hall Dock to Deimos and back to dock leaves about a third, and one from Tsiolkovsky Yard to a landing on a charted rock and back to dock about a quarter. 12 t would not have reached the edge of either zone; 80 t pushes a full-load haul from Earth to Mars over 80% of the reaction mass.

Paths:

- The cruise steers the torch round every body, small bodies included, with a clearance of 1,025 km above the surface.
- Lambert arcs inside a planet's system start 1,025 km above the planet, where the torch's drive is free. In flight the arc is followed as it is: a goal just outside a zone (Piazzi Port's edge point, 50 km above Ceres's) is only met by arcs that graze it, and holding arcs to the floor there kept postponing the arrival.
- While the drive burns a big turn, the torch fires no RCS at what the turn will close anyway.

Known limits:

- Bend: fleet ships the pilot does not fly ([career.md](career.md#fleet)) are not integrated. Each job is scheduled from the voyage estimate for its class, and the nav map shows it on straight lines between its stops. The estimate is the same one that times offers, so the schedule is as right as the offers are; full physics for every fleet ship would multiply a frame's cost by the fleet's size.

- A chemical tug cannot reach the Moon from a low equatorial Earth orbit: the plane change alone costs about 6 km/s, more than it carries. From Tsiolkovsky Yard it can.

## Rendezvous and proximity

The HUD shows:

- target-relative velocity
- closest approach to the target's surface and the time to it, from propagating both states; IMPACT when the line passes through it
- the Clohessy–Wiltshire (Hill) frame axes within 50 km

Near a small body this frame is relative to the body's centre, and its own gravity dominates.

## Small bodies, contact and landing

- Shape: one radial function r(direction) per body (`core/shapes.js`). It is built from the body's semi-axes, its form (rubble pile, faceted monolith, contact binary, near-spheroid), craters at several scales, boulders, an equatorial ridge on fast-spinning rubble piles, and fine fbm relief. The render mesh, contact and gravity all come from it.
- Gravity: within four bounding radii, the pull is summed over mascons. These are grid cells inside the shape sharing the body's GM, softened by half a cell, with their centre of mass at the origin. Farther out it is a point mass. The test bar: mascons agree with a point mass to 1% at 20 radii.
- Spin: each body turns about a seeded pole at its measured (named) or drawn (charted) rotation period. Rubble piles over 200 m spin no faster than 2.2 h.
- Tumbling: 15% of charted bodies under 5 km (not binaries) tumble, as torque-free symmetric tops (Landau and Lifshitz, Mechanics §33).
    - The short axis cones about the fixed angular momentum at nutation θ (20° to 70°), precessing every 20 to 200 h.
    - The turn about the short axis is ψ̇ = φ̇ cos θ (I₁/I₃ − 1), with the moments of a uniform ellipsoid, I = m(b² + c²)/5.
    - The spin vector is ω = φ̇ L̂ + ψ̇ ẑ. Contact, autoland and the landed ride all use it.
    - Bend: I₁ is the mean of the two smaller moments, so the long-axis wobble of a real triaxial tumbler is left out. The share and periods are drawn loosely after Pravec et al. 2005 (Icarus 173), not fitted to it.
- Contact:
    - The landing legs are at the ship's tail. Contact is judged against the shape in the body frame.
    - The ground's velocity is v_body + ω × r, so a touch is measured against the turning surface.
- Touchdown limits: with gear down, sink under 2 m/s, slide under 0.5 m/s and tilt under 15°. With gear up, a sink over 0.3 m/s wrecks the hull. Anything over the limits loses the ship.
- Beside: contact and autoland are judged against the small body the ship is within five radii of, whether or not it dominates there. Phobos's sphere of influence lies inside it, so at its surface Mars still dominates the orbit.
- Landed: the ship rides the body: its offset and attitude are fixed in the body frame as the body turns. It lifts off when drive and RCS push up harder than the body pulls. Anchoring (only when landed) holds it down regardless.
- RCS translation: two thrusters per axis push 2F/m. Bipropellant is spent as for rotation.
- Autoland:
    - Who may land: a ship whose drive or RCS, whichever is stronger, gives at least 1.5 times the pull of the surface, with the drive fully loaded for the lift-off after mining. Elsewhere the autoland declines with the reason, and the contract board offers that class no surface work there: the fusion freighter's 0.1 m/s² cannot hold it on Ceres, Vesta or Pallas. The torch has its own, stricter limits (see its no-burn zone).
    - It flies against the radial direction from the body's centre, because the local surface normal flips at every facet edge.
    - On RCS (a small rock): descent speed is the smallest of 10 m/s, 0.25 m/s + 0.01·height, and 0.25 m/s + √(a·height), where a is the RCS acceleration, less the pull when there is no drive to fall back on (a torch in its no-burn zone: on Chiron the pull is two fifths of its RCS, and leaving it out took it in at 13 m/s). The last term means RCS alone can always stop the fall, so braking never needs a flip. With no drive the descent may reach 50 m/s, still braking in time, and the nose stands on the vertical: coming down 25 km over Chiron at 10 m/s, holding its weight on RCS all the way and swinging its nose to follow the command, the torch spent 60 t of its 70. High up, the nose follows the whole command and the drive supplies the part along the nose; RCS supplies the rest.
    - Drift over the turning ground is closed over 8 s (a third of that near the ground). From orbit, or from a hover that does not turn with the body, this is the large part: tens to hundreds of metres a second sideways.
    - Below 300 m the ship stands on the local slope. It pauses its descent until drift over the ground is under 0.2 m/s.
    - Holding station over turning ground feeds forward the centripetal acceleration ω × (ω × r).
    - Drift under 5 cm/s is left alone. The gear comes down below 3 km.
    - Tests land on a 1 km rubble pile and on Eros from above its long-axis tip. There, co-rotating takes almost as much push as gravity gives.
    - Two ways of flying: where RCS can hold the ship with margin and the drift is small, the RCS law above (a small rock). Where it cannot (Ceres), or while the drift over the ground is over 5 m/s (from orbit about Eros or Psyche), the ship stands on its drive instead, and stays on it until the drift is under 1 m/s: switching to and fro swung the nose and emptied the RCS. Which way is judged on the thrusters, not the gas left, so a ship that empties its RCS in the last metres keeps its way of landing.
    - On the drive: descent speed is the smallest of 50 m/s, 0.25 m/s + 0.01·height, and 0.25 m/s + √(b·height), where b is what the drive, tilted 30°, brakes against the local pull. The thrust tilts at most 30° from the vertical to trim the drift; the drive fires only with the nose within 15° of its aim; frames are kept under 1 s, half the vertical loop's response; drift beyond 2 m/s, or a thousandth of the height, slows the descent and may take up to half the drive, smoothly as it grows (from orbit, that is the braking burn, flown at a held height). The nose aims with at least gravity's worth of up in it, so it does not swing as the height is held. RCS keeps its gas for turning: in the last 300 m the tilted drive trims the drift until it is under 0.2 m/s, and only then stands on the slope, with RCS taking only a leftover it can give in full. Firing flat out at larger leftovers emptied the tug's 3 t on Psyche. Before, a strong drive fired while the nose swung through a big sideways command and flung a tug at Ceres 100 km up, then let it fall at 200 m/s.
    - On the drive, a landing site: where gravity puts the ship on its drive and the ground below slopes more than 10° against the effective gravity (the mascons' pull less the spin's centripetal), the nearest flatter ground is searched for in rings out to 30° of arc, once the ship is under 20 km with its drift under 10 m/s. The ship flies there at up to 100 m/s (as the tilted drive can brake it, closing over at least 30 s) and descends only once it is nearer than twice its height and 200 m. A quarter of Psyche, Eros and Hektor is flat enough to stand on, against nine tenths of Ceres and Vesta.
    - Which way to fly is also judged on the RCS's endurance, once, at the start: if its Δv would not hold the ship's weight for twice the descent at the RCS law's speed, plus ten minutes, the ship lands on its drive throughout.
    - Measured, every class against every named small body, a 1 km rubble pile and a tumbler, from a hover 5 km up (still against the body's centre) and from a circular orbit at 1.3 radii: of the pairs it may land on, all land but those below (88 of the landings, against 85 before these last changes). Tests fly ten of these.
    - Known limits:
        - from orbit over Hektor, a contact binary, the drive-flown ships end over its waist, where the height measured along the line from the centre reaches a lobe far off rather than the ground nearest; every rule judged on height misleads there, and they give up out of reach. From a hover they land, and the torch lands from both.
        - the tug's 3 t of RCS, a hundredth of its mass, is spent over Eros's long tip, which slopes 50° against the line from its centre, before it nears the ground: the gentle RCS law flies it there, and handing the landing to its drive instead toppled it on the steep ground. From orbit it lands.
        - long hulls topple on steep ground in two cases: the fusion freighter on Phobos from a hover (17°), and the pulse freighter on Psyche from a hover (18°); and the tug from orbit about Chiron touches down at 16°, past the 15° limit.
- Micro-g: escape velocity from a 1 km rock is about half a metre per second, so a careless push leaves for good.

## Heat

The hull is a lumped thermal mass:

```
C · dT/dt = α · S₀ · (1 AU / r)² · A_sun + P_waste − ε · σ · A_rad · T⁴
```

- A_sun is a quarter of the hull area (the cross-section of a convex body). Absorptivity 0.3 and emissivity 0.85: a white-painted, sooty working hull.
- Shadows: a planet's or moon's shadow cuts off sunlight. Penumbra comes from the solar disc's true angular size.
- Radiators add twice their panel area (both faces) when deployed, scaled by their condition.
- Waste heat: the drive's share of jet power (the class's waste fraction) and the hotel load of the reactor and life support.
- Integration: the linearised equation is solved exactly over each step, T ← T_eq + (T − T_eq)·exp(−dt/τ) with τ = C / (4εσA T³). A warped frame of any length relaxes toward equilibrium without overshooting.
- Damage: above 700 K the hull and radiators lose condition at a rate proportional to the excess. At 1100 K, or at zero hull condition, the structure fails and the ship is lost.
- Examples:
    - A black body at 1 AU (α = ε) sits near 278 K for a sphere. At Saturn it sits near 90 K.
    - The torch at full thrust makes 20 MW of waste heat plus a 2 MW hotel load. That settles near 660 K with radiators stowed and 480 K with them out, so hard burns want the radiators.
- Planned arcs about the Sun keep out of the heat: the economy plan and the flyby search consider no arc whose perihelion lies closer than where the hull, coasting with its radiators out, would settle at the 700 K damage temperature (about 0.05 to 0.09 AU by class). Before, the freighter's cheapest arc to Ceres dived to 0.03 AU and the hull failed.
- The autopilot, flying a transfer, deploys stowed radiators once the hull passes 400 K, with a notice. It never stows them: that is the pilot's call (K). Before, a long burn to the outer planets on the autopilot failed the hull.
    - The freighter's neutron heat, 7.6 GW at full thrust, goes to the drive's own radiators at about 1,500 K, not into the hull (see D–D fusion).

## Crew g-load

- The pilot's tolerance follows the shape of NASA-STD-3001's sustained acceleration limits, simplified. Strain accumulates as (g − 2.5)² per hour above the crash couch's 2.5 g, and recovers at 0.6 per hour below 1 g.
- At a strain of 1 the pilot blacks out: manual controls stop, the autopilot keeps flying. The pilot wakes below 0.6.
- At a strain of 3 the crew does not survive and the ship is lost.
- Only thrust is felt: free fall, however fast, weighs nothing.
- Bend: the curve is a gameplay model. It is shaped by NASA data, not a medical simulation.

## Light

- Solar irradiance falls as 1/r². The renderer uses it directly for exposure, as described in [rendering.md](rendering.md).
- Bend: stars are drawn as a dark-adapted eye sees them, with their own exposure and compressed brightness ([rendering.md](rendering.md)). Beside a sunlit hull they are 10 to 100 times brighter than a camera would record. Nothing in the simulation depends on it.
- Light-time is real. Messages from stations and contract offers arrive delayed by distance / c, which is up to about 5.5 hours from the Kuiper belt.
