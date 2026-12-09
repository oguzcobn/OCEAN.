# OCEAN. 2.6.0-rc.1 — ADVANCED VESSEL MODELS

## Scope
- Base: uploaded OCEAN 2.5.1-rc.1. The source tree matched the preceding 2.5.0-rc.1 Stage 05 package byte for byte. Stage 05 reports: 27-seed tests and six browser region visits passed; FPS remains software-renderer only. The world report uses test-only repositioning, not a full voyage from spawn.
- Three original playable hulls remain unchanged in geometry, mass, collision and hydrodynamics. No additional playable yacht/sailing hull, no cargo interior, no new assets or dependencies. Existing models receive visual-only equipment.
- `VesselDetailLayout.ts`: deterministic local fitting layout, instrument scales and time-based damping. `VesselDetails.ts`: instanced static meshes and two animated gauge needles on each small boat. Gauges display normalized forward speed magnitude and applied throttle magnitude, not certified instruments. Cargo receives external fittings only.
- Zodiac: storage lid hardware, cushion seams, two instrument dials. Mahogany: stitched backrests, sunpad seams, two instrument dials. Cargo: deck/roof rails, bridge mullions, forecastle cabinets.
- Added geometry per active model: Zodiac 36 instances, 720 triangles, 7 batches; Mahogany 41 instances, 636 triangles, 5 batches; Cargo 56 instances, 672 triangles, 2 batches. Calculated mesh budgets, not measured frame draw calls. No new shadow casters, textures, lights or passes.
- Dispose detaches detail groups and releases instancing buffers, geometry and material objects once. No physics, FFT, shader, world or save changes.

## Local verification
- 9/9 new layout and gauge CPU tests, 3/3 mock Three.js lifecycle tests using the actual new detail module and a stub Three.js implementation. The real Three.js object test is included but must be executed after dependencies are installed. Mock is NOT hardware or real mesh validation.
- Prior CPU: 8 save, 11 performance, 12 dynamics, 11 world, 5 old world seed checks. Prior mock integration: 5 loop + 5 dynamics. Prior isolated Mesa GLES shader test: 18/18. Total 87 grouped local checks (75 prior + 9 CPU + 3 mock).
- 74 TS/TSX files transpiled without syntax diagnostics; independent VesselDetailLayout type check passed. Browser test syntax checked. Full project typecheck/build and real Three.js lifecycle/browser tests not run locally (dependencies unavailable). Visual placements, intersections, gauge readability, hardware FPS and physical mobile tests still pending. No deployment or Claude use.

## Commands (from extracted project root)
`bun install --frozen-lockfile`
`npm run qa:core` (includes new layout and real Three.js object tests)
`npm run preview -- --host 127.0.0.1 --port 4173`
In another terminal: `npm run qa:vessels`, `npm run qa:maritime`, `npm run qa:world:browser`, `npm run qa:browser`, `npm run qa:visual`, `npm run qa:performance`.
`npm run qa:shaders` needs Linux Mesa libEGL; report skipped if unavailable. Existing integration scripts may require TypeScript 5.x compiler API via OCEAN_TYPESCRIPT_PATH. Browser scripts need Playwright/Chromium as in previous stages.

## Release gate
Inspect all three boats at matching camera and sea settings in desktop/mobile. Check fittings actually contact the intended surfaces, avoid overlaps with existing wheel, throttle, pilot, windshield, seats and deck gear. Test gauge motion using real input, neutral, reverse and cruise; check model switches, docking, career save, regional streaming and menu cleanup. Preserve measured performance and prior visuals. Run the real Three.js lifecycle test; never substitute local mock evidence for it. No live publishing, no Stage 07 until this stage is reviewed.
