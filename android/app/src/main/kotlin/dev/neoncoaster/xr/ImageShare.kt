package dev.neoncoaster.xr

import java.io.File

/**
 * Pure, framework-light helpers for the Android system image-share bridge
 * requested by T23 (postcard PNG export) and reusable by T24 (photo mode).
 *
 * The Web layer renders a PNG on a canvas and calls
 * `NeonCoasterHost.sharePostcard(fileName, base64Png)` from the embedded
 * WebView. [MainActivity] decodes the payload, writes it under the app cache
 * `shared/` directory and hands a FileProvider URI to the system share sheet.
 * The rules here (file-name sanitization and PNG/base64 validation) are unit
 * tested on the JVM; the Intent/FileProvider glue lives in [MainActivity].
 */
object ImageShare {
    /** FileProvider authority declared in AndroidManifest.xml. */
    const val AUTHORITY = "dev.neoncoaster.xr.fileprovider"

    /** Cache subdirectory mapped by res/xml/file_paths.xml (`cache-path`). */
    const val SHARED_DIR = "shared"

    const val DEFAULT_FILE_NAME = "neon-coaster-postcard.png"

    private val PNG_SIGNATURE = byteArrayOf(
        0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
    )

    /**
     * Convert a web-provided file name into a safe basename inside the cache
     * share directory: strip any path components, replace unsafe characters,
     * cap the stem length and canonicalize the `.png` extension.
     */
    fun sanitizeFileName(raw: String?): String {
        val basename = raw
            ?.trim()
            ?.substringAfterLast('/')
            ?.substringAfterLast('\\')
            ?.replace(Regex("[^A-Za-z0-9._-]"), "_")
            ?.trim('.', '_')
        val stem = when {
            basename.isNullOrBlank() -> DEFAULT_FILE_NAME.substringBeforeLast('.')
            basename.lowercase().endsWith(".png") -> basename.substring(0, basename.length - 4)
            else -> basename
        }.take(80).trim('.', '_').ifBlank { DEFAULT_FILE_NAME.substringBeforeLast('.') }
        return "$stem.png"
    }

    /**
     * Decode a PNG payload that is either raw Base64 or a `data:image/png;base64,`
     * data URL. Returns the bytes only when they carry the PNG signature;
     * otherwise null so the caller can show a failure toast.
     */
    fun decodePngBase64(payload: String?): ByteArray? {
        if (payload.isNullOrBlank()) return null
        val encoded = payload.substringAfter("base64,", payload).trim()
        val bytes = try {
            java.util.Base64.getDecoder().decode(encoded)
        } catch (_: IllegalArgumentException) {
            return null
        }
        if (bytes.size < PNG_SIGNATURE.size) return null
        for (i in PNG_SIGNATURE.indices) {
            if (bytes[i] != PNG_SIGNATURE[i]) return null
        }
        return bytes
    }

    /** Destination file for a sanitized name under the given cache directory. */
    fun sharedFile(cacheDir: File, fileName: String): File {
        val dir = File(cacheDir, SHARED_DIR)
        dir.mkdirs()
        return File(dir, sanitizeFileName(fileName))
    }
}
