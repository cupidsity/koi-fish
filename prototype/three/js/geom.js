// Geometry for the 3D pond, rebuilt every frame from the simulation.
// Positions are in pond space: x right, y down (screen pixels), h up toward the viewer.
// Every mesh is { pos, nrm, uv, ex, idx, count }; the browser copies these into three.js
// BufferGeometry and the still renderer rasterizes them directly, so both draw the same shapes.
import { N, TAU, clamp, lerp } from './sim.js';

export const BOTTOM = -42;                 // depth of the bright pond floor the light lands on
export const LIGHT = norm3([-0.45, -0.55, 0.7]); // sun from the upper left, as in the reference
export const SHADOW_OFF = [-LIGHT[0] / LIGHT[2], -LIGHT[1] / LIGHT[2]];

function norm3(v) { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
function mesh(nv, ni) { return { pos: new Float32Array(nv * 3), nrm: new Float32Array(nv * 3), uv: new Float32Array(nv * 2), ex: new Float32Array(nv * 2), idx: new Uint16Array(ni), count: nv }; }
function put(m, i, x, y, h, nx, ny, nh, u, v, e0 = 0, e1 = 0) { m.pos[i * 3] = x; m.pos[i * 3 + 1] = y; m.pos[i * 3 + 2] = h; m.nrm[i * 3] = nx; m.nrm[i * 3 + 1] = ny; m.nrm[i * 3 + 2] = nh; m.uv[i * 2] = u; m.uv[i * 2 + 1] = v; m.ex[i * 2] = e0; m.ex[i * 2 + 1] = e1; }
function grid(m, base, ib, nr, na, wrap = false) { // quads between a (nr x na) vertex grid
  let k = ib; const cols = wrap ? na : na - 1;
  for (let i = 0; i < nr - 1; i++) for (let j = 0; j < cols; j++) {
    const a = base + i * na + j, b = base + i * na + (j + 1) % na, c = a + na, d = b + na;
    m.idx[k++] = a; m.idx[k++] = c; m.idx[k++] = b; m.idx[k++] = b; m.idx[k++] = c; m.idx[k++] = d;
  }
  return k;
}

/* ---------- koi body ---------- */
export const RINGS = 34, SEGS = 18, T0 = -0.9, TSPAN = 15 + 0.9;
// top-view half-width along the body, s = 0 nose .. 1 tail root
export function prof(s) {
  if (s < .22) { const x = (.22 - s) / .22; return Math.sqrt(Math.max(0, 1 - x * x)); }
  return 1 - .87 * Math.pow((s - .22) / .78, 1.25);
}
const hRatio = s => .78 - .26 * s;

export function spineAt(P, t, Ls) {
  if (t <= 0) { const p = P[0]; return { x: p.x + p.fx * -t * Ls, y: p.y + p.fy * -t * Ls, fx: p.fx, fy: p.fy }; }
  const i = Math.min(N - 2, Math.floor(t)), u = clamp(t - i, 0, 1), a = P[i], b = P[i + 1];
  let fx = lerp(a.fx, b.fx, u), fy = lerp(a.fy, b.fy, u); const l = Math.hypot(fx, fy) || 1;
  return { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), fx: fx / l, fy: fy / l };
}

// fish: { len, size, depth, phase }, P: spine(); returns body, fins and shadow meshes
export function makeKoiMeshes() {
  return {
    body: mesh(RINGS * SEGS, (RINGS - 1) * SEGS * 6),
    fins: mesh(3 * FR * FA, 3 * (FR - 1) * (FA - 1) * 6),
    shadow: mesh(SH_ROWS * 5, (SH_ROWS - 1) * 4 * 6),
  };
}
const FR = 8, FA = 11, SH_ROWS = 26;

export function buildKoi(K, f, P, opt = {}) {
  const sz = f.size, Ls = f.len * sz / (N - 1), bodyLen = TSPAN * Ls, wmax = f.len * sz * .152, hc = f.depth;
  const parts = opt.parts || { body: 1, pect: 1, tail: 1 };
  const B = K.body; let v = 0;
  for (let i = 0; i < RINGS; i++) {
    const s = i / (RINGS - 1), C = spineAt(P, T0 + s * TSPAN, Ls), nlx = -C.fy, nly = C.fx;
    const w = Math.max(.02, prof(s) * wmax), hh = w * hRatio(s);
    const e = .01, slopeW = (prof(Math.min(1, s + e)) - prof(Math.max(0, s - e))) / (2 * e) * wmax / bodyLen;
    for (let j = 0; j < SEGS; j++) {
      const th = TAU * j / SEGS, c = Math.cos(th), sn = Math.sin(th);
      let rx = nlx * c / w, ry = nly * c / w, rh = sn / hh; const rl = Math.hypot(rx, ry, rh); rx /= rl; ry /= rl; rh /= rl;
      const slope = clamp(slopeW * (c * c + hRatio(s) * sn * sn), -4, 4);
      let nx = rx + C.fx * slope, ny = ry + C.fy * slope, nh = rh; const nl = Math.hypot(nx, ny, nh); nx /= nl; ny /= nl; nh /= nl;
      put(B, v++, C.x + nlx * w * c, C.y + nly * w * c, hc + hh * sn, nx, ny, nh, s, c, sn, 0);
    }
  }
  if (!K.bodyIdx) { grid(B, 0, 0, RINGS, SEGS, true); K.bodyIdx = 1; }
  if (!parts.body) B.hide = 1;

  // fins: two pectorals and the tail, long and soft like the painted koi
  const F = K.fins; v = 0; let k = 0;
  const ph = f.phase, head = Math.atan2(P[3].fy, P[3].fx);
  const sP = .27, CP = spineAt(P, T0 + sP * TSPAN, Ls), wP = prof(sP) * wmax;
  for (const side of [1, -1]) {
    const flap = Math.sin(ph * .5) * .22, base = head + side * (Math.PI * .7 + flap), Lf = f.len * sz * .31;
    const rx0 = CP.x + -CP.fy * side * wP * .72, ry0 = CP.y + CP.fx * side * wP * .72, rh0 = hc - wP * .18;
    for (let ir = 0; ir < FR; ir++) for (let ia = 0; ia < FA; ia++) {
      const r = ir / (FR - 1), a = ia / (FA - 1), edge = 1 - .34 * Math.pow(2 * a - 1, 2);
      const ang = base + (a - .5) * 1.25 * (.22 + .78 * r) * side + Math.sin(ph * .8 - r * 2.6) * .2 * r * side, rr = r * edge * Lf;
      put(F, v++, rx0 + Math.cos(ang) * rr, ry0 + Math.sin(ang) * rr, rh0 - r * r * 2.2, 0, 0, 1, r, a, 0, side);
    }
  }
  { const t = P[N - 1], back = Math.atan2(-t.fy, -t.fx) + Math.sin(ph - 4.6) * .3, TL = f.len * sz * .5;
    for (let ir = 0; ir < FR; ir++) for (let ia = 0; ia < FA; ia++) {
      const r = ir / (FR - 1), a = ia / (FA - 1), q = Math.abs(2 * a - 1);
      const edge = .6 + .4 * Math.pow(q, .8) - .12 * Math.pow(q, 6);
      const ang = back + (a - .5) * 1.5 * (.2 + .8 * r) + Math.sin(ph * 1.1 - r * 3.2) * .34 * r, rr = r * edge * TL;
      put(F, v++, t.x + Math.cos(ang) * rr, t.y + Math.sin(ang) * rr, hc - r * 1.4, 0, 0, 1, r, a, 1, 0);
    } }
  if (!K.finIdx) { for (let p = 0; p < 3; p++) k = grid(F, p * FR * FA, k, FR, FA); K.finIdx = 1; }
  F.partMask = [parts.pect ? 1 : 0, parts.pect ? 1 : 0, parts.tail ? 1 : 0];

  // soft shadow on the pond floor: a strip with a feathered edge, shifted away from the sun
  const S = K.shadow; v = 0; const dh = hc - BOTTOM, ox = SHADOW_OFF[0] * dh, oy = SHADOW_OFF[1] * dh, feather = 3 + dh * .08;
  const t = P[N - 1], back = Math.atan2(-t.fy, -t.fx) + Math.sin(ph - 4.6) * .3, TL = f.len * sz * .5;
  for (let i = 0; i < SH_ROWS; i++) {
    let cx, cy, nx, ny, w, al = 1;
    if (i < 20) { const s = i / 19, C = spineAt(P, T0 + s * TSPAN, Ls); cx = C.x; cy = C.y; nx = -C.fy; ny = C.fx; w = prof(s) * wmax; }
    else { const r = (i - 19) / 6; cx = t.x + Math.cos(back) * r * TL * .8; cy = t.y + Math.sin(back) * r * TL * .8; nx = -Math.sin(back); ny = Math.cos(back); w = r * TL * .42 + prof(1) * wmax; al = .55 * (1 - r * .5); }
    const cols = [[-w - feather, 0], [-w * .55, al], [0, al], [w * .55, al], [w + feather, 0]];
    for (const [o, a] of cols) put(S, v++, cx + nx * o + ox, cy + ny * o + oy, BOTTOM + .3, 0, 0, 1, a, 0);
  }
  if (!K.shIdx) { grid(S, 0, 0, SH_ROWS, 5); K.shIdx = 1; }
  return K;
}

/* ---------- lily pads, lotus and their shadows ---------- */
const PR = 8, PA = 56;
export function buildPad(p, M) {
  M ??= { pad: mesh(1 + PR * PA, (PA - 1) * 3 + (PR - 1) * (PA - 1) * 6), shadow: mesh(1 + 2 * 40, 40 * 3 + 40 * 6), lotus: p.lotus ? mesh(LOTUS_V, LOTUS_I) : null };
  const m = M.pad, a0 = p.a + .3, span = TAU - .6, bob = p.bob || 0, hP = .8 + bob;
  put(m, 0, p.x, p.y, hP + .4, 0, 0, 1, 0, .5, p.seed, 0);
  let v = 1;
  for (let k = 1; k <= PR; k++) {
    const rr = k / PR;
    for (let j = 0; j < PA; j++) {
      const t = j / (PA - 1), ang = a0 + span * t, wav = 1 + .012 * Math.sin(ang * 5 + p.seed * 3) * rr * rr;
      const R = p.r * rr * wav, h = hP + .4 * (1 - rr) + 1.6 * Math.pow(rr, 7), slope = 1.6 * 7 * Math.pow(rr, 6) / p.r;
      const ca = Math.cos(ang), sa = Math.sin(ang), nl = Math.hypot(slope, 1);
      put(m, v++, p.x + ca * R, p.y + sa * R, h, -ca * slope / nl, -sa * slope / nl, 1 / nl, rr, t, p.seed, 0);
    }
  }
  if (!M.padIdx) {
    let k = 0; for (let j = 0; j < PA - 1; j++) { m.idx[k++] = 0; m.idx[k++] = 1 + j; m.idx[k++] = 2 + j; }
    grid(m, 1, k, PR, PA); M.padIdx = 1;
  }
  // shadow
  const S = M.shadow, dh = hP - BOTTOM, ox = SHADOW_OFF[0] * dh, oy = SHADOW_OFF[1] * dh;
  put(S, 0, p.x + ox, p.y + oy, BOTTOM + .2, 0, 0, 1, 1, 0);
  for (let j = 0; j < 40; j++) { const ang = TAU * j / 40, c = Math.cos(ang), s = Math.sin(ang);
    put(S, 1 + j, p.x + ox + c * p.r * .9, p.y + oy + s * p.r * .9, BOTTOM + .2, 0, 0, 1, 1, 0);
    put(S, 41 + j, p.x + ox + c * (p.r + 9), p.y + oy + s * (p.r + 9), BOTTOM + .2, 0, 0, 1, 0, 0); }
  if (!M.shIdx) { let k = 0; for (let j = 0; j < 40; j++) { const a = 1 + j, b = 1 + (j + 1) % 40; S.idx[k++] = 0; S.idx[k++] = a; S.idx[k++] = b; S.idx[k++] = a; S.idx[k++] = 40 + a; S.idx[k++] = b; S.idx[k++] = b; S.idx[k++] = 40 + a; S.idx[k++] = 40 + b; } M.shIdx = 1; }
  if (M.lotus) buildLotus(p, M.lotus, hP);
  return M;
}

// a lotus: 9 outer petals, 7 inner, a small golden heart
const LR = 5, LA = 5, RINGS_L = [[9, .9, .55, 0], [7, .7, 1.0, 1], [6, .28, 1.35, 2]];
const LOTUS_V = (9 + 7 + 6) * LR * LA, LOTUS_I = (9 + 7 + 6) * (LR - 1) * (LA - 1) * 6;
function buildLotus(p, m, hP) {
  const sc = p.r / 34, cx = p.x + Math.cos(p.a + Math.PI) * p.r * .34, cy = p.y + Math.sin(p.a + Math.PI) * p.r * .34;
  let v = 0, k = 0;
  for (const [n, lenF, elev, kind] of RINGS_L) {
    const L = 19 * lenF * sc, el = elev;
    for (let q = 0; q < n; q++) {
      const phi = TAU * q / n + kind * .4 + p.seed, dx = Math.cos(phi), dy = Math.sin(phi), sx = -dy, sy = dx, base = v;
      for (let ir = 0; ir < LR; ir++) for (let ia = 0; ia < LA; ia++) {
        const r = ir / (LR - 1), a = ia / (LA - 1) * 2 - 1, wdt = L * .42 * Math.pow(Math.sin(Math.PI * Math.min(.98, r * .92 + .04)), .8);
        const e = el + r * r * .5, out = r * L * Math.cos(e), up = r * L * Math.sin(e), cup = a * a * wdt * .35;
        const nx = -dx * Math.sin(e), ny = -dy * Math.sin(e), nh = Math.cos(e);
        put(m, v++, cx + dx * (out - cup * Math.sin(e)) + sx * a * wdt, cy + dy * (out - cup * Math.sin(e)) + sy * a * wdt, hP + 1 + up + cup * Math.cos(e), nx, ny, nh, r, (a + 1) / 2, kind, 0);
      }
      if (!m.done) k = grid(m, base, k, LR, LA);
    }
  }
  m.done = 1;
}

/* ---------- a feed pellet ---------- */
export function pelletMesh(x, y, r = 2.4, m) {
  const NR = 6, NA = 10; m ??= mesh(NR * NA, (NR - 1) * NA * 6);
  let v = 0; for (let i = 0; i < NR; i++) { const th = Math.PI / 2 * i / (NR - 1); for (let j = 0; j < NA; j++) { const ph = TAU * j / NA, c = Math.cos(th), s = Math.sin(th); put(m, v++, x + Math.cos(ph) * c * r, y + Math.sin(ph) * c * r, .6 + s * r * .7, Math.cos(ph) * c, Math.sin(ph) * c, s, 0, 0, 0, 0); } }
  if (!m.done) { grid(m, 0, 0, NR, NA, true); m.done = 1; }
  return m;
}
