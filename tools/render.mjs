// Renders a still of the pond without a browser: runs the real prototype code,
// then rasterizes its recorded flat shapes (polygons, circles, strokes) to a PNG.
// It also counts the shapes per frame, a rough guide to the ESP32 drawing cost.
// Usage: node tools/render.mjs out.png [seconds=14] [scale=2] [time=day] [season=summer] [index.html]
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { loadPond } from './load-pond.mjs';

const [out = 'pond.png', secs = '14', scaleArg = '2', time = 'day', season = 'summer', html] = process.argv.slice(2);
const W = 480, H = 320, SC = +scaleArg, SS = 3, RW = W * SC * SS, RH = H * SC * SS, k = SC * SS;
const fish = ['kohaku', 'sanke', 'showa', 'yamabuki', 'tancho', 'kohaku'].map((v, i) => ({ id: i + 1, v, seed: 4242 + i * 17, name: 'K' + i, growth: [.3, .15, .2, .05, .4, .1][i] }));
const P = await loadPond({ seed: 3, fish, set: { time, season }, html });
for (let n = 0; n < +secs * 60; n++) P.tick(1 / 60);

const buf = new Float32Array(RW * RH * 3);
const mask = new Uint8Array(RW * RH);
let shapes = 0;

function spanFill(y, x0, x1, bb) { x0 = Math.max(Math.ceil(x0 - .5), 0); x1 = Math.min(Math.floor(x1 - .5), RW - 1); if (x1 < x0) return; const o = y * RW; mask.fill(1, o + x0, o + x1 + 1); bb[0] = Math.min(bb[0], x0); bb[2] = Math.max(bb[2], x1); bb[1] = Math.min(bb[1], y); bb[3] = Math.max(bb[3], y); }
function polyFill(pts, bb) { // even-odd scanline, pts in render pixels
  const n = pts.length / 2; if (n < 3) return;
  let y0 = 1e9, y1 = -1e9; for (let i = 1; i < pts.length; i += 2) { y0 = Math.min(y0, pts[i]); y1 = Math.max(y1, pts[i]); }
  y0 = Math.max(0, Math.ceil(y0 - .5)); y1 = Math.min(RH - 1, Math.floor(y1 - .5));
  const xs = [];
  for (let y = y0; y <= y1; y++) {
    const sy = y + .5; xs.length = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) { const ax = pts[2 * i], ay = pts[2 * i + 1], bx = pts[2 * j], by = pts[2 * j + 1]; if ((ay > sy) !== (by > sy)) xs.push(ax + (sy - ay) / (by - ay) * (bx - ax)); }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) spanFill(y, xs[i], xs[i + 1], bb);
  }
}
function ellFill(cx, cy, rx, ry, bb) { const y0 = Math.max(0, Math.ceil(cy - ry - .5)), y1 = Math.min(RH - 1, Math.floor(cy + ry - .5)); for (let y = y0; y <= y1; y++) { const dy = (y + .5 - cy) / ry; if (Math.abs(dy) > 1) continue; const dx = rx * Math.sqrt(1 - dy * dy); spanFill(y, cx - dx, cx + dx, bb); } }
function ellPts(s) { const pts = [], m = 48; for (let i = 0; i < m; i++) { const a = i / m * Math.PI * 2; pts.push(s.x + Math.cos(a) * s.rx, s.y + Math.sin(a) * s.ry); } return pts; }
function strokePts(pts, closed, w, bb) {
  const n = pts.length / 2, r = w / 2;
  const seg = (ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1, nx = -dy / l * r, ny = dx / l * r; polyFill([ax + nx, ay + ny, bx + nx, by + ny, bx - nx, by - ny, ax - nx, ay - ny], bb); };
  for (let i = 0; i + 1 < n; i++) seg(pts[2 * i], pts[2 * i + 1], pts[2 * i + 2], pts[2 * i + 3]);
  if (closed && n > 2) seg(pts[2 * n - 2], pts[2 * n - 1], pts[0], pts[1]);
  if (r * 2 > 1.5) for (let i = 0; i < n; i++) ellFill(pts[2 * i], pts[2 * i + 1], r, r, bb);
}
const T = s => s.t === 'ellipse' ? { ...s, x: s.x * k, y: s.y * k, rx: s.rx * k, ry: s.ry * k } : { ...s, pts: s.pts.map(v => v * k) };

for (const g of P.stage.children) {
  const add = g.blendMode === 'add';
  for (const op of g.ops) {
    if (!op.shapes.length || op.alpha <= 0) continue;
    shapes += op.shapes.length;
    const bb = [RW, RH, -1, -1];
    for (const s0 of op.shapes) {
      const s = T(s0);
      if (op.kind === 'fill') s.t === 'ellipse' ? ellFill(s.x, s.y, s.rx, s.ry, bb) : polyFill(s.pts, bb);
      else strokePts(s.t === 'ellipse' ? ellPts(s) : s.pts, s.t === 'ellipse' || s.closed, Math.max(op.width * k, 1), bb);
    }
    if (bb[2] < 0) continue;
    const cr = (op.color >> 16 & 255) / 255, cg = (op.color >> 8 & 255) / 255, cb = (op.color & 255) / 255, a = Math.min(1, op.alpha);
    for (let y = bb[1]; y <= bb[3]; y++) for (let x = bb[0]; x <= bb[2]; x++) {
      const i = y * RW + x; if (!mask[i]) continue; mask[i] = 0; const p = i * 3;
      if (add) { buf[p] += cr * a; buf[p + 1] += cg * a; buf[p + 2] += cb * a; }
      else { buf[p] += (cr - buf[p]) * a; buf[p + 1] += (cg - buf[p + 1]) * a; buf[p + 2] += (cb - buf[p + 2]) * a; }
    }
  }
}

// downsample and write PNG
const OW = W * SC, OH = H * SC, raw = Buffer.alloc((OW * 3 + 1) * OH);
for (let y = 0; y < OH; y++) { raw[y * (OW * 3 + 1)] = 0; for (let x = 0; x < OW; x++) for (let c = 0; c < 3; c++) { let s = 0; for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) s += buf[((y * SS + j) * RW + x * SS + i) * 3 + c]; raw[y * (OW * 3 + 1) + 1 + x * 3 + c] = Math.round(Math.min(1, s / (SS * SS)) * 255); } }
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1; return c; });
const crc = b => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ c >>> 8; return (c ^ -1) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(OW, 0); ihdr.writeUInt32BE(OH, 4); ihdr[8] = 8; ihdr[9] = 2;
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
const perLayer = P.stage.children.map(g => g.ops.reduce((s, o) => s + o.shapes.length, 0));
console.log(`${out}: ${OW}x${OH}, ${shapes} shapes drawn (per layer: ${perLayer.join(' ')})`);
