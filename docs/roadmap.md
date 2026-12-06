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

## M3: Asteroids and landing (done)

- **Bodies:** named small bodies from SBDB as full bodies; seeded population catalogues (Kirkwood gaps, Hildas and plutinos in resonance, trojans at L4/L5, power-law sizes); the twelve nearest offered as targets; the whole catalogue drawn as points.
- **Shapes:** procedural shapes, rock shading with crater detail, mascon gravity.
- **Landing:** contact on the turning surface, touchdown limits, the landed state, anchoring, gear, RCS translation, autoland, the surface panel.
- **Done when:** the autoland sets a ship down on a 1 km rubble pile and on Eros (tests).
- **Left for later:** tumbling bodies and thruster dust (M5).

## M4: Mining career (done)

- **Places:** seven stations at real places with procedural spinning rings; docking at the hub.
- **Business:** contracts (survey, extract, haul, rush) on a comms board with light delay; drifting, saturating markets; refuelling, repairs, upgrades that show on the hull; the lease and debt; reputation; the shipyard.
- **Mining:** survey, anchored core samples, drilling with heat and wear; cargo mass in the Δv.
- **Saves:** versioned, validated, autosaved; continue from the start screen.
- **Done when:** a test runs the loop (contract, land, sample, drill, deliver, get paid, upgrade) and survives a save and reload.
- **Left for later:** rescue and tow contracts and tailings plumes, both since done in M5.

## M5: Polish

- Done:
    - Procedural audio: drive rumble, RCS hiss, drill, alarm and event tones.
    - Master caution panel.
    - First-journey checklist.
    - Lasting notices.
    - Gamepad.
    - Thruster dust and drill tailings.
    - Dynamic render scale.
    - Tumbling small bodies.
    - Touch controls.
    - Rescue and tow contracts.
    - Decluttered HUD labels.
    - A detailed, lamp-lit cockpit interior.
- Next:
    - Fitting the HUD panels around the touch controls on small screens.

## Open questions

- Whether to support more than one ship owned at once (a fleet) after the debt is paid.
