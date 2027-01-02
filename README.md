# Happy New Year 2027, Year of the Lamb — Find Eat

Sequel to [2026Service](https://deengao.github.io/2026Service/): same Garrosh + Butcher, new theme.

**Theme: the New Year Banquet, Year of the Lamb.** 2027 is the lunar year of the sheep, goat and lamb (羊), starting 6 February. The Lamb is also Christ: “the Lamb of God” (John 1:29), “our Passover lamb” (1 Corinthians 5:7), and the “wedding supper of the Lamb” (Revelation 19:9) is the banquet everyone is invited to: come and eat.

## What's here

- `main.js` — words, game state and `CONFIG` (verses, goal, models, button link). No dependencies, so the greeting still shows if 3D cannot load
- `scene.js` — the Three.js world: snow, a New Year gate with 27 lanterns, the Lamb with halo and cross banner, banquet table, fireworks, Garrosh + Butcher walking in. The camera fits the scene into the space the text leaves free, on any screen shape
- `sound.js` — the 2026 music and a chime per lamb chop. Starts on the first tap (browsers require one); the corner button mutes it and the choice is remembered
- Game: tap falling lamb chops (or press Space), collect **27**. Each one lights a lantern, the Lamb glows brighter, and the table fills up; fireworks at the end
- Respects “reduce motion”; missing models or missing WebGL show a message instead of a black screen

## Still to decide

- Verse wording: check `CONFIG.verses` against your preferred translation
- Find Eat / HOTS link: set `CONFIG.ctaUrl`; the button stays hidden until then

## Assets

`assets/garrosh.glb` and `assets/butcher.glb` are rebuilt from the [2026Service](https://github.com/deengao/2026Service) originals (62 MB → 4.6 MB together).
Made in Blender: hidden inner faces removed, about 120k triangles each, a fresh texture layout, and colour (2048px), surface detail and soft shading baked from the full-detail originals. Packed with glTF-Transform (WebP + Meshopt), `Walking` clip only.
The gate, lanterns, Lamb, pines, table, food and fireworks are built in code in `scene.js`.
Rendering starts at full sharpness (`MAX_PIXEL_RATIO`) and steps down by itself on devices that cannot keep up.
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
