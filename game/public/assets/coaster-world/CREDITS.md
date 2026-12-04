# Tidepost Run · Sandstone Strait

The coast uses two rock scans and one tiling sandstone surface from Poly Haven. Their creators released the original models and textures under CC0 1.0. The dedication permits adaptation and redistribution, including in this repository and the offline APK. [Poly Haven asset license](https://polyhaven.com/license) · [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/)

| Shipped file | Original work and author | Game adaptation |
| --- | --- | --- |
| `tidal-ledge.glb` | [Rock Face 01, Dario Barresi](https://polyhaven.com/a/rock_face_01) | One 680-triangle model with an embedded 512 px JPEG colour map derived from `rock_face_01_diff_1k.jpg`. |
| `tidal-boulder.glb` | [Boulder 01, Rico Cilliers](https://polyhaven.com/a/boulder_01) | One 400-triangle model with an embedded 512 px JPEG colour map derived from `boulder_01_diff_1k.jpg`. |
| `sandstone-grain.webp` | [Sandstone Cracks, Rob Tuytel](https://polyhaven.com/a/sandstone_cracks) | The source diffuse photograph `sandstone_cracks_diff_1k.jpg` converted to a tileable 512 px grayscale sRGB grain map. |
| `sandstone-normal.webp` | [Sandstone Cracks, Rob Tuytel](https://polyhaven.com/a/sandstone_cracks) | The matching OpenGL tangent-space normal map `sandstone_cracks_nor_gl_1k.jpg`, resampled to 512 px and sampled as linear data. |

The two GLBs each carry one mesh, one material and one embedded texture. The ride draws six ledges and 34 shore stones using two instanced draw calls. Both maps tile across the authored rock formations. All four files total 390,858 bytes. Gameplay loads them from the packaged application origin.

## Rebuilding the assets

From the repository root, run the following with Blender 4.5 or later and Python with Pillow installed. The optional `uv` command below supplies Pillow in an isolated environment.

```sh
uv run --with pillow python scripts/build-coaster-world.py --cache /tmp/tidepost-source-assets
```

The builder fetches the manifest and source files directly from Poly Haven, checks their digests and converts the two meshes with Blender. It welds UV-split vertices while retaining per-loop texture coordinates, reduces the 20,174 and 66,122 triangle inputs and embeds the converted colour photographs in the GLBs.

The traversable arch at 47% of the lap, wind-cut headlands, waterline, 200 m and 360 m distance boards and waving milk-bottle postmasters are original project geometry. Their editable dimensions, colours and placement are in `game/src/worlds/coasterGeology.ts`. The rock and surf geometry hide when the rider chooses passthrough. The postmasters and track distance markers stay visible.

## Route selection cards (T17)

`game/public/routes/rainline-city.webp`, `arcane-castle.webp` and `tidepost.webp` (1280×720, lossy WebP via `cwebp -q 84`) are **renders of the repository's own live worlds** captured with the same Three.js renderer settings as the game (ACES Filmic tone mapping, sRGB output) through a headless Chromium/SwiftShader frame harness. They contain no downloaded or AI-generated imagery:

- Rainline City and Arcane Castle frames are 100% original procedural geometry and shaders (`game/src/worlds/**`, including the T18 Milk Frog mascot and the T17 instanced trackside light layers).
- The Tidepost frame includes the CC0 Poly Haven sandstone grain/normal maps and CC0 rock scans listed above, which remain dedicated to the public domain by their authors.

The previous two card images were external high-fidelity illustrations; they were replaced so all three route cards match the actual in-game rendered look with one grading pipeline. The replacement frames and before/after evidence are recorded in the D partition's iterate contracts/evidence for the T17 task.
