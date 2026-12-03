# NEON COASTER 2077 × ARCANE EXPRESS — PICO Vibe Lab & Space Program 2026 Submission Kit

> **CN Vibe Lab Prefix / 中国区参赛标题前缀**: `【PICO Space Program 参赛作品】霓虹夜城 2077 × 魔导城堡星夜快线 — 三条路线的 VR/MR 互动过山车`
> **Global Devpost Track**: Android / WebXR Track · *Best Use of Frontier Models* · *Most Viral on Social*  
> **Repository**: `https://github.com/Boulea7/neon-coaster-xr` (MIT-licensed code and redistributed CC0 coastal scans)

---

## 1. README Showcase Badges

```markdown
[![License: MIT](https://img.shields.io/badge/License-MIT-00f0ff.svg)](LICENSE)
[![Engineered by Gemini 4 Neon XHigh](https://img.shields.io/badge/Engineered%20by-Gemini%204%20Neon%20XHigh-a855f7.svg)](README.md)
[![PICO OS 6 · 90FPS VR/MR](https://img.shields.io/badge/PICO%20Space%20Pro-90FPS%20VR%20%2B%20MR%20Passthrough-f59e0b.svg)](android/vibelab.yaml)
[![PXRC-Package-R1001](https://img.shields.io/badge/PXRC--R1001-3--Layer%201024px%20Icon-10b981.svg)](android/app/src/main/res/drawable/)
[![Android 16 16KB ELF](https://img.shields.io/badge/Android%2016-arm64--v8a%20%7C%2016KB%20ELF-6366f1.svg)](android/app/build.gradle.kts)
[![PICO Space Program 2026](https://img.shields.io/badge/PICO%20Space%20Program-2026%20Ready-ec4899.svg)](docs/CONTEST_SUBMISSION_KIT.md)
```

---

## 2. Award Rubric Alignment (CN 100-Pt + Global 4×25%)

| Criterion | NEON COASTER 2077 × ARCANE EXPRESS Implementation |
| :--- | :--- |
| **Pure Frontier-Model Showcase** | Three-route WebXR coaster — spline physics, custom GLSL shaders, procedural PBR CanvasTextures, instanced megacity & gothic candle-hall geometry, rail shooting/spellcasting, and procedural WebAudio synthwave/orchestral score — combine original work with optimized CC0 Poly Haven coastal rock scans in Tidepost Run. See the credits included with the offline assets. |
| **Ride Physics & Comfort Controls** | Closed 3D Catmull-Rom splines with energy-conserving gravity velocity, chain-lift hills, parallel-transport banking roll (`atan(v^2 / r*g)`), real-time km/h + G-force cockpit HUD, dynamic peripheral comfort vignette, and **MR Passthrough Cockpit (`immersive-ar`)** grounding riders in their physical room. |
| **Three routes** | **Track 1 — 霓虹夜城 2077**: 1,163m loop, 143m vertical neon plunge, instanced cyberpunk megacity, volumetric neon rain, holographic billboards, 360° corkscrew tunnel, cyber-drone pulse shooting.<br>**Track 2 — 魔导城堡星夜快线**: 1,066m loop, moonlit gothic viaducts, floating candle grand hall, crystal dragon cavern, golden Solaris / Aether Bolt spellcasting against shadow wraiths.<br>**Tidepost Run**: a 598 m sea-mail route through a harbour, sandstone arch and tidal cave, with three collectible postmarks. |
| **Instanced Rendering & Multi-Input** | Aggressive `InstancedMesh` batching uses a 72–90 FPS design target; sustained performance in a headset requires hardware measurement; seamless input across eye+pinch, bare hands, 6DoF Space Controllers (`trigger` shoot/cast), and desktop mouse preview. |
| **Offline APK + Instant WebXR** | Standalone `dev.neoncoaster.xr` Android APK (`arm64-v8a`, 16 KB aligned, `PXRC-Package-R1001` 3-layer icon, offline bundled `game/dist/`) + zero-install WebXR browser launch (`window.NeonCoasterHost.openPicoBrowser`). |

---

## 3. `<3 Min` Real On-Headset Demo Shotlist (`02:35` Total)

| Timecode | Segment | Exact On-Headset Action & Narration |
| :---: | :--- | :--- |
| **`0:00 – 0:15`** | **143m Neon Plunge Hook** | Jump straight into **霓虹夜城 2077** cresting the cyber-spire chain lift -> crest the peak -> plunge 143m through holographic neon skyscrapers while blasting a patrol drone for a `×3` combo burst. |
| **`0:15 – 0:45`** | **World 1 Full VR Thrills** | Weave through banked megastructure canyons -> blast through cyber boost gates -> spin through the glowing 360° corkscrew tunnel with live cockpit km/h + G-force HUD and synthwave WebAudio swells. |
| **`0:45 – 1:25`** | **Instant Switch -> 魔导城堡星夜快线** | Switch tracks in-cockpit -> soar over the moonlit gothic viaduct into the floating golden-candle hall -> cast Solaris / Aether Bolt energy beams at shadow wraiths -> dive through the glowing dragon crystal cavern. |
| **`1:25 – 1:55`** | **MR Passthrough Cockpit (`immersive-ar`)** | Toggle **MR 透视座舱** live: sky dome & distant backdrop fade away cleanly, leaving the coaster car, track, candles, and targets flying directly through the user's real physical room — with an optional comfort vignette available in VR. Rider comfort is individual. |
| **`1:55 – 2:35`** | **Architecture, rendering budget & launch** | Show how `WorldTrackPlugin` and `splinePhysics.ts` power the three routes. The current build passes 38 Web tests and three Android tests. The offline APK passes the 16 KB alignment check. |

---

## 4. Vibe Lab Media & Verification Asset Checklist

- [x] `PXRC-Package-R1001` 3-layer `1024×1024` icon (`icon_3d_layer_0/1/2.png` + `icon_3d_sdf_0/1/2.png`, `layer_0` inscribed-circle `minAlpha == 255`)
- [x] `2560×1440` Wide Showcase Banner (`android/assets/banner-wide-2560x1440.png`) derived from verified real on-headset capture (`spacepro system preflight` PASS)
- [x] `1024×1024` Square Showcase Banner (`android/assets/banner-square-1024x1024.png`) derived from verified real on-headset capture (`spacepro system preflight` PASS)
- [x] Real on-headset dual-world VR gameplay MP4 (`neon-coaster-xr-showcase.mp4`, `1920×1080 @ 30fps`) attached to GitHub Release `v0.1.0` + `<1.8 MB` animated WebP preview (`docs/media/neon-coaster-xr-preview.webp`) embedded in `README.md`
- [x] `spacepro system preflight` (5/5 OK), `spatial-lint --strict` (14 files, 0/0), & zero-leak privacy audit passed
