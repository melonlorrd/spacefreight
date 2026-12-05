# Ships

There are three ship classes, each built around one real propulsion trade-off: thrust against exhaust velocity. The same physics core flies all three. Only the numbers change, and the numbers change everything.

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
| Typical job                           | Near-Earth rocks and local Belt hops | Bulk ore over months                    | Fast contracts anywhere               |

The Δv rows use the full cargo loads listed above.

**What the numbers mean in play:**

- **Tug.** A Hohmann transfer from Mars to Ceres alone costs about 6.1 km/s heliocentric, plus Ceres's 10.6° plane change. The tug cannot make that trip loaded. It works where the Δv is small: near-Earth asteroids and hops between nearby Belt bodies, at around 1 to 2 km/s. Every trip should use the economy plan, which finds the cheapest arrival time from a scan of Lambert transfers.
- **Hauler.** It reaches 6 km/s at 0.03 milli-g in about 250 days, so the game runs at 100,000x warp and the trip takes minutes of real time. It is cheap per tonne and slow per trip. It needs the economy plan and long warps.
- **Torch.** This is the fast-torch fantasy, with its own limits:
    - **Reaction mass.** Mass flow is F/v_e = 1.6 kg/s at full thrust, so 300 t of water lasts about 2 days of full burn.
    - **Speed against mass.** Long trips mix high g with coasting (burn–coast–burn) to save reaction mass. A Kuiper trip at a steady 1 g would need a mass ratio near 21.
    - **Crew limits.** The pilot's g limit caps acceleration, as described in [physics.md](physics.md).

## Consumables

| Consumable                  | Used by    | Notes                                                                                                                                                                                                                             |
| --------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reaction mass               | All drives | Methalox, argon or water. Water is cheapest in the Belt and Saturn system                                                                                                                                                         |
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

`core/shipgen.js` builds each ship from its class, its upgrade list and a seed. The layout follows a tall-ship arrangement: decks stacked along the thrust axis, so "down" under thrust is toward the drive.

1. **Drive section.** A bell (chemical) or magnetic nozzle ring (torch), with a gridded ion thruster cluster for the hauler. It sits behind reactor shielding.
2. **Engineering.** Reactor and tank cylinders or spheres, in sizes derived from the actual tank volumes.
3. **Crew decks.** Pressurised cylinders with ports and hatches, ending in the operations deck and the cockpit at the nose.
4. **External equipment:**
    - Radiator panels, sized from the heat budget.
    - RCS quads at the extremities, which maximise the lever arm.
    - Landing legs and anchors.
    - Cargo frames.
    - Comms dish and sensor mast.
5. **Greebles:** seeded conduits, handrails, antennas, access panels, tank straps and armour plates, at several sizes so the ship reads as detailed from far and near.

The inertia tensor and centre of mass come from the same part list. That makes attitude response match what you see.
