# Android permission & capability consistency (T30 / T21 A-seam)

This table is the four-way agreement required by T30 between the Android
Manifest, the Kotlin shell code, `android/vibelab.yaml` capability claims and
the public documentation. Evidence baseline 2026-12-04 (worktree branch
`claude/nc-xr-A`, tasks T01–T03/T30).

## Permission matrix for `dev.neoncoaster.xr`

| Manifest declaration | Used by shell code? | Why it is declared / removed |
| --- | --- | --- |
| `android.permission.INTERNET` | Yes — `LocalGameHttpServer` opens a loopback `ServerSocket` (`127.0.0.1:18477` fallback random port) and the embedded `WebView` loads `http://127.0.0.1`. Android requires INTERNET for every socket, loopback included. | Kept. The server binds loopback only; `WebViewClient.shouldOverrideUrlLoading` blocks every non-loopback host and `network_security_config.xml` permits cleartext only for `127.0.0.1`/`localhost`. |
| `android.permission.ACCESS_NETWORK_STATE` | No — no `ConnectivityManager`/`NetworkInfo` call anywhere in `app/src/main/kotlin`. The game and server are fully offline and never gate on network state. | **Removed in T30** (unused over-privilege). |
| `com.picovr.permission.SPATIAL_DATA` (`dangerous`) | No — the shell has no PICO Spatial SDK dependency and no mesh/plane/anchor/depth/guardian API call. This permission guards Sense Pack spatial data. | **Removed in T30**. The single planar `pico.spatial.windowcontainer.*` metadata window does not consume spatial data. |
| `com.picovr.permission.EYE_TRACKING` (`dangerous`) | No — the shell never reads eye tracking. The game's gaze input is head-center gaze fallback plus controller rays inside the WebXR session. | **Removed in T30**. Real WebXR eye/hand sessions run in the PICO Browser app (`com.picoxr.browser` / `com.pico.browser`), which owns the WebXR runtime and its own permissions; experimental eye/hand work is T31 (B) and must not be claimed before it exists. |
| `com.picovr.permission.HAND_TRACKING` (`dangerous`) | No — no hand skeleton/pinch API in the shell; controller `select`/`squeeze` only. | **Removed in T30** for the same reason. |
| `<uses-feature android:name="android.hardware.vr.headtracking" required="false" version="1"/>` | Declarative; the immersive VR session is launched in the PICO Browser. `required="false"` so the shell installs on non-VR devices. | Kept (spatial-lint SP-ANDROID-001). |
| `<queries>` for `com.picoxr.browser`, `com.pico.browser` and `http` VIEW intents | Yes — `MainActivity.launchInPicoWebXrBrowser` uses `resolveActivity`/`setPackage` to hand off the WebXR URL. | Kept (Android 11+ package visibility). |

The Manifest also declares the PICO OS 6 spatial window metadata
(`pico.spatial.use_experimental_api=1` and the
`pico.spatial.windowcontainer.*` block with id `NeonCoasterStage`,
style `1` Planar, `1360x820 dp`, world scale type `1`, material background
`1`) on the single exported `MainActivity`. This matches
`spatial.containers[0]` in `vibelab.yaml` (enforced by
`check-vibelab.mjs`). The in-game panels planned by T22 are WebXR Canvas
panels inside the browser session, not native second windows; if the U5
track decision forces OS-level multi-window, a new A seam adds a second
container/activity.

## Descriptor / documentation alignment

- `android/vibelab.yaml` `build.features` declares only
  `controller_support` and `mixed_reality`: both are implemented and have
  degradation paths (keyboard/touch/gaze fallback; MR is the WebXR
  `immersive-ar` passthrough mode with the VR/windowed fallbacks). It does
  **not** declare `eye_tracking` or `hand_tracking`, matching the removed
  permissions.
- `android/tools/check-vibelab.mjs` fails if a declared `eye_tracking` /
  `hand_tracking` feature lacks the corresponding Manifest permission (and
  vice-versa consistency is reviewed here).
- Remaining cross-zone doc alignment owned by other partitions:
  - B (T21): correct the misleading "hand-tracking pinch rays" comment in
    `game/src/core/xrInput.ts` and make the gaze-fallback state explicit.
  - F (T21/T26): align `README.md`, `docs/CONTEST_SUBMISSION_KIT.md` and the
    bilingual privacy policy (T26) with this minimal permission set — the
    shell itself only uses INTERNET for the loopback server; the immersive
    browser's permissions belong to the PICO Browser application and are not
    requested by this APK.
- Verification performed for T30: `:app:testDebugUnitTest`,
  `:app:lintDebug` and `:app:assembleDebug`/`assembleRelease` with JDK 21
  offline; `android/tools/check-vibelab.mjs` and its 9 tests green;
  `tools/spatial-lint` clean on `android/`. Real device permission prompts
  and the cloud/side-load authorization state remain part of T07/U7.

## Round-2 cross-check against the B T21 capability table (2026-12-04)

After the parallel B zone landed T21 (`claude/nc-xr-B` commit `eb9b5a6`,
contract `B/docs/iterate/contracts/B-T21.md`), its code-side capability table
was reconciled with this A-side record on branch `claude/nc-xr-A` (round-2
commits `7dda246` T23 bridge alignment, `5c4a943` T04 normalization
parity, `b88c8fe` T28 thread fixes — none of which touch the Manifest or
permissions):

| B T21 code-side fact | A-side confirmation |
| --- | --- |
| Shell Kotlin calls no PICO eye/hand/spatial-data API; zero PICO SDK dependency | `android/app/src/main/kotlin/**` imports only AndroidX/appcompat/JUnit and `java.*`; the only PICO-specific surface is the browser package queries and the `pico.spatial.windowcontainer.*` metadata for the single planar stage. |
| The APK declares no `EYE_TRACKING` / `HAND_TRACKING` / `SPATIAL_DATA` permissions | `AndroidManifest.xml` declares only `android.permission.INTERNET` (plus the AndroidX auto-generated `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` in merged manifests); T30 commit `32fa745` removed all three custom PICO permissions. |
| Immersive VR/MR WebXR runs inside the external PICO Browser (`com.picoxr.browser` / `com.pico.browser`), which owns the WebXR runtime and its permissions | `MainActivity.launchInPicoWebXrBrowser` hands the normalized loopback URL to those packages; `<queries>` and the loopback-only network security config are the only shell-side enablers. |
| Implemented input claims are controller rays/trigger/grip, runtime-detected haptics, head-center gaze fallback and desktop pointer/keyboard/touch | `vibelab.yaml` `build.features` declares exactly `controller_support` and `mixed_reality`; no `eye_tracking`/`hand_tracking` feature is declared, and `check-vibelab.mjs` enforces feature↔permission consistency. |

Conclusion: the T21 A-seam requested in B-T21.md (Manifest/meta-data
minimization and four-way claim consistency) is satisfied by T30 and remains
consistent after round 2; A has no further T21 code action. The remaining
T21 wording seams are owned by other zones and tracked in their contracts:
C must correct the `controlsHintXr` "pinch/捏合" wording in
`game/src/core/i18n.ts` (B-T21.md lists exact lines; C's T15/T10 workstream
is active in `claude/nc-xr-C`), and F must align `README.md`,
`docs/CONTEST_SUBMISSION_KIT.md` and the T26 bilingual privacy policy with
this minimal permission set (the shell itself uses INTERNET only for the
loopback server; the PICO Browser's permissions are not requested by this
APK). A-side evidence for the T07 campaign: `aapt dump permissions` on the
debug APK shows only INTERNET plus the AndroidX automatic permission; real
PICO OS 6 permission behavior is 真机待验.
