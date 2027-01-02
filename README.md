# Happy New Year 2027, Year of the Lamb — Find Eat

Sequel to [2026Service](https://deengao.github.io/2026Service/): same Garrosh + Butcher, new theme.

**Theme: the New Year Banquet, Year of the Lamb.** 2027 is the lunar year of the sheep, goat and lamb (羊), starting 6 February. The Lamb is also Christ: “the Lamb of God” (John 1:29), “our Passover lamb” (1 Corinthians 5:7), and the “wedding supper of the Lamb” (Revelation 19:9) is the banquet everyone is invited to: come and eat.

## What's here

- `main.js` — words, game state and `CONFIG` (verses, goal, models, button link). No dependencies, so the greeting still shows if 3D cannot load
- `scene.js` — the Three.js world, in two parts:
  - **The title:** low behind their heels, the moon ahead. “Begin” rings a bell and the camera sweeps up into the run
  - **The run:** Garrosh + Butcher run down a snowy road toward the moon, seen from behind as in 2026. Tap a falling lamb chop and Garrosh catches it and tosses it to Butcher; each catch lights more road lanterns and lifts the moon
  - **The Lamb:** after the last chop, a flash of light. The Lamb lies on an altar before the cross, as Christ died for all, with bread and cup beside it; Garrosh + Butcher stand with heads bowed as the full moon rises. A quiet moment with Revelation 5:12, then “Come and eat” and fireworks
  - `SHOTS` sets the camera and moon for each part; the camera fits the scene into the space the text leaves free, on any screen shape
- `sound.js` — the 2026 music and a chime that climbs with each catch, a New Year bell, and fireworks. Starts on the first tap (browsers require one); the corner button mutes it and the choice is remembered
- Game: tap falling lamb chops (or press Space), collect **27**
- Respects “reduce motion”; missing models or missing WebGL show a message instead of a black screen

## Still to decide

- Verse wording: check `CONFIG.verses` against your preferred translation
- Find Eat / HOTS link: set `CONFIG.ctaUrl`; the button stays hidden until then

## Assets

`assets/garrosh.glb` and `assets/butcher.glb` are rebuilt from the [2026Service](https://github.com/deengao/2026Service) originals (62 MB → 4.6 MB together).
Made in Blender: hidden inner faces removed, about 120k triangles each, a fresh texture layout, and colour (2048px), surface detail and soft shading baked from the full-detail originals. Packed with glTF-Transform (WebP + Meshopt), `Running` and `Walking` clips only.
The road, moon, gate, lanterns, Lamb, altar, pines and fireworks are built in code in `scene.js`.
Rendering starts at full sharpness (`MAX_PIXEL_RATIO`) with glow, and steps both down by itself on devices that cannot keep up.
`assets/moon.webp` is the real near side of the Moon, made from NASA Lunar Reconnaissance Orbiter imagery (public domain). Credit: NASA’s Scientific Visualization Studio.
`assets/music.mp3` is the 2026 music at its 0.35 volume, baked in because iPhones ignore volume set by a page.
`assets/fonts/` holds Cinzel and Cormorant Garamond, both under the SIL Open Font License (see `LICENSE.txt` there).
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
