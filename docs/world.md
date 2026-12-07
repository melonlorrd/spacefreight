# World

The game's solar system is the real one at true scale. Physics and ephemerides are in [physics.md](physics.md). Everything that cannot be looked up, such as the shapes of unnamed asteroids or the stations of the 23rd century, is generated from a world seed. It is the same in every game with that seed.

## Real bodies

- Sun, planets, Pluto: Standish elements (Tables 2a and 2b), IAU poles and rotation.
- Moons: the Moon, Phobos, Deimos, Io, Europa, Ganymede, Callisto, Enceladus, Rhea, Titan, Iapetus, Triton and Charon, on JPL's mean elements (see [physics.md](physics.md)). Phobos and Deimos are small, lumpy and landable: procedural rubble shapes on their measured extents (26 × 22.8 × 18.2 km and 15 × 12.2 × 11 km; Thomas 1989), with gravity from the shape like the charted rocks, and sites for Mars's contracts.
- Named small bodies: heliocentric osculating elements, size, GM, albedo, rotation and spectral class from the JPL Small-Body Database (fetched 2026-12-05). Hilda, Patroclus and Arrokoth could not be fetched and are left to the procedural populations.

| Body          | Group               | Class | Size (km)             | GM (m³/s²)       | Notes                                     |
| ------------- | ------------------- | ----- | --------------------- | ---------------- | ----------------------------------------- |
| 1 Ceres       | Main Belt, middle   | C     | 964 × 964 × 892       | 6.26e10          | Dwarf planet; the Belt's hub              |
| 4 Vesta       | Main Belt, inner    | V     | 569 × 554 × 453       | 1.73e10          | Basaltic; huge south-pole basin           |
| 2 Pallas      | Main Belt, middle   | B     | 568 × 532 × 448       | 1.36e10          | Steep 35° inclination, expensive to reach |
| 10 Hygiea     | Main Belt, outer    | C     | 407                   | 7e9              | Nearly round                              |
| 16 Psyche     | Main Belt, outer    | M     | 278 × 238 × 171       | 1.60e9           | Metal-rich                                |
| 433 Eros      | Near-Earth (Amor)   | S     | 34.4 × 11.2 × 11.2    | 4.46e5           | Elongated                                 |
| 25143 Itokawa | Near-Earth (Apollo) | S     | 0.535 × 0.294 × 0.209 | 2.1              | Rubble-pile contact binary                |
| 101955 Bennu  | Near-Earth (Apollo) | B     | 0.50 × 0.49 × 0.46    | 4.89             | Spinning top; elements to 3 figures only  |
| 162173 Ryugu  | Near-Earth (Apollo) | Cb    | 1.00 × 1.00 × 0.88    | 30               | Spinning top; elements to 3 figures only  |
| 624 Hektor    | Jupiter trojan (L4) | D     | about 225 (bilobed)   | 4.0e8, estimated | GM from an assumed 1000 kg/m³             |
| 2060 Chiron   | Centaur             | B     | 166                   | 1.6e8, estimated | GM from an assumed 1000 kg/m³             |

Bend: the named bodies follow their osculating elements as pure Kepler orbits about the Sun. Over two centuries planetary perturbations would move the real ones elsewhere along (and off) these orbits.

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

- Sizes: a collisional power law, N(>D) ∝ D^−2.5 (Dohnanyi). The smallest charted body is 50 m.
- Charted counts:

    | Population              | Charted  | Sizes        |
    | ----------------------- | -------- | ------------ |
    | Near-Earth              | 600      | 80 m to 8 km |
    | Main Belt               | 4,000    | 0.3 to 60 km |
    | Hildas                  | 400      | 1 to 40 km   |
    | Trojans (L4, L5)        | 500 each | 2 to 60 km   |
    | Centaurs                | 200      | 5 to 120 km  |
    | Kuiper belt (classical) | 800      | 20 to 300 km |
    | Kuiper belt (plutinos)  | 400      | 20 to 300 km |

    Each is named `KV-` (the Combine's survey), a population letter and an index. The target list offers the twelve nearest the ship.
- Bend: the real belt has millions of bodies over 100 m. The game charts about 7,400, sized so the target search and the point field stay fast. Their distributions match reality, but the count is far lower.
- Spin: periods are log-normal around six hours, with none under 2.2 h for bodies over 200 m. 15% of charted bodies under 5 km tumble slowly ([physics.md](physics.md)).

## Procedural asteroid shapes

`core/shapes.js` turns a seed and a size into a mesh and an SDF:

1. Base form:
    - Under 1 km, 60% are rubble piles: lumpy, with a "spinning-top" equatorial ridge if spinning fast.
    - Monoliths are angular and faceted.
    - 15% are contact binaries: two lobes and a neck.
    - Large bodies over 200 km are near-spheroids, from hydrostatic relaxation.
2. Craters: many radii following a power law. Each crater has a raised rim and ejecta. Fresh craters are bright and old ones are softened.
3. Boulders: cellular noise displacement, plus separate small boulder meshes scattered on rubble piles.
4. Grooves and fractures: ridged noise lines, as on Phobos and Eros.
5. Regolith: smooth ponds in low spots, made by clamping displacement in gravitational lows.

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

Survey. Every body has a seeded composition within its class range. A survey (spectrometer pass, then core samples after landing) reveals it. The richest deposits are local: concentrations come from 3D noise inside the body, so where you land matters.

## Stations

All are original. They sit at real places, named after historical astronomers and scientists.

Each is built for its work, around the same core: a hub along its axis with the berths at one end (ships dock at the hub's tip). Ring radius sets the scale.

| Station          | Look                                                                                                                        | Spins |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------- | ----- |
| Tsiolkovsky Yard | A big 260 m ring on six spokes, and aft of it an open drydock truss with a hull frame being built, gantries and floodlights | Yes   |
| Hall Dock        | Two rings side by side on a long hub, and ore-processing cylinders clustered aft                                            | Yes   |
| Piazzi Port      | A ring, eight foil-wrapped water tanks round the hub aft, and four extra berthing arms                                      | Yes   |
| Olbers Depot     | No ring: a long refinery spine of three glowing smelter drums, slag bins and broad radiator wings                           | No    |
| Marius Station   | A thick shielded drum habitat for Jupiter's radiation, on eight spokes, with helium-3 spheres aft                           | Yes   |
| Huygens Landing  | A ring over a tall tower of stacked ice tanks, with an antenna farm at its foot                                             | Yes   |
| Tombaugh Outpost | No ring: four habitat modules in a cross, a reactor on a long boom behind its shadow shield, and a big dish                 | No    |

| Station          | Location                                                    | Prices: water, Ni-Fe, PGM | Role                                |
| ---------------- | ----------------------------------------------------------- | ------------------------- | ----------------------------------- |
| Tsiolkovsky Yard | Earth–Moon L1 (Hill's approximation, turning with the Moon) | 3, 1.2, 1.25              | Shipyard; pays most for volatiles   |
| Hall Dock        | 23,000 km orbit of Mars, near Deimos                        | 1.8, 1.3, 1.1             | Home port option; metals market     |
| Piazzi Port      | 1,500 km orbit of Ceres                                     | 0.6, 1.1, 1               | The Belt's hub; water is cheap      |
| Olbers Depot     | 1,500 km orbit of Vesta                                     | 1, 1.5, 1                 | Refinery; pays well for nickel-iron |
| Marius Station   | 4,000 km orbit of Ganymede                                  | 0.7, 1.5, 1.05            | Jovian hub; cheap helium-3          |
| Huygens Landing  | 4,500 km orbit of Titan                                     | 0.5, 1.6, 1.05            | Saturn hub; cheap helium-3          |
| Tombaugh Outpost | 5,000 km orbit of Pluto                                     | 0.5, 2, 1.1               | Kuiper frontier; long trips         |

- Orbiting stations circle their host's equator at the circular speed for their radius.
- Each is drawn procedurally:
    - a spin-gravity ring on six spokes, turning for 0.3 g at its rim
    - a hub with docking arms at both ends
    - radiator panels, tanks and lit ports along the ring
- Ring radii run from 110 m (Tombaugh) to 260 m (the Yard).
- Ships berth at the despun hub, which resolves the docking question: no spin matching.
- In exploration, any of the seven can be the base: the start and the place replacement ships are delivered.
