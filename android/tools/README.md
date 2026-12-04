# android/tools

Local release-engineering checks for the Neon Coaster XR Android shell and the
PICO Vibe Lab submission manifest. These scripts are zero-dependency Node.js
(Node 22+; the repository CI uses Node 22).

## check-vibelab.mjs

Validates [`../vibelab.yaml`](../vibelab.yaml) against the PICO Vibe Lab
contract evidenced on 2026-12-04:

- official `@picoxr/pico-release-cli-cn@0.1.16` zod schema: field lengths
  (name 50 / slogan 80 / description 1000 / notes 1000), lowercase
  `category: application|game`, exactly one canonical `vibelab_server_vibe_app_tag_*`
  key on the CLI YAML route, the nine `build.features` enums, GitHub repo URL
  and 40-char commit SHA rules, AI tool/model fields.
- asset specs: icon 1024x1024 <=4 MiB, wide landscape and detail images
  exactly 2560x1440 <=5 MiB (PNG/JPEG header sniffed, no image libraries),
  video slot shape.
- Manifest <-> descriptor consistency with `app/src/main/AndroidManifest.xml`:
  `pico.spatial.windowcontainer.id` must match `spatial.containers[].id`, and
  declared `eye_tracking` / `hand_tracking` features require the matching PICO
  permissions.

Run:

```bash
node android/tools/check-vibelab.mjs            # human report; exit 1 on any FAIL
node android/tools/check-vibelab.mjs --json     # machine-readable report
node --test android/tools/                      # contract + regression tests
```

`WARN` findings are non-blocking draft confirmations (web-form-only length
limits, assets or APKs not built yet, creator-owned fields). `FAIL` findings
must be cleared before submission; CI runs the checker and its tests in the
`vibelab` workflow job.

## verify_apk.py

Stdlib APK gate used by the CI `android` and `android-release` jobs and by
local release verification: offline `assets/web` bundle presence, arm64-only
ABI, uncompressed 16 KB-aligned ELF libraries, and the three-layer /
three-SDF 1024x1024 R1001 icons. Pair it with
`"$ANDROID_HOME/build-tools/35.0.0/zipalign" -c -P 16 4 <apk>`.

## Cloud build entry

See [CLOUD_BUILD.md](CLOUD_BUILD.md) for the repository-root Gradle facade
added in T02, the two-entry layout, the procedure for refreshing and
committing the offline `android/app/src/main/assets/web` bundle that the
Node-less Vibe Lab cloud build packages, and the T03 signing modes.

## Permissions & capability consistency

See [PERMISSIONS.md](PERMISSIONS.md) for the T30 four-way table of
`AndroidManifest.xml` permissions, Kotlin shell usage, `vibelab.yaml`
features and documentation claims, including the T21 cross-zone follow-ups.

The rule set mirrors the team's authoritative rule table
(`vibelab-starter/docs/VIBELAB_RULES.md` and `tools/vibelab_rules.json`,
evidence baseline 2026-12-04) and the `pico-space-pro-kit` `spatial-lint`
SP-VIBELAB / SP-ANDROID consistency rules. The independent Python reference
checker (`vibelab-starter/tools/vibelab_check.py`) was used to reproduce the
original 16 manifest FAILs and to verify this rewrite reaches 0 FAIL.

## JavaScript bridge and cross-zone contracts

- [JS_BRIDGE.md](JS_BRIDGE.md) — the stable `window.NeonCoasterHost` contract
  injected into the embedded WebView: `isAndroidHost`, `setBackEnabled`,
  `openPicoBrowser` / `openPicoBrowserWithSettings` (six normalized URL
  parameters, T04/T15) and the canonical T23/T24 image share bridge
  `shareImagePng(filename, dataUrl, mimeType): boolean` with the
  `sharePostcard` compatibility alias.
- [PR_THREADS_A.md](PR_THREADS_A.md) — T28 A-zone slice of the PR #1 review
  thread triage (the three threads touching `android/`, their disposition and
  commit references; GitHub replies/resolve await U10).
- `docs/iterate/contracts/` (repository root) holds the per-task alignment
  records exchanged with the parallel zones: `A-T23.md` (share bridge matched
  to E's `canvasExport.ts`), `A-T04.md` (Kotlin track normalization mirrored
  from B's `game/src/core/trackIds.ts`). Sibling zones' contracts
  (`B-T04.md`, `B-T21.md`, `E-T23.md`, `E-T24.md`, `D-T04.md`, …) live in
  their own worktree branches and are combined at integration.

## Contract notes for parallel zones

- Store artwork paths in `vibelab.yaml` are resolved relative to `android/`
  (the manifest's directory). T25 (store assets) replaces/extends
  `android/assets/banner-wide-2560x1440.png` and adds detail images; keep every
  referenced image at the exact pixel dimensions above.
- `build.features` must stay truthful to implemented, degraded capabilities.
  Eye/hand tracking are experimental (T31) and must not be declared until the
  code and Manifest actually provide them.
