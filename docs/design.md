# Game design

Spacefreight is a hard-SF flight sim in the browser. You are a contract pilot for a mining outfit in the 23rd century. You fly real ships along real orbits through a true-scale solar system, then land on an asteroid, mine it and haul the ore to whoever pays best.

The visual and emotional target is cinematic hard-SF: heavy industrial ships, hard sunlight, black shadows, long fusion plumes, and the quiet of a burn that lasts for days. All names, characters, ships, factions and designs are original to this game. Only the physics and the real solar system are borrowed from the universe.

## Pillars

1. Real physics, no shortcuts. Orbits are Keplerian and n-body. Every burn obeys the rocket equation. Gravity, light and heat follow the real laws at true scale. When the game bends reality for playability, the bend is written down in [physics.md](physics.md).
2. Everything procedural. There are no image assets. Ships, asteroids, planets, the sky, cockpit, plumes and dust are generated from seeds and equations, and they should still look cinematic and detailed.
3. The journey is the game. Planning a transfer, managing reaction mass and heat, flipping for the deceleration burn, matching velocity with a tumbling rock and setting down in micro-gravity are the gameplay. When a fight happens it is fought the same way, with orbits, Δv, heat and time: raiders are outrun, out-burned or met at close range, as described in [combat.md](combat.md).
4. A career with consequences. Cargo mass costs delta-v, which costs reaction mass, which costs money. A good plan pays and a bad one strands you.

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

These times use the brachistochrone formula t = 2√(d/a): accelerate to the midpoint, flip, and decelerate. They ignore the Sun's pull and the target's motion, which the real planner includes. The chemical tug and the fusion freighter take far longer and need warp measured in months. See [ships.md](ships.md).

## Points of view

- External (default). A chase or orbit camera around your ship, with spring lag and shake under thrust. It is best for docking and landing.
- Cockpit. An enclosed pressure cabin seen from the crash couch, with a row of small framed windows ahead, two overhead and one each side. Equipment racks, switch panels, displays and cabin lamps line it all round, with the hatch aft behind you, and the view presses down and shakes under g. Toggle with `V`.
- Nav map. A planning view of orbits, trajectories and targets at solar-system scale. True scale makes planets invisible dots from afar, so the map is the practical place to plan.

## Two ways to play

There are no difficulty levels.

| Mode        | What it is                                                                                                                                                                                                                                                                                           |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Career      | Take contracts from the stations, mine and haul, pay off the lease on your ship, buy upgrades and ships. A lost ship costs standing points.                                                                                                                                                          |
| Exploration | Free flight from any of the seven stations in any ship class, with no money, contracts or points. Physics is the same: reaction mass, heat and wear all count, but every dock refuels and repairs for free and offers any ship. A logbook records each body you come within ten radii of or land on. |

## Controls

The keys avoid the browser's own: no function keys, no Esc, no Ctrl. Holding Shift turns the rotation keys into RCS translation.

| Keys                        | Action                                                                                                                                                                                                                                                                            |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W / S, A / D, Q / E         | Pitch (nose down, up), yaw (left, right), roll (left, right)                                                                                                                                                                                                                      |
| Shift + W / S, A / D, R / F | RCS translation: up / down, left / right, fore / aft                                                                                                                                                                                                                              |
| R / F                       | Throttle up / down while held                                                                                                                                                                                                                                                     |
| Z / X                       | Full throttle / cut                                                                                                                                                                                                                                                               |
| T                           | SAS on or off                                                                                                                                                                                                                                                                     |
| 1 to 8                      | With no screen open, attitude hold: prograde, retrograde, normal, anti-normal, radial out, radial in, target, anti-target                                                                                                                                                         |
| 9                           | Flip: point the drive the other way                                                                                                                                                                                                                                               |
| G                           | Landing gear                                                                                                                                                                                                                                                                      |
| K                           | Radiators out or in                                                                                                                                                                                                                                                               |
| Tab / Shift + Tab           | Next / previous target: a raider in a fight, then contract sites, stations, the solar system's bodies and the nearest charted rocks; holding on a raider with 7 points at the coilgun's lead                                                                                      |
| B                           | Engage or drop the autopilot to the target                                                                                                                                                                                                                                        |
| N                           | Autopilot acceleration limit: 0.1, 0.3, 1 or 2 g, capped by the drive (the panel shows the lower)                                                                                                                                                                                 |
| Y                           | Autopilot plan: fastest (flip-and-burn), 1.5x, 2x or 3x the fastest time, or economy                                                                                                                                                                                              |
| L                           | Autoland on the small body below, or abort it                                                                                                                                                                                                                                     |
| U                           | Anchor to the surface, or let go                                                                                                                                                                                                                                                  |
| , / .                       | Time warp down / up                                                                                                                                                                                                                                                               |
| J                           | Fire a missile at the raider                                                                                                                                                                                                                                                      |
| I                           | Fire the coilgun along the nose                                                                                                                                                                                                                                                   |
| Space                       | Dock at a station in reach, undock, or come alongside a disabled ship                                                                                                                                                                                                             |
| C                           | Comms board: contracts held and offers heard (career). On the start screen: choose the ship class                                                                                                                                                                                 |
| /                           | Take a core sample, then start or stop the drill                                                                                                                                                                                                                                  |
| V                           | Cockpit or external view                                                                                                                                                                                                                                                          |
| M                           | Nav map                                                                                                                                                                                                                                                                           |
| [ / ]                       | Camera focus: the ship or any body                                                                                                                                                                                                                                                |
| Mouse drag, scroll          | Orbit and zoom the camera; look around in the cockpit                                                                                                                                                                                                                             |
| P                           | Pause                                                                                                                                                                                                                                                                             |
| Shift + P                   | Save now                                                                                                                                                                                                                                                                          |
| Shift + M                   | Sound on or off                                                                                                                                                                                                                                                                   |
| H                           | The controls card: every key, first-journey progress, and a choice to hide the next-step hint                                                                                                                                                                                     |
| Enter                       | Take a replacement ship after a loss; otherwise close the open screen                                                                                                                                                                                                             |
| 1 to 9 (on a screen)        | The screen's choices: accept an offer, sell, refuel, repair, upgrades, shipyard, pay debt, fleet; in exploration, refuel or change ship                                                                                                                                           |
| 0 (on a screen)             | Back                                                                                                                                                                                                                                                                              |
| Start screen                | 1 / 2 career at Earth / Mars, 3 continue the saved game, 4 exploration (then 1 to 7 for the station to start from)                                                                                                                                                                |
| Gamepad                     | Left stick pitch and yaw, bumpers roll, triggers throttle; A autopilot, B dock, X autoland, Y comms; d-pad targets and warp; right stick camera; Back view, Start pause                                                                                                           |
| Touch                       | On touch screens: a thumb stick for pitch and yaw; roll and throttle buttons held; buttons for the other actions; a top bar for warp, the number choices, OK, pause and help. One finger drags the camera, two pinch to zoom. The buttons send the same key presses as a keyboard |

The autopilot departs any planet first (prograde until the orbit is unbound), then flies the transfer. On the fastest plan that is a true flip-and-burn: it burns straight at the target, warp drops while the ship turns 180°, then it brakes retrograde at full thrust. At a planet or large moon it then descends into a parking orbit; beside a station or a small body it trims to a stop and holds station until you take over ([physics.md](physics.md#arrival)). The status line names the phase. Taking the throttle, a hold or a flip hands control back to the pilot. Other rules:

- If the target goes away (a rescue expires, a raider leaves), the autopilot stops.
- It flies to places, not to a raider: a raider is held on with 7.
- On engaging, a timed plan (fastest, 1.5x, 2x, 3x) that needs more Δv than the ship has is refused, with the estimate and a hint to pick a slower plan (Y): flying it would burn the ship dry on the way and leave it coasting on, into whatever lies ahead. The economy plan's arcs cost less than the straight-line estimate, so it is flown. Life support that looks short is warned about.
- It never reports an arrival while the ship is on a line into the target.

## Time warp

- Levels: warp runs from 1x (real time) to 1,000,000x, in steps of ten.
- The ceiling: the highest level allowed here and now is shown next to the warp in the status strip (for example "WARP 1x–1,000x").
    - It falls near bodies, before impact and during burns.
    - Pressing past either end says so.
- Turns: the autopilot drops warp to 10x for a flip, and turning by hand does the same.
- See [physics.md](physics.md).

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

Hitting a planet or moon, or wrecking the ship any other way, loses the company ship. The pilot is assumed to survive: the loss costs standing points, the current journey is failed, and you respawn at your home port in a replacement ship to fly again (press Enter). In exploration a loss costs nothing: you start again at the station you chose. Running dry on a hopeless trajectory can be abandoned the same way: the Combine writes the ship off and pays to recover the crew. That costs points too, but fewer.

## Onboarding, alarms and sound

- First journey: a checklist walks a new pilot through one contract (accept, undock, target, autopilot, land and drill, deliver). Steps tick themselves off from what the pilot does. The HUD shows the next step as a single hint. The controls card (H) shows progress and can hide the hint, and the hint disappears when the journey is done.
- Master caution: a panel at the top of the right column lists what needs attention now, warnings first: impact within 10 minutes, hull overheat, blackout, g-strain, low life support, reaction mass or RCS propellant, a hot hull with radiators stowed, a contract due within a day. Warnings turn the HUD red.
- Notices: event messages stay on screen for five real seconds, at most four at once, in one box under the hint.
- Thrust you can see:
    - the drive plume
    - RCS jets on the hull wherever the thrusters fire, to turn or to translate
    - a THRUST marker where the drive pushes
    - an RCS line in the DRIVE panel that reads FIRING
- Sound: space is silent, so the sound is what the crew hears through the hull, all synthesised (`platform/audio.js`):
    - drive rumble rising with thrust
    - RCS hiss
    - drill grind
    - tones for new alarms and for docking, contracts and touchdown
