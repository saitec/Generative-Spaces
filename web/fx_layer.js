// Street FX layer for the rover streets (04F, 05S, 06L).
//
// Ideas borrowed from KANA's rainy-alley relight notes (@KanaWorks_AI), rebuilt on top of open scenes:
//   - light orbs you drag around: every pixel is lifted back to 3D from the metric depth map, then lit with
//     diffuse + GGX (wet ground roughness 0.09) and an 18-step contact shadow traced through the depth map.
//     Wet ground also gets the long vertical reflection streak.
//   - rain: 8 depth layers of streaks, 1/50 s shutter (11-19 cm long), defocused away from a 6 m focus,
//     lit by every lamp through a Henyey-Greenstein phase, so only back-lit rain glows. Puddle rings on the ground.
//   - fog glow around each lamp, scaled by the fog dial.
//   - lamps with character: tubes flicker on, incandescent warms up and goes red as it dims, sodium crawls
//     from red to orange over ~3 s.
//   - camera switch: CCTV feed or clean photo.
//
// Drawn on its own WebGL2 canvas over the stream with mix-blend-mode: plus-lighter, so it only ever adds light.
// Output is the display-space difference srgb(cur + add) - srgb(cur), so it adds like real light would.

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

const VS = `#version 300 es
in vec2 aP; void main() { gl_Position = vec4(aP, 0., 1.); }`;

const FS = `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D uDepth, uPlate;
uniform vec2 uRes, uCam, uFit, uDTex;
uniform float uIar, uTime, uRain, uFog, uExp, uCur, uWind;
uniform int uNL; uniform vec3 uLP[8]; uniform vec3 uLC[8];
uniform int uNO; uniform vec3 uOP[4]; uniform vec3 uOC[4];
uniform vec4 uSide, uRoad;     // ground planes: n.xyz, d   (dot(n, P) = d)

const float PI = 3.14159265;
float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 h2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
vec3 toLin(vec3 c) { return pow(c, vec3(2.2)); }
vec3 toSrgb(vec3 c) { return pow(max(c, 0.), vec3(1. / 2.2)); }
float D(vec2 u) { return texture(uDepth, u).r; }
vec3 P3(vec2 u, float z) { return vec3((u.x - .5) / uCam.x * z, -(u.y - .5) / uCam.y * z, z); }
vec2 proj(vec3 P) { return vec2(.5 + uCam.x * P.x / P.z, .5 - uCam.y * P.y / P.z); }
float hg(float c, float g) { float k = 1. + g * g - 2. * g * c; return (1. - g * g) / (4. * PI * k * sqrt(k)); }
vec3 mirror(vec3 L, vec4 pl) { return L - 2. * (dot(pl.xyz, L) - pl.w) * pl.xyz; }

// 18 steps from the surface toward the orb, each projected back into the depth map
float contact(vec3 P, vec3 N, vec3 Lp) {
  vec3 A = P + N * .03; float sh = 1.;
  for (int s = 1; s <= 18; s++) {
    vec3 Q = mix(A, Lp, float(s) / 19.);
    if (Q.z < .2) break;
    vec2 q = proj(Q);
    if (q.x < 0. || q.x > 1. || q.y < 0. || q.y > 1.) continue;
    float dz = Q.z - D(q);
    sh = min(sh, 1. - smoothstep(.04, .14, dz) * (1. - smoothstep(.6, 1.2, dz)));
  }
  return sh;
}

void main() {
  vec2 s = vec2(gl_FragCoord.x / uRes.x, 1. - gl_FragCoord.y / uRes.y);
  vec2 pu = (s - .5) / uFit + .5;
  if (pu.x < 0. || pu.x > 1. || pu.y < 0. || pu.y > 1.) { o = vec4(0.); return; }
  float z = D(pu);
  vec3 P = P3(pu, z);
  // surface normal from the depth map; the two ground planes where we sit on them
  vec3 Px = P3(pu + vec2(uDTex.x * 1.5, 0.), D(pu + vec2(uDTex.x * 1.5, 0.)));
  vec3 Py = P3(pu + vec2(0., uDTex.y * 1.5), D(pu + vec2(0., uDTex.y * 1.5)));
  vec3 N = normalize(cross(Px - P, Py - P)); if (dot(N, P) > 0.) N = -N;
  float onS = 1. - smoothstep(.03, .12, abs(dot(uSide.xyz, P) - uSide.w));
  float onR = 1. - smoothstep(.03, .12, abs(dot(uRoad.xyz, P) - uRoad.w));
  float wet = max(onS, onR) * smoothstep(1.2, 2.2, z) * (1. - smoothstep(26., 40., z));
  vec4 G = onR > onS ? uRoad : uSide;
  N = normalize(mix(N, G.xyz, wet));
  vec3 V = normalize(-P);
  vec3 plate = toLin(texture(uPlate, pu).rgb);
  vec3 alb = clamp(sqrt(plate) * .9 + .02, 0., .85);
  float sky = step(60., z);

  vec3 add = vec3(0.);

  // ---- puddle rings: tiny normal kicks that also wobble the reflections
  vec2 gp = P.xz / .32; vec2 gc = floor(gp); float ring = 0.; vec2 wob = vec2(0.);
  if (wet > .01 && uRain > .01) {
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 c = gc + vec2(i, j); vec2 r = h2(c);
      float age = fract(uTime * (.9 + r.x * .6) + r.y);
      vec2 d = gp - (c + .2 + .6 * h2(c + 7.1));
      float rr = length(d) * .32, rad = age * .13;
      float k = exp(-pow((rr - rad) / .006, 2.)) * (1. - age) * (1. - age) * step(r.x, uRain * .9);
      ring += k; wob += normalize(d + 1e-4) * k;
    }
  }

  // ---- light orbs: diffuse + GGX + contact shadow, and the vertical streak on wet ground
  for (int i = 0; i < 4; i++) {
    if (i >= uNO) break;
    vec3 Lv = uOP[i] - P; float d2 = dot(Lv, Lv); vec3 L = Lv * inversesqrt(d2);
    float ndl = max(dot(N, L), 0.);
    if (sky < .5 && ndl > 0.) {
      float rough = mix(.62, .09, wet), a2 = pow(rough, 4.);
      vec3 H = normalize(L + V); float nh = max(dot(N, H), 0.);
      float dd = nh * nh * (a2 - 1.) + 1.;
      float spec = a2 / (PI * dd * dd) * (.02 + .98 * pow(1. - max(dot(H, V), 0.), 5.)) * .25;
      float sh = contact(P, N, uOP[i]);
      add += uOC[i] * (alb * ndl / PI + spec * ndl * mix(.25, 1.6, wet)) * sh / (d2 + .03);
    }
    if (wet > .01) {
      vec2 qm = proj(mirror(uOP[i], G)) + wob * .004;
      float dx = (pu.x - qm.x) * uIar, dy = pu.y - qm.y;
      float dist = length(uOP[i] - P);
      float st = exp(-dx * dx / pow(.006 + .02 * dist / 12., 2.)) * exp(-abs(dy) / (.03 + .05 * uRain)) * step(0., dy + .02);
      add += uOC[i] * st * wet * .25 / (1. + .05 * d2);
    }
    // the orb itself, hidden behind anything nearer
    vec2 q = proj(uOP[i]);
    float r = length((pu - q) * vec2(uIar, 1.));
    float ro = uCam.y * .07 / uOP[i].z;
    float vis = smoothstep(-.06, .02, z - uOP[i].z);
    add += uOC[i] * (smoothstep(ro, ro * .55, r) * 3. + exp(-r / (ro * 1.6)) * .5 + exp(-r / (ro * 6.)) * (.06 + .2 * uFog)) * vis;
  }

  // ---- scene lamps: fog glow and wet streaks under rain
  for (int i = 0; i < 8; i++) {
    if (i >= uNL) break;
    if (uLP[i].z <= .3) continue;
    vec2 q = proj(uLP[i]);
    float r = length((pu - q) * vec2(uIar, 1.));
    add += uLC[i] * exp(-r / .05) * uFog * .025;
    if (wet > .01 && uRain > .01) {
      vec2 qm = proj(mirror(uLP[i], G)) + wob * .004;
      float dx = (pu.x - qm.x) * uIar, dy = pu.y - qm.y;
      float st = exp(-dx * dx / pow(.012, 2.)) * exp(-abs(dy) / (.05 + .08 * uRain)) * step(0., dy + .02);
      add += uLC[i] * st * wet * uRain * .03;
    }
  }

  // ---- rain: 8 layers, metric streak length, defocus away from 6 m, lit by every lamp + orb (HG, g = .72)
  if (uRain > .01) {
    float px = 1. / uRes.y / uFit.y;
    for (int l = 0; l < 8; l++) {
      float zl = 1.3 * pow(1.34, float(l)) * (1. + .1 * h1(vec2(float(l), 3.)));
      float occ = smoothstep(-.3, .3, z - zl);
      if (occ <= 0.) continue;
      float sc = zl / .9;
      vec2 st = vec2(pu.x * uIar, pu.y) * sc;
      st.x += st.y * uWind;
      st.y -= uTime * uCam.y * 9.5 / .9;
      vec2 cell = vec2(.22, 1.);
      vec2 id = floor(st / cell) + float(l) * 37.;
      vec2 f = mod(st, cell);
      vec2 r = h2(id);
      if (r.x > uRain * .85 + .05) continue;
      float len = mix(.11, .19, r.y) * uCam.y / .9;           // 11-19 cm at 1/50 s
      float coc = abs(1. / zl - 1. / 6.) * .9;                   // defocus, metres in the 0.9 m plane
      float wid = px * sc * .55 + coc * .008;
      float x0 = .03 + .16 * h1(id + 1.3), y0 = h1(id + 5.1) * (1. - len);
      float a = exp(-pow((f.x - x0) / wid, 2.)) * smoothstep(0., .04, f.y - y0) * smoothstep(len, len - .04, f.y - y0);
      a *= (px * sc * .55) / wid;                                  // same energy, just spread out
      if (a < .002) continue;
      vec3 Pd = P3(pu, zl), wo = normalize(-Pd);
      vec3 lit = vec3(.004);
      for (int i = 0; i < 8; i++) { if (i >= uNL) break; vec3 d = Pd - uLP[i]; float d2 = dot(d, d); lit += uLC[i] * hg(dot(d * inversesqrt(d2), wo), .72) * 5. / (d2 + .6); }
      for (int i = 0; i < 4; i++) { if (i >= uNO) break; vec3 d = Pd - uOP[i]; float d2 = dot(d, d); lit += uOC[i] * hg(dot(d * inversesqrt(d2), wo), .72) * 5. / (d2 + .25); }
      add += lit * a * occ * mix(.10, .22, float(l) / 7.);
    }
  }
  add += vec3(.03, .035, .04) * ring * wet * (.4 + uFog);

  add *= uExp;
  vec3 cur = plate * uCur;
  vec3 dlt = max(toSrgb(cur + add) - toSrgb(cur), 0.);
  float al = clamp(max(dlt.r, max(dlt.g, dlt.b)), 0., 1.);
  o = vec4(min(dlt, vec3(al)), al);
}`;

const ORB_COLS = [
  { name: 'warm', c: [1.0, 0.62, 0.32] },
  { name: 'coral', c: [1.0, 0.42, 0.38] },
  { name: 'cyan', c: [0.35, 0.8, 1.0] },
  { name: 'white', c: [0.95, 0.95, 1.0] },
];
const KINDS = {
  tube: 'tube · 7-key flicker, 0.42 s',
  incandescent: 'incandescent · τ 0.13 s, red ∝ √k',
  sodium: 'sodium · 3 s warm-up, red → orange',
};

export async function mountFx({ canvas, bundle, dir, ctl }) {
  const cfg = bundle.actors_layer; if (!cfg) return null;
  const cam = [cfg.fx, cfg.fy];
  const plateSz = bundle.plate_hi || bundle.size || [2752, 1536];
  const iar = plateSz[0] / plateSz[1];
  const sui = bundle.stream?.ui || {};
  const fxCfg = bundle.stream?.fx || {};

  const ov = document.createElement('canvas');
  ov.id = 'fx-layer';
  ov.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;z-index:2;mix-blend-mode:plus-lighter';
  (document.getElementById('actors-layer') || canvas).insertAdjacentElement('afterend', ov);
  const gl = ov.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
  if (!gl) { ov.remove(); throw new Error('WebGL2 not available for street fx'); }

  const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const U = {}; const nU = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < nU; i++) { const a = gl.getActiveUniform(p, i); U[a.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, a.name); }
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // depth (same base64 pack the rover uses) + the plate as an albedo stand-in
  const b64 = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); const bin = atob((await r.text()).trim()); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
  const [raw, plateBmp] = await Promise.all([
    cfg.depth_b64 ? b64(dir + cfg.depth_b64.file).catch(() => null) : null,
    fetch(dir + 'plate.jpg').then((r) => r.blob()).then((b) => createImageBitmap(b, { resizeWidth: 1376, resizeHeight: 768, colorSpaceConversion: 'none' })),
  ]);
  const dw = cfg.depth_b64?.w || 1, dh = cfg.depth_b64?.h || 1;
  const depth = new Float32Array(dw * dh).fill(1e3);
  if (raw && raw.length === dw * dh * 2) for (let i = 0; i < depth.length; i++) depth[i] = (raw[2 * i] * 256 + raw[2 * i + 1]) / 1000;
  const depthAt = (u, v) => depth[clamp(Math.round(v * dh - 0.5), 0, dh - 1) * dw + clamp(Math.round(u * dw - 0.5), 0, dw - 1)];
  const setT = (filter) => { for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); };
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  const dTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, dTex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, dw, dh, 0, gl.RED, gl.FLOAT, depth); setT(gl.LINEAR); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  const pTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, pTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, plateBmp); setT(gl.LINEAR);

  // ---------------------------------------------------------------- state
  const st = {
    rain: fxCfg.rain ?? 0, fog: fxCfg.fog ?? 0.4, orbs: [], orbCol: 1, pickT: 0,
    lamps: [],
  };
  const lampDefs = [
    sui.sign && { key: 'far', label: sui.sign.label || 'SIGN', kind: sui.sign.kind || 'tube' },
    sui.interior && { key: 'wall', label: sui.interior.label || 'INTERIOR', kind: sui.interior.kind || 'incandescent' },
  ].filter(Boolean);
  for (const d of lampDefs) st.lamps.push({ ...d, target: ctl.get(d.key) ?? 1, k: ctl.get(d.key) ?? 1, anim: null, tint: [1, 1, 1] });

  // lamp personalities: each returns { k, tint } for time since switch
  const curves = {
    tube: {
      on: (t, to) => { const seq = [[0, 0], [0.06, 0.7], [0.11, 0.05], [0.2, 0.9], [0.26, 0.15], [0.34, 0.35], [0.42, 1]]; let k = 0; for (const [a, v] of seq) if (t >= a) k = v; return { k: k * to, tint: [0.92, 0.97, 1.05], done: t > 0.5 }; },
      off: (t, from) => ({ k: from * Math.max(0, 1 - t / 0.08), tint: [1, 1, 1], done: t > 0.1 }),
    },
    incandescent: {
      on: (t, to) => { const k = to * (1 - Math.exp(-t / 0.13)); return { k, tint: incTint(k / Math.max(to, 1e-3) * to), done: t > 0.7 }; },
      off: (t, from) => { const k = from * Math.exp(-t / 0.16); return { k, tint: incTint(k), done: t > 0.8 }; },
    },
    sodium: {
      on: (t, to) => { const a = clamp(t / 3, 0, 1); const e = a * a * (3 - 2 * a); return { k: to * (0.12 + 0.88 * e), tint: mix3([1.0, 0.28, 0.12], [1, 1, 1], e), done: t > 3.1 }; },
      off: (t, from) => ({ k: from * Math.max(0, 1 - t / 0.5), tint: [1, 0.7, 0.5], done: t > 0.55 }),
    },
  };
  function incTint(k) { const a = Math.sqrt(clamp(k, 0, 1)); return mix3([1.0, 0.5, 0.2], [1, 1, 1], a); }

  function setLamp(L, to, animate = true) {
    const from = L.k;
    L.target = to;
    if (!animate || Math.abs(to - from) < 0.02) { L.anim = null; L.k = to; L.tint = L.kind === 'incandescent' ? incTint(to) : [1, 1, 1]; push(L); return; }
    const going = to > from + 0.02 ? 'on' : 'off';
    L.anim = { t0: performance.now() / 1000, from, to, going };
  }
  function push(L) {
    ctl.set(L.key, L.k >= 0.999 && L.target >= 0.999 && !L.anim ? null : L.k);
    const tints = { [L.key]: L.tint };
    ctl.setTints?.(tints.wall, tints.far);
  }

  // ---------------------------------------------------------------- orbs
  const plateUv = (ev) => { const r = canvas.getBoundingClientRect(); const ar = r.width / r.height; const fit = ar > iar ? [1, ar / iar] : [iar / ar, 1]; return [((ev.clientX - r.left) / r.width - 0.5) / fit[0] + 0.5, ((ev.clientY - r.top) / r.height - 0.5) / fit[1] + 0.5]; };
  const P3 = (u, v, z) => [(u - 0.5) / cam[0] * z, -(v - 0.5) / cam[1] * z, z];
  const proj = (P) => [0.5 + cam[0] * P[0] / P[2], 0.5 - cam[1] * P[1] / P[2]];
  function addOrb(uv) {
    if (st.orbs.length >= 3) st.orbs.shift();
    const at = uv || [0.3 + 0.4 * Math.random(), 0.55];
    const z = clamp(depthAt(at[0], at[1]) * 0.7, 2.5, 9);
    const P = P3(at[0], at[1], z);
    P[1] = Math.max(P[1], (cfg.sidewalk?.d ?? -1.6) + 0.9);
    st.orbs.push({ p: P, c: ORB_COLS[st.orbCol].c, i: 0, born: performance.now() / 1000, ph: Math.random() * 6 });
  }
  let drag = null;
  const host = canvas.parentElement;
  const hitOrb = (ev) => { const uv = plateUv(ev); let best = null, bd = 0.045; st.orbs.forEach((o) => { const q = proj(o.p); const d = Math.hypot((q[0] - uv[0]) * iar, q[1] - uv[1]); if (d < bd) { bd = d; best = o; } }); return best; };
  host.addEventListener('pointerdown', (ev) => {
    const o = hitOrb(ev); if (!o) return;
    ev.stopPropagation(); ev.preventDefault();
    drag = { o, id: ev.pointerId }; host.setPointerCapture?.(ev.pointerId); host.style.cursor = 'grabbing';
  }, true);
  host.addEventListener('pointermove', (ev) => {
    if (!drag) { host.style.cursor = hitOrb(ev) ? 'grab' : ''; return; }
    ev.stopPropagation();
    const uv = plateUv(ev); const z = drag.o.p[2];
    const P = P3(uv[0], uv[1], z); P[1] = Math.max(P[1], (cfg.sidewalk?.d ?? -1.6) + 0.12);
    drag.o.p = P;
  }, true);
  const end = (ev) => { if (!drag) return; ev.stopPropagation(); drag = null; host.style.cursor = ''; };
  host.addEventListener('pointerup', end, true); host.addEventListener('pointercancel', end, true);
  host.addEventListener('wheel', (ev) => { const o = hitOrb(ev); if (!o) return; ev.preventDefault(); ev.stopPropagation(); const k = Math.exp(ev.deltaY * 0.0015); const q = proj(o.p); const z = clamp(o.p[2] * k, 1.4, 30); o.p = P3(q[0], q[1], z); }, { capture: true, passive: false });
  canvas.addEventListener('pointerup', (ev) => { if (drag) ev.stopImmediatePropagation(); }, true);

  // ---------------------------------------------------------------- panel
  const panel = buildPanel();
  function buildPanel() {
    const css = document.createElement('style');
    css.textContent = `
#fx-panel{position:absolute;right:16px;top:16px;z-index:6;width:268px;font:500 13.5px/1.3 ui-sans-serif,system-ui,-apple-system,sans-serif;color:#f4ecea;
  background:rgba(20,16,17,.82);backdrop-filter:blur(14px) saturate(1.2);-webkit-backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,.09);
  border-radius:18px;box-shadow:0 14px 40px rgba(0,0,0,.35);user-select:none;overflow:hidden;transition:width .2s}
#fx-panel.min{width:auto}
#fx-panel.min .fx-body{display:none}
#fx-panel .fx-hd{display:flex;align-items:center;gap:10px;padding:13px 16px;cursor:pointer;font-weight:800;font-size:15.5px;letter-spacing:.01em}
#fx-panel .fx-hd i{width:10px;height:10px;border-radius:50%;background:#f2948a;box-shadow:0 0 8px #f2948a}
#fx-panel .fx-hd b{margin-left:auto;font-weight:500;opacity:.6;font-size:18px}
#fx-panel .fx-body{padding:0 16px 16px}
#fx-panel h6{margin:16px 0 8px;font:800 11px/1 ui-sans-serif,system-ui;letter-spacing:.14em;opacity:.6;text-transform:uppercase}
#fx-panel .row{display:flex;align-items:center;gap:10px;margin:7px 0}
#fx-panel .row label{flex:1;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#fx-panel .row small{display:block;opacity:.55;font-size:11.5px;font-weight:500;margin-top:1px}
#fx-panel .sw{width:40px;height:23px;border-radius:999px;background:rgba(255,255,255,.14);position:relative;cursor:pointer;flex:none;transition:background .15s}
#fx-panel .sw::after{content:"";position:absolute;left:3px;top:3px;width:17px;height:17px;border-radius:50%;background:#fff;transition:transform .18s}
#fx-panel .sw.on{background:#f2948a}
#fx-panel .sw.on::after{transform:translateX(17px)}
#fx-panel input[type=range]{-webkit-appearance:none;appearance:none;width:100%;height:6px;border-radius:6px;background:rgba(255,255,255,.16);outline:none;margin:6px 0 4px}
#fx-panel input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:18px;height:18px;border-radius:50%;background:#fff;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.4)}
#fx-panel input[type=range]::-moz-range-thumb{width:18px;height:18px;border-radius:50%;background:#fff;border:0}
#fx-panel .seg{display:flex;background:rgba(255,255,255,.08);border-radius:999px;padding:3px;gap:3px}
#fx-panel .seg button{flex:1;border:0;background:none;color:inherit;font:inherit;font-weight:700;padding:8px 0;border-radius:999px;cursor:pointer;opacity:.65}
#fx-panel .seg button.on{background:rgba(242,148,138,.9);color:#221a1a;opacity:1;font-weight:800}
#fx-panel .btn{border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:inherit;font:inherit;font-weight:700;border-radius:999px;padding:7px 14px;cursor:pointer;white-space:nowrap}
#fx-panel .btn:hover{background:rgba(255,255,255,.12)}
#fx-panel .dot{width:22px;height:22px;border-radius:50%;cursor:pointer;border:2px solid transparent;flex:none}
#fx-panel .dot.on{border-color:#fff}
#fx-panel .hint{opacity:.55;font-size:11.5px;margin-top:4px}`;
    document.head.appendChild(css);
    const el = document.createElement('div'); el.id = 'fx-panel';
    if (innerWidth < 700) el.classList.add('min');
    el.innerHTML = `<div class="fx-hd"><i></i>street fx<b>${innerWidth < 700 ? '+' : '–'}</b></div><div class="fx-body">
      <h6>lights</h6><div id="fx-lamps"></div>
      <h6>weather</h6>
      <div class="row"><label>rain<small>8 layers · 1/50 s · HG g 0.72</small></label></div><input type="range" id="fx-rain" min="0" max="1" step="0.01">
      <div class="row"><label>fog<small>lamp glow + volumetric density</small></label></div><input type="range" id="fx-fog" min="0" max="1" step="0.01">
      <h6>light orbs</h6>
      <div class="row"><span id="fx-cols" style="display:flex;gap:8px"></span><span style="flex:1"></span><button class="btn" id="fx-orb">drop one</button></div>
      <div class="row"><button class="btn" id="fx-clear">clear</button><span class="hint">GGX · 18-step shadow<br>drag · scroll = depth</span></div>
      <h6>sensor</h6>
      <div class="seg" id="fx-cam"><button data-v="1">cctv</button><button data-v="0">photo</button></div>
    </div>`;
    canvas.closest('#pan-viewport')?.parentElement?.appendChild(el) || document.body.appendChild(el);
    for (const e of ['pointerdown', 'pointerup', 'click', 'wheel']) el.addEventListener(e, (ev) => ev.stopPropagation());
    el.querySelector('.fx-hd').onclick = () => { el.classList.toggle('min'); el.querySelector('.fx-hd b').textContent = el.classList.contains('min') ? '+' : '–'; };
    const lampsEl = el.querySelector('#fx-lamps');
    st.lamps.forEach((L) => {
      const row = document.createElement('div');
      row.innerHTML = `<div class="row"><label>${L.label.toLowerCase()}<small>${KINDS[L.kind] || ''}</small></label><span class="sw"></span></div><input type="range" min="0" max="1.2" step="0.01">`;
      const sw = row.querySelector('.sw'), rg = row.querySelector('input');
      L.ui = { sw, rg };
      sw.onclick = () => setLamp(L, L.target > 0.05 ? 0 : 1);
      rg.oninput = () => setLamp(L, +rg.value, false);
      lampsEl.appendChild(row);
    });
    const rain = el.querySelector('#fx-rain'), fog = el.querySelector('#fx-fog');
    rain.value = st.rain; fog.value = st.fog;
    rain.oninput = () => { st.rain = +rain.value; };
    fog.oninput = () => { st.fog = +fog.value; ctl.set('fog', 0.4 + st.fog * 1.4); };
    const cols = el.querySelector('#fx-cols');
    ORB_COLS.forEach((c, i) => { const d = document.createElement('span'); d.className = 'dot' + (i === st.orbCol ? ' on' : ''); d.title = c.name; d.style.background = `rgb(${c.c.map((v) => Math.round(255 * Math.pow(v, 0.6))).join(',')})`; d.onclick = () => { st.orbCol = i; cols.querySelectorAll('.dot').forEach((x, j) => x.classList.toggle('on', j === i)); }; cols.appendChild(d); });
    el.querySelector('#fx-orb').onclick = () => addOrb();
    el.querySelector('#fx-clear').onclick = () => { st.orbs.length = 0; };
    el.querySelectorAll('#fx-cam button').forEach((b) => { b.onclick = () => { ctl.setIp?.(b.dataset.v === '1'); }; });
    return el;
  }
  function syncPanel() {
    for (const L of st.lamps) { if (!L.ui) continue; L.ui.sw.classList.toggle('on', L.target > 0.05); if (document.activeElement !== L.ui.rg) L.ui.rg.value = L.target; }
    const ip = ctl.isIp?.();
    panel.querySelectorAll('#fx-cam button').forEach((b) => b.classList.toggle('on', (b.dataset.v === '1') === !!ip));
  }

  // ---------------------------------------------------------------- loop
  let raf = 0, lastTf = null, lastSync = 0;
  function frame() {
    raf = requestAnimationFrame(frame);
    const now = performance.now() / 1000;
    // lamps: follow outside changes (the scene dials), run the switch-on animations
    for (const L of st.lamps) {
      if (L.anim) {
        const a = L.anim, c = curves[L.kind] || curves.tube, t = now - a.t0;
        const r = a.going === 'on' ? c.on(t, a.to) : c.off(t, a.from);
        L.k = a.going === 'on' ? Math.max(r.k, a.going === 'on' && a.from > 0.05 ? Math.min(a.from, a.to) : 0) : Math.max(r.k, a.to);
        L.tint = r.tint;
        if (r.done) { L.anim = null; L.k = L.target; L.tint = L.kind === 'incandescent' ? incTint(L.k) : [1, 1, 1]; }
        push(L);
      } else {
        const v = ctl.get(L.key); const cur = v ?? 1;
        if (Math.abs(cur - L.k) > 0.01) { L.k = cur; L.target = cur; if (L.kind === 'incandescent') { L.tint = incTint(cur); ctl.setTints?.(L.key === 'wall' ? L.tint : null, L.key === 'far' ? L.tint : null); } }
      }
    }
    if (now - lastSync > 0.25) { syncPanel(); lastSync = now; }

    const dpr = Math.min(devicePixelRatio || 1, 1.25);
    const w = Math.max(1, Math.round(ov.clientWidth * dpr)), h = Math.max(1, Math.round(ov.clientHeight * dpr));
    if (ov.width !== w || ov.height !== h) { ov.width = w; ov.height = h; }
    const tf = canvas.style.transform || ''; if (tf !== lastTf) { ov.style.transform = tf; lastTf = tf; }
    const ar = w / h, fit = ar > iar ? [1, ar / iar] : [iar / ar, 1];
    const kOf = (ch) => (ch === 'far' ? (ctl.get('far') ?? 1) : ch === 'wall' ? (ctl.get('wall') ?? 1) : 0);
    const lamps = cfg.lights.filter((l) => l.channel !== 'sky').slice(0, 8);
    const lp = new Float32Array(24), lc = new Float32Array(24);
    lamps.forEach((l, i) => { const L = st.lamps.find((x) => x.key === l.channel); const tint = L?.tint || [1, 1, 1]; lp.set(l.p, i * 3); lc.set(l.c.map((v, j) => v * kOf(l.channel) * tint[j] * 0.6), i * 3); });
    const op = new Float32Array(12), oc = new Float32Array(12);
    st.orbs.forEach((o, i) => {
      o.i = Math.min(1, (now - o.born) / 0.5);
      const bob = drag?.o === o ? 0 : Math.sin(now * 1.3 + o.ph) * 0.025;
      op.set([o.p[0], o.p[1] + bob, o.p[2]], i * 3);
      const fl = 1 + 0.04 * Math.sin(now * 17 + o.ph) * Math.sin(now * 7.3);
      oc.set(o.c.map((v) => v * 6.0 * o.i * fl), i * 3);
    });
    const lv = { wall: ctl.get('wall') ?? 1, far: ctl.get('far') ?? 1 };
    const on = st.rain > 0.005 || st.orbs.length || st.fog > 0.01;
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (!on) return;
    gl.useProgram(p); gl.bindVertexArray(vao);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, dTex); gl.uniform1i(U.uDepth, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, pTex); gl.uniform1i(U.uPlate, 1);
    gl.uniform2f(U.uRes, w, h); gl.uniform2fv(U.uCam, cam); gl.uniform2fv(U.uFit, fit); gl.uniform2f(U.uDTex, 1 / dw, 1 / dh);
    gl.uniform1f(U.uIar, iar); gl.uniform1f(U.uTime, now % 3600); gl.uniform1f(U.uRain, st.rain); gl.uniform1f(U.uFog, st.fog);
    gl.uniform1f(U.uExp, (bundle.stream?.camera?.iso ?? 1) * (ctl.isIp?.() ? 1 : 0.9));
    gl.uniform1f(U.uCur, 0.35 + 0.65 * clamp((lv.wall + lv.far) / 2, 0, 1)); gl.uniform1f(U.uWind, fxCfg.rain_slant ?? 0.08);
    gl.uniform1i(U.uNL, lamps.length); gl.uniform3fv(U.uLP, lp); gl.uniform3fv(U.uLC, lc);
    gl.uniform1i(U.uNO, st.orbs.length); gl.uniform3fv(U.uOP, op); gl.uniform3fv(U.uOC, oc);
    const sd = cfg.sidewalk, rd = cfg.road || cfg.sidewalk;
    gl.uniform4f(U.uSide, sd.n[0], sd.n[1], sd.n[2], sd.d); gl.uniform4f(U.uRoad, rd.n[0], rd.n[1], rd.n[2], rd.d);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  frame();

  const api = {
    // extra point lights for the rover: orbs, in the rover layer's units
    extraLights: () => st.orbs.map((o) => ({ p: o.p, c: o.c.map((v) => v * 2.2 * o.i) })),
    rain: (v) => { st.rain = clamp(v, 0, 1); panel.querySelector('#fx-rain').value = st.rain; },
    fog: (v) => { st.fog = clamp(v, 0, 1); panel.querySelector('#fx-fog').value = st.fog; ctl.set('fog', 0.4 + st.fog * 1.4); },
    orb: (uv, col) => { if (col != null) st.orbCol = col; addOrb(uv); },
    clearOrbs: () => { st.orbs.length = 0; },
    lamp: (key, v, animate = true) => { const L = st.lamps.find((x) => x.key === key); if (L) setLamp(L, v, animate); },
    state: () => ({ rain: st.rain, fog: st.fog, orbs: st.orbs.map((o) => o.p), lamps: st.lamps.map((L) => ({ key: L.key, k: L.k, target: L.target })) }),
    destroy: () => { cancelAnimationFrame(raf); ov.remove(); panel.remove(); },
  };
  window.streetFx = api;
  return api;
}
