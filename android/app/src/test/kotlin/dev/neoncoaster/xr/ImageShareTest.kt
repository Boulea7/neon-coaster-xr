package dev.neoncoaster.xr

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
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
}
