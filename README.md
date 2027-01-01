# Merry Christmas & Happy New Year 2027 — Find Eat

Sequel to [2026Service](https://deengao.github.io/2026Service/): same Garrosh + Butcher 3D assets, new Christmas / New Year theme.

**Theme: A. Come and Eat — the 2027 Banquet** (chosen 2026-12-25). Garrosh + Butcher arrive through snow to a set table; Christmas → New Year arc: child born → “Come and eat” → blessing.

## What's here

- `main.js` — words, game state and `CONFIG` (verses, goal, models, button link). No dependencies, so the greeting still shows if 3D cannot load
- `scene.js` — the Three.js world: snow, tree (27 baubles), banquet table, Garrosh + Butcher walking in. The camera fits the scene into the space the text leaves free, on any screen shape
- `sound.js` — the 2026 music and a chime per star. Starts on the first tap (browsers require one); the corner button mutes it and the choice is remembered
- Game: tap falling stars (or press Space), collect **27**. Each star flies to the tree and lights one bauble; the table fills up along the way
- Respects “reduce motion”; missing models or missing WebGL show a message instead of a black screen

## Still to decide

- Final verse wording: `CONFIG.verses` is a placeholder arc
- Find Eat / HOTS link: set `CONFIG.ctaUrl`; the button stays hidden until then

## Assets

`assets/garrosh.glb` and `assets/butcher.glb` are web-sized copies of the [2026Service](https://github.com/deengao/2026Service) models: 62 MB → 2 MB.
Made with glTF-Transform: simplified to 60k triangles each, texture to 1024px WebP, Meshopt compression, `Walking` clip only.
`assets/music.mp3` is the 2026 music at its 0.35 volume, baked in because iPhones ignore volume set by a page.
`assets/share.jpg` is the preview image shown when the link is shared.

After changing `main.js`, `scene.js`, `sound.js` or `styles.css`, bump the `?v=` numbers (in `index.html`, and in `main.js` for `scene.js` and `sound.js`) so phones fetch the new version.

## Run locally

```bash
python3 -m http.server 5173
# open http://localhost:5173
```

## Publish (GitHub Pages)

Repo `deengao/2027Service`, public, branch `main`, folder `/ (root)`
→ https://deengao.github.io/2027Service/
