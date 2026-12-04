package dev.neoncoaster.xr

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Base64

class ImageShareTest {
    private val pngBytes: ByteArray = byteArrayOf(
        0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
        0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
        0x00, 0x00, 0x06, 0x40, 0x00, 0x00, 0x03, 0xE8.toByte(),
    )

    @Test
    fun sanitizeFileNameDefaultsAndCanonicalizesPngExtension() {
        assertEquals("neon-coaster-postcard.png", ImageShare.sanitizeFileName(null))
        assertEquals("neon-coaster-postcard.png", ImageShare.sanitizeFileName("   "))
        assertEquals("postcard.png", ImageShare.sanitizeFileName("postcard"))
        assertEquals("postcard.png", ImageShare.sanitizeFileName("postcard.PNG"))
        assertEquals("rainline_city_postcard.png", ImageShare.sanitizeFileName("rainline city postcard.png"))
    }

    @Test
    fun sanitizeFileNameStripsPathComponentsAndUnsafeCharacters() {
        assertEquals("passwd.png", ImageShare.sanitizeFileName("../../etc/passwd.png"))
        assertEquals("passwd.png", ImageShare.sanitizeFileName("C:\\Windows\\passwd.png"))
        val name = ImageShare.sanitizeFileName("a/b/c/我的 postcard!.png")
        assertTrue("unexpected name: $name", name.endsWith(".png"))
        assertTrue(name.contains("postcard"))
        // No separator or traversal token may survive.
        assertTrue(!name.contains("/") && !name.contains("\\") && !name.contains(".."))
    }

    @Test
    fun sanitizeFileNameCapsStemLength() {
        val name = ImageShare.sanitizeFileName("${"a".repeat(200)}.png")
        assertEquals(84, name.length) // 80-char stem + ".png"
    }

    @Test
    fun decodePngBase64AcceptsRawBase64AndDataUrl() {
        val b64 = Base64.getEncoder().encodeToString(pngBytes)
        assertArrayEquals(pngBytes, ImageShare.decodePngBase64(b64))
        val dataUrl = "data:image/png;base64,$b64"
        assertArrayEquals(pngBytes, ImageShare.decodePngBase64(dataUrl))
    }

    @Test
    fun decodePngBase64RejectsInvalidPayloads() {
        assertNull(ImageShare.decodePngBase64(null))
        assertNull(ImageShare.decodePngBase64(""))
        assertNull(ImageShare.decodePngBase64("not base64!!"))
        // Valid Base64 but not a PNG.
        val notPng = Base64.getEncoder().encodeToString("hello world".toByteArray())
        assertNull(ImageShare.decodePngBase64(notPng))
        // Data URL with garbage payload.
        assertNull(ImageShare.decodePngBase64("data:image/png;base64=???notbase64"))
    }

    @Test
    fun sharedFileLivesUnderCacheSharedDirectory() {
        val cacheDir = File(System.getProperty("java.io.tmpdir"), "neoncoaster-imageshare-test")
        try {
            val file = ImageShare.sharedFile(cacheDir, "../../evil.png")
            assertEquals("shared", file.parentFile.name)
            assertEquals("evil.png", file.name)
            assertTrue(file.parentFile.exists())
            assertTrue(file.absolutePath.startsWith(cacheDir.absolutePath))
        } finally {
            cacheDir.deleteRecursively()
        }
    }

    @Test
    fun resolveShareMimeTypeAcceptsPlainImageTypesAndDefaultsUnsafe() {
        // E-T23 canvasExport always passes image/png.
        assertEquals("image/png", ImageShare.resolveShareMimeType("image/png"))
        assertEquals("image/jpeg", ImageShare.resolveShareMimeType("image/jpeg"))
        assertEquals("image/webp", ImageShare.resolveShareMimeType(" image/webp "))
        assertEquals("image/png", ImageShare.resolveShareMimeType(null))
        assertEquals("image/png", ImageShare.resolveShareMimeType("   "))
        // Non-image and parameterized/odd values must not reach the share intent.
        assertEquals("image/png", ImageShare.resolveShareMimeType("text/html"))
        assertEquals("image/png", ImageShare.resolveShareMimeType("application/javascript"))
        assertEquals("image/png", ImageShare.resolveShareMimeType("image/png; charset=binary"))
        assertEquals("image/png", ImageShare.resolveShareMimeType("image/../../png"))
    }

    @Test
    fun prepareSharedPngWritesValidDataUrlUnderSharedDir() {
        val cacheDir = File(System.getProperty("java.io.tmpdir"), "neoncoaster-imageshare-prepare")
        try {
            val b64 = Base64.getEncoder().encodeToString(pngBytes)
            val dataUrl = "data:image/png;base64,$b64"
            val prepared = ImageShare.prepareSharedPng(
                cacheDir,
                "neon-coaster-postcard-tidepost-20261204-2039.png",
                dataUrl,
                "image/png",
            )
            assertNotNull(prepared)
            val staged = prepared!!
            assertEquals("image/png", staged.mimeType)
            assertEquals("shared", staged.file.parentFile?.name)
            assertEquals(
                "neon-coaster-postcard-tidepost-20261204-2039.png",
                staged.file.name,
            )
            assertArrayEquals(pngBytes, staged.file.readBytes())
            assertTrue(staged.file.absolutePath.startsWith(cacheDir.absolutePath))
        } finally {
            cacheDir.deleteRecursively()
        }
    }

    @Test
    fun prepareSharedPngAcceptsRawBase64AndDefaultsFileName() {
        val cacheDir = File(System.getProperty("java.io.tmpdir"), "neoncoaster-imageshare-raw")
        try {
            val b64 = Base64.getEncoder().encodeToString(pngBytes)
            val prepared = ImageShare.prepareSharedPng(cacheDir, null, b64, null)
            assertNotNull(prepared)
            val staged = prepared!!
            assertEquals(ImageShare.DEFAULT_FILE_NAME, staged.file.name)
            assertEquals(ImageShare.PNG_MIME, staged.mimeType)
            assertArrayEquals(pngBytes, staged.file.readBytes())
        } finally {
            cacheDir.deleteRecursively()
        }
    }

    @Test
    fun prepareSharedPngRejectsInvalidPayloads() {
        val cacheDir = File(System.getProperty("java.io.tmpdir"), "neoncoaster-imageshare-bad")
        try {
            assertNull(ImageShare.prepareSharedPng(cacheDir, "ok.png", null, "image/png"))
            assertNull(ImageShare.prepareSharedPng(cacheDir, "ok.png", "not-a-png", "image/png"))
            // Valid Base64 but not a PNG signature.
            val notPng = Base64.getEncoder().encodeToString("hello world".toByteArray())
            assertNull(ImageShare.prepareSharedPng(cacheDir, "../../evil.png", notPng, "image/png"))
        } finally {
            cacheDir.deleteRecursively()
        }
    }
}
