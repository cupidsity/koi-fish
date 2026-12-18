// Renders a still of the three.js pond on the CPU (no browser or GPU needed).
// Usage: node prototype/three/tools/render-still.mjs out.png [time=day|dusk|night] [seconds=14] [scale=2] [ss=2] [gesture]
import { createPond, rng, W, H } from '../js/sim.js';
import { createSceneData, updateSceneData } from '../js/scene.js';
import * as L from '../js/look.js';
import { makeTarget, fillAll, drawMesh, bloom, resolve, writePNG } from './raster.mjs';

const [out = 'pond.png', time = 'day', secs = '14', scale = '2', ssArg = '2', gest = ''] = process.argv.slice(2);
const SC = +scale, SS = +ssArg;
const fish = ['kohaku', 'sanke', 'showa', 'yamabuki', 'tancho', 'kohaku'].map((v, i) => ({ id: i + 1, v, seed: 4242 + i * 17, name: 'K' + i, growth: [.3, .15, .2, .05, .4, .1][i] }));
const pond = createPond({ random: rng(3), state: { adopted: 0, eaten: 0, fish, set: { time } } });
const total = +secs * 60;
for (let n = 0; n < total; n++) { if (gest && n === total - 50) pond.gesture(gest); pond.step(1 / 60); }

const t0 = Date.now();
const SD = createSceneData(), F = updateSceneData(SD, pond), E = L.makeEnv(F.env);
const T = makeTarget({ x0: 0, y0: 0, w: W, h: H }, SC * SS);
fillAll(T, L.BOTTOM, (x, y) => L.water(E, x, y));
const shadowShade = (P, n, uv) => L.shadowRGB(E, P[0], P[1], uv[0]);
for (const M of F.pads) drawMesh(T, M.shadow, shadowShade, { blend: 'min', depthTest: false });
for (const k of F.koi) drawMesh(T, k.K.shadow, shadowShade, { blend: 'min', depthTest: false });
for (const k of F.koi) drawMesh(T, k.K.body, (P, n, uv, ex) => L.shadeKoi(E, k.look, P, n, uv[0], uv[1], ex[0]));
for (const k of F.koi) drawMesh(T, k.K.fins, (P, n, uv, ex) => L.shadeFin(E, k.look, P, uv[0], uv[1], ex[0]), { blend: 'alpha' });
for (const m of F.pellets) drawMesh(T, m, (P, n) => L.shadePellet(E, n));
for (const M of F.pads) { drawMesh(T, M.pad, (P, n, uv, ex) => L.shadePad(E, P, n, uv[0], uv[1], ex[0])); if (M.lotus) drawMesh(T, M.lotus, (P, n, uv, ex) => L.shadePetal(E, n, uv[0], uv[1], ex[0])); }
fillAll(T, 2, (x, y) => L.overlay(E, x, y), 'add');
bloom(T, .8, .55, 6);
const img = resolve(T, SS, (c, u, v) => L.grade(c, u, v, E.day));
writePNG(out, img, false);
console.log(`${out}: ${img.w}x${img.h}, day=${E.day}, ${F.koi.length} koi, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
