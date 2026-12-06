# How to work on this project

These are rules for AI agents and humans. The game is a true-scale, physics-driven 3D flight sim in plain JavaScript and WebGPU, with everything procedural. Start by reading the docs in `docs/`. They are the design contract.

## How to work

- Docs first. Design decisions go into `docs/` before code. If a change contradicts the docs, update the docs in the same task, or ask.
- Do what was asked, nothing more. No unrequested features, refactors or renames. Mention them instead.
- Smallest change that works. No speculative options or abstractions. Modules are added when the current milestone in `docs/roadmap.md` needs them.
- No new dependencies without asking. Runtime dependencies: none. Dev dependencies: Biome, TypeScript and `@webgpu/types`.
- Ask when a requirement is ambiguous.
- Done means: `check` passes (Biome lint and format check, `tsc -p .`, all tests). For anything visible, the Safari verification in `docs/architecture.md` also passes, with no console errors or WebGPU validation messages.
- Git: work on `main`. When a task is done and `check` passes, commit it. The message is one brief line saying what changed, with no attribution or Co-Authored-By lines. Push, rewriting history, reset and branch deletion need explicit permission.

## Language and types

- Plain JavaScript ES modules (`"type": "module"`). No TypeScript source and no bundler.
- Types are JSDoc, checked by `tsc` with `allowJs`, `checkJs`, `noEmit` and `strict`. Test files are excluded from type checking.
- Shared shapes live in `src/types.js`, which holds only `@typedef`s and ends with `export {};`.
- Use `@param` only where inference fails or the shape isn't obvious. Cast with `/** @type {X} */ (expr)`.

## Comments

- Readable code over comments. Comment only a non-obvious _why_, in one short sentence.
- Physics gets sources: every constant and every non-trivial equation cites where it comes from (CODATA, IAU, JPL DE440, Standish, Izzo 2015, and so on) in a short comment.
- Every bend from reality is marked `// Bend:` with why and how big the error is, and is listed in `docs/physics.md`.
- No commented-out code.

## Code style

- Small focused files and small functions. Prefer pure functions.
- Constants are `UPPER_SNAKE` at the top of the file. Private helpers are unexported, below the exports that use them.
- Throw `Error` with the bad value in the message. Core never swallows errors. Validate at boundaries: input, storage, saves.
- Units: `core` is SI (m, s, kg, K, W) in float64. Names carry the unit only where it isn't SI (`inclinationDeg`, `massTonnes` at UI boundaries). Convert at the boundary, never mid-calculation.
- Money and counts are integers, never floats.
- Hot loops (integrator, gravity, mesh generation) avoid allocation: out-params and typed arrays.
- Biome settings: 4-space indent, 140 columns, single quotes, no bracket spacing, trailing commas, parentheses on arrow functions. Run `fmt` to fix formatting.

## Architecture

- Layers: `ui -> core`, `platform -> nothing`, `core -> nothing`. `main.js` wires them.
- `core` is pure. It uses no DOM, `window`, `navigator`, storage, `fetch`, `Date.now()`, `performance.now()` or `Math.random()`. Randomness is an injected seeded `rng`, and time comes in as `dt`.
- `ui` only renders. It does no physics or game rules; it draws what `core` hands it.
- No image assets, ever. Every visual is generated: meshes and data in `core`, and detail in WGSL. The one bundled file is the typeface, JetBrains Mono (SIL Open Font License), in `fonts/` with its licence. Screenshots for the README live in `docs/screenshots/`; they document the game and are never loaded by it.
- WGSL lives in `ui/shaders/*.js` as exported template strings.
- The renderer is WebGPU only. If it is unavailable, show the "needs WebGPU" message; never add a fallback renderer without asking.
- Original IP only. No names, characters, ships, factions, slang or designs from existing fiction, and no references to such works in code or docs. Real science, real places and real people from the history of astronomy are fine.
- Visuals aim at true-scale, cinematic hard-SF (`docs/rendering.md`). Never enlarge bodies or fake distances for readability; use HUD brackets and the nav map instead.

## Testing

- `node:test` and `node:assert/strict`. Tests sit next to their module as `name.test.js`. Run them with `node --test "src/**/*.test.js"`.
- Table-driven: an array of `[name, input..., want]` rows looped into subtests. `want = null` means "throws".
- Physics needs invariant tests, not just examples:
    - conservation of energy and angular momentum
    - round trips (elements to state to elements, save to load)
    - closed-form comparisons (Hohmann, brachistochrone, Kepler's third law)
    - reference values (ephemeris positions)
    - determinism per seed
- Shared helpers go in `src/testing.js`: seeded rng, ready-made games, a recording Canvas2D context and a recording fake `GPUDevice`.
- `src/architecture.test.js` enforces the layer and purity rules above. Add a check whenever you add a rule here.

## Environment

- Tools are pinned in `flake.nix`. Use `nix develop` (or direnv), then the helpers:
    - `dev`: serve on http://localhost:8085 with no cache
    - `check`: lint, format check, types, tests
    - `fmt`: format and safe fixes
    - `build`: copy the deployable files to `dist/`
- The game deploys to GitHub Pages from `main` through `.github/workflows/deploy.yml`, which only copies and publishes. CI runs no lint, types or tests (they would use up free CI minutes): `check` runs locally before every commit. Keep the site static: no build step beyond copying.
- Never install tools globally.

## Docs

- Markdown, no emoji, Mermaid for diagrams. Short sections, lists and tables.
- No bold lead-ins on list items or paragraphs (`**Label.** text`). Write a plain label (`Label: text`) or a sentence. Bold only the rare thing that must stand out on the page.
- `docs/` describes what is decided or exists. Plans live only in `docs/roadmap.md`.
