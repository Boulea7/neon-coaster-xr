---
name: neon-coaster
description: Build, launch, test, and deploy Neon Coaster XR (雨线城、魔导城堡与潮汐邮路 VR/MR 过山车, `dev.neoncoaster.xr`) on PICO Space Pro (PICO OS 6) or desktop WebXR browsers. Use when the user wants to play, preview, build the offline APK, wirelessly install via ADB, or verify WebXR/MR roller coaster tracks.
---

# Neon Coaster XR — PICO Space Pro VR/MR Roller Coaster

Build, preview, and deploy **Neon Coaster XR** (`dev.neoncoaster.xr`) — a three-route WebXR VR/MR roller coaster featuring *Rainline City*, *Arcane Castle Express* and *Tidepost Run*, 4 challenge modes with leaderboard/titles, dynamic comfort vignette, MR passthrough cockpit, gaze/hand/controller rail shooting & spellcasting, procedural multi-voice WebAudio, and a 100% offline PICO OS 6 Android APK (`http://127.0.0.1:18477/`).

## Quickstart 1: Build & Install Offline APK on PICO Space Pro

Run from the root of `neon-coaster-xr` (requires Node 22+ and JDK 21):

```bash
# 1. Verify and build the WebXR game bundle (game/dist/)
cd game
npm install
npm run typecheck
npm test
npm run build

# 2. Build the 16 KB ELF-aligned offline Android APK (auto-syncs game/dist/ -> assets/web/)
cd ../android
./gradlew :app:testDebugUnitTest :app:lintDebug :app:assembleDebug

# 3. Install & launch on PICO Space Pro (prefer wireless 127.0.0.1:15555 if active)
APK="app/build/outputs/apk/debug/app-debug.apk"
if adb devices | grep -q "127.0.0.1:15555"; then
  adb -s 127.0.0.1:15555 install -r -g "$APK"
  adb -s 127.0.0.1:15555 shell am start -n dev.neoncoaster.xr/.MainActivity
else
  adb install -r -g "$APK"
  adb shell am start -n dev.neoncoaster.xr/.MainActivity
fi
```

### Direct Track / Mode / PICO Browser Launch Flags

```bash
# Launch Arcane Castle Express in MR Passthrough Cockpit directly
adb -s 127.0.0.1:15555 shell am start -n dev.neoncoaster.xr/.MainActivity \
  --es track arcaneCastle --es mode mr_passthrough --es lang zh-CN

# Launch directly into PICO Browser OpenXR stereo WebXR (offline via 127.0.0.1:18477)
# Canonical track id is rainlineCity; the legacy nightCity2077 id stays a permanent alias.
adb -s 127.0.0.1:15555 shell am start -n dev.neoncoaster.xr/.MainActivity \
  --es track rainlineCity --es mode comfort_vignette --ez launch_pico_browser true

# Or use the registered deep link (old track=nightCity2077 links still resolve)
adb -s 127.0.0.1:15555 shell am start -a android.intent.action.VIEW \
  -d "neoncoaster://ride?track=rainlineCity&mode=comfort_vignette&lang=zh-CN"
```

## Quickstart 2: Live WebXR Dev Server (Desktop or PICO Browser)

```bash
# Start Vite dev server on :5173
cd game
npm install
npm run dev
```

To open directly in **PICO Space Pro Browser** with full `immersive-vr` / `immersive-ar` WebXR support (using `localhost` secure context over ADB reverse):

```bash
if adb devices | grep -q "127.0.0.1:15555"; then
  adb -s 127.0.0.1:15555 reverse tcp:5173 tcp:5173
else
  adb reverse tcp:5173 tcp:5173
fi
# Then open http://127.0.0.1:5173/ inside PICO Browser
```

## Verification Checklist

Before releasing or updating the APK:

1. **Game Checks**: `cd game && npm run typecheck && npm test && npm run build` all pass with zero warnings/errors.
2. **Android Unit Tests & Lint**: `cd android && ./gradlew :app:testDebugUnitTest :app:lintDebug :app:assembleDebug` passes cleanly.
3. **Offline Bundle in APK**: On the third route, verify the coastal scans, the game-captured card, and its three collectible stamps. Confirm `app-debug.apk` contains `assets/web/index.html` and compiled JS bundles so the headset launches without Wi-Fi or a host computer.
4. **16 KB ELF Alignment & R1001 Icons**: Run `zipalign -c -P 16 4 app/build/outputs/apk/debug/app-debug.apk`, verify any `.so` has `PT_LOAD p_align >= 16384`, and confirm all 3 `icon_3d_layer_*.png` + 3 `icon_3d_sdf_*.png` are `1024x1024`.
5. **Bilingual i18n**: Confirm UI defaults to **Simplified Chinese (`zh-CN`)** and toggles cleanly to **English (`en-US`)**.
6. **MR Passthrough Safety**: Confirm toggling MR mode hides the skybox/ground dome cleanly while keeping the coaster car, twin rails, targets, and boost gates rendered with alpha compositing.

## Guardrails

- **Wireless ADB Hygiene**: Never overwrite a live wireless `127.0.0.1:15555` ADB bridge with bare USB `adb reverse` commands; always target `-s 127.0.0.1:15555` when active.
- **No Tracked Binaries or Captures**: Never commit `.apk`, `.mp4`, `.mov`, or keystore files into Git; upload high-resolution VR gameplay captures to GitHub Releases instead.
