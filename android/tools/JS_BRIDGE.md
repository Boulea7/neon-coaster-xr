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
| `track` | `rainlineCity` (canonical), `nightCity2077` (legacy alias), `arcaneCastle`, `tidepost` | legacy alias maps to `rainlineCity`; unknown/blank → `rainlineCity`; the outgoing URL always uses the canonical id (T04) |
| `mode` | `full_vr`, `comfort_vignette`, `mr_passthrough` | unknown/blank → `comfort_vignette` |
| `lang` | `en-US`, otherwise | `en-US` or `zh-CN` |
| `challenge` | `arcade`, `time_trial`, `scenic`, `mr_cockpit` | unknown/empty → parameter omitted |
| `muted` | boolean | sent as `muted=1`/`muted=0` |
| `display` (derived) | — | `mr_passthrough` → `immersive-ar`, otherwise `immersive-vr` |

The same six parameters are parsed from `neoncoaster://ride?…` deep-link
intents and launcher extras in `handleLaunchIntent` (T15 A seam), including
`display` when explicitly provided and `muted` as a boolean extra.

### `sharePostcard(fileName, base64Png)` — T23 A seam (also reusable by T24)
Opens the Android system share sheet for a canvas-exported PNG from the
embedded WebView:

- `fileName`: suggested file name, e.g.
  `neon-coaster-postcard-rainlineCity-20261204.png`. The shell sanitizes it to
  a safe basename (path separators and unsafe characters removed, `.png`
  canonicalized, stem capped at 80 chars; default
  `neon-coaster-postcard.png`).
- `base64Png`: raw Base64 of the PNG or a `data:image/png;base64,…` data URL
  (the natural output of `canvas.toDataURL("image/png")`). The shell validates
  the PNG signature; invalid payloads show a bilingual failure toast.
- The bytes are written to `context.cacheDir/shared/<name>` and exposed via
  `androidx.core.content.FileProvider` with authority
  `dev.neoncoaster.xr.fileprovider` (`res/xml/file_paths.xml`, cache `shared/`
  only). The share intent is `ACTION_SEND` / `image/png` with
  `FLAG_GRANT_READ_URI_PERMISSION` and an `Intent.createChooser` title from
  the bilingual `share_postcard_title` string.
- The method returns `void`; success/failure is surfaced by the system chooser
  or a toast. It is invoked on a WebView binder thread; the shell posts UI
  work to the main thread.

Recommended web-side call pattern for E's `postcardExport.ts`:

```ts
const host = (window as any).NeonCoasterHost;
if (host?.sharePostcard) {
  host.sharePostcard(fileName, dataUrl);          // Android WebView shell
} else if (navigator.share) {
  await navigator.share({ files: [new File([blob], fileName, { type: "image/png" })], title });
} else {
  // anchor download fallback (desktop / PICO Browser)
}
```

The PICO Browser path (VR/MR session) uses the standard Web Share/download
path owned by E; the bridge exists only for the embedded WebView windowed
surface. Real device share-sheet behavior is verified in the T07 acceptance
campaign (marked 真机待验 for T23).

## Loopback URL contract

All handoff URLs target `http://127.0.0.1:<boundPort>/` (the shell's
`LocalGameHttpServer`, loopback-only, secure-context eligible) with query
parameters `track`, `mode`, `lang`, `display`, `challenge`, `muted`. The web
`main.ts` parameter parser (C, T15) must auto-select the route/mode and
request the XR session from these parameters, and must keep the no-parameter
flow unchanged. The server sanitizes paths and serves the committed
`assets/web` bundle (refreshed per `CLOUD_BUILD.md`).
