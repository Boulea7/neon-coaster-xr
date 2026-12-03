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
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * Standalone PICO Space Pro launcher & full-bleed high-FPS embedded WebGL/WebXR player.
 *
 * Serves the bundled Three.js WebXR coaster game 100% offline via [LocalGameHttpServer]
 * on `http://127.0.0.1:<port>/` with zero overlapping native chrome. The web HUD's
 * VR/MR launch buttons call [HostJsBridge.openPicoBrowser] to jump cleanly into PICO OS 6's
 * OpenXR WebXR runtime (`com.picoxr.browser`) on the active track, comfort mode, and language.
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
            val safeTrack = when (track) {
                "arcaneCastle", "tidepost" -> track
                else -> "nightCity2077"
            }
            val safeMode = when (mode) {
                "full_vr", "comfort_vignette", "mr_passthrough" -> mode
                else -> "comfort_vignette"
            }
            val safeLang = if (lang == "en-US") "en-US" else "zh-CN"
            val display = if (safeMode == "mr_passthrough") "immersive-ar" else "immersive-vr"
            val targetUrl = Uri.parse(baseUrl).buildUpon()
                .appendQueryParameter("track", safeTrack)
                .appendQueryParameter("mode", safeMode)
                .appendQueryParameter("lang", safeLang)
                .appendQueryParameter("display", display)
                .appendQueryParameter("muted", if (muted) "1" else "0")
                .apply {
                    if (challenge in setOf("arcade", "time_trial", "scenic", "mr_cockpit")) {
                        appendQueryParameter("challenge", challenge)
                    }
                }
                .build()
                .toString()
            runOnUiThread {
                launchInPicoWebXrBrowser(targetUrl)
            }
        }
    }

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
        val track = intent?.getStringExtra("track")
            ?: intent?.data?.getQueryParameter("track")
            ?: "nightCity2077"
        val mode = intent?.getStringExtra("mode")
            ?: intent?.data?.getQueryParameter("mode")
            ?: "comfort_vignette"
        val lang = intent?.getStringExtra("lang")
            ?: intent?.data?.getQueryParameter("lang")
            ?: "zh-CN"

        val launchUrl = "$baseUrl/?track=${Uri.encode(track)}&mode=${Uri.encode(mode)}&lang=${Uri.encode(lang)}"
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
