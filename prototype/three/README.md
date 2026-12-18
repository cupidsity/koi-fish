# Koi pond in three.js

A 3D take on the PixiJS pond (`../index.html`): modelled koi bodies with soft painted light,
long translucent fins, lily pads with lotus, caustics and drifting light motes, all seen from
straight above like the 480 x 320 device screen.

## Run it

ES modules don't load from `file://`, so serve the folder:

    npx serve prototype      # then open /three/

three.js 0.170 comes from jsdelivr through the import map in `index.html`.

## Files

- `js/sim.js` the koi behaviour, ported from the PixiJS prototype (16-point spine, varieties,
  gestures, feeding and growth). No drawing.
- `js/geom.js` meshes rebuilt every frame from the spine: body tube, pectoral fins, tail,
  lily pads, lotus, soft shadows on the pond floor.
- `js/look.js` the painted shading in GLSL, plus a JS twin of every function so a computer
  without a GPU can render the same look.
- `js/main.js` three.js: ShaderMaterials, bloom, a final grade, pointer/keys/buttons as the
  gesture sensor. Saves koi in localStorage under `koi-pond-3d-v1`.
- `tools/render-still.mjs` CPU render of a frame:
  `node prototype/three/tools/render-still.mjs out.png day 14 2 2`
- `tools/export-sprites.mjs` slices the koi for the ESP32-S3 (below).

## ESP32-S3

The chip can't run three.js, so the computer renders sprite pieces once and the chip keeps the
simulation and lays the pieces along each koi's spine every frame:

    node prototype/three/tools/export-sprites.mjs

writes `esp32/koi_assets.bin` (pixel data for PSRAM), `esp32/koi_assets.h` (sizes, pivots,
offsets), `esp32/manifest.json`, every sprite as PNG, and `esp32/chip-preview.png`: a pond
frame put together from the sprites alone, the way the chip would draw it.

Per koi: head + 3 body slices, 5 tail swish frames, one pectoral fin (mirrored for the other
side), a shared shadow cut into the same 4 slices. Plus day and night water, two tileable
caustic layers to scroll, lily pads, a glow dot for motes. About 60 KB per variety and
1.2 MB in all at the biggest koi size; the chip scales pieces down for smaller koi.

Draw order: water, shadows (keep the darkest where slices overlap), per koi deepest first:
tail frame, body3, body2, body1, head, fins; caustic tiles added on top; pads last.

Known limits on the chip: lighting is baked into each piece, so the highlight turns with the
koi; there is no bloom; each variety has one spot pattern (export more seeds for more).
