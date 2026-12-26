# Changing something

Read [docs/STREET.md](docs/STREET.md) for the street scenes, or [wiki/INDEX.md](wiki/INDEX.md) for the engine. The index says what to read before touching each part.

## Run it

Node 20 or newer, and Chrome, Edge or Safari 18. There's nothing to install.

```bash
npm run fetch-assets:quick
```

```bash
npm run serve
```

Open http://127.0.0.1:8731/.

## Common jobs

| I want to | Go to |
|---|---|
| Change the front page | `web/index.html` |
| Change rain, orbs or lamps | `web/fx_layer.js` |
| Change one street scene | its folder in `scenes/`: `04f-maison-coral`, `05s-shopos-office` or `06l-sloosh-office` |
| Make a new scene from a photo | [docs/BUILDING_A_SCENE.md](docs/BUILDING_A_SCENE.md) |

Engine fixes that have nothing to do with the street belong in [Open Scenes](https://github.com/egeozin/open-scenes) too. Please offer them there.

## Before you ask for a merge

```bash
./harness/scene verify-live <scene>
```

Then look at it yourself. Check that it still works without WebGPU.

## Going live

The public site is the `gh-pages` branch. **Merging to `main` doesn't update it.** Someone has to copy the changed files from `web/` and `scenes/` across. 01C and 03H are too heavy for GitHub Pages, so leave them out.

## You see this, do that

| You see | Do |
|---|---|
| A black screen | Fetch the assets first |
| It works for you and not on the site | The file never reached `gh-pages` |
| A push is refused | A file is over 100 MB |

Never commit `.env`. The keys in it cost money.
