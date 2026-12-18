// Puts a pond frame together from the exported sprites only, the way the ESP32-S3 would:
// rotate-and-scale blits along each koi's spine, alpha shadows, two scrolling caustic tiles,
// lily pads on top, a few glowing motes. No 3D at all, so it shows what the chip can reach.
import { N, W, H, spine } from '../js/sim.js';
import { spineAt, T0, TSPAN, prof, SHADOW_OFF, BOTTOM } from '../js/geom.js';

// dst: { w, h, S (px per pond unit), rgb: Float32Array }
export function makeCanvas(w, h, S = 1) { return { w, h, S, rgb: new Float32Array(w * h * 3), mask: new Float32Array(w * h) }; }
function sample(spr, u, v) { // bilinear, premultiplied, returns [r,g,b,a] 0..1
  const x0 = Math.floor(u - .5), y0 = Math.floor(v - .5), fx = u - .5 - x0, fy = v - .5 - y0, out = [0, 0, 0, 0];
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    const x = x0 + i, y = y0 + j; if (x < 0 || y < 0 || x >= spr.w || y >= spr.h) continue;
    const wgt = (i ? fx : 1 - fx) * (j ? fy : 1 - fy), o = (y * spr.w + x) * 4, a = spr.data[o + 3] / 255;
    out[0] += spr.data[o] / 255 * a * wgt; out[1] += spr.data[o + 1] / 255 * a * wgt; out[2] += spr.data[o + 2] / 255 * a * wgt; out[3] += a * wgt;
  }
  return out;
}
// place sprite point (pu,pv) at pond point (X,Y), rotated by ang, scaled; opts: mirror, u0/u1 clip, mode 'over'|'shadow'|'add', k, tint
export function blit(dst, spr, pu, pv, X, Y, ang, scale, o = {}) {
  const c = Math.cos(ang), s = Math.sin(ang), m = o.mirror ? -1 : 1, mode = o.mode || 'over', k = o.k ?? 1;
  const corners = [[0, 0], [spr.w, 0], [0, spr.h], [spr.w, spr.h]].map(([u, v]) => { const lx = (u - pu) * scale, ly = (v - pv) * scale * m; return [X + lx * c - ly * s, Y + lx * s + ly * c]; });
  const xs = corners.map(p => p[0]), ys = corners.map(p => p[1]);
  const x0 = Math.max(0, Math.floor(Math.min(...xs) * dst.S)), x1 = Math.min(dst.w - 1, Math.ceil(Math.max(...xs) * dst.S));
  const y0 = Math.max(0, Math.floor(Math.min(...ys) * dst.S)), y1 = Math.min(dst.h - 1, Math.ceil(Math.max(...ys) * dst.S));
  for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
    const dx = (px + .5) / dst.S - X, dy = (py + .5) / dst.S - Y, lx = (dx * c + dy * s) / scale, ly = (-dx * s + dy * c) / scale * m, u = pu + lx, v = pv + ly;
    if (u < 0 || v < 0 || u > spr.w || v > spr.h) continue;
    if (o.u0 !== undefined && (u < o.u0 || u > o.u1)) continue;
    const t = sample(spr, u, v); if (t[3] <= 0) continue;
    const q = (py * dst.w + px) * 3;
    if (mode === 'over') for (let i = 0; i < 3; i++) dst.rgb[q + i] = t[i] * k + dst.rgb[q + i] * (1 - t[3] * k);
    else if (mode === 'mask') { const p = py * dst.w + px; dst.mask[p] = Math.max(dst.mask[p], t[3] * k); } // keep the darkest, so slices never stack
    else for (let i = 0; i < 3; i++) dst.rgb[q + i] += o.tint[i] * t[3] * k;
  }
}

export function composeChipFrame(byName, pond, S = 2) {
  const dst = makeCanvas(W * S, H * S, S), bg = byName.water_day, t = pond.now;
  for (let y = 0; y < dst.h; y++) for (let x = 0; x < dst.w; x++) { const o = (Math.floor(y / S) * bg.w + Math.floor(x / S)) * 4, q = (y * dst.w + x) * 3; for (let i = 0; i < 3; i++) dst.rgb[q + i] = bg.data[o + i] / 255; }
  const REFL = 86 * 1.33, RLs = REFL / 15;
  const fishes = [...pond.fish].sort((a, b) => a.depth - b.depth);
  const PIECES = [['body3', .76, 1], ['body2', .52, .76], ['body1', .3, .52], ['head', 0, .3]];
  // shadows: the shared shadow sprite in 4 bent slices
  const sh = byName.koi_shadow;
  for (const f of fishes) {
    const sz = pond.sizeOf(f), sc = f.len * sz / REFL, P = spine(f, pond.sizeOf), Ls = f.len * sz / (N - 1), dh = f.depth - BOTTOM;
    const ox = SHADOW_OFF[0] * dh, oy = SHADOW_OFF[1] * dh;
    for (const [, a, b] of PIECES) {
      const A = spineAt(P, T0 + a * TSPAN, Ls), B = spineAt(P, T0 + b * TSPAN, Ls), ang = Math.atan2(A.y - B.y, A.x - B.x);
      const uA = sh.px - (T0 + a * TSPAN) * RLs, uB = b === 1 ? -1e9 : sh.px - (T0 + b * TSPAN) * RLs;
      blit(dst, sh, uA, sh.py, A.x + ox, A.y + oy, ang, sc, { mode: 'mask', k: .55, u0: uB - 1, u1: uA + (a === 0 ? 1e9 : 0) });
    }
  }
  for (let p = 0; p < dst.w * dst.h; p++) { const a = dst.mask[p]; if (a > 0) for (let i = 0; i < 3; i++) dst.rgb[p * 3 + i] = dst.rgb[p * 3 + i] * (1 - a) + [.02, .13, .22][i] * a; }
  for (const f of fishes) {
    const v = f.rec.v, sz = pond.sizeOf(f), sc = f.len * sz / REFL, P = spine(f, pond.sizeOf), Ls = f.len * sz / (N - 1);
    // tail frame nearest the current swish
    const sw = Math.sin(f.phase - 4.6), fi = Math.round((sw + 1) * 2), tl = P[N - 1];
    blit(dst, byName[`${v}_tail${fi}`], byName[`${v}_tail${fi}`].px, byName[`${v}_tail${fi}`].py, tl.x, tl.y, Math.atan2(tl.fy, tl.fx), sc);
    for (const [nm, a, b] of PIECES) {
      const spr = byName[`${v}_${nm}`], A = spineAt(P, T0 + a * TSPAN, Ls), B = spineAt(P, T0 + b * TSPAN, Ls);
      blit(dst, spr, spr.px, spr.py, A.x, A.y, Math.atan2(A.y - B.y, A.x - B.x), sc);
    }
    const fin = byName[`${v}_fin`], CP = spineAt(P, T0 + .27 * TSPAN, Ls), wP = prof(.27) * f.len * sz * .152, flap = Math.sin(f.phase * .5) * .22, head = Math.atan2(P[3].fy, P[3].fx);
    for (const side of [1, -1]) blit(dst, fin, fin.px, fin.py, CP.x - CP.fy * side * wP * .72, CP.y + CP.fx * side * wP * .72, head + side * flap, sc, { mirror: side < 0 });
  }
  // caustic light: two tiles scrolling apart
  const c0 = byName.caustic0, c1 = byName.caustic1;
  for (let y = 0; y < dst.h; y++) for (let x = 0; x < dst.w; x++) {
    const X = x / S, Y = y / S, a = c0.data[((((Math.floor(Y + t * 2)) % 210 + 210) % 210) * 210 + (((Math.floor(X + t * 3)) % 210 + 210) % 210)) * 4 + 3] / 255;
    const b = c1.data[((((Math.floor(Y - t * 1.5)) % 210 + 210) % 210) * 210 + (((Math.floor(X - t * 2)) % 210 + 210) % 210)) * 4 + 3] / 255;
    const k = Math.min(a, b) * .5 + a * b * .5, q = (y * dst.w + x) * 3; dst.rgb[q] += .85 * k * .35; dst.rgb[q + 1] += k * .35; dst.rgb[q + 2] += .93 * k * .35;
  }
  pond.pads.forEach((p, i) => { const s = byName['pad' + i]; blit(dst, s, s.px, s.py, p.x, p.y, 0, 1); });
  const mote = byName.mote;
  const hr = n => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
  for (let i = 0; i < 18; i++) { const x = (hr(i) * W + t * 4) % W, y = hr(i + 40) * H; blit(dst, mote, 8, 8, x, y, 0, .6 + (i % 3) * .3, { mode: 'add', tint: [1, .97, .88], k: .45 }); }
  return dst;
}

export function toImage(dst) { const data = new Uint8Array(dst.w * dst.h * 4); for (let i = 0; i < dst.w * dst.h; i++) { for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(Math.min(1, Math.max(0, dst.rgb[i * 3 + c])) * 255); data[i * 4 + 3] = 255; } return { w: dst.w, h: dst.h, data }; }
