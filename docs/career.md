# Career

You are an independent pilot under contract to an original mining outfit, the Kessler-Varga Extraction Combine ("the Combine"). You start with a leased ship, a debt to the Combine, and a home port at Earth (Tsiolkovsky Yard) or Mars (Hall Dock). From there you work your way out.

## Money and the lease

- Money is counted in integer credits (cr), never floats.
- A new pilot starts docked at the home station with 1,000,000 cr and a 25,000,000 cr lease debt on the company ship. The ship is the fusion freighter unless another class is chosen on the start screen (C): it is offered ordinary work it flies at a profit, where the torch's helium-3 costs more than most jobs pay.
- A lease payment of 600,000 cr falls due every 30 days on the game calendar. A missed payment adds a 5% late fee to the debt and costs 20 points.
- Any credits can go toward the debt from a station's market screen (6). When the debt is paid off, the ship is yours, and the shipyard at Tsiolkovsky Yard sells every class: tug 15,000,000 cr, fusion freighter 90,000,000 cr, torch 250,000,000 cr, thermal clipper 35,000,000 cr and pulse freighter 150,000,000 cr ([ships.md](ships.md)). Owned torches bought before the price rose keep their place in the fleet as they are.

## Contracts

Each station posts two offers a week on the comms board (C). An offer is heard after the light-time from the station to the ship, rounded down to whole seconds. Unanswered offers lapse after two weeks. A pilot holds at most three contracts. A week's offers are drafted over a few frames, at most 2 drafts a frame (each is priced against every class), so drawing them up never stalls one; a new career's first week is drafted at once, since its board opens at the start.

Below the offers, WINDOWS lists for the ship flown now, from the body it is at, each station at another body and when the economy plan there fits the Δv aboard: open now, in about so many days (with the date), or not within 26 months. It is the same search as a refused plan's ([physics.md](physics.md#gravity-assists)), today included, worked out a departure date a frame while the board is open; until a station's answer is in, its row says so. The answers are kept for a week, or until the ship, its class or the body it is at changes. Stations at the planet the ship is at have no window and are left out.

| Type    | Task                                                                                                                                             | Done when                                                                                                  |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Survey  | Take a core sample on a named or charted body near the client                                                                                    | The sample is taken (its data is radioed back)                                                             |
| Extract | Mine tonnes of water or nickel-iron (30 to 120 t, or in bulk 300 to 1,000 t), or kilograms of PGM, from a body near the client, and deliver them | Docked at the client with the cargo                                                                        |
| Haul    | Carry 20 to 80 t of freight, or in bulk 300 to 1,000 t, from the client to another station (see below)                                           | Docked at the destination; the freight loads on docking at the client                                      |
| Rescue  | Take the crew off a disabled ship drifting near the client's host body and bring them in, within 3 days                                          | Docked at the client with the crew aboard; Space alongside the ship (within 2 km and 2 m/s) takes them off |
| Tow     | Make a tow fast to a 300 to 1,500 t hulk near the client's host body and bring it in, within 12 days                                             | Docked at the client with the hulk in tow                                                                  |
| Rush    | Any of the above, on the fastest ship's time and paid for its running cost                                                                       | As its type                                                                                                |

- Bodies: the target is one of the twenty bodies (charted or named) nearest the client. Contract bodies and disabled ships head the target list, wherever they are.
- Pay is set by what the job costs to fly, so that each class has work it earns on:
    - Every class's own estimate of the job is made (below), for a new ship of the class at the client, and its running cost at the client's prices: the reaction mass and fusion fuel it burns, a torch's RCS gas at each end of every leg, and life support for its time (`voyageCost` in `core/market.js`).
    - An ordinary job pays 150,000 cr plus 1.3 times the running cost of the cheapest class that can do it, plus 1.6 times the cargo's value at the client's prices for extraction. Its deadline is 1.5 times that class's time, at least five days.
    - A rush job pays the same on the fastest class that can do it, and its deadline is 1.1 times that class's time, at least two days.
    - So the cheapest ship for the work keeps a margin, and a dearer one taking ordinary work earns less or loses money: the torch, whose He-3 and RCS make it dear, earns on rush jobs ("urgent, well-paid work anywhere"). Bulk loads are too big for the torch's 200 t hold: they are the freighters' work, the pulse freighter's when there is a rush. Surface work on the small moons is the tug's and the clipper's, since the torch does not land on moons.
- Points: 50 plus 30 per AU on completion. A failed contract costs 80 points and two reputation with the client.
- Reputation with a station rises by one per completed contract and raises its pay by 5% a point, up to half again.
- Disabled ships drift on circular orbits in their host's equator, between 2 and 8 host radii and at least 1,250 km above the surface, so a torch can reach them from outside its no-burn zone. They are targets while under contract, and the autopilot stops 1 km off.
- Rescue and tow pay: a rescue pays four times the base fee and 150 points, a tow three times the base fee plus 1,500 cr per tonne and 100 points; each also pays 1.3 times the running cost of the cheapest class that makes its deadline.
- A hulk in tow trails 120 m behind the ship and adds its whole mass to what the drive pushes, so Δv falls accordingly. A failed tow cuts it loose.
- Offer mix: 42% extract, 25% survey, 17% haul, 8% rescue, 8% tow, as drafted; what is offered differs, since a draft must fit the ship. Half the hauls and a third of the water and nickel-iron extractions are bulk.
- A haul drafted by the station nearest the ship goes from there to another station. One drafted by any other station is an order for freight delivered to it from the station nearest the ship: that station is the client, where the freight loads and whose standing it earns, and the ordering station is the destination. The offer is heard after the light-time from the ordering station. Before, every haul started at the station that drafted it, so a ship had to fly there empty first, and almost no far station's haul fitted: hauls were 4% of what was offered. Only a slot's first draft may be a haul, since hauls nearly always fit: as redraws they would fill every slot the other jobs could not.
- Sites: one of the twenty bodies nearest the client among the charted rocks, the named asteroids and the small landable moons (Phobos and Deimos, by Hall Dock).
- Fit to the ship: the board offers only what the ship flown now (or, for a fleet ship, the one it is offered to) can do.
    - Each job's legs are estimated for the class (`core/reach.js`): the torch's flip-and-burn at 0.3 g, plus 1.5 days a leg for clearing and closing the no-burn zones at each end on RCS, and no surface job on a moon or where the ground pulls harder than its RCS can hold; the tug's Lambert arcs about the Sun, the quickest nearly as cheap as the cheapest, with the Oberth benefit from a planet's parking orbit, and Hohmann inside a planet's system; the freighter's timed plans at its own acceleration, with Edelbaum spirals deep in a well.
    - Propellant is tracked leg by leg, with the cargo aboard on the way home. A job fits when it uses at most 80% of the reaction mass, its time, with the work at the site, at most 90% of the life support, and its load fits the hold.
    - A ship is offered a job only if it fits (as below, and with the load in its hold), its own voyage meets the deadline, and the pay covers its own running cost for the voyage (`voyageCost`). Pay is set on the cheapest class (the fastest for a rush), so a dearer ship is offered only what still pays it: the torch, whose helium-3 is five times dearer away from the gas giants, sees few ordinary jobs, and rush work. A rescue's or tow's deadline is fixed; only a ship that makes it is asked.
    - An extraction is judged on the rock's own make-up ([Mining](#mining)): the regolith it needs is the load over the ore's share in that rock's class, at an average grade. It fits only if that is at most three quarters of the rig's life (about 2,000 t), and the digging time counts from it. Before, every rock was taken to hold 30% of whatever was wanted, and half the extractions needed more regolith than a rig lasts: four kilograms of PGM from rock with half a part per million of it is 8,000 t.
    - A draft that does not fit is redrawn, up to 24 times a slot. A board with nothing says so: a tug at Earth reaches no rock in its 90 days.

## Economy

| Product     | Base price   | Notes                                                 |
| ----------- | ------------ | ----------------------------------------------------- |
| Water       | 120 cr/t     | Ice and hydrated minerals                             |
| Nickel-iron | 300 cr/t     |                                                       |
| PGM         | 30,000 cr/kg | Platinum-group metals, tens of ppm in metal-rich rock |

- Location factors: each station multiplies the base prices by its own factors ([world.md](world.md)). Water is worth 3x at Tsiolkovsky Yard (lifting it from Earth is costly) and 0.5x to 0.6x in the Belt and outer system. PGM is highest at Earth.
- Market drift: each day every price takes a seeded random step of up to 2%, held between 0.7x and 1.4x.
- Gluts: selling depresses the price as 1 / (1 + tonnes / 500), and the glut recovers 3% a day.
- Refuelling (2) tops up everything, and rearms ([combat.md](combat.md)). If the credits fall short, it buys the same share of everything that they cover, and says how much; before, it bought nothing, and a pilot with 1,000,000 cr against a 3,000,000 cr bill was stranded at the dock.
    - reaction mass at 0.4 cr/kg (methalox), 1 cr/kg (liquid hydrogen), 0.12 cr/kg (water) or 1.2 cr/kg (pulse units), times the station's fuel factor
    - fusion fuel: helium-3 at 200 cr/kg, times its helium factor: 0.5 at the gas-giant stations, which skim it from the planet's air, and about five times that (2.4 to 2.8) everywhere else; deuterium at 20 cr/kg, times the fuel factor
    - RCS bipropellant at 10 cr/kg
    - life support at 3,000 cr per crew-day
- Repairs (3) cost 20,000 cr per percentage point per system.
- Upgrades (4) are fitted once each, at any station. Pods, radiators and tanks show on the hull.

    | Upgrade             | Effect                                                  | Price        |
    | ------------------- | ------------------------------------------------------- | ------------ |
    | Drive tuning        | +15% thrust                                             | 3,000,000 cr |
    | Extra tanks         | +25% reaction mass                                      | 2,000,000 cr |
    | Radiator panels     | +50% radiator area                                      | 1,500,000 cr |
    | Cargo pods          | +50% hold                                               | 2,000,000 cr |
    | Crash couches       | +0.5 g tolerance                                        | 1,000,000 cr |
    | Drill and processor | +50% rate                                               | 2,500,000 cr |
    | Spectrometer        | double survey range                                     | 800,000 cr   |
    | Coilgun             | a spinal mass driver, 60 slugs ([combat.md](combat.md)) | 6,000,000 cr |

- A lost ship takes its upgrades and cargo with it; the replacement is delivered new.

## Mining

1. Survey. With a small body targeted and within 30 radii (60 with the better spectrometer), a spectrometer pass completes in an hour of game time.
2. Land and anchor (U). See [physics.md](physics.md).
3. Core sample (/). This reveals the site's grade, 0.4 to 1.6 from 3D noise through the body, and its composition.

    | Class | Water | Nickel-iron | PGM     |
    | ----- | ----- | ----------- | ------- |
    | C     | 12%   | 4%          | 0.5 ppm |
    | B     | 10%   | 4%          | 0.5 ppm |
    | S     | 1%    | 20%         | 5 ppm   |
    | M     | none  | 85%         | 50 ppm  |
    | V     | 0.5%  | 3%          | 1 ppm   |
    | D     | 25%   | 2%          | 0.5 ppm |
    | Icy   | 60%   | 1%          | none    |

4. Extraction (/ again starts and stops the drill).
    - The rig digs 60 t of regolith an hour, slowed by up to 60% in metal-rich rock and by wear.
    - The processor keeps PGM, then nickel-iron, then water, up to the hold's free space, times the site's grade. While held extraction contracts still want ore, it keeps only that ore. Silicate waste and everything not kept are ejected as tailings. Before, a water job on a stony rock filled the hold with nickel-iron, which comes twenty times faster.
    - The rig adds 4 MW of waste heat and wears out after about 2,000 t (repairable).
    - The drill stops when the hold is full, the rig is worn out (under 5% condition: it slows as it wears and would otherwise never quite stop), or the ship is no longer anchored.
5. Leave. Cargo is mass: the hold's contents lower the Δv.

## Fleet

Once the lease is paid off, the company can own more than one ship.

- Buying: the shipyard at Tsiolkovsky Yard sells each class at its price. A new ship is berthed at the Yard, full; the pilot keeps the ship they fly.
- Berths: every ship not flying is berthed at a station. Berth fees are 2,000 cr a day per ship berthed, taken daily; the ship the pilot flies and ships out on a job pay none.
- Switching: docked at a station, the fleet screen (7 on the market screen) lists the company's ships, where each is berthed or the job it is away on and when it is due back. A number picks a ship berthed at the same station: 1 flies it, and the one left behind stays berthed there. A switch waits until freight, a rescued crew or a tow aboard is delivered.
- Sending a ship on a job: from the fleet screen, a ship berthed where the pilot is can be given one of the pilot's held contracts it can fly (2 to 4, the offer fit, above, for that ship, by the deadline). It leaves, and the contract moves to it.
    - Bend: a ship on a job is not flown step by step. Its voyage is scheduled from the planner's estimate for its class (Δv, time, propellant, life support). It shows on the nav map along a straight path between its stops. Flying every fleet ship through the full physics at once would multiply the cost of a frame by the fleet's size.
    - At the estimated time it completes the contract and is paid as the pilot would be, then returns to the station it set out from and berths. It fails the contract if the estimate overruns the deadline (it never takes one that does). Raiders and rivals do not touch fleet ships.
- Coming home: a fleet ship back from a job has used its estimated propellant and the days of stores; it is topped up at its berth at that station's prices, charged at once.
- Running costs (berth fees, a returning ship's resupply) the credits cannot cover go on the debt, and lease payments resume until it is paid.
- Losing the ship flown: the pilot takes over any ship berthed anywhere in the fleet, and the replacement lease applies only when there is none.

## Docking

Within 2 km of a station's hub and under 2 m/s relative to it, Space docks. The ship berths at the end of the despun hub. Docking opens the market screen, delivers contract cargo, loads haul freight, and autosaves. Space again undocks 300 m out. The autopilot flies to a station and stops 1 km from the hub.

## Reputation and points

Standing points with the Combine are the game's score ([design.md](design.md)): contracts add them, failures, late payments and lost ships take them away. Reputation per station sets pay as above.

## Saves

Saves go to `localStorage` through `platform/storage.js` as a versioned JSON document (version 6). It holds:

- the game time, the random state, the ship class and the loaded charted body
- the career: mode, base station, money, debt, lease, reputation, contracts, offers, markets, mining, the logbook, the rivals' clock, and the fleet with its jobs and the next berth fee
- the ship (with its weapons), the target and the autopilot

Validation and versions:

- Validated on load: the version, the times, the ship class, the mode, the base station, the logbook, whole-credit money, the ship's position and the body names. A bad save is rejected with the reason, never silently "fixed".
- Older versions are upgraded by defined migrations, step by step. A version-1 save (careers only) becomes a career based at its home station with an empty logbook. A version-2 save (before rival companies) gets a rivals clock starting a day after its time. A version-3 ship (before weapons) gets its class's full weapons load. A version-4 autopilot (before arrival phases) resumes a transfer in its cruise. A version-5 career (before the fleet) gets an empty fleet, its first berth fees due a day after its time.
- Old storage keys still load: the key is `spacefreight-save`, and saves under the earlier names' keys are read if there is none.

The game autosaves on docking, every 10 real minutes, and on Shift + P. On the start screen, 3 continues the saved game.

## Exploration

Exploration is the second way to play ([design.md](design.md)). Its career record has mode `explore` and a base station chosen at the start (any of the seven).

- No business: no lease, money, contracts, offers, markets, mining jobs or points.
- Docking: every dock refuels and repairs at once, for free. The berth screen offers to do it again (1) or to take a different ship (2 to 7, one per class).
- A lost ship costs nothing. The replacement is delivered to the base station.
- The logbook: coming within ten radii of a body, or landing on it, logs it once, with a notice. The status strip shows how many of the solar system's 33 bodies are logged, and a LOGBOOK panel lists the latest.
