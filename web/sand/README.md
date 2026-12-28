# Svara’s sand

The [Blood](https://github.com/anomalyco/blood/releases/tag/v0.0.25) code compiles to one 33 kB WebAssembly module. It runs on the CPU. See the [runtime notices](../public/Blood-LICENSE.txt). WebGL draws the result with Three.js, or Canvas 2D draws it if WebGL is unavailable. Speech recognition has its own WebGPU worker. The sand has no microphone access.

## Where a grain comes from

1. [Generation](lib.blood) combines two standing waves. Grains accumulate at their nodal lines, where the waves cancel. Four pairs of frequencies, (3, 5), (2, 7), (4, 7) and (5, 8), give the plate its four shapes.
2. Each shape has 1,024 radial slices with 192 density samples along each one. A seeded stream picks an angle, a distance and a pigment for each grain. Matching the ranks across shapes lets individual grains drift into the next shape. The title and controls have clearings in the density field.
3. [Physics](physics.blood) blends those shapes, adds drift and wind, then scatters each grain’s mass across four neighbouring grid cells. The local slope controls both the downhill force and the highlights. A pointer stroke sweeps the whole segment from its previous position. Friction slows the grains and a spring returns them to the moving pattern.
4. After scrolling, at most one eighth of the grains form the side dunes. A 256-sample delay line carries the example’s recorded loudness along them. Live dictation leaves the plate in motion independently of speech volume.
5. The [renderer](../app/sand/grains.ts) reads position, colour and lighting straight from Wasm memory. Each grain keeps its colour. A 4 × 4 Bayer screen dithers the highlights. One animation loop handles clicks, keyboard control, scroll and the trial.

## Build and verify

The prebuilt [sand.wasm](../public/sand.wasm) travels with the source. Normal web builds need only Node. To change the simulation, use Blood **0.0.25**, Clang and `wasm-ld`. From `web/`, run one command at a time.

```sh
(cd sand && blood test && blood check && blood lint)
npm run build:sand
npm run typecheck
npm run build
```

Commit source and binary together. A rebuild from unchanged source should leave `git diff -- public/sand.wasm` empty. The module exports `sand_generate` and `sand_step` and has no host imports. The [adapter](../app/sand/simulation.ts) allocates the arrays once per viewport size. Keep the 15 frame fields and the slice order in sync with `physics.blood`. Creating subarrays before initialization can leave stale views if a Wasm allocation grows memory.

The [TypeScript implementation](../app/sand/fallback.ts) loads only if the browser cannot fetch or compile WebAssembly. Keep it in sync when changing patterns. Check the [browser test](../trial/check_site.py) with a real WebGPU adapter, then block `sand.wasm` to exercise the compatibility path. Inspect the canvas attributes. `data-simulation` identifies the physics engine and `data-motion` identifies the renderer. A lost WebGL context should change only the renderer.
