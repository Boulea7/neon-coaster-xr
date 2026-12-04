package dev.neoncoaster.xr

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * Standalone PICO Space Pro launcher & full-bleed high-FPS embedded WebGL/WebXR player.
 *
 * Serves the bundled Three.js WebXR coaster game 100% offline via [LocalGameHttpServer]
 * on `http://127.0.0.1:<port>/` with zero overlapping native chrome. The web HUD's
 * VR/MR launch buttons call [HostJsBridge.openPicoBrowserWithSettings] (track, mode,
 * lang, challenge and muted, normalized by [NeonDeepLink]); the three-argument
 * [HostJsBridge.openPicoBrowser] is kept as a convenience fallback. The bridge jumps
 * cleanly into PICO OS 6's OpenXR WebXR runtime (`com.picoxr.browser`) with the full
 * parameter set on the active route, comfort/display mode, language and mute state.
 */
class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView
    private val gameBack = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() {
            webView.evaluateJavascript("window.__NEON_COASTER__?.handleBack?.()") { handled ->
                if (handled != "true" && !isFinishing && !isDestroyed) {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        }
    }

    private inner class HostJsBridge(private val baseUrl: String) {
        @JavascriptInterface
        fun isAndroidHost(): Boolean = true

        @JavascriptInterface
        fun setBackEnabled(enabled: Boolean) {
            runOnUiThread { gameBack.isEnabled = enabled }
        }

        @JavascriptInterface
        fun openPicoBrowser(track: String?, mode: String?, lang: String?) {
            openPicoBrowserWithSettings(track, mode, lang, null, false)
        }

        @JavascriptInterface
        fun openPicoBrowserWithSettings(
            track: String?, mode: String?, lang: String?, challenge: String?, muted: Boolean,
        ) {
            launchBrowserRide(track, mode, lang, challenge, muted, null, null, guideSeen = false)
        }

        @JavascriptInterface
        fun openPicoBrowserForRide(
            track: String?, mode: String?, lang: String?, challenge: String?, muted: Boolean,
            horizon: Boolean, speedLimit: Int,
        ) = launchBrowserRide(track, mode, lang, challenge, muted, horizon, speedLimit, guideSeen = true)

        private fun launchBrowserRide(
            track: String?, mode: String?, lang: String?, challenge: String?, muted: Boolean,
            horizon: Boolean?, speedLimit: Int?, guideSeen: Boolean,
        ) {
            val safeTrack = NeonDeepLink.normalizeTrack(track)
            val safeMode = NeonDeepLink.normalizeMode(mode)
            val safeLang = NeonDeepLink.normalizeLang(lang)
            val safeChallenge = NeonDeepLink.normalizeChallenge(challenge)
            val targetUrl = buildLaunchUrl(
                baseUrl,
                safeTrack,
                safeMode,
                safeLang,
                NeonDeepLink.displayForMode(safeMode),
                safeChallenge,
                muted, horizon, speedLimit, guideSeen,
            )
            runOnUiThread {
                launchInPicoWebXrBrowser(targetUrl)
            }
        }

        /**
         * T23/T24 canonical A-seam, matching the E-zone consumer contract
         * (`docs/iterate/contracts/E-T23.md` in the E worktree and
         * `game/src/features/collect/canvasExport.ts`):
         * `window.NeonCoasterHost.shareImagePng(filename, dataUrl, mimeType)`
         * where `dataUrl` is a `data:image/png;base64,…` URL (raw Base64 is
         * also accepted). The PNG is validated, written to `cacheDir/shared`
         * and exposed through the FileProvider; the system share chooser is
         * posted to the main thread. Returns `true` when the payload was
         * accepted and the chooser launch was posted, `false` on invalid
         * payload or write failure so the web pipeline falls back to Web
         * Share / download. Called on a WebView binder thread.
         */
        @JavascriptInterface
        fun shareImagePng(filename: String?, dataUrl: String?, mimeType: String?): Boolean {
            val prepared = ImageShare.prepareSharedPng(cacheDir, filename, dataUrl, mimeType)
            if (prepared == null) {
                runOnUiThread {
                    Toast.makeText(this@MainActivity, R.string.toast_share_failed, Toast.LENGTH_SHORT).show()
                }
                return false
            }
            val uri = FileProvider.getUriForFile(
                this@MainActivity,
                ImageShare.AUTHORITY,
                prepared.file,
            )
            val shareIntent = Intent(Intent.ACTION_SEND).apply {
                type = prepared.mimeType
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            runOnUiThread {
                try {
                    startActivity(
                        Intent.createChooser(shareIntent, getString(R.string.share_postcard_title)),
                    )
                } catch (_: Throwable) {
                    Toast.makeText(this@MainActivity, R.string.toast_share_failed, Toast.LENGTH_SHORT).show()
                }
            }
            return true
        }

        /**
         * Round-1 T23 bridge name `sharePostcard(fileName, base64Png)`
         * (documented in `android/tools/JS_BRIDGE.md`), kept as a permanent
         * compatibility alias. New web code (E T23/T24 export pipeline and
         * the C wiring through `exportPostcard`) calls [shareImagePng].
         */
        @JavascriptInterface
        fun sharePostcard(fileName: String?, base64Png: String?) {
            shareImagePng(fileName, base64Png, ImageShare.PNG_MIME)
        }
    }

    private fun buildLaunchUrl(
        baseUrl: String,
        track: String,
        mode: String,
        lang: String,
        display: String,
        challenge: String?,
        muted: Boolean,
        horizon: Boolean? = null,
        speedLimit: Int? = null,
        guideSeen: Boolean = false,
    ): String = Uri.parse(baseUrl).buildUpon()
        .appendQueryParameter("track", track)
        .appendQueryParameter("mode", mode)
        .appendQueryParameter("lang", lang)
        .appendQueryParameter("display", display)
        .appendQueryParameter("muted", if (muted) "1" else "0")
        .apply {
            if (guideSeen) appendQueryParameter("guide", "done")
            horizon?.let { appendQueryParameter("horizon", if (it) "1" else "0") }
            speedLimit?.let { appendQueryParameter("limit", if (it == 45 || it == 75) it.toString() else "0") }
            challenge?.let { appendQueryParameter("challenge", it) }
        }
        .build()
        .toString()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        configureImmersiveSystemBars()

        val app = application as NeonCoasterApp
        app.localServer.start()

        val root = buildUi(app.localServer.baseUrl)
        setContentView(root)
        onBackPressedDispatcher.addCallback(this, gameBack)

        handleLaunchIntent(intent, app.localServer.baseUrl)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val app = application as NeonCoasterApp
        handleLaunchIntent(intent, app.localServer.baseUrl)
    }

    private fun configureImmersiveSystemBars() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.systemBars())
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun buildUi(baseUrl: String): View {
        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#050814"))
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#050814"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.cacheMode = WebSettings.LOAD_NO_CACHE
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = true
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            addJavascriptInterface(HostJsBridge(baseUrl), "NeonCoasterHost")
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?,
                ): Boolean {
                    // Keep the embedded WebView strictly confined to our local loopback game origin.
                    val host = request?.url?.host.orEmpty()
                    return host != "127.0.0.1" && host != "localhost"
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest) {
                    val origin = request.origin?.toString().orEmpty()
                    if (origin.startsWith("http://127.0.0.1:") || origin.startsWith("http://localhost:")) {
                        request.grant(request.resources)
                    } else {
                        request.deny()
                    }
                }

                override fun onConsoleMessage(consoleMessage: ConsoleMessage): Boolean {
                    return super.onConsoleMessage(consoleMessage)
                }
            }
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }
        root.addView(webView)

        return root
    }

    private fun handleLaunchIntent(intent: Intent?, baseUrl: String) {
        val data = intent?.data
        // T04: legacy nightCity2077 deep links normalize to the rainlineCity id.
        val track = NeonDeepLink.normalizeTrack(
            intent?.getStringExtra("track") ?: data?.getQueryParameter("track"),
        )
        val mode = NeonDeepLink.normalizeMode(
            intent?.getStringExtra("mode") ?: data?.getQueryParameter("mode"),
        )
        val lang = NeonDeepLink.normalizeLang(
            intent?.getStringExtra("lang") ?: data?.getQueryParameter("lang"),
        )
        val challenge = NeonDeepLink.normalizeChallenge(
            intent?.getStringExtra("challenge") ?: data?.getQueryParameter("challenge"),
        )
        val muted = if (intent?.hasExtra("muted") == true) {
            intent.getBooleanExtra("muted", false)
        } else {
            NeonDeepLink.parseMuted(data?.getQueryParameter("muted"))
        }
        val display = data?.getQueryParameter("display")
            ?.takeIf { it == "immersive-vr" || it == "immersive-ar" }
            ?: NeonDeepLink.displayForMode(mode)

        // Forward the full parameter set to both the embedded WebView and the
        // optional auto-launched PICO browser handoff (T15).
        val launchUrl = buildLaunchUrl(baseUrl, track, mode, lang, display, challenge, muted)
        gameBack.isEnabled = false
        webView.loadUrl(launchUrl)

        val autoBrowser = intent?.getBooleanExtra("launch_pico_browser", false) == true
        if (autoBrowser) {
            launchInPicoWebXrBrowser(launchUrl)
        }
    }

    private fun launchInPicoWebXrBrowser(url: String) {
        val uri = Uri.parse(url)
        val picoPackages = listOf("com.picoxr.browser", "com.pico.browser")
        for (pkg in picoPackages) {
            val picoIntent = Intent(Intent.ACTION_VIEW, uri).apply {
                setPackage(pkg)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (picoIntent.resolveActivity(packageManager) != null) {
                startActivity(picoIntent)
                return
            }
        }

        val fallbackIntent = Intent(Intent.ACTION_VIEW, uri).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        if (fallbackIntent.resolveActivity(packageManager) != null) {
            Toast.makeText(this, getString(R.string.toast_browser_fallback), Toast.LENGTH_SHORT).show()
            startActivity(fallbackIntent)
        } else {
            Toast.makeText(this, getString(R.string.toast_no_browser), Toast.LENGTH_SHORT).show()
        }
    }

    override fun onStart() {
        super.onStart()
        // A visible spatial window can lose input focus while another panel is active.
        webView.onResume()
    }

    override fun onStop() {
        webView.onPause()
        super.onStop()
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }
}
