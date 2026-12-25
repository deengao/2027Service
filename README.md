# Merry Christmas & Happy New Year 2027 — Find Eat

Sequel to [2026Service](https://deengao.github.io/2026Service/): same Garrosh + Butcher 3D assets, new Christmas / New Year theme.

**Status: skeleton. Theme chosen: A. Come and Eat — the 2027 Banquet** (2026-12-25). Garrosh + Butcher arrive through snow to a set table; Christmas → New Year arc: child born → “Come and eat” → blessing. Everything theme-shaped lives in `CONFIG` at the top of `main.js`.

## Skeleton includes

- Three.js scene: snow, Christmas tree (27 baubles), banquet table, Garrosh + Butcher walking
- Assets reused from the 2026 site (`assetBase` in `main.js`) — no 62 MB duplication.
  To self-host: copy `garrosh.glb` / `butcher.glb` into `assets/` and set `assetBase = "assets/"`
- Loading progress % + visible fallback if 3D fails (fixes 2026 silent black screen)
- Verse crawl, full line readable (placeholder arc, final wording TBD)
- Game: tap falling stars, collect **27**, capped at goal, each star lights one tree bauble
- Victory card with Play again + Find Eat / HOTS CTA (link TBD)

## Run locally

```bash
python3 -m http.server 5173
# open http://localhost:5173
```

## Publish (GitHub Pages)

Repo `deengao/2027Service`, public, branch `main`, folder `/ (root)`
→ https://deengao.github.io/2027Service/
