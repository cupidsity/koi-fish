// Turns the simulation into this frame's meshes and uniforms. Shared by the browser (main.js)
// and the still renderer (tools/render-still.mjs).
import { spine } from './sim.js';
import { makeKoiMeshes, buildKoi, buildPad, pelletMesh } from './geom.js';
import { koiLook, MAX_RIP, MAX_WAVE, MAX_SPARK } from './look.js';

export function createSceneData() { return { koi: new Map(), pads: new Map(), pellets: [] }; }

export function updateSceneData(SD, pond) {
  const koi = [];
  for (const f of pond.fish) {
    let e = SD.koi.get(f.rec.id);
    if (!e) { e = { K: makeKoiMeshes(), look: koiLook(f) }; SD.koi.set(f.rec.id, e); }
    const P = spine(f, pond.sizeOf);
    buildKoi(e.K, { len: f.len, size: pond.sizeOf(f), depth: f.depth, phase: f.phase }, P);
    e.f = f; koi.push(e);
  }
  koi.sort((a, b) => a.f.depth - b.f.depth); // deepest first, so translucent fins layer right
  const pads = pond.pads.map(p => { const M = buildPad(p, SD.pads.get(p)); SD.pads.set(p, M); return M; });
  const live = pond.pellets.filter(p => p.born <= pond.now);
  while (SD.pellets.length < live.length) SD.pellets.push(null);
  const pellets = live.map((p, i) => (SD.pellets[i] = pelletMesh(p.x, p.y, 2.4, SD.pellets[i] || undefined)));
  const env = {
    time: pond.now, day: pond.dayAmount(),
    rip: pond.ripples.slice(-MAX_RIP).map(r => [r.x, r.y, r.r, r.a * (1 - r.r / r.max)]),
    wave: pond.waves.slice(-MAX_WAVE).map(w => [w.dx, w.dy, w.pos, Math.max(0, w.life)]),
    spark: pond.sparks.slice(-MAX_SPARK).map(s => [s.x, s.y, Math.max(0, s.life)]),
  };
  return { koi, pads, pellets, env };
}
