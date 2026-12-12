# generative spaces: technical notes

three new plates on the open scenes engine. a shared rover composited into all of them. a street fx pass for rain, light orbs and lamp behaviour.

| 04F · maison coral | 05S · shopos | 06L · sloosh |
|---|---|---|
| ![fashion store](street/rover_coral.gif) | ![shopos office](street/rover_shopos.gif) | ![sloosh studio](street/rover_sloosh.gif) |
| sign `tube`, window `incandescent` | sign `tube`, office `tube` | sign `sodium`, studio `incandescent` |

## run

```bash
npm run fetch-assets:quick   # upstream scenes
npm run serve                # http://127.0.0.1:8731/
```

`stream_view.html?scene=04f-maison-coral | 05s-shopos-office | 06l-sloosh-office`. `[` and `]` switch channels.

## pipeline

```
   plate.jpg (2752×1536)           helpers: lights-off plates (Nano Banana 3)
 ┌───────────┐                   ┌────────────┐   ┌────────────┐
 │   plate   │                   │ wall off   │   │  all off   │
 └─────┬─────┘                   └─────┬──────┘   └─────┬──────┘
       │                               └────────┬───────┘
       ▼                                        ▼
 ┌───────────┐  K (fx, fy)           ┌────────────────────┐
 │  MoGe-2   │  metric depth, N      │ split_lights       │  linear: P = B + Lw + Lf
 │  (fp32)   │                       │ align · gain · clean│
 └─────┬─────┘                       └─────────┬──────────┘
       ├───────────────┬───────────────────────┤
       ▼               ▼                       ▼
 ┌───────────┐  ┌────────────┐        ┌────────────────────┐
 │ air, wind │  │  g-buffer  │        │ actors_prep.py     │  planes, walk grid,
 └─────┬─────┘  └─────┬──────┘        │                    │  ambient, lamp cal
       └──────────────┴────────┬──────┴─────────┬──────────┘
                               ▼                │
                       ┌───────────────┐        │
                       │  bundle.json  │◄───────┘
                       └───────┬───────┘
                               ▼
   ┌──────────────────────────────────────────────────────────────┐
   │ browser                                                      │
   │  render_webgpu.js  plate relight, fog, cctv sensor model     │
   │  actors_layer.js   WebGL2, rover, depth-tested, z-index 1    │
   │  fx_layer.js       WebGL2, rain/orbs/glow, plus-lighter, z 2  │
   └──────────────────────────────────────────────────────────────┘
```

![every stage, one plate](street/pipeline.jpg)

## light layers

the renderer never guesses at relighting. each lamp channel is a measured difference image.

```
P  = B + Lw + Lf                 linear light, per pixel
D  = B + kw·tw·Lw + kf·tf·Lf + Fix·(1 − kw)
```

`k` is the dial value. `t` is a live RGB tint, used by the lamp curves below. `Fix` restores what the lamp-free plate lacks under the wall lamp. at `k = 1` and `t = 1`, static pixels reconstruct the plate.

| | | |
|---|---|---|
| ![coral lights](street/lights_coral.gif) | ![shopos lights](street/lights_shopos.gif) | ![sloosh lights](street/lights_sloosh.gif) |

## rover compositing

![rover close-ups](street/rover_closeups.jpg)

| piece | detail |
|---|---|
| mesh | `HMESH001`. 48-byte vertices: pos3, nrm3, uv2, mat, ao, extra, part. 26 rigid parts. wheels spin on Ry, knuckles steer on Rz |
| materials | 4×2 albedo / normal / ORM atlas at 2048×1024, sampled as texture arrays. clear-coat on paint |
| depth | `depth_mm`: 1032×576 uint16 millimetres, shipped as base64 text (some static hosts refuse binaries). uploaded as R16F, linear filtered |
| occlusion | soft test, `occ = smoothstep(0.3, 0.1, z_frag − z_scene)`. stable edges, no stair-stepping |
| ground | sidewalk and road planes fit by iterated SVD on depth points with Nᵧ > 0.85, outliers rejected at 0.02 m + 1.5σ |
| drivable area | pixels within 4.5 cm of the sidewalk plane, Nᵧ > 0.8, z < 25 m. downsampled to a 138×77 grid, opened, then eroded with a 15×5 ellipse (half the rover's width) |
| path | Catmull-Rom patrol loop, out along 42 % and back along 82 % of the walkable band's depth |
| ambient | median sidewalk radiance per layer ÷ albedo 0.28 → sky term per channel |
| lamps | each point light solved from measured sidewalk irradiance: `I = E · (r² + 0.35) / max(cosθ, 0.3)` |

the base paint is near-black at night. albedo is lifted 2.6× so the silhouette reads.

## logos

![the signs](street/logos.jpg)

the real ShopOS and Sloosh marks are composited into the plate and both helper plates before the split, so the sign lands cleanly in one light layer.

- ShopOS: white mark at 84 % panel width, letters ×1.0 lit and ×0.22 off.
- Sloosh: yellow wordmark ×1.0 lit and ×0.30 off. pupils removed from the plate, then redrawn live as sprites that track the rover.

## street fx

after [KANA's rainy-alley relight notes](https://x.com/KanaWorks_AI/status/2130907191117062567), rebuilt on this engine.

![orbs](street/fx_orbs_coral.jpg)

**compositing.** one full-screen WebGL2 pass over the stream, `mix-blend-mode: plus-lighter`. it estimates the current frame as `cur = plate_lin · (0.35 + 0.65·k̄)` and writes `Δ = srgb(cur + add) − srgb(cur)`, premultiplied with `α = max(Δ)`. light is only ever added, at display-correct strength.

**geometry.** each pixel is lifted to camera space from depth:

```
P = ((u − ½)/fx · z,  −(v − ½)/fy · z,  z)        proj(P) = (½ + fx·x/z,  ½ − fy·y/z)
```

normals come from `cross(∂P/∂u, ∂P/∂v)` over 1.5 texels. pixels within 3–12 cm of a fitted plane and 1.2–40 m away are flagged wet, and take the plane normal.

**orbs** (max 3, also pushed into the rover's light list)

| term | value |
|---|---|
| BRDF | Lambert + GGX, Schlick F₀ = 0.02 |
| roughness | 0.62 dry, 0.09 wet |
| falloff | `1 / (d² + 0.03)` |
| contact shadow | 18 steps from P + 0.03 N toward the orb, each reprojected into depth; occluded when 0.04 m < Δz < 1.2 m |
| wet streak | mirror the orb across the ground plane, Gaussian in x (σ ≈ 6 mm + 2 cm·d/12), exponential tail in y |
| sprite | 7 cm core, depth-tested against the plate |

**rain**

| term | value |
|---|---|
| layers | 8, at z = 1.3 · 1.34ˡ m (≈1.3 → 10 m) |
| fall speed | 9.5 m/s, wind slant 0.08 |
| streak length | 11–19 cm (1/50 s shutter) |
| defocus | CoC ∝ \|1/z − 1/6\| (focus at 6 m). width grows, intensity drops to keep energy constant |
| occlusion | per layer, `smoothstep(−0.3, 0.3, z_scene − z_layer)` |
| lighting | every lamp and orb through Henyey-Greenstein, g = 0.72, so back-lit drops glow |
| puddles | rings on a 0.32 m ground grid, 3×3 neighbours, radius 0 → 13 cm, also perturb the wet streaks |

**fog glow.** each lamp adds `C · e^(−r/0.05) · fog · 0.025` around its projection. the fog dial also drives the engine's own volumetric fog (`view.fog = 0.4 + 1.4·fog`).

**lamp curves.** set per channel as `stream.ui.<sign|interior>.kind` in `scene.json`. they drive `k` and the layer tint `t`.

| kind | switch on | dimmed / switch off |
|---|---|---|
| `tube` | 7-keyframe flicker over 0.42 s, slightly cool tint | 80 ms cut |
| `incandescent` | `k = 1 − e^(−t/0.13)` | `k = e^(−t/0.16)`. tint lerps (1, 0.5, 0.2) → 1 by √k |
| `sodium` | smoothstep over 3 s, k from 0.12, tint (1, 0.28, 0.12) → 1 | 0.5 s fade |

![cctv](street/fx_cctv_shopos.jpg)

**camera.** cctv mode: barrel distortion, 4:2:0 chroma, veil lift, OSD. photo mode drops all of it. same switch as the HD/CAM bar.

**console API**

```js
streetFx.rain(0..1)          streetFx.fog(0..1)
streetFx.orb([u, v], col)    streetFx.clearOrbs()
streetFx.lamp('far' | 'wall', k, animate = true)
streetFx.state()
```

## files

| file | role |
|---|---|
| `web/fx_layer.js` | street fx pass, panel and lamp curves |
| `web/actors_layer.js` | rover layer for any bundle with `actors_layer`. orbs arrive via `getLights().extra` |
| `web/render_webgpu.js`, `web/render_webgl2.js` | `setTints(w, f)` for live per-layer colour |
| `tools/actors_prep.py` | depth pack, plane fits, walk grid, ambient, lamp calibration |
| `tools/compose_logos.py` | logo compositing into plate and helpers |
| `web/b64_fetch.js`, `tools/bin_to_b64.py` | binaries as base64 text for static hosts (the one encoding; depth and rover mesh use it) |
| `deploy/pages.mjs`, `.github/workflows/pages.yml` | live demo build: copies web/ and the Pages scenes into `_site/`, cuts the channel bar to 04F, 05S, 06L, 02A |
| `harness/lib/verify_live_linux.mjs` | headless verify on Linux, SwiftShader WebGPU |
| `scenes/04f…`, `05s…`, `06l…` | plates, helpers, bundles |
| `scenes/shared/rover/` | single shared rover mesh and atlases |

## known limits

- no Blender pass on these plates, so no SDF-based ray-traced relight (the RT orb in 02A) and no mocap pedestrians. fx orbs are screen-space: lit from depth, with no GI.
- the albedo for orb lighting is a proxy taken from the plate (`√plate · 0.9`), not a true de-lit albedo.
- wind sim stepped short so it finishes on CPU.
- frame rate measured on SwiftShader only.

## credits

built on [open scenes](https://github.com/egeozin/open-scenes) by ege ozin, MIT. rover mesh and materials from his 02A scene. plates generated on Sloosh. depth from MoGe-2. fx approach after KANA (@KanaWorks_AI).
