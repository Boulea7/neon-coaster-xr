package dev.neoncoaster.xr

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.net.HttpURLConnection
import java.net.URL

class LocalGameHttpServerTest {
    @Test
    fun sanitizePathBlocksTraversalAndResolvesRoot() {
        assertEquals("index.html", LocalGameHttpServer.sanitizePath("/"))
        assertEquals("assets/main.js", LocalGameHttpServer.sanitizePath("/assets/main.js"))
        assertNull(LocalGameHttpServer.sanitizePath("/../secret.txt"))
        assertNull(LocalGameHttpServer.sanitizePath("/assets/%2e%2e/secret.txt"))
        assertNull(LocalGameHttpServer.sanitizePath("/foo\\bar"))
    }

    @Test
    fun mimeTypesCoverWebXrBundles() {
        assertTrue(LocalGameHttpServer.mimeTypeFor("index.html").startsWith("text/html"))
        assertTrue(LocalGameHttpServer.mimeTypeFor("assets/app.js").startsWith("application/javascript"))
        assertTrue(LocalGameHttpServer.mimeTypeFor("assets/style.css").startsWith("text/css"))
        assertEquals("application/wasm", LocalGameHttpServer.mimeTypeFor("engine.wasm"))
        assertEquals("model/gltf-binary", LocalGameHttpServer.mimeTypeFor("models/castle-cowling.glb"))
    }

    @Test
    fun loopbackServerServesOfflineIndexAndHealth() {
        val fakeFiles = mapOf(
            "index.html" to "<!doctype html><h1>NEON COASTER XR</h1>",
            "assets/app.js" to "console.log('ready');",
        )
        val server = LocalGameHttpServer(
            assetProvider = AssetStreamProvider { path ->
                fakeFiles[path]?.toByteArray(Charsets.UTF_8)?.let { ByteArrayInputStream(it) }
            },
            preferredPort = 0,
        )
        val port = server.start()
        try {
            val healthConn = URL("http://127.0.0.1:$port/__health").openConnection() as HttpURLConnection
            assertEquals(200, healthConn.responseCode)
            val healthBody = healthConn.inputStream.bufferedReader().readText()
            assertTrue(healthBody.contains("dev.neoncoaster.xr"))

            val indexConn = URL("http://127.0.0.1:$port/?track=arcaneCastle").openConnection() as HttpURLConnection
            assertEquals(200, indexConn.responseCode)
            assertTrue(indexConn.contentType.startsWith("text/html"))
            val indexBody = indexConn.inputStream.bufferedReader().readText()
            assertTrue(indexBody.contains("NEON COASTER XR"))

            val missingConn = URL("http://127.0.0.1:$port/does-not-exist.js").openConnection() as HttpURLConnection
            assertEquals(404, missingConn.responseCode)
        } finally {
            server.stop()
        }
    }
}
