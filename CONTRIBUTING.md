# Contributing to Neon Coaster XR

[简体中文](README.md) · [繁體中文](README.zh-TW.md) · [English](README.en.md) · [日本語](README.ja.md) · [Русский](README.ru.md)

## Follow a ride through the source

| Area | Start here | What to check |
| --- | --- | --- |
| Browser and XR | [UI bindings](game/src/core/main.ts), [game loop](game/src/core/gameEngine.ts), [input](game/src/core/xrInput.ts), [cockpit](game/src/core/cockpitHud3d.ts) | Check desktop and XR actions separately. Keep [Chinese and English strings](game/src/core/i18n.ts) in sync. |
| Track geometry | [Spline physics](game/src/core/splinePhysics.ts), [worlds](game/src/worlds/), [shared shaders](game/src/worlds/shared/shaders.ts) | The closed Catmull–Rom track uses 720 samples. Check the lift, gravity-driven descent, banking and continuity across the lap boundary. Inspect instanced buildings and candle flames in both eyes. |
| Scoring | [Challenges](game/src/modes/challengeModes.ts), [leaderboard](game/src/modes/leaderboard.ts) | Check combo expiry, lap bonuses and saved scores on both tracks. Test with storage unavailable too. |
| Sound | [Web Audio](game/src/core/audioEngine.ts), [music](game/src/audio/musicComposer.ts) | Listen for chain clicks and speed-dependent wind, then switch from synthwave to celesta and choir. Check the tempo and filter when slow motion ends. |
| Delivery | [Gradle](android/app/build.gradle.kts), [activity](android/app/src/main/kotlin/dev/neoncoaster/xr/MainActivity.kt), [loopback server](android/app/src/main/kotlin/dev/neoncoaster/xr/LocalGameHttpServer.kt) | The APK serves bundled assets on the headset, preferring port 18477. Check `/__health` on the actual server port and load the game itself. |

## Preview on a headset

Start Vite with Node.js 22 from the repository root using `cd game`, `npm ci` and `npm run dev`. In another terminal replace `SERIAL` with the authorized device listed by `adb devices`.

```sh
adb -s SERIAL reverse tcp:5173 tcp:5173
```

Open [the castle in English](http://127.0.0.1:5173/?track=arcaneCastle&mode=comfort_vignette&lang=en-US) in PICO Browser. If Vite chose another port, update both ends of the mapping and the URL. Check the dynamic vignette on a descent. In a separate MR session, check that the sky and ground clear while the rails and targets remain visible. Remove the mapping you added with `adb -s SERIAL reverse --remove tcp:5173`.

## Check an offline build

Follow the [build instructions](README.en.md) from a clean checkout. Run type checking, Vitest and the Vite production build before Gradle tests, lint and assembly. The `syncWebGameDist` task copies `game/dist/` into `android/app/src/main/assets/web/`. Edit the sources in `game/` and rebuild to refresh the copy.

[CI](.github/workflows/ci.yml) checks for bundled HTML and JavaScript, runs ZIP alignment checks, inspects any native libraries for arm64 and 16 KB ELF alignment, and counts three 1024×1024 icon layers and three matching SDF images.

With the APK installed, exercise both the explicit Android intent and the deep link. The inner quotes keep the device shell from interpreting the ampersands.

```sh
adb -s SERIAL shell am start -n dev.neoncoaster.xr/.MainActivity \
  --es track arcaneCastle --es mode mr_passthrough --es lang en-US --ez launch_pico_browser true
adb -s SERIAL shell "am start -a android.intent.action.VIEW -d 'neoncoaster://ride?track=nightCity2077&mode=comfort_vignette&lang=zh-CN'"
```

The first launch requests PICO Browser. The second selects the city with a vignette. The `mode` parameter picks a rendering setting (`full_vr`, `comfort_vignette`, `mr_passthrough`). Use the challenge control for scoring rules and the VR or MR button to request an immersive session.

## Pull requests

Describe how to reproduce the change, the track and challenge used, and which checks ran. Add regression coverage alongside the [game tests](game/src/__tests__/physicsAndModes.test.ts), [spline tests](game/src/core/__tests__/splinePhysics.test.ts) or [world tests](game/src/worlds/worlds.test.ts) as appropriate. For XR observations, include the headset, OS, browser and session type. Distinguish desktop checks from headset measurements. Keep APKs and recordings out of Git. See the [MIT license](LICENSE).
