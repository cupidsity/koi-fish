// A small CPU rasterizer for the three.js pond: same meshes (geom.js), same shading (look.js JS twins),
// same camera. Used for stills (no GPU or browser needed) and for the ESP32 sprite export.
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { W, H } from '../js/sim.js';

import { D } from '../js/camera.js';

// view: { x0, y0, w, h } region of pond space to render, S pixels per pond unit, ortho for sprites
export function makeTarget(view, S, ortho = false) {
  const RW = Math.round(view.w * S), RH = Math.round(view.h * S);
  return { view, S, ortho, RW, RH, rgba: new Float32Array(RW * RH * 4), z: new Float32Array(RW * RH).fill(-1e9) };
}
function proj(T, x, y, h) {
  const k = T.ortho ? 1 : D / (D - h), cx = W / 2, cy = H / 2;
  return [((cx + (x - cx) * k) - T.view.x0) * T.S, ((cy + (y - cy) * k) - T.view.y0) * T.S, h];
}
// the pond point at height h seen through a pixel
export function unproj(T, px, py, h) {
  const k = T.ortho ? 1 : D / (D - h), cx = W / 2, cy = H / 2, X = px / T.S + T.view.x0, Y = py / T.S + T.view.y0;
  return [cx + (X - cx) / k, cy + (Y - cy) / k];
}

// fill every pixel: fn(x, y) -> [r,g,b] at height h, opaque or added
export function fillAll(T, h, fn, mode = 'set') {
  const { RW, RH, rgba } = T;
  for (let py = 0; py < RH; py++) for (let px = 0; px < RW; px++) {
    const [x, y] = unproj(T, px + .5, py + .5, h), c = fn(x, y), o = (py * RW + px) * 4;
    if (mode === 'set') { rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2]; rgba[o + 3] = 1; }
    else { rgba[o] += c[0] * rgba[o + 3]; rgba[o + 1] += c[1] * rgba[o + 3]; rgba[o + 2] += c[2] * rgba[o + 3]; }
  }
}

// m: mesh from geom.js; shade(P, n, uv, ex) -> [r,g,b] or [r,g,b,a]
// opts: { blend: 'opaque' | 'alpha', depthTest, depthWrite, skip(triIndex)->bool, clip(P)->bool }
export function drawMesh(T, m, shade, opts = {}) {
  const { RW, RH, rgba, z } = T, blend = opts.blend || 'opaque', dt = opts.depthTest ?? true, dw = opts.depthWrite ?? blend === 'opaque';
  const nv = m.count, sp = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) { const p = proj(T, m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]); sp[i * 3] = p[0]; sp[i * 3 + 1] = p[1]; sp[i * 3 + 2] = p[2]; }
  const idx = m.idx, P = [0, 0, 0], n = [0, 0, 0], uv = [0, 0], ex = [0, 0];
  for (let t = 0; t < idx.length; t += 3) {
    if (opts.skip && opts.skip(t / 3)) continue;
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const ax = sp[a * 3], ay = sp[a * 3 + 1], bx = sp[b * 3], by = sp[b * 3 + 1], cx = sp[c * 3], cy = sp[c * 3 + 1];
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (Math.abs(area) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(RW - 1, Math.ceil(Math.max(ax, bx, cx)));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(RH - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
      const qx = px + .5, qy = py + .5;
      let w0 = ((bx - qx) * (cy - qy) - (by - qy) * (cx - qx)) / area, w1 = ((cx - qx) * (ay - qy) - (cy - qy) * (ax - qx)) / area, w2 = 1 - w0 - w1;
      if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
      const o = py * RW + px, dep = w0 * sp[a * 3 + 2] + w1 * sp[b * 3 + 2] + w2 * sp[c * 3 + 2];
      if (dt && dep < z[o]) continue;
      for (let k = 0; k < 3; k++) { P[k] = w0 * m.pos[a * 3 + k] + w1 * m.pos[b * 3 + k] + w2 * m.pos[c * 3 + k]; n[k] = w0 * m.nrm[a * 3 + k] + w1 * m.nrm[b * 3 + k] + w2 * m.nrm[c * 3 + k]; }
      if (opts.clip && opts.clip(P)) continue;
      const nl = Math.hypot(n[0], n[1], n[2]) || 1; n[0] /= nl; n[1] /= nl; n[2] /= nl;
      for (let k = 0; k < 2; k++) { uv[k] = w0 * m.uv[a * 2 + k] + w1 * m.uv[b * 2 + k] + w2 * m.uv[c * 2 + k]; ex[k] = w0 * m.ex[a * 2 + k] + w1 * m.ex[b * 2 + k] + w2 * m.ex[c * 2 + k]; }
      const col = shade(P, n, uv, ex), al = col.length > 3 ? col[3] : 1, q = o * 4;
      if (blend === 'min') { rgba[q] = Math.min(rgba[q], col[0]); rgba[q + 1] = Math.min(rgba[q + 1], col[1]); rgba[q + 2] = Math.min(rgba[q + 2], col[2]); }
      else if (blend === 'opaque') { rgba[q] = col[0]; rgba[q + 1] = col[1]; rgba[q + 2] = col[2]; rgba[q + 3] = 1; }
      else { rgba[q] = col[0] * al + rgba[q] * (1 - al); rgba[q + 1] = col[1] * al + rgba[q + 1] * (1 - al); rgba[q + 2] = col[2] * al + rgba[q + 2] * (1 - al); rgba[q + 3] = al + rgba[q + 3] * (1 - al); }
      if (dw) z[o] = dep;
    }
  }
}

// soft glow on the brightest light, like three's UnrealBloomPass
export function bloom(T, threshold = .8, strength = .55, radius = 6) {
  const { RW, RH, rgba } = T, r = Math.max(1, Math.round(radius * T.S)), br = new Float32Array(RW * RH * 3);
  for (let i = 0; i < RW * RH; i++) for (let c = 0; c < 3; c++) br[i * 3 + c] = Math.max(0, rgba[i * 4 + c] - threshold);
  const tmp = new Float32Array(br.length);
  const box = (src, dst, horiz) => {
    const len = horiz ? RW : RH, lines = horiz ? RH : RW;
    for (let l = 0; l < lines; l++) for (let c = 0; c < 3; c++) {
      let acc = 0; const at = i => (horiz ? (l * RW + i) : (i * RW + l)) * 3 + c;
      for (let i = -r; i <= r; i++) acc += src[at(Math.min(len - 1, Math.max(0, i)))];
      for (let i = 0; i < len; i++) { dst[at(i)] = acc / (2 * r + 1); acc += src[at(Math.min(len - 1, i + r + 1))] - src[at(Math.max(0, i - r))]; }
    }
  };
  for (let p = 0; p < 3; p++) { box(br, tmp, true); box(tmp, br, false); }
  for (let i = 0; i < RW * RH; i++) for (let c = 0; c < 3; c++) rgba[i * 4 + c] += br[i * 3 + c] * strength;
}

// downsample by `ss` and return 8-bit RGBA (straight alpha); post(c, u, v) grades opaque pixels
export function resolve(T, ss, post) {
  const OW = Math.floor(T.RW / ss), OH = Math.floor(T.RH / ss), out = new Uint8Array(OW * OH * 4);
  for (let y = 0; y < OH; y++) for (let x = 0; x < OW; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) { const q = ((y * ss + j) * T.RW + x * ss + i) * 4; r += T.rgba[q]; g += T.rgba[q + 1]; b += T.rgba[q + 2]; a += T.rgba[q + 3]; }
    const n = ss * ss; let c = [r / n, g / n, b / n]; a /= n;
    if (a > 0 && a < 1) c = c.map(v => v / a); // un-premultiply edges of sprites
    if (post) c = post(c, (x + .5) / OW, (y + .5) / OH);
    const o = (y * OW + x) * 4; for (let k = 0; k < 3; k++) out[o + k] = Math.round(Math.min(1, Math.max(0, c[k])) * 255); out[o + 3] = Math.round(Math.min(1, a) * 255);
  }
  return { w: OW, h: OH, data: out };
}

const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1; return c; });
const crc = b => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ c >>> 8; return (c ^ -1) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
export function writePNG(path, img, alpha = true) {
  const ch = alpha ? 4 : 3, raw = Buffer.alloc((img.w * ch + 1) * img.h);
  for (let y = 0; y < img.h; y++) { raw[y * (img.w * ch + 1)] = 0; for (let x = 0; x < img.w; x++) for (let c = 0; c < ch; c++) raw[y * (img.w * ch + 1) + 1 + x * ch + c] = img.data[(y * img.w + x) * 4 + c]; }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(img.w, 0); ihdr.writeUInt32BE(img.h, 4); ihdr[8] = 8; ihdr[9] = alpha ? 6 : 2;
  writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}
