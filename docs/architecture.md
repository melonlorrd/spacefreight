# Architecture

This is plain JavaScript (ES modules) with JSDoc types checked by `tsc`. There are no runtime dependencies and no bundler: the browser loads `src/main.js` directly.

## Layers

```mermaid
flowchart LR
    main["main.js, input.js (entry)"] --> platform["platform/ (browser APIs)"]
    main --> ui["ui/ (WebGPU and Canvas2D rendering)"]
    main --> core["core/ (pure simulation)"]
    ui --> core
```

- `core/` is pure.
    - It has no DOM, `window`, `navigator`, storage, `fetch`, `Date.now()`, `performance.now()` or `Math.random()`.
    - Randomness is an injected seeded `rng`, and time is passed in as `dt`.
    - All quantities are SI in float64. Meshes and other bulk outputs are typed arrays.
- `ui/` renders what `core` hands it. It holds GPU pipelines and buffers, WGSL source as template strings, and the Canvas2D HUD. It does no physics and makes no game decisions.
- `platform/` wraps browser APIs: WebGPU device and context, storage, Web Audio, frame scheduling, device and input detection. It imports nothing from the other layers.
- `main.js` wires them together and owns the loop.

`src/architecture.test.js` enforces these rules by reading the source files.

## Frame

```mermaid
sequenceDiagram
    participant Main as main.js
    participant Input as input.js
    participant Core as core/game.js
    participant UI as ui/renderer.js
    Main->>Input: read controls
    Main->>Core: stepGame(game, controls, realDt)
    Core->>Core: time warp: simDt = realDt × warp
    Core->>Core: ephemeris at t, ship integration, attitude, contact, thermal, career
    Core->>Core: hud.js: strings and markers
    Main->>UI: render(game, view)
    UI->>UI: camera-relative float32 buffers, passes, overlay
```

`realDt` is clamped to at most 0.1 s, so a tab stall doesn't become a teleport. Under warp the integrator substeps internally (see [physics.md](physics.md)).

## Modules

| Module                                                     | Responsibility                                                                                                                                      |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core/math/vec3.js`, `quat.js`, `mat.js`                   | float64 vectors, quaternions, rotations and the reversed-Z projection                                                                               |
| `core/units.js`                                            | Physical constants, each with its source                                                                                                            |
| `core/bodies.js`                                           | The solar system's data: GM, radii, orbits, poles and looks, each with its source                                                                   |
| `core/time.js`                                             | Julian dates, calendar, warp levels                                                                                                                 |
| `core/kepler.js`                                           | Kepler's equation, elements and state vectors, universal-variable and hyperbolic propagation, time to a radius                                      |
| `core/ephemeris.js`                                        | Planets (Standish tables), moons, IAU rotation                                                                                                      |
| `core/gravity.js`                                          | n-body plus J₂, spheres of influence, altitude, impacts                                                                                             |
| `core/integrator.js`                                       | Dormand–Prince RK5(4) with error control                                                                                                            |
| `core/flight.js`                                           | Moving the ship: relative to its dominant body with third-body pulls, or on rails; steering and RCS use; impacts                                    |
| `core/attitude.js`                                         | Rigid-body rotation, RCS torque, SAS and attitude holds                                                                                             |
| `core/drives.js`, `core/ship.js`                           | Ship classes, rocket equation, mass budget, fusion fuel                                                                                             |
| `core/thermal.js`, `core/crew.js`                          | Hull heat and damage, crew g-load and blackout                                                                                                      |
| `core/lambert.js`, `core/guidance.js`                      | Lambert's problem; ZEM/ZEV transfer guidance and its time-to-go search                                                                              |
| `core/autopilot.js`                                        | Attitude hold directions; engaging the transfer autopilot and stepping it: spirals, descent, trim and the hold                                      |
| `core/cruise.js`                                           | The cruise: flip-and-burn, ZEM/ZEV, Lambert arcs and the economy search spread over frames; departure; steering clear of bodies                     |
| `core/flyby.js`                                            | Gravity assists: the flyby arithmetic, the one-flyby route search spread over frames, and flying its legs                                           |
| `core/windows.js`                                          | Launch windows: when a refused economy plan next fits the Δv aboard, searched over frames                                                           |
| `core/landing.js`, `core/pilot.js`                         | The autoland; pieces the flight computer shares: the plan, the miss, the arrival aim, pointing and frame limits                                     |
| `core/arrival.js`                                          | How a transfer ends: hold or orbit, standoffs and L-points, the gate and descent ellipse, the trim, flying an acceleration on drive and RCS         |
| `core/spiral.js`                                           | Low-thrust spirals inside a planet's system: the weak-drive test and the spiral and phasing command                                                 |
| `core/reach.js`, `core/fleet.js`                           | Voyage estimates per ship class for offers and fleet jobs; the fleet: berths and fees, switching, jobs on schedule                                  |
| `core/asteroids.js`, `core/targets.js`                     | Named small bodies from SBDB; one interface for everything the ship can fly to                                                                      |
| `core/map.js`                                              | Orbit paths for the nav map                                                                                                                         |
| `core/shipgen.js`, `core/hulls.js`                         | A class's hull with the upgrades that show, the RCS nozzle layout and which nozzles fire; the hulls by class                                        |
| `core/meshkit.js`, `core/cockpit.js`, `core/stationgen.js` | Mesh building blocks (builder, lathe profiles, legs, RCS quads, ports); the cockpit cabin; stations by design                                       |
| `core/light.js`, `core/sky.js`                             | Sunlight with eclipses, planetshine; the galactic frame                                                                                             |
| `core/camera.js`                                           | Chase, orbit, cockpit and map cameras; projection to the screen                                                                                     |
| `core/hud.js`                                              | The strings, panels, markers and paths the HUD draws, gathered into their places                                                                    |
| `core/hudpanels.js`, `core/hudscreens.js`                  | Flight, systems, surface, target, contracts, logbook and combat panels; the start and station screens and the fleet                                 |
| `core/hudmarkers.js`, `core/hudformat.js`                  | Screen markers, map paths and decluttering; distances, speeds, powers and masses as text, and gauge tones                                           |
| `core/game.js`                                             | `createGame`, `stepGame`: controls, warp limits, systems, loss and respawn                                                                          |
| `core/stations.js`                                         | Stations: placement, motion, ring sizes, market factors                                                                                             |
| `core/career.js`                                           | Money and the lease, docking, the comms, market and berth screens, survey and drill, the exploration logbook                                        |
| `core/contracts.js`, `core/market.js`, `core/mining.js`    | Offers and contracts; prices, refuelling, repairs, upgrades, shipyard; composition, grade and digging                                               |
| `core/save.js`, `core/rng.js`                              | Save documents, validation and version migrations; the seeded random state                                                                          |
| `core/traffic.js`, `core/rivals.js`, `core/combat.js`      | Traffic at stations and in the lanes, from the time alone; rival companies; raiders, missiles, slugs, defence guns and damage in the combat bubble  |
| `core/alarms.js`, `core/guide.js`                          | The master caution list and the sound levels; the first-journey checklist                                                                           |
| `ui/renderer.js`, `ui/gpukit.js`                           | Pipelines and per-frame passes; formats, mesh upload and drawing, scene pipelines                                                                   |
| `ui/post.js`, `ui/surfaces.js`                             | Resolve, exposure, bloom and tonemap with their render targets; the surface bake of the largest body on screen                                      |
| `ui/scene.js`                                              | Packs camera-relative float32 frame, body, ship, station, plume, rock, belt and dust data                                                           |
| `ui/shaders/*.js`                                          | WGSL as exported template strings: sky, bodies and rings, the body surface and its bake, ship and stations, plume, RCS jets, rock, belt, dust, post |
| `ui/hud.js`, `ui/hudstyle.js`                              | Canvas2D overlay: panels, MFDs in the cockpit, the banner; its type, palettes and shared drawing helpers                                            |
| `ui/hudmarkers.js`, `ui/hudscreen.js`                      | Map paths and markers; modal screens                                                                                                                |
| `platform/gpu.js`, `platform/frame.js`                     | WebGPU setup and shader diagnostics; the animation loop                                                                                             |
| `platform/storage.js`                                      | The save in `localStorage`, every access guarded                                                                                                    |
| `platform/audio.js`                                        | Synthesised ship sound with Web Audio, woken by the first key or click                                                                              |
| `input.js`                                                 | Keyboard, mouse and gamepad to controls                                                                                                             |

Modules are added when a milestone needs them ([roadmap.md](roadmap.md)), not ahead of time.

## Tooling

Each tool is here for a reason. Nothing is copied from another project by default.

| Tool                                         | Why                                                                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Nix flake (`flake.nix`, `.envrc`)            | Pins Node and Python, with no global installs. Exposes the `dev`, `check`, `fmt` and `build` helpers               |
| `package.json` scripts                       | The flake helpers call them                                                                                        |
| Biome (recommended rules)                    | Formatting and linting                                                                                             |
| TypeScript (`tsc -p .`, `checkJs`, `strict`) | Checks the JSDoc types; emits nothing                                                                              |
| `@webgpu/types`                              | Lets `tsc` type `navigator.gpu`, `GPUDevice` and the rest. Types only, never shipped                               |
| `node:test`, `node:assert/strict`            | Built in, so no test framework dependency                                                                          |
| `server.py`                                  | Static server with caching off. ES modules need HTTP, and stale caches mislead Safari checks                       |
| `scripts/build.js`                           | Copies `index.html`, `style.css`, `fonts/` and `src/` (without tests) to `dist/` for GitHub Pages                  |
| `.github/workflows/deploy.yml`               | On every push to `main`: `build`, then publish `dist/` to GitHub Pages; no lint, types or tests, which run locally |

happy-dom is deliberately left out for now: the HUD is Canvas2D and tests use a recording context. It will be added if menus become DOM.

## Performance

Budgets, measured in Node for the core and in Safari for the GPU, at 75% render scale on a 2992 × 1478 canvas:

| Scenario                 | Core step     | GPU                                                                     |
| ------------------------ | ------------- | ----------------------------------------------------------------------- |
| Low orbit, 1x to 10,000x | 0.1 to 0.3 ms | about 2 ms                                                              |
| 1,000,000x on rails      | 0.1 ms        | about 2 ms                                                              |
| Autopilot cruise         | about 1.4 ms  | about 2 ms                                                              |
| Earth filling the screen |               | about 1.5 ms (8.8 ms without the surface bake, on a 2048 × 1328 canvas) |
| Close to the Moon        |               | about 5 ms                                                              |

- Closed orbits that stay well inside their sphere of influence go on rails in one exact step per frame.
- The body that covers most of the screen is drawn from a surface bake instead of per-pixel noise ([rendering.md](rendering.md#planets-and-moons)).
- Engaging a plan costs at most about 3 ms of core time: the in-system economy search runs over eight frames.
- Crater normals use analytic gradients, one pass per octave instead of three.
- Adaptive render scale: the scene renders at 50% to 100% of the canvas, judged against the display's own refresh (30, 60, 120 Hz or variable).
    - The refresh is learned as the fastest recent frame.
    - The scale drops when frames run 30% behind it, and rises while they keep within 10%.
    - The HUD stays at full resolution.
- Any frame rate: everything steps by real elapsed time, capped at 0.1 s a frame. The ship is integrated by the step the clock actually takes, so it never drifts from the ephemeris. A test flies 200 s at 30 Hz and at 144 Hz and needs the two to agree within 5 cm.
- Any screen:
    - the canvas follows the window and the device pixel ratio (capped at 2) every frame
    - the HUD reflows: two columns, one on narrow screens, or as the cockpit console

## Deployment

The game is a static site on GitHub Pages. Pushing to `main` runs the deploy workflow, which only copies and publishes; `check` runs locally before each commit, not in CI, to save CI minutes. In the repository settings, Pages must use "GitHub Actions" as its source.

## Testing

- Core: table-driven `node:test` cases next to each module, covering edge cases and physics invariants. Examples:
    - Kepler residuals at e = 0, 0.5 and 0.99
    - elements to state to elements round trips
    - energy and angular momentum drift over 100 orbits
    - the ephemeris against reference positions
    - Lambert against Hohmann
    - brachistochrone closed forms
    - mesh determinism per seed
    - contact thresholds
    - integer money
- `src/testing.js`: a seeded rng (mulberry32), ready-made games, a recording Canvas2D context and a recording fake `GPUDevice`. The renderer's setup code is tested against these.
- `src/architecture.test.js`: checks the layer rules and that `core` uses no browser globals, `Math.random` or `Date.now`.
- GPU code cannot run in Node. WGSL is checked in Safari: the dev build turns on validation error scopes and logs every shader compile message to the console.

## Manual verification in Safari (MCP)

1. `dev` serves http://localhost:8085.
2. Open it with the Safari MCP `navigate_to_url`.
3. `browser_console_messages`: there must be no errors and no WebGPU validation messages.
4. `screenshot` each view: external, cockpit, nav map, plus close-ups of a planet and an asteroid.
5. `evaluate_javascript` on the dev-only `window.__game` handle. It reads the date, ship state vector, Δv, warp and temperature, and checks physics live, for example that the measured orbit period matches 2π·√(a³/μ).

The development handles exist only when the page is served from `localhost`:

- `window.__device` is the GPU device. GPU frame time can be measured by awaiting `__device.queue.onSubmittedWorkDone()` after `__frame(1)`.

- `window.__game` is the live game state.
- `window.__frame(n)` steps and renders n frames by hand. An automated Safari window is hidden, so the browser pauses animation frames and screenshots would otherwise show a stale frame.
