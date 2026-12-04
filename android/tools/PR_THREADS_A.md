# PR #1 review-thread triage — A zone slice (T28)

- PR: `Boulea7/neon-coaster-xr#1` `feat(game): board Rainline City, Arcane Castle and Tidepost Run`
  (OPEN; GitHub head `a82d811` at triage time 2026-12-04; the A-zone work
  branch `claude/nc-xr-A` is local-only and not pushed, so GitHub still shows the
  pre-iteration code).
- Method: read-only `gh api repos/Boulea7/neon-coaster-xr/pulls/1/comments`
  (33 inline comments / 33 review threads, 1 resolved) and GraphQL thread state.
  Filtered to A-owned paths: `android/**`, `.github/workflows/ci.yml`,
  repository-root Gradle entry (`settings.gradle.kts`/`build.gradle.kts`/
  `gradle.properties`/`gradlew*`/`gradle/wrapper/**`), root `.gitignore`.
- Process boundary: no GitHub reply, resolve, push or merge was performed.
  Replying to / resolving threads and merging PR #1 require the user's U10
  authorization. This file is the A-zone slice of the T28 ledger; the
  consolidated `docs/iterate/neoncoaster-pr-threads.md` belongs to F/kit
  coordination and the remaining 30 threads map to B/C/D/E/F files.

## A-owned threads (3)

| Thread / comment id | Bot · severity · location (PR head) | Finding | Disposition in `claude/nc-xr-A` |
| --- | --- | --- | --- |
| `4782469842` | cubic-dev-ai · P3 · `MainActivity.kt:51` (comment commit `810b1c2`) | Class KDoc still says the VR/MR buttons call `HostJsBridge.openPicoBrowser`; the web calls `openPicoBrowserWithSettings`. | **Fixed in the T28-A commit (round 2).** The class KDoc now names `openPicoBrowserWithSettings` (track/mode/lang/challenge/muted via `NeonDeepLink`) and documents `openPicoBrowser` as the 3-arg convenience fallback. Current web call site `game/src/core/main.ts:267-270` tries `openPicoBrowserWithSettings` first and falls back to `openPicoBrowser`. |
| `4782469859` | cubic-dev-ai · P3 · `MainActivity.kt:76` (comment commit `810b1c2`) | The `launch_pico_browser` path in `handleLaunchIntent` built its own URL without `display`/`muted`/`challenge`; route it through the same builder. | **Already fixed by A round-1 commit `a0d1414` (T15-A).** `handleLaunchIntent` now parses all six parameters (including `muted` boolean extra/query and explicit `display` whitelist) and builds one `launchUrl` via `buildLaunchUrl`; both `webView.loadUrl(launchUrl)` and the `launch_pico_browser` auto-handoff use it. The thread can be resolved against `a0d1414` after push/integration. |
| `4789830900` | cubic-dev-ai · P3 · `android/vibelab.yaml:5` (comment commit `b38d093`) | Store description says the Rainline dive is 143 m but the route source gives 142 m (crest 158 m → bottom 16 m). Use the verified figure or drop it. | **Fixed in the T28-A commit (round 2).** The rewritten T01 manifest carried the stale `143 米` claim in its Chinese description; it now says `142 米`. Verified against `game/src/worlds/nightCity2077.ts:39-56` (section comment "towering 142m vertical neon plunge (158m -> 16m)" and control points `[108,158,…]` crest, drop points `138/82/28`, bottom `16`). The in-game route card uses a rounded marketing `140m` tagline (unchanged, C/D surface); the store descriptor now matches the authoritative geometry. The bot's suggested `142` matches. |

No inline review comments exist on `.github/workflows/ci.yml`, the root Gradle
entry, root `.gitignore`, `LocalGameHttpServer.kt`, `NeonDeepLink.kt`,
`ImageShare.kt`, `AndroidManifest.xml` or `android/tools/**`.

## Cross-zone observations that touch A seams (not A-file fixes)

- Sourcery medium thread on `game/src/core/main.ts:268` ("Browser launch
  failure looks successful"): the web caller cannot observe whether the native
  handoff found a browser. The A side already handles the no-browser case in
  `MainActivity.launchInPicoWebXrBrowser` (tries `com.picoxr.browser`,
  `com.pico.browser`, then a generic VIEW intent with `resolveActivity`, and
  shows the bilingual `toast_no_browser` fallback toast); the embedded WebView
  still loads the launch URL regardless. The JS-side error/guidance UX belongs
  to C's T15 confirm-card work (`main.ts`/`i18n.ts`); changing the bridge
  return contract would touch C-owned `main.ts` types and is left to the
  integration seam.
- The round-2 A commits `7dda246` (T23 `shareImagePng` alignment with E's
  committed consumer) and `5c4a943` (T04 tolerant normalization parity with
  B's `trackIds.ts`) close the interface mismatches that the parallel B/E
  contracts exposed; see `docs/iterate/contracts/A-T23.md` and
  `A-T04.md`.
- After the zone branches integrate and the user authorizes push (U10), the
  three A threads can be replied to with the commit references above and
  resolved; the remaining 30 threads are triaged by their owning zones and the
  F-led T28 ledger. CI on the pushed integration head must be re-run via T29.
