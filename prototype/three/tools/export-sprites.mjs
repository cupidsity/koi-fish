// Slices the 3D koi into sprite pieces the ESP32-S3 can lay along each koi's spine.
// The chip keeps the PixiJS/three.js simulation (16-point spine, swim wave) and, per frame,
// draws for every koi: shadow pieces, tail (1 of 5 swish frames), body pieces tail-first,
// pectoral fins (one sprite, mirrored), then lily pads over everything.
//
// Writes to <outDir> (default prototype/three/esp32/):
//   koi_assets.bin   all pixel data          koi_assets.h  offsets, sizes, pivots (C)
//   manifest.json    the same as JSON        png/          every sprite as PNG, to look at
//   chip-preview.png a pond frame put together only from these sprites, as the chip would
//   sheet.png        contact sheet: pieces per variety + the chip preview
// Usage: node prototype/three/tools/export-sprites.mjs [outDir] [sheetPath]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { V, N, W, H, createPond, rng, spine, clamp, lerp } from '../js/sim.js';
import { makeKoiMeshes, buildKoi, buildPad, BOTTOM, SHADOW_OFF, T0, TSPAN } from '../js/geom.js';
import * as L from '../js/look.js';
import { makeTarget, fillAll, drawMesh, resolve, writePNG } from './raster.mjs';
import { composeChipFrame, toImage, makeCanvas, blit } from './chip-preview.mjs';

const outDir = process.argv[2] || new URL('../esp32/', import.meta.url).pathname;
const sheetPath = process.argv[3] || join(outDir, 'sheet.png');
mkdirSync(join(outDir, 'png'), { recursive: true });

const SS = 3;                        // supersampling for every sprite
const REF = { len: 86, size: 1.33 }; // the biggest a koi gets; the chip scales down from here
const DEPTH = -12;
const PIECES = [['head', 0, .3], ['body1', .3, .52], ['body2', .52, .76], ['body3', .76, 1]];
const SWISH = [-1, -.5, 0, .5, 1];
const SEEDS = { kohaku: 4242, sanke: 4259, showa: 4276, chagoi: 77, yamabuki: 4293, asagi: 5, tancho: 4310, platinum: 9 };
const ENV = L.makeEnv({ time: 0, day: 1, rip: [], wave: [], spark: [] }); ENV.ck = 0; // caustics are a separate chip layer

const sprites = []; // { name, fmt: 'rgb565a8' | 'rgb565' | 'a8', w, h, px, py, data(Uint8 RGBA), meta }
const add = (name, fmt, img, px, py, meta = {}) => { sprites.push({ name, fmt, w: img.w, h: img.h, px, py, data: img.data, meta }); writePNG(join(outDir, 'png', name + '.png'), img, true); };

function straightSpine(phase) {
  const Ls = REF.len * REF.size / (N - 1), wmax = REF.len * REF.size * .115, P = [];
  for (let i = 0; i < N; i++) P.push({ x: 300 - i * Ls, y: 200, fx: 1, fy: 0, nx: 0, ny: 1, w: wmax });
  return { P, Ls };
}
function crop(img, pivot) { // trim empty rows/cols, keep the pivot in sprite pixels
  let x0 = img.w, y0 = img.h, x1 = -1, y1 = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (img.data[(y * img.w + x) * 4 + 3] > 2) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 < 0) return { img: { w: 1, h: 1, data: new Uint8Array(4) }, px: 0, py: 0 };
  const w = x1 - x0 + 1, h = y1 - y0 + 1, data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) data.set(img.data.subarray(((y + y0) * img.w + x0) * 4, ((y + y0) * img.w + x0 + w) * 4), y * w * 4);
  return { img: { w, h, data }, px: pivot[0] - x0, py: pivot[1] - y0 };
}
const VIEW = { x0: 100, y0: 110, w: 250, h: 180 };
function renderKoiPart(f, look, phase, what) {
  const { P, Ls } = straightSpine(phase), K = makeKoiMeshes();
  buildKoi(K, { len: REF.len, size: REF.size, depth: DEPTH, phase }, P);
  const T = makeTarget(VIEW, SS, true);
  const xs = s => P[0].x - (T0 + s * TSPAN) * Ls;
  if (what.body) { const [a, b] = what.body, xa = xs(a) + (a === 0 ? 50 : 0), xb = xs(b) - 2.5; // 2.5 px overlap under the next piece forward
    drawMesh(T, K.body, (Q, n, uv, ex) => L.shadeKoi(ENV, look, Q, n, uv[0], uv[1], ex[0]), { clip: Q => Q[0] > xa || Q[0] < xb }); }
  if (what.fin !== undefined) { const per = (7) * (10) * 2; drawMesh(T, K.fins, (Q, n, uv, ex) => L.shadeFin(ENV, look, Q, uv[0], uv[1], ex[0]), { blend: 'alpha', depthTest: false, skip: t => Math.floor(t / per) !== what.fin }); }
  const img = resolve(T, SS);
  return { img, P, Ls, xs, K };
}
const toPix = (x, y) => [(x - VIEW.x0), (y - VIEW.y0)];

/* ---------- koi pieces per variety ---------- */
const varieties = Object.keys(V);
for (const v of varieties) {
  const fake = { v: V[v], rec: { seed: SEEDS[v] }, spots: V[v].make(rng(SEEDS[v])) };
  const look = L.koiLook(fake);
  for (const [nm, a, b] of PIECES) {
    const r = renderKoiPart(fake, look, 0, { body: [a, b] }), piv = toPix(r.xs(a), 200), c = crop(r.img, piv);
    add(`${v}_${nm}`, 'rgb565a8', c.img, c.px, c.py, { koi: v, s0: a, s1: b, len: +(r.xs(a) - r.xs(b)).toFixed(2) });
  }
  // pectoral fin at rest (left side; mirror it for the right)
  { const ph = 0, sP = .27, r = renderKoiPart(fake, look, ph, { fin: 0 }), root = [r.K.fins.pos[0], r.K.fins.pos[1]];
    const c = crop(r.img, toPix(root[0], root[1])); add(`${v}_fin`, 'rgb565a8', c.img, c.px, c.py, { koi: v, s: sP, mirror: true }); }
  // tail in 5 swish frames
  SWISH.forEach((sw, i) => { const ph = 4.6 + Math.asin(sw), r = renderKoiPart(fake, look, ph, { fin: 2 }), t = r.P[N - 1];
    const c = crop(r.img, toPix(t.x, t.y)); add(`${v}_tail${i}`, 'rgb565a8', c.img, c.px, c.py, { koi: v, swish: sw }); });
  console.log('koi', v);
}

/* ---------- shared shadow pieces (same outline for every koi): A8, softened ---------- */
{
  const { P, Ls } = straightSpine(0), K = makeKoiMeshes(); buildKoi(K, { len: REF.len, size: REF.size, depth: DEPTH, phase: 4.6 }, P);
  const T = makeTarget(VIEW, SS, true), sh = K.shadow, dx = SHADOW_OFF[0] * (DEPTH - BOTTOM), dy = SHADOW_OFF[1] * (DEPTH - BOTTOM);
  drawMesh(T, sh, (Q, n, uv) => [uv[0], uv[0], uv[0], uv[0]], { blend: 'alpha', depthTest: false });
  const img = resolve(T, SS), t = P[N - 1], c = crop(img, toPix(P[0].x + dx, P[0].y + dy));
  for (let i = 0; i < c.img.w * c.img.h; i++) c.img.data[i * 4] = c.img.data[i * 4 + 1] = c.img.data[i * 4 + 2] = 255;
  add('koi_shadow', 'a8', c.img, c.px, c.py, { note: 'whole straight koi shadow; the chip bends it in 4 slices like the body', len: +(Ls * TSPAN).toFixed(2) });
}

/* ---------- pond: water backgrounds (pad shadows baked in), caustic tiles, pads ---------- */
const pond = createPond({ random: rng(3), state: { adopted: 0, eaten: 0, fish: [], set: { time: 'day' } } });
for (const [tag, day] of [['day', 1], ['night', 0]]) {
  const E = L.makeEnv({ time: 0, day, rip: [], wave: [], spark: [] }), T = makeTarget({ x0: 0, y0: 0, w: W, h: H }, 2);
  E.wck = 0; // caustics come from the scrolling tiles on the chip
  fillAll(T, BOTTOM, (x, y) => L.water(E, x, y));
  for (const p of pond.pads) drawMesh(T, buildPad(p).shadow, (Q, n, uv) => L.shadowRGB(E, Q[0], Q[1], uv[0]), { blend: 'min', depthTest: false });
  add(`water_${tag}`, 'rgb565', resolve(T, 2, (c, u, v) => L.grade(c, u, v, day)), 0, 0, { note: 'full screen, vignette and grade baked in' });
}
for (const [i, t] of [[0, 0], [1, 2.1]].map(([i, t]) => [i, t])) { // tileable caustic light, 210 px period
  const T = makeTarget({ x0: 0, y0: 0, w: 210, h: 210 }, 1, true);
  fillAll(T, 0, (x, y) => { const c = Math.min(1, L.caustic(x / 210, y / 210, t * 3) / 1.2); return [c, c, c]; });
  const img = resolve(T, 1); for (let k = 0; k < img.w * img.h; k++) { img.data[k * 4 + 3] = img.data[k * 4]; img.data[k * 4] = img.data[k * 4 + 1] = img.data[k * 4 + 2] = 255; }
  add(`caustic${i}`, 'a8', img, 0, 0, { note: 'tileable 210x210; add both, scrolling in different directions, at ~20% strength' });
}
pond.pads.forEach((p, i) => {
  const M = buildPad({ ...p, bob: 0 }), T = makeTarget({ x0: p.x - p.r - 4, y0: p.y - p.r - 4, w: 2 * p.r + 8, h: 2 * p.r + 8 }, SS, true);
  drawMesh(T, M.pad, (Q, n, uv, ex) => L.shadePad(ENV, Q, n, uv[0], uv[1], ex[0]));
  if (M.lotus) drawMesh(T, M.lotus, (Q, n, uv, ex) => L.shadePetal(ENV, n, uv[0], uv[1], ex[0]));
  add(`pad${i}`, 'rgb565a8', resolve(T, SS), p.r + 4, p.r + 4, { x: p.x, y: p.y });
});
{ const T = makeTarget({ x0: 0, y0: 0, w: 16, h: 16 }, 1, true); fillAll(T, 0, (x, y) => { const d = Math.hypot(x - 8, y - 8), g = Math.exp(-d * d / 4) * .9 + Math.exp(-d * d / 24) * .35; return [g, g, g]; });
  const img = resolve(T, 1); for (let k = 0; k < 256; k++) { img.data[k * 4 + 3] = img.data[k * 4]; img.data[k * 4] = img.data[k * 4 + 1] = img.data[k * 4 + 2] = 255; } add('mote', 'a8', img, 8, 8, { note: 'drifting light motes and fireflies' }); }

/* ---------- pack ---------- */
const rgb565 = (r, g, b) => ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
const chunks = []; let off = 0;
for (const s of sprites) {
  const n = s.w * s.h, bpp = s.fmt === 'rgb565a8' ? 3 : s.fmt === 'rgb565' ? 2 : 1, buf = Buffer.alloc(n * bpp);
  for (let i = 0; i < n; i++) { const r = s.data[i * 4], g = s.data[i * 4 + 1], b = s.data[i * 4 + 2], a = s.data[i * 4 + 3];
    if (s.fmt === 'a8') buf[i] = a; else buf.writeUInt16LE(rgb565(r, g, b), i * 2);
    if (s.fmt === 'rgb565a8') buf[n * 2 + i] = a; }
  s.offset = off; s.bytes = buf.length; off += buf.length; chunks.push(buf);
}
writeFileSync(join(outDir, 'koi_assets.bin'), Buffer.concat(chunks));
const man = { ref: { ...REF, depth: DEPTH, note: 'pieces are drawn at the biggest koi size; scale by (len*size)/(86*1.33)' }, formats: { rgb565a8: 'w*h RGB565 little-endian, then w*h alpha bytes', rgb565: 'w*h RGB565 little-endian', a8: 'w*h alpha bytes' },
  order: 'per koi: shadow (offset by SHADOW_OFF * (depth - BOTTOM)), tail frame, body3, body2, body1, head, both fins (one mirrored); pads last', SHADOW_OFF, BOTTOM,
  sprites: sprites.map(({ name, fmt, w, h, px, py, offset, bytes, meta }) => ({ name, fmt, w, h, px: +px.toFixed(2), py: +py.toFixed(2), offset, bytes, ...meta })) , totalBytes: off };
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(man, null, 1));
writeFileSync(join(outDir, 'koi_assets.h'), `// Generated by prototype/three/tools/export-sprites.mjs. Pixel data: koi_assets.bin (${off} bytes), load into PSRAM.
#pragma once
#include <stdint.h>
enum KoiFmt { KOI_RGB565A8 = 0, KOI_RGB565 = 1, KOI_A8 = 2 };
struct KoiSprite { const char* name; uint8_t fmt; uint16_t w, h; float px, py; uint32_t offset, bytes; };
static const float KOI_SHADOW_OFF[2] = { ${SHADOW_OFF.map(v => v.toFixed(4) + 'f').join(', ')} };
static const float KOI_BOTTOM = ${BOTTOM}.0f;
static const KoiSprite KOI_SPRITES[] = {
${man.sprites.map(s => `  { "${s.name}", ${s.fmt === 'rgb565a8' ? 'KOI_RGB565A8' : s.fmt === 'rgb565' ? 'KOI_RGB565' : 'KOI_A8'}, ${s.w}, ${s.h}, ${s.px}f, ${s.py}f, ${s.offset}u, ${s.bytes}u },`).join('\n')}
};
static const int KOI_SPRITE_COUNT = ${sprites.length};
`);
console.log(`${sprites.length} sprites, ${(off / 1024).toFixed(0)} KB total`);

/* ---------- chip preview: the same pond frame as the three.js day still, from sprites only ---------- */
const byName = Object.fromEntries(sprites.map(s => [s.name, s]));
const fish = ['kohaku', 'sanke', 'showa', 'yamabuki', 'tancho', 'kohaku'].map((v, i) => ({ id: i + 1, v, seed: 4242 + i * 17, name: 'K' + i, growth: [.3, .15, .2, .05, .4, .1][i] }));
const P2 = createPond({ random: rng(3), state: { adopted: 0, eaten: 0, fish, set: { time: 'day' } } });
for (let n = 0; n < 14 * 60; n++) P2.step(1 / 60);
const chip = toImage(composeChipFrame(byName, P2, 2));
writePNG(join(outDir, 'chip-preview.png'), chip, false);

/* ---------- contact sheet: pieces per variety (left), chip frame (right) ---------- */
const SW = 1660, SH = 700, sheet = makeCanvas(SW, SH, 1);
for (let i = 0; i < SW * SH; i++) { sheet.rgb[i * 3] = .063; sheet.rgb[i * 3 + 1] = .157; sheet.rgb[i * 3 + 2] = .169; }
varieties.forEach((v, r) => {
  const cy = 46 + r * 84; let x = 24;
  const row = [`${v}_tail2`, `${v}_body3`, `${v}_body2`, `${v}_body1`, `${v}_head`, `${v}_fin`, `${v}_tail0`, `${v}_tail1`, `${v}_tail3`, `${v}_tail4`];
  row.forEach((nm, i) => { const s = byName[nm]; if (i === 5 || i === 6) x += 18; blit(sheet, s, 0, s.h / 2, x, cy, 0, 1); x += s.w + 8; });
});
for (let y = 0; y < chip.h; y++) for (let x = 0; x < chip.w; x++) { const q = ((y + 30) * SW + x + 680) * 3, o = (y * chip.w + x) * 4; for (let c = 0; c < 3; c++) sheet.rgb[q + c] = chip.data[o + c] / 255; }
writePNG(sheetPath, toImage(sheet), false);
console.log('chip preview and sheet written');
export { sprites, man };
