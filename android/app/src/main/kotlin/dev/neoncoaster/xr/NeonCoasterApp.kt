package dev.neoncoaster.xr

import android.app.Application

/**
 * Hosts the offline loopback WebXR server at Application scope so launching PICO OS 6 Browser
 * (`com.picoxr.browser`) into full stereo VR/MR keeps serving bundled `assets/web/` cleanly
 * even while MainActivity moves to the background.
 */
class NeonCoasterApp : Application() {
    lateinit var localServer: LocalGameHttpServer
        private set

    override fun onCreate() {
        super.onCreate()
        localServer = LocalGameHttpServer(
            assetProvider = AssetStreamProvider { relativePath ->
                try {
                    assets.open("web/$relativePath")
                } catch (_: Throwable) {
                    null
                }
            },
        )
        localServer.start()
    }

    override fun onTerminate() {
        localServer.stop()
        super.onTerminate()
    }
}
