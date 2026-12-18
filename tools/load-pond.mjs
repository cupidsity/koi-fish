// Loads prototype/index.html's script in Node with a stubbed PixiJS and DOM,
// so the koi simulation can be stepped and measured without a browser.
// Every Graphics call is recorded, so a frame can also be rasterized (see render.mjs).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const HTML = fileURLToPath(new URL('../prototype/index.html', import.meta.url));

export async function loadPond({ seed = 1, fish = null, set = {}, html = HTML } = {}) {
  const src = readFileSync(html, 'utf8');
  const scripts = [...src.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  let code = scripts[scripts.length - 1];
  // expose the pond's internals at the end of its block
  code = code.replace(/\}\s*$/, `;globalThis.__koi={fish,step,gesture,swipe,feed,splash,scare,curious,wave,draw,L,S,pads,get now(){return now},get pellets(){return pellets}};}`);

  // seeded Math.random so runs repeat
  let a = seed >>> 0;
  const rand = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const M = Object.create(Math); M.random = rand;

  // timers run on simulated time
  let simT = 0; const timers = [];
  const setTimeout = (fn, ms = 0) => { const id = timers.length + 1; timers.push({ id, at: simT + ms / 1000, fn }); return id; };
  const clearTimeout = id => { const t = timers.find(t => t.id === id); if (t) t.fn = null; };
  const runTimers = () => { for (const t of timers) if (t.fn && t.at <= simT) { const f = t.fn; t.fn = null; f(); } };

  class Graphics {
    constructor() { this.ops = []; this.path = []; this.blendMode = 'normal'; }
    clear() { this.ops = []; this.path = []; return this; }
    rect(x, y, w, h) { this.path.push({ t: 'poly', pts: [x, y, x + w, y, x + w, y + h, x, y + h], closed: true }); return this; }
    circle(x, y, r) { this.path.push({ t: 'ellipse', x, y, rx: r, ry: r }); return this; }
    ellipse(x, y, rx, ry) { this.path.push({ t: 'ellipse', x, y, rx, ry }); return this; }
    poly(pts, closed = true) { this.path.push({ t: 'poly', pts: [...pts], closed }); return this; }
    moveTo(x, y) { this.path.push({ t: 'poly', pts: [x, y], closed: false }); return this; }
    lineTo(x, y) { const p = this.path[this.path.length - 1]; if (p && p.t === 'poly' && !p.closed) p.pts.push(x, y); else this.path.push({ t: 'poly', pts: [x, y], closed: false }); return this; }
    arc(x, y, r, a0, a1) { const pts = []; const n = Math.max(4, Math.ceil(Math.abs(a1 - a0) / 0.15)); for (let k = 0; k <= n; k++) { const t = a0 + (a1 - a0) * k / n; pts.push(x + Math.cos(t) * r, y + Math.sin(t) * r); } this.path.push({ t: 'poly', pts, closed: false }); return this; }
    fill(style) { const s = typeof style === 'number' ? { color: style } : style; this.ops.push({ kind: 'fill', shapes: this.path, color: s.color, alpha: s.alpha ?? 1 }); this.path = []; return this; }
    stroke(style) { this.ops.push({ kind: 'stroke', shapes: this.path, color: style.color ?? 0, alpha: style.alpha ?? 1, width: style.width ?? 1 }); this.path = []; return this; }
  }
  const stage = { children: [], addChild(c) { this.children.push(c); return c; }, scale: { set() {} } };
  const PIXI = { Graphics, Application: class { constructor() { this.stage = stage; this.renderer = null; this.ticker = { add() {} }; this.canvas = {}; } async init() {} } };

  const el = () => ({ textContent: '', innerHTML: '', value: '', checked: false, hidden: false, dataset: {}, style: {}, clientWidth: 0, classList: { add() {}, remove() {} }, addEventListener() {}, appendChild() {}, setPointerCapture() {}, selectedOptions: [{ text: '' }] });
  const els = {};
  const S0 = fish ? { adopted: 0, eaten: 0, fish, set: { time: 'day', season: 'summer', rain: false, ...set } } : null;
  const store = { 'koi-pond-v1': S0 ? JSON.stringify(S0) : null };
  const ctx = {
    Math: M, console, JSON, Date, Object, Array, Set, Number, String, Promise,
    setTimeout, clearTimeout, setInterval: () => 0,
    PIXI, ResizeObserver: class { observe() {} },
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
    document: { getElementById: id => (els[id] ??= el()), querySelector: () => el() },
    addEventListener() {}, performance: { now: () => simT * 1000 }, window: {},
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  await new Promise(r => setImmediate(r));
  const K = ctx.__koi;
  if (!fish) { K.S.set.time = 'day'; K.S.set.season = 'summer'; Object.assign(K.S.set, set); }
  return {
    K, stage, rand,
    tick(dt) { simT += dt; runTimers(); K.step(dt); },
    get t() { return simT; },
  };
}
