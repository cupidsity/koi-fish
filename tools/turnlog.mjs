// Per-behavior turn log: runs the real pond code through a scripted set of gestures
// and reports how fast each behavior turns the koi.
// Usage: node tools/turnlog.mjs [path/to/index.html]
import { loadPond } from './load-pond.mjs';

const html = process.argv[2];
const VARS = ['kohaku', 'sanke', 'showa', 'yamabuki', 'chagoi', 'asagi', 'tancho', 'platinum', 'kohaku', 'showa'];
const DT = 1 / 60, WIN = 3, R2D = 180 / Math.PI;
// [time in s, gesture]
const SCRIPT = [[6, 'left'], [12, 'up'], [18, 'feed'], [30, 'splash'], [36, 'slow'], [46, 'rapid'], [60, 'down'], [66, 'right'], [72, 'splash'], [76, 'feed'], [90, 'rapid'], [100, 'splash']];
const END = 110;
const ang = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

const modes = {}, worst = { deg: 0 };
let worstRadius = { r: 1e9 };
for (let seed = 1; seed <= 6; seed++) {
  for (const count of [4, 10]) {
    const fish = VARS.slice(0, count).map((v, i) => ({ id: i + 1, v, seed: 1000 * seed + i, name: 'K' + i, growth: (i % 4) * .15 }));
    const P = await loadPond({ seed, fish, html });
    const { K } = P;
    const hist = K.fish.map(f => ({ prev: f.h, buf: [] }));
    let si = 0;
    for (let n = 0; n * DT < END; n++) {
      while (si < SCRIPT.length && P.t >= SCRIPT[si][0]) K.gesture(SCRIPT[si++][1]);
      P.tick(DT);
      K.fish.forEach((f, i) => {
        const h = hist[i], d = Math.abs(ang(f.h, h.prev)); h.prev = f.h;
        const m = (modes[f.mode] ??= { time: 0, turn: 0, peak: 0, buf: [], tight: 1e9 });
        m.time += DT; m.turn += d;
        h.buf.push({ d, mode: f.mode, sp: f.sp });
        if (h.buf.length > WIN / DT) h.buf.shift();
        // peak turn rate over 0.5 s, and the tightest circle swum over 0.5 s
        const last = h.buf.slice(-30);
        if (last.length === 30 && last.every(b => b.mode === f.mode)) {
          const w = last.reduce((s, b) => s + b.d, 0) / .5, sp = last.reduce((s, b) => s + b.sp, 0) / 30;
          m.peak = Math.max(m.peak, w);
          if (w > .35) { const r = sp / w; m.tight = Math.min(m.tight, r); if (r < worstRadius.r) worstRadius = { r, mode: f.mode, seed, count }; }
        }
        if (h.buf.length >= WIN / DT) {
          const tot = h.buf.reduce((s, b) => s + b.d, 0) * R2D;
          if (tot > worst.deg) { const mix = {}; for (const b of h.buf) mix[b.mode] = (mix[b.mode] || 0) + b.d * R2D; worst.deg = tot; worst.seed = seed; worst.count = count; worst.t = P.t; worst.mix = mix; }
        }
      });
    }
  }
}
console.log('behavior   time(s)  avg°/s  peak°/s(0.5s)  tightest circle radius (px)');
for (const [k, m] of Object.entries(modes).sort((a, b) => b[1].peak - a[1].peak))
  console.log(k.padEnd(10), m.time.toFixed(0).padStart(7), (m.turn / m.time * R2D).toFixed(0).padStart(7), (m.peak * R2D).toFixed(0).padStart(13), (m.tight > 1e8 ? '-' : m.tight.toFixed(0)).padStart(14));
console.log(`\nworst 3 s: ${worst.deg.toFixed(0)}° (seed ${worst.seed}, ${worst.count} koi, t=${worst.t.toFixed(1)}s)`, Object.fromEntries(Object.entries(worst.mix).map(([k, v]) => [k, Math.round(v)])));
console.log(`tightest circle overall: ${worstRadius.r.toFixed(1)} px in ${worstRadius.mode}`);
