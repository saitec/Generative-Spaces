# Street scenes: a rover on three new streets

This fork adds three scenes to Open Scenes. Each one starts as a single photo. Each one ends as a live street you can poke at.

The 02A carrier rover drives through all of them. It hides behind planters and poles. It picks up each street's own light.

| 04F · Maison Coral | 05S · ShopOS | 06L · Sloosh |
|---|---|---|
| ![Fashion store](street/rover_coral.gif) | ![ShopOS office](street/rover_shopos.gif) | ![Sloosh studio](street/rover_sloosh.gif) |
| A boutique on a wet corner | The ShopOS office at night | The Sloosh studio, googly eyes and all |

## Try it

```bash
npm run fetch-assets:quick   # the original scenes, from upstream's CDN
npm run serve                # http://127.0.0.1:8731/
```

Then open `?scene=04f-maison-coral`, `?scene=05s-shopos-office` or `?scene=06l-sloosh-office`. Press `[` and `]` to switch streets.

- **Tap the sidewalk.** The rover drives there. It keeps clear of walls on its own.
- **Hover the white dots.** Dim the sign. Dim the shop. Close up for the night.
- **Open the rover menu.** Patrol, park, drive off, honk. Change paint, lamps, speed and crate.
- **Tap the Sloosh eyes.** They go dizzy. They also follow the rover.
- **Tap the ShopOS asterisk.** It spins. A honk spins it too.

## How one photo becomes a street

```
   one photo                      two edits of the same photo
 ┌───────────┐                 ┌───────────┐   ┌───────────┐
 │  plate    │                 │ shop off  │   │  all off  │
 └─────┬─────┘                 └─────┬─────┘   └─────┬─────┘
       │                             └───────┬───────┘
       ▼                                     ▼
 ┌───────────┐                       ┌───────────────┐
 │  MoGe-2   │  depth, normals,      │ split_lights  │  plate = base + shop + sign
 │           │  camera               │               │  (adds back up exactly)
 └─────┬─────┘                       └───────┬───────┘
       │                                     │
       ├──────────────┬──────────────────────┤
       ▼              ▼                      ▼
 ┌───────────┐  ┌───────────┐         ┌─────────────┐
 │ air, wind │  │ G-buffer  │         │ actors_prep │  sidewalk plane, drivable
 │           │  │           │         │             │  mask, patrol loop, measured
 └─────┬─────┘  └─────┬─────┘         └──────┬──────┘  light, depth for hiding
       └──────────────┴──────────┬───────────┘
                                 ▼
                         ┌───────────────┐
                         │  bundle.json  │
                         └───────┬───────┘
                                 ▼
        ┌────────────────────────────────────────────────┐
        │ browser                                        │
        │   WebGPU engine  →  the relit photo            │
        │   actors_layer   →  rover, shadow, headlamps   │
        │                     (WebGL2 canvas on top)     │
        └────────────────────────────────────────────────┘
```

![Pipeline stages](street/pipeline.jpg)

## The light switch trick

The engine never "relights" the photo with a guess. It asks an image model for the same photo with lights off. Then it subtracts.

| | | |
|---|---|---|
| ![Coral lights](street/lights_coral.gif) | ![ShopOS lights](street/lights_shopos.gif) | ![Sloosh lights](street/lights_sloosh.gif) |

The difference between "on" and "off" is the light itself. Store it as a layer and you get a dimmer.

## What this fork adds

| Piece | What it does |
|---|---|
| `web/actors_layer.js` | One WebGL2 layer for any scene with `bundle.actors_layer`. Draws the 02A carrier with its full material set. Tests every pixel against the photo's depth. |
| `tools/actors_prep.py` | Fits the sidewalk. Marks where the rover may drive. Measures each light from the photo. |
| `tools/compose_logos.py` | Paints the real ShopOS and Sloosh logos onto the signs in all three photos, so the light split stays exact. |
| `web/binpng.js`, `tools/bin_to_b64.py` | Ships binaries as text for hosts that refuse or re-compress them. |
| `harness/lib/verify_live_linux.mjs` | The live verifier, running on Linux with software WebGPU. |
| `scenes/04f…`, `05s…`, `06l…` | The three scenes, with their bundles checked in. |
| `scenes/shared/rover/` | One shared copy of the rover. |

## How the rover stays believable

![Rover close-ups](street/rover_closeups.jpg)

- **It hides behind things.** Each pixel checks the photo's depth map. The edge is soft, never stair-stepped.
- **It sits on the real ground.** Sidewalks are never flat. The rover snaps to the depth under it.
- **It wears the street's light.** The sidewalk's brightness is measured per light. The rover gets the same.
- **It keeps its distance.** The drivable area is the sidewalk, shrunk by half a rover.

## Real logos, baked in

![Signs](street/logos.jpg)

The logos come from shopos.ai and the Sloosh design system. They sit in the photo itself. Only the moving parts are drawn live.

## Honest limits

- No Blender stages ran for these scenes. So no movable 3D light and no people, unlike 02A.
- The wind sim ran short, to finish on a CPU.
- The rover body is lifted about 2.6x in brightness. Its true paint is nearly black at night.
- Frame rate was only measured on a CPU. A real GPU will differ.

## Credit

Open Scenes is by [Ege Ozin](https://github.com/egeozin/open-scenes), MIT licensed. The rover model and its materials are from the original 02A scene. Photos were generated on Sloosh. Depth is MoGe-2.
