# `NeonCoasterHost` JavaScript bridge contract (A zone)

The Android shell (`android/app/src/main/kotlin/dev/neoncoaster/xr/MainActivity.kt`)
injects a `@JavascriptInterface` object under the global name
`window.NeonCoasterHost` into the embedded WebView that serves the offline game
from `http://127.0.0.1:<port>/`. This document is the stable contract for the
web zones (C: `main.ts`/UI wiring for T15; E: `features/collect/*` for T23/T24;
B: track-id contract T04). The bridge is only present inside the Android
WebView; code MUST feature-detect every method and keep the existing
browser-only paths (PICO Browser / desktop) working.

## Methods

### `isAndroidHost(): boolean`
Returns `true` in the shell WebView. The web app uses this to choose
Android-shell-specific wiring (e.g. bridge share instead of Web Share).

### `setBackEnabled(enabled: boolean)`
Enables/disables the native predictive/system Back callback. When enabled,
Back is routed to `window.__NEON_COASTER__?.handleBack?.()`; the web handler
returns the string `"true"` when it consumed the press. The shell falls back to
the default Activity back behavior otherwise.

### `openPicoBrowserForRide(track, mode, lang, challenge, muted, horizon, speedLimit)`

The game prefers this bridge when the embedded WebView hands a ride to the PICO browser. It uses the same route and display normalization as the earlier bridge. It also sends `horizon=1` for a level horizon and `limit=45`, `75` or `0` (route speed), in km/h. It includes `guide=done` when handing off from the station so the rider sees the guide only once on that trip. Older bridge callers retain the destination browser’s own saved comfort options.

### `openPicoBrowser(track, mode, lang)`
Convenience overload of `openPicoBrowserWithSettings` with no challenge and
`muted=false`. Kept for the existing VR/MR buttons.

### `openPicoBrowserWithSettings(track, mode, lang, challenge, muted)`
Builds the loopback URL with the normalized parameters and hands it to the
PICO OS 6 WebXR browser (`com.picoxr.browser`, then `com.pico.browser`, then
the system VIEW intent with a fallback toast). Parameter normalization
(`NeonDeepLink.kt`, unit-tested):

| Parameter | Accepted values | Normalization |
| --- | --- | --- |
| `track` | `rainlineCity`, `arcaneCastle`, `tidepost`, or a saved legacy alias | Normalize the input with `NeonDeepLink` and emit the canonical route ID. Unknown routes open Rainline City. |
| `mode` | `full_vr`, `comfort_vignette`, `mr_passthrough` | unknown/blank → `comfort_vignette` |
| `lang` | `en-US`, otherwise | `en-US` or `zh-CN` |
| `challenge` | `arcade`, `time_trial`, `scenic`, `mr_cockpit` | unknown/empty → parameter omitted |
| `muted` | boolean | sent as `muted=1`/`muted=0` |
| `display` (derived) | — | `mr_passthrough` → `immersive-ar`, otherwise `immersive-vr` |

The same six parameters are parsed from `neoncoaster://ride?…` deep-link
intents and launcher extras in `handleLaunchIntent` (T15 A seam), including
`display` when explicitly provided and `muted` as a boolean extra.

### `shareImagePng(filename, dataUrl, mimeType): boolean` — T23/T24 A seam (canonical)
Opens the Android system share sheet for a canvas-exported PNG from the
embedded WebView. This is the exact signature consumed by the E-zone export
pipeline (`game/src/features/collect/canvasExport.ts`, contract
`docs/iterate/contracts/E-T23.md`):

- `filename`: ASCII-safe suggested file name produced by
  `buildExportFilename`, e.g.
  `neon-coaster-postcard-tidepost-20261204-2039.png`. The shell sanitizes it
  to a safe basename (path separators and unsafe characters removed, `.png`
  canonicalized, stem capped at 80 chars; default
  `neon-coaster-postcard.png`).
- `dataUrl`: `data:image/png;base64,…` (the natural output of
  `canvas.toDataURL("image/png")`); raw Base64 is accepted too. The shell
  validates the PNG signature; invalid payloads return `false` and show a
  bilingual failure toast.
- `mimeType`: the canvas MIME (`image/png`). Plain `image/*` types are
  forwarded to the share intent; anything else normalizes to `image/png`.
- The bytes are written to `context.cacheDir/shared/<name>` and exposed via
  `androidx.core.content.FileProvider` with authority
  `dev.neoncoaster.xr.fileprovider` (`res/xml/file_paths.xml`, cache `shared/`
  only). The share intent is `ACTION_SEND` with the normalized MIME and
  `FLAG_GRANT_READ_URI_PERMISSION`, wrapped in `Intent.createChooser` with the
  bilingual `share_postcard_title` string.
- Returns `true` when the payload was decoded/written and the chooser launch
  was posted to the main thread; `false` on invalid payload or write failure.
  The method is invoked on a WebView binder thread.

### `sharePostcard(fileName, base64Png)` — T23 round-1 alias (kept)
The original round-1 bridge name with two arguments (raw Base64 or a data
URL), returning `void` and surfacing failure via toast. It delegates to
`shareImagePng(..., "image/png")` and remains for any caller written against
the first version of this contract; new code MUST use `shareImagePng` so the
Boolean acceptance result drives the E pipeline's fallback chain.

Recommended web-side call pattern (implemented by E's `exportCanvasPng`):

```ts
const host = (globalThis as { NeonCoasterHost?: AndroidShareHost }).NeonCoasterHost;
if (typeof host?.shareImagePng === "function") {
  const accepted = host.shareImagePng(filename, canvas.toDataURL("image/png"), "image/png");
  if (accepted === true) return { via: "android-bridge" };
  // false -> fall through to Web Share / download
}
if (navigator.share) {
  await navigator.share({ files: [new File([blob], filename, { type: "image/png" })], title });
} else {
  // anchor download fallback (desktop / PICO Browser / restricted WebView)
}
```

The PICO Browser path (VR/MR session) uses the standard Web Share/download
path owned by E; the bridge exists only for the embedded WebView windowed
surface. Real device share-sheet behavior is verified in the T07 acceptance
campaign (marked 真机待验 for T23/T24).

## Loopback URL contract

All handoff URLs target `http://127.0.0.1:<boundPort>/` (the shell's
`LocalGameHttpServer`, loopback-only, secure-context eligible) with query
parameters `track`, `mode`, `lang`, `display`, `challenge`, `muted`. The web
`main.ts` parameter parser (C, T15) must auto-select the route/mode and
request the XR session from these parameters, and must keep the no-parameter
flow unchanged. The server sanitizes paths and serves the committed
`assets/web` bundle (refreshed per `CLOUD_BUILD.md`).
