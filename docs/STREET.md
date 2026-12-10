# generative spaces: a little rover, three new streets

so this started from ege ozin's open scenes. one photo in, a live street out. i wanted to see how far it goes.

turns out pretty far. i made three new streets and dropped the laundromat rover from 02A into all of them. it drives around, hides behind plant pots, and picks up the light of whatever street it's on.

| 04F · maison coral | 05S · shopos | 06L · sloosh |
|---|---|---|
| ![fashion store](street/rover_coral.gif) | ![shopos office](street/rover_shopos.gif) | ![sloosh studio](street/rover_sloosh.gif) |
| a tiny boutique on a wet corner | our office, late night | the sloosh studio. yes the sign has eyes |

## play with it

```bash
npm run fetch-assets:quick   # pulls the original scenes
npm run serve                # then open http://127.0.0.1:8731/
```

add `?scene=04f-maison-coral`, `?scene=05s-shopos-office` or `?scene=06l-sloosh-office` to the url. `[` and `]` flip between streets.

tap anywhere on the sidewalk and the rover drives there. it knows where the walls are, so it won't bump into them. hover the little white dots to dim the sign or the shop. there's a menu to close up for the night too.

the rover has its own menu. patrol, park, drive off, honk. you can repaint it, kill the headlamps, speed it up, drop its crate.

on the sloosh street, the eyes in the sign follow the rover around. tap them and they go dizzy. on the shopos street, tap the asterisk and it spins. a honk spins it too.

## how a photo turns into a street

```
   one photo                     same photo, lights off (x2)
 ┌───────────┐                 ┌───────────┐   ┌───────────┐
 │   plate   │                 │ shop off  │   │  all off  │
 └─────┬─────┘                 └─────┬─────┘   └─────┬─────┘
       │                             └───────┬───────┘
       ▼                                     ▼
 ┌───────────┐                       ┌───────────────┐
 │  moge-2   │  depth + camera       │ split lights  │  photo = base + shop + sign
 └─────┬─────┘                       └───────┬───────┘
       │                                     │
       ├──────────────┬──────────────────────┤
       ▼              ▼                      ▼
 ┌───────────┐  ┌───────────┐         ┌─────────────┐
 │ air, wind │  │ g-buffer  │         │ actors prep │  where's the sidewalk,
 └─────┬─────┘  └─────┬─────┘         └──────┬──────┘  where can it drive,
       └──────────────┴──────────┬───────────┘         how bright is it
                                 ▼
                         ┌───────────────┐
                         │  bundle.json  │
                         └───────┬───────┘
                                 ▼
            ┌────────────────────────────────────────┐
            │ in the browser                         │
            │   webgpu engine  →  the photo, relit   │
            │   actors layer   →  rover on top       │
            └────────────────────────────────────────┘
```

![every stage, one photo](street/pipeline.jpg)

## the light switch trick

this is my favourite bit. the engine doesn't guess how to relight anything. you ask an image model for the same photo with the lights off. then you subtract.

whatever's left is the light itself. save that as a layer and boom, you've got a dimmer.

| | | |
|---|---|---|
| ![coral lights](street/lights_coral.gif) | ![shopos lights](street/lights_shopos.gif) | ![sloosh lights](street/lights_sloosh.gif) |

## what's new in this fork

| file | what it does |
|---|---|
| `web/actors_layer.js` | the rover layer. works on any scene that has `actors_layer` in its bundle. checks every pixel against the photo's depth so it can hide behind stuff |
| `tools/actors_prep.py` | finds the sidewalk, works out where the rover can drive, measures how bright each light is |
| `tools/compose_logos.py` | paints the real shopos and sloosh logos into all three photos so the light split stays clean |
| `web/binpng.js`, `tools/bin_to_b64.py` | some hosts refuse binary files. this ships them as text instead |
| `harness/lib/verify_live_linux.mjs` | the live tester, running on linux with software webgpu |
| `scenes/04f…`, `05s…`, `06l…` | the three streets, files and all |
| `scenes/shared/rover/` | one copy of the rover everyone shares |

## why the rover doesn't look pasted on

![rover close-ups](street/rover_closeups.jpg)

it hides properly. every pixel checks the depth map, and the edges stay soft, not jaggy.

it sits on the actual ground. no sidewalk is perfectly flat, so the rover snaps to whatever the depth says is under it.

it wears the street's light. i measure how bright the pavement is under each light, then light the rover the same way.

and it keeps its distance. the area it can drive on is the sidewalk, shrunk by half a rover. no more clipping into walls.

## real logos, baked in

![the signs](street/logos.jpg)

both logos are the real ones, pulled from shopos.ai and the sloosh design system. they're painted into the photo itself. only the moving bits get drawn live.

## street fx: rain, orbs, lamps with moods

this part is lifted from [kana's rainy alley](https://x.com/KanaWorks_AI/status/2130907191117062567). their notes were so good an agent could rebuild it, so we did, on our streets.

![orbs](street/fx_orbs_coral.jpg)

it's one extra webgl2 canvas on top, set to `plus-lighter`. so it can only add light, never smudge the photo.

**orbs.** every pixel gets lifted back into 3d from the metric depth map. then the orb lights it: diffuse, plus ggx with roughness 0.09 on the wet ground. an 18-step contact shadow walks through the depth map toward the orb. the wet road also gets that long vertical streak. the rover feels them too, they're fed into its lights.

**rain.** 8 layers of streaks at real depths. 1/50 s shutter, so each drop is 11 to 19 cm long. drops away from the 6 m focus get fatter and fainter. each lamp lights them through a henyey-greenstein phase, so only the back-lit ones glow. puddles get little rings.

**lamps with moods.** each light has a kind in `scene.json`. `tube` flickers a few times when it comes on. `incandescent` warms up and goes red as you dim it. `sodium` takes about 3 s to go from red to orange. the colour is a live tint on the light layer, so the photo's own lamp light changes colour.

![cctv](street/fx_cctv_shopos.jpg)

**camera.** cctv (barrel, 4:2:0, osd) or a clean photo. the engine already had both, the panel just puts them up front.

poke it from the console too: `streetFx.rain(1)`, `streetFx.orb([0.4, 0.7])`, `streetFx.lamp('far', 0)`.

## stuff that isn't perfect yet

no blender for these three, so there's no movable 3d light and no people walking around like in 02A.

the wind sim ran short so it'd finish on a cpu.

the rover's real paint is almost black at night, so i brightened the body about 2.6x. otherwise you'd just see a dark blob.

and i only ever tested frame rate on a cpu. it'll run way smoother on a real gpu.

## thanks

generative spaces is built on [open scenes](https://github.com/egeozin/open-scenes) by ege ozin, MIT licensed. the rover and its materials come from his 02A scene. the photos were made on sloosh. depth is moge-2.
