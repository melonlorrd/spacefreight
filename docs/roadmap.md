# Roadmap

This is the only place where plans live. The other docs describe what has been decided or what exists. Every milestone ends playable, with `check` green and the Safari verification in [architecture.md](architecture.md) passing.

## M0: Design docs (done)

- `AGENTS.md` and `docs/`: design, physics, rendering, world, ships, career, architecture, roadmap.
- **Done when:** the user has reviewed and agreed the docs. No code is written before then.

## M1: Core and sky (done)

- **Tooling:** flake, `package.json`, Biome, `tsconfig`, `server.py`, architecture test, build script and GitHub Pages deployment.
- **Core:** units, time, Kepler, ephemeris, gravity (n-body + J₂), RK45 integrator, on-rails propagation, attitude.
- **WebGPU bootstrap:** "needs WebGPU" detection, HDR target, sky cube map, Sun, planets and moons as ray-traced impostors with procedural surfaces and atmospheres, Saturn's rings, auto-exposure, bloom, tonemap.
- **Play:** an untextured placeholder ship on a parking orbit around Earth or Mars, with attitude control and throttle. Free and chase cameras, time warp, HUD with date, position, velocity and orbit elements.
- **Game loop:** standing points, losing the ship on impact, and respawning at home in a replacement ([design.md](design.md)).
- **Done when:**
    - Mars, Jupiter, Saturn and the Moon match JPL Horizons at J2000.
    - A coasting orbit conserves energy to 1e-9 relative over 100 orbits.
    - Safari screenshots show Earth, Mars and Saturn at true scale.

## M2: Ships and navigation (done)

- **Ships:** the three classes ([ships.md](ships.md)), rocket equation, mass budget, thermal model, crew g-load.
- **Meshes:** procedural ship meshes with PBR, plumes and RCS effects.
- **Views:** cockpit view with live MFDs, plus the nav map.
- **Flight computer:** SAS, attitude holds with a deadband, flip.
- **Planning:** ZEM/ZEV transfer guidance (fastest at a chosen acceleration, longer fixed-time plans, an economy plan from a Lambert scan), departure from a planet, terminal countdown, arrival in a parking orbit; target range, relative velocity and closest approach; the nav map with orbit paths.
- **Done when:** a torch ship flies itself from Mars orbit to a parking orbit at Ceres (a test: 13.6 days at 0.3 g in 2210's geometry).

## M3: Asteroids and landing (in progress)

Done so far: named asteroids from SBDB as full bodies, charted populations (Kirkwood gaps, Hildas, trojans, plutinos), procedural shapes with mascon gravity, touchdown judgement, landed state, anchoring, RCS translation, gear, autoland (lands on a 1 km rubble pile in tests).

Still open: the Eros autoland from its long-axis tip drifts (test marked todo); rendering asteroid meshes and far point sprites; the surface HUD panel; thruster dust; docs for M3.

Plan:

- **Bodies:** named small bodies, seeded population catalogues, far asteroids on the GPU.
- **Shapes:** procedural asteroid shapes and LOD, Hapke-style shading, mascon gravity, tumbling.
- **Landing:** the proximity frame, rendezvous HUD, contact and anchoring, thruster dust.
- **Done when:** land on a tumbling 1 km rubble pile without bouncing off, and on Eros.

## M4: Mining career

- **Places and people:** stations ([world.md](world.md)), the comms board with light delay.
- **Business:** contracts, economy and refuelling, mining (survey, samples, extraction), cargo mass, reputation, debt and lease, upgrades changing the mesh.
- **Saves:** save, load and versioning.
- **Done when:** a full loop runs (contract, trip, mine, deliver, get paid, upgrade) and survives a save and reload.

## M5: Polish

- Procedural audio: drive rumble through the hull, RCS clicks, alarms, comms chirps.
- Onboarding missions.
- Gamepad and touch.
- Performance passes and dynamic render scale.

## Open questions

- Whether to support more than one ship owned at once (a fleet) after the debt is paid.
- Whether docking should require matching a station's spin or always use the despun hub.
