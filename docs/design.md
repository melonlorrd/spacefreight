# Game design

Belt Runner (working title) is a hard-SF flight sim in the browser. You are a contract pilot for a mining outfit in the 23rd century. You fly real ships along real orbits through a true-scale solar system, then land on an asteroid, mine it and haul the ore to whoever pays best.

The visual and emotional target is cinematic hard-SF: heavy industrial ships, hard sunlight, black shadows, long fusion plumes, and the quiet of a burn that lasts for days. All names, characters, ships, factions and designs are original to this game. Only the physics and the real solar system are borrowed from the universe.

## Pillars

1. **Real physics, no shortcuts.** Orbits are Keplerian and n-body. Every burn obeys the rocket equation. Gravity, light and heat follow the real laws at true scale. When the game bends reality for playability, the bend is written down in [physics.md](physics.md).
2. **Everything procedural.** There are no image assets. Ships, asteroids, planets, the sky, cockpit, plumes and dust are generated from seeds and equations, and they should still look cinematic and detailed.
3. **The journey is the game.** Planning a transfer, managing reaction mass and heat, flipping for the deceleration burn, matching velocity with a tumbling rock and setting down in micro-gravity are the gameplay. Combat is not.
4. **A career with consequences.** Cargo mass costs delta-v, which costs reaction mass, which costs money. A good plan pays and a bad one strands you.

## Core loop

```mermaid
flowchart LR
    contract[Take a contract] --> plan[Plan the transfer]
    plan --> burn[Burn, coast, flip, burn]
    burn --> rendezvous[Rendezvous and match velocity]
    rendezvous --> land[Land and anchor]
    land --> mine[Survey and mine]
    mine --> haul[Haul to a buyer]
    haul --> sell[Sell, refuel, repair]
    sell --> upgrade[Upgrade or change ship]
    upgrade --> contract
```

## Where you fly

You start at Earth or Mars. Destinations reach outward:

| Region                                             | Distance from the Sun | Typical straight-line trip d | Torch at 0.3 g  | Torch at 1 g    |
| -------------------------------------------------- | --------------------- | ---------------------------- | --------------- | --------------- |
| Near-Earth asteroids                               | 1 to 1.3 AU           | 0.1 to 0.3 AU                | 1.7 to 2.9 days | 0.9 to 1.6 days |
| Inner Main Belt (Vesta)                            | 2.1 to 2.5 AU         | about 1 AU from Mars         | about 5 days    | about 3 days    |
| Middle and outer Main Belt (Ceres, Pallas, Hygiea) | 2.5 to 3.3 AU         | about 1.3 AU from Mars       | about 6 days    | about 3.3 days  |
| Hildas                                             | about 4 AU            | about 2.5 AU                 | about 8 days    | about 4.5 days  |
| Jupiter trojans (L4 and L5)                        | 5.2 AU                | about 4 AU                   | about 10 days   | about 6 days    |
| Saturn region (moon system, centaurs)              | 9.5 AU                | about 8.5 AU                 | about 15 days   | about 8 days    |
| Kuiper belt                                        | 30 to 50 AU           | about 40 AU                  | about 33 days   | about 18 days   |

These times use the brachistochrone formula t = 2√(d/a): accelerate to the midpoint, flip, and decelerate. They ignore the Sun's pull and the target's motion, which the real planner includes. The chemical tug and the ion hauler take far longer and need warp measured in months. See [ships.md](ships.md).

## Points of view

- **External (default).** A chase or orbit camera around your ship, with spring lag and shake under thrust. It is best for docking and landing.
- **Cockpit.** The pilot's crash couch: canopy struts, live MFD panels, and a view that presses down and shakes under g. Toggle with `V`.
- **Nav map.** A planning view of orbits, trajectories, maneuver nodes and targets at solar-system scale. True scale makes planets invisible dots from afar, so the map is the only practical place to plan.

## Controls (keyboard and mouse)

| Input                | Action                                                                                                                                                                                                                                                                                  |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W / S                | Pitch                                                                                                                                                                                                                                                                                   |
| A / D                | Yaw                                                                                                                                                                                                                                                                                     |
| Q / E                | Roll                                                                                                                                                                                                                                                                                    |
| Shift / Ctrl         | Throttle up / down                                                                                                                                                                                                                                                                      |
| Z / X                | Full throttle / cut throttle                                                                                                                                                                                                                                                            |
| T                    | SAS on/off                                                                                                                                                                                                                                                                              |
| 1 to 8               | With no screen open, attitude hold: prograde, retrograde, normal, anti-normal, radial out, radial in, target, anti-target                                                                                                                                                               |
| F                    | Flip: hold the opposite of the current nose direction                                                                                                                                                                                                                                   |
| Tab / `              | Next / previous target                                                                                                                                                                                                                                                                  |
| B                    | Engage or drop the transfer autopilot to the target                                                                                                                                                                                                                                     |
| N                    | Autopilot acceleration limit: 0.1, 0.3, 1 or 2 g                                                                                                                                                                                                                                        |
| Y                    | Autopilot plan: fastest, 1.5x, 2x or 3x the fastest time, or economy                                                                                                                                                                                                                    |
| I / K, J / L, H / N  | RCS translation: fore/aft, left/right, up/down                                                                                                                                                                                                                                          |
| P                    | Autoland on the small body below, or abort it                                                                                                                                                                                                                                           |
| G                    | Landing gear                                                                                                                                                                                                                                                                            |
| U                    | Anchor to the surface, or release                                                                                                                                                                                                                                                       |
| R                    | Deploy or stow radiators                                                                                                                                                                                                                                                                |
| V                    | Cockpit or external view                                                                                                                                                                                                                                                                |
| M                    | Nav map                                                                                                                                                                                                                                                                                 |
| [ / ]                | Camera focus: the ship or any body                                                                                                                                                                                                                                                      |
| , / .                | Time warp down / up                                                                                                                                                                                                                                                                     |
| Mouse drag, scroll   | Orbit and zoom the camera; look around in the cockpit                                                                                                                                                                                                                                   |
| Esc                  | Pause                                                                                                                                                                                                                                                                                   |
| Enter                | Take a replacement ship after losing one                                                                                                                                                                                                                                                |
| C (start screen)     | Choose the ship class                                                                                                                                                                                                                                                                   |
| 3 (start screen)     | Continue the saved career                                                                                                                                                                                                                                                               |
| Space                | Dock at a station in reach, or undock                                                                                                                                                                                                                                                   |
| O                    | Comms board: contracts held and offers heard                                                                                                                                                                                                                                            |
| 1 to 9 (on a screen) | The screen's choices: accept an offer, sell, refuel, repair, upgrades, shipyard, pay debt                                                                                                                                                                                               |
| /                    | Take a core sample, then start or stop the drill                                                                                                                                                                                                                                        |
| F1                   | The controls card: every key, the first-journey checklist, and a choice to hide the next-step hint                                                                                                                                                                                      |
| F2                   | Save now                                                                                                                                                                                                                                                                                |
| F4                   | Sound on or off                                                                                                                                                                                                                                                                         |
| Gamepad              | Left stick pitch and yaw, bumpers roll, triggers throttle; A autopilot, B dock, X autoland, Y comms; d-pad targets and warp; right stick camera; Back view, Start pause                                                                                                                 |
| Touch                | On touch screens: a thumb stick for pitch and yaw; roll and throttle buttons held; buttons for every other action; a top bar for warp, the number choices, a new ship and the menu. One finger drags the camera, two pinch to zoom. The buttons send the same key presses as a keyboard |

The autopilot departs any planet first (prograde until the orbit is unbound), then flies the transfer: accelerate, flip, brake, and settle into a parking orbit about the target. Taking the throttle, a hold or a flip hands control back to the pilot.

## Time warp

Warp levels are 1x, 10x, 100x, 1,000x, 10,000x, 100,000x and 1,000,000x. Warp drops automatically before a maneuver node, a sphere-of-influence change, a closest approach, or when a hazard (overheat, collision course) needs attention. Thrusting is allowed under warp up to the level at which the integrator can still resolve the burn. See [physics.md](physics.md).

## One game, no modes

There are no difficulty levels and no separate explore or sandbox mode. The game is a sequence of journeys: trips out to a rock and back, each flown in the same real solar system under the same physics.

## Standing points

Your record with the Combine is a running total of standing points.

| Event                                                                         | Points                                            |
| ----------------------------------------------------------------------------- | ------------------------------------------------- |
| Completing a journey or contract                                              | + by the job's difficulty: distance, Δv, deadline |
| Arriving with reaction mass to spare, a gentle touchdown, an on-time delivery | + bonus                                           |
| Missing a deadline                                                            | − penalty                                         |
| Losing the company ship                                                       | − large penalty                                   |

Points unlock better contracts and ships (see [career.md](career.md)). They can go negative.

## Failure and respawn

There is no health bar. Things fail for physical reasons:

- running out of reaction mass on a trajectory you can't fix
- hull overheating past its limits
- crew injury from sustained g
- hitting a surface too fast, or tipping on touchdown
- missing a contract deadline

Hitting a planet or moon, or wrecking the ship any other way, loses the company ship. The pilot is assumed to survive: the loss costs standing points, the current journey is failed, and you respawn at your home port in a replacement ship to fly again (press Enter). Running dry on a hopeless trajectory can be abandoned the same way: the Combine writes the ship off and pays to recover the crew. That costs points too, but fewer.

## Onboarding, alarms and sound

- **First journey:** a checklist walks a new pilot through one contract (accept, undock, target, autopilot, land and drill, deliver). Steps tick themselves off from what the pilot does. The HUD shows the next step as a single hint. The controls card (F1) shows the whole list and can hide the hint, and the hint disappears when the journey is done.
- **Master caution:** a panel at the top of the right column lists what needs attention now, warnings first: impact within 10 minutes, hull overheat, blackout, g-strain, low life support, reaction mass or RCS propellant, a hot hull with radiators stowed, a contract due within a day. Warnings turn the HUD red.
- **Notices:** event messages stay on screen for five real seconds, at most four at once.
- **Sound:** space is silent, so the sound is what the crew hears through the hull, all synthesised (`platform/audio.js`):
    - drive rumble rising with thrust
    - RCS hiss
    - drill grind
    - tones for new alarms and for docking, contracts and touchdown
