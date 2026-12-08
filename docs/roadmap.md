# Roadmap

This is the only place where plans live. The other docs describe what has been decided or what exists. Every milestone ends playable, with `check` green and the Safari verification in [architecture.md](architecture.md) passing.

## M0: Design docs (done)

- `AGENTS.md` and `docs/`: design, physics, rendering, world, ships, career, architecture, roadmap.
- Done when: the user has reviewed and agreed the docs. No code is written before then.

## M1: Core and sky (done)

- Tooling: flake, `package.json`, Biome, `tsconfig`, `server.py`, architecture test, build script and GitHub Pages deployment.
- Core: units, time, Kepler, ephemeris, gravity (n-body + J₂), RK45 integrator, on-rails propagation, attitude.
- WebGPU bootstrap: "needs WebGPU" detection, HDR target, sky cube map, Sun, planets and moons as ray-traced impostors with procedural surfaces and atmospheres, Saturn's rings, auto-exposure, bloom, tonemap.
- Play: an untextured placeholder ship on a parking orbit around Earth or Mars, with attitude control and throttle. Free and chase cameras, time warp, HUD with date, position, velocity and orbit elements.
- Game loop: standing points, losing the ship on impact, and respawning at home in a replacement ([design.md](design.md)).
- Done when:
    - Mars, Jupiter, Saturn and the Moon match JPL Horizons at J2000.
    - A coasting orbit conserves energy to 1e-9 relative over 100 orbits.
    - Safari screenshots show Earth, Mars and Saturn at true scale.

## M2: Ships and navigation (done)

- Ships: the three classes ([ships.md](ships.md)), rocket equation, mass budget, thermal model, crew g-load.
- Meshes: procedural ship meshes with PBR, plumes and RCS effects.
- Views: cockpit view with live MFDs, plus the nav map.
- Flight computer: SAS, attitude holds with a deadband, flip.
- Planning: ZEM/ZEV transfer guidance (fastest at a chosen acceleration, longer fixed-time plans, an economy plan from a Lambert scan), departure from a planet, terminal countdown, arrival in a parking orbit; target range, relative velocity and closest approach; the nav map with orbit paths.
- Done when: a torch ship flies itself from Mars orbit to a parking orbit at Ceres (a test: 13.6 days at 0.3 g in 2210's geometry).

## M3: Asteroids and landing (done)

- Bodies: named small bodies from SBDB as full bodies; seeded population catalogues (Kirkwood gaps, Hildas and plutinos in resonance, trojans at L4/L5, power-law sizes); the twelve nearest offered as targets; the whole catalogue drawn as points.
- Shapes: procedural shapes, rock shading with crater detail, mascon gravity.
- Landing: contact on the turning surface, touchdown limits, the landed state, anchoring, gear, RCS translation, autoland, the surface panel.
- Done when: the autoland sets a ship down on a 1 km rubble pile and on Eros (tests).
- Left for later: tumbling bodies and thruster dust (M5).

## M4: Mining career (done)

- Places: seven stations at real places with procedural spinning rings; docking at the hub.
- Business: contracts (survey, extract, haul, rush) on a comms board with light delay; drifting, saturating markets; refuelling, repairs, upgrades that show on the hull; the lease and debt; reputation; the shipyard.
- Mining: survey, anchored core samples, drilling with heat and wear; cargo mass in the Δv.
- Saves: versioned, validated, autosaved; continue from the start screen.
- Done when: a test runs the loop (contract, land, sample, drill, deliver, get paid, upgrade) and survives a save and reload.
- Left for later: rescue and tow contracts and tailings plumes, both since done in M5.

## M5: Polish (done)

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
- The HUD kept clear of the touch controls.

## M6: Look and feel (done)

- Type: JetBrains Mono (SIL Open Font License), vendored in `fonts/` with its licence, for every HUD and screen.
- Stars as the eye sees them: the sky gets its own exposure, dimmed only partly by glare from bright subjects, with gentle brightness compression so faint stars show. This is a bend, listed in [physics.md](physics.md).
- HUD redesign: fixed zones that never overlap.
    - status strip
    - next-step hint and notices
    - a left column for flight and systems
    - a right column for caution, target, autopilot, surface and contracts
    - modal screens over a dimmed backdrop

    Panels hold labelled rows with aligned values, units and gauges, with rounded corners. Markers are kept off panels. Key help moves to a controls card (H).
- Ships by engineering: each hull is laid out the way its drive needs:
    - pressure vessels with domed ends
    - open trusses
    - shadow shields
    - radiators edge-on along the thrust axis
    - tanks
    - RCS quads at the extremes
    - landing legs at the drive end

    Rounded and bevelled parts replace sharp boxes, and there is more detail: hatches, antennas, lights and lettering-free markings.
- Done when: no two HUD elements overlap at 1280x720 through 3024x1690, nor with touch controls; stars are visible in every view; `check` passes and Safari shows no errors.

## M7: Second pass (done)

- Name: Spacefreight (package and repository `spacefreight`).
- Keys: a key map with no function keys, Esc or Ctrl, which the browser would take. Shift turns the rotation keys into RCS translation. The controls card has one action per row, in two columns.
- HUD: one notice box with a maximum width, and the warp range allowed here shown in the status strip.
- Autopilot: the fastest plan flies a true flip-and-burn, with warp dropped while the ship turns.
- Thrust you can see: RCS jets on the hull from the real torque and translation, a THRUST marker, and RCS FIRING in the DRIVE panel.
- Anti-aliasing: 4x MSAA on the 3D scene.
- Cockpit: an enclosed cabin with small framed windows.
- Exploration mode: start from any station in any ship, free berths, no penalty for losses, and a logbook. Saves move to version 2, with a migration from version 1.
- Docs: a README for players, with screenshots.

## M8: A shared sky (done)

- Look:
    - sun shadows on ships, stations and rocks
    - surface detail in the shader: raised plates, rivets, hatches, grime streaks, bump lighting
    - smoother hulls
- Traffic: ships at every station and in the lanes, in company liveries, on the map ([combat.md](combat.md)).
- Rivals: offers taken by other companies, claim jumping, market dumping and sabotage.
- Raiders and combat:
    - sensors and contacts
    - a combat bubble
    - defence guns, missiles and a coilgun
    - damage by hull section
    - raiders that hail, chase, fight, break off and surrender
- Done when:
    - tests cover missile intercept and burn-out, slug hit geometry, damage, raider decisions and rival events
    - a scripted fight in a test ends in a surrender
    - Safari shows the shadows and a fight with no errors

## M9: Arrivals (done)

Found by a headless play-test of every route: the autopilot hovers short of the Moon, Mars and Titan, flies into Phobos and contract rocks, and reports arrivals that drift into the target or away from it. The design is in [physics.md](physics.md#arrival).

- Arrival by kind of target:
    - holding station by stations and small bodies, after a trim, until the pilot takes over
    - orbit capture at large bodies through a gate and a descent ellipse
    - the approach side following the line of sight until close
- Departure only for targets outside the ship's current system.
- Economy plans solved about the shared planet inside a system.
- Weak drives: say so where the drive cannot capture, instead of flying into the ground.
- Saves move to version 5: the autopilot records its arrival phase. Older saves migrate with the phase taken from the mode.
- Done when:
    - from the home stations, tests reach a stable arrival:
        - the torch at the Moon (orbit), Phobos (its L-point) and a charted rock, where autoland then succeeds
        - a station, where docking then succeeds
        - the tug at Deimos on the economy plan (a chemical tug cannot afford the shorter plans inside a well)
    - stable means hours of coasting or holding after arrival without hitting the target
    - a headless matrix, run by hand, also reaches Ceres, Mars, Hall Dock, Tsiolkovsky Yard and Deimos with the torch on the fastest and 2x plans, and the Moon and Phobos with the tug on economy; Titan at 0.3 g is beyond the torch's Δv and is warned
    - with the hauler, a capture inside a planet's well is declined with the reason
    - no arrival is ever reported on a collision course (a test drives a ship straight at a rock)
    - Safari shows an arrival at the Moon and at a rock with no errors

## M10: Every ship, every route, a fleet (done)

Everything left open after M9.

- Saturn's rings: confirm or fix a dark fringe where a planet's limb crosses the rings.
- Contracts that fit the ship: offers are drawn and timed for what the ship can do, with its class's plan ([career.md](career.md#contracts)).
- Bodies in the way: the cruise steers round a planet or moon that lies on its path ([physics.md](physics.md#arrival)).
- Low-thrust spirals: the hauler manoeuvres inside a planet's well by tangential thrust and phasing instead of being declined ([physics.md](physics.md#arrival)). It is still declined between planets and at Phobos, with the reason: crossing needs low-thrust trajectory optimisation, and Phobos orbits too fast for its drive.
- A fleet: once the lease is paid, ships can be bought and kept, berthed at stations, switched between when docked together, and sent on contracts on their own ([career.md](career.md#fleet)). Saves move to version 6.
- Done when:
    - tests: every offer made to a tug, hauler or torch is one its estimate says it can fly in time with Δv to spare
    - tests: the Yard-to-rock trip that hit the Moon arrives; a path drawn through a moon steers clear of it
    - tests: the hauler reaches Mars orbit and Deimos from Hall Dock, and is declined with the reason at Phobos and from Earth to Mars
    - tests: a fleet ship sent on a contract completes it and is paid, or fails it, on schedule; berth fees are charged; a save round-trips a fleet; version 5 saves migrate
    - Safari shows the fleet screen, a switch between ships, and a hauler spiral, with no errors

## M11: Smooth, enclosed, varied (done)

- Performance: no frame stalls on the week's contract offers (drafted over frames, sites ranked once, one system's ephemeris per track sample); the cockpit's shading costs a fraction of what it did.
- The cockpit: a closed cabin with equipment racks, overhead panels and the hatch aft; exposed for the cabin; the head turns all the way round.
- The chase camera never passes inside a station.
- Stations built to their own designs ([world.md](world.md#stations)).
- Three nuclear classes: thermal clipper, gas-core runner, pulse freighter ([ships.md](ships.md)).
- The autopilot refuses a timed plan the ship cannot afford instead of flying it into the ground.
- CI only builds and deploys; `check` runs locally.

## M12: Headroom (done)

Nothing new to play. This milestone keeps the code easy to change and the frame within budget as the game grows.

- Smaller files: `core/shipgen.js`, `core/hud.js`, `core/autopilot.js`, `ui/hud.js` and `ui/renderer.js` split into focused modules by responsibility, with no change in behaviour.
- Cheaper surfaces: the procedural surface and clouds of the body that covers most of the screen are baked into cube maps on the GPU, a face a frame, and sampled instead of evaluated per pixel ([rendering.md](rendering.md#planets-and-moons)). Close-ups, finer than the bake, stay procedural. No image assets: the bake is made in WGSL.
- No frame stalls on planning: measured in Node, the core already costs under 0.3 ms a frame, so it stays on the main thread (a Web Worker would cost about what it saves in copying the state). The one stall, a 43 ms economy search inside a planet's system, is spread over frames ([physics.md](physics.md#arrival)).
- Done when:
    - no source file in `core` or `ui` is longer than about 800 lines, and every existing test passes unchanged
    - Earth filling the screen costs at most 4 ms of GPU time in Safari (measured: 1.5 ms, from 8.8 ms on a 2048 × 1328 canvas), and close-ups look the same in screenshots
    - engaging any plan costs under 4 ms of core time in a frame (from 43 ms for an economy trip inside a planet's system), and 99% of frames under 2 ms
    - saves, determinism per seed and the frame-rate agreement test (30 Hz against 144 Hz) are unchanged
    - Safari shows no errors or WebGPU validation messages

## M13: A ship for every job (done)

Once a torch is owned, no other class is worth flying: it carries every contract, costs less than the pulse freighter and burns the cheapest propellant. This milestone gives each class a job of its own by modelling what the torch's power really costs, without bending any drive's physics. The design goes into [ships.md](ships.md), [career.md](career.md) and [physics.md](physics.md) before code. Built in three stages, each committed on its own.

- Stage 1 (done), the roster: five classes, each at its own point on the trade of thrust against exhaust velocity.
    - prospector tug: surfaces, stations, short hops
    - thermal clipper: the first ship between planets, landings on the Moon and Mars's moons, refuels on ice
    - pulse freighter: loads of 1,000 t, fast enough
    - fusion freighter (new): D–D fusion at 300 km/s exhaust and 0.005 to 0.01 g, deuterium from water; cheap bulk anywhere, slowly. A target deep in a planet's well is a second leg that spirals down.
    - torch: urgent, well-paid work anywhere
- Removed: the bulk hauler and the gas-core runner. Saves move to a new version: a hauler becomes a fusion freighter and a runner a pulse freighter, at no charge.
- Stage 2 (done), the torch's real limits:
    - its exhaust is lethal: no burning within 1,000 km of stations, surfaces and other ships; the last leg is flown on RCS
    - He-3 about five times dearer away from the gas-giant stations
    - priced as the late-career ship, 250,000,000 cr
    - found in play: RCS-only legs to and from a moon's surface cost more than any reasonable tank, so the torch does not land on moons and declines to hold by Phobos
- Stage 3 (done), contracts that need the other classes: bulk freight and ore of 300 to 1,000 t paid per tonne, surface jobs, and pay that rewards the cheapest ship per tonne-kilometre when there is no rush.
    - as built: pay is 1.3 times the running cost of the cheapest class that can do the job (the fastest, for a rush), so it grows with the tonnes and the distance; a job is offered only to a ship whose hold takes the load ([career.md](career.md#contracts))
- Done when:
    - tests: the freighter reaches Hall Dock from the Yard and holds there, empty on the 2x plan and loaded with 1,000 t on the 3x plan, and spirals from Hall Dock into Mars orbit; it is declined straight into Mars orbit from Earth, with the reason
    - tests: for each class there is a kind of contract that it can fly profitably and the torch cannot fly at all, or can fly only at a loss
    - tests: the torch refuses to burn inside the no-burn zone; saves from the previous version migrate
    - Safari shows the fusion freighter's hull and a flight with no errors (checked in WebKit through cmux's browser: the hull, a flight from the Yard to Hall Dock, and a torch flight through both no-burn zones, with no errors or WebGPU messages)

## M14: Gravity assists (done)

Slow ships go farther, or for less, by passing a planet on the way ([physics.md](physics.md#gravity-assists)).

- Stage 1 (done), the autopilot flies assists: the economy plan about the Sun searches one-flyby routes past a planet, with a burn at periapsis where that helps, and flies the cheaper of that and the direct route. The autopilot panel names the flyby, and the nav map marks the planet. Saves keep the plan.
- Stages 2 and 3 dropped, measured first:
    - the contract board taking flyby routes: across every pair of stations at different planets, at four dates, a flyby beat the direct estimate for the tug, clipper or pulse freighter in six cases, all the clipper's, and brought none within reach (legs of 30 to 67 km/s against 12.1 aboard; the best saving 13 km/s). The fusion freighter's board estimate is its timed plan, limited by time rather than Δv, and contract sites are the bodies nearest the client. No offer would change.
    - a lunar flyby leaving Earth's system: at most about 1 km/s saved, against shortfalls of 20 to 50 km/s on crossings for the ships short of Δv.
    - Worth revisiting if those ships gain Δv (bigger tanks, new classes).
- Also: the on-screen touch controls are removed. The game is played at a desk, with keyboard and mouse or a gamepad.
- Also: the autoland lands on large asteroids, standing on the drive, and from orbit; a ship whose drive cannot hold it up is refused, and offered no surface work there ([physics.md](physics.md#small-bodies-contact-and-landing)).
- Done when:
    - tests: the flyby turn and powered-flyby Δv match the closed forms, and the bisection finds the r_p that turns v∞,in onto v∞,out
    - tests: a pass propagated on the planet's hyperbola turns by the closed-form angle and conserves its energy about the planet
    - tests: the fusion freighter's economy plan from Earth to Ceres goes by Mercury, passes at the planned periapsis and time, settles in orbit within its life support, and uses under three quarters of the Δv of the same trip flown direct
    - tests: the search is spread over frames (each under 2 ms, measured) and the ship waits for it; a plan the ship cannot afford is refused with the reason; saves round-trip the flyby plan
    - found on the way, and fixed: economy crossings flew into the Moon from Tsiolkovsky Yard (their arcs were solved about the Moon), ignored the life support, met orbits at full speed, dived close enough to the Sun to cook the hull, and were flown when unaffordable; the fusion freighter emptied its RCS settling at Ceres and Vesta
    - Safari shows a flight by a flyby with no errors (checked in WebKit through cmux's browser: the freighter from Earth to orbit about Ceres by Mercury, with the FLYBY marker and panel row)

## M15: Autoland rework

The autoland grew one fix at a time and now trades failures between bodies: its rules are tuned against each other, so a change aimed at one body shifts landings on others. This milestone rebuilds it around one model of a landing, judged by the landing matrix from the start ([physics.md](physics.md#small-bodies-contact-and-landing)).

- The landing matrix becomes a test fixture: every class on every named small body, a 1 km rubble pile and a tumbler, from a hover 5 km up and from orbit at 1.3 radii (where an orbit is possible; not inside Phobos's Hill sphere). Its tally is the milestone's measure, and no change lands that lowers it.
- Which way is up: the local effective gravity (the mascons' pull less the spin's centripetal), not the line from the centre, for steering, for judging slopes and for the drive's aim. On long or lumpy bodies (Eros, Psyche, Hektor) the two differ by tens of degrees.
- Height to the nearest ground, not along the line from the centre: over a contact binary's waist (Hektor) the line meets the surface far off.
- A site: the nearest ground flat enough to stand on, found before descending on every body, not only where gravity forces the drive.
- An RCS budget for the whole landing, checked at the start, so a ship never empties its RCS halfway down; and attitude moved in steps rather than chasing a creeping aim.
- Done when:
    - tests: the landing matrix lands every pair the rules allow, from both starts, or declines it with the reason; no crashes
    - tests: the known limits listed in physics.md (Hektor from orbit, the tug over Eros's tip, long hulls on Phobos and Psyche, the tug on Chiron from orbit) land
    - Safari shows a landing on Ceres and on Eros with no errors
- Out of scope: a throttle floor. It was built and measured (77 to 79 landings against 88 without it) and is kept in git stash; it may be retried on the rebuilt autoland.

## Open questions

None.
