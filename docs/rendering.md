# Rendering

The renderer is WebGPU only, with WGSL shaders. If `navigator.gpu` or an adapter is missing, the page shows a clear "This game needs WebGPU" message with the browsers that support it (Safari 26+, Chrome/Edge 113+). There is no WebGL fallback: one renderer done well beats two done halfway. If the browser takes the device back while the game runs (a backgrounded page, a GPU reset), the page saves the career at once, stops drawing, and asks for a reload; the start screen's Continue picks up from there.

There are no image assets. Every pixel comes from geometry generated in `core/` or from noise and physics evaluated in shaders.

## Visual target

The look is cinematic hard-SF: what a camera crew would see if they flew alongside. It is our own visual language, built from these principles.

- True scale, no size boosts.
    - Ships are 20 to 150 m long. Asteroids range from 50 m boulders to Ceres (940 km). Mars from 800,000 km is about half a degree wide, the size of the full Moon from Earth.
    - Far objects stay as small as they really are. HUD brackets, labels and the nav map find them.
- One hard light.
    - The Sun is a disk of its true angular size. It is 0.53° at 1 AU and 0.06° at Saturn.
    - Irradiance falls as 1/r², and there is no ambient term. Shadow sides are black except for planetshine, reflected light from a nearby planet or moon, which is computed from its albedo and phase.
- Physically based exposure. Everything renders in HDR radiance units.
    - Shaders write radiance times the current exposure (pre-exposure), so float16 never overflows even with the Sun in frame.
    - Auto-exposure reads a luminance histogram (compute) of the "subject" pixels only: lit bodies and ships, flagged in alpha. The 98.5th percentile sets exposure, so a lit ship over a night-side planet is exposed for the ship. With no subject in view, a fixed sky key exposes the stars like a long photograph. It adapts over about a second, as a camera iris would.
    - Near Saturn sunlight is about 1% as strong, and the exposure opens to match, so the scene stays readable but feels dim and cold.
    - A filmic tonemap rolls highlights off smoothly.
- The camera is a camera.
    - Bloom from a mip-chain downsample and a subtle anamorphic lens flare from the Sun and drive plumes.
    - Light film grain, vignette, and slight chromatic aberration at the frame edges.
    - The chase camera has spring lag, and shake grows with thrust and g-load.
    - Near a station the camera arm is pulled in toward the ship rather than pass inside the station's solid parts (hub, rings, drums, tanks, modules), so a station is never seen from within.
- Detail at every distance. Procedural does not mean simple.
    - Meshes carry the large forms.
    - Shaders add mid detail with noise-driven normals and parallax.
    - Micro detail is a noise-based roughness and albedo variation that keeps surfaces from looking like plastic.

## Precision at true scale

- Floating origin. All positions are float64 in `core`. Each frame the renderer subtracts the camera position in float64 and only then converts to float32. Near the camera, float32 is then accurate to well under a millimetre.
- Reversed-Z depth in `depth32float` with an infinite far plane, so depth precision is high near and acceptable at any distance.
- Analytic impostors for spheres. The Sun, planets, moons and large asteroids treated as spheroids are drawn as screen-space bounding quads. Each one is ray-traced in the fragment shader: a ray against a sphere or ellipsoid, with the depth written. They need no tessellation and stay accurate from orbit down to a few km above the surface.
- Rings are a ray-plane intersection inside the same pass.

## Frame passes

```mermaid
flowchart TD
    sky[Sky cube map, baked once by compute] --> hdr[HDR target rgba16float]
    planets[Planets, moons, Sun, rings: ray-traced impostors] --> hdr
    rocks[Asteroids: near meshes and far point sprites] --> hdr
    ship[Ship meshes: PBR] --> hdr
    fx[Plumes, RCS jets, dust, mining debris: additive] --> hdr
    hdr --> histo[Luminance histogram: compute]
    histo --> exposure[Exposure adaptation]
    hdr --> bloom[Bloom mip chain and lens flare]
    exposure --> tone[Tonemap, grain, vignette, CA]
    bloom --> tone
    tone --> cockpit[Cockpit frame mesh, in cockpit view]
    cockpit --> overlay[Canvas2D HUD and MFD overlay]
```

### Sky

- Stars: baked into a cube map by a compute shader at startup from a fixed seed.
    - Positions are uniform on the sphere.
    - Counts follow the real magnitude distribution, roughly ×3 more stars per magnitude fainter.
    - Colours come from blackbody temperatures weighted by real spectral-class fractions.
    - Each star is splatted with a small point-spread function so bright stars bloom.
- Milky Way: a band along the real galactic plane (galactic north pole at RA 192.86°, Dec 27.13°), rotated into the ecliptic frame. Its brightness is fbm with dark dust lanes cut by ridged noise.
- Exposure, as the eye sees it: the sky has its own exposure (600), not the scene camera's.
    - Glare from a bright subject dims it only as the fifth root of how far that subject pulls the camera's exposure down.
    - Brightness is compressed as L^0.5, so sixth-magnitude stars show beside first-magnitude ones and the Milky Way reads as a faint band.
    - This is a bend (see [physics.md](physics.md)): a camera exposed for a sunlit hull would record no stars at all.

### Sun

A limb-darkened blackbody disk at 5772 K with a granulation noise texture. The corona glow is kept faint and drawn only when the disk is occluded or exposure allows. The Sun drives the bloom and lens flare.

### Planets and moons

Each body has a seeded parameter set, so every surface is procedural:

| Body                            | Surface                                                                                                                                                                  | Atmosphere                                                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Earth                           | fbm continents, ridged mountains, ocean specular glint, ice caps by latitude, night-side city lights along coasts and rivers                                             | Rayleigh + Mie single scattering, blue limb, sunset ring at the terminator, clouds as a separate rotating noise shell |
| Mars                            | Rust plains, dark basalt albedo features, crater cellular noise, polar caps, a Valles-scale canyon from a ridged line; settlement lights on the night side (our setting) | Thin dusty Mie haze, butterscotch limb                                                                                |
| Moon, Phobos, Deimos and others | Craters at many scales, maria (dark plains), regolith shading (Hapke)                                                                                                    | None                                                                                                                  |
| Jupiter, Saturn                 | Latitudinal bands with turbulent shear, storms as vortices                                                                                                               | Limb darkening, Saturn's polar hexagon                                                                                |
| Uranus, Neptune                 | Faint banding, methane blue                                                                                                                                              | Limb darkening                                                                                                        |
| Ceres, Vesta                    | Large-body cratering; Ceres's bright salt spots                                                                                                                          | None                                                                                                                  |

Surface bake: the body that covers most of the screen (at least 200 render pixels in radius) has its surface baked into cube maps, so the body pass samples them instead of evaluating noise at every pixel ([architecture.md](architecture.md#performance)). The bake is made in WGSL from the same procedural surface: no image assets.

- Contents, 1024 texels a face with mips:
    - albedo and specular (sRGB)
    - slope east and north, emission and regolith (slopes and emission square-root companded for 8-bit precision)
    - Earth's cloud cover, in the frame that drifts with the clouds
- Spread over frames: one face a frame, then the mips on the seventh, so a new bake never stalls a frame. Until it is done, the body is drawn procedurally as before.
- Where it applies: while a pixel covers at least half a bake texel. Closer in, the procedural surface takes over, with a blend between 0.35 and 0.5 texels, so close-ups keep every octave.
- Three builds of the body shader, by a WGSL override: procedural only (every other body, and the baked one when all of it is too close for the bake), baked only (the baked body when all of it is far enough), and both blended. The GPU reserves registers for the costliest path a shader holds, even unused, so a build without the path it cannot take runs several times faster.
- Which body: the largest on screen; the bake moves to another only once that one is 1.5 times larger.
- Moving surfaces: gas giants and cloud decks drift with the planet clock, and their bake is redone every 10 days of it.

Saturn's rings use the real radii:

| Ring             | Radius                |
| ---------------- | --------------------- |
| D                | from 66,900 km        |
| C                | 74,658 to 92,000 km   |
| B                | 92,000 to 117,580 km  |
| Cassini Division | 117,580 to 122,170 km |
| A                | 122,170 to 136,775 km |
| F                | about 140,180 km      |

- Ring optical depth is a 1D procedural profile with ringlets.
- Phase function: backlit rings forward-scatter, so they glow when the Sun is behind them.
- Shadows: the planet shadows the rings and the rings shadow the planet.
- Light: single scattering from a slab (Chandrasekhar), with a Bend for multiple scattering that brightens optically thick ring up to 2.2x, near Cassini's measured I/F.

### Asteroids

- Large, near-round bodies (Ceres, Vesta, Pallas, Hygiea, Chiron) are drawn as ellipsoid impostors with the rocky surface shader.
- Near small bodies are drawn as their shape mesh from `core/shapes.js`: a level-5 icosphere (10,242 vertices) pushed out to the radial function.
    - Per pixel, up to three octaves of crater gradients add relief finer than the mesh, skipping octaves below the pixel footprint. An fbm mottles the albedo between the class's two colours.
    - Shading is Lommel–Seeliger, 2μ₀ / (μ₀ + μ), with an opposition surge, plus planetshine. This gives the dusty, flat look of airless rock.
    - Colour and albedo come from the spectral class.
    - A body switches from a point to its mesh once it is 1.5 pixels across.
- The charted catalogue far off: every charted body (about 7,400) is one instanced point.
    - Its vertex shader solves Kepler's equation for the body's position.
    - Brightness follows the H magnitude system: H from diameter and albedo (D = 1329 km / √p · 10^(−H/5)), apparent magnitude H + 5 log₁₀(rΔ) plus linear phase darkening, drawn as a flux-conserving Gaussian spot.
    - Bend: within 0.3 AU a body is drawn no fainter than magnitude 7.5, so the belt shows as a sparse field around the ship as in a long exposure. It stays sparse: real asteroids are millions of km apart.

### Ship

- Mesh: built in `core/shipgen.js` from a seeded part list. The layout is tall-ship: decks stacked along the thrust axis.
    - drive section with bell or magnetic nozzle
    - reactor and shielding
    - tanks
    - crew decks with ports
    - nose sensors
    - radiator panels
    - landing legs
    - cargo frames, RCS quads
    - greebles: conduits, antennas, hatches, hardpoints
- Materials: PBR (metallic and roughness). Hull plates have panel lines and seams from cellular noise, wear and soot gradients near the drive, and a seeded livery with company markings drawn from procedural glyphs.
- Lights: red and green running lights, strobes and interior port glow.

### Effects

- Fusion plume: a ray-marched cone that is blue-white at the throat and fades along its length, with Mach-diamond banding and blackbody colour from the plasma temperature. It is the brightest thing in the frame and lights the scene through bloom.
- Chemical flame: shorter and orange-blue, with shock diamonds.
- Ion beam: a faint violet column.
- RCS: brief cold-gas puffs as expanding, fading particle cones.
- Dust: thruster plume impingement lifts regolith particles. They follow ballistic arcs in micro-g (simulated on the GPU) and drift for a long time.
- Mining: drill cuttings and a debris plume.

### Plumes

The drive's jet is ray-marched inside a box behind the ship: optically thin emission, Gaussian across, fading along its length with standing shock diamonds near the nozzle. Its colour is a blackbody cooling along the jet.

| Drive        | Look                                      |
| ------------ | ----------------------------------------- |
| Fusion torch | 700 m blue-white jet from a 25,000 K exit |
| Chemical     | Short orange flame with shock diamonds    |
| Ion          | Faint violet beam                         |

Bloom input is soft-clamped (Karis-style): past a few times white, more light makes the glare no wider.

### Stations

- Geometry: `stationMesh` builds each station from its design ([world.md](world.md#stations)) out of the same parts as the ships: lathed hubs, tori, spokes, trusses, tanks, rounded modules and radiator fins. Lights on rings, drums and drydocks are lit ports.
- Motion: a station with a ring or drum spins about its axis for 0.3 g at the rim; one without (the refinery, the outpost) holds still.
- The camera's solids: each design lists its solid parts as bands about the axis (a radius range over a height range) and tori, with a small margin. The chase camera's arm stops short of them.

### Cockpit

- Geometry: a procedural interior (`cockpitMesh`), an enclosed pressure cabin rather than an open canopy:
    - a closed shell 1.75 m from the pilot's eye all round, floor to roof and fore to aft: nothing outside shows but through the windows
    - small windows, each in a heavy two-layer frame: a row of five trapezoidal panes ahead, two overhead and one each side
    - equipment all round, built against the shell: on each side wall two racks of switch panels, breaker rows, small displays and lit indicators; an overhead band of switch panels; behind the couch, the hatch aft into the ship with a locker either side and a display beside it
    - ribs, handholds and cable trays round the walls, and a deck grating
    - a slanted main console with three glowing displays under a glare shield
    - side consoles with a sidestick and a throttle, and a crash couch with a headrest

    The hull is not drawn from the seat.
- Cost: the cabin fills the screen at arm's length, so its surfaces take at most two octaves of wear and grime noise, and it is drawn first in the scene pass so its walls hide what lies outside them before that is shaded.
- Cabin light: interior surfaces (material ids from 8 up) get cabin lamps of about 4 W/m² (roughly 400 lux) from overhead and ahead, plus 1 W/m² bounced. Sunlight reaches them only when the Sun lies within the canopy's opening ahead and above, which stands in for shadowing by the hull. From the couch, auto-exposure is set for the cabin, as an eye adapts to the room: the metered subject counts as no brighter than a pale lamp-lit panel (0.9 W/m²/sr), so a sunlit station or planet through the windows burns out with glare rather than leaving the cabin black.
- MFDs: the HUD panels become green-on-black console displays along the bottom of the view, up to four a row, each row as tall as its tallest display.
- g-load: the view sinks and shakes under g.

### Sun shadows

- Casters: a depth-only pass draws the hull, any station near enough to see and any disabled ship from the Sun's direction into a 2048² shadow map.
- The light's box: orthographic, centred on the ship, 0.85 of its length to each side (at least 30 m), or 450 m near a station so its ring and hub shadow too. That is about 4 to 6 cm a texel on a ship.
- Receivers: ships, stations and rocks sample the map with a 4x4 bilinear filter 1.5 texels apart, a soft edge about six texels wide, offset 3.5 texels along the normal so nothing shadows itself. A ship casts its shadow on the asteroid below it.
- The cockpit keeps its canopy approximation and is not shadow-mapped.

### Hull detail

The hull plating is drawn in the shader, with no textures and no extra triangles:

- Plates: 2.4 by 1.6 m, in staggered rows round the hull. Each is raised slightly and tinted a shade of its own.
- Seams: dark, sunken lines between the plates.
- Rivets: domed heads every 20 cm along each seam.
- Hatches: about one plate in twelve has a hatch outline.
- Grime: streaked along the thrust axis.

The height of plates, seams and rivets bends the lighting through screen-space bump mapping (Mikkelsen 2010). Lathed parts use 72 segments round and tubes 12 sides, so curves stay smooth up close.

### Traffic and fights

- Traffic: traffic within 3,000 km is drawn with the class hulls in its company's livery colour, with drive plumes when lit, up to 12 at a time, nearest first.
- The raider: drawn with the torch hull in dark red, with its plume.
- Sprites: missile motors, coilgun tracers and hit flashes are soft additive sprites, never smaller than about two pixels, so a far missile still shows as a point. Up to 64 at a time.

### RCS jets

- Which nozzles fire: every RCS quad has four nozzles: two round the hull, one fore and one aft (`rcsNozzles`). Each frame, the flight records the torque and translation the thrusters gave. A nozzle fires if its push helps the translation, or if its moment carries at least half the best share of the torque asked for.
- How a jet looks: a short cone of six soft sprites along the exhaust. It glows faintly near the mouth, scatters sunlight and flickers as the thrusters pulse.
- Where they draw: additive, after the hull, and not from the cockpit.

### Anti-aliasing

The 3D scene renders with 4x MSAA, and further measures keep thin, bright and ray-traced detail clean.

- Resolve: a pass of its own averages the four samples weighted by 1 / (1 + luma) (Karis 2014) into the HDR target that metering, bloom and the tonemap read. A bright rim against black space then blends as it will look after the tonemap; a plain average would leave it stepped.
- Thin wires: every tube vertex carries its radius. A strut, antenna or truss rod thinner than 0.7 px is drawn 0.7 px wide, and its alpha is scaled by true width over drawn width. Alpha-to-coverage turns that into partial MSAA coverage (Persson's phone-wire AA, 2013), so wires fade with distance instead of breaking into dots.
- Plate detail: seams, rivets and hatch outlines, in both the bump and the colour, fade out once a pixel covers more than 1.5 to 5 cm of hull (far off, or at a grazing view). They cannot be resolved at that size; drawn anyway they speckle, and each plate lights on its own, breaking edges into dashes.
- Surface noise: wear, grime, streaks and foil crinkle drop the noise octaves a pixel cannot resolve, as the planets do.
- Highlights: where the normal turns fast across a pixel, the roughness is widened to match (Tokuyoshi and Kaplanyan 2019), so curved metal shows a sheen instead of sparkling.
- Terminator: sunlight is gated softly by the true surface normal, so a bumped normal never lights a surface that faces away from the Sun.
- Planets, moons and the Sun: their discs are found by ray tracing in the fragment shader, which MSAA cannot smooth. Each pixel works out how much of it the disc covers from how far inside the limb its ray passes, and blends by that.
- Saturn's rings: a pixel spans many kilometres of ring, so the optical depth is averaged over six taps across its radial footprint. Ringlets, gaps, the ring edges and the planet's shadow blend instead of shimmering.
- The rings' shadow on Saturn is averaged the same way, over the pixel's footprint projected along the sunlight onto the rings, so thin gaps shade softly instead of as dotted lines.
- A limb pixel less than half covered writes a depth just short of the far plane, so rings behind the planet still draw there and no dark fringe outlines it.

The HUD is drawn by Canvas2D, which anti-aliases its own text and lines.

### Dust and tailings

- Within 300 m of a small body's surface, the drive and RCS blow regolith off the ground: 3,000 grains launched in a cone (about 70° half-angle) at up to 12 m/s.
- A working drill throws a narrower, slower plume of tailings.
- Each grain flies a ballistic arc in the body's gravity, computed in the vertex shader from its index and the clock, so there is no particle state.
- Grains are lit by the Sun at a fraction of the ground's radiance, brighter when backlit, and fade over their life.

## HUD and MFD overlay

A Canvas2D canvas sits over the WebGPU canvas. It draws only what `core/hud.js` computes, in JetBrains Mono, like a working instrument rather than a game UI.

### Zones

Every element has its own zone, and no two overlap.

| Zone              | Holds                                                                                                                                                                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status strip, top | Date and warp with the warp range allowed here on the left; credits, debt, points, ships lost and camera on the right (in exploration: mode, bodies visited, camera), dropped from the camera end when the window is narrow. Each item is a small label over a value, on glass. |
| Top centre        | One box, as wide as its longest line up to 560 px: the next step of the first journey (career), then up to four notices under a hairline                                                                                                                                        |
| Left column       | ORBIT, DRIVE and SYSTEMS panels                                                                                                                                                                                                                                                 |
| Right column      | MASTER CAUTION or WARNING when raised, TARGET, AUTOPILOT, SURFACE near a small body, CONTRACTS (career) or LOGBOOK (exploration)                                                                                                                                                |
| Middle            | A banner for a lost ship, a blackout or a pause                                                                                                                                                                                                                                 |
| Modal             | Start menu (career or exploration), comms board, market or berth, upgrades, shipyard, fleet and the controls card (H), over a dimmed view with only the status strip behind                                                                                                     |
| Corner            | "H CONTROLS"                                                                                                                                                                                                                                                                    |

### Panels

- Shape: rounded glass panels with a title over a hairline. Rows are section headings, labelled values with dim units right-aligned, thin gauges under the row (propellants, heat, strain, hold, wear), and lines of text.
- Tones: colour marks state: ink for normal, green for good, amber for caution, red for warning. A warning also edges the screen in red.
- Fitting the columns:
    - The right column is placed first.
    - A panel that does not fit its column goes into the other one if there is room.
    - Otherwise it shows only its title.
    - On a narrow screen everything goes in one column, urgent panels first.
- Long text: it is cut with an ellipsis, never wrapped over something else.

### Markers and paths

- Markers: brackets and labels mark bodies, the ship and the target, and a planet the autopilot will pass on the way (FLYBY, with the time to the pass; the AUTOPILOT panel names it too). Prograde and retrograde markers show velocity, and a THRUST chevron shows where the drive pushes. Distances are from the ship.
- Placement:
    - Labels that would overlap each other are thinned, with the ship and the target placed first.
    - A marker under any panel, pill or the corner hint (H CONTROLS) is not drawn, and a label that would run under one is dropped.
    - Near the right edge, labels sit on the bracket's left.
- Orbit paths are guide lines and may cross anything.

### Modal screens

- Rows: choices with key chips sized to their keys, section headings and text, with a footer naming the keys that close the screen.
- Overflow: a screen too tall for one column flows into two, split at the section heading nearest the middle. Any rows still left over are counted in the footer.

### Cockpit

The panels become green-on-black console displays along the bottom, up to four a row, each row as tall as its tallest display.

## Performance budget

- Target: 60 fps at native resolution on an Apple Silicon Mac in Safari.
- The scene renders at an adaptive fraction of the canvas resolution (50% to 100%), nudged by the smoothed frame time; the HUD stays sharp. See [architecture.md](architecture.md) for measured budgets.
- Compute work (star bake, asteroid propagation, dust) runs on the GPU. The CPU handles physics, which is cheap at one ship and a few hundred near bodies.
