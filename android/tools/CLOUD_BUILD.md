# Cloud / Vibe Lab build entry and offline asset chain (T02)

Neon Coaster XR is a TypeScript/Vite + Three.js WebXR game (`game/`) wrapped by
a thin Android WebView shell (`android/`, no PICO SDK dependency). The PICO Vibe
Lab cloud build contract (evidence baseline 2026-12-04, see the team
`vibelab-starter/docs/VIBELAB_RULES.md` §2–§3) requires:

- the **repository root to be the Gradle project root** with a committed
  `gradlew`, `gradlew.bat` and `gradle/wrapper/` (Gradle 8.13);
- exactly one Application module and a single release APK (`assembleRelease`);
- cloud toolchain JDK 17 / AGP 8.13.x / compile+target SDK 35 or 36 /
  minSdk <= 35 / Java-Kotlin target <= 17 / arm64-v8a only;
- **the cloud build does not run Node**, so the built web bundle must be
  committed into the Android assets tree.

## Two Gradle entry points

| Entry | Gradle root | Settings | Use |
| --- | --- | --- | --- |
| `android/gradlew` | `android/` | `android/settings.gradle.kts` (default catalog `android/gradle/libs.versions.toml`) | Local development and the existing CI `android` job (unit tests, lint, debug APK) |
| Repo-root `./gradlew` | repository root | root `settings.gradle.kts` includes `:app` with `projectDir = android/app` and registers `android/gradle/libs.versions.toml` as the `libs` catalog | Vibe Lab cloud shape and the CI `android-release` job |

Both build the same `:app` module and write the APK to
`android/app/build/outputs/apk/...`. The `syncWebGameDist` task in
`android/app/build.gradle.kts` locates `game/dist` under either root layout
(`<root>/game/dist` for the root facade, `<root>/../game/dist` for the
`android/` root) and copies it into `android/app/src/main/assets/web/`.

## Offline web bundle chain

1. Build the game once after changing `game/`:
   ```bash
   cd game && npm ci   # or symlink node_modules in an isolated worktree
   npm run build       # produces game/dist (index.html, assets/, routes/, models/, licenses/, lucide/)
   ```
2. Sync into the Android assets tree (the Gradle task is the only supported
   way to populate `android/app/src/main/assets/web/` — do not hand-edit):
   ```bash
   android/gradlew :app:syncWebGameDist
   ```
   This also runs automatically as part of `preBuild`.
3. Commit the generated `android/app/src/main/assets/web/` tree. It is tracked
   on purpose (the root `.gitignore` no longer excludes it): a clean cloud clone
   has no `game/dist` and no Node, and the sync task skips itself when
   `game/dist/index.html` is absent, leaving the committed bundle to be
   packaged.
4. CI builds `game/dist` in the `game` job and uploads the `game-dist`
   artifact; the `android` job downloads it to `game/dist` before building, so
   the debug APK verification exercises the fresh bundle. The separate
   `android-release` job checks out without the artifact and builds through the
   repository-root entry to prove the exact cloud path from the committed
   bundle.

Before every submission commit that includes game changes, repeat steps 1–3 so
the pinned commit's `assets/web` matches the game source. The T29 integration
gate and the T07 device acceptance build must use this refreshed bundle.

## APK gates

`android/tools/verify_apk.py` checks the offline bundle contents, arm64-only
ABI, uncompressed 16 KB-aligned ELF libraries and the three-layer / three-SDF
1024x1024 R1001 icons. `zipalign -c -P 16 4 <apk>` is run alongside it from
the Android build-tools. Local verification with the prescribed toolchain:

```bash
export JAVA_HOME=$HOME/.local/share/mise/installs/java/temurin-21
export ANDROID_HOME=$HOME/Library/Android/sdk
./gradlew :app:assembleRelease --offline --max-workers=2
python3 android/tools/verify_apk.py \
  --apk android/app/build/outputs/apk/release/app-release-unsigned.apk \
  --res-dir android/app/src/main/res
"$ANDROID_HOME/build-tools/35.0.0/zipalign" -c -P 16 4 \
  android/app/build/outputs/apk/release/app-release-unsigned.apk
```

Release signing is handled by T03: with no `keystore.properties` / signing
environment and no `-Pneoncoaster.debugSigning=true`, the default release APK
is unsigned (`app-release-unsigned.apk`) for the Vibe Lab unified signing
cloud build; local signed builds use the documented template.
