# Neon Coaster XR · 2077 × Arcane Express

[简体中文](README.md) · [繁體中文](README.zh-TW.md) · English · [日本語](README.ja.md) · [Русский](README.ru.md)

Ride through a neon skyline hunting drones, or cast spells at wraiths above a moonlit castle. Play on PICO Space Pro (PICO OS 6) or try both tracks in a desktop browser.

[**Offline APK and headset recording · v0.1.0**](https://github.com/Boulea7/neon-coaster-xr/releases/tag/v0.1.0) · MP4 1920×1080 @ 30 fps · [MIT](LICENSE) · [CI](https://github.com/Boulea7/neon-coaster-xr/actions/workflows/ci.yml)

<!-- VR_DEMO_SHOWCASE_START -->
![PICO Space Pro · Night-City 2077 × Arcane Castle Express](docs/media/neon-coaster-xr-preview.webp)

| Neon skyline · ~1,163 m | Moonlit castle · ~1,066 m |
| --- | --- |
| ![Night-City 2077](docs/media/neon-coaster-xr-poster.png) | ![Arcane Castle Express](docs/media/neon-coaster-xr-arcane-poster.png) |
| Climb the tower, plunge 143 m and spiral through a neon tunnel. Aim for boost gates to cut your lap time. | Sweep through floating candles, circle the observatory and race out of a crystal cavern. Light up star rings with spell bolts. |
<!-- VR_DEMO_SHOWCASE_END -->

## Your first ride

1. Install the APK above and open the app. It serves the bundled game offline without a PC. If the embedded WebView cannot start XR, the app tries PICO Browser.
2. Choose VR or MR to start a session. Room passthrough requires `immersive-ar` support. The comfort control only changes rendering. Exit the current session before starting another.
3. Point the controller ray and pull the trigger to shoot or select a dashboard button. Squeeze the grip for slow motion. Pinch works when the runtime maps it to WebXR select.

## Desktop preview and controls

Use Node.js 22 and start at the repository root.

```sh
cd game
npm ci
npm run dev
```

Open [http://127.0.0.1:5173/](http://127.0.0.1:5173/)

Drag to look around, click a target to shoot or press Space to fire straight ahead. Press `2` and check that both the scenery and dashboard switch to the castle theme.

- `1` / `2` City / castle · `B` Slow motion · `P` / `R` Pause / restart
- `L` Game UI languages are Simplified Chinese and English only
- `M` Full view / dynamic vignette / passthrough rendering
- `C` Cycle challenges · Arcade (1×) → Time Trial (1.22×) → Scenic (0.82×) → MR Cockpit (0.96×)

Arcade rewards combos up to ×8. Time Trial rewards fast laps. Scenic removes combat targets. MR Cockpit enables passthrough rendering. Best scores are stored locally by track and challenge, with nine titles to unlock.

## Build and verify the offline APK

JDK 21 · Android SDK 35 · Build Tools 35.0.0 · Platform Tools

Stop the dev server and continue in `game/`. Rebuild `dist/index.html` after edits or Gradle may skip the sync or package stale files.

```sh
npm run typecheck
npm test
npm run build
test -f dist/index.html
cd ../android
./gradlew :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
```

Replace `SERIAL` with your authorized headset ID. Relaunch offline and check that both tracks load.

```sh
adb devices
adb -s SERIAL install -r app/build/outputs/apk/debug/app-debug.apk
adb -s SERIAL shell am start -n dev.neoncoaster.xr/.MainActivity
```

## Development and contributions

Built by Gemini 4 Neon XHigh. The 90 FPS target depends on the device and runtime.

- [Development and contributions · WebXR / ADB / Android](CONTRIBUTING.md) · [Agent Skill](skills/neon-coaster/SKILL.md)
- [PICO Vibe Lab · Submission kit](docs/CONTEST_SUBMISSION_KIT.md) · [Wide poster](android/assets/banner-wide-2560x1440.png) · [Square poster](android/assets/banner-square-1024x1024.png)
- PICO Space Pro · [pico-space-pro-kit](https://github.com/Boulea7/pico-space-pro-kit) · [NetSight MR](https://github.com/Boulea7/netsight-mr) · [HoloVoice XR](https://github.com/Boulea7/holovoice-xr) · [GazeDrop XR](https://github.com/Boulea7/gazedrop-xr)
