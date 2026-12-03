package dev.neoncoaster.xr

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * Standalone PICO Space Pro launcher & high-FPS embedded WebGL/WebXR player.
 *
 * Serves the bundled Three.js WebXR coaster game 100% offline via [LocalGameHttpServer]
 * on `http://127.0.0.1:<port>/` and provides 1-tap entry into PICO OS 6's native OpenXR
 * WebXR runtime (`com.picoxr.browser`) for both Full Stereo VR and MR Passthrough Cockpit.
 */
class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView
    private lateinit var topBar: LinearLayout
    private lateinit var restoreBarButton: Button

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        configureImmersiveSystemBars()

        val app = application as NeonCoasterApp
        app.localServer.start()

        val root = buildUi(app.localServer.baseUrl)
        setContentView(root)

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
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.cacheMode = WebSettings.LOAD_NO_CACHE
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = true
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            webViewClient = WebViewClient()
            webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest) {
                    // Grant WebXR / media permissions requested strictly by our local loopback origin.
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

        topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(14), dp(8), dp(14), dp(8))
            background = GradientDrawable().apply {
                setColor(Color.argb(214, 7, 14, 30))
                setStroke(dp(1), Color.argb(120, 77, 242, 255))
                cornerRadius = dp(18).toFloat()
            }
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP or Gravity.CENTER_HORIZONTAL,
            ).apply {
                topMargin = dp(12)
            }
        }

        val titleText = TextView(this).apply {
            text = getString(R.string.toolbar_title)
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setPadding(dp(6), 0, dp(12), 0)
        }
        topBar.addView(titleText)

        topBar.addView(
            createActionButton(
                label = getString(R.string.btn_launch_pico_vr),
                bgColor = Color.parseColor("#0EA5E9"),
            ) {
                launchInPicoWebXrBrowser("$baseUrl/?track=nightCity2077&mode=comfort_vignette")
            },
        )

        topBar.addView(
            createActionButton(
                label = getString(R.string.btn_launch_pico_mr),
                bgColor = Color.parseColor("#10B981"),
            ) {
                launchInPicoWebXrBrowser("$baseUrl/?track=arcaneCastle&mode=mr_passthrough")
            },
        )

        topBar.addView(
            createActionButton(
                label = getString(R.string.btn_fullscreen),
                bgColor = Color.argb(200, 30, 41, 68),
            ) {
                fadeOutView(topBar)
                fadeInView(restoreBarButton)
            },
        )

        root.addView(topBar)

        restoreBarButton = createActionButton(
            label = getString(R.string.btn_show_bar),
            bgColor = Color.argb(190, 12, 24, 48),
        ) {
            fadeOutView(restoreBarButton)
            fadeInView(topBar)
        }.apply {
            visibility = View.GONE
            alpha = 0f
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP or Gravity.CENTER_HORIZONTAL,
            ).apply {
                topMargin = dp(10)
            }
        }
        root.addView(restoreBarButton)

        return root
    }

    private fun fadeInView(view: View) {
        view.animate().cancel()
        view.alpha = 0f
        view.visibility = View.VISIBLE
        view.animate()
            .alpha(1f)
            .setDuration(180L)
            .withEndAction(null)
            .start()
    }

    private fun fadeOutView(view: View) {
        view.animate().cancel()
        view.animate()
            .alpha(0f)
            .setDuration(180L)
            .withEndAction { view.visibility = View.GONE }
            .start()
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

    private fun createActionButton(label: String, bgColor: Int, onClick: () -> Unit): Button {
        return Button(this).apply {
            text = label
            isAllCaps = false
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setPadding(dp(18), dp(10), dp(18), dp(10))
            minHeight = dp(60)
            minimumHeight = dp(60)
            background = GradientDrawable().apply {
                setColor(bgColor)
                cornerRadius = dp(999).toFloat()
            }
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply {
                marginStart = dp(10)
            }
            setOnClickListener { onClick() }
        }
    }

    private fun dp(value: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics,
        ).toInt()
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
    }

    override fun onPause() {
        webView.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }
}
