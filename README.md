# SpaceFreight

**Fly mining ships through a true-scale solar system, in your browser.**

You are a contract pilot in the 23rd century. Take a job at a station, fly a real ship along real orbits out to an asteroid, land on it in a gravity a thousand times weaker than Earth's, drill out the ore, and haul it home before the deadline. Or forget the money and just go exploring.

![The torch ship under thrust near the Moon](docs/screenshots/flight.jpg)

Play it at **[melonlorrd.github.io/spacefreight](https://melonlorrd.github.io/spacefreight/)**. You need a browser with WebGPU: Safari 26 or later, or Chrome or Edge 113 or later.

## What makes it different

- **It is all real, at real scale.**
    - The planets are where the JPL ephemerides put them.
    - Orbits follow Kepler and Newton; every burn obeys the rocket equation; light, heat and gravity follow their laws.
    - Mars is a pale dot from a million kilometres away, because it would be.
    - Where the game bends reality to stay playable, the bend is written down in [physics.md](docs/physics.md).
- **Nothing is drawn by hand.**
    - The ships, the cratered asteroids, the planets, the stations, the starfield, the fusion plume, the cockpit: all of it is generated from equations and random seeds.
    - There are no image or 3D model files at all.
- **Ships built like ships.** Each of the three hulls is laid out the way its engine needs:
    - pressure vessels with domed ends
    - gold-foil insulated tanks
    - radiators turned edge-on to the drive
    - RCS thrusters at the ends for leverage, which you can see firing as you turn
- **You are not alone.** Other companies' ships berth and come and go at every station, and their drives streak along the lanes. Rival outfits snipe your contract offers, jump your claims and flood your markets.
- **Space combat, done properly.** Past Mars, raiders can find you.
    - You see their drive light up tens of thousands of kilometres away, and have time to decide: pay, comply, run or fight.
    - Missiles are small spacecraft you can outrun or shoot down.
    - Coilgun slugs take seconds to arrive, so you have to aim at where the raider will be.
    - Hits break your drive, radiators or hull, not a health bar.
- **The journey is the game.** Plan the transfer, burn, flip and brake, match speed with a tumbling rock, set down gently, anchor, drill. Run out of reaction mass on the wrong path and the company writes off the ship.

|                                                                                           |                                                                                                   |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| ![The cockpit, an enclosed cabin with small framed windows](docs/screenshots/cockpit.jpg) | ![The prospector tug hovering over the asteroid Eros, kicking up dust](docs/screenshots/eros.jpg) |
| The cockpit: a pressure cabin with small, thick windows.                                  | A tug over Eros. Its exhaust blows up regolith that falls back slowly.                            |
| ![The nav map: the inner solar system with orbits and markers](docs/screenshots/map.jpg)  | ![The comms board with contract offers](docs/screenshots/comms.jpg)                               |
| The nav map, for planning at solar-system scale.                                          | The comms board. Offers from far stations take hours to arrive at light speed.                    |

## Two ways to play

![The start menu](docs/screenshots/menu.jpg)

- **Career.** You start docked at a station near Earth or Mars with a leased ship, a million credits and a twenty-five-million debt.
    - Take contracts: survey a rock, extract water, nickel-iron or platinum-group metals, haul freight, rescue a disabled crew or tow a hulk home.
    - Sell what you mine where it pays best. Pay off the lease, then buy upgrades and new ships.
    - A lost ship costs you standing with the company. You get a replacement.
- **Exploration.** Start from any of seven stations, from Earth's L1 point to Pluto, in any ship.
    - There are no contracts and no money, and every dock refuels and repairs you for free.
    - Fly anywhere. Your logbook records every planet, moon and asteroid you visit.

![Choosing where to start exploring](docs/screenshots/explore.jpg)

## Your first flight

The game guides you through your first contract with a **NEXT** hint at the top of the screen. In short:

1. **Take a job.** Press **C** for the comms board, then a number to accept an offer.
2. **Leave the station.** Press **Space** to undock.
3. **Choose where to go.** Press **Tab** until the contract's asteroid is your target.
4. **Let the autopilot fly.** Press **B**, then speed up time with **.** (full stop).
    - The ship burns toward the target.
    - Halfway, warp slows while it flips round.
    - Then it brakes the rest of the way.
5. **Land.** Near the rock, press **L** to autoland, **U** to anchor, and **/** to take a sample, then **/** again to drill.
6. **Get paid.** Fly back, dock with **Space**, and the delivery pays out.

Press **H** at any time for every control.

![The controls card](docs/screenshots/controls.jpg)

## Controls at a glance

| Keys                    | What they do                                                             |
| ----------------------- | ------------------------------------------------------------------------ |
| W S · A D · Q E         | Turn the ship: pitch, yaw, roll                                          |
| Shift + W S · A D · R F | Slide with the thrusters: up/down, left/right, forward/back              |
| R / F · Z / X           | Throttle up/down · full/cut                                              |
| Tab · B · L · U         | Next target · autopilot · autoland · anchor                              |
| Space · C · /           | Dock or undock · comms board · sample and drill                          |
| J · I                   | Fire a missile at a raider · fire the coilgun along the nose             |
| , / .                   | Time warp slower / faster (1x up to 1,000,000x, limited when it matters) |
| V · M · H · P           | Cockpit view · nav map · controls · pause                                |
| Mouse                   | Drag to look around, scroll to zoom                                      |

A gamepad works, and on touch screens an on-screen stick and buttons appear. The keys keep clear of the browser's own: no function keys, Esc or Ctrl.

## Run it yourself

The site is static: plain JavaScript modules and WebGPU, with no build step and no runtime dependencies.

```sh
nix develop      # or use direnv; installs nothing globally
dev              # serves the game at http://localhost:8085
check            # lint, format, type check and every test
```

Every push to `main` is checked and published to GitHub Pages by `.github/workflows/deploy.yml`. Set the repository's Pages source to "GitHub Actions" once.

## How it is made

The design documents are the contract the code follows.

| Doc                                     | What is in it                                                          |
| --------------------------------------- | ---------------------------------------------------------------------- |
| [design.md](docs/design.md)             | The game: modes, journeys, controls, points of view                    |
| [physics.md](docs/physics.md)           | Every constant and equation, with sources, and every bend from reality |
| [rendering.md](docs/rendering.md)       | The WebGPU pipeline, true-scale precision, the cinematic look, the HUD |
| [world.md](docs/world.md)               | The real bodies, the asteroid populations, the stations                |
| [ships.md](docs/ships.md)               | The ship classes, drives and how the hulls are built                   |
| [career.md](docs/career.md)             | Contracts, the economy, mining, exploration, saves                     |
| [architecture.md](docs/architecture.md) | Code layers, modules, tooling, testing                                 |
| [roadmap.md](docs/roadmap.md)           | What was built, milestone by milestone                                 |

Rules for contributors, human or AI, are in [AGENTS.md](AGENTS.md).

## Credits

- Typeface: [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono), under the SIL Open Font License (`fonts/OFL.txt`).
- Planetary positions and constants: JPL (Standish's approximate ephemerides, DE440 values, the Small-Body Database) and the IAU.
- Everything else, from the stars to the ships, is generated by the game.
