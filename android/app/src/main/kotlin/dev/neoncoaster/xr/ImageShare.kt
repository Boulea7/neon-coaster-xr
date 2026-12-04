package dev.neoncoaster.xr

import java.io.File

/**
 * Pure, framework-light helpers for the Android system image-share bridge
 * requested by T23 (postcard PNG export) and reusable by T24 (photo mode).
 *
 * The Web layer renders a PNG on a canvas and calls the `NeonCoasterHost`
 * share bridge from the embedded WebView. The canonical consumer contract is
 * E-T23 (`game/src/features/collect/canvasExport.ts`):
 * `shareImagePng(filename, dataUrl, mimeType): boolean` with a
 * `data:image/png;base64,...` URL. The round-1 `sharePostcard(fileName,
 * base64Png)` name is kept as a compatibility alias. [MainActivity] decodes
 * the payload, writes it under the app cache `shared/` directory and hands a
 * FileProvider URI to the system share sheet. The rules here (file-name
 * sanitization, MIME normalization and PNG/base64 validation) are unit tested
 * on the JVM; the Intent/FileProvider glue lives in [MainActivity].
 */
object ImageShare {
    /** FileProvider authority declared in AndroidManifest.xml. */
    const val AUTHORITY = "dev.neoncoaster.xr.fileprovider"

    /** Cache subdirectory mapped by res/xml/file_paths.xml (`cache-path`). */
    const val SHARED_DIR = "shared"

    const val DEFAULT_FILE_NAME = "neon-coaster-postcard.png"

    /** MIME type of every canvas export produced by the E-zone pipeline. */
    const val PNG_MIME = "image/png"

    private val PNG_SIGNATURE = byteArrayOf(
        0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
    )

    /**
     * Normalize the MIME type passed by the web export pipeline. Only a plain
     * `image/` subtype token (letters, digits, `.`, `+`, `-`, no parameters or
     * extra slashes) is forwarded to the share intent; null/blank, non-image
     * types and parameterized/odd values fall back to [PNG_MIME] because the
     * payload is always PNG-signature validated.
     */
    fun resolveShareMimeType(raw: String?): String {
        val value = raw?.trim().orEmpty()
        if (!value.startsWith("image/")) return PNG_MIME
        val subtype = value.substringAfter("image/")
        if (subtype.isEmpty() ||
            subtype.contains('/') ||
            subtype.contains(';') ||
            subtype.contains(' ') ||
            subtype.none { it.isLetterOrDigit() }
        ) {
            return PNG_MIME
        }
        val allowed = subtype.all {
            it in 'A'..'Z' || it in 'a'..'z' || it in '0'..'9' ||
                it == '.' || it == '+' || it == '-'
        }
        return if (allowed) value else PNG_MIME
    }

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

    /**
     * Decode, validate and persist a shared PNG payload (raw Base64 or a
     * `data:image/png;base64,` URL) under `cacheDir/shared` with a sanitized
     * file name. Returns the written file together with the normalized MIME
     * type, or null when the payload is invalid or the write fails. This is
     * the framework-light half of the `shareImagePng` bridge contract and is
     * covered by JVM tests; the Activity adds the FileProvider URI and chooser.
     */
    fun prepareSharedPng(
        cacheDir: File,
        fileName: String?,
        payload: String?,
        mimeType: String?,
    ): PreparedPng? {
        val bytes = decodePngBase64(payload) ?: return null
        val file = sharedFile(cacheDir, fileName ?: DEFAULT_FILE_NAME)
        return try {
            file.writeBytes(bytes)
            PreparedPng(file, resolveShareMimeType(mimeType))
        } catch (_: Throwable) {
            null
        }
    }

    /** A PNG staged for sharing: the cache file and the intent MIME type. */
    data class PreparedPng(val file: File, val mimeType: String)
}
