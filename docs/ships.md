# Ships

There are six ship classes, each built around one real propulsion trade-off: thrust against exhaust velocity. Three are nuclear: a solid-core thermal rocket of the kind tested on the ground in the 1960s, and two experimental drives, an open-cycle gas core and nuclear pulse. The same physics core flies all six. Only the numbers change, and the numbers change everything.

All figures follow from [physics.md](physics.md): Δv = v_e·ln(m₀/m_f), ṁ = F/v_e and P_jet = ½·F·v_e.

## Classes

|                                       | Prospector tug                       | Hauler                                  | Torch ship                            |
| ------------------------------------- | ------------------------------------ | --------------------------------------- | ------------------------------------- |
| Drive                                 | Chemical, methalox                   | Nuclear-electric plasma                 | Fusion torch (D-He3, magnetic nozzle) |
| Exhaust velocity v_e                  | 3.6 km/s (Isp 367 s)                 | 40 km/s                                 | 5,000 km/s (1.7% c)                   |
| Thrust                                | 3 MN                                 | 200 N                                   | 8 MN                                  |
| Dry mass                              | 60 t                                 | 150 t                                   | 300 t                                 |
| Reaction mass (full)                  | 240 t methalox                       | 100 t argon                             | 300 t water                           |
| Fusion fuel (D-He3)                   | none                                 | none                                    | 12 t                                  |
| RCS propellant (bipropellant)         | 3 t                                  | 5 t                                     | 12 t                                  |
| Crew, life support                    | 3, 90 days                           | 4, 400 days                             | 6, 180 days                           |
| Cargo capacity                        | 100 t                                | 500 t                                   | 200 t                                 |
| Length                                | about 30 m                           | about 120 m (mostly radiator and truss) | about 70 m                            |
| Acceleration, full and empty of cargo | 0.77 g to 5 g                        | 0.03 milli-g                            | 1 g to 2.7 g                          |
| Δv, no cargo                          | 5.8 km/s                             | 20 km/s                                 | 3,500 km/s                            |
| Δv, full cargo                        | 3.3 km/s                             | 5.7 km/s                                | 2,350 km/s                            |
| Jet power at full thrust              | 5.4 GW                               | 4 MW                                    | 20 TW                                 |
| Shipyard price                        | 15,000,000 cr                        | 40,000,000 cr                           | 120,000,000 cr                        |
| Typical job                           | Near-Earth rocks and local Belt hops | Bulk ore over months                    | Fast contracts anywhere               |

|                                       | Thermal clipper                             | Gas-core runner                                      | Pulse freighter                                    |
| ------------------------------------- | ------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------- |
| Drive                                 | Solid-core nuclear thermal, liquid hydrogen | Open-cycle gas-core nuclear (experimental), hydrogen | Nuclear pulse with a pusher plate (experimental)   |
| Exhaust velocity v_e                  | 8.8 km/s (Isp 900 s)                        | 29.4 km/s (Isp 3,000 s)                              | 20 km/s effective (Isp 2,040 s)                    |
| Thrust                                | 1 MN (three engines)                        | 400 kN                                               | 8 MN, averaged over one pulse a second             |
| Dry mass                              | 80 t                                        | 200 t                                                | 800 t (the plate and its shock absorbers are most) |
| Reaction mass (full)                  | 260 t liquid hydrogen                       | 300 t liquid hydrogen                                | 1,200 t of pulse units                             |
| RCS propellant (bipropellant)         | 9 t                                         | 16 t                                                 | 40 t                                               |
| Crew, life support                    | 4, 600 days                                 | 5, 240 days                                          | 8, 300 days                                        |
| Cargo capacity                        | 150 t                                       | 250 t                                                | 1,000 t                                            |
| Length                                | about 65 m (the reactor on a long spine)    | about 90 m                                           | about 60 m, a 24 m plate                           |
| Acceleration, empty and full of cargo | 0.3 g, 0.21 g                               | 0.08 g, 0.05 g                                       | 0.4 g, 0.27 g                                      |
| Δv, no cargo                          | 12.4 km/s                                   | 26 km/s                                              | 18 km/s                                            |
| Δv, full cargo                        | 6.6 km/s                                    | 15 km/s                                              | 10 km/s                                            |
| Jet power at full thrust              | 4.4 GW                                      | 5.9 GW                                               | 80 GW                                              |
| Waste heat at full thrust             | 2 MW                                        | 47 MW: deploy the radiators or the hull cooks        | under 1 MW                                         |
| Shipyard price                        | 35,000,000 cr                               | 80,000,000 cr                                        | 150,000,000 cr                                     |
| Typical job                           | Earth–Mars hauls in launch windows          | Long hauls on fast arcs                              | Very heavy cargo between planets                   |

The Δv rows use the full cargo loads listed above.

What the numbers mean in play:

- Tug. A Hohmann transfer from Mars to Ceres alone costs about 6.1 km/s heliocentric, plus Ceres's 10.6° plane change. The tug cannot make that trip loaded. Even a near-Earth asteroid, moving 5 to 15 km/s relative to Earth, needs more than the tug's 5.6 km/s to reach and match, so it is not offered asteroid jobs from Earth or Mars. It works inside a planet's system: Phobos and Deimos from Hall Dock, and rescues near Mars, on the economy plan.
- Hauler. Its 200 N on about 250 t is 0.08 milli-g. The autopilot flies it inside a planet's system by low-thrust spirals ([physics.md](physics.md#arrival)): from Hall Dock down into Mars orbit in about 40 days, out to Deimos in about 11. It is declined at Phobos, which orbits too fast for so weak a drive, and between planets, which needs low-thrust trajectory optimisation the autopilot does not do. The board offers it only work it can fly.
- Torch. This is the fast-torch fantasy, with its own limits:
    - Reaction mass. Mass flow is F/v_e = 1.6 kg/s at full thrust, so 300 t of water lasts about 2 days of full burn.
    - Speed against mass. Long trips mix high g with coasting (burn–coast–burn) to save reaction mass. A Kuiper trip at a steady 1 g would need a mass ratio near 21.
    - Crew limits. The pilot's g limit caps acceleration, as described in [physics.md](physics.md).
- Thermal clipper. Over twice the tug's exhaust velocity at a third of the thrust, and stores for 600 days: enough for a Hohmann-class crossing from Earth to Mars with cargo in a launch window (one every 26 months, a few weeks wide), where the tug cannot leave the Earth–Moon system loaded. Between windows it works locally. Liquid hydrogen is bulky, so most of the ship is tank, and the reactor sits at the far end of a spine behind a shadow shield.
- Gas-core runner. Hydrogen flows through a uranium plasma held in a vortex; the plasma's radiation heats it to tens of thousands of kelvin. Over 25 km/s of Δv buys fast arcs that a Hohmann trip would take months over, but at 0.05 to 0.08 g every burn is long, and the walls and moderator soak up radiation: it must fly with radiators out.
- Pulse freighter. Small nuclear charges are thrown behind a pusher plate, one a second; the plate and two stages of shock absorbers turn each blast into a push. It is the brute of the fleet: a thousand tonnes of cargo at a quarter of a g between the planets. Pulse units are costly, and the drive is only lit well clear of stations.

## Consumables

| Consumable                  | Used by    | Notes                                                                                                                                                                                                                             |
| --------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reaction mass               | All drives | Methalox, argon, water, liquid hydrogen or pulse units. Water is cheapest in the Belt and Saturn system                                                                                                                           |
| Fusion fuel (D-He3 pellets) | Torch      | Exhaust energy is ½·v_e² = 1.25e13 J/kg, and D-He3 releases 3.5e14 J/kg. So the fuel is about 3.6% of reaction mass consumed (at ideal efficiency). He-3 is cheapest at Marius Station and Huygens Landing, which skim gas giants |
| RCS propellant              | All        | Bipropellant (MMH/NTO, v_e 2.8 km/s); a 90° slew of the torch costs about 150 kg, holding costs almost nothing                                                                                                                    |
| Life support                | All        | Crew-days of air, water and food; a hard deadline on long trips                                                                                                                                                                   |

## Subsystems

Each subsystem has a condition (0 to 100%) and fails in physically meaningful ways:

| Subsystem                | Does                                                          | Degrades from                                 |
| ------------------------ | ------------------------------------------------------------- | --------------------------------------------- |
| Drive                    | Thrust, v_e                                                   | Hard landings, overheating, long burns (wear) |
| Reactor                  | Power for everything                                          | Overheating                                   |
| RCS                      | Attitude and translation                                      | Collisions                                    |
| Radiators                | Heat rejection; deployable, fragile                           | Collisions, dust on landing                   |
| Sensors                  | Lidar (range and closing speed), radar, spectrometer (survey) | Collisions                                    |
| Landing gear and anchors | Touchdown, holding on in micro-g                              | Hard or tilted touchdowns                     |
| Mining rig               | Drill rate, processing                                        | Wear per tonne                                |
| Hull                     | Structure, thermal mass                                       | Impacts, overheating past material limits     |
| Crash couches            | g tolerance                                                   | Upgrades only                                 |

## Mass budget

m = m_dry + m_reaction + m_fuel + m_RCS + m_cargo + m_consumables

Every tonne of ore loaded lowers Δv through the rocket equation. The planner shows the Δv needed for the plan against the Δv available, with and without the cargo you mean to take.

## Upgrades

These are bought at stations, mostly at Tsiolkovsky Yard:

- drive tuning (more thrust, the same v_e)
- larger tanks
- extra radiator panels
- cargo pods
- better crash couches (g tolerance)
- faster drill and processing rigs
- longer-range spectrometer
- stronger anchors
- hull plating

Upgrades change the ship's procedural mesh too: added tanks, pods and radiators are visible.

## Procedural ship design

`core/shipgen.js` builds each hull from its class and fitted upgrades, with the hulls themselves in `core/hulls.js` and the building blocks (lathe profiles, legs, RCS quads, ports) in `core/meshkit.js`. Each layout follows from its drive, laid out as a tall ship: decks stack along the thrust axis, so "down" under thrust is toward the drive. The drive exit and the landing feet are at the tail (z = −L/2), and the cockpit is in the crew module near the nose.

- Shapes as built:
    - pressure vessels are cylinders with 2:1 elliptical heads, or spheres
    - lathed parts have filleted corners and smooth normals
    - boxes are rounded
    - struts are round tubes, and spines are open square trusses
- Prospector tug (30 m), methalox:
    - a regeneratively cooled bell under a thrust cone
    - the oxygen sphere in gold foil, aft because it is heavier, and the white methane sphere forward of an intertank truss
    - ore bins either side, and a crew capsule with ports, a livery band, small radiators and a docking port
    - four long legs with footpads for rough rock
    - RCS quads at both ends
- Bulk hauler (120 m), nuclear-electric:
    - four plasma thrusters on a power-processing block
    - the reactor right behind them under a shadow shield, and three foiled argon tanks
    - an open truss nearly the length of the ship, carrying radiator wings near the reactor (edge-on to it) and 24 ore containers
    - the crew module as far from the reactor as the ship allows, with ports, a dish and a docking port
- Torch ship (70 m), fusion:
    - a magnetic nozzle of three superconducting coils tied by longerons around an open throat
    - the reactor with coolant rings and pipes, fusion-fuel spheres beside it, and a shadow shield
    - an open spine with four foiled water tanks and radiator wings in the shield's shadow
    - a cargo section of four containers
    - crew decks with port rows, hatches and a livery band, and a docking collar, sensor mast and dish
    - RCS quads at the shield rim and the crew decks, for the longest lever arm
    - four landing legs
- Materials:
    - white hull plate with panel seams and wear
    - dark composite and bright metal
    - dark high-emissivity radiators
    - lit ports
    - livery orange
    - crinkled gold multilayer insulation (foil), which scatters sunlight broadly
- RCS layout: two quads per class, one near each end for the longest lever arm, each with four nozzles: two round the hull, one fore and one aft (32 in all). `RCS_QUADS` in `core/hulls.js` places them, both on the mesh and for the jets drawn when they fire.

    | Class  | Aft quads                       | Forward quads      |
    | ------ | ------------------------------- | ------------------ |
    | Tug    | r 3.3 m, z −6.4 m               | r 2.7 m, z 10.2 m  |
    | Hauler | r 3.2 m, z −46.2 m              | r 2.85 m, z 56.2 m |
    | Torch  | r 4.9 m, z −20.4 m (shield rim) | r 4.0 m, z 27.6 m  |

- Weapons ([combat.md](combat.md)):

    | Class  | Missiles | Coilgun slugs      | Defence turrets |
    | ------ | -------- | ------------------ | --------------- |
    | Tug    | 2        | none (upgrade: 60) | 1               |
    | Hauler | none     | none (upgrade: 60) | 2               |
    | Torch  | 8        | 60                 | 2               |

    Every ship carries 6,000 defence rounds.
- Upgrades that show: cargo pods clamped outboard, a second pair of radiator panels square to the first, and foiled drop tanks.

Attitude dynamics use the inertia of a uniform cylinder of the class's length and radius (`cylinderInertia` in `core/drives.js`), not the parts drawn. That is close enough for a long, slender stack.
