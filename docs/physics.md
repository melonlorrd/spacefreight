# Physics

The simulation runs in SI units (m, s, kg, K, W) and float64. Every constant and equation here is real unless it is marked **Bend**. A bend says what was changed, why, and how large the error is.

## Frames and time

- **Inertial frame:** heliocentric ecliptic and equinox of J2000 (ICRF-aligned). The x axis points to the vernal equinox and z to the ecliptic north pole. All state vectors live here.
- **Body-fixed frames:** each planet, moon and asteroid rotates by its IAU pole (right ascension α₀, declination δ₀) and prime meridian W(t) = W₀ + Ẇ·d, where d is days since J2000. The source is the IAU WGCCRE report (Archinal et al. 2018). Contact and landing use the body-fixed frame.
- **Proximity frame (Encke):** within 50 km of a small body, the ship's state is kept relative to that body's centre. This avoids subtracting two nearly equal heliocentric vectors when centimetres matter.
- **Time:** the simulation clock is TDB seconds since J2000.0 (JD 2451545.0). UTC/TDB differences (about 69 s) are ignored, because nothing in the game needs them. The calendar shown on the HUD is derived from the Julian date. The default start epoch is 2210-01-01.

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

The planets follow E. M. Standish, _Keplerian Elements for Approximate Positions of the Major Planets_ (JPL), **Tables 2a and 2b, valid 3000 BC to 3000 AD**. These tables are chosen over Table 1 (1800 to 2050) because the game is set in the 23rd century.

For centuries T since J2000, each element is x(T) = x₀ + ẋ·T, giving a, e, I, L, ϖ and Ω. Jupiter to Neptune add the correction b·T² + c·cos(f·T) + s·sin(f·T) to the mean anomaly. Then:

```
ω = ϖ − Ω                   argument of perihelion
M = L − ϖ (+ corrections)   mean anomaly, wrapped to [−π, π]
E − e·sin E = M             Kepler's equation, solved by Newton's method from E₀ = M + e·sin M
x' = a(cos E − e),   y' = a·√(1 − e²)·sin E
r = R_z(Ω) · R_x(I) · R_z(ω) · (x', y', 0)
```

The velocity comes from the same anomaly: v' = (√(μa)/r)·(−sin E, √(1−e²)·cos E, 0), rotated the same way.

- **Earth:** Standish gives the Earth–Moon barycentre. Earth is at r_EMB − (μ_Moon / (μ_Earth + μ_Moon)) · r_Moon,geo, and the Moon at the same point plus r_Moon,geo. The mass fraction is about 0.01215.
- **Moon:** mean elements a = 384,400 km and e = 0.0549, with i = 5.145° to the ecliptic. The node regresses with an 18.61-year period and perigee advances with an 8.85-year period. This is good to a few thousand km, which is fine for a backdrop and for flybys.
- **Other moons:** Phobos, Deimos, Io, Europa, Ganymede, Callisto, Enceladus, Rhea, Titan, Iapetus, Triton and Charon use JPL's mean elements at J2000 (a, e, ω, M, i, node; https://ssd.jpl.nasa.gov/sats/elem/), so they are near their real places. The mean motion follows from GM and a.
    - **Bend:** the elements are given in each moon's Laplace plane, taken here as the planet's equator. That is close for inner moons, but about 15° off for Iapetus. JPL notes that mean elements are not meant for precise ephemerides; they drift from the true positions over decades.
- **The Moon's** Meeus longitudes are of date; general precession (5029.0966"/century) is subtracted to refer them to the fixed J2000 equinox.
- **Planet velocities** are the central difference (±1 h) of the tabulated positions, so they include the slow turning of each orbit and match how the position really moves.
- **Tidally locked moons** keep their body x axis toward their planet.
- **Accuracy:** about arcminutes for the planets, which is thousands of km at Jupiter. That is far below anything a player can see without instruments. Planets are on rails, so their motion is exact with respect to the game's own physics.

## Gravity on the ship

The acceleration is a sum of point masses plus J₂ near the oblate giants and Earth:

```
a_grav = Σ −μᵢ · (r − rᵢ) / |r − rᵢ|³
a_J2   = −(3/2) J₂ μ R² / ρ⁵ · [ (1 − 5 z²/ρ²) x,  (1 − 5 z²/ρ²) y,  (3 − 5 z²/ρ²) z ]
```

The J₂ term is computed in the body's equatorial frame, with ρ = |r − r_body|. It is included within 20 body radii of the planet.

- **Sources:** the Sun, the 8 planets, Pluto, the Moon, the major moons and the four largest asteroids (Ceres, Vesta, Pallas, Hygiea).
- **Pruning:** a source is skipped when its acceleration falls below 1e-9 of the total. For example, Saturn's moons do not matter at Ceres.
- **Spheres of influence** (r_SOI = a·(m/M)^(2/5)): Earth 0.924 million km, Mars 0.577 million km, Jupiter 48.2 million km, Saturn 54.8 million km. They are used only for the on-rails switch and for HUD labels.

### Small bodies

An asteroid's own field comes from its procedural shape:

- **Far away (more than 3 shape radii):** a point mass with μ = G·ρ·V. Here G·ρ·V is used because there is no measured μ for a procedural rock.
- **Near:** mascons. The shape's interior is sampled on a grid, and each cell becomes a point mass G·ρ·V_cell. This reproduces lumpy, non-radial gravity near the surface. That matters on an elongated or contact-binary rock, where "down" is not toward the centre.

**Example.** A 1 km rock with ρ = 2000 kg/m³ has μ ≈ 70 m³/s². Surface gravity is 2.8e-4 m/s² (0.03 milli-g), and escape velocity is about 0.53 m/s. A careless bump at 1 m/s leaves for good.

**Spin.** Asteroids spin at realistic periods. Rubble piles over about 200 m stay above the roughly 2.2 h spin barrier. Some rocks tumble in non-principal-axis rotation, integrated with Euler's torque-free equations. On the surface, the centrifugal and Coriolis effects arise naturally, because the ship is integrated inertially and contact is resolved in the rotating body frame.

## Integration

- **Relative to the dominant body.** The ship is integrated relative to the body whose sphere of influence holds it (the central body c). Every other body j acts as a third body (Vallado, section 8.6.3):

    ```
    a = −μ_c r / |r|³ + J₂_c + Σ_j μ_j [ (r_j − r_ship) / |r_j − r_ship|³ − (r_j − r_c) / |r_j − r_c|³ ]
    ```

    A pull that moves the ship and its planet alike then has no effect on the orbit between them. This keeps a parking orbit consistent with the on-rails planet, which a heliocentric integration would not (Jupiter's pull alone would drift a low Earth orbit by hundreds of metres a day).
- **Adaptive Dormand–Prince RK5(4)** with thrust and mass flow in the derivative. The per-step error allowance is 10 µm in position, 10 nm/s in velocity and 1 g in mass. With it, a coasting orbit keeps its energy to 1e-9 over 100 orbits; that is a test.
- **On rails.** At warp of 1,000x or more with the engine off, the ship switches to analytic two-body propagation about the dominant body using universal variables (Stumpff functions C(z) and S(z), Laguerre iteration on χ). It moves in chunks of at most 1/64 of an orbit, so a change of dominant body is noticed. This is exact for the two-body problem and costs O(1) per chunk at any warp.
    - **Bend:** on rails ignores third-body perturbations. Over one high-warp coast, the drift against full n-body is typically under 0.1% of the distance travelled.
- **Warp limits.**
    - While the drive burns, warp is capped at 10,000x.
    - When the orbit dips into a body or its atmosphere, a frame may cover at most 5% of the time until the ship reaches it, computed exactly from Kepler's equation.
    - Losing the ship drops warp to 1x.
- **Attitude** is integrated separately (below) with RK4 in 20 ms substeps and renormalisation of the quaternion.
    - **Bend:** above 10x warp the ship holds its attitude (its spin is stopped), as an always-on attitude hold would. Turning drops warp to 10x.

## Attitude

The ship is a rigid body with an inertia tensor from its procedural mass layout:

```
q̇ = ½ · q ⊗ (0, ω)
I·ω̇ + ω × (I·ω) = τ
```

- **RCS:** quads at known lever arms give a maximum torque per axis, so a long ship pitches slowly and a squat one fast.
- **SAS** is a saturated PD controller on the shortest-arc attitude error: τ = −K_p·θ·axis − K_d·ω, clamped to the RCS limits.
- **Flip-and-burn** uses a bang-bang profile: half the time accelerating the rotation and half braking it, t_flip = 2·√(θ/α_max).

## Propulsion

- **Rocket equation:** Δv = v_e · ln(m₀ / m_f), with mass flow ṁ = F / v_e.
- **Jet power:** P_jet = ½ · F · v_e = ½ · ṁ · v_e². This is why high exhaust velocity needs enormous power.
- **Burns** reduce mass continuously during integration, so acceleration rises as reaction mass burns off, F / m(t).
- Drive figures per class are in [ships.md](ships.md).

### The fusion torch

At v_e = 5,000 km/s (1.7% of c), a 400 t ship at 0.3 g has F ≈ 1.18 MN and P_jet ≈ 2.9 TW.

**Bend:** a real reactor this powerful would need radiators of square kilometres to reject even 1% losses. The game assumes a magnetic nozzle that carries almost all losses out with the exhaust. Only a fraction f_w = 1e-6 of jet power reaches the hull as waste heat, about 3 MW in this example. This keeps heat a resource the player manages rather than an impossibility. It is the game's one deliberate engineering fiction.

### Relativity

Kuiper-belt trips at 1 g peak around 5% of c, where γ − 1 ≈ 0.00125. The simulation stays Newtonian. The HUD shows the ship-clock time dilation γ for flavour, and that value is computed exactly.

## Trajectory planning

- **Hohmann** between circular coplanar orbits r₁ and r₂:
    - Δv₁ = √(μ/r₁)·(√(2r₂/(r₁+r₂)) − 1)
    - Δv₂ = √(μ/r₂)·(1 − √(2r₁/(r₁+r₂)))
    - t = π·√((r₁+r₂)³ / (8μ))
- **Lambert** (impulsive, chemical drives): Izzo, _Revisiting Lambert's problem_ (2015). This solves for the transfer orbit between two positions in a given time. A porkchop grid over departure date and flight time picks the cheapest window.
- **Brachistochrone** (torch): for constant acceleration a, accelerate to the midpoint, flip and decelerate. Ignoring gravity, t = 2·√(d/a), peak speed v = √(a·d) and Δv = 2·√(a·d).
    - **Burn–coast–burn** saves reaction mass on long trips. Burn for t₁, coast for t_c, then burn for t₁: d = a·t₁² + a·t₁·t_c.
- **The real planner** includes the Sun's gravity and the target's motion. It solves a shooting problem:
    - Unknowns: the initial thrust direction (2 angles), the flip time and the arrival time.
    - Method: Newton's method on the arrival miss distance and relative velocity, propagated with the RK45 integrator.
    - Starting guess: the straight-line formula.
- **Flight computer** flies the plan closed-loop. Every 60 s of game time it re-solves from the current relative state, so small errors never accumulate into a miss.
- **Low-thrust spirals** (ion) use the Edelbaum approximation for the plan, Δv ≈ |v₁ − v₂| for coplanar circles. The flight computer steers tangentially with feedback on the orbital elements.

## Rendezvous and proximity

The HUD shows:

- target-relative velocity
- closest approach and the time to it, from propagating both states
- the Clohessy–Wiltshire (Hill) frame axes within 50 km

Near a small body this frame is relative to the body's centre, and its own gravity dominates.

## Contact and landing

- **Collision shape:** contact uses the asteroid's signed distance field (SDF) from [world.md](world.md) and the ship's landing-leg points.
- **Impulse-based response:** restitution e = 0.1 to 0.3 (regolith absorbs energy) and Coulomb friction μ ≈ 0.6, resolved in the rotating body frame.
- **Touchdown limits:** normal speed under 2 m/s with gear, lateral speed under 0.5 m/s, tilt under 15°. Above these limits, damage grows with ½·m·v².
- **Micro-g bounce:** below escape velocity, even a gentle bounce can carry the ship away (compare Philae, 2014). The ship must fire anchors (harpoons or drill anchors) before mining. Once anchored, the ship is rigidly attached to the body frame.

## Heat

The hull is a lumped thermal mass:

```
C · dT/dt = α · S₀ · (1 AU / r)² · A_sun + P_waste − ε · σ · A_rad · T⁴
```

- A_sun is the hull's cross-section facing the Sun.
- **Shadows:** a planet's or moon's shadow cuts off sunlight. Penumbra comes from the solar disk's true angular size.
- **Radiators** add area at their own temperature and can glow when hot.
- **Waste heat sources:** the drive (above), the reactor's hotel load, mining equipment.
- **Example equilibrium temperature:** a black body at 1 AU (α = ε) sits near 278 K for a sphere. At Saturn it sits near 90 K, so heaters draw power.

## Crew g-load

- The pilot's tolerance follows the shape of NASA-STD-3001's sustained acceleration limits, simplified. Strain accumulates as k·max(0, g − g_comfort)² per hour and recovers below 1 g.
- A crash couch raises g_comfort. A g-tolerance drug drip raises it further, at a recovery cost.
- Past the limit, vision tunnels, then the pilot blacks out and the autopilot holds the last command.
- **Bend:** the curve is a gameplay model. It is shaped by NASA data, not a medical simulation.

## Light

- Solar irradiance falls as 1/r². The renderer uses it directly for exposure, as described in [rendering.md](rendering.md).
- Light-time is real. Messages from stations and contract offers arrive delayed by distance / c, which is up to about 5.5 hours from the Kuiper belt.
