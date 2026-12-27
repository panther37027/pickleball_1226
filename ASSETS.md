# Third-party assets

Every model, texture, sound and font that isn't made in code gets a row here before it's committed.
`tests/unit/assets.test.ts` (VEN-04) fails if a file in `public/` is missing from this table. A row
ending in `*` covers every file in that folder.

The files in `public/assets/` are made by `npm run assets` from the original downloads, which are
**not** committed (they're git-ignored, ~150 MB). To rebuild them, put the downloads in the repo
folder as listed under "Sources" and run `npm run assets`.

| File                              | Source (URL)                                                   | Author     | License   | Notes                                                                                                     |
| --------------------------------- | -------------------------------------------------------------- | ---------- | --------- | --------------------------------------------------------------------------------------------------------- |
| public/favicon.svg                | made for this project                                          | —          | project   |                                                                                                           |
| public/icon-*.png                 | made for this project                                          | —          | project   |                                                                                                           |
| public/app.json                   | made for this project                                          | —          | project   |                                                                                                           |
| public/assets/manifest.json       | made by `npm run assets`                                       | —          | project   | lists what the build produced                                                                             |
| public/assets/players/\*          | https://quaternius.com/packs/universalbasecharacters.html      | Quaternius | CC0 1.0   | male/female bodies (+ lighter crowd versions), skin textures, hairstyles; normal maps dropped, resized    |
| public/assets/players/anims.glb   | https://quaternius.com/packs/universalanimationlibrary.html    | Quaternius | CC0 1.0   | 12 clips from the free (Standard) Universal Animation Library                                             |
| public/assets/nature/\*           | https://quaternius.itch.io/150-lowpoly-nature-models           | Quaternius | CC0 1.0   | palms, bushes, plants, flowers, grass and rocks from the Ultimate Nature Pack                             |
| public/assets/sfx/paddle_\*       | https://freesound.org/s/477653 ("Pickleball Lincoln Nebraska") | bmccoy2    | CC BY 4.0 | paddle hits cut from the recording, filtered and normalised. **Credit required** (title screen → Credits) |
| public/assets/sfx/paddle_soft.mp3 | https://freesound.org/s/269718 ("Ping pong ball hit")          | michorvath | CC0 1.0   | used for dinks and drops; trimmed and filtered                                                            |

Data in the source code from someone else gets a row too:

| File                         | Source (URL)                                                 | Author                 | License       | Notes                                                                                  |
| ---------------------------- | ------------------------------------------------------------ | ---------------------- | ------------- | -------------------------------------------------------------------------------------- |
| src/render/wailupeTerrain.ts | https://www.usgs.gov/3d-elevation-program (3DEP ImageServer) | U.S. Geological Survey | public domain | ground heights around the Wailupe court, sampled by `npm run terrain`; courtesy credit |

## Used for reference only

- 3DTennisDS, Lublin University of Technology (https://tennisdb.cs.pollub.pl): turns and timing for the
  swings in `src/render/strokes.ts` were measured from it. It names no licence and asks for credit, so
  it's on the Credits screen and **none of its files are here**: don't commit them.

## Sources (git-ignored)

| Download                                                | Put it in                     |
| ------------------------------------------------------- | ----------------------------- |
| Universal Base Characters [Standard] (unzipped)         | `quaternius/`                 |
| Universal Animation Library [Standard] (unzipped)       | `quaternius/`                 |
| Ultimate Nature Pack (unzipped, needs its `OBJ` folder) | `quaternius/` or `downloads/` |
| `477653__bmccoy2__pickleball-lincoln-nebraska.mp3`      | `downloads/`                  |
| `269718__michorvath__ping-pong-ball-hit.wav`            | `downloads/`                  |

## Rules

- Everything here made by someone else is also in `src/ui/credits.ts`, which fills the game's Credits
  screen. Add, change or remove both together; `CRD-01` fails if an author is missing.
- Don't copy geometry, textures or photos from Google Maps, Google Earth or Street View: their terms
  don't allow it. Looking at them for reference and modelling by hand is fine.
- Prefer CC0 (Quaternius, Kenney, Poly Haven, CC0-filtered Freesound). CC BY is fine with a credit
  in the game's Credits list and a row here.
- Mixamo animations: allowed in the built game, but **never commit raw Mixamo FBX/GLB files** to
  this public repo, or files converted from them. Keep them in `assets-private/` (git-ignored).
- Royalty-free stock packs (Pond5, Motion Array, itch.io paid packs) usually forbid sharing the raw
  files, which a public repo does: same rule as Mixamo.
