# Belt Runner (working title)

A hard-SF 3D flight sim in the browser. You fly a mining ship from Earth or Mars across a true-scale solar system to the asteroid belt, the Jupiter trojans, the Saturn system or the Kuiper belt. You land in micro-gravity, mine, and haul the ore home.

- Real orbital mechanics and real ephemerides.
- Everything procedural, rendered with WebGPU.
- Plain JavaScript, no runtime dependencies.

Status: milestone M1 (core physics and sky). See [docs/roadmap.md](docs/roadmap.md).

## Docs

| Doc                                     | Contents                                                                         |
| --------------------------------------- | -------------------------------------------------------------------------------- |
| [design.md](docs/design.md)             | Vision, core loop, points of view, controls                                      |
| [physics.md](docs/physics.md)           | Units, constants, every equation, every deliberate bend from reality             |
| [rendering.md](docs/rendering.md)       | WebGPU pipeline, true-scale precision, the cinematic look, procedural generation |
| [world.md](docs/world.md)               | Real bodies, asteroid populations, shapes, ores, stations                        |
| [ships.md](docs/ships.md)               | Ship classes and drives, consumables, subsystems, procedural ship design         |
| [career.md](docs/career.md)             | Contracts, economy, mining, reputation, saves                                    |
| [architecture.md](docs/architecture.md) | Layers, modules, tooling, testing, Safari verification                           |
| [roadmap.md](docs/roadmap.md)           | Milestones and open questions                                                    |

Rules for contributors and agents are in [AGENTS.md](AGENTS.md).

## Requirements

- A browser with WebGPU: Safari 26+, Chrome or Edge 113+.
- For development: Nix. Run `nix develop` (or use direnv), then `dev`, `check` and `fmt`.

## Deployment

The game is published with GitHub Pages. Every push to `main` runs `.github/workflows/deploy.yml`: install, `check`, `build`, publish `dist/`. Set the repository's Pages source to "GitHub Actions" once.
