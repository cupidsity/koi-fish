// The painted look: GLSL for three.js, and the same functions in plain JS so stills and
// ESP32 sprites can be rendered on a computer without a GPU (tools/raster.mjs).
// Keep the two halves in step: every GLSL function below has a JS twin of the same name.
import { LIGHT, BOTTOM } from './geom.js';

/* =========================== GLSL =========================== */
export const MAX_PATCH = 8, MAX_RIP = 12, MAX_WAVE = 4, MAX_SPARK = 16;
export const GLSL_COMMON = /* glsl */`
#define TAU 6.28318530718
float ss(float a, float b, float x){ float t = clamp((x-a)/(b-a), 0., 1.); return t*t*(3.-2.*t); }
uniform float uTime; uniform float uDay;
uniform vec4 uRip[${MAX_RIP}]; uniform int uNRip;
uniform vec4 uWave[${MAX_WAVE}]; uniform int uNWave;
const vec3 LIGHT = vec3(${LIGHT.map(v => v.toFixed(5)).join(',')});
float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),u.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x), u.y); }
float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.1; a*=.5; } return s; }
// tileable water caustics (period 1 in p)
float caustic(vec2 p, float t){
  vec2 q = mod(p*TAU, TAU) - 250.; vec2 i = q; float c = 1.;
  for(int n=0;n<5;n++){ float tt = t*(1.-(3.5/float(n+1)));
    i = q + vec2(cos(tt-i.x)+sin(tt+i.y), sin(tt-i.y)+cos(tt+i.x));
    c += 1./length(vec2(q.x/(sin(i.x+tt)/.005), q.y/(cos(i.y+tt)/.005))); }
  c /= 5.; c = 1.17 - pow(c, 1.4); return clamp(pow(abs(c), 8.), 0., 1.6);
}
float rippleRing(vec2 q){ float s=0.;
  for(int i=0;i<${MAX_RIP};i++){ if(i>=uNRip) break; vec4 r=uRip[i]; float d=length(q-r.xy)-r.z; s += r.w*exp(-d*d/6.); }
  for(int i=0;i<${MAX_WAVE};i++){ if(i>=uNWave) break; vec4 w=uWave[i]; float al = w.x!=0. ? q.x : q.y; float d=al-w.z; s += w.w*.7*exp(-d*d/60.); }
  return s; }
vec3 lightCol(){ return mix(vec3(.50,.60,.92)*.8, vec3(1.05,.98,.88), uDay); }
vec3 ambCol(){ return mix(vec3(.15,.21,.36), vec3(.42,.54,.64), uDay); }
vec3 underwater(vec3 c, float depth){ vec3 tint = mix(vec3(.05,.14,.24), vec3(.36,.70,.70), uDay); return mix(c, tint, clamp(-depth*.006, 0., .2)); }
`;

export const VERT = /* glsl */`
attribute vec2 ex;
varying vec3 vP; varying vec3 vN; varying vec2 vUv; varying vec2 vEx;
void main(){ vP=position; vN=normal; vUv=uv; vEx=ex;
  gl_Position = projectionMatrix * viewMatrix * vec4(position.x, position.y, -position.z, 1.); }`;

export const WATER_FN = /* glsl */`
vec3 water(vec2 q){
  float n = fbm(q*.011 + vec2(0., uTime*.012)), n2 = fbm(q*.034 - vec2(uTime*.02, 0.));
  vec3 D = mix(vec3(.02,.07,.15), vec3(.12,.42,.48), uDay);
  vec3 M = mix(vec3(.05,.17,.28), vec3(.30,.66,.66), uDay);
  vec3 Lc = mix(vec3(.15,.31,.44), vec3(.70,.92,.86), uDay);
  float pool = ss(1.15, .05, length((q-vec2(175.,115.))/vec2(340.,270.)));
  float t = clamp(pool*.85 + (n-.5)*.6, 0., 1.);
  vec3 col = mix(D, M, ss(0., .55, t)); col = mix(col, Lc, ss(.55, 1.05, t));
  col *= .91 + .18*n2;
  float sh = sin((q.x*.55 + q.y*.85)*.034 + uTime*.15 + n*3.);
  col += Lc*.12*ss(.55, 1., sh)*(.3+.7*uDay);
  float c = caustic(q/210. + vec2(uTime*.01, 0.), uTime*.35 + rippleRing(q)*.8);
  col += mix(vec3(.22,.36,.62), vec3(.85,1.,.93), uDay) * c * (.15 + .2*pool);
  col += Lc*.25*rippleRing(q);
  return col;
}
`;
export const WATER_FRAG = GLSL_COMMON + WATER_FN + /* glsl */`
varying vec3 vP;
void main(){ gl_FragColor = vec4(water(vP.xy), 1.); }`;

// shadows recompute the water under them and are drawn with MIN blending,
// so overlapping shadows never stack darker than one shadow
export const SHADOW_FRAG = GLSL_COMMON + WATER_FN + /* glsl */`
varying vec3 vP; varying vec2 vUv;
void main(){ vec3 tint = mix(vec3(0.,.02,.06), vec3(.02,.13,.22), uDay); gl_FragColor = vec4(mix(water(vP.xy), tint, vUv.x*mix(.6,.55,uDay)), 1.); }`;

export const KOI_FRAG = GLSL_COMMON + /* glsl */`
uniform vec3 uBase; uniform vec4 uPatch[${MAX_PATCH}]; uniform vec3 uPatchCol[${MAX_PATCH}]; uniform int uNP;
uniform float uMetal; uniform float uScale; uniform float uSeed;
varying vec3 vP; varying vec3 vN; varying vec2 vUv; varying vec2 vEx;
vec3 koiAlbedo(float s, float lat, float top){
  vec3 col = uBase;
  float ed = (fbm(vec2(s*22., lat*5.) + uSeed) - .5)*.2;
  for(int i=0;i<${MAX_PATCH};i++){ if(i>=uNP) break; vec4 P = uPatch[i];
    float k = (s-P.x)/(P.y-P.x); if(k<0. || k>1.) continue;
    float env = pow(sin(3.14159*k), .55), d = abs(lat-P.z) - P.w*env;
    col = mix(col, uPatchCol[i], ss(.05, -.05, d+ed)); }
  // scales: overlapping rows, strongest on the back
  float row = s*44.; vec2 f = fract(vec2(row, lat*6.5 + floor(row)*.5)) - .5;
  float sc = ss(.28, .5, length(f*vec2(1.,1.25)));
  col *= 1. - (.045 + uScale)*sc*ss(.95, .2, abs(lat))*step(0., top);
  // a pale belly line and darker dorsal ridge
  col *= 1. - .05*exp(-lat*lat*60.)*step(0., top)*ss(.25,.5,s)*ss(.9,.6,s);
  // eyes
  float e = length(vec2((s-.085)*10., (abs(lat)-.6)*1.5));
  col = mix(col, vec3(.05,.04,.06), ss(.2, .14, e)*step(0., top));
  col = mix(col, vec3(1.), ss(.07, .03, length(vec2((s-.081)*10., (abs(lat)-.63)*1.5)))*step(0., top));
  return col;
}
vec3 shadeKoi(vec3 P, vec3 n, float s, float lat, float top){
  vec3 alb = koiAlbedo(s, lat, top), Lc = lightCol();
  float wrap = clamp((dot(n, LIGHT)+.45)/1.45, 0., 1.), b = wrap*3.;
  float dif = mix(wrap, (floor(b) + ss(.35, .65, fract(b)))/3., .55);
  vec3 col = alb*(ambCol() + Lc*dif*.82) + alb*alb*.16*(1.-wrap);
  float rim = pow(1. - clamp(n.z, 0., 1.), 2.4);
  col += mix(vec3(.35,.5,.85), vec3(1.,.93,.82), uDay)*rim*.32;
  vec3 H = normalize(LIGHT + vec3(0.,0.,1.));
  col += Lc*pow(max(dot(n,H),0.), mix(16., 42., uMetal))*mix(.2, .85, uMetal);
  col += Lc*caustic(P.xy/170. + vec2(uTime*.01,0.), uTime*.35)*.24*clamp(n.z,0.,1.)*(.25+.75*uDay);
  return underwater(col, P.z);
}
void main(){ vec3 n = normalize(vN); gl_FragColor = vec4(shadeKoi(vP, n, vUv.x, vUv.y, vEx.x), 1.); }`;

export const FIN_FRAG = GLSL_COMMON + /* glsl */`
uniform vec3 uFin; uniform vec3 uRoot; uniform float uSeed;
varying vec3 vP; varying vec2 vUv; varying vec2 vEx;
vec4 shadeFin(vec3 P, float r, float a, float kind){
  float rays = pow(abs(sin(a*3.14159*(kind>.5 ? 13. : 8.))), 5.);
  vec3 col = mix(uRoot, uFin, ss(.05, .6, r));
  col += .14*rays*(1.-r*.4);
  col = col*(ambCol()*1.05 + lightCol()*.78) + mix(vec3(.2,.3,.5), vec3(.4,.38,.3), uDay)*.25*ss(.55, 1., r);
  col += lightCol()*caustic(P.xy/170. + vec2(uTime*.01,0.), uTime*.35)*.2*(.25+.75*uDay);
  float al = mix(.94, .42, r)*(.8 + .2*rays);
  al *= ss(0., .14, a)*ss(1., .86, a)*(1. - .55*ss(.8, 1., r));
  return vec4(underwater(col, P.z), al);
}
void main(){ gl_FragColor = shadeFin(vP, vUv.x, vUv.y, vEx.x); }`;

export const PAD_FRAG = GLSL_COMMON + /* glsl */`
varying vec3 vP; varying vec3 vN; varying vec2 vUv; varying vec2 vEx;
vec3 shadePad(vec3 P, vec3 n, float r, float t, float seed){
  float nn = fbm(P.xy*.07 + seed*7.);
  vec3 col = mix(vec3(.20,.42,.24), vec3(.42,.64,.30), ss(.15, .85, nn + .2*r));
  float vein = 1. - ss(0., .07, abs(fract(t*15. + .5) - .5));
  col = mix(col, vec3(.72,.85,.48), vein*.32*ss(.08,.3,r)*(1.-r*.4));
  col = mix(col, vec3(.55,.42,.22), ss(.68,.82, fbm(P.xy*.05 + seed*3.))*.35);
  col = mix(col, vec3(.80,.90,.55), ss(.86, 1., r)*.55);
  vec3 Lc = lightCol(); float wrap = clamp((dot(n, LIGHT)+.4)/1.4, 0., 1.);
  col = col*(ambCol()*.9 + Lc*wrap*.85);
  vec3 H = normalize(LIGHT + vec3(0.,0.,1.));
  col += Lc*pow(max(dot(n,H),0.), 30.)*.18*(.6+.4*nn);
  return col;
}
void main(){ gl_FragColor = vec4(shadePad(vP, normalize(vN), vUv.x, vUv.y, vEx.x), 1.); }`;

export const PETAL_FRAG = GLSL_COMMON + /* glsl */`
varying vec3 vP; varying vec3 vN; varying vec2 vUv; varying vec2 vEx;
vec3 shadePetal(vec3 n, float r, float a, float kind){
  vec3 col = kind > 1.5 ? mix(vec3(.98,.80,.30), vec3(1.,.93,.55), r) : mix(vec3(1.,.95,.95), vec3(.96,.55,.70), ss(.25, 1., r) * (kind>.5 ? .75 : 1.));
  col *= .92 + .08*abs(sin(a*TAU*3.));
  float wrap = clamp((dot(n, LIGHT)+.6)/1.6, 0., 1.);
  return col*(ambCol()*.85 + lightCol()*wrap*.8) + vec3(.2,.1,.12)*uDay*.4;
}
void main(){ gl_FragColor = vec4(shadePetal(normalize(vN), vUv.x, vUv.y, vEx.x), 1.); }`;

export const PELLET_FRAG = GLSL_COMMON + /* glsl */`
varying vec3 vN;
void main(){ vec3 n = normalize(vN); float w = clamp((dot(n, LIGHT)+.4)/1.4, 0., 1.);
  vec3 c = vec3(.62,.38,.20)*(ambCol() + lightCol()*w*.8) + lightCol()*pow(max(dot(n, normalize(LIGHT+vec3(0,0,1))),0.),20.)*.4; gl_FragColor = vec4(c, 1.); }`;

// additive light over the whole pond: surface glints, drifting motes, fireflies, splash spray, a warm haze
export const OVERLAY_FRAG = GLSL_COMMON + /* glsl */`
uniform vec3 uSpark[${MAX_SPARK}]; uniform int uNSpark;
varying vec3 vP;
vec3 overlay(vec2 q){
  vec3 add = vec3(0.);
  float g = caustic(q/95. + vec2(0., uTime*.015), uTime*.6 + 3.);
  add += mix(vec3(.25,.35,.55), vec3(1.,.98,.9), uDay)*ss(.75, 1.45, g)*.28;
  add += vec3(1.,.97,.9)*rippleRing(q)*.3;
  float haze = exp(-dot((q-vec2(80.,40.))/vec2(260.,200.), (q-vec2(80.,40.))/vec2(260.,200.))*2.);
  add += vec3(1.,.86,.6)*haze*.22*uDay + vec3(.3,.4,.7)*haze*.07*(1.-uDay);
  // motes: one per 64px cell, drifting
  for(int k=0;k<2;k++){
    vec2 cs = vec2(64.+float(k)*36.); vec2 qq = q + vec2(uTime*(3.+float(k)*2.), -uTime*2.);
    vec2 id = floor(qq/cs); vec2 f = qq - id*cs;
    float h = hash(id + float(k)*17.); vec2 c = vec2(hash(id+3.1), hash(id+7.7))*cs*.4 + cs*.3;
    c += vec2(sin(uTime*.7+h*20.), cos(uTime*.5+h*13.))*4.;
    float d = length(f-c), sz = mix(1.2, 2.8, hash(id+1.3));
    float tw = .55 + .45*sin(uTime*(1.2+h*2.)+h*30.);
    float on = step(.45, h);
    vec3 mc = mix(vec3(.75,1.,.55)*1.6, vec3(1.,.97,.88), uDay);
    float glow = exp(-d*d/(sz*sz))*.9 + exp(-d*d/(sz*sz*9.))*mix(.5,.12,uDay);
    add += mc*glow*tw*on*mix(1.,.45,uDay);
  }
  for(int i=0;i<${MAX_SPARK};i++){ if(i>=uNSpark) break; vec3 s=uSpark[i]; float d=length(q-s.xy); add += vec3(.95,1.,1.)*s.z*(exp(-d*d/2.5)*.9 + exp(-d*d/30.)*.2); }
  return add;
}
void main(){ gl_FragColor = vec4(overlay(vP.xy), 1.); }`;

// final grade: soft vignette, gentle shoulder, teal-lifted shadows
export const GRADE_FRAG = /* glsl */`
uniform sampler2D tDiffuse; uniform float uDay; varying vec2 vUv;
float ss(float a, float b, float x){ float t = clamp((x-a)/(b-a), 0., 1.); return t*t*(3.-2.*t); }
vec3 grade(vec3 c, vec2 uv){
  vec2 d = (uv-.5)*vec2(1., 1.15); float v = ss(1.2, .3, length(d)); c *= mix(.7, 1., v);
  c = c/(1.+c*.18);
  c = mix(c, c*vec3(1.03,1.,.96) + vec3(.02,.015,0.), uDay);
  c += vec3(.02,.05,.06)*(1.-c);
  return c;
}
void main(){ vec4 t = texture2D(tDiffuse, vUv); gl_FragColor = vec4(grade(t.rgb, vUv), 1.); }`;

/* ====================== JS twins for the CPU ====================== */
const fract = x => x - Math.floor(x), mix = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const sstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
export function hash(x, y) { x = fract(x * 123.34); y = fract(y * 456.21); const d = x * (x + 45.32) + y * (y + 45.32); x += d; y += d; return fract(x * y); }
export function vnoise(x, y) { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  return mix(mix(hash(ix, iy), hash(ix + 1, iy), ux), mix(hash(ix, iy + 1), hash(ix + 1, iy + 1), ux), uy); }
export function fbm(x, y) { let a = .5, s = 0; for (let i = 0; i < 4; i++) { s += a * vnoise(x, y); const nx = 1.6 * x - 1.2 * y + 7.1, ny = 1.2 * x + 1.6 * y + 7.1; x = nx; y = ny; a *= .5; } return s; }
// glsl mat2(1.6,1.2,-1.2,1.6)*p is column-major: (1.6x - 1.2y, 1.2x + 1.6y)
const TAU = Math.PI * 2, gmod = (a, b) => a - b * Math.floor(a / b);
export function caustic(px, py, t) {
  const qx = gmod(px * TAU, TAU) - 250, qy = gmod(py * TAU, TAU) - 250; let ix = qx, iy = qy, c = 1;
  for (let n = 0; n < 5; n++) { const tt = t * (1 - 3.5 / (n + 1)), nx = qx + Math.cos(tt - ix) + Math.sin(tt + iy), ny = qy + Math.sin(tt - iy) + Math.cos(tt + ix); ix = nx; iy = ny;
    c += 1 / Math.hypot(qx / (Math.sin(ix + tt) / .005), qy / (Math.cos(iy + tt) / .005)); }
  c /= 5; c = 1.17 - Math.pow(c, 1.4); return clamp(Math.pow(Math.abs(c), 8), 0, 1.6);
}
export function makeEnv(U) { // U: { time, day, rip:[[x,y,r,s]], wave:[[dx,dy,pos,life]], spark:[[x,y,l]] }
  const d = U.day, E = { ...U };
  E.light = mix3([.5 * .8, .6 * .8, .92 * .8], [1.05, .98, .88], d);
  E.amb = mix3([.15, .21, .36], [.42, .54, .64], d);
  E.tint = mix3([.05, .14, .24], [.36, .70, .70], d);
  E.ripple = (x, y) => { let s = 0; for (const r of U.rip || []) { const dd = Math.hypot(x - r[0], y - r[1]) - r[2]; s += r[3] * Math.exp(-dd * dd / 6); }
    for (const w of U.wave || []) { const al = w[0] !== 0 ? x : y, dd = al - w[2]; s += w[3] * .7 * Math.exp(-dd * dd / 60); } return s; };
  return E;
}
const underwater = (E, c, depth) => mix3(c, E.tint, clamp(-depth * .006, 0, .2));
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const HV = (() => { const h = [LIGHT[0], LIGHT[1], LIGHT[2] + 1], l = Math.hypot(...h); return h.map(v => v / l); })();

export function water(E, qx, qy) {
  const T = E.time, d = E.day, n = fbm(qx * .011, qy * .011 + T * .012), n2 = fbm(qx * .034 - T * .02, qy * .034);
  const D = mix3([.02, .07, .15], [.12, .42, .48], d), M = mix3([.05, .17, .28], [.30, .66, .66], d), Lc = mix3([.15, .31, .44], [.70, .92, .86], d);
  const px = (qx - 175) / 340, py = (qy - 115) / 270, pool = sstep(1.15, .05, Math.hypot(px, py));
  const t = clamp(pool * .85 + (n - .5) * .6, 0, 1);
  let col = mix3(D, M, sstep(0, .55, t)); col = mix3(col, Lc, sstep(.55, 1.05, t));
  const k = .91 + .18 * n2; col = col.map(v => v * k);
  const sh = Math.sin((qx * .55 + qy * .85) * .034 + T * .15 + n * 3), shk = .12 * sstep(.55, 1, sh) * (.3 + .7 * d);
  const rr = E.ripple(qx, qy), c = caustic(qx / 210 + T * .01, qy / 210, T * .35 + rr * .8), cc = mix3([.22, .36, .62], [.85, 1, .93], d), ck = c * (.15 + .2 * pool) * (E.wck ?? 1);
  return [0, 1, 2].map(i => col[i] + Lc[i] * shk + cc[i] * ck + Lc[i] * .25 * rr);
}
export function shadowRGB(E, x, y, a) { const d = E.day; return mix3(water(E, x, y), mix3([0, .02, .06], [.02, .13, .22], d), a * mix(.6, .55, d)); }

export function koiAlbedo(U, s, lat, top) {
  let col = U.base.slice(); const ed = (fbm(s * 22 + U.seed, lat * 5 + U.seed) - .5) * .2;
  for (let i = 0; i < U.patches.length; i++) { const P = U.patches[i], k = (s - P[0]) / (P[1] - P[0]); if (k < 0 || k > 1) continue;
    const env = Math.pow(Math.sin(Math.PI * k), .55), dd = Math.abs(lat - P[2]) - P[3] * env; col = mix3(col, U.patchCol[i], sstep(.05, -.05, dd + ed)); }
  const tp = top >= 0 ? 1 : 0, row = s * 44, fx = fract(row) - .5, fy = fract(lat * 6.5 + Math.floor(row) * .5) - .5;
  const sc = sstep(.28, .5, Math.hypot(fx, fy * 1.25)), k1 = 1 - (.045 + U.scale) * sc * sstep(.95, .2, Math.abs(lat)) * tp;
  const k2 = 1 - .05 * Math.exp(-lat * lat * 60) * tp * sstep(.25, .5, s) * sstep(.9, .6, s);
  col = col.map(v => v * k1 * k2);
  const e = Math.hypot((s - .085) * 10, (Math.abs(lat) - .6) * 1.5);
  col = mix3(col, [.05, .04, .06], sstep(.2, .14, e) * tp);
  col = mix3(col, [1, 1, 1], sstep(.07, .03, Math.hypot((s - .081) * 10, (Math.abs(lat) - .63) * 1.5)) * tp);
  return col;
}
export function shadeKoi(E, U, P, n, s, lat, top) {
  const alb = koiAlbedo(U, s, lat, top), Lc = E.light, d = E.day;
  const wrap = clamp((dot3(n, LIGHT) + .45) / 1.45, 0, 1), b = wrap * 3, dif = mix(wrap, (Math.floor(b) + sstep(.35, .65, fract(b))) / 3, .55);
  const rim = Math.pow(1 - clamp(n[2], 0, 1), 2.4), rc = mix3([.35, .5, .85], [1, .93, .82], d);
  const sp = Math.pow(Math.max(dot3(n, HV), 0), mix(16, 42, U.metal)) * mix(.2, .85, U.metal);
  const ca = caustic(P[0] / 170 + E.time * .01, P[1] / 170, E.time * .35) * .24 * clamp(n[2], 0, 1) * (.25 + .75 * d) * (E.ck ?? 1);
  const col = [0, 1, 2].map(i => alb[i] * (E.amb[i] + Lc[i] * dif * .82) + alb[i] * alb[i] * .16 * (1 - wrap) + rc[i] * rim * .32 + Lc[i] * (sp + ca));
  return underwater(E, col, P[2]);
}
export function shadeFin(E, U, P, r, a, kind) {
  const rays = Math.pow(Math.abs(Math.sin(a * Math.PI * (kind > .5 ? 13 : 8))), 5), d = E.day;
  let col = mix3(U.root, U.fin, sstep(.05, .6, r)).map(v => v + .14 * rays * (1 - r * .4));
  const gl = mix3([.2, .3, .5], [.4, .38, .3], d), gk = .25 * sstep(.55, 1, r);
  const ca = caustic(P[0] / 170 + E.time * .01, P[1] / 170, E.time * .35) * .2 * (.25 + .75 * d) * (E.ck ?? 1);
  col = col.map((v, i) => v * (E.amb[i] * 1.05 + E.light[i] * .78) + gl[i] * gk + E.light[i] * ca);
  let al = mix(.94, .42, r) * (.8 + .2 * rays);
  al *= sstep(0, .14, a) * sstep(1, .86, a) * (1 - .55 * sstep(.8, 1, r));
  return [...underwater(E, col, P[2]), al];
}
export function shadePad(E, P, n, r, t, seed) {
  const nn = fbm(P[0] * .07 + seed * 7, P[1] * .07 + seed * 7);
  let col = mix3([.20, .42, .24], [.42, .64, .30], sstep(.15, .85, nn + .2 * r));
  const vein = 1 - sstep(0, .07, Math.abs(fract(t * 15 + .5) - .5));
  col = mix3(col, [.72, .85, .48], vein * .32 * sstep(.08, .3, r) * (1 - r * .4));
  col = mix3(col, [.55, .42, .22], sstep(.68, .82, fbm(P[0] * .05 + seed * 3, P[1] * .05 + seed * 3)) * .35);
  col = mix3(col, [.80, .90, .55], sstep(.86, 1, r) * .55);
  const wrap = clamp((dot3(n, LIGHT) + .4) / 1.4, 0, 1), sp = Math.pow(Math.max(dot3(n, HV), 0), 30) * .18 * (.6 + .4 * nn);
  return col.map((v, i) => v * (E.amb[i] * .9 + E.light[i] * wrap * .85) + E.light[i] * sp);
}
export function shadePetal(E, n, r, a, kind) {
  let col = kind > 1.5 ? mix3([.98, .80, .30], [1, .93, .55], r) : mix3([1, .95, .95], [.96, .55, .70], sstep(.25, 1, r) * (kind > .5 ? .75 : 1));
  const k = .92 + .08 * Math.abs(Math.sin(a * TAU * 3)); col = col.map(v => v * k);
  const wrap = clamp((dot3(n, LIGHT) + .6) / 1.6, 0, 1);
  return col.map((v, i) => v * (E.amb[i] * .85 + E.light[i] * wrap * .8) + [.2, .1, .12][i] * E.day * .4);
}
export function shadePellet(E, n) { const w = clamp((dot3(n, LIGHT) + .4) / 1.4, 0, 1), sp = Math.pow(Math.max(dot3(n, HV), 0), 20) * .4;
  return [.62, .38, .20].map((v, i) => v * (E.amb[i] + E.light[i] * w * .8) + E.light[i] * sp); }
export function overlay(E, qx, qy) {
  const T = E.time, d = E.day, add = [0, 0, 0];
  const g = caustic(qx / 95, qy / 95 + T * .015, T * .6 + 3), gk = sstep(.75, 1.45, g) * .28, gc = mix3([.25, .35, .55], [1, .98, .9], d);
  const rr = E.ripple(qx, qy) * .3;
  const hx = (qx - 80) / 260, hy = (qy - 40) / 200, haze = Math.exp(-(hx * hx + hy * hy) * 2);
  for (let i = 0; i < 3; i++) add[i] += gc[i] * gk + [1, .97, .9][i] * rr + [1, .86, .6][i] * haze * .22 * d + [.3, .4, .7][i] * haze * .07 * (1 - d);
  for (let k = 0; k < 2; k++) {
    const cs = 64 + k * 36, qqx = qx + T * (3 + k * 2), qqy = qy - T * 2, idx = Math.floor(qqx / cs), idy = Math.floor(qqy / cs), fx = qqx - idx * cs, fy = qqy - idy * cs;
    const h = hash(idx + k * 17, idy + k * 17); let cx = hash(idx + 3.1, idy + 3.1) * cs * .4 + cs * .3, cy = hash(idx + 7.7, idy + 7.7) * cs * .4 + cs * .3;
    cx += Math.sin(T * .7 + h * 20) * 4; cy += Math.cos(T * .5 + h * 13) * 4;
    const dd = Math.hypot(fx - cx, fy - cy), sz = mix(1.2, 2.8, hash(idx + 1.3, idy + 1.3)), tw = .55 + .45 * Math.sin(T * (1.2 + h * 2) + h * 30), on = h >= .45 ? 1 : 0;
    const mc = mix3([.75 * 1.6, 1.6, .55 * 1.6], [1, .97, .88], d), glow = Math.exp(-dd * dd / (sz * sz)) * .9 + Math.exp(-dd * dd / (sz * sz * 9)) * mix(.5, .12, d);
    for (let i = 0; i < 3; i++) add[i] += mc[i] * glow * tw * on * mix(1, .45, d);
  }
  for (const s of E.spark || []) { const dd = Math.hypot(qx - s[0], qy - s[1]), v = s[2] * (Math.exp(-dd * dd / 2.5) * .9 + Math.exp(-dd * dd / 30) * .2); add[0] += .95 * v; add[1] += v; add[2] += v; }
  return add;
}
export function grade(c, u, v, day) {
  const dx = u - .5, dy = (v - .5) * 1.15, vg = sstep(1.2, .3, Math.hypot(dx, dy)), k = mix(.7, 1, vg);
  let r = c.map(x => x * k); r = r.map(x => x / (1 + x * .18));
  r = r.map((x, i) => mix(x, x * [1.03, 1, .96][i] + [.02, .015, 0][i], day));
  return r.map((x, i) => x + [.02, .05, .06][i] * (1 - x));
}

/* ---------- per-koi uniforms ---------- */
export function koiLook(f) {
  const v = f.v, patches = [], patchCol = [];
  for (const sp of f.spots.slice(0, MAX_PATCH)) { patches.push([(sp.i0 + .9) / 15.9, (sp.i1 + .9) / 15.9, sp.c, sp.hw]); patchCol.push(sp.col); }
  return { base: v.base, fin: v.fin, root: v.root, patches, patchCol, metal: v.metal || 0, scale: v.scale || 0, seed: (f.rec.seed % 1000) / 37 };
}
export { BOTTOM };
