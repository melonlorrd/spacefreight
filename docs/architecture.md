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

- **`core/`** is pure.
    - It has no DOM, `window`, `navigator`, storage, `fetch`, `Date.now()`, `performance.now()` or `Math.random()`.
    - Randomness is an injected seeded `rng`, and time is passed in as `dt`.
    - All quantities are SI in float64. Meshes and other bulk outputs are typed arrays.
- **`ui/`** renders what `core` hands it. It holds GPU pipelines and buffers, WGSL source as template strings, and the Canvas2D HUD. It does no physics and makes no game decisions.
- **`platform/`** wraps browser APIs: WebGPU device and context, storage, Web Audio, frame scheduling, device and input detection. It imports nothing from the other layers.
- **`main.js`** wires them together and owns the loop.

`src/architecture.test.js` enforces these rules by reading the source files.

## Frame

```mermaid
sequenceDiagram
    participant Loop as main.js
    participant Input as input.js
    participant Core as core/game.js
    participant UI as ui/renderer.js
    Loop->>Input: read controls
    Loop->>Core: stepGame(game, controls, realDt)
    Core->>Core: time warp: simDt = realDt × warp
    Core->>Core: ephemeris at t, ship integration, attitude, contact, thermal, career
    Core->>Core: hud.js: strings and markers
    Loop->>UI: render(game, view)
    UI->>UI: camera-relative float32 buffers, passes, overlay
```

`realDt` is clamped to at most 0.1 s, so a tab stall doesn't become a teleport. Under warp the integrator substeps internally (see [physics.md](physics.md)).

## Modules

| Module                                                                                 | Responsibility                                                                |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `core/math/vec3.js`, `quat.js`, `mat4.js`                                              | float64 math with out-params (no allocation in hot loops)                     |
| `core/units.js`                                                                        | Physical constants and body parameters, each with its source                  |
| `core/time.js`                                                                         | Julian dates, calendar, warp levels and auto-drop                             |
| `core/kepler.js`                                                                       | Kepler's equation, elements and state vectors, universal-variable propagation |
| `core/ephemeris.js`                                                                    | Planets (Standish tables), moons, IAU rotation                                |
| `core/gravity.js`                                                                      | n-body plus J₂, small-body mascons                                            |
| `core/integrator.js`                                                                   | Dormand–Prince RK5(4), on-rails switching, Encke proximity frame              |
| `core/attitude.js`                                                                     | Rigid-body rotation, RCS torque                                               |
| `core/drives.js`, `core/ship.js`                                                       | Drive classes, rocket equation, mass budget, subsystems                       |
| `core/autopilot.js`                                                                    | SAS modes, flip-and-burn, node execution, closed-loop guidance                |
| `core/lambert.js`, `core/planner.js`, `core/prediction.js`                             | Transfer planning, trajectory prediction, closest approach                    |
| `core/asteroids.js`                                                                    | Named bodies and seeded population catalogues                                 |
| `core/shapes.js`                                                                       | Procedural asteroid meshes, SDF, mascons                                      |
| `core/shipgen.js`, `core/stationgen.js`                                                | Procedural ship and station meshes, inertia                                   |
| `core/noise.js`, `core/blackbody.js`                                                   | Seeded noise, blackbody colour                                                |
| `core/contact.js`                                                                      | Landing, collision, anchoring                                                 |
| `core/thermal.js`, `core/crew.js`                                                      | Hull heat, crew g-load                                                        |
| `core/camera.js`                                                                       | Chase, orbit and cockpit cameras, floating origin                             |
| `core/mining.js`, `cargo.js`, `stations.js`, `economy.js`, `contracts.js`, `career.js` | Career systems                                                                |
| `core/alarms.js`, `core/hud.js`                                                        | Alarms and the strings and markers the HUD draws                              |
| `core/save.js`                                                                         | Save document: build, validate, migrate                                       |
| `core/game.js`                                                                         | `createGame`, `stepGame`                                                      |
| `ui/renderer.js`                                                                       | Pipeline setup, per-frame pass orchestration                                  |
| `ui/passes/*.js`                                                                       | sky, bodies, asteroids, ship, effects, post, cockpit                          |
| `ui/shaders/*.js`                                                                      | WGSL source as exported template strings                                      |
| `ui/hud.js`, `ui/mfd.js`, `ui/map.js`                                                  | Canvas2D overlay                                                              |
| `platform/gpu.js`                                                                      | Adapter, device, canvas context, "needs WebGPU" detection                     |
| `platform/storage.js`, `audio.js`, `frame.js`, `device.js`                             | Browser wrappers                                                              |

Modules are added when a milestone needs them ([roadmap.md](roadmap.md)), not ahead of time.

## Tooling

Each tool is here for a reason. Nothing is copied from another project by default.

| Tool                                         | Why                                                                                                  |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Nix flake (`flake.nix`, `.envrc`)            | Pins Node and Python, with no global installs. Exposes the `dev`, `check`, `fmt` and `build` helpers |
| `package.json` scripts                       | The flake helpers and CI call them                                                                   |
| Biome (recommended rules)                    | Formatting and linting                                                                               |
| TypeScript (`tsc -p .`, `checkJs`, `strict`) | Checks the JSDoc types; emits nothing                                                                |
| `@webgpu/types`                              | Lets `tsc` type `navigator.gpu`, `GPUDevice` and the rest. Types only, never shipped                 |
| `node:test`, `node:assert/strict`            | Built in, so no test framework dependency                                                            |
| `server.py`                                  | Static server with caching off. ES modules need HTTP, and stale caches mislead Safari checks         |
| `scripts/build.js`                           | Copies `index.html`, `style.css` and `src/` (without tests) to `dist/` for GitHub Pages              |
| `.github/workflows/deploy.yml`               | On every push to `main`: `npm ci`, `check`, `build`, then publish `dist/` to GitHub Pages            |

happy-dom is deliberately left out for now: the HUD is Canvas2D and tests use a recording context. It will be added if menus become DOM.

## Deployment

The game is a static site on GitHub Pages. Pushing to `main` runs the deploy workflow; a failing `check` stops the deploy. In the repository settings, Pages must use "GitHub Actions" as its source.

## Testing

- **Core:** table-driven `node:test` cases next to each module, covering edge cases and physics invariants. Examples:
    - Kepler residuals at e = 0, 0.5 and 0.99
    - elements to state to elements round trips
    - energy and angular momentum drift over 100 orbits
    - the ephemeris against reference positions
    - Lambert against Hohmann
    - brachistochrone closed forms
    - mesh determinism per seed
    - contact thresholds
    - integer money
- **`src/testing.js`:** a seeded rng (mulberry32), ready-made games, a recording Canvas2D context and a recording fake `GPUDevice`. The renderer's setup code is tested against these.
- **`src/architecture.test.js`:** checks the layer rules and that `core` uses no browser globals, `Math.random` or `Date.now`.
- **GPU code** cannot run in Node. WGSL is checked in Safari: the dev build turns on validation error scopes and logs every shader compile message to the console.

## Manual verification in Safari (MCP)

1. `dev` serves http://localhost:8085.
2. Open it with the Safari MCP `navigate_to_url`.
3. `browser_console_messages`: there must be no errors and no WebGPU validation messages.
4. `screenshot` each view: external, cockpit, nav map, plus close-ups of a planet and an asteroid.
5. `evaluate_javascript` on the dev-only `window.__game` handle. It reads the date, ship state vector, Δv, warp and temperature, and checks physics live, for example that the measured orbit period matches 2π·√(a³/μ).

The development handles exist only when the page is served from `localhost`:

- `window.__game` is the live game state.
- `window.__frame(n)` steps and renders n frames by hand. An automated Safari window is hidden, so the browser pauses animation frames and screenshots would otherwise show a stale frame.
