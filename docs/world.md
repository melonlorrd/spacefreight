# World

The game's solar system is the real one at true scale. Physics and ephemerides are in [physics.md](physics.md). Everything that cannot be looked up, such as the shapes of unnamed asteroids or the stations of the 23rd century, is generated from a world seed. It is the same in every game with that seed.

## Real bodies

- **Sun, planets, Pluto:** Standish elements (Tables 2a and 2b), IAU poles and rotation.
- **Moons:**
    - Moon
    - Phobos, Deimos
    - Io, Europa, Ganymede, Callisto
    - Mimas, Enceladus, Tethys, Dione, Rhea, Titan, Iapetus, Phoebe
    - Miranda, Ariel, Umbriel, Titania, Oberon
    - Triton
    - Charon
- **Named small bodies:** orbital elements from the JPL Small-Body Database at a fixed osculating epoch. Their sizes and shapes are either real ellipsoid dimensions or seeded procedural shapes, scaled to real dimensions.

| Body                       | Group                   | Class        | Size                   | Notes                                              |
| -------------------------- | ----------------------- | ------------ | ---------------------- | -------------------------------------------------- |
| 1 Ceres                    | Main Belt (middle)      | C            | 939 km                 | Dwarf planet; bright salt deposits; the Belt's hub |
| 4 Vesta                    | Main Belt (inner)       | V (basaltic) | 525 km                 | Huge south-pole basin                              |
| 2 Pallas                   | Main Belt (middle)      | B            | 512 km                 | Steep 35° inclination, expensive to reach          |
| 10 Hygiea                  | Main Belt (outer)       | C            | 434 km                 | Nearly round                                       |
| 16 Psyche                  | Main Belt               | M            | about 225 km           | Metal-rich                                         |
| 433 Eros                   | Near-Earth (Amor)       | S            | 34 × 11 × 11 km        | Elongated                                          |
| 25143 Itokawa              | Near-Earth              | S            | 535 m                  | Rubble-pile contact binary                         |
| 101955 Bennu, 162173 Ryugu | Near-Earth              | C/B          | about 500 to 900 m     | Spinning-top rubble piles                          |
| 153 Hilda                  | Hildas                  | P            | about 170 km           |                                                    |
| 624 Hektor                 | Jupiter trojan (L4)     | D            | about 225 km (bilobed) |                                                    |
| 617 Patroclus              | Jupiter trojan (L5)     | P            | binary                 |                                                    |
| 2060 Chiron                | Centaur                 | B            | about 200 km           |                                                    |
| 486958 Arrokoth            | Kuiper (cold classical) | Icy          | 36 km contact binary   |                                                    |

## Asteroid populations

These are generated from published orbital-element distributions. Each population is a deterministic catalogue: body _i_ of population _p_ is created from `hash(worldSeed, p, i)`.

| Population                      | Semi-major axis                                                                            | Eccentricity                             | Inclination                            | Structure                                                                                      |
| ------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Near-Earth (Apollo, Aten, Amor) | 0.7 to 2.0 AU                                                                              | 0.1 to 0.6                               | 0 to 25°                               | Perihelion under 1.3 AU                                                                        |
| Main Belt                       | 2.1 to 3.3 AU                                                                              | Rayleigh, mean about 0.14                | Rayleigh, mean about 8°                | Kirkwood gaps (depleted) at 2.50 (3:1), 2.82 (5:2), 2.95 (7:3) and 3.27 AU (2:1)               |
| Hildas                          | about 3.97 AU (3:2 with Jupiter)                                                           | 0.1 to 0.3                               | under 20°                              | Perihelia phased to Jupiter, so the group forms a triangle in the rotating frame               |
| Jupiter trojans                 | Jupiter's a, 5.2 AU                                                                        | under 0.15                               | 0 to 35°                               | Clouds librating around L4 and L5, ±60° from Jupiter, with libration amplitude up to about 30° |
| Centaurs                        | 5.5 to 30 AU                                                                               | 0.2 to 0.6                               | 0 to 30°                               | Crossing giant-planet orbits; unstable, icy                                                    |
| Saturn system                   | Saturn-centric                                                                             |                                          |                                        | Ring particles (cm to about 10 m ice), irregular moonlets like Phoebe                          |
| Kuiper belt                     | Plutinos at 39.4 AU (3:2 with Neptune); classical 42 to 48 AU; scattered disc beyond 50 AU | Classical under 0.1, plutinos 0.1 to 0.3 | Cold classical under 5°, hot up to 30° |                                                                                                |

- **Sizes:** a collisional power law, N(>D) ∝ D^−2.5 (Dohnanyi). The smallest charted body is 50 m.
- **Bend:** the real belt has millions of bodies over 100 m. The game charts a representative sample per population, about 250,000 in total, sized so the nav map and point sprites stay fast. Their distributions match reality, but the count is lower.
- **Spin:** periods are log-normal around a few hours, with none under 2.2 h for rubble piles over 200 m. About 1% tumble.

## Procedural asteroid shapes

`core/shapes.js` turns a seed and a size into a mesh and an SDF:

1. **Base form:**
    - Under 1 km, 60% are rubble piles: lumpy, with a "spinning-top" equatorial ridge if spinning fast.
    - Monoliths are angular and faceted.
    - 15% are contact binaries: two lobes and a neck.
    - Large bodies over 200 km are near-spheroids, from hydrostatic relaxation.
2. **Craters:** many radii following a power law. Each crater has a raised rim and ejecta. Fresh craters are bright and old ones are softened.
3. **Boulders:** cellular noise displacement, plus separate small boulder meshes scattered on rubble piles.
4. **Grooves and fractures:** ridged noise lines, as on Phobos and Eros.
5. **Regolith:** smooth ponds in low spots, made by clamping displacement in gravitational lows.

The output is typed arrays (positions, normals, indices) with several levels of detail, plus a coarse SDF grid. That grid is used for contact and for mascon gravity sampling.

## Spectral classes and ore

| Class | Where                               | Density (g/cm³) | Albedo       | Ore                                                               |
| ----- | ----------------------------------- | --------------- | ------------ | ----------------------------------------------------------------- |
| C, B  | Outer Main Belt, near-Earth         | 1.3 to 2.2      | 0.03 to 0.10 | Water (hydrated minerals, 5 to 20%), carbon, organics, some Ni-Fe |
| S     | Inner Main Belt, near-Earth         | 2.7             | 0.10 to 0.30 | Silicates, Ni-Fe 10 to 30%                                        |
| M     | Main Belt (rare, a few %)           | 4 to 7          | 0.10 to 0.20 | Nickel-iron, platinum-group metals (10 to 100 ppm), cobalt        |
| V     | Vesta family                        | 3.0             | 0.30 to 0.40 | Basalt, pyroxene                                                  |
| P, D  | Hildas, trojans                     | 1.0 to 1.5      | 0.03 to 0.07 | Organic-rich crust over ice                                       |
| Icy   | Saturn rings, centaurs, Kuiper belt | 0.5 to 1.0      | 0.1 to 0.6   | Water ice, CO₂, CH₄, NH₃, N₂                                      |

**Survey.** Every body has a seeded composition within its class range. A survey (spectrometer pass, then core samples after landing) reveals it. The richest deposits are local: concentrations come from 3D noise inside the body, so where you land matters.

## Stations

All are original. They sit at real places, named after historical astronomers and scientists.

| Station          | Location           | Role                                                                                  |
| ---------------- | ------------------ | ------------------------------------------------------------------------------------- |
| Tsiolkovsky Yard | Earth–Moon L1      | Shipyard; best upgrades; pays most for volatiles (water is costly to lift from Earth) |
| Hall Dock        | Deimos orbit, Mars | Home port option; metals market                                                       |
| Piazzi Port      | Ceres orbit        | The Belt's hub; water is cheap here; contracts board                                  |
| Olbers Depot     | Vesta orbit        | Refinery; buys silicates and Ni-Fe                                                    |
| Marius Station   | Ganymede orbit     | Jovian hub; trojan contracts                                                          |
| Huygens Landing  | Titan orbit        | Saturn hub; hydrocarbons; ring-ice contracts                                          |
| Tombaugh Outpost | Pluto–Charon       | Kuiper frontier; high pay, long trips                                                 |

Stations are rendered procedurally: a spin-gravity ring or drum habitat, docking arms, radiator fins, tanks and lights, with a size that matches the station's role. Docking is a slow rendezvous to a marked port. The station rotates, so you match its spin, or berth at the despun hub.
