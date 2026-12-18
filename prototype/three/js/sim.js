// Koi pond simulation, ported from prototype/index.html (PixiJS) with no drawing in it.
// Coordinates are screen pixels of the 480 x 320 device: x right, y down.
// Heights (h) point up toward the viewer: the water surface is h = 0, koi swim around h = -12.
export const W = 480, H = 320, TAU = Math.PI * 2, N = 16;
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
export function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; };

/* ---------- varieties ---------- */
// Colours are [r,g,b] 0..1, tuned toward the painted reference: warm cream, orange-red, soft ink.
const hex = c => [(c >> 16 & 255) / 255, (c >> 8 & 255) / 255, (c & 255) / 255];
export const RED = hex(0xee5a2c), WHITE = hex(0xfbf3e6), BLACK = hex(0x25232a);
// spots use the PixiJS prototype's spine index units (0..15); look.js maps them onto the 3D body
function blots(r, col, n, h0, h1, maxSpan = .35) { const out = []; for (let k = 0; k < n; k++) { const span = 1.5 + r() * maxSpan * 14, i0 = r() * (12 - span); out.push({ i0, i1: i0 + span, c: (r() - .5) * .7, hw: lerp(h0, h1, r()), col }); } return out; }
export const V = {
  kohaku: { name: 'Kohaku', rar: 0, base: WHITE, fin: hex(0xfffaf2), root: hex(0xf6b089), make: r => blots(r, RED, 2 + (r() * 2 | 0), .6, .95) },
  sanke: { name: 'Sanke', rar: 0, base: WHITE, fin: hex(0xfffaf2), root: hex(0xf3c2a3), make: r => [...blots(r, RED, 2, .55, .9), ...blots(r, BLACK, 3 + (r() * 3 | 0), .15, .3, .18)] },
  showa: { name: 'Showa', rar: 0, base: BLACK, fin: hex(0xe9e2dc), root: hex(0x3a3236), make: r => [...blots(r, RED, 2 + (r() * 2 | 0), .5, .9), ...blots(r, WHITE, 2, .35, .6, .3)] },
  chagoi: { name: 'Chagoi', rar: 0, base: hex(0xb07a45), fin: hex(0xe2c29a), root: hex(0xb07a45), scale: .3, make: () => [] },
  yamabuki: { name: 'Yamabuki', rar: 0, base: hex(0xf3b52f), fin: hex(0xffe3a0), root: hex(0xf3b52f), metal: 1, make: () => [] },
  asagi: { name: 'Asagi', rar: 1, base: hex(0x7d9db5), fin: hex(0xf3a07f), root: hex(0xe7704f), scale: .45, make: () => [{ i0: 2, i1: 13, c: .86, hw: .16, col: hex(0xe7704f) }, { i0: 2, i1: 13, c: -.86, hw: .16, col: hex(0xe7704f) }, { i0: 0, i1: 2.2, c: 0, hw: .8, col: hex(0xd3dee6) }] },
  tancho: { name: 'Tancho', rar: 1, base: WHITE, fin: hex(0xfffaf2), root: hex(0xfffaf2), make: () => [{ i0: .4, i1: 2.4, c: 0, hw: .75, col: RED }] },
  platinum: { name: 'Platinum Ogon', rar: 2, base: hex(0xe9eef2), fin: hex(0xf7fafc), root: hex(0xe9eef2), metal: 1, make: () => [] },
};
export const NAMES = ['Mochi', 'Yuzu', 'Kumo', 'Hana', 'Sora', 'Tofu', 'Miso', 'Kiko', 'Natsu', 'Ume', 'Rin', 'Momo', 'Kai', 'Suki', 'Taro', 'Nori', 'Hoshi', 'Koko'];
const WPROF = [.62, .86, .97, 1, .99, .95, .89, .82, .74, .65, .55, .45, .36, .27, .19, .13];

// createPond({ random, state, save, onLog, onToast, clock })
export function createPond(opt = {}) {
  const random = opt.random || Math.random;
  const rnd = (a = 1, b) => b === undefined ? random() * a : a + random() * (b - a);
  const say = opt.onLog || (() => {}), toast = opt.onToast || (() => {}), save = opt.save || (() => {});
  const S = opt.state || { adopted: Date.now(), eaten: 0, fish: ['kohaku', 'sanke', 'showa', 'yamabuki'].map((v, i) => ({ id: i + 1, v, seed: (random() * 1e9) | 0, name: NAMES[i * 3 % NAMES.length], growth: 0 })), set: { time: 'auto' } };
  S.set ??= { time: 'auto' };

  const fish = [];
  const sizeOf = f => .78 + Math.min(.55, f.rec.growth);
  function spawnFish(rec, x, y) {
    const r = rng(rec.seed), v = V[rec.v] || V.kohaku;
    const f = { rec, v, spots: v.make(r), len: lerp(70, 86, r()), depth: lerp(-10, -15, r()), h: rnd(TAU), phase: rnd(TAU), sp: 0, base: lerp(22, 34, r()), cur: lerp(.3, 1, r()), shy: lerp(.3, 1, r()), vx: 0, vy: 0, wh: 0, n1: rnd(TAU), n2: rnd(TAU), seg: [], mode: 'wander', follow: null, region: null, flee: null, hide: null, w: 0 };
    x = x ?? rnd(80, W - 80); y = y ?? rnd(70, H - 70);
    f.wh = f.h; f.vx = Math.cos(f.h) * f.base * .5; f.vy = Math.sin(f.h) * f.base * .5;
    for (let i = 0; i < N; i++) f.seg.push({ x: x - Math.cos(f.h) * i * 4, y: y - Math.sin(f.h) * i * 4 });
    fish.push(f); return f;
  }
  S.fish.forEach(r => spawnFish(r));

  const pads = [{ x: 72, y: 68, r: 34, a: .6, seed: 1, lotus: 1 }, { x: 404, y: 250, r: 38, a: 2.4, seed: 2, lotus: 0 }, { x: 396, y: 60, r: 25, a: 4, seed: 3, lotus: 0 }, { x: 112, y: 262, r: 27, a: 1.2, seed: 4, lotus: 1 }, { x: 262, y: 300, r: 17, a: 5.2, seed: 5, lotus: 0 }];
  let ripples = [], waves = [], pellets = [], sparks = [], swipes = [], timers = [];
  let lure = null, hold = null, now = 0;
  const later = (fn, ms) => timers.push({ at: now + ms / 1000, fn });

  function dayAmount() {
    const m = S.set.time; if (m === 'day') return 1; if (m === 'night') return 0; if (m === 'dusk') return .45;
    const d = opt.clock ? opt.clock() : new Date(), h = d.getHours() + d.getMinutes() / 60;
    if (h >= 7 && h < 17) return 1; if (h >= 17 && h < 19.5) return 1 - (h - 17) / 2.5; if (h >= 5 && h < 7) return (h - 5) / 2; return 0;
  }

  /* ---------- gestures: what the firmware does with APDS9960 events ---------- */
  const DIRS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
  function gesture(g) {
    if (DIRS[g]) return swipe(g);
    if (g === 'feed') return startHold(true);
    if (g === 'splash') return splash();
    if (g === 'slow') { let k = 0; const seq = ['left', 'right', 'left']; const go = () => { swipe(seq[k++]); if (k < seq.length) later(go, 800); }; return go(); }
    if (g === 'rapid') { let k = 0; const go = () => { swipe(k % 2 ? 'right' : 'left'); if (++k < 5) later(go, 180); }; return go(); }
  }
  function swipe(dir) {
    const t = now; swipes = swipes.filter(s => t - s.t < 2.6); swipes.push({ dir, t });
    if (swipes.filter(s => t - s.t < 1.5).length >= 4) { swipes = []; return scare(); }
    const h = swipes.filter(s => s.dir === 'left' || s.dir === 'right');
    if (h.length >= 3) { const [a, b, c] = h.slice(-3), g1 = b.t - a.t, g2 = c.t - b.t; if (a.dir !== b.dir && b.dir !== c.dir && g1 > .45 && g2 > .45 && g1 < 2.2 && g2 < 2.2) { swipes = []; return curious(c.dir); } }
    if (lure && (dir === 'left' || dir === 'right')) { lure.tx = dir === 'left' ? 150 : 330; lure.until = now + 5; return say('Swipe ' + dir + ': the curious koi follow your hand'); }
    wave(dir);
  }
  function wave(dir) {
    const [dx, dy] = DIRS[dir], sp = 180;
    waves.push({ dx, dy, pos: dx ? (dx < 0 ? W + 10 : -10) : (dy < 0 ? H + 10 : -10), sp, life: 1 });
    for (const f of fish) { const p = f.seg[0]; const dist = dx ? (dx < 0 ? W - p.x : p.x) : (dy < 0 ? H - p.y : p.y); const t0 = now + dist / sp;
      if (dx) f.follow = { dx, dy, t0, t1: t0 + 2.4 }; else f.region = { y0: dy < 0 ? 30 : H - 110, y1: dy < 0 ? 110 : H - 30, t0, t1: t0 + 5 }; }
    say(`Swipe ${dir}: a ripple rolls ${dir}${dx ? ' and the koi ride it' : ', koi head to the ' + (dy < 0 ? 'top' : 'bottom')}`);
  }
  function startHold(auto) { if (hold) return; hold = { t0: now, auto }; }
  function endHold() { if (hold && !hold.auto) hold = null; }
  function feed() {
    const cx = rnd(170, 310), cy = rnd(120, 200);
    for (let i = 0; i < 6; i++) { const x = cx + rnd(-34, 34), y = cy + rnd(-22, 22); pellets.push({ x, y, vx: rnd(-3, 3), vy: rnd(-3, 3), born: now + i * .08 }); later(() => ripple(x, y, 10, .5), i * 80); }
    say('Hand held near: food drops in and the koi come to eat');
  }
  function splash(x = rnd(190, 290), y = rnd(130, 190)) {
    ripple(x, y, 70, 1, 2.4); ripple(x, y, 40, .8, 2.4);
    for (let i = 0; i < 16; i++) { const a = rnd(TAU), s = rnd(30, 90); sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1 }); }
    for (const f of fish) { const p = f.seg[0]; if (Math.hypot(p.x - x, p.y - y) < 150) f.flee = { x, y, t1: now + 1.2 + f.shy * .6 }; }
    say('Hand dipped in and out: splash, nearby koi dart away');
  }
  function scare() {
    for (let i = 0; i < 3; i++) { const x = rnd(100, 380), y = rnd(80, 240); ripple(x, y, 110, 1, 2.2); ripple(x, y, 70, .8, 2.2); }
    for (const f of fish) { const p = f.seg[0]; let best = pads[0], bd = 1e9; for (const pd of pads) { const d = Math.hypot(pd.x - p.x, pd.y - p.y); if (d < bd) { bd = d; best = pd; } } f.hide = { pad: best, t1: now + 5 + f.shy * 3 }; f.follow = f.region = null; }
    lure = null; say('Rapid swipes: big waves, the koi hide under the lily pads');
  }
  function curious(dir) { lure = { x: dir === 'left' ? 150 : 330, y: rnd(130, 190), tx: dir === 'left' ? 150 : 330, until: now + 6 }; say('Slow back-and-forth: the koi get curious and follow your hand'); }
  function ripple(x, y, max, a = .8, sp = 1.6) { ripples.push({ x, y, r: 2, max, a, sp: max * sp / 2 }); }

  /* ---------- simulation ---------- */
  function step(dt) {
    now += dt;
    for (const t of timers) if (t.fn && t.at <= now) { const f = t.fn; t.fn = null; f(); }
    timers = timers.filter(t => t.fn);
    if (hold && now - hold.t0 >= 2) { hold = null; feed(); }
    if (lure) { lure.x = lerp(lure.x, lure.tx, dt * 2); if (now > lure.until) lure = null; }
    const night = 1 - dayAmount();
    for (const f of fish) moveFish(f, dt, night);
    pellets = pellets.filter(p => !p.gone && now - p.born < 40);
    for (const p of pellets) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= .99; p.vy *= .99; }
    for (const r of ripples) r.r += r.sp * dt; ripples = ripples.filter(r => r.r < r.max);
    for (const w of waves) { w.pos += (w.dx || w.dy) * w.sp * dt; w.life -= dt * .45; } waves = waves.filter(w => w.life > 0);
    for (const s of sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= .97; s.vy *= .97; s.life -= dt * 1.6; } sparks = sparks.filter(s => s.life > 0);
    for (const p of pads) { p.bob = Math.sin(now * .6 + p.seed * 2) * .5; }
  }

  function moveFish(f, dt, night) {
    const s = sizeOf(f), hd = f.seg[0];
    let want = f.base * (1 - night * .4), force = 26, maxTurn = 1.1, tgt = null, arrive = 60, mode = 'wander', dir = null;
    f.wh += (Math.sin(now * .31 + f.n1) * .5 + Math.sin(now * .13 + f.n2) * .5) * dt * .6;
    dir = [Math.cos(f.wh), Math.sin(f.wh)];
    const ch = Math.cos(f.h), sh = Math.sin(f.h);
    if (f.hide && now < f.hide.t1) { const p = f.hide.pad; mode = 'hide'; force = 60; maxTurn = 1.3;
      if (Math.hypot(p.x - hd.x, p.y - hd.y) < p.r * .95) f.hidden = true;
      if (f.hidden) { dir = [ch, sh]; want = 3; maxTurn = .3; } else { tgt = { x: p.x, y: p.y }; want = 60; arrive = p.r * 1.6; } }
    else { f.hide = null; f.hidden = false;
      if (f.flee && now < f.flee.t1) { const k = Math.hypot(hd.x - f.flee.x, hd.y - f.flee.y) || 1; let ax = (hd.x - f.flee.x) / k, ay = (hd.y - f.flee.y) / k;
        if (ax * ch + ay * sh < 0) { const px = -sh, py = ch, side = px * ax + py * ay >= 0 ? 1 : -1; ax = px * side; ay = py * side; }
        dir = [ax, ay]; want = 95; force = 110; maxTurn = 1.7; mode = 'flee'; }
      else { f.flee = null;
        let best = null, bc = 1e9; for (const p of pellets) { if (p.born > now || p.gone) continue; const dx = p.x - hd.x, dy = p.y - hd.y, d = Math.hypot(dx, dy); if (d > 240) continue; const c = d * (1.7 - .7 * (dx * ch + dy * sh) / (d || 1)); if (c < bc) { bc = c; best = p; } }
        const bd = best ? Math.hypot(best.x - hd.x, best.y - hd.y) : 1e9;
        if (best) { tgt = best; want = lerp(40, 50, f.cur); force = 50; maxTurn = 1.2; arrive = 45; mode = 'food'; if (bd < 8 * s + 3) { best.gone = 1; eat(f, best); } }
        else if (lure && f.cur > .35) { tgt = { x: lure.x + Math.sin(now * .4 + f.n1) * 30, y: lure.y + Math.sin(now * .33 + f.n2) * 20 }; want = 36; force = 40; arrive = 50; maxTurn = .9; mode = 'lure'; }
        else if (f.follow && now > f.follow.t0 && now < f.follow.t1) { dir = [f.follow.dx, f.follow.dy]; want = f.base * 1.8; force = 60; maxTurn = 1; mode = 'ride'; }
        else if (f.region && now > f.region.t0 && now < f.region.t1) { if (!f.rt || Math.hypot(f.rt.x - hd.x, f.rt.y - hd.y) < 25 || f.rt.y < f.region.y0 - 1 || f.rt.y > f.region.y1 + 1) f.rt = { x: rnd(60, W - 60), y: rnd(f.region.y0, f.region.y1) }; tgt = f.rt; want = f.base * 1.5; force = 45; arrive = 30; mode = 'region'; }
      } }
    if (f.follow && now > f.follow.t1) f.follow = null; if (f.region && now > f.region.t1) f.region = null;
    if (tgt) { const dx = tgt.x - hd.x, dy = tgt.y - hd.y, d = Math.hypot(dx, dy) || 1; dir = [dx / d, dy / d];
      if (d < arrive) want *= Math.max(mode === 'hide' ? .04 : .15, d / arrive);
      if (mode !== 'flee' && mode !== 'ride') f.wh = Math.atan2(dir[1], dir[0]); }
    const ax = hd.x + f.vx * 1.6, ay = hd.y + f.vy * 1.6, m = 42;
    if (mode !== 'hide' && (ax < m || ax > W - m || ay < m || ay > H - m)) { const cx = W / 2 - hd.x, cy = H / 2 - hd.y, k = Math.hypot(cx, cy) || 1; dir = [dir[0] * .3 + cx / k, dir[1] * .3 + cy / k]; f.wh = Math.atan2(dir[1], dir[0]); }
    for (const o of fish) { if (o === f) continue; const p = o.seg[0], d = Math.hypot(p.x - hd.x, p.y - hd.y); if (d < 26 && d > 0) dir = [dir[0] + (hd.x - p.x) / d * .5, dir[1] + (hd.y - p.y) / d * .5]; }
    const want_h = Math.atan2(dir[1], dir[0]), off = angDiff(want_h, f.h), Rmin = Math.max(30, f.len * s * .6);
    const wcap = Math.min(maxTurn, .15 + f.sp / Rmin), wt = clamp(off * 1.6, -wcap, wcap);
    f.w += clamp(wt - f.w, -2.4 * dt, 2.4 * dt); f.h += f.w * dt;
    want *= 1 - .45 * clamp((Math.abs(off) - .6) / 1.8, 0, 1);
    f.sp = Math.max(0, f.sp + clamp(want - f.sp, -force * dt, force * dt));
    f.vx = Math.cos(f.h) * f.sp; f.vy = Math.sin(f.h) * f.sp;
    hd.x = clamp(hd.x + f.vx * dt, 4, W - 4); hd.y = clamp(hd.y + f.vy * dt, 4, H - 4);
    f.phase += dt * (1.8 + f.sp * .09);
    const Ls = f.len * s / (N - 1), MB = .2;
    for (let i = 1; i < N; i++) { const a = f.seg[i - 1], b = f.seg[i];
      const fwd = i === 1 ? f.h : Math.atan2(f.seg[i - 2].y - a.y, f.seg[i - 2].x - a.x);
      let back = Math.atan2(b.y - a.y, b.x - a.x); const ideal = fwd + Math.PI; back = ideal + clamp(angDiff(back, ideal), -MB, MB);
      b.x = a.x + Math.cos(back) * Ls; b.y = a.y + Math.sin(back) * Ls; }
    // hiding koi sink a little deeper under the pads
    const dz = f.hidden ? -17 : f.baseDepth ?? (f.baseDepth = f.depth);
    f.depth = lerp(f.depth, dz, Math.min(1, dt * 1.5));
    f.mode = mode;
  }
  function eat(f, p) {
    ripple(p.x, p.y, 12, .6, 1.4); f.rec.growth = Math.min(.55, f.rec.growth + .004); S.eaten++;
    if (S.eaten % 20 === 0 && S.fish.length < 10) newKoi(); save(S);
  }
  function newKoi() {
    const roll = random(), pool = Object.keys(V).filter(k => V[k].rar === (roll < .06 ? 2 : roll < .3 ? 1 : 0));
    const v = pool[rnd(pool.length) | 0], used = new Set(S.fish.map(f => f.name)), name = NAMES.find(n => !used.has(n)) || 'Koi ' + (S.fish.length + 1);
    const rec = { id: Date.now(), v, seed: (random() * 1e9) | 0, name, growth: 0 }; S.fish.push(rec);
    const f = spawnFish(rec, rnd(1) < .5 ? -20 : W + 20, rnd(60, H - 60)); f.h = f.seg[0].x < 0 ? 0 : Math.PI;
    toast(`A new koi joined the pond: ${name}, a ${V[v].name}${V[v].rar === 2 ? ' (legendary!)' : V[v].rar ? ' (rare!)' : ''}`);
  }

  return {
    S, fish, pads, sizeOf, dayAmount, step, gesture, swipe, splash, feed, scare, curious, startHold, endHold,
    get now() { return now; }, get ripples() { return ripples; }, get waves() { return waves; }, get pellets() { return pellets; }, get sparks() { return sparks; }, get hold() { return hold; }, get lure() { return lure; },
  };
}

// The spine with the swimming wave on it: 16 points with position, facing (fx,fy toward the head),
// side normal (nx,ny) and the 2D half-width the PixiJS version used.
export function spine(f, sizeOf) {
  const s = sizeOf(f), wmax = f.len * s * .115, P = [];
  const amp = f.len * s * (.025 + .05 * Math.min(1, f.sp / 40));
  const Q = f.seg.map((p, i) => { const a = f.seg[Math.max(0, i - 1)], b = f.seg[Math.min(N - 1, i + 1)]; let fx = a.x - b.x, fy = a.y - b.y; const l = Math.hypot(fx, fy) || 1; fx /= l; fy /= l;
    const u = i / (N - 1), off = amp * Math.pow(u, 1.4) * Math.sin(f.phase - u * 4.2); return { x: p.x - fy * off, y: p.y + fx * off }; });
  for (let i = 0; i < N; i++) { const a = Q[Math.max(0, i - 1)], b = Q[Math.min(N - 1, i + 1)]; let fx = a.x - b.x, fy = a.y - b.y; const l = Math.hypot(fx, fy) || 1; fx /= l; fy /= l;
    P.push({ x: Q[i].x, y: Q[i].y, fx, fy, nx: -fy, ny: fx, w: WPROF[i] * wmax }); }
  return P;
}
