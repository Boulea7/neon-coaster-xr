package dev.neoncoaster.xr

import java.io.BufferedInputStream
import java.io.BufferedReader
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.InputStreamReader
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.util.Locale
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

fun interface AssetStreamProvider {
    fun open(relativePath: String): InputStream?
}

/**
 * Lightweight loopback-only HTTP/1.1 static server serving bundled offline WebXR game files
 * from `assets/web/` on `http://127.0.0.1:<port>/`.
 *
 * Serving over `127.0.0.1` satisfies the W3C Secure Context requirement so both embedded WebView
 * and PICO OS 6 Browser (`com.picoxr.browser`) unlock full OpenXR `immersive-vr` and
 * `immersive-ar` passthrough sessions 100% offline.
 */
class LocalGameHttpServer(
    private val assetProvider: AssetStreamProvider,
    private val preferredPort: Int = DEFAULT_PREFERRED_PORT,
) {
    private val running = AtomicBoolean(false)
    private var serverSocket: ServerSocket? = null
    private var acceptThread: Thread? = null
    private var workerPool: ExecutorService? = null

    @Volatile
    var boundPort: Int = -1
        private set

    val baseUrl: String
        get() = "http://127.0.0.1:$boundPort"

    @Synchronized
    fun start(): Int {
        if (running.get() && boundPort > 0) {
            return boundPort
        }

        val loopback = InetAddress.getByName("127.0.0.1")
        val socket = try {
            ServerSocket(preferredPort, 32, loopback)
        } catch (_: Throwable) {
            ServerSocket(0, 32, loopback)
        }

        serverSocket = socket
        boundPort = socket.localPort
        running.set(true)
        workerPool = Executors.newCachedThreadPool { r ->
            Thread(r, "neon-http-worker").apply { isDaemon = true }
        }

        acceptThread = Thread({ acceptLoop(socket) }, "neon-http-accept").apply {
            isDaemon = true
            start()
        }

        return boundPort
    }

    @Synchronized
    fun stop() {
        running.set(false)
        try {
            serverSocket?.close()
        } catch (_: Throwable) {
            // Ignore socket teardown exceptions during shutdown.
        }
        serverSocket = null
        workerPool?.shutdownNow()
        workerPool = null
        boundPort = -1
    }

    private fun acceptLoop(socket: ServerSocket) {
        while (running.get() && !socket.isClosed) {
            try {
                val client = socket.accept()
                client.soTimeout = 5000
                workerPool?.execute { handleClient(client) }
            } catch (_: Throwable) {
                if (!running.get()) break
            }
        }
    }

    private fun handleClient(client: Socket) {
        client.use { sock ->
            try {
                val reader = BufferedReader(
                    InputStreamReader(BufferedInputStream(sock.getInputStream()), StandardCharsets.UTF_8),
                )
                val requestLine = reader.readLine() ?: return
                // Consume request headers until blank line.
                while (true) {
                    val header = reader.readLine() ?: break
                    if (header.isEmpty()) break
                }

                val parts = requestLine.split(' ')
                if (parts.size < 2) {
                    writeResponse(sock.getOutputStream(), 400, "text/plain; charset=utf-8", "Bad Request".toByteArray())
                    return
                }

                val method = parts[0].uppercase(Locale.US)
                if (method != "GET" && method != "HEAD") {
                    writeResponse(sock.getOutputStream(), 405, "text/plain; charset=utf-8", "Method Not Allowed".toByteArray())
                    return
                }

                val rawTarget = parts[1]
                val pathOnly = rawTarget.substringBefore('?')
                if (pathOnly == "/__health") {
                    val body = """{"status":"ok","app":"dev.neoncoaster.xr","port":$boundPort}"""
                        .toByteArray(StandardCharsets.UTF_8)
                    writeResponse(sock.getOutputStream(), 200, "application/json; charset=utf-8", body, headOnly = method == "HEAD")
                    return
                }

                val normalized = sanitizePath(pathOnly)
                if (normalized == null) {
                    writeResponse(sock.getOutputStream(), 403, "text/plain; charset=utf-8", "Forbidden".toByteArray())
                    return
                }

                val stream = assetProvider.open(normalized)
                if (stream == null) {
                    writeResponse(sock.getOutputStream(), 404, "text/plain; charset=utf-8", "Not Found: $normalized".toByteArray())
                    return
                }

                val bytes = stream.use { readAllBytes(it) }
                writeResponse(
                    sock.getOutputStream(),
                    200,
                    mimeTypeFor(normalized),
                    bytes,
                    headOnly = method == "HEAD",
                )
            } catch (_: Throwable) {
                // Client disconnected mid-flight; ignore quietly.
            }
        }
    }

    private fun writeResponse(
        out: OutputStream,
        status: Int,
        contentType: String,
        body: ByteArray,
        headOnly: Boolean = false,
    ) {
        val reason = when (status) {
            200 -> "OK"
            400 -> "Bad Request"
            403 -> "Forbidden"
            404 -> "Not Found"
            405 -> "Method Not Allowed"
            else -> "Error"
        }
        val headers = buildString {
            append("HTTP/1.1 ").append(status).append(' ').append(reason).append("\r\n")
            append("Content-Type: ").append(contentType).append("\r\n")
            append("Content-Length: ").append(body.size).append("\r\n")
            append("Cache-Control: no-cache\r\n")
            append("Access-Control-Allow-Origin: *\r\n")
            append("Connection: close\r\n\r\n")
        }
        out.write(headers.toByteArray(StandardCharsets.US_ASCII))
        if (!headOnly && body.isNotEmpty()) {
            out.write(body)
        }
        out.flush()
    }

    private fun readAllBytes(input: InputStream): ByteArray {
        val out = ByteArrayOutputStream()
        val buf = ByteArray(16 * 1024)
        while (true) {
            val n = input.read(buf)
            if (n < 0) break
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }

    companion object {
        const val DEFAULT_PREFERRED_PORT = 18477

        fun sanitizePath(rawPath: String): String? {
            val decoded = try {
                URLDecoder.decode(rawPath, "UTF-8")
            } catch (_: Throwable) {
                return null
            }
            if (decoded.contains('\u0000') || decoded.contains('\\')) {
                return null
            }
            val trimmed = decoded.trimStart('/')
            val candidate = if (trimmed.isEmpty() || trimmed.endsWith("/")) {
                "${trimmed}index.html"
            } else {
                trimmed
            }
            val segments = candidate.split('/')
            for (seg in segments) {
                if (seg == ".." || seg == "." || seg.isEmpty()) {
                    return null
                }
            }
            return candidate
        }

        fun mimeTypeFor(path: String): String {
            val lower = path.lowercase(Locale.US)
            return when {
                lower.endsWith(".html") -> "text/html; charset=utf-8"
                lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript; charset=utf-8"
                lower.endsWith(".css") -> "text/css; charset=utf-8"
                lower.endsWith(".json") -> "application/json; charset=utf-8"
                lower.endsWith(".svg") -> "image/svg+xml"
                lower.endsWith(".png") -> "image/png"
                lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
                lower.endsWith(".webp") -> "image/webp"
                lower.endsWith(".ogg") -> "audio/ogg"
                lower.endsWith(".hdr") -> "image/vnd.radiance"
                lower.endsWith(".glb") -> "model/gltf-binary"
                lower.endsWith(".wasm") -> "application/wasm"
                lower.endsWith(".ico") -> "image/x-icon"
                else -> "application/octet-stream"
            }
        }
    }
}
