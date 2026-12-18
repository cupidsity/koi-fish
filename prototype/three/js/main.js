// three.js view of the koi pond. The simulation (sim.js), meshes (geom.js) and painted shading
// (look.js) are shared with the CPU still renderer and the ESP32 sprite export in ../tools.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { createPond, V, W, H } from './sim.js';
import { BOTTOM } from './geom.js';
import { createSceneData, updateSceneData } from './scene.js';
import * as L from './look.js';
import { FOV, D } from './camera.js';

const $ = id => document.getElementById(id);
THREE.ColorManagement.enabled = false;

/* ---------- saved koi ---------- */
const KEY = 'koi-pond-3d-v1';
let saved = null; try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
if (saved && !Array.isArray(saved.fish)) saved = null;
const pond = createPond({
  state: saved || undefined,
  save: S => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} renderSide(); },
  onLog: m => { $('log').textContent = m; },
  onToast: m => { const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(t._h); t._h = setTimeout(() => t.hidden = true, 4200); },
});

/* ---------- renderer, camera looking straight down ---------- */
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.setSize(W, H, false);
$('pond').appendChild(renderer.domElement);
const camera = new THREE.PerspectiveCamera(FOV, W / H, 10, 2000);
camera.position.set(W / 2, H / 2, -D); camera.up.set(0, -1, 0); camera.lookAt(W / 2, H / 2, 0);
const scene = new THREE.Scene();

/* ---------- shared uniforms ---------- */
const G = {
  uTime: { value: 0 }, uDay: { value: 1 },
  uRip: { value: Array.from({ length: L.MAX_RIP }, () => new THREE.Vector4()) }, uNRip: { value: 0 },
  uWave: { value: Array.from({ length: L.MAX_WAVE }, () => new THREE.Vector4()) }, uNWave: { value: 0 },
  uSpark: { value: Array.from({ length: L.MAX_SPARK }, () => new THREE.Vector3()) }, uNSpark: { value: 0 },
};
const mat = (frag, extra = {}, o = {}) => new THREE.ShaderMaterial({ vertexShader: L.VERT, fragmentShader: frag, uniforms: { ...G, ...extra }, side: THREE.DoubleSide, ...o });
function geo(m) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2)); g.setAttribute('ex', new THREE.BufferAttribute(m.ex, 2));
  g.setIndex(new THREE.BufferAttribute(m.idx, 1)); return g;
}
const touch = g => { for (const k of ['position', 'normal', 'uv', 'ex']) g.attributes[k].needsUpdate = true; };
function obj(m, material, order) { const o = new THREE.Mesh(geo(m), material); o.frustumCulled = false; o.renderOrder = order; scene.add(o); return o; }
function quad(h, pad) { const x0 = -pad, x1 = W + pad, y0 = -pad, y1 = H + pad;
  return { pos: new Float32Array([x0, y0, h, x1, y0, h, x1, y1, h, x0, y1, h]), nrm: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), uv: new Float32Array(8), ex: new Float32Array(8), idx: new Uint16Array([0, 1, 2, 0, 2, 3]), count: 4 }; }

const SHADOW = { blending: THREE.CustomBlending, blendEquation: THREE.MinEquation, depthTest: false, depthWrite: false };
const shadowMat = mat(L.SHADOW_FRAG, {}, SHADOW);
obj(quad(BOTTOM, 260), mat(L.WATER_FRAG), 0);
obj(quad(2, 40), mat(L.OVERLAY_FRAG, {}, { transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false }), 10);

const SD = createSceneData(), views = new Map(), padViews = new Map(), pelletViews = [];
const padMat = mat(L.PAD_FRAG), petalMat = mat(L.PETAL_FRAG), pelletMat = mat(L.PELLET_FRAG);
const arr = (list, n, mk) => Array.from({ length: n }, (_, i) => list[i] ? mk(list[i]) : mk(null));

function sync() {
  const F = updateSceneData(SD, pond), E = F.env;
  G.uTime.value = E.time; G.uDay.value = E.day;
  G.uNRip.value = E.rip.length; E.rip.forEach((r, i) => G.uRip.value[i].set(...r));
  G.uNWave.value = E.wave.length; E.wave.forEach((w, i) => G.uWave.value[i].set(...w));
  G.uNSpark.value = E.spark.length; E.spark.forEach((s, i) => G.uSpark.value[i].set(...s));
  for (const k of F.koi) {
    let v = views.get(k.f.rec.id);
    if (!v) {
      const lk = k.look, P = arr(lk.patches, L.MAX_PATCH, p => new THREE.Vector4(...(p || [0, 0, 0, 0]))), C = arr(lk.patchCol, L.MAX_PATCH, c => new THREE.Vector3(...(c || [0, 0, 0])));
      const U = { uBase: { value: new THREE.Vector3(...lk.base) }, uFin: { value: new THREE.Vector3(...lk.fin) }, uRoot: { value: new THREE.Vector3(...lk.root) }, uPatch: { value: P }, uPatchCol: { value: C }, uNP: { value: lk.patches.length }, uMetal: { value: lk.metal }, uScale: { value: lk.scale }, uSeed: { value: lk.seed } };
      v = { body: obj(k.K.body, mat(L.KOI_FRAG, U), 2), fins: obj(k.K.fins, mat(L.FIN_FRAG, U, { transparent: true, depthWrite: false }), 3), shadow: obj(k.K.shadow, shadowMat, 1) };
      views.set(k.f.rec.id, v);
    }
    touch(v.body.geometry); touch(v.fins.geometry); touch(v.shadow.geometry);
    v.fins.renderOrder = 3 + (k.f.depth + 30) / 100; // deeper fins first
  }
  for (const M of F.pads) {
    let v = padViews.get(M);
    if (!v) { v = { pad: obj(M.pad, padMat, 4), shadow: obj(M.shadow, shadowMat, 1), lotus: M.lotus ? obj(M.lotus, petalMat, 4) : null }; padViews.set(M, v); }
    touch(v.pad.geometry); touch(v.shadow.geometry); if (v.lotus) touch(v.lotus.geometry);
  }
  F.pellets.forEach((m, i) => { if (!pelletViews[i] || pelletViews[i].geometry.index.array !== m.idx) { if (pelletViews[i]) scene.remove(pelletViews[i]); pelletViews[i] = obj(m, pelletMat, 2); } pelletViews[i].visible = true; touch(pelletViews[i].geometry); });
  for (let i = F.pellets.length; i < pelletViews.length; i++) if (pelletViews[i]) pelletViews[i].visible = false;
}

/* ---------- post: soft bloom and the painted grade ---------- */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), .55, .5, .8));
composer.addPass(new ShaderPass({ uniforms: { tDiffuse: { value: null }, uDay: G.uDay }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: L.GRADE_FRAG }));
function fit() { const w = $('pond').clientWidth; if (!w) return; renderer.setSize(w, w * H / W, false); composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, w * H / W); }
fit(); new ResizeObserver(fit).observe($('pond'));

let last = performance.now();
renderer.setAnimationLoop(t => {
  const dt = Math.min(.05, (t - last) / 1000); last = t;
  pond.step(dt); sync(); composer.render();
});

/* ---------- pointer, keys and buttons stand in for the APDS9960 ---------- */
let pd = null; const el = $('pond');
el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); pd = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false }; pd.timer = setTimeout(() => { if (pd && !pd.moved) pond.startHold(false); }, 250); });
el.addEventListener('pointermove', e => { if (pd && Math.hypot(e.clientX - pd.x, e.clientY - pd.y) > 12) { pd.moved = true; pond.endHold(); } });
el.addEventListener('pointerup', e => { if (!pd) return; clearTimeout(pd.timer); const dx = e.clientX - pd.x, dy = e.clientY - pd.y, dt = performance.now() - pd.t;
  if (Math.hypot(dx, dy) > 25) pond.swipe(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down'));
  else if (dt < 260) { const r = el.getBoundingClientRect(); pond.splash((e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H); }
  pond.endHold(); pd = null; });
el.addEventListener('pointercancel', () => { if (pd) clearTimeout(pd.timer); pond.endHold(); pd = null; });
document.querySelector('.pad').addEventListener('click', e => { const b = e.target.closest('button'); if (b) pond.gesture(b.dataset.g); });
const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
addEventListener('keydown', e => { if (e.target.tagName === 'SELECT' || e.repeat) return;
  if (KEYS[e.key]) { e.preventDefault(); pond.swipe(KEYS[e.key]); } else if (e.key === 'f' || e.key === 'F') pond.startHold(false); else if (e.key === 's' || e.key === 'S') pond.splash(); });
addEventListener('keyup', e => { if (e.key === 'f' || e.key === 'F') pond.endHold(); });
$('time').value = pond.S.set.time || 'auto';
$('time').addEventListener('change', e => { pond.S.set.time = e.target.value; try { localStorage.setItem(KEY, JSON.stringify(pond.S)); } catch (er) {} });
$('reset').addEventListener('click', () => { localStorage.removeItem(KEY); location.reload(); });

function renderSide() {
  const S = pond.S; $('s-n').textContent = S.fish.length; $('s-e').textContent = S.eaten;
  $('s-next').textContent = S.fish.length < 10 ? `${20 - S.eaten % 20} more pellets until a new koi arrives` : 'The pond is full';
  const css = c => `rgb(${c.map(v => Math.round(v * 255)).join(' ')})`;
  $('fish').innerHTML = S.fish.map(r => { const v = V[r.v]; return `<li><i style="background:${css(v.base)}"></i><b>${r.name}</b><span>${v.name}${v.rar === 2 ? ' · legendary' : v.rar ? ' · rare' : ''}</span></li>`; }).join('');
}
renderSide();
$('log').textContent = 'The koi are exploring. Try a swipe.';
