# Career

You are an independent pilot under contract to an original mining outfit, the Kessler-Varga Extraction Combine ("the Combine"). You start with a leased ship, a debt to the Combine, and a home port at Earth (Tsiolkovsky Yard) or Mars (Hall Dock). From there you work your way out.

## Money

- Money is counted in integer credits (₡), never floats.
- Your lease and debt payments fall due on the game calendar.
- When the debt is paid off, the ship is yours, and you can buy and switch between the classes in [ships.md](ships.md).

## Contracts

Contract offers arrive over the comms board, delayed by real light-time from the sender ([physics.md](physics.md)). Each contract has a client station, a target, a deadline on the game calendar, pay, and a penalty for failing.

| Type         | Task                                                                             | Skill tested                    |
| ------------ | -------------------------------------------------------------------------------- | ------------------------------- |
| Survey       | Rendezvous with a named or charted body, scan it, land and take core samples     | Navigation, landing             |
| Extract      | Deliver N tonnes of an ore (water, Ni-Fe, PGM, volatiles) to a station by a date | The whole loop                  |
| Haul         | Carry cargo between stations                                                     | Planning, mass budget           |
| Rescue / tow | Reach a disabled ship with its drift known and match velocity                    | Rendezvous                      |
| Rush         | Any of the above with a short deadline and high pay                              | Torch flying, g tolerance, heat |

Contracts are generated from seeded templates by:

- station needs (Earth wants water; Vesta's refinery wants Ni-Fe)
- the bodies reachable from the station
- your reputation

Pay scales with the Δv and time the job really needs, so a fair offer is planned with the same physics you fly.

## Economy

- **Base price.** Each ore has a base price.
- **Location price.** At a station the price is the base times a location factor: the Δv cost of bringing that ore there from the nearest abundant source.
    - Water is cheap at Piazzi Port, where it is mined nearby.
    - It is expensive at Tsiolkovsky Yard, because lifting it out of Earth's gravity well is costly.
    - PGM is valuable everywhere and highest at Earth.
- **Market drift.** Prices move slowly, with seeded random walks. Delivered volume depresses the local price, which recovers over weeks.
- **Refuelling.** Reaction mass, fusion fuel and RCS gas follow the same location logic. Water reaction mass is cheapest in the Belt and the Saturn system, and He-3 is cheapest at the gas-giant stations.
- **Repairs** cost per subsystem percentage point. **Upgrades** cost per item and also change mass.

## Mining

1. **Survey.** From orbit, a spectrometer pass maps the surface composition into a coarse heatmap. This takes time and range, depending on sensor quality.
2. **Land and anchor.** See [physics.md](physics.md). The ship must be anchored before drilling.
3. **Core samples.** These reveal the local ore grade at the landing site. The real concentration varies through the body as 3D noise.
4. **Extraction.**
    - The drill rate depends on the rig and the material: ice is fast and Ni-Fe is slow.
    - Processing separates ore from waste rock. Only ore enters the cargo hold, and tailings are ejected as a visible debris plume.
    - Mining generates heat, wears the rig and costs time.
5. **Leave.** Cargo is now mass. Re-plan with the new Δv.

## Reputation

Standing points with the Combine are the game's score ([design.md](design.md)): every journey adds or costs points, and losing a company ship costs the most. Unlocking ships and the best contracts needs enough points.

Reputation is tracked per station as well. On-time deliveries raise it. Late or failed jobs and crashed loaner gear lower it. Higher reputation unlocks better contracts and discounts at that station.

## Saves

Saves go to `localStorage` through `platform/storage.js` as a versioned JSON document. It holds the world seed, game time, standing points, ships lost, ship state and condition, money, debt, reputation, active contracts, market state, and destroyed or mined-out bodies.

- Saves are validated on load. An unknown version or a malformed save is rejected with a clear message and never silently "fixed".
- The game autosaves when docking and every 10 real minutes, and you can save manually from the pause menu.
