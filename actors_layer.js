// Street actor layer: the A3 guided carrier (same HMESH001 mesh + Megascans PBR set as 02A) and hand-made black clay
// critters, living on any scene that ships bundle.actors_layer (04F Maison Coral, 05S ShopOS, 06L Sloosh).
//
// One WebGL2 canvas stacked on the stream canvas. Everything draws in the plate's calibrated camera (normalised fx, fy,
// cover fit) and every fragment is tested against the scene's metric depth (depth_mm.png), so actors pass behind
// planters, bins, poles and walls. Lights are the scene's own channels (wall = interior, far = sign): dim a dial and the
// rover dims too. On the fitted sidewalk plane: soft contact shadows, headlamp pools, wet tyre tracks, landing ripples.
// Above it: tiny emote pops. On the facade: live logo parts (Sloosh googly pupils, ShopOS asterisk).

const R_TIRE = 0.165;
const PAINTS = [
  { name: 'ORIGINAL', c: [-1, -1, -1] },   // the 02A carrier's own paint, untouched
  { name: 'GRAPHITE', c: [0.05, 0.055, 0.06] },
  { name: 'PAPER', c: [0.7, 0.69, 0.66] },
  { name: 'CORAL', c: [0.8, 0.27, 0.21] },
  { name: 'SLOOSH', c: [0.88, 0.64, 0.04] },
  { name: 'MINT', c: [0.36, 0.62, 0.5] },
];
const CLAYS = [
  { name: 'BLACK CLAY', c: [0.02, 0.019, 0.018] },
  { name: 'CORAL CLAY', c: [0.72, 0.26, 0.2] },
  { name: 'YELLOW CLAY', c: [0.82, 0.6, 0.05] },
  { name: 'GREY CLAY', c: [0.32, 0.32, 0.31] },
];

const VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec2 aUv; layout(location=3) in vec4 aMat;
uniform mat4 uParts[26]; uniform vec2 uCam; uniform vec2 uFit;
out vec3 vW; out vec3 vN; out vec2 vUv; out vec4 vMat; out vec3 vL;
void main() {
  int pid = int(clamp(aMat.w + 0.5, 0.0, 25.0));
  mat4 M = uParts[pid];
  vec3 w = (M * vec4(aPos, 1.0)).xyz;
  vW = w; vN = normalize((M * vec4(aNrm, 0.0)).xyz + vec3(0.0, 1e-5, 0.0)); vUv = aUv; vMat = aMat; vL = aPos;
  vec2 uv = vec2(0.5 + uCam.x * w.x / max(w.z, 0.1), 0.5 - uCam.y * w.y / max(w.z, 0.1));
  vec2 sc = (uv - 0.5) * uFit + 0.5;
  gl_Position = vec4(sc.x * 2.0 - 1.0, 1.0 - sc.y * 2.0, clamp((w.z - 0.5) / 100.0, 0.0, 0.9999) * 2.0 - 1.0, 1.0);
}`;

const COMMON = `
float ssr(float e0, float e1, float x) { float t = clamp((x - e0) / (e1 - e0), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
uniform sampler2D uDepth; uniform vec2 uCam; uniform float uTime; uniform float uAlpha;
uniform vec3 uLP[6]; uniform vec3 uLC[6]; uniform int uNL; uniform vec3 uSky; uniform vec3 uGnd; uniform float uExp;
float sceneZ(vec3 w) {
  vec2 uv = vec2(0.5 + uCam.x * w.x / max(w.z, 0.1), 0.5 - uCam.y * w.y / max(w.z, 0.1));
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 1e4;
  return texture(uDepth, uv).r;
}
float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = h12(i.xy + i.z * 17.0), b = h12(i.xy + vec2(1, 0) + i.z * 17.0), c = h12(i.xy + vec2(0, 1) + i.z * 17.0), d = h12(i.xy + vec2(1, 1) + i.z * 17.0);
  float e = h12(i.xy + (i.z + 1.0) * 17.0), g = h12(i.xy + vec2(1, 0) + (i.z + 1.0) * 17.0), h = h12(i.xy + vec2(0, 1) + (i.z + 1.0) * 17.0), k = h12(i.xy + vec2(1, 1) + (i.z + 1.0) * 17.0);
  return mix(mix(mix(a, b, f.x), mix(c, d, f.x), f.y), mix(mix(e, g, f.x), mix(h, k, f.x), f.y), f.z); }
vec3 toSrgb(vec3 l) { l = max(l, 0.0); return mix(l * 12.92, 1.055 * pow(l, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, l)); }
float ggx(vec3 N, vec3 H, float r) { float a = max(r * r, 0.004); float d = max(dot(N, H), 0.0); d = d * d * (a * a - 1.0) + 1.0; return a * a / (3.14159 * d * d); }
vec3 lightAll(vec3 P, vec3 N, vec3 V, vec3 alb, float rough, float metal, float cc) {
  vec3 F0 = mix(vec3(0.04), alb, metal); vec3 diff = alb * (1.0 - metal);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 c = diff * mix(uGnd, uSky, N.y * 0.5 + 0.5) + (F0 + (1.0 - F0) * fres) * mix(uGnd, uSky, 0.7) * 0.6;
  for (int i = 0; i < 6; i++) {
    if (i >= uNL) break;
    vec3 d = uLP[i] - P; float r2 = dot(d, d); vec3 L = d * inversesqrt(r2);
    float ndl = max(dot(N, L), 0.0); vec3 H = normalize(L + V);
    vec3 F = F0 + (1.0 - F0) * pow(1.0 - max(dot(V, H), 0.0), 5.0);
    vec3 spec = F * ggx(N, H, rough) * 0.25 + cc * 0.04 * ggx(N, H, 0.18);
    c += uLC[i] / (r2 + 0.35) * ndl * (diff + spec);
  }
  return c;
}
vec3 perturb(vec3 N, vec3 p, vec2 uv, vec3 m) {
  vec3 dp1 = dFdx(p), dp2 = dFdy(p); vec2 du1 = dFdx(uv), du2 = dFdy(uv);
  vec3 T = cross(dp2, N) * du1.x + cross(N, dp1) * du2.x; vec3 B = cross(dp2, N) * du1.y + cross(N, dp1) * du2.y;
  float im = inversesqrt(max(dot(T, T), dot(B, B)) + 1e-10);
  return normalize(T * im * m.x + B * im * m.y + N * m.z);
}`;

const FS = `#version 300 es
precision highp float; precision highp int;
in vec3 vW; in vec3 vN; in vec2 vUv; in vec4 vMat; in vec3 vL;
uniform highp sampler2DArray uAlb; uniform highp sampler2DArray uNrm; uniform highp sampler2DArray uOrm;
uniform int uMode; uniform vec3 uPaint; uniform vec3 uClay; uniform float uHead; uniform float uBlink; uniform float uHonk;
uniform float uBrake; uniform float uTurn; uniform float uBeacon; uniform vec3 uBead;
${COMMON}
out vec4 o;
void main() {
  float occ = ssr(0.3, 0.1, vW.z - sceneZ(vW)); if (occ < 0.004) discard;
  vec3 Ng = normalize(vN); vec3 V = normalize(-vW); if (dot(Ng, V) < 0.0) Ng = -Ng;
  vec3 N = Ng;
  int mid = int(vMat.x * 16.0 + 0.5); float ao = clamp(vMat.y, 0.3, 1.0);
  vec3 alb; float rough = 0.5; float metal = 0.0; float cc = 0.0; vec3 em = vec3(0.0);
  if (uMode == 0) {
    int layer = 0;
    if (mid >= 1 && mid <= 4) layer = mid; else if (mid == 5 || mid == 10) layer = 5;
    else if (mid == 6 || mid == 7 || mid == 8 || mid == 11 || mid == 12) layer = 6; else if (mid == 9 || mid == 13) layer = 7;
    vec3 uvl = vec3(vUv, float(layer));
    alb = pow(texture(uAlb, uvl).rgb, vec3(2.2));
    vec3 tn = texture(uNrm, uvl).rgb * 2.0 - 1.0; vec3 orm = texture(uOrm, uvl).rgb;
    N = perturb(Ng, vW, vUv, vec3(tn.x * 0.85, -tn.y * 0.85, max(tn.z, 0.35)));
    ao *= clamp(orm.r, 0.2, 1.0); rough = clamp(orm.g, 0.08, 0.96); metal = orm.b;
    if (mid == 0) {
      float l = dot(alb, vec3(0.3, 0.59, 0.11));
      float grime = ssr(0.2, 0.05, vL.z) * (0.5 + 0.5 * vnoise(vL * 40.0));
      float chip = 0.0;
      alb = mix(uPaint.x < 0.0 ? alb * 2.6 : uPaint * (0.6 + 1.4 * l), vec3(0.42, 0.45, 0.49), chip) * (1.0 - grime * 0.35);
      rough = clamp(0.34 + grime * 0.3 - ssr(0.55, 0.7, vL.z) * 0.08, 0.2, 0.7); metal = chip * 0.9; cc = 1.0 - grime;
    }
    if (mid == 3 || mid == 7) alb *= 1.6;
    if (mid == 10) em = vec3(4.2, 3.85, 3.25) * uHead * (1.0 + 1.6 * uHonk);
    if (mid == 11) em = vec3(2.4, 0.1, 0.07) * (0.35 + 0.5 * uHead + 1.6 * uBrake);
    if (mid == 8) {
      float side = sign(vL.y); float turnOn = step(0.2, abs(uTurn)) * step(0.0, side * uTurn) * step(0.5, fract(uTime * 1.6));
      float beacon = pow(max(0.0, cos(atan(vL.y, vL.x) - uTime * 5.0)), 6.0) * uBeacon;
      em = vec3(1.9, 0.6, 0.06) * (uBlink * 0.25 + turnOn * 2.2 + beacon * 1.8 + uHonk * 2.5);
    }
    if (mid == 12) em = vec3(1.4, 0.7, 0.2) * 0.5;
    if (mid == 13) { alb = vec3(0.01); rough = 0.06; metal = 0.2; cc = 1.0; }
  } else if (uMode == 1) {
    // clay: thumbprint ripples, tool marks, soft subsurface wrap, slightly waxy sheen
    float r1 = vnoise(vL * 55.0) * 0.6 + vnoise(vL * 140.0) * 0.4; r1 = mix(r1, sin(length(vL.xy - vec2(0.05, 0.02)) * 260.0) * 0.5 + 0.5, 0.18);
    float tool = vnoise(vL * vec3(18.0, 60.0, 18.0));
    if (mid == 21) { alb = vec3(0.86, 0.84, 0.8); rough = 0.22; cc = 1.0; em = vec3(0.01); }
    else if (mid == 22) { alb = vec3(0.004); rough = 0.05; cc = 1.0; }
    else if (mid == 25) { alb = vec3(0.75, 0.32, 0.3); rough = 0.6; }
    else { alb = uClay * (0.82 + 0.3 * r1 + 0.1 * tool); rough = 0.5 + 0.18 * r1; cc = 0.35; }
    if (mid != 22) N = normalize(Ng + 0.08 * vec3(r1 - 0.5, tool - 0.5, 0.5 - r1));
  } else {
    // antenna rod + glowing bead
    if (mid == 24) { alb = uBead; rough = 0.2; em = uBead * (1.2 + 2.0 * uHonk + 0.6 * sin(uTime * 6.0)); }
    else { alb = vec3(0.02); rough = 0.25; metal = 0.6; }
  }
  vec3 c = lightAll(vW, N, V, alb, rough, metal, cc) * ao;
  if (uMode == 0) { float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0); c += rim * (uSky * 0.55 + uGnd * 0.4) * ao * (0.35 + 0.65 * cc); }
  if (uMode == 1 && mid != 22) c += alb * mix(uGnd, uSky, 0.5) * 0.35 * (1.0 - max(dot(Ng, V), 0.0));
  c = c * uExp + em;
  vec3 s = toSrgb(c / (1.0 + c * 0.08));
  s += (h12(gl_FragCoord.xy + fract(uTime) * 517.0) - 0.5) * 0.022;
  o = vec4(s * uAlpha, uAlpha) * occ;
}`;

const GVS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aQ;
uniform mat4 uM; uniform vec2 uCam; uniform vec2 uFit; uniform vec4 uRect;
out vec3 vW; out vec2 vQ;
void main() {
  vec2 q = mix(uRect.xy, uRect.zw, aQ * 0.5 + 0.5); vQ = aQ;
  vec3 w = (uM * vec4(q, 0.006, 1.0)).xyz; vW = w;
  vec2 uv = vec2(0.5 + uCam.x * w.x / max(w.z, 0.1), 0.5 - uCam.y * w.y / max(w.z, 0.1));
  vec2 sc = (uv - 0.5) * uFit + 0.5;
  gl_Position = vec4(sc.x * 2.0 - 1.0, 1.0 - sc.y * 2.0, 0.999, 1.0);
}`;
const GFS = `#version 300 es
precision highp float; precision highp int;
in vec3 vW; in vec2 vQ;
uniform int uKind; uniform vec3 uCol; uniform float uK;
${COMMON}
out vec4 o;
void main() {
  float occ = ssr(0.6, 0.35, vW.z - sceneZ(vW)); if (occ < 0.004) discard;
  float r = length(vQ);
  if (uKind == 0) {
    float a = (ssr(1.0, 0.5, r) * 0.8 + ssr(0.6, 0.1, r) * 0.2) * uK * uAlpha;
    o = vec4(0.0, 0.0, 0.0, a);
  } else if (uKind == 1) {
    float along = vQ.x * 0.5 + 0.5; float side = abs(vQ.y) / (0.22 + along * 0.78);
    float a = pow(ssr(1.0, 0.0, side), 1.6) * ssr(0.0, 0.18, along) * pow(1.0 - along, 1.8) * uK * uAlpha;
    o = vec4(toSrgb(uCol * a * uExp) * 0.9, 0.0);
  } else if (uKind == 2) {
    float tread = step(0.45, fract(vQ.x * 3.5)) * 0.4 + 0.6;
    float a = ssr(0.14, 0.07, abs(abs(vQ.y) - 0.846)) * ssr(1.0, 0.7, abs(vQ.x)) * tread * uK;
    o = vec4(0.0, 0.0, 0.0, a * 0.32);
  } else {
    float ring = ssr(0.12, 0.0, abs(r - uK)) * (1.0 - uK) * step(r, 1.0);
    o = vec4(toSrgb(vec3(0.5, 0.55, 0.65) * ring * 0.18 * uExp), 0.0);
  }
  o *= occ;
}`;

const SVS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aQ;
uniform vec2 uFit; uniform vec4 uBox; uniform float uRot; uniform float uIar;
out vec2 vQ;
void main() {
  vQ = aQ; vec2 q = aQ * uBox.zw * vec2(uIar, 1.0); float c = cos(uRot), s = sin(uRot); q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  vec2 uv = uBox.xy + q * vec2(1.0 / uIar, 1.0);
  vec2 sc = (uv - 0.5) * uFit + 0.5;
  gl_Position = vec4(sc.x * 2.0 - 1.0, 1.0 - sc.y * 2.0, 0.0, 1.0);
}`;
const SFS = `#version 300 es
precision highp float; precision highp int;
in vec2 vQ;
uniform int uKind; uniform vec3 uCol; uniform vec2 uPup; uniform float uPupR; uniform float uLid; uniform sampler2D uTex; uniform float uAlpha;
out vec4 o;
float ssr(float e0, float e1, float x) { float t = clamp((x - e0) / (e1 - e0), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float sdHeart(vec2 p) { p.x = abs(p.x); if (p.y + p.x > 1.0) return sqrt(dot(p - vec2(0.25, 0.75), p - vec2(0.25, 0.75))) - sqrt(2.0) / 4.0;
  return sqrt(min(dot(p - vec2(0.0, 1.0), p - vec2(0.0, 1.0)), dot(p - 0.5 * max(p.x + p.y, 0.0), p - 0.5 * max(p.x + p.y, 0.0)))) * sign(p.x - p.y); }
float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
void main() {
  vec2 p = vQ;
  if (uKind <= 2) {
    p.y = -p.y;
    float d;
    if (uKind == 0) d = min(sdBox(p - vec2(0.0, 0.18), vec2(0.13, 0.42)), length(p - vec2(0.0, -0.58)) - 0.15);
    else if (uKind == 1) d = sdHeart(vec2(p.x, p.y) * 1.25 + vec2(0.0, 0.55)) / 1.25;
    else d = min(min(length((p - vec2(-0.25, -0.45)) * vec2(1.0, 1.35)) - 0.24, sdBox(p - vec2(-0.03, 0.05), vec2(0.06, 0.52))), sdBox(p - vec2(0.15, 0.5), vec2(0.2, 0.07)));
    float fill = ssr(0.03, -0.01, d); float edge = ssr(0.14, 0.09, d);
    vec3 col = mix(vec3(0.03), uCol, fill);
    o = vec4(col * edge * uAlpha, edge * uAlpha);
  } else if (uKind == 3) {
    float e = length(p); if (e > 1.0) discard;
    if (p.y < -1.0 + 2.0 * uLid) { o = vec4(uCol * uAlpha, uAlpha); return; }
    float pd = length((p - uPup) * vec2(1.0, 1.65)) - uPupR;
    float a = ssr(0.03, -0.01, pd);
    float glint = ssr(0.1, 0.0, length((p - uPup - vec2(-0.32, -0.2) * uPupR) * vec2(1.0, 1.65)) - uPupR * 0.2) * 0.85;
    o = vec4(vec3(glint) * a * uAlpha, a * uAlpha);
  } else if (uKind == 5) {
    float a = ssr(1.0, 0.92, length(p)); o = vec4(uCol * a * uAlpha, a * uAlpha);
  } else {
    vec4 t = texture(uTex, p * 0.5 + 0.5);
    o = vec4(uCol * t.rgb * t.a * uAlpha, t.a * uAlpha);
  }
}`;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => mul(a, 1 / (Math.hypot(...a) || 1));
const len = (a) => Math.hypot(...a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mat = (X, Y, Z, T) => new Float32Array([...X, 0, ...Y, 0, ...Z, 0, ...T, 1]);
function mm(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
  return o;
}
const T = (x, y, z) => mat([1, 0, 0], [0, 1, 0], [0, 0, 1], [x, y, z]);
const Rz = (a) => mat([Math.cos(a), Math.sin(a), 0], [-Math.sin(a), Math.cos(a), 0], [0, 0, 1], [0, 0, 0]);
const Ry = (a) => mat([Math.cos(a), 0, -Math.sin(a)], [0, 1, 0], [Math.sin(a), 0, Math.cos(a)], [0, 0, 0]);
const Rx = (a) => mat([1, 0, 0], [0, Math.cos(a), Math.sin(a)], [0, -Math.sin(a), Math.cos(a)], [0, 0, 0]);
const Sc = (x, y, z) => mat([x, 0, 0], [0, y, 0], [0, 0, z], [0, 0, 0]);
const about = (p, M) => mm(T(...p), mm(M, T(-p[0], -p[1], -p[2])));
const ZERO = new Float32Array(16);

function meshBuilder() {
  const V = [], I = [];
  const blob = (c, r, mat, part, seg = 18, squish = 0) => {
    const base = V.length / 12;
    for (let i = 0; i <= seg; i++) {
      const th = (i / seg) * Math.PI;
      for (let j = 0; j <= seg * 2; j++) {
        const ph = (j / (seg * 2)) * Math.PI * 2;
        const n = [Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)];
        const bulge = 1 + squish * (Math.sin(th * 3 + ph * 2) * 0.035 + Math.sin(ph * 5 + th) * 0.015);
        const p = [c[0] + n[0] * r[0] * bulge, c[1] + n[1] * r[1] * bulge, c[2] + n[2] * r[2] * bulge];
        V.push(...p, ...norm([n[0] / r[0], n[1] / r[1], n[2] / r[2]]), j / (seg * 2), i / seg, mat / 16, 1, 0, part);
      }
    }
    const row = seg * 2 + 1;
    for (let i = 0; i < seg; i++) for (let j = 0; j < seg * 2; j++) { const a = base + i * row + j, b = a + row; I.push(a, b, a + 1, a + 1, b, b + 1); }
  };
  const tube = (p0, p1, r, mat, part, seg = 8) => {
    const base = V.length / 12; const ax = norm(sub(p1, p0)); const u = norm(cross(ax, Math.abs(ax[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])); const v = cross(ax, u);
    for (let k = 0; k < 2; k++) for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2; const n = add(mul(u, Math.cos(a)), mul(v, Math.sin(a)));
      V.push(...add(k ? p1 : p0, mul(n, r)), ...n, j / seg, k, mat / 16, 1, 0, part);
    }
    for (let j = 0; j < seg; j++) { const a = base + j, b = base + seg + 1 + j; I.push(a, b, a + 1, a + 1, b, b + 1); }
  };
  return { blob, tube, done: () => { const vb = new Float32Array(V), ib = new Uint32Array(I); return { vb, ib, n: ib.length }; } };
}
// critter parts: 0 body, 1-4 legs, 5 tail, 6 pupils, 7 eye whites, 8/9 ears, 10 snout+nose, 11 tuft
const EYE_C = [0.168, 0, 0.238];
function buildCritter() {
  const m = meshBuilder();
  m.blob([0, 0, 0.165], [0.15, 0.125, 0.13], 20, 0, 26, 1);
  m.blob([0.11, 0, 0.205], [0.075, 0.085, 0.07], 20, 10, 18, 1);
  m.blob([0.178, 0, 0.205], [0.016, 0.022, 0.016], 22, 10, 10);
  m.blob([0.135, 0.075, 0.185], [0.02, 0.016, 0.014], 25, 0, 8);
  m.blob([0.135, -0.075, 0.185], [0.02, 0.016, 0.014], 25, 0, 8);
  m.blob([0.02, 0.072, 0.3], [0.032, 0.022, 0.06], 20, 8, 12);
  m.blob([0.02, -0.072, 0.3], [0.032, 0.022, 0.06], 20, 9, 12);
  m.blob([-0.02, 0.0, 0.3], [0.022, 0.016, 0.02], 20, 11, 8);
  m.blob([0.0, 0.018, 0.31], [0.016, 0.012, 0.024], 20, 11, 8);
  m.blob([-0.15, 0, 0.2], [0.05, 0.024, 0.024], 20, 5, 10);
  m.blob([0.17, 0.043, 0.238], [0.028, 0.03, 0.034], 21, 7, 14);
  m.blob([0.17, -0.043, 0.238], [0.028, 0.03, 0.034], 21, 7, 14);
  m.blob([0.195, 0.045, 0.236], [0.011, 0.016, 0.016], 22, 6, 10);
  m.blob([0.195, -0.041, 0.236], [0.011, 0.016, 0.016], 22, 6, 10);
  [[0.07, 0.065], [0.07, -0.065], [-0.07, 0.065], [-0.07, -0.065]].forEach(([x, y], k) => m.blob([x, y, 0.045], [0.036, 0.032, 0.05], 20, 1 + k, 12, 1));
  return m.done();
}
const ANT_SEG = 8, ANT_L = 0.06;
function buildAntenna() {
  const m = meshBuilder();
  for (let i = 0; i < ANT_SEG; i++) m.tube([0, 0, i * ANT_L], [0, 0, (i + 1) * ANT_L + 0.002], 0.0055 - i * 0.0004, 23, i, 6);
  m.blob([0, 0, ANT_SEG * ANT_L + 0.012], [0.016, 0.016, 0.016], 24, 8, 10);
  return m.done();
}

function planeHit(pl, cam, u, v) { const r = [(u - 0.5) / cam[0], -(v - 0.5) / cam[1], 1]; const t = pl.d / dot(pl.n, r); return t > 0 ? mul(r, t) : null; }
function catmull(pts, closed) {
  const out = []; const n = pts.length; const P = (i) => pts[closed ? (i + n) % n : clamp(i, 0, n - 1)];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    for (let k = 0; k < 24; k++) { const t = k / 24, t2 = t * t, t3 = t2 * t; out.push([0, 1, 2].map((a) => 0.5 * ((2 * p1[a]) + (-p0[a] + p2[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t2 + (-p0[a] + 3 * p1[a] - 3 * p2[a] + p3[a]) * t3))); }
  }
  const s = [0]; for (let i = 1; i < out.length; i++) s.push(s[i - 1] + len(sub(out[i], out[i - 1])));
  return { pts: out, s, total: s[s.length - 1] + (closed ? len(sub(out[0], out[out.length - 1])) : 0), closed };
}
function samplePath(path, d) {
  const L = path.total; d = path.closed ? ((d % L) + L) % L : clamp(d, 0, path.s[path.s.length - 1]);
  let lo = 0, hi = path.s.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (path.s[m] <= d) lo = m; else hi = m; }
  const a = path.pts[lo], b = path.pts[(lo + 1) % path.pts.length]; const seg = len(sub(b, a)) || 1e-6, t = clamp((d - path.s[lo]) / seg, 0, 1);
  return { p: add(a, mul(sub(b, a), t)), dir: norm(sub(b, a)) };
}

// tiny synth for honks, chirps and boops (only ever after a click)
let actx = null;
function blip(kind) {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const t = actx.currentTime, g = actx.createGain(); g.connect(actx.destination);
    const tone = (f0, f1, t0, d, type = 'sine', v = 0.06) => {
      const o = actx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t + t0); o.frequency.exponentialRampToValueAtTime(f1, t + t0 + d);
      const e = actx.createGain(); e.gain.setValueAtTime(0, t + t0); e.gain.linearRampToValueAtTime(v, t + t0 + 0.01); e.gain.exponentialRampToValueAtTime(0.0001, t + t0 + d);
      o.connect(e); e.connect(g); o.start(t + t0); o.stop(t + t0 + d + 0.02);
    };
    if (kind === 'honk') { tone(620, 600, 0, 0.14, 'square', 0.035); tone(780, 760, 0.17, 0.2, 'square', 0.035); }
    else if (kind === 'chirp') { tone(900, 1700, 0, 0.12); tone(1300, 2100, 0.13, 0.09, 'sine', 0.04); }
    else if (kind === 'boop') tone(420, 260, 0, 0.12, 'triangle', 0.05);
    else if (kind === 'go') { tone(520, 700, 0, 0.08, 'triangle', 0.04); tone(700, 940, 0.09, 0.08, 'triangle', 0.04); }
    else if (kind === 'spin') tone(300, 1200, 0, 0.5, 'sine', 0.03);
  } catch {}
}

export async function mountActors({ canvas, bundle, dir, getLights }) {
  const cfg = bundle.actors_layer; if (!cfg) return null;
  const cam = [cfg.fx, cfg.fy];
  const plate = bundle.plate_hi || bundle.size || [2752, 1536];
  const iar = plate[0] / plate[1];
  const side = { n: cfg.sidewalk.n, d: cfg.sidewalk.d };
  const up = norm(side.n);

  const ov = document.createElement('canvas');
  ov.id = 'actors-layer';
  ov.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;z-index:1';
  canvas.insertAdjacentElement('afterend', ov);
  const gl = ov.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, depth: true });
  if (!gl) { ov.remove(); throw new Error('WebGL2 is not available for the rover layer'); }

  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const prog = (vs, fs) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, a.name); } return { p, u }; };
  const P = prog(VS, FS), G = prog(GVS, GFS), SP = prog(SVS, SFS);

  const fetchBmp = async (f, data) => createImageBitmap(await (await fetch(dir + f)).blob(), data ? { premultiplyAlpha: 'none', colorSpaceConversion: 'none' } : {});
  const fx = cfg.logo_fx || null;
  const RD = cfg.rover_dir || 'scenes/shared/rover/';   // one shared copy of the 02A carrier, relative to the page
  const say = (msg) => { console.warn('[actors]', msg); let el = document.getElementById('actors-note'); if (!el) { el = document.createElement('div'); el.id = 'actors-note'; el.style.cssText = 'position:absolute;left:8px;top:8px;z-index:5;font:10px ui-monospace,Menlo,monospace;color:#fff;background:rgba(160,30,30,.8);padding:3px 6px;border-radius:2px;pointer-events:none'; canvas.parentElement.appendChild(el); } el.textContent = 'actors: ' + msg; };
  const soft = (pr, what) => pr.catch((e) => { say(what + ' failed: ' + (e?.message || e)); return null; });
  const bmpUrl = async (u, data) => { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); return createImageBitmap(await r.blob(), data ? { premultiplyAlpha: 'none', colorSpaceConversion: 'none' } : {}); };
  const isMesh = (ab) => ab && ab.byteLength > 16 && String.fromCharCode(...new Uint8Array(ab, 0, 8)) === 'HMESH001';
  const b64Url = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); const bin = atob((await r.text()).trim()); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
  async function loadMesh() {
    try { const u = await b64Url(RD + 'rover_mesh.b64.txt'); if (isMesh(u.buffer)) return u.buffer; } catch {}
    try {                                   // PNG-packed copy (hosts that refuse raw binaries)
      const bmp = await bmpUrl(RD + 'rover_mesh.png', true);
      const c = new OffscreenCanvas(bmp.width, bmp.height); const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
      const px = x.getImageData(0, 0, bmp.width, bmp.height).data; const rgb = new Uint8Array((px.length / 4) * 3);
      for (let i = 0, j = 0; i < px.length; i += 4, j += 3) { rgb[j] = px[i]; rgb[j + 1] = px[i + 1]; rgb[j + 2] = px[i + 2]; }
      const n = (rgb[0] | (rgb[1] << 8) | (rgb[2] << 16) | (rgb[3] << 24)) >>> 0; const ab = rgb.slice(4, 4 + n).buffer;
      if (isMesh(ab)) return ab;
    } catch {}
    const r = await fetch(RD + 'carrier_agv_guided.hmesh'); const ab = r.ok ? await r.arrayBuffer() : null;
    if (!isMesh(ab)) throw new Error('rover mesh not found'); return ab;
  }
  const [depthRaw, hm, albBmp, nrmBmp, ormBmp, fxBmp] = await Promise.all([
    cfg.depth_b64 ? b64Url(dir + cfg.depth_b64.file).catch(() => null) : null,
    soft(loadMesh(), 'rover mesh'),
    soft(bmpUrl(RD + 'rover_albedo.jpg'), 'rover albedo'),
    bmpUrl(RD + 'rover_normal.png', true).catch(() => null),
    bmpUrl(RD + 'rover_orm.png', true).catch(() => null),
    fx?.tex ? fetchBmp(fx.tex, true).catch(() => null) : null,
  ]);

  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  const tex2d = (bmp, nearest) => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
    const f = nearest ? gl.NEAREST : gl.LINEAR;
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, f], [gl.TEXTURE_MAG_FILTER, f], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  };
  // metric depth (metres) as a linear-filtered float texture, so occlusion edges come out soft, not stair-stepped
  const depthTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, depthTex);
  const dOk0 = depthRaw && cfg.depth_b64 && depthRaw.length === cfg.depth_b64.w * cfg.depth_b64.h * 2;
  let depthM = new Float32Array([1e4]), dTW = 1, dTH = 1;
  if (dOk0) { dTW = cfg.depth_b64.w; dTH = cfg.depth_b64.h; depthM = new Float32Array(dTW * dTH); for (let i = 0; i < depthM.length; i++) depthM[i] = (depthRaw[2 * i] * 256 + depthRaw[2 * i + 1]) / 1000; }
  else say('no depth map, drawing without occlusion');
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, dTW, dTH, 0, gl.RED, gl.FLOAT, depthM);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  const fxTex = fxBmp ? tex2d(fxBmp, false) : null;
  const cv = document.createElement('canvas'); const cx = cv.getContext('2d', { willReadFrequently: true });
  const arr = (bmp, fallback) => {
    const ts = 512; cv.width = ts; cv.height = ts;
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 10, gl.RGBA8, ts, ts, 8);
    for (let l = 0; l < 8; l++) {
      if (bmp) { const tw = Math.floor(bmp.width / 4), th = Math.floor(bmp.height / 2); cx.drawImage(bmp, (l % 4) * tw, Math.floor(l / 4) * th, tw, th, 0, 0, ts, ts); }
      else { cx.fillStyle = fallback; cx.fillRect(0, 0, ts, ts); }
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, l, ts, ts, 1, gl.RGBA, gl.UNSIGNED_BYTE, cx.getImageData(0, 0, ts, ts));
    }
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
    return t;
  };
  const albTex = arr(albBmp, 'rgb(120,120,120)'), nrmTex = arr(nrmBmp, 'rgb(128,128,255)'), ormTex = arr(ormBmp, 'rgb(255,128,0)');

  const meshVao = (vb, ib) => {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, vb, gl.STATIC_DRAW);
    [[0, 3, 0], [1, 3, 12], [2, 2, 24], [3, 4, 32]].forEach(([l, n, o]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 48, o); });
    const e = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, e); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ib, gl.STATIC_DRAW);
    gl.bindVertexArray(null); return vao;
  };
  let roverVao = null, roverN = 0;
  if (hm) { const dv = new DataView(hm); const nv = dv.getUint32(8, true), nt = dv.getUint32(12, true); roverVao = meshVao(new Float32Array(hm, 16, nv * 12), new Uint32Array(hm.slice(16 + nv * 48, 16 + nv * 48 + nt * 12))); roverN = nt * 3; }
  const cm = buildCritter(); const critVao = meshVao(cm.vb, cm.ib);
  const am = buildAntenna(); const antVao = meshVao(am.vb, am.ib);
  const quadVao = gl.createVertexArray(); gl.bindVertexArray(quadVao);
  const qb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, qb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);

  // ---------- world ----------
  const toG = (uv) => planeHit(side, cam, uv[0], uv[1]);
  const uvOf = (p) => [0.5 + cam[0] * p[0] / p[2], 0.5 - cam[1] * p[1] / p[2]];
  const patrolPath = catmull(cfg.patrol_uv.map(toG), true);
  const awayPt = toG(cfg.away_uv), parkPt = toG(cfg.park_uv);
  const zone = cfg.walk_uv;
  const [gw, gh, gs] = cfg.walk_grid;
  const walkAt = (u, v) => { const x = Math.floor(u * gw), y = Math.floor(v * gh); return x >= 0 && y >= 0 && x < gw && y < gh && gs.charCodeAt(y * gw + x) === 49; };
  const inZone = (p) => { const [u, v] = uvOf(p); return walkAt(u, v); };
  const roamable = (p) => { const [u, v] = uvOf(p); return walkAt(u, v) && u > zone[0] && u < zone[2] && v > zone[1] && v < zone[3]; };
  const randZone = () => { for (let i = 0; i < 80; i++) { const p = toG([zone[0] + Math.random() * (zone[2] - zone[0]), zone[1] + Math.random() * (zone[3] - zone[1])]); if (p && p[2] > 3 && roamable(p)) return p; } return parkPt; };
  const dW = cfg.depth_b64?.w, dH = cfg.depth_b64?.h, dOk = depthRaw && depthRaw.length === dW * dH * 2;
  const groundK = (p) => {                 // scale along the view ray so p lands on the photographed ground
    if (!dOk) return 1; const [u, v] = uvOf(p); const x = Math.floor(u * dW), y = Math.floor(v * dH);
    if (x < 0 || y < 0 || x >= dW || y >= dH) return 1; const z = depthM[y * dW + x];
    const k = z / p[2]; return Math.abs(k - 1) < 0.06 ? k : 1;
  };
  let gk = 1;
  const frame = (p, f) => { const fw = norm(sub(f, mul(up, dot(f, up)))); const lf = cross(up, fw); return mat(fw, lf, up, p); };
  const emotes = [], ripples = [], tracks = [];
  const emote = (p, kind, life = 1.4) => { if (emotes.length < 24) emotes.push({ p, kind, t0: performance.now() / 1000, life }); };
  const ripple = (p) => { if (ripples.length < 40) ripples.push({ p, t0: performance.now() / 1000 }); };

  const crits = [];
  const rv = {
    mode: 'patrol', s: null, pos: samplePath(patrolPath, 0).p, head: samplePath(patrolPath, 0).dir, v: 0, vmax: 0.75, steer: 0, spin: 0,
    target: null, idle: 0, lights: 1, honkT: -9, paint: cfg.paint ?? 0, cargo: 1, alpha: 1, pause: 0, acc: 0, yawRate: 0,
    ant: [0, 0], antV: [0, 0], trackD: 0,
  };
  const stops = (cfg.stops_uv || []).map(toG);
  function roverTarget(dt) {
    if (rv.mode === 'patrol') {
      if (rv.s === null) { let best = 0, bd = 1e9; for (let i = 0; i < patrolPath.pts.length; i += 2) { const d = len(sub(patrolPath.pts[i], rv.pos)); if (d < bd) { bd = d; best = patrolPath.s[i]; } } rv.s = best; }
      for (const sp of stops) if (len(sub(sp, rv.pos)) < 0.35 && rv.pause <= 0 && rv.lastStop !== sp) { rv.pause = 4.5; rv.lastStop = sp; setTimeout(() => { rv.cargo = 1 - rv.cargo; emote(add(rv.pos, mul(up, 0.95)), 1, 1.6); }, 1800); }
      if (rv.pause > 0) { rv.pause -= dt; return { p: rv.pos, stop: true }; }
      rv.s += Math.max(rv.v, 0.05) * dt;
      if (rv.lastStop && len(sub(rv.lastStop, rv.pos)) > 1.2) rv.lastStop = null;
      return { p: samplePath(patrolPath, rv.s + 0.9).p };
    }
    if (rv.mode === 'goto' || rv.mode === 'park') return { p: rv.target, arrive: true };
    if (rv.mode === 'away') return { p: awayPt, arrive: true };
    return { p: rv.pos, stop: true };
  }
  function stepRover(dt) {
    const tg = roverTarget(dt);
    const to = sub(tg.p, rv.pos); const dist = len(to);
    let want = tg.stop ? 0 : rv.vmax;
    if (tg.arrive) { want = Math.min(rv.vmax, Math.sqrt(Math.max(0, dist - 0.05) * 1.2)); if (dist < 0.12) { want = 0; if (rv.mode === 'goto') { rv.idle += dt; if (rv.idle > 6) { rv.mode = 'patrol'; rv.s = null; rv.idle = 0; } } } }
    for (const c of crits) { const d = sub(c.pos, rv.pos); const ahead = dot(d, rv.head); if (ahead > 0.3 && ahead < 1.1 && Math.abs(dot(d, cross(up, rv.head))) < 0.45) want = Math.min(want, 0.08); }
    const acc = clamp((want - rv.v) * 2.2, -1.4, 0.9); rv.v = clamp(rv.v + acc * dt, 0, 1.6); rv.acc += (acc - rv.acc) * Math.min(1, dt * 8);
    rv.yawRate = 0;
    if (dist > 0.05 && (rv.v > 0.02 || want > 0)) {
      const fw = norm(sub(to, mul(up, dot(to, up)))); const lf = cross(up, rv.head);
      const ang = Math.atan2(dot(fw, lf), dot(fw, rv.head));
      rv.yawRate = clamp(ang * 2.2, -1.4, 1.4) * clamp(rv.v / 0.3, 0.25, 1);
      const a = rv.yawRate * dt; rv.head = norm(add(mul(rv.head, Math.cos(a)), mul(lf, Math.sin(a))));
      rv.steer += (clamp(Math.atan(0.69 * rv.yawRate / Math.max(rv.v, 0.15)), -0.55, 0.55) - rv.steer) * Math.min(1, dt * 6);
    }
    rv.pos = add(rv.pos, mul(rv.head, rv.v * dt));
    rv.spin += (rv.v * dt) / R_TIRE;
    rv.trackD += rv.v * dt;
    if (rv.trackD > 0.09) { rv.trackD = 0; tracks.push({ M: frame(mul(rv.pos, gk), rv.head), t0: performance.now() / 1000 }); if (tracks.length > 90) tracks.shift(); }
    const lat = rv.v * rv.yawRate;
    for (let k = 0; k < 2; k++) { const f = (k === 0 ? rv.acc : lat) * -0.9; rv.antV[k] += (f - rv.ant[k] * 38 - rv.antV[k] * 3.2) * dt; rv.ant[k] += rv.antV[k] * dt; }
    gk += (groundK(rv.pos) - gk) * Math.min(1, dt * 5);
    rv.alpha += ((rv.mode === 'away' && len(sub(awayPt, rv.pos)) < 0.4 ? 0 : 1) - rv.alpha) * Math.min(1, dt * 2);
  }
  function roverBody(t) {
    const W = frame(mul(rv.pos, gk), rv.head);
    const pitch = clamp(-rv.acc * 0.02, -0.035, 0.035), roll = clamp(rv.v * rv.yawRate * 0.03, -0.03, 0.03);
    const bob = Math.sin(t * 23) * 0.0016 * Math.min(1, rv.v * 2) + (rv.v < 0.02 ? Math.sin(t * 1.4) * 0.0008 : 0);
    return { W, body: mm(W, mm(T(0, 0, bob), mm(Ry(pitch), Rx(roll)))) };
  }
  function roverParts(t) {
    const { W, body } = roverBody(t);
    const out = new Float32Array(26 * 16); const put = (i, M) => out.set(M, i * 16);
    put(0, body); for (let i = 1; i <= 16; i++) put(i, body);
    put(25, rv.cargo ? body : ZERO);
    [[0.345, 0.33], [0.345, -0.33], [-0.345, 0.33], [-0.345, -0.33]].forEach(([x, y], k) => {
      const st = k < 2 ? rv.steer : -rv.steer * 0.4;
      put(17 + k, mm(W, about([x, y * 0.86, 0.165], Rz(st))));
      put(21 + k, mm(W, mm(T(x, y, 0.165), mm(Rz(st), mm(Ry(rv.spin), T(-x, -y, -0.165))))));
    });
    return out;
  }
  function antennaParts(t) {
    const { body } = roverBody(t);
    const out = new Float32Array(26 * 16); let M = mm(body, T(-0.44, 0.24, 0.735));
    for (let i = 0; i < ANT_SEG; i++) {
      const k = (i + 1) / ANT_SEG; const wob = Math.sin(t * 7 + i) * 0.004 * (1 + rv.v);
      M = mm(M, about([0, 0, i * ANT_L], mm(Ry(rv.ant[0] * k * 0.5 + wob), Rx(-rv.ant[1] * k * 0.5))));
      out.set(M, i * 16);
    }
    out.set(M, 8 * 16);
    return out;
  }

  let critMode = 'wander', clayIdx = 0;
  const newCrit = (i) => ({ pos: randZone(), head: norm([Math.random() - 0.5, 0, Math.random() - 0.5]), tgt: randZone(), v: 0, ph: Math.random() * 6, jump: 0, wait: Math.random() * 2, clay: (clayIdx + i) % CLAYS.length, scale: 0.85 + Math.random() * 0.35, spinT: 0, alpha: 0, blinkT: 2 + Math.random() * 3, blink: 0, ear: [0, 0], earT: Math.random() * 3, scared: 0, sit: 0, idleT: 0, lastEmote: -9, squash: 0 });
  for (let i = 0; i < (cfg.critters ?? 2); i++) crits.push(newCrit(i));
  function stepCrit(c, dt, t, i) {
    c.alpha = Math.min(1, c.alpha + dt * 1.5);
    const dr = len(sub(rv.pos, c.pos));
    let speed = 0.32, goal = c.tgt;
    if (critMode === 'window' && cfg.window_spot_uv) goal = toG([cfg.window_spot_uv[0] + (i - crits.length / 2) * 0.035, cfg.window_spot_uv[1]]);
    if (critMode === 'follow') { goal = add(rv.pos, mul(rv.head, -0.95 - i * 0.42)); speed = Math.max(0.3, rv.v * 1.25); }
    if (critMode === 'dance') { c.spinT += dt; speed = 0; }
    const scaredNow = dr < 1.5 && rv.alpha > 0.5 && rv.v > 0.1 && critMode !== 'follow';
    if (scaredNow) { goal = add(c.pos, mul(norm(sub(c.pos, rv.pos)), 1.5)); speed = 1.1; if (!inZone(goal)) goal = randZone(); if (t - c.lastEmote > 3) { emote(add(c.pos, mul(up, 0.42 * c.scale)), 0, 1.1); c.lastEmote = t; c.jump = 0.45; } }
    c.scared = scaredNow ? 1 : Math.max(0, c.scared - dt);
    const to = sub(goal, c.pos); const d = len(to);
    if (d < 0.08 && critMode === 'wander') { c.wait -= dt; if (c.wait < 0) { c.tgt = randZone(); c.wait = 1 + Math.random() * 4; } speed = 0; }
    if (d < 0.08) speed = 0;
    c.v += (speed - c.v) * Math.min(1, dt * 4);
    if (d > 0.02) {
      const fw = norm(sub(to, mul(up, dot(to, up)))); const lf = cross(up, c.head);
      const a = clamp(Math.atan2(dot(fw, lf), dot(fw, c.head)) * 4, -5, 5) * dt;
      c.head = norm(add(mul(c.head, Math.cos(a)), mul(lf, Math.sin(a))));
    }
    if (critMode === 'window' && d < 0.1 && cfg.window_face_uv) { const f = sub(toG(cfg.window_face_uv), c.pos); const fw = norm(sub(f, mul(up, dot(f, up)))); c.head = norm(add(mul(c.head, 0.9), mul(fw, 0.1))); if (t - c.lastEmote > 4 + i) { emote(add(c.pos, mul(up, 0.42 * c.scale)), 1, 1.5); c.lastEmote = t; } }
    if (critMode === 'dance' && t - c.lastEmote > 1.6 + i * 0.3) { emote(add(c.pos, mul(up, 0.45 * c.scale)), 2, 1.3); c.lastEmote = t; }
    c.pos = add(c.pos, mul(c.head, c.v * dt));
    const prevPh = c.ph; c.ph += dt * (4 + c.v * 22);
    if (c.v > 0.5 && Math.floor(prevPh / Math.PI) !== Math.floor(c.ph / Math.PI)) ripple(c.pos);
    const wasAir = c.jump > 0; c.jump = Math.max(0, c.jump - dt);
    if (wasAir && c.jump === 0) { ripple(c.pos); c.squash = 1; }
    c.squash = Math.max(0, c.squash - dt * 4);
    c.blinkT -= dt; if (c.blinkT < 0) { c.blink = 1; c.blinkT = 1.5 + Math.random() * 4 + (Math.random() < 0.2 ? -1.3 : 0); }
    c.blink = Math.max(0, c.blink - dt * 7);
    c.earT -= dt; if (c.earT < 0) { c.ear[Math.random() < 0.5 ? 0 : 1] = 1; c.earT = 1 + Math.random() * 3.5; }
    c.ear = c.ear.map((e) => Math.max(0, e - dt * 5));
    c.idleT = c.v < 0.03 ? c.idleT + dt : 0;
    c.sit += ((c.idleT > 2.5 && critMode !== 'dance' ? 1 : 0) - c.sit) * Math.min(1, dt * 3);
  }
  function critParts(c, t) {
    const air = c.jump > 0 ? Math.sin((1 - c.jump / 0.6) * Math.PI) : 0;
    const hopH = Math.abs(Math.sin(c.ph)) * Math.min(1, c.v * 4) * 0.045 + air * 0.28;
    let hd = c.head;
    if (critMode === 'dance') { const a = c.spinT * 5; const lf = cross(up, hd); hd = norm(add(mul(hd, Math.cos(a)), mul(lf, Math.sin(a)))); }
    const dance = critMode === 'dance' ? Math.abs(Math.sin(c.spinT * 9)) * 0.06 : 0;
    const W = mm(frame(add(c.pos, mul(up, hopH + dance)), hd), Sc(c.scale, c.scale, c.scale));
    const breathe = 1 + Math.sin(t * 2.6 + c.ph) * 0.018;
    const sq = (1 + Math.sin(c.ph * 2) * 0.04 * Math.min(1, c.v * 4)) * (1 - c.squash * 0.28) * (1 + air * 0.18) * breathe * (1 - c.sit * 0.1);
    const body = mm(W, mm(T(0, 0, -c.sit * 0.03), mm(Ry(-c.sit * 0.12 + (c.scared ? 0.12 : 0)), Sc(1 / Math.sqrt(sq), 1 / Math.sqrt(sq), sq))));
    const out = new Float32Array(26 * 16);
    out.set(body, 0);
    const swing = Math.sin(c.ph) * 0.6 * Math.min(1, c.v * 4);
    [[0.07, 0.065], [0.07, -0.065], [-0.07, 0.065], [-0.07, -0.065]].forEach(([x, y], k) => {
      const s = (k === 0 || k === 3) ? swing : -swing;
      const tuck = c.sit * (k < 2 ? -0.3 : 0.6) + air * 0.5;
      out.set(mm(W, about([x, y, 0.09], Ry(s + tuck))), (1 + k) * 16);
    });
    out.set(mm(body, about([-0.13, 0, 0.2], Rz(Math.sin(t * (critMode === 'dance' ? 18 : 9) + c.ph) * (0.5 + c.scared)))), 5 * 16);
    const rl = sub(rv.pos, c.pos); const lfC = cross(up, hd);
    const lookY = dot(rl, rl) < 16 ? clamp(dot(norm(rl), lfC), -1, 1) * 0.012 : Math.sin(t * 0.7 + c.ph) * 0.01;
    const eyes = mm(body, about(EYE_C, Sc(1, 1, 1 - c.blink * 0.9)));
    out.set(mm(eyes, T(0, lookY, 0)), 6 * 16);
    out.set(eyes, 7 * 16);
    out.set(mm(body, about([0.02, 0.072, 0.26], Rx(-c.ear[0] * 0.5 - c.scared * 0.4))), 8 * 16);
    out.set(mm(body, about([0.02, -0.072, 0.26], Rx(c.ear[1] * 0.5 + c.scared * 0.4))), 9 * 16);
    out.set(mm(body, T(0, 0, Math.sin(t * 11 + c.ph) * 0.003 * (c.v < 0.05 ? 1 : 0))), 10 * 16);
    out.set(mm(body, about([0, 0, 0.29], Rx(Math.sin(t * 3 + c.ph) * 0.15 + air * 0.6))), 11 * 16);
    return out;
  }

  // scene lamps follow their dial; orbs dropped from the fx panel (lv.extra) light the rover too
  const lightsFor = (lv) => {
    const cal = cfg.lit_cal ? 1 : cfg.amb ? 0.6 : 1;
    const L = cfg.lights.map((l) => ({ p: l.p, c: mul(l.c, cal * (l.channel === 'far' ? (lv.far ?? 1) : l.channel === 'wall' ? (lv.wall ?? 1) : 1)) }));
    const ex = (lv.extra || []).slice(0, 3);
    return [...L.slice(0, 6 - ex.length), ...ex];
  };
  const logo = { spin: 0, spinV: 0, dizzy: 0, blink: 0, blinkT: 3 };

  // ---------- input ----------
  const toPlateUv = (ev) => {
    const r = canvas.getBoundingClientRect(); const ar = r.width / r.height; const fit = ar > iar ? [1, ar / iar] : [iar / ar, 1];
    return [((ev.clientX - r.left) / r.width - 0.5) / fit[0] + 0.5, ((ev.clientY - r.top) / r.height - 0.5) / fit[1] + 0.5];
  };
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY, performance.now()]; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 8 || performance.now() - down[2] > 600) return;
    const uv = toPlateUv(e);
    if (fx?.kind === 'googly' && fx.eyes.some((ey) => Math.hypot((uv[0] - ey.c[0]) / ey.r[0], (uv[1] - ey.c[1]) / ey.r[1]) < 1.3)) { logo.dizzy = 2.2; blip('spin'); return; }
    if (fx?.kind === 'spin' && Math.hypot((uv[0] - fx.c[0]) * iar, uv[1] - fx.c[1]) < fx.size_px[1] * 1.2) { logo.spinV = 14; blip('spin'); return; }
    for (const c of crits) { const [u, v] = uvOf(add(c.pos, mul(up, 0.15 * c.scale))); if (Math.hypot((u - uv[0]) * iar, v - uv[1]) < 0.035) { c.jump = 0.6; blip('chirp'); emote(add(c.pos, mul(up, 0.45 * c.scale)), 1, 1.2); return; } }
    const p = toG(uv);
    if (p && uv[1] > 0.55) { api.rover.goto(uv); blip('go'); }
  });

  // ---------- render ----------
  let raf = 0, last = performance.now(), dead = false, lastTf = null;
  function draw() {
    if (dead) return;
    raf = requestAnimationFrame(draw);
    const now = performance.now(); const dt = Math.min(0.05, (now - last) / 1000); last = now; const t = now / 1000;
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    const w = Math.max(1, Math.round(ov.clientWidth * dpr)), h = Math.max(1, Math.round(ov.clientHeight * dpr));
    if (ov.width !== w || ov.height !== h) { ov.width = w; ov.height = h; }
    const tf = canvas.style.transform || ''; if (tf !== lastTf) { ov.style.transform = tf; lastTf = tf; }
    stepRover(dt); crits.forEach((c, i) => stepCrit(c, dt, t, i));
    const ar = w / h, fit = ar > iar ? [1, ar / iar] : [iar / ar, 1];
    const lv = getLights?.() || {}; const L = lightsFor(lv);
    const exp = (cfg.exposure ?? 1) * (bundle.stream?.camera?.iso ?? 1);
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, depthTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, albTex);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D_ARRAY, nrmTex);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D_ARRAY, ormTex);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, fxTex);
    const A = cfg.amb, kw = clamp(lv.wall ?? 1, 0, 1.5), kf = clamp(lv.far ?? 1, 0, 1.5);
    const sky = A ? [0, 1, 2].map((i) => (cfg.lit_cal ? A.base[i] * 0.55 + A.wall[i] * 0.35 * kw + A.far[i] * 0.5 * kf : A.base[i] + A.wall[i] * kw + A.far[i] * kf)) : cfg.sky, gnd = A ? sky.map((v) => v * 0.32) : cfg.ground_bounce;
    const lp = new Float32Array(18), lc = new Float32Array(18); L.forEach((l, i) => { lp.set(l.p, i * 3); lc.set(l.c, i * 3); });
    const common = (U) => {
      gl.uniform1i(U.uDepth, 0); gl.uniform2fv(U.uCam, cam); gl.uniform2fv(U.uFit, fit); gl.uniform1f(U.uTime, t);
      gl.uniform1i(U.uNL, L.length); gl.uniform3fv(U.uLP, lp); gl.uniform3fv(U.uLC, lc);
      gl.uniform3fv(U.uSky, sky); gl.uniform3fv(U.uGnd, gnd); gl.uniform1f(U.uExp, exp);
    };
    gl.useProgram(G.p); common(G.u); gl.bindVertexArray(quadVao); gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const ground = (M, rect, kind, k, col, alpha) => { gl.uniformMatrix4fv(G.u.uM, false, M); gl.uniform4fv(G.u.uRect, rect); gl.uniform1i(G.u.uKind, kind); gl.uniform1f(G.u.uK, k); gl.uniform3fv(G.u.uCol, col || [0, 0, 0]); gl.uniform1f(G.u.uAlpha, alpha); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
    while (tracks.length && t - tracks[0].t0 > 16) tracks.shift();
    for (const tr of tracks) { const k = 1 - (t - tr.t0) / 16; ground(tr.M, [-0.06, -0.39, 0.06, 0.39], 2, k * k, null, 1); }
    for (let i = ripples.length - 1; i >= 0; i--) { const a = (t - ripples[i].t0) / 1.1; if (a > 1) { ripples.splice(i, 1); continue; } ground(frame(ripples[i].p, [0, 0, 1]), [-0.28, -0.28, 0.28, 0.28], 3, a, null, 1); }
    const RW = frame(mul(rv.pos, gk), rv.head);
    ground(RW, [-1.0, -0.78, 1.0, 0.78], 0, 0.78, null, rv.alpha);
    for (const c of crits) { const air = c.jump > 0 ? Math.sin((1 - c.jump / 0.6) * Math.PI) : 0; ground(frame(c.pos, c.head), [-0.19 * c.scale, -0.15 * c.scale, 0.19 * c.scale, 0.15 * c.scale], 0, 0.6 * (1 - air * 0.6), null, c.alpha); }
    const honk = Math.max(0, 1 - (t - rv.honkT) * 2.5);
    if (rv.lights > 0) ground(RW, [0.5, -1.4, 4.6, 1.4], 1, 0.24 * rv.lights * (1 + 1.2 * honk), [1.0, 0.92, 0.8], rv.alpha);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.CULL_FACE);
    gl.useProgram(P.p); common(P.u); gl.uniform1i(P.u.uAlb, 1); gl.uniform1i(P.u.uNrm, 2); gl.uniform1i(P.u.uOrm, 3);
    gl.uniform1f(P.u.uHead, rv.lights); gl.uniform1f(P.u.uBlink, Math.sin(t * 5) > 0.3 ? 1 : 0.15); gl.uniform1f(P.u.uHonk, honk);
    gl.uniform1f(P.u.uBrake, clamp(-rv.acc * 1.5, 0, 1) + (rv.v < 0.02 ? 0.3 : 0)); gl.uniform1f(P.u.uTurn, clamp(rv.yawRate * 1.5, -1, 1)); gl.uniform1f(P.u.uBeacon, rv.v > 0.05 || rv.pause > 0 ? 1 : 0.3);
    gl.uniform3fv(P.u.uPaint, PAINTS[rv.paint].c); gl.uniform3fv(P.u.uBead, cfg.bead || [1.0, 0.45, 0.25]);
    gl.uniform1i(P.u.uMode, 0); gl.uniform1f(P.u.uAlpha, rv.alpha);
    if (rv.alpha > 0.01 && roverVao) {
      gl.uniformMatrix4fv(P.u.uParts, false, roverParts(t)); gl.bindVertexArray(roverVao); gl.drawElements(gl.TRIANGLES, roverN, gl.UNSIGNED_INT, 0);
      if (cfg.antenna !== false) { gl.uniform1i(P.u.uMode, 2); gl.uniformMatrix4fv(P.u.uParts, false, antennaParts(t)); gl.bindVertexArray(antVao); gl.drawElements(gl.TRIANGLES, am.n, gl.UNSIGNED_INT, 0); }
    }
    gl.uniform1i(P.u.uMode, 1); gl.bindVertexArray(critVao);
    for (const c of crits) { gl.uniform3fv(P.u.uClay, CLAYS[c.clay].c); gl.uniform1f(P.u.uAlpha, c.alpha); gl.uniformMatrix4fv(P.u.uParts, false, critParts(c, t)); gl.drawElements(gl.TRIANGLES, cm.n, gl.UNSIGNED_INT, 0); }
    gl.disable(gl.DEPTH_TEST); gl.useProgram(SP.p); gl.bindVertexArray(quadVao); gl.uniform2fv(SP.u.uFit, fit); gl.uniform1i(SP.u.uTex, 4); gl.uniform1f(SP.u.uIar, iar);
    const sprite = (box, rot, kind, col, alpha, extra) => { gl.uniform4fv(SP.u.uBox, box); gl.uniform1f(SP.u.uRot, rot); gl.uniform1i(SP.u.uKind, kind); gl.uniform3fv(SP.u.uCol, col); gl.uniform1f(SP.u.uAlpha, alpha); extra?.(); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
    const signI = clamp(lv.far ?? 1, 0, 1.2);
    if (fx?.kind === 'googly') {
      logo.blinkT -= dt; if (logo.blinkT < 0) { logo.blink = 1; logo.blinkT = 2.5 + Math.random() * 4; } logo.blink = Math.max(0, logo.blink - dt * 6);
      logo.dizzy = Math.max(0, logo.dizzy - dt);
      const tgt = rv.alpha > 0.5 ? uvOf(add(rv.pos, mul(up, 0.4))) : [0.5, 0.8];
      const lid = Math.min(1, logo.blink * 1.6);
      const lidCol = mul(fx.lid || [1.0, 0.8, 0.12], 0.3 + 0.7 * Math.min(1, signI));
      fx.eyes.forEach((ey, k) => {
        let d = [(tgt[0] - ey.c[0]) * iar, (tgt[1] - ey.c[1])]; const dl = Math.hypot(...d) || 1; d = [d[0] / dl, d[1] / dl];
        if (logo.dizzy > 0) { const a = t * 14 + k * Math.PI; d = [Math.cos(a), Math.sin(a)]; }
        const pr = ey.pupil / ey.r[0]; const reach = 1 - pr * 1.25;
        // ellipse box in plate uv: half-extent r[0] wide (scaled by iar in the VS), r[1] tall
        sprite([ey.c[0], ey.c[1], ey.r[0], ey.r[1]], 0, 3, lidCol, 1, () => { gl.uniform2fv(SP.u.uPup, [d[0] * reach, d[1] * (1 - pr * 0.606 * 1.25)]); gl.uniform1f(SP.u.uPupR, pr); gl.uniform1f(SP.u.uLid, lid); });
      });
    } else if (fx?.kind === 'spin' && fxTex) {
      if (honk > 0.9) logo.spinV = Math.max(logo.spinV, 10);
      if (logo.spinV > 0.3) {
        logo.spinV *= Math.exp(-dt * 0.9); logo.spin += logo.spinV * dt;
        if (logo.spinV < 1.2) { const step = Math.PI / 3; const tgt = Math.round(logo.spin / step) * step; logo.spin += (tgt - logo.spin) * Math.min(1, dt * 6); if (Math.abs(tgt - logo.spin) < 0.01) logo.spinV = 0; }
        const hw = fx.size_px[0] * 0.5, hh = fx.size_px[1] * 0.5, lit = 0.22 + 0.78 * Math.min(1, signI);
        sprite([fx.c[0], fx.c[1], hw * 1.12, hh * 1.12], 0, 5, fx.bg || [0.1, 0.1, 0.1], 1);
        sprite([fx.c[0], fx.c[1], hw, hh], logo.spin, 4, [lit, lit, lit], 1);
      }
    }
    for (let i = emotes.length - 1; i >= 0; i--) {
      const e = emotes[i]; const a = (t - e.t0) / e.life; if (a > 1) { emotes.splice(i, 1); continue; }
      const pop = a < 0.15 ? a / 0.15 * 1.25 : a < 0.25 ? 1.25 - (a - 0.15) * 2.5 : 1; const fade = a > 0.75 ? 1 - (a - 0.75) * 4 : 1;
      const [u, v] = uvOf(add(e.p, mul(up, a * 0.12))); const size = 0.16 / e.p[2] * pop;
      const col = e.kind === 0 ? [1.0, 0.86, 0.2] : e.kind === 1 ? [1.0, 0.42, 0.42] : [0.95, 0.95, 0.95];
      sprite([u, v, size * cam[0], size * cam[1]], Math.sin(t * 6 + i) * 0.12, e.kind, col, fade);
    }
    gl.bindVertexArray(null);
  }
  draw();

  const api = {
    rover: {
      patrol: () => { rv.mode = 'patrol'; rv.s = null; },
      park: () => { rv.mode = 'park'; rv.target = parkPt; },
      away: () => { rv.mode = 'away'; },
      teleport: (uv) => { const p = toG(uv); if (p) { rv.pos = p; rv.mode = 'park'; rv.target = p; } },
      goto: (uv0) => { let uv = uv0; if (!walkAt(uv[0], uv[1])) { let bd = 1e9; for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (gs.charCodeAt(y * gw + x) === 49) { const d = ((x + 0.5) / gw - uv0[0]) ** 2 + (((y + 0.5) / gh - uv0[1]) * 0.6) ** 2; if (d < bd) { bd = d; uv = [(x + 0.5) / gw, (y + 0.5) / gh]; } } if (bd > 0.01) return; }
        const p = toG(uv); if (p) { rv.mode = 'goto'; rv.target = p; rv.idle = 0; } },
      honk: () => { rv.honkT = performance.now() / 1000; blip('honk'); crits.forEach((c, i) => { if (len(sub(c.pos, rv.pos)) < 3.5) { setTimeout(() => { c.jump = 0.6; }, 80 + i * 60); emote(add(c.pos, mul(up, 0.45 * c.scale)), 0, 1.0); } }); logo.dizzy = Math.max(logo.dizzy, 0.8); },
      toggleLights: () => { rv.lights = rv.lights > 0 ? 0 : 1; },
      setSpeed: (k) => { rv.vmax = k; },
      cyclePaint: () => { rv.paint = (rv.paint + 1) % PAINTS.length; return PAINTS[rv.paint].name; },
      toggleCargo: () => { rv.cargo = 1 - rv.cargo; },
      state: () => ({ mode: rv.mode, lights: rv.lights, vmax: rv.vmax, paint: PAINTS[rv.paint].name, cargo: rv.cargo }),
    },
    critters: {
      add: () => { if (crits.length < 6) { crits.push(newCrit(crits.length)); blip('boop'); } },
      remove: () => { crits.pop(); },
      setMode: (m) => { critMode = m; crits.forEach((c) => { c.tgt = randZone(); }); },
      cycleColour: () => { clayIdx = (clayIdx + 1) % CLAYS.length; crits.forEach((c, i) => { c.clay = (clayIdx + i * (i % 2)) % CLAYS.length; }); return CLAYS[clayIdx].name; },
      jumpAll: () => { blip('chirp'); crits.forEach((c, i) => { setTimeout(() => { c.jump = 0.6; }, i * 120); }); },
      state: () => ({ n: crits.length, mode: critMode, colour: CLAYS[clayIdx].name }),
    },
    emote: (u, v, kind = 0) => { const p = toG([u, v]); if (p) emote(add(p, mul(up, 0.4)), kind, 3); },
    debug: () => ({ emotes: emotes.map((e) => ({ k: e.kind, uv: uvOf(e.p), z: e.p[2] })), ripples: ripples.length, tracks: tracks.length }),
    destroy() { dead = true; cancelAnimationFrame(raf); ov.remove(); },
  };
  return api;
}
